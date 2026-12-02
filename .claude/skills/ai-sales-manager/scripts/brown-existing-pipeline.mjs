import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

const BOARD_ID = '2732725332';
const PREVIEW_FILE = 'monday-repair-preview-current.json';
const ANALYSIS_FILE = 'sales-analysis-current.json';
const MAX_BYTES = 4 * 1024 * 1024;
const FLAGS = ['overdue', 'noNextAction', 'noOwner', 'inactive', 'stale'];
const RECONCILIATION = ['populationMatchesTotal', 'uniqueIdsMatchTotal',
  'treatmentPopulationMatchesOpen', 'treatmentHealthMatchesOpen', 'treatmentExclusionsMatchOpen'];
const ROW_FIELDS = ['mondayItemId', 'status', 'currentOwnerCount', 'nextAction',
  'lastUpdated', 'priorityScore', 'flags', 'proposedRepairs'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const exact = (value, fields) => object(value) && Object.keys(value).length === fields.length
  && fields.every(field => Object.hasOwn(value, field));
const fail = code => { throw new Error(code); };

function timestamp(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);
}

function fresh(value, now) {
  if (!timestamp(value)) return false;
  const age = now.getTime() - Date.parse(value);
  return age >= -300000 && age <= 86400000;
}

function inside(root, path) {
  const part = relative(root, path);
  return part !== '' && !part.startsWith('..') && !isAbsolute(part);
}

async function readBoundedSource(root, filename) {
  const state = join(root, 'state');
  const path = join(state, filename);
  const [rootStat, stateStat, fileStat] = await Promise.all([lstat(root), lstat(state), lstat(path)]);
  if (rootStat.isSymbolicLink() || stateStat.isSymbolicLink() || fileStat.isSymbolicLink()
    || !rootStat.isDirectory() || !stateStat.isDirectory() || !fileStat.isFile()) {
    fail('EXISTING_PIPELINE_SOURCE_PATH_INVALID');
  }
  const [realRoot, realState, realFile] = await Promise.all([realpath(root), realpath(state), realpath(path)]);
  if (!inside(realRoot, realState) || !inside(realState, realFile)) fail('EXISTING_PIPELINE_SOURCE_PATH_INVALID');
  const handle = await open(path, 'r');
  try {
    const metadata = await handle.stat();
    if (metadata.dev !== fileStat.dev || metadata.ino !== fileStat.ino) fail('EXISTING_PIPELINE_SOURCE_PATH_INVALID');
    if (!metadata.isFile() || metadata.size > MAX_BYTES) fail('EXISTING_PIPELINE_SOURCE_TOO_LARGE');
    // Bound the read itself as well as stat: a concurrently growing file must
    // not cause an unbounded read. No credential paths or arbitrary files.
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_BYTES) fail('EXISTING_PIPELINE_SOURCE_TOO_LARGE');
    return JSON.parse(buffer.subarray(0, size).toString('utf8').replace(/^\uFEFF/u, ''));
  } finally {
    await handle.close();
  }
}

function expectedRepairs(flags) {
  return [
    ...(flags.noOwner ? ['ASSIGN_OWNER'] : []),
    ...(flags.noNextAction ? ['SET_TIMELINE'] : flags.overdue ? ['REVIEW_AND_RESET_TIMELINE'] : []),
    ...(flags.inactive ? ['REVIEW_STATUS_AND_NEXT_ACTION'] : []),
    ...(flags.stale ? ['REVIEW_FOR_CLOSE_OR_HANDOFF'] : []),
  ];
}

function validateRow(row, seen) {
  if (!exact(row, ROW_FIELDS) || typeof row.mondayItemId !== 'string'
    || !/^\d{1,24}$/.test(row.mondayItemId) || seen.has(row.mondayItemId)
    || typeof row.status !== 'string' || row.status.length > 120
    || /[\u0000-\u001f@<>]|https?:/iu.test(row.status) || row.status.replace(/\D/g, '').length >= 7
    || !count(row.currentOwnerCount) || row.currentOwnerCount > 100
    || !(row.nextAction === null || timestamp(row.nextAction))
    || !(row.lastUpdated === null || timestamp(row.lastUpdated))
    || !count(row.priorityScore) || row.priorityScore > 1000
    || !exact(row.flags, FLAGS) || FLAGS.some(key => typeof row.flags[key] !== 'boolean')
    || !FLAGS.some(key => row.flags[key])
    || row.flags.noOwner !== (row.currentOwnerCount === 0)
    || row.flags.noNextAction !== (row.nextAction === null)
    || (row.flags.overdue && row.flags.noNextAction)
    || JSON.stringify(row.proposedRepairs) !== JSON.stringify(expectedRepairs(row.flags))) {
    fail('EXISTING_PIPELINE_ROW_INVALID');
  }
  seen.add(row.mondayItemId);
}

/** Read a bounded internal work queue. These records are existing CRM work,
 * never evidence of a new acquisition, a changed owner, or a customer contact.
 * No files, accounts, schedules, credentials or approval gates are modified.
 */
export async function readBrownExistingPipeline({ config, mondayLiveRefresh, now = new Date() } = {}) {
  const clock = new Date(now);
  const base = {
    schemaVersion: 1,
    status: 'BLOCKED',
    classification: 'existing_pipeline',
    boardId: BOARD_ID,
    checkedAt: Number.isFinite(clock.getTime()) ? clock.toISOString() : null,
    observedAt: null,
    source: null,
    rows: [],
    blockers: [],
    qualifiedLeadCount: null,
    safety: { mondayWrites: 0, externalSends: 0, credentialsRead: 0, filesWritten: 0 },
  };
  const blocked = code => ({ ...base, blockers: [code] });
  const monday = config?.connections?.monday;
  if (!monday || monday.connected !== true || monday.localBridge?.enabled !== true) {
    return { ...base, status: 'NOT_CONFIGURED', blockers: ['EXISTING_PIPELINE_LIVE_SOURCE_NOT_CONFIGURED'] };
  }
  if (!Number.isFinite(clock.getTime())) return blocked('EXISTING_PIPELINE_CLOCK_INVALID');
  if (config.maturity !== 0 || String(config.mondayBoardId) !== BOARD_ID
    || String(monday.boardId) !== BOARD_ID || monday.liveVerified !== true
    || monday.readOnly !== true || monday.writesAllowed !== false
    || monday.structuralChangesAllowed !== false || monday.localBridge.paginationCompleteRequired !== true
    || typeof config.runtimeRoot !== 'string' || !isAbsolute(config.runtimeRoot)) {
    return blocked('EXISTING_PIPELINE_CONFIG_INVALID');
  }
  const live = mondayLiveRefresh;
  if (live?.mode !== 'LIVE_READ_ONLY_LOCAL_REFRESH' || live.boardId !== BOARD_ID
    || !count(live.records) || !fresh(live.generatedAt, clock)
    || live.repairPreviewFile !== PREVIEW_FILE || live.analysisEvidenceFile !== ANALYSIS_FILE
    || live.safety?.mondayWrites !== 0 || live.safety?.structuralChanges !== 0
    || live.safety?.externalSends !== 0 || live.safety?.rawPiiOutput !== false) {
    return blocked('EXISTING_PIPELINE_CURRENT_REFRESH_REQUIRED');
  }
  try {
    const [preview, analysis] = await Promise.all([
      readBoundedSource(resolve(config.runtimeRoot), PREVIEW_FILE),
      readBoundedSource(resolve(config.runtimeRoot), ANALYSIS_FILE),
    ]);
    if (analysis?.schemaVersion !== 2 || analysis.boardId !== BOARD_ID || analysis.analysisComplete !== true
      || analysis.generatedAt !== live.generatedAt || analysis.source?.mode !== 'live'
      || analysis.source.uniqueIds !== live.records || analysis.counts?.total !== live.records
      || !RECONCILIATION.every(key => analysis.reconciliation?.[key] === true)
      || JSON.stringify(analysis) !== JSON.stringify(live.analysisEvidence)) {
      fail('EXISTING_PIPELINE_ANALYSIS_MISMATCH');
    }
    if (preview?.schemaVersion !== 1 || preview.mode !== 'PREVIEW_ONLY' || preview.boardId !== BOARD_ID
      || preview.generatedAt !== live.generatedAt || !fresh(preview.generatedAt, clock)
      || preview.source?.expectedItemCount !== live.records
      || preview.source?.uniqueItemCount !== live.records || preview.source?.paginationComplete !== true
      || !Array.isArray(preview.rows) || preview.rows.length > 100000
      || preview.rows.length !== preview.summary?.actionableRows
      || preview.rows.length !== analysis.treatment?.exceptionCount
      || preview.approval?.mondayWritesAuthorized !== false
      || preview.safety?.mondayWrites !== 0 || preview.safety?.structuralChanges !== 0
      || preview.safety?.externalSends !== 0 || preview.safety?.rawPiiOutput !== false) {
      fail('EXISTING_PIPELINE_PREVIEW_MISMATCH');
    }
    const seen = new Set();
    for (const row of preview.rows) validateRow(row, seen);
    const rows = preview.rows.slice().sort((left, right) => right.priorityScore - left.priorityScore
      || (left.lastUpdated ?? '').localeCompare(right.lastUpdated ?? '')
      || left.mondayItemId.localeCompare(right.mondayItemId)).slice(0, 10).map(row => ({
      mondayItemId: row.mondayItemId,
      mondayUrl: `https://i-feel.monday.com/boards/${BOARD_ID}/pulses/${row.mondayItemId}`,
      status: row.status,
      currentOwnerCount: row.currentOwnerCount,
      nextAction: row.nextAction,
      lastUpdated: row.lastUpdated,
      priorityScore: row.priorityScore,
      flags: Object.fromEntries(FLAGS.map(key => [key, row.flags[key]])),
      proposedRepairs: expectedRepairs(row.flags),
      candidateOwner: 'Brown: verify existing owner',
      classification: 'existing_pipeline',
    }));
    return {
      ...base, status: 'READY', observedAt: preview.generatedAt, rows,
      source: { previewFile: PREVIEW_FILE, analysisFile: ANALYSIS_FILE,
        matchedCurrentRefresh: true, records: live.records, actionableRows: preview.rows.length },
    };
  } catch (error) {
    return blocked(/^EXISTING_PIPELINE_[A-Z_]+$/.test(error?.message ?? '')
      ? error.message : 'EXISTING_PIPELINE_SOURCE_UNAVAILABLE');
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { persistBrownMorningHandoff } from '../.claude/skills/ai-sales-manager/scripts/brown-morning-handoff.mjs';
import { WORKER_ROLES } from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';

const NOW = new Date('2026-12-02T03:15:00Z');
const sha = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
async function fixture(t, count = 1) {
  const root = await mkdtemp(join(tmpdir(), 'brown-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtimeRoot = join(root, 'runtime'), VAULT_ROOT = join(root, 'vault');
  await mkdir(VAULT_ROOT);
  await mkdir(join(runtimeRoot, 'state', 'assignment-inputs'), { recursive: true });
  await mkdir(join(runtimeRoot, 'state', 'assignment-receipts'));
  const rows = [], records = [];
  for (const [index, role] of WORKER_ROLES.slice(0, count).entries()) {
    const id = 'brown-' + role.route.toLowerCase() + '-daily-20261202-v1';
    const assignment = { id, intentId: id + '-review', route: role.route,
      executorId: 'brown-worker-' + role.route.toLowerCase(), ownerAgent: 'ai-marketing-manager', mode: 'report_only',
      objective: role.objective, sourceRef: 'Synthetic local fixture; no external business data.',
      assignedAt: '2026-12-02T03:00:00Z', dueAt: '2026-12-02T15:00:00Z',
      evidence: [{ id: 'policy', text: 'Read-only.', kind: 'canonical_policy', observedAt: '2026-12-02T03:00:00Z' }] };
    const input = { ...assignment, evidence: [...assignment.evidence,
      { id: 'public-page', text: 'Synthetic public evidence.', kind: 'live_read_only', observedAt: '2026-12-02T03:01:00Z' }] };
    const sessionId = '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0');
    const artifact = { proof: { inputDigest: sha(input), processId: 2000 + index, sessionId, protectedToolCalls: 0, exitCode: 0 },
      result: { assignmentId: id, route: role.route, outcome: 'completed', summary: 'A concrete internal deliverable with supported observations.',
        findings: [{ finding: 'Source confirms the supported example capability.', evidenceRefs: ['public-page'] }],
        draftMarkdown: 'A usable proposed internal draft. '.repeat(5),
        nextActions: [{ owner: 'Brown', action: 'Review the evidence and prepare the existing approval handoff.', approvalRequired: false }],
        blockers: ['No new human-qualified opportunity is proven.'], qualifiedLeadCount: null, externalWrites: 0, externalSends: 0 } };
    const resultPath = join(runtimeRoot, 'logs', 'brown-workers', id, 'result.json');
    const evidenceRef = 'brown:' + role.route.toLowerCase() + ':' + assignment.executorId + ':sha256:' + sha(artifact);
    const receipt = { ...Object.fromEntries(['assignmentId', 'intentId', 'route', 'executorId'].map(key => [key, key === 'assignmentId' ? id : assignment[key]])),
      hostId: 'desktop-d1d7o8u', status: 'succeeded', inputDigest: sha(assignment), collectedInputDigest: sha(input),
      ack: { runId: 500 + index, status: 'running', at: '2026-12-02T03:00:01Z' },
      result: { runId: 500 + index, status: 'succeeded', at: '2026-12-02T03:05:00Z', evidenceRef },
      deliverable: { path: resultPath, digest: sha(artifact) } };
    const assignmentPath = join(runtimeRoot, 'state', 'assignment-inputs', id + '.json');
    const receiptPath = join(runtimeRoot, 'state', 'assignment-receipts', id + '.json');
    const inputPath = join(runtimeRoot, 'logs', 'brown-workers', id, 'input.json');
    await mkdir(join(runtimeRoot, 'logs', 'brown-workers', id), { recursive: true });
    for (const [path, data] of [[assignmentPath, assignment], [receiptPath, receipt], [inputPath, input], [resultPath, artifact]]) await writeFile(path, JSON.stringify(data));
    rows.push({ route: role.route, assignmentId: id, status: 'WORKER_RESULT_REPORTED', runId: 500 + index,
      engineProcessId: artifact.proof.processId, sessionId, deliverablePath: resultPath, evidenceRef,
      journal: { verified: true, runKey: id, hostSlug: 'desktop-d1d7o8u', mode: 'live_read_only', status: 'succeeded',
        evidenceRef, observedAt: '2026-12-02T03:14:00Z', externalWrites: 0, externalSends: 0 } });
    records.push({ assignment, input, artifact, receipt, resultPath, assignmentPath, receiptPath, inputPath });
  }
  return { root, records, config: { maturity: 0, runtimeRoot, VAULT_ROOT }, now: NOW,
    brownWorkers: { generatedAt: NOW.toISOString(), trigger: 'existing_morning_runtime', workerResults: [
      ...rows, { route: 'H03', status: 'MAYA_HOST_RECEIPT_REQUIRED' },
    ] } };
}

test('consolidates all verified internal results after the cycle without claiming leads, delivery or a scheduled wake', async t => {
  const args = await fixture(t, 14), result = await persistBrownMorningHandoff(args);
  assert.equal(result.status, 'OFFICE_RESULTS_READY_FOR_REVIEW');
  assert.equal(result.verifiedResultCount, 14);
  assert.equal(result.report.office.expectedResults, 14);
  assert.equal(result.report.office.resultsProducedOnReportDate, 14);
  assert.equal(result.report.maya.status, 'MAYA_HOST_RECEIPT_REQUIRED');
  assert.equal(result.report.qualifiedLeadCount, null);
  assert.equal(result.report.verifiedAutonomous, 0);
  assert.equal(result.report.office.scheduledWakeVerified, false);
  assert.equal(result.report.delivery.userReceiptVerified, false);
  assert.equal(result.deliveryStatus, 'LOCAL_VAULT_ONLY_NOT_USER_RECEIPT');
  const json = await readFile(result.vaultJsonPath, 'utf8'), markdown = await readFile(result.vaultMarkdownPath, 'utf8');
  assert.equal(json, await readFile(result.localJsonPath, 'utf8'));
  assert.equal(json, await readFile(result.vaultArchiveJsonPath, 'utf8'));
  assert.equal(markdown, await readFile(result.localMarkdownPath, 'utf8'));
  assert.equal(markdown, await readFile(result.vaultArchiveMarkdownPath, 'utf8'));
  assert.equal(sha(markdown), JSON.parse(json).markdownSha256);
  assert.equal(sha(json), result.digest);
  assert.equal(result.report.routes[0].resultAt, '2026-12-02T03:05:00Z');
  assert.equal(result.report.routes[0].evidence.sources[1].observedAt, '2026-12-02T03:01:00Z');
  assert.match(markdown, /Review the evidence/);
  assert.match(markdown, /MAYA_HOST_RECEIPT_REQUIRED/);
});

test('fresh readback does not turn an older deliverable into new work', async t => {
  const args = await fixture(t, 14);
  args.now = new Date('2026-12-03T03:15:00Z');
  for (const row of args.brownWorkers.workerResults.filter(row => row.journal)) row.journal.observedAt = '2026-12-03T03:14:00Z';
  const result = await persistBrownMorningHandoff(args);
  assert.equal(result.status, 'HISTORICAL_RESULTS_REQUIRE_CURRENT_CYCLE');
  assert.equal(result.report.office.resultsFromEarlierDates, 14);
  assert.equal(result.report.office.resultsProducedOnReportDate, 0);
  assert.equal(result.report.routes[0].resultAt, '2026-12-02T03:05:00Z');
});

test('source tampering, changed inputs, stale journals and forged bindings are visible failures', async t => {
  for (const scenario of ['artifact', 'input', 'journal-stale', 'journal-future', 'journal-binding', 'path']) {
    await t.test(scenario, async t => {
      const args = await fixture(t), record = args.records[0], row = args.brownWorkers.workerResults[0];
      if (scenario === 'artifact') { record.artifact.result.summary = 'Unattested changed summary'; await writeFile(record.resultPath, JSON.stringify(record.artifact)); }
      if (scenario === 'input') { record.input.objective = 'A changed assignment objective'; await writeFile(record.inputPath, JSON.stringify(record.input)); }
      if (scenario === 'journal-stale') row.journal.observedAt = '2026-12-02T02:44:59Z';
      if (scenario === 'journal-future') row.journal.observedAt = '2026-12-02T03:16:01Z';
      if (scenario === 'journal-binding') row.journal.evidenceRef = 'different-result';
      if (scenario === 'path') { record.receipt.deliverable.path = join(args.root, 'outside-result.json'); row.deliverablePath = record.receipt.deliverable.path; await writeFile(record.receiptPath, JSON.stringify(record.receipt)); }
      const result = await persistBrownMorningHandoff(args);
      assert.equal(result.report.routes[0].status, 'HANDOFF_EVIDENCE_REJECTED');
      assert.equal(result.verifiedResultCount, 0);
      assert.equal(result.report.office.missingResults, 13);
      assert.equal(result.report.office.unverifiedResults, 1);
      assert.equal(result.report.routes[0].summary, undefined);
    });
  }
});

test('does not follow a result symlink or replace a linked latest report', async t => {
  const args = await fixture(t), record = args.records[0];
  const outside = join(args.root, 'outside.json');
  await writeFile(outside, JSON.stringify(record.artifact));
  await rm(record.resultPath);
  try { await symlink(outside, record.resultPath); }
  catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    t.skip('Windows account cannot create file symlinks; run this path-safety case on a symlink-capable host');
    return;
  }
  let result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.routes[0].blocker, 'BROWN_HANDOFF_UNSAFE_PATH');
  await rm(result.vaultJsonPath);
  await symlink(outside, result.vaultJsonPath);
  await assert.rejects(persistBrownMorningHandoff(args), /BROWN_HANDOFF_UNSAFE_PATH/);
  assert.equal(await readFile(outside, 'utf8'), JSON.stringify(record.artifact));
});

test('duplicate routes do not count twice and blocked route statuses remain visible', async t => {
  const args = await fixture(t);
  args.brownWorkers.workerResults.push({ ...args.brownWorkers.workerResults[0] }, { route: 'V10', status: 'RECONCILE_PRIOR_ATTEMPT' });
  const result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.routes[0].status, 'DUPLICATE_ROUTE_RESULT');
  assert.equal(result.report.routes.find(row => row.route === 'V10').status, 'RECONCILE_PRIOR_ATTEMPT');
  assert.equal(result.report.office.unverifiedResults, 2);
  assert.equal(result.report.office.missingResults, 12);
});

test('Maya success requires the native reader fields and cannot certify business completion', async t => {
  const args = await fixture(t);
  const maya = { route: 'H03', status: 'MAYA_SCHEDULED_REVIEW_VERIFIED', assignmentId: 'existing-native-task',
    reviewAttemptId: 'native-review-attempt', trigger: 'automation_heartbeat_scheduled', proofDigest: 'a'.repeat(64),
    startedAt: '2026-12-02T03:04:00Z', finishedAt: '2026-12-02T03:10:00Z', journalVerifiedAt: '2026-12-02T03:14:00Z',
    businessTaskCompleted: false, qualifiedLeadCount: null, externalWrites: 0, externalSends: 0 };
  args.brownWorkers.workerResults[1] = maya;
  let result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.maya.status, 'MAYA_SCHEDULED_REVIEW_VERIFIED');
  assert.equal(result.report.maya.businessTaskCompleted, false);
  maya.trigger = 'manual_acceptance';
  result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.maya.status, 'MAYA_PROOF_RECONCILIATION_REQUIRED');
});

test('existing pipeline is a bounded private backlog, never classified as new acquisition', async t => {
  const args = await fixture(t);
  args.existingPipeline = { schemaVersion: 1, status: 'READY', classification: 'existing_pipeline',
    observedAt: '2026-12-02T03:00:00Z', checkedAt: NOW.toISOString(), boardId: '2732725332',
    source: { matchedCurrentRefresh: true }, rows: [{ mondayItemId: '1',
      mondayUrl: 'https://i-feel.monday.com/boards/2732725332/pulses/1', status: '1. ליד חדש',
      currentOwnerCount: 0, nextAction: null, lastUpdated: '2026-06-01T00:00:00.000Z', priorityScore: 90,
      flags: { overdue: false, noNextAction: true, noOwner: true, inactive: true, stale: true },
      proposedRepairs: ['ASSIGN_OWNER', 'SET_TIMELINE', 'REVIEW_STATUS_AND_NEXT_ACTION', 'REVIEW_FOR_CLOSE_OR_HANDOFF'],
      candidateOwner: 'Untrusted proposed owner must not be copied', classification: 'existing_pipeline',
      extraPrivateField: 'Not copied' }], blockers: [], qualifiedLeadCount: null,
    safety: { mondayWrites: 0, externalSends: 0, credentialsRead: 0, filesWritten: 0 } };
  let result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.existingPipeline.status, 'READY');
  assert.equal(result.report.existingPipeline.qualifiedLeadCount, null);
  assert.equal(result.report.existingPipeline.rows[0].classification, 'existing_pipeline');
  assert.equal(result.report.existingPipeline.rows[0].candidateOwner, 'Brown: verify existing owner');
  assert.equal(result.report.existingPipeline.rows[0].extraPrivateField, undefined);
  const markdown = await readFile(result.vaultMarkdownPath, 'utf8');
  assert.match(markdown, /ASSIGN_OWNER/);
  assert.match(markdown, /זהו צבר קיים/);
  args.existingPipeline.source.matchedCurrentRefresh = false;
  result = await persistBrownMorningHandoff(args);
  assert.equal(result.report.existingPipeline.status, 'BLOCKED');
  assert.deepEqual(result.report.existingPipeline.rows, []);
  assert.deepEqual(result.report.existingPipeline.blockers, ['PIPELINE_HANDOFF_INVALID']);
});

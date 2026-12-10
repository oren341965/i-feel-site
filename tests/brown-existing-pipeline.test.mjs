import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { readBrownExistingPipeline } from '../.claude/skills/ai-sales-manager/scripts/brown-existing-pipeline.mjs';
import { refreshMondaySalesSnapshotReadOnly } from '../.claude/skills/ai-sales-manager/scripts/monday-sales-live-readonly.mjs';

const NOW = new Date('2026-12-02T03:00:00.000Z');
const COLUMN_IDS = ['status', 'multiple_person_mm3skptj', 'timeline', 'dropdown5', 'numeric_mm5ntzsm'];

async function fixture(t, { now = NOW, itemCount = 12 } = {}) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'brown-pipeline-'));
  t.after(() => rm(runtimeRoot, { recursive: true, force: true }));
  const stateRoot = join(runtimeRoot, 'state');
  const configRoot = join(runtimeRoot, 'config');
  await mkdir(stateRoot);
  await mkdir(configRoot);
  const tokenPath = join(configRoot, 'test-read-token.txt');
  await writeFile(tokenPath, 'synthetic-read-token-value');
  const config = {
    maturity: 0, runtimeRoot, mondayBoardId: '2732725332',
    connections: { monday: {
      connected: true, liveVerified: true, readOnly: true, boardId: '2732725332',
      snapshotFile: join(stateRoot, 'monday-sales-current.json'), snapshotMaxAgeHours: 24,
      writesAllowed: false, structuralChangesAllowed: false,
      localBridge: { enabled: true, paginationCompleteRequired: true, apiTokenCredentialFile: tokenPath },
    } },
  };
  const configPath = join(configRoot, 'config.json');
  await writeFile(configPath, JSON.stringify(config));
  const items = Array.from({ length: itemCount }, (_, index) => ({
    id: String(index + 1), created_at: '2026-01-01T00:00:00Z', updated_at: '2026-06-01T00:00:00Z',
    group: { id: 'active', title: 'לידים פעילים' },
    column_values: COLUMN_IDS.map(id => ({ id, text: id === 'status' ? '1. ליד חדש' : '', value: null })),
  }));
  const mondayLiveRefresh = await refreshMondaySalesSnapshotReadOnly({
    configPath, now,
    fetchImpl: async () => ({ ok: true, status: 200, async json() { return { data: { boards: [{
      items_count: itemCount, columns: COLUMN_IDS.map(id => ({ id, title: id, type: 'text' })),
      items_page: { cursor: null, items },
    }] } }; } }),
  });
  const previewPath = join(stateRoot, 'monday-repair-preview-current.json');
  const analysisPath = join(stateRoot, 'sales-analysis-current.json');
  const preview = JSON.parse(await readFile(previewPath, 'utf8'));
  const analysis = JSON.parse(await readFile(analysisPath, 'utf8'));
  const run = options => readBrownExistingPipeline({ config, mondayLiveRefresh, now: NOW, ...options });
  return { config, mondayLiveRefresh, preview, analysis, previewPath, analysisPath, runtimeRoot, run };
}

test('fresh complete live sources produce at most ten actionable existing CRM rows', async t => {
  const f = await fixture(t);
  const result = await f.run();
  assert.equal(result.status, 'READY');
  assert.equal(result.observedAt, NOW.toISOString());
  assert.equal(result.source.matchedCurrentRefresh, true);
  assert.equal(result.source.actionableRows, 12);
  assert.equal(result.rows.length, 10);
  assert.equal(result.qualifiedLeadCount, null);
  assert.deepEqual(result.safety, { mondayWrites: 0, externalSends: 0, credentialsRead: 0, filesWritten: 0 });
  for (const row of result.rows) {
    assert.equal(row.classification, 'existing_pipeline');
    assert.equal(row.candidateOwner, 'Brown: verify existing owner');
    assert.equal(Object.hasOwn(row, 'route'), false);
    assert.match(row.mondayUrl, /^https:\/\/i-feel\.monday\.com\/boards\/2732725332\/pulses\/\d+$/);
    assert.deepEqual(row.proposedRepairs, ['ASSIGN_OWNER', 'SET_TIMELINE', 'REVIEW_STATUS_AND_NEXT_ACTION', 'REVIEW_FOR_CLOSE_OR_HANDOFF']);
  }
  assert.equal(JSON.stringify(result).includes('synthetic-read-token'), false);
  assert.equal(JSON.stringify(result).includes(f.runtimeRoot), false);
});

test('absence of a configured live bridge is explicit and does not read runtime paths', async () => {
  const result = await readBrownExistingPipeline({ config: {}, now: NOW });
  assert.equal(result.status, 'NOT_CONFIGURED');
  assert.equal(result.rows.length, 0);
});

test('stale source cannot be rejuvenated by fresh filesystem modification times', async t => {
  const f = await fixture(t, { now: new Date('2026-11-30T03:00:00Z') });
  await utimes(f.previewPath, NOW, NOW);
  await utimes(f.analysisPath, NOW, NOW);
  const result = await f.run();
  assert.equal(result.status, 'BLOCKED');
  assert.deepEqual(result.blockers, ['EXISTING_PIPELINE_CURRENT_REFRESH_REQUIRED']);
  assert.equal(result.observedAt, null);
});

test('current refresh with a copied old preview stays blocked', async t => {
  const f = await fixture(t);
  f.preview.generatedAt = '2026-12-01T03:00:00.000Z';
  await writeFile(f.previewPath, JSON.stringify(f.preview));
  const result = await f.run();
  assert.deepEqual(result.blockers, ['EXISTING_PIPELINE_PREVIEW_MISMATCH']);
  assert.deepEqual(result.rows, []);
});

test('wrong board, incomplete pagination and mismatched source counts fail closed', async t => {
  const f = await fixture(t);
  for (const mutate of [
    preview => { preview.boardId = '999'; },
    preview => { preview.source.paginationComplete = false; },
    preview => { preview.source.uniqueItemCount -= 1; },
    preview => { preview.summary.actionableRows -= 1; },
  ]) {
    const preview = structuredClone(f.preview);
    mutate(preview);
    await writeFile(f.previewPath, JSON.stringify(preview));
    const result = await f.run();
    assert.equal(result.status, 'BLOCKED');
    assert.deepEqual(result.rows, []);
  }
});

test('saved analysis must match the successfully read current refresh', async t => {
  const f = await fixture(t);
  f.analysis.generatedAt = '2026-12-02T02:59:00.000Z';
  await writeFile(f.analysisPath, JSON.stringify(f.analysis));
  assert.deepEqual((await f.run()).blockers, ['EXISTING_PIPELINE_ANALYSIS_MISMATCH']);
});

test('all source rows are validated, including duplicates or contact fields beyond the top ten', async t => {
  const f = await fixture(t);
  for (const mutate of [
    row => { row.mondayItemId = '1'; },
    row => { row.email = 'private@example.invalid'; },
    row => { row.status = 'private@example.invalid'; },
    row => { row.status = '050-123-4567'; },
    row => { row.proposedRepairs = ['SEND_CUSTOMER_MESSAGE']; },
  ]) {
    const preview = structuredClone(f.preview);
    mutate(preview.rows[11]);
    await writeFile(f.previewPath, JSON.stringify(preview));
    const result = await f.run();
    assert.deepEqual(result.blockers, ['EXISTING_PIPELINE_ROW_INVALID']);
    assert.deepEqual(result.rows, []);
    assert.equal(JSON.stringify(result).includes('private@'), false);
  }
});

test('a missing, malformed, oversized or symlinked source yields a bounded blocker', async t => {
  const f = await fixture(t);
  await rm(f.previewPath);
  assert.deepEqual((await f.run()).blockers, ['EXISTING_PIPELINE_SOURCE_UNAVAILABLE']);
  await writeFile(f.previewPath, '{');
  assert.deepEqual((await f.run()).blockers, ['EXISTING_PIPELINE_SOURCE_UNAVAILABLE']);
  await writeFile(f.previewPath, ' '.repeat(4 * 1024 * 1024 + 1));
  assert.deepEqual((await f.run()).blockers, ['EXISTING_PIPELINE_SOURCE_TOO_LARGE']);
  await rm(f.previewPath);
  try { await symlink(f.analysisPath, f.previewPath); }
  catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    t.skip('Windows account cannot create file symlinks; run this path-safety case on a symlink-capable host');
    return;
  }
  assert.deepEqual((await f.run()).blockers, ['EXISTING_PIPELINE_SOURCE_PATH_INVALID']);
});

test('writes-enabled configuration or failed refresh cannot release existing-pipeline work', async t => {
  const f = await fixture(t);
  const unsafeConfig = structuredClone(f.config);
  unsafeConfig.connections.monday.writesAllowed = true;
  assert.deepEqual((await f.run({ config: unsafeConfig })).blockers, ['EXISTING_PIPELINE_CONFIG_INVALID']);
  assert.deepEqual((await f.run({ mondayLiveRefresh: null })).blockers, ['EXISTING_PIPELINE_CURRENT_REFRESH_REQUIRED']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readRoleKnowledge, roleKnowledgeCli } from '../.claude/skills/ai-marketing-manager/scripts/read-role-knowledge.mjs';
const cli = fileURLToPath(new URL('../.claude/skills/ai-marketing-manager/scripts/read-role-knowledge.mjs', import.meta.url));
const sha = b => createHash('sha256').update(b).digest('hex');
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'role-knowledge-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'Knowledge', 'Agents', '2026-12-05');
  await mkdir(join(dir, 'h03'), { recursive: true });
  const packet = JSON.stringify({ schemaVersion: 1, role: 'H03', sourceDate: '2026-12-05',
    status: 'DRAFT_KNOWLEDGE_NOT_POLICY', sources: [{ sourceDate: '2012-01-01', summary: 'Historical only' }], limits: ['No action authority'] });
  const manifest = JSON.stringify({ schemaVersion: 1, roles: [{ role: 'H03', runtimeEvidencePath: 'h03/evidence.json' }],
    files: [{ path: 'h03/evidence.json', bytes: Buffer.byteLength(packet), sha256: sha(packet) }] });
  await writeFile(join(dir, 'h03', 'evidence.json'), packet);
  await writeFile(join(dir, 'manifest.json'), manifest);
  const configPath = join(root, 'private.json');
  const config = { VAULT_ROOT: root, secret: 'PRIVATE_SENTINEL_NEVER_PRINT',
    agentKnowledge: { enabled: true, release: '2026-12-05', manifestSha256: sha(manifest) } };
  await writeFile(configPath, '\uFEFF' + JSON.stringify(config));
  return { root, dir, configPath, config };
}
test('CLI exposes only a verified role packet and leaves the private config untouched', async t => {
  const f = await setup(t), before = await readFile(f.configPath);
  const run = spawnSync(process.execPath, [cli, '--config', f.configPath, '--role', 'H03'], { encoding: 'utf8' });
  assert.equal(run.status, 0); assert.equal(run.stderr, '');
  const result = JSON.parse(run.stdout);
  assert.equal(result.status, 'KNOWLEDGE_READY_FOR_REVIEW');
  assert.equal(result.content.role, 'H03');
  assert.equal(result.content.sources[0].sourceDate, '2012-01-01');
  assert.equal(result.automaticConsumptionProven, false);
  assert.ok(!run.stdout.includes(f.config.secret));
  assert.deepEqual(await readFile(f.configPath), before);
});
test('wrong role, changed packet and disabled config never expose partial knowledge', async t => {
  const f = await setup(t);
  assert.equal((await readRoleKnowledge({ configPath: f.configPath, role: 'SERVICE' })).content, null);
  await writeFile(join(f.dir, 'h03', 'evidence.json'), '{"private":"UNTRUSTED_EDIT"}');
  assert.equal((await readRoleKnowledge({ configPath: f.configPath, role: 'H03' })).status, 'KNOWLEDGE_INVALID_OR_MISSING');
  f.config.agentKnowledge.enabled = false; await writeFile(f.configPath, JSON.stringify(f.config));
  assert.equal((await readRoleKnowledge({ configPath: f.configPath, role: 'H03' })).status, 'KNOWLEDGE_DISABLED');
});
test('invalid, oversized and missing config errors are bounded and do not echo private values', async t => {
  const f = await setup(t);
  for (const data of ['{"secret":"PRIVATE_SENTINEL_NEVER_PRINT",', 'x'.repeat(262145)]) {
    await writeFile(f.configPath, data);
    const result = await readRoleKnowledge({ configPath: f.configPath, role: 'H03' });
    assert.equal(result.status, 'KNOWLEDGE_CONFIG_UNAVAILABLE'); assert.equal(result.content, null);
    assert.ok(!JSON.stringify(result).includes('PRIVATE_SENTINEL'));
  }
  assert.equal((await readRoleKnowledge({ configPath: join(f.root, 'missing'), role: 'H03' })).status, 'KNOWLEDGE_CONFIG_UNAVAILABLE');
  assert.equal((await readRoleKnowledge({ configPath: 'relative.json', role: 'H03' })).status, 'KNOWLEDGE_CONFIG_INVALID');
});
test('CLI rejects unknown or duplicate flags without echoing arguments', async () => {
  for (const args of [[], ['--config', 'SECRET', '--config', 'SECRET'], ['--role', 'H03', '--send', 'SECRET']]) {
    const result = await roleKnowledgeCli(args);
    assert.equal(result.code, 2); assert.equal(result.result.content, null);
    assert.ok(!JSON.stringify(result).includes('SECRET'));
  }
});

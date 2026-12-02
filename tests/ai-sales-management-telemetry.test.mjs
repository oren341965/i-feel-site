import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { PassThrough } from 'node:stream';

import {
  localDateKey,
  runPowerShell,
  runManagedMorning,
} from '../.claude/skills/ai-sales-manager/scripts/run-morning-managed.mjs';
import { evaluateBusinessTarget }
  from '../.claude/skills/google-ads-manager/scripts/decision-readiness.mjs';

function accepted(envelope, changes = {}) {
  return { ok: true, run: { id: 1, capabilitySlug: 'ai-sales-manager',
    runKey: envelope.runKey, status: envelope.status, ...changes } };
}

import { runH02ParentPilot } from '../.claude/skills/ai-sales-manager/scripts/run-assigned-google-ads-readonly.mjs';

const approvedBusinessTarget = {
  schemaVersion: 1,
  weeklyNewQualifiedTargets: { villas: 4, electricalContractors: 2, bmsNewCompanies: 3, totalMinimum: 9 },
};

test('Oct24 template reports nine and ILS4000 without extending Ads write authority', async () => {
  const template = JSON.parse(await readFile(new URL(
    '../.claude/skills/ai-sales-manager/runtime/config.example.json', import.meta.url,
  ), 'utf8'));
  assert.deepEqual(template.marketingDecision.businessTarget, approvedBusinessTarget);
  assert.equal(template.paidMediaBudget.monthlyCapNis, 4000);
  assert.equal(template.maturity, 0);
  assert.equal(template.connections.googleAds.writeEnabled, false);
  assert.equal(template.connections.monday.writesAllowed, false);
  assert.equal(template.paidMediaBudget.automaticBudgetIncreaseAllowed, false);
  const target = evaluateBusinessTarget(template.marketingDecision);
  assert.equal(target.minimum, 9);
  assert.equal(target.writePolicy.holdAt, 5);
  assert.deepEqual(target.blockers, ['POLICY_TARGET_MISMATCH']);
});

test('managed morning uses one stable Jerusalem-local run key and sanitized counters', async () => {
  const calls = [];
  const result = await runManagedMorning({
    configPath: 'test-config.json',
    now: new Date('2026-09-01T21:30:00.000Z'),
    manager: async () => ({ mode: 'DRY_RUN', customerName: 'must-not-leave-host' }),
    reporter: async (envelope) => { calls.push(structuredClone(envelope)); return accepted(envelope); },
  });

  assert.equal(localDateKey(new Date('2026-09-01T21:30:00.000Z')), '20260902');
  assert.deepEqual(calls.map(({ status }) => status), ['running', 'succeeded']);
  assert.equal(calls[0].runKey, 'morning-sales-20260902');
  assert.equal(calls[1].runKey, calls[0].runKey);
  assert.equal(calls[1].reads, 1);
  assert.equal(calls[1].errors, 0);
  assert.equal(JSON.stringify(calls).includes('must-not-leave-host'), false);
  assert.equal(result.managementTelemetry.externalWrites, 0);
  assert.equal(result.managementTelemetry.externalSends, 0);
});

test('managed morning reports exactly one failed terminal state when the manager fails', async () => {
  const calls = [];
  await assert.rejects(
    runManagedMorning({
      now: new Date('2026-09-01T03:00:00.000Z'),
      manager: async () => { throw new Error('customer-specific local failure'); },
      reporter: async (envelope) => { calls.push(structuredClone(envelope)); return accepted(envelope); },
    }),
    /customer-specific local failure/,
  );

  assert.deepEqual(calls.map(({ status }) => status), ['running', 'failed']);
  assert.equal(calls[1].runKey, calls[0].runKey);
  assert.equal(calls[1].errors, 1);
  assert.equal(JSON.stringify(calls).includes('customer-specific'), false);
});

test('managed morning does not run the manager when the running envelope is rejected', async () => {
  let managerCalls = 0;
  await assert.rejects(
    runManagedMorning({
      manager: async () => { managerCalls += 1; },
      reporter: async () => { throw new Error('management unavailable'); },
    }),
    /management unavailable/,
  );
  assert.equal(managerCalls, 0);
});

test('management telemetry process is killed and fails closed after the bounded timeout', async () => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killCalls = 0;
  child.kill = () => { child.killCalls += 1; };

  await assert.rejects(
    runPowerShell('telemetry.ps1', [], {
      spawnImpl: () => child,
      timeoutMs: 10,
    }),
    /timed out after 10 ms/,
  );
  assert.equal(child.killCalls, 1);
});

test('Oren runtime installer previews successfully under Windows PowerShell 5.1', {
  skip: process.platform !== 'win32',
}, async (t) => {
  const repository = resolve(import.meta.dirname, '..');
  const fixture = await mkdtemp(resolve(tmpdir(), 'ifeel-sales-installer-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const vault = resolve(fixture, 'vault');
  await mkdir(resolve(vault, '.obsidian'), { recursive: true });

  const result = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', resolve(repository, 'scripts/workstations/install-oren-sales-runtime.ps1'),
    '-RepositoryPath', repository,
    '-RuntimeRoot', resolve(fixture, 'runtime'),
    '-VaultRoot', vault,
    '-WhatIf',
  ], { encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No Task Scheduler job or external write was installed\./);
});

test('Oren runtime installer writes BOM-free JSON under Windows PowerShell 5.1', {
  skip: process.platform !== 'win32',
}, async (t) => {
  const repository = resolve(import.meta.dirname, '..');
  const fixture = await mkdtemp(resolve(tmpdir(), 'ifeel-sales-installer-json-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const vault = resolve(fixture, 'vault');
  const runtime = resolve(fixture, 'runtime');
  await mkdir(resolve(vault, '.obsidian'), { recursive: true });
  await mkdir(resolve(runtime, 'config'), { recursive: true });
  const seed = JSON.parse(await readFile(resolve(
    repository,
    '.claude/skills/ai-sales-manager/runtime/config.example.json',
  ), 'utf8'));
  seed.paidMediaBudget.monthlyCapNis = 1800;
  seed.marketingDecision.businessTarget = {
    schemaVersion: 1,
    weeklyNewQualifiedTargets: { villas: 3, electricalContractors: 3, bmsNewCompanies: 3, totalMinimum: 9 },
  };
  seed.marketingDecision.authorizationExpiresAt = '2025-01-01T00:00:00.000Z';
  seed.marketingDecision.mode = 'PREVIEW';
  await writeFile(resolve(runtime, 'config/config.json'), JSON.stringify(seed), 'utf8');

  const result = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', resolve(repository, 'scripts/workstations/install-oren-sales-runtime.ps1'),
    '-RepositoryPath', repository,
    '-RuntimeRoot', runtime,
    '-VaultRoot', vault,
  ], { encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  const configBytes = await readFile(resolve(runtime, 'config/config.json'));
  const reportBytes = await readFile(resolve(runtime, 'logs/installation-status.json'));
  assert.notDeepEqual([...configBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.notDeepEqual([...reportBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const config = JSON.parse(configBytes.toString('utf8'));
  const report = JSON.parse(reportBytes.toString('utf8'));
  assert.equal(config.maturity, 0);
  assert.equal(config.paidMediaBudget.monthlyCapNis, 1800);
  assert.equal(config.connections.monday.writesAllowed, false);
  assert.equal(config.capacity.responseSlaMaxBusinessHours, 4);
  assert.equal(config.capacity.plansToProposalMaxBusinessDays, 7);
  assert.equal(config.capacity.activeUnownedLeadThreshold, 5);
  assert.equal(config.capacity.followupBacklogThreshold, 20);
  assert.equal(config.capacity.criticalUnattendedServiceThreshold, 0);
  assert.deepEqual(config.capacity.urgentAlerts.capacityRecipients, ['oren']);
  assert.deepEqual(config.capacity.urgentAlerts.serviceRiskRecipients, ['oren', 'arik']);
  assert.equal(config.capacity.urgentAlerts.externalSendEnabled, false);
  assert.deepEqual(config.marketingDecision.businessTarget, seed.marketingDecision.businessTarget);
  assert.equal(config.marketingDecision.authorizationExpiresAt, seed.marketingDecision.authorizationExpiresAt);
  assert.equal(config.marketingDecision.mode, 'PREVIEW');
  assert.equal(config.connections.googleAds.writeEnabled, false);
  assert.equal(report.external_actions_performed, false);
  assert.equal(report.task_scheduler_installed, false);
});

test('installer preserves targets atomically across upgrades and supplies missing defaults', {
  skip: process.platform !== 'win32',
}, async (t) => {
  const repository = resolve(import.meta.dirname, '..');
  const fixture = await mkdtemp(resolve(tmpdir(), 'ifeel-sales-owner-target-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const vault = resolve(fixture, 'vault');
  await mkdir(resolve(vault, '.obsidian'), { recursive: true });
  const template = JSON.parse(await readFile(resolve(
    repository, '.claude/skills/ai-sales-manager/runtime/config.example.json',
  ), 'utf8'));
  const cases = [
    { name: 'new', fresh: true, expected: approvedBusinessTarget },
    { name: 'missing', expected: approvedBusinessTarget },
    { name: 'approved', existing: approvedBusinessTarget, expected: approvedBusinessTarget },
    { name: 'incomplete', existing: { schemaVersion: 1 }, expected: { schemaVersion: 1 } },
    { name: 'null', existing: null, expected: null },
  ];
  for (const entry of cases) {
    const runtime = resolve(fixture, entry.name);
    if (!entry.fresh) {
      await mkdir(resolve(runtime, 'config'), { recursive: true });
      const seed = structuredClone(template);
      delete seed.marketingDecision.businessTarget;
      if (Object.hasOwn(entry, 'existing')) seed.marketingDecision.businessTarget = entry.existing;
      await writeFile(resolve(runtime, 'config/config.json'), JSON.stringify(seed), 'utf8');
    }
    for (let pass = 0; pass < 2; pass += 1) {
      const result = spawnSync('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', resolve(repository, 'scripts/workstations/install-oren-sales-runtime.ps1'),
        '-RepositoryPath', repository, '-RuntimeRoot', runtime, '-VaultRoot', vault,
      ], { encoding: 'utf8' });
      assert.equal(result.status, 0, `${entry.name} pass ${pass}: ${result.stderr}`);
      const config = JSON.parse(await readFile(resolve(runtime, 'config/config.json'), 'utf8'));
      assert.deepEqual(config.marketingDecision.businessTarget, entry.expected, entry.name);
      assert.equal(config.paidMediaBudget.monthlyCapNis, 4000);
      assert.equal(config.connections.googleAds.writeEnabled, false);
      assert.equal(config.connections.monday.writesAllowed, false);
      assert.equal(config.maturity, 0);
      const target = evaluateBusinessTarget(config.marketingDecision);
      if (entry.name === 'incomplete' || entry.name === 'null') {
        assert.equal(target.status, 'INVALID');
      } else {
        assert.equal(target.minimum, 9);
        assert.equal(target.writePolicy.holdAt, 5);
      }
      const report = JSON.parse(await readFile(resolve(runtime, 'logs/installation-status.json'), 'utf8'));
      assert.equal(report.task_scheduler_installed, false);
      assert.equal(report.external_actions_performed, false);
    }
  }
});

test('closed daily records and invalid acknowledgements never rerun the manager', async (t) => {
  const cases = [
    ['failed daily record', e => accepted(e, { status: 'failed' })],
    ['succeeded daily record', e => accepted(e, { status: 'succeeded' })],
    ['foreign run', e => accepted(e, { runKey: 'different-run' })],
    ['foreign capability', e => accepted(e, { capabilitySlug: 'ai-service-manager' })],
    ['negative response', e => ({ ...accepted(e), ok: false })],
    ['missing response', () => undefined],
  ];
  for (const [name, response] of cases) await t.test(name, async () => {
    let calls = 0;
    await assert.rejects(runManagedMorning({
      manager: async () => { calls += 1; },
      reporter: async e => response(e),
    }), /did not acknowledge/);
    assert.equal(calls, 0);
  });
});

test('an explicit recovery key is stable across start and finish', async () => {
  const events = [];
  const key = 'morning-sales-20261130-recovery-1';
  const result = await runManagedMorning({
    now: new Date('2026-11-30T15:00:00Z'), runKey: key,
    manager: async () => ({ mode: 'DRY_RUN' }),
    reporter: async e => { events.push(e); return accepted(e); },
  });
  assert.deepEqual(events.map(e => [e.runKey,e.status]), [[key,'running'],[key,'succeeded']]);
  assert.equal(result.managementTelemetry.runKey,key);
  assert.equal(result.managementTelemetry.runId,1);
});

test('a conflicting terminal receipt cannot be reported as success', async () => {
  const events = [];
  await assert.rejects(runManagedMorning({
    manager: async () => ({ mode:'DRY_RUN' }),
    reporter: async e => {
      events.push(e.status);
      return accepted(e, { status:e.status === 'succeeded' ? 'failed' : e.status });
    },
  }), /did not acknowledge/);
  assert.deepEqual(events,['running','succeeded']);
});

test('invalid explicit keys fail before any telemetry or manager call', async () => {
  for (const runKey of ['', 'bad/key', 'x'.repeat(161), 123]) {
    let calls = 0;
    await assert.rejects(runManagedMorning({
      runKey, manager:async()=>{calls+=1;}, reporter:async()=>{calls+=1;},
    }), /Invalid managed morning run key/);
    assert.equal(calls,0);
  }
});

test('CLI passes explicit run keys through validation before using credentials', () => {
  const result=spawnSync(process.execPath,[
    '.claude/skills/ai-sales-manager/scripts/run-morning-managed.mjs',
    '--run-key','bad/key',
  ],{cwd:resolve(import.meta.dirname,'..'),encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Invalid managed morning run key/);
});

test('H02 executes the existing Ads child through authenticated parent receipts', async (t) => {
  const f = await h02Fixture(t);
  const result = await runH02ParentPilot(f.options);
  assert.equal(result.status, 'succeeded');
  assert.equal(result.execution, 'manual');
  assert.equal(result.independentWorker, false);
  assert.equal(result.ack.runId, result.result.runId);
  assert.equal(result.parentCapability, 'ai-sales-manager');
  assert.equal(result.result.summary.campaignRows, 1);
  assert.equal(result.qualifiedLeadOutcome, 'NOT_ASSESSED');
  assert.match(result.result.evidenceRef, /^monday:5756661073:brown:h02:sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result).includes('private-campaign'), false);
  assert.equal(JSON.stringify(result).includes('private-service-account'), false);
  assert.equal(f.calls.collector, 1);
});

async function h02Fixture(t, options = {}) {
  const runtime = await mkdtemp(resolve(tmpdir(), 'ifeel-h02-receipt-'));
  t.after(() => rm(runtime, { recursive: true, force: true }));
  const configPath = resolve(runtime, 'config.json');
  await writeFile(configPath, JSON.stringify({ maturity: 0, runtimeRoot: runtime }));
  const now = new Date('2026-11-30T16:00:00Z');
  const calls = { collector: 0, reporter: [] };
  const evidence = {
    mode: 'READ_ONLY', maturity: 0, period: 'LAST_30_DAYS',
    connection: { status: 'CONNECTED_READ_ONLY', accessible: true,
      accountId: '2514971872', evidenceTime: now.toISOString(), serviceAccount: 'private-service-account' },
    account: { id: '2514971872' },
    campaigns: [{ id: '123', name: 'private-campaign' }], searchTerms: [],
    safety: { mutationMethodsAvailable: false, platformWrites: 0, budgetChanges: 0, externalSends: 0 },
  };
  return { runtime, calls, evidence, options: {
    assignmentId: '5756661073', runKey: 'brown-h02-5756661073-pilot-test',
    configPath, now, clock: () => now,
    collector: async () => {
      calls.collector += 1;
      if (options.collectorError) throw new Error('private-customer secret-value');
      return options.evidence ? options.evidence(evidence) : evidence;
    },
    reporter: async e => {
      calls.reporter.push(e);
      return options.receipt ? options.receipt(e) : h02Accepted(e);
    },
  } };
}

function h02Accepted(e, overrides = {}) {
  return { ok: true, run: { id: 42, capabilitySlug: 'ai-sales-manager',
    hostSlug: 'desktop-d1d7o8u', runKey: e.runKey, status: e.status, ...overrides } };
}

test('H02 refuses a wrong host, scope, key, status or run identity before reading Ads', async t => {
  for (const change of [
    {hostSlug:'different-host'}, {capabilitySlug:'google-ads-manager'},
    {runKey:'different-run'}, {status:'succeeded'}, {id:0},
  ]) await t.test(JSON.stringify(change), async t => {
    const f = await h02Fixture(t, {receipt:e=>h02Accepted(e,change)});
    await assert.rejects(runH02ParentPilot(f.options),/H02_AUTHENTICATED_RECEIPT_MISMATCH/);
    assert.equal(f.calls.collector,0);
  });
});

test('H02 retains the first attempt and never duplicates completed or ambiguous work', async t => {
  const f = await h02Fixture(t);
  await runH02ParentPilot(f.options);
  const count=f.calls.reporter.length;
  await assert.rejects(runH02ParentPilot(f.options),/H02_EXISTING_ATTEMPT_RECONCILE_FIRST/);
  assert.equal(f.calls.collector,1);
  assert.equal(f.calls.reporter.length,count);
});

test('H02 serializes simultaneous submissions using a durable local receipt', async t => {
  const f=await h02Fixture(t);
  const results=await Promise.allSettled([runH02ParentPilot(f.options),runH02ParentPilot(f.options)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.calls.collector,1);
});

test('H02 refuses stale evidence, wrong accounts and any mutation claim', async t => {
  for(const patch of [
    d=>({...d,connection:{...d.connection,evidenceTime:'2026-11-29T00:00:00Z'}}),
    d=>({...d,connection:{...d.connection,accountId:'999'}}),
    d=>({...d,safety:{...d.safety,platformWrites:1}}),
    d=>({...d,campaigns:[...d.campaigns,...d.campaigns]}),
  ]) await t.test('invalid evidence',async t=>{
    const f=await h02Fixture(t,{evidence:patch});
    await assert.rejects(runH02ParentPilot(f.options),/H02_(READ_ONLY_EVIDENCE_INVALID|CAMPAIGN_RECONCILIATION_FAILED)/);
    assert.deepEqual(f.calls.reporter.map(e=>e.status),['running','failed']);
  });
});

test('H02 preserves acknowledged failure but redacts private collector errors',async t=>{
  const f=await h02Fixture(t,{collectorError:true});
  await assert.rejects(runH02ParentPilot(f.options),/H02_READ_OR_REPORT_FAILED/);
  const stored=await readFile(resolve(f.runtime,'state/assignment-receipts',f.options.runKey+'.json'),'utf8');
  assert.equal(JSON.parse(stored).status,'failed');
  assert.equal(stored.includes('private-customer'),false);
  assert.equal(stored.includes('secret-value'),false);
});

test('H02 terminal identity conflict cannot become success or trigger a fresh attempt',async t=>{
  const f=await h02Fixture(t,{receipt:e=>h02Accepted(e,{id:e.status==='running'?42:43})});
  await assert.rejects(runH02ParentPilot(f.options),/H02_AUTHENTICATED_RECEIPT_MISMATCH/);
  await assert.rejects(runH02ParentPilot(f.options),/H02_EXISTING_ATTEMPT_RECONCILE_FIRST/);
  assert.equal(f.calls.collector,1);
});

test('H02 validates assignment correlation before creating local or remote state',async t=>{
  const f=await h02Fixture(t);
  await assert.rejects(runH02ParentPilot({...f.options,runKey:'brown-h02-other-task'}),/H02_ASSIGNMENT_INPUT_INVALID/);
  assert.equal(f.calls.collector,0);
  assert.deepEqual(f.calls.reporter,[]);
});

test('H02 rejects alternate-stream filename syntax before creating state', async t => {
  const f=await h02Fixture(t);
  await assert.rejects(runH02ParentPilot({...f.options,runKey:f.options.runKey+':stream'}),/H02_ASSIGNMENT_INPUT_INVALID/);
  assert.deepEqual(f.calls.reporter,[]);
  assert.equal(f.calls.collector,0);
});


test('managed CLI reaches enabled Brown workers and reports terminal failure without an import deadlock', async (t) => {
  const { pathToFileURL } = await import('node:url');
  const repository = resolve(import.meta.dirname, '..');
  const fixture = await mkdtemp(resolve(tmpdir(), 'ifeel-brown-cli-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const vault = resolve(fixture, 'vault');
  await mkdir(resolve(vault, '.obsidian'), { recursive: true });
  const config = JSON.parse(await readFile(resolve(repository,
    '.claude/skills/ai-sales-manager/runtime/config.example.json'), 'utf8'));
  config.runtimeRoot = resolve(fixture, 'runtime');
  config.VAULT_ROOT = vault;
  // Reach the real worker module, then fail closed before calendar/network/dispatch.
  config.brownWorkers = { enabled: true, mode: 'INVALID_TEST_MODE',
    executable: resolve(fixture, 'unused-engine'),
    telemetryCommandPath: resolve(fixture, 'telemetry.ps1') };
  const configPath = resolve(fixture, 'config.json');
  const telemetryLog = resolve(fixture, 'telemetry.jsonl');
  await writeFile(configPath, JSON.stringify(config));
  await writeFile(config.brownWorkers.telemetryCommandPath, '# inert test fixture\n');
  await writeFile(resolve(fixture, 'no-network.mjs'),
    "globalThis.fetch = () => { throw new Error('TEST_NETWORK_FORBIDDEN'); };\n");
  await writeFile(resolve(fixture, 'fake-telemetry.mjs'), [
    "import { EventEmitter } from 'node:events';",
    "import { PassThrough } from 'node:stream';",
    "import { appendFileSync } from 'node:fs';",
    "export function spawn(executable, args) {",
    "  if (executable !== 'powershell.exe') throw new Error('UNEXPECTED_CHILD');",
    "  const get = name => args[args.indexOf(name) + 1];",
    "  const child = new EventEmitter();",
    "  child.stdout = new PassThrough(); child.stderr = new PassThrough();",
    "  child.kill = () => {};",
    "  queueMicrotask(() => {",
    "    const run = { id: 1, capabilitySlug: get('--capability'),",
    "      runKey: get('--run-key'), status: get('--status') };",
    "    appendFileSync(process.env.BROWN_CLI_TEST_TELEMETRY_LOG, JSON.stringify(run) + '\\n');",
    "    child.stdout.end(JSON.stringify({ ok: true, run }));",
    "    child.stderr.end(); child.emit('close', 0);",
    "  });",
    "  return child;",
    "}",
  ].join('\n'));
  await writeFile(resolve(fixture, 'loader.mjs'), [
    "export async function resolve(specifier, context, nextResolve) {",
    "  if (specifier === 'node:child_process'",
    "      && /(?:run-morning-managed|managed-telemetry)\\.mjs$/.test(context.parentURL ?? '')) {",
    "    return { url: new URL('./fake-telemetry.mjs', import.meta.url).href, shortCircuit: true };",
    "  }",
    "  return nextResolve(specifier, context);",
    "}",
  ].join('\n'));
  const result = spawnSync(process.execPath, [
    '--loader', pathToFileURL(resolve(fixture, 'loader.mjs')).href,
    '--import', pathToFileURL(resolve(fixture, 'no-network.mjs')).href,
    resolve(repository, '.claude/skills/ai-sales-manager/scripts/run-morning-managed.mjs'),
    '--config', configPath,
    '--telemetry-command', config.brownWorkers.telemetryCommandPath,
    '--run-key', 'brown-scheduled-cli-regression',
  ], { cwd: repository, encoding: 'utf8', timeout: 15_000,
    env: { ...process.env, BROWN_CLI_TEST_TELEMETRY_LOG: telemetryLog } });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /BROWN_CYCLE_CONFIG_INVALID/);
  const events = (await readFile(telemetryLog, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.map(({ status }) => status), ['running', 'failed']);
  assert.ok(events.every(({ runKey }) => runKey === 'brown-scheduled-cli-regression'));
});

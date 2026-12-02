import assert from 'node:assert/strict';
import test from 'node:test';
import { ROUTES, runBrownRoutes } from '../.claude/skills/ai-marketing-manager/scripts/route-lifecycle.mjs';

const at = '2026-11-30T07:00:00Z';
const now = Date.parse('2026-11-30T07:03:00Z');
const rec = (route, id = route) => ({
  route, id, intentId: `intent-${route}`, ownerAgent: 'brown',
  mode: 'report_only', assignedAt: at, dueAt: '2026-11-30T08:00:00Z'
});
const rawBinding = (route, execution = 'unattended') => ({
  executorId: `executor-${route}`, hostId: 'office', ownerAgent: 'brown',
  mode: 'report_only', execution, durableIdempotency: true,
});
const rawReceipts = (id, b, extra = {}) => {
  const ack = { assignmentId: id, ownerAgent: 'brown', executorId: b.executorId,
    hostId: b.hostId, at, runId: `run-${id}`, mode: 'report_only', execution: b.execution };
  return { ack, result: { ...ack, at: '2026-11-30T07:01:00Z', status: 'succeeded',
    evidenceId: 'journal-1', externalWrites: 0, externalSends: 0, ...extra } };
};
const cell = (r, route) => r.rows.find(x => x.route === route);
const opts = { now, resolveBinding: async x => rawBinding(x), readReceipts: async () => ({}) };

test('covers the exact roster; registering a desk does not verify it', async () => {
  const r = await runBrownRoutes({ ...opts, assignments: [] });
  assert.equal(ROUTES.length, 15);
  assert.equal(new Set(ROUTES).size, 15);
  assert.equal(r.verifiedAutonomous, 0);
  assert.ok(r.rows.every(x => x.state === 'BLOCKED_NO_ASSIGNMENT'));
});

test('manual H01 receives credit only as manual; H02 needs an authorized binding', async () => {
  const r = await runBrownRoutes({ ...opts, assignments: [rec('H01'), rec('H02')],
    resolveBinding: async route => route === 'H01' ? rawBinding(route, 'manual') : null,
    readReceipts: async (id, b) => rawReceipts(id, b) });
  assert.equal(r.verifiedAutonomous, 0);
  assert.equal(r.manualPilots, 1);
  assert.equal(cell(r,'H02').state, 'BLOCKED_NO_AUTHORIZED_EXECUTOR');
});

test('dispatch via supplied idempotent adapter, then read authenticated result', async () => {
  let calls = 0;
  const readReceipts = async (id,b) => calls ? rawReceipts(id,b) : { verifiedEmpty: true };
  const r = await runBrownRoutes({ ...opts, assignments: [rec('H04')], readReceipts,
    enableDispatch: true, dispatchExisting: async x => {
      assert.equal(x.idempotencyKey, 'H04'); calls += 1;
    } });
  assert.equal(calls, 1);
  assert.equal(r.verifiedAutonomous, 1);
});

test('a dispatch promise by itself is not a receipt', async () => {
  const r = await runBrownRoutes({ ...opts, assignments: [rec('H03')], enableDispatch: true,
    readReceipts: async () => ({ verifiedEmpty: true }), dispatchExisting: async () => 'accepted' });
  assert.equal(cell(r,'H03').state, 'AWAITING_ACK');
});

test('wrong executor, wrong ID, earlier result and writes fail closed', async () => {
  for (const extra of [{executorId:'wrong'}, {runId:'wrong'}, {externalSends:1},
    {externalWrites:1}, {at:'2026-11-30T06:59:00Z'}]) {
    const r = await runBrownRoutes({ ...opts, assignments:[rec('H03')],
      readReceipts: async (id,b) => rawReceipts(id,b,extra) });
    assert.equal(cell(r,'H03').state,'BLOCKED_INVALID_RESULT');
  }
});

test('do not enqueue duplicates across routes or credit a shared executor twice', async () => {
  const d = await runBrownRoutes({ ...opts, assignments: [rec('V01','same'),rec('V02','same')] });
  assert.equal(cell(d,'V01').state, 'BLOCKED_DUPLICATE_ASSIGNMENT');
  assert.equal(cell(d,'V02').state, 'BLOCKED_DUPLICATE_ASSIGNMENT');
  const r = await runBrownRoutes({ ...opts, assignments: [rec('V01'),rec('V02')],
    resolveBinding: async () => rawBinding('shared'),
    readReceipts: async(id,b) => rawReceipts(id,b) });
  assert.equal(r.verifiedAutonomous,1);
  assert.equal(cell(r,'V02').state,'BLOCKED_SHARED_EXECUTION');
});

test('ambiguous transport errors and overdue ACKs do not trigger a second dispatch', async () => {
  let calls = 0;
  const r = await runBrownRoutes({ ...opts, assignments:[rec('H04')],
    readReceipts: async () => ({ verifiedEmpty:true }), enableDispatch:true,
    dispatchExisting: async () => { calls++; throw new Error('Timeout'); } });
  assert.equal(calls,1);
  assert.equal(cell(r,'H04').state,'BLOCKED_CHECK_EXISTING_RUN');
  const expired = await runBrownRoutes({ ...opts, now: Date.parse('2026-11-30T09:00:00Z'),
    assignments:[rec('H04')] });
  assert.equal(cell(expired,'H04').state,'BLOCKED_ACK_OVERDUE');
});

test('fresh post-dispatch time accepts a receipt produced after cycle start',async()=>{
 let time=now;let sent=false;
 const r=await runBrownRoutes({assignments:[rec('H04')],clock:()=>time,resolveBinding:async()=>rawBinding('H04'),
 readReceipts:async(id,b)=>sent?(()=>{const r=rawReceipts(id,b);r.ack.at=new Date(now+1000).toISOString();r.result.at=new Date(now+2000).toISOString();return r;})():{verifiedEmpty:true},
 enableDispatch:true,dispatchExisting:async()=>{sent=true;time=now+3000;}});
 assert.equal(r.verifiedAutonomous,1);
});

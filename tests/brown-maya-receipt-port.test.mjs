import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMayaReceiptPort } from '../.claude/skills/ai-marketing-manager/scripts/maya-receipt-port.mjs';

const task = { task_id: 'native-task', test_task: false };
const binding = { assignmentId:'brown-H03', route:'H03', mode:'report_only', execution:'manual', nativeTaskId:task.task_id,
  ownerAgent:'brown', executorId:'maya-review', hostId:'maya-host', serviceIdentityId:'maya-svc',
  reviewAttemptId:'review-1' };
const makeReceipt = (kind, changes = {}) => ({
  task_id:task.task_id, test_task:false, execution_mode:'READ_ONLY_REVIEW',
  execution_origin:'MAYA_WORKSTATION', service_identity_verified:true, service_identity_id:'maya-svc',
  maya_machine_id:'maya-host', external_actions_performed:false, monday_writes_performed:false,
  review_attempt_id:'review-1', message_id:`maya-${kind}`, message_type:`MAYA_SALES_TASK_${kind}`,
  event_at:kind === 'ACK' ? '2026-11-30T07:00:00Z' : '2026-11-30T07:01:00Z',
  execution_state:kind === 'ACK' ? 'MAYA_ACKNOWLEDGED' : 'MAYA_EXECUTED', ...changes
});
async function setup(t, rows, options = {}) {
  const dir = await mkdtemp(join(tmpdir(),'brown-maya-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  for(const [i,row] of rows.entries()) await writeFile(join(dir,`${i}.json`),JSON.stringify(row));
  return createMayaReceiptPort({configPath:'test-only',
    verifyWorkerReceipt:async () => options.proof !== false,
    bridge:{
      loadMayaBridgeConfig:async () => ({mayaToManager:dir}),
      readAssignedMayaTasks:async () => ({tasks:options.noTask ? [] : [{task}],warnings:[]}),
      reconcileMayaSalesTask:({assignment,responses})=>{
        assert.equal(assignment,task);
        const ack = responses.some(m=>m.message_type.endsWith('_ACK'));
        const result = responses.some(m=>m.message_type.endsWith('_RESULT'));
        return {read_only_review:{ack_received:ack,result_received:ack && result}, errors:[]};
      }
    }
  });
}

test('canonical Maya receipt is normalized as a manual review only',async t=>{
  const port=await setup(t,[makeReceipt('ACK'),makeReceipt('RESULT')]);
  const got=await port('brown-H03',binding);
  assert.equal(got.ack.assignmentId,'brown-H03');
  assert.equal(got.result.status,'succeeded');
  assert.equal(got.result.execution,'manual');
  assert.equal(got.result.externalSends,0);
  assert.equal(got.verifiedEmpty,undefined);
});
test('no authenticated journal means no receipt',async t=>{
  const port=await setup(t,[makeReceipt('ACK')],{proof:false});
  await assert.rejects(()=>port('brown-H03',binding),/MAYA_WORKER_JOURNAL_PROOF_MISSING/);
});
test('historic different attempt and foreign host never pass',async t=>{
  const port=await setup(t,[makeReceipt('ACK',{review_attempt_id:'old'}),makeReceipt('RESULT',{maya_machine_id:'other-host'})]);
  assert.deepEqual(await port('brown-H03',binding),{});
});
test('missing native assignment and non-manual bindings fail closed',async t=>{
  const port=await setup(t,[],{noTask:true});
  await assert.rejects(()=>port('brown-H03',binding),/MAYA_ASSIGNMENT_NOT_UNIQUE/);
  await assert.rejects(()=>port('brown-H03',{...binding,execution:'unattended'}),/MAYA_BOUND_READ_ONLY/);
});
test('results cannot be accepted without a matching ACK',async t=>{
  const port=await setup(t,[makeReceipt('RESULT')]);
  await assert.rejects(()=>port('brown-H03',binding),/MAYA_RECEIPT_CORRELATION_FAILED/);
});

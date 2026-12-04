import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {decodeOwnerRolloutWindow,verifyNativeScheduledTurn,runMayaReadOnlyWorkerCommand,invokeMayaTelemetry,classifyMayaTelemetryFailure,verifyClosedScheduledTurn,reconcileMayaFailedReview} from '../.claude/skills/ai-sales-manager/scripts/maya-review-worker.mjs';
import {validateMayaWorkerProof,readBrownMayaEvidence} from '../.claude/skills/ai-marketing-manager/scripts/maya-worker-evidence.mjs';
import {matchRunJournal,readRunJournal,inspectRunJournalHtml,inspectRunJournal} from '../.claude/skills/management-system-telemetry/scripts/run-journal.mjs';
import {createMayaSalesTask,createMayaSalesTaskAck,createMayaSalesTaskResult} from '../.claude/skills/ai-sales-manager/scripts/maya-vault-bridge.mjs';
const turn = '01a22c87-4d62-7410-b022-af7054f896ae', sha = x => createHash('sha256').update(x).digest('hex');
const zero = {externalSends:0,gmailMutations:0,mondayWrites:0};
test('bounded rollout discards a split UTF-8 record without increasing the limit or altering events', () => {
 const event = JSON.stringify({type:'event_msg',payload:{type:'task_started'}});
 const window = Buffer.concat([Buffer.from([0x90]),Buffer.from('partial\n'+event+'\n')]);
 assert.ok(Buffer.byteLength(window.toString('utf8')) > window.length);
 assert.equal(decodeOwnerRolloutWindow(window, 42),event+'\n');
 assert.equal(decodeOwnerRolloutWindow(Buffer.from(event+'\n')),event+'\n');
 assert.equal(decodeOwnerRolloutWindow(Buffer.from([0x90]),42),'');
 assert.throws(()=>decodeOwnerRolloutWindow(Buffer.from([0x90])),/encoded data/);
});
function startEvent(at, id=turn, trigger='automation_heartbeat_scheduled') {
 return {timestamp:at,type:'event_msg',payload:{type:'task_started',turn_id:id,turn_attribution:{turn_id:id,turn_trigger:trigger}}};
}
test('native scheduled proof rejects manual, expired, completed and superseded turns',()=>{
 const now = new Date('2026-11-30T13:00:00Z'), event = startEvent('2026-11-30T12:56:00Z');
 assert.equal(verifyNativeScheduledTurn(JSON.stringify(event),turn,now).trigger,'automation_heartbeat_scheduled');
 for(const log of [
  JSON.stringify(startEvent(event.timestamp,turn,'composer')),
  JSON.stringify(startEvent('2026-11-30T12:49:59Z')),
  JSON.stringify(startEvent('2026-11-30T13:01:00Z')),
  JSON.stringify(event)+'\n'+JSON.stringify({type:'event_msg',payload:{type:'task_complete',turn_id:turn}}),
  JSON.stringify(event)+'\n'+JSON.stringify(startEvent('2026-11-30T12:59:00Z','01a22c87-4d62-7410-b022-af7054f896af')),
 ]) assert.throws(()=>verifyNativeScheduledTurn(log,turn,now),/MAYA_/);
});
const expected = {runKey:'brown-journal-test',hostSlug:'maya-front-office',status:'succeeded',mode:'report_only',evidenceRef:'brown:h03:sha256:abc'};
const row = e => '<tr>'+['Maya '+e.runKey,e.hostSlug+' '+e.status,e.mode,'1s','3<!-- --> / <!-- -->0 / 0','0 / 0',e.evidenceRef,'30.11.2026'].map(v=>'<td>'+v+'</td>').join('')+'</tr>';
test('independent journal binds exact host, run key, mode, digest and zero actions',async()=>{
 assert.equal(matchRunJournal(row(expected),expected).runKey,expected.runKey);
 for(const html of [row({...expected,hostSlug:'other-host'}),row({...expected,evidenceRef:'other'}),row(expected)+row(expected),row({...expected,runKey:'prefix-'+expected.runKey}),row(expected).replace('0 / 0</td>','1 / 0</td>')]) {
  assert.throws(()=>matchRunJournal(html,expected),/MANAGEMENT_JOURNAL_/);
 }
 let calls=0;
 const got=await readRunJournal({baseUrl:'https://example.test',siteToken:'synthetic',expected,fetchImpl:async(url,options)=>{
  calls++;assert.equal(url.pathname,'/runs');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');return new Response(row(expected));
 }});
 assert.equal(got.verified,true);assert.equal(calls,1);
 await assert.rejects(()=>readRunJournal({baseUrl:'https://example.test',siteToken:'synthetic',expected,fetchImpl:async()=>new Response('denied',{status:403})}),/READ_FAILED/);
});
async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'maya-scheduled-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const vault=join(root,'vault'), runtime=join(root,'runtime'), inbox=join(vault,'AI-Sales','_bus','manager-to-maya'),outbox=join(vault,'AI-Sales','_bus','maya-to-manager');
 for(const dir of [join(vault,'.obsidian'),inbox,outbox,runtime]) await mkdir(dir,{recursive:true});
 const serviceIdentityId='synthetic-maya-test', identity={verified:true,identityId:serviceIdentityId,machineId:'desktop-3lu7bmr'};
 const configPath=join(runtime,'config.json');
 await writeFile(configPath,JSON.stringify({maturity:0,VAULT_ROOT:vault,runtimeRoot:runtime,identity:{role:'maya-agent',machineId:identity.machineId,serviceIdentityId,serviceIdentityVerified:true}}));
 const now=new Date(),task=createMayaSalesTask({task_id:'synthetic-scheduled-review',monday_board_id:'2732725332',monday_item_id:'1234567890',customer_name:'Synthetic fixture',current_sales_status:'Open',instruction:'Read only.',required_action:'Read current evidence only.',monday_item_source:'MONDAY_LIVE',monday_item_verified_at:now.toISOString(),test_task:false},{now});
 await writeFile(join(inbox,'task.json'),JSON.stringify(task));
 const native={...verifyNativeScheduledTurn(JSON.stringify(startEvent(new Date(now.getTime()-1000).toISOString())),turn,now),lockDigest:'a'.repeat(64)};
 const calls=[];
 const ports={host:'desktop-3lu7bmr',nativeContext:async()=>native,
  report:async(claim,suffix,status,evidenceRef,verify)=>{calls.push(suffix+':'+status);return {runId:1,runKey:claim.reviewAttemptId+'-'+suffix,status,evidenceRef,journal:{verified:verify===true}};},
  beginReview:async({taskId,evidence})=>{
   const message={...createMayaSalesTaskAck({assignment:task,messageId:'synthetic-review-ack',serviceIdentity:identity}),execution_mode:'READ_ONLY_REVIEW',review_attempt_id:evidence.reviewAttemptId};
   const path=join(outbox,'ack.json');await writeFile(path,JSON.stringify(message));return {ackWrite:{path}};
  },
  finishReview:async({taskId,evidence})=>{
   const message={...createMayaSalesTaskResult({assignment:task,messageId:'synthetic-review-result',serviceIdentity:identity,executionState:'MAYA_EXECUTED',result:'Synthetic reviewed evidence.',nextAction:'OWNER_REVIEW'}),execution_mode:'READ_ONLY_REVIEW',review_attempt_id:evidence.reviewAttemptId,
    read_only_evidence:{disposition:'REVIEWED',identity_verified_at:new Date().toISOString(),monday_verified_at:new Date().toISOString(),evidence_ref:'synthetic-reviewed-evidence'}};
   const path=join(outbox,'result.json');await writeFile(path,JSON.stringify(message));return {status:'READ_ONLY_REVIEWED',resultWrite:{path}};
  }};
 return {root,vault,runtime,configPath,task,native,ports,calls,serviceIdentityId,input:{turnId:turn,rolloutPath:'injected-test-only',safety:zero}};
}
test('same-turn native ACK/result proof reconciles through fresh independent manager journal reads',async t=>{
 const f=await fixture(t), args={configPath:f.configPath,taskId:f.task.task_id,input:f.input};
 const started=await runMayaReadOnlyWorkerCommand({...args,command:'begin-review'},f.ports);
 assert.equal(started.status,'READ_ONLY_ACKNOWLEDGED');assert.deepEqual(f.calls,['ack:running','ack:succeeded']);
 const end=await runMayaReadOnlyWorkerCommand({...args,command:'finish-review'},f.ports);
 assert.equal(end.status,'READ_ONLY_REVIEWED');assert.equal(end.business_task_completed,false);
 const path=join(f.vault,'AI-Sales','_bus','evidence','brown-h03',started.reviewAttemptId+'.json');
 const record=JSON.parse(await readFile(path,'utf8'));
 assert.equal(validateMayaWorkerProof(record,{serviceIdentityId:f.serviceIdentityId}).taskId,f.task.task_id);
 let reads=0;
 const report=await readBrownMayaEvidence({configPath:f.configPath,serviceIdentityId:f.serviceIdentityId,journalReader:async expected=>{reads++;return {verified:true,...expected};}});
 assert.equal(reads,3);assert.equal(report.status,'MAYA_SCHEDULED_REVIEW_VERIFIED');assert.equal(report.qualifiedLeadCount,null);
 await assert.rejects(()=>readBrownMayaEvidence({configPath:f.configPath,serviceIdentityId:f.serviceIdentityId,journalReader:async()=>{throw new Error('independent journal unavailable');}}),/unavailable/);
 await assert.rejects(()=>runMayaReadOnlyWorkerCommand({...args,command:'begin-review'},f.ports),/ALREADY_CLAIMED/);
 record.proof.native.trigger='composer';record.digest=sha(JSON.stringify(record.proof));
 assert.throws(()=>validateMayaWorkerProof(record,{serviceIdentityId:f.serviceIdentityId}),/INVALID/);
});
test('uncertain service failure retains claim and prevents retry or fabricated ACK',async t=>{
 const f=await fixture(t), args={configPath:f.configPath,taskId:f.task.task_id,input:f.input,command:'begin-review'};
 f.ports.report=async()=>{throw new Error('service unavailable');};
 await assert.rejects(()=>runMayaReadOnlyWorkerCommand(args,f.ports),/unavailable/);
 assert.deepEqual(await readdir(join(f.vault,'AI-Sales','_bus','maya-to-manager')),[]);
 await assert.rejects(()=>runMayaReadOnlyWorkerCommand(args,f.ports),/PRIOR_REVIEW_RECONCILIATION_REQUIRED/);
});
test('changed session lock and nonzero actions cannot finish a claimed review',async t=>{
 const f=await fixture(t), args={configPath:f.configPath,taskId:f.task.task_id,input:f.input};
 await runMayaReadOnlyWorkerCommand({...args,command:'begin-review'},f.ports);
 f.native.lockDigest='b'.repeat(64);
 await assert.rejects(()=>runMayaReadOnlyWorkerCommand({...args,command:'finish-review'},f.ports),/CLAIM_MISMATCH/);
 await assert.rejects(()=>runMayaReadOnlyWorkerCommand({...args,command:'finish-review',input:{...f.input,safety:{...zero,gmailMutations:1}}},f.ports),/ZERO_ACTION/);
 assert.equal((await readdir(join(f.vault,'AI-Sales','_bus','maya-to-manager'))).length,1);
});

test('telemetry failures disclose only allowlisted causes, never captured secrets',()=>{
  assert.equal(classifyMayaTelemetryFailure('{"error":"Management System rejected telemetry with HTTP 403"} bearer-secret',3),'MAYA_TELEMETRY_HTTP_403');
  assert.equal(classifyMayaTelemetryFailure('ConvertTo-SecureString: secret-value',1),'MAYA_TELEMETRY_DPAPI_FAILED');
  assert.equal(classifyMayaTelemetryFailure('Management System telemetry request failed',4),'MAYA_TELEMETRY_REQUEST_FAILED');
  assert.equal(classifyMayaTelemetryFailure('unknown password=do-not-return',1),'MAYA_TELEMETRY_EXIT_1');
  assert.equal(classifyMayaTelemetryFailure('MANAGEMENT_JOURNAL_BINDING_MISMATCH',4),'MAYA_TELEMETRY_MANAGEMENT_JOURNAL_BINDING_MISMATCH');
});

test('real Windows telemetry subprocess preserves HTTP cause, handles BOM and detects missing wrapper',
  {skip:process.platform!=='win32'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'maya-telemetry-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const wrapper=join(root,'safe test wrapper.ps1');
  await writeFile(wrapper,`[Console]::Error.WriteLine('{"ok":false,"error":"Management System rejected telemetry with HTTP 403"}')
[Console]::Error.WriteLine('private-secret-must-not-escape')
exit 3`);
  await assert.rejects(()=>invokeMayaTelemetry(wrapper,[]),e=>e.message==='MAYA_TELEMETRY_HTTP_403');
  await writeFile(wrapper,`[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::Write([char]0xFEFF + '{"ok":true}')`);
  assert.equal((await invokeMayaTelemetry(wrapper,[])).ok,true);
  await assert.rejects(()=>invokeMayaTelemetry(join(root,'missing.ps1'),[]),/WRAPPER_MISSING/);
});

async function failedFixture(t) {
  const f=await fixture(t), normalReport=f.ports.report;
  f.ports.report=async()=>{throw new Error('MAYA_TELEMETRY_HTTP_403');};
  const args={configPath:f.configPath,taskId:f.task.task_id,input:f.input,command:'begin-review'};
  await assert.rejects(()=>runMayaReadOnlyWorkerCommand(args,f.ports),/HTTP_403/);
  const directory=join(f.runtime,'state','maya-read-only-reviews'), file=(await readdir(directory))[0], path=join(directory,file);
  const original=await readFile(path),claim=JSON.parse(original);
  assert.equal(claim.phase,'CLAIMED');assert.equal(claim.failure.code,'MAYA_TELEMETRY_HTTP_403');
  f.ports.report=normalReport;
  const completed={timestamp:new Date().toISOString(),type:'event_msg',payload:{type:'task_complete',turn_id:turn}};
  const transcript=JSON.stringify(startEvent(f.native.startedAt))+'\n'+JSON.stringify(completed);
  const receipt=(c,d)=>({verified:true,runKey:c.reviewAttemptId+'-ack',hostSlug:'maya-front-office',status:'failed',
    mode:'report_only',evidenceRef:'brown:h03:failed-before-ack:sha256:'+d,externalWrites:0,externalSends:0,observedAt:new Date().toISOString()});
  const maintenance={host:'desktop-3lu7bmr',requireNoSessionLock:async()=>{},readOwnerRollout:async()=>transcript,
    inspectReceipt:async runKey=>({inspectionVerified:true,found:false,runKey,hostSlug:'maya-front-office',observedAt:new Date().toISOString()}),
    reportFailedAttempt:async(c,d)=>receipt(c,d)};
  return {...f,path,original,claim,transcript,receipt,maintenance,reconcileArgs:{
    configPath:f.configPath,taskId:f.task.task_id,input:{...f.input,claimSha256:sha(original)}}};
}

test('completed-turn verification rejects absent completion, changed event and later owner turn',async t=>{
  const f=await failedFixture(t);
  assert.equal(verifyClosedScheduledTurn(f.transcript,f.claim).finishedAt.length,24);
  for(const text of [
    JSON.stringify(startEvent(f.native.startedAt)),
    f.transcript.replace('automation_heartbeat_scheduled','composer'),
    f.transcript+'\n'+JSON.stringify(startEvent(new Date().toISOString(),'01a22c87-4d62-7410-b022-af7054f896af')),
  ]) assert.throws(()=>verifyClosedScheduledTurn(text,f.claim),/MAYA_/);
});

test('failed pre-ACK reconciliation preserves original bytes and requires fresh server proof before a new turn',async t=>{
  const f=await failedFixture(t);
  const result=await reconcileMayaFailedReview(f.reconcileArgs,f.maintenance);
  assert.equal(result.status,'FAILED_BEFORE_ACK_RECONCILED');assert.equal(result.scheduled_worker_verified,false);
  assert.equal(sha(await readFile(f.path+'.before-reconciliation')),sha(f.original));
  assert.deepEqual(await readdir(join(f.vault,'AI-Sales','_bus','maya-to-manager')),[]);
  assert.equal(JSON.parse(await readFile(f.path)).phase,'FAILED_RECONCILED');
  const nextTurn='01a22c87-4d62-7410-b022-af7054f896af';
  Object.assign(f.native,verifyNativeScheduledTurn(JSON.stringify(startEvent(new Date().toISOString(),nextTurn)),nextTurn),{lockDigest:'b'.repeat(64)});
  const args={configPath:f.configPath,taskId:f.task.task_id,input:{...f.input,turnId:nextTurn},command:'begin-review'};
  f.ports.readFailedReceipt=async()=>{throw new Error('server unavailable');};
  await assert.rejects(()=>runMayaReadOnlyWorkerCommand(args,f.ports),/server unavailable/);
  f.ports.readFailedReceipt=async(c,d)=>f.receipt(c,d);
  assert.equal((await runMayaReadOnlyWorkerCommand(args,f.ports)).status,'READ_ONLY_ACKNOWLEDGED');
  assert.equal(sha(await readFile(f.path+'.before-reconciliation')),sha(f.original));
});

test('reconciliation refuses live session and changed claim without reporting or changing history',async t=>{
  const f=await failedFixture(t);let reports=0;
  f.maintenance.reportFailedAttempt=async()=>{reports++;throw new Error('should not run');};
  await assert.rejects(()=>reconcileMayaFailedReview({...f.reconcileArgs,input:{...f.reconcileArgs.input,claimSha256:'0'.repeat(64)}},f.maintenance),/CLAIM_CHANGED/);
  f.maintenance.requireNoSessionLock=async()=>{throw new Error('MAYA_RECONCILIATION_ACTIVE_SESSION');};
  await assert.rejects(()=>reconcileMayaFailedReview(f.reconcileArgs,f.maintenance),/ACTIVE_SESSION/);
  assert.equal(reports,0);assert.equal(sha(await readFile(f.path)),sha(f.original));
});

test('an existing native ACK or result blocks pre-ACK recovery even if claim was not updated',async t=>{
  const f=await failedFixture(t);let reports=0;
  f.maintenance.reportFailedAttempt=async()=>{reports++;throw new Error('should not run');};
  await writeFile(join(f.vault,'AI-Sales','_bus','maya-to-manager','late-ack.json'),JSON.stringify({review_attempt_id:f.claim.reviewAttemptId}));
  await assert.rejects(()=>reconcileMayaFailedReview(f.reconcileArgs,f.maintenance),/NATIVE_RECEIPT_EXISTS/);
  assert.equal(reports,0);assert.equal(sha(await readFile(f.path)),sha(f.original));
});

test('unverified, mismatched or nonzero-action terminal receipts leave the claim unresolved',async t=>{
  const f=await failedFixture(t);
  for(const changes of [{verified:false},{status:'succeeded'},{externalWrites:1},{runKey:'wrong-run-key'},{observedAt:'2000-01-01T00:00:00Z'}]){
    f.maintenance.reportFailedAttempt=async(c,d)=>({...f.receipt(c,d),...changes});
    await assert.rejects(()=>reconcileMayaFailedReview(f.reconcileArgs,f.maintenance),/JOURNAL_MISMATCH/);
    assert.equal(sha(await readFile(f.path)),sha(f.original));
  }
});

test('changed historical backup cannot authorize another attempt',async t=>{
  const f=await failedFixture(t);
  await reconcileMayaFailedReview(f.reconcileArgs,f.maintenance);
  await writeFile(f.path+'.before-reconciliation','{}');
  f.ports.readFailedReceipt=async()=>{throw new Error('must not read server');};
  await assert.rejects(()=>runMayaReadOnlyWorkerCommand({configPath:f.configPath,taskId:f.task.task_id,input:f.input,command:'begin-review'},f.ports),/BACKUP_MISMATCH/);
});

test('journal inspection confirms missing keys only on a valid authenticated journal page',async()=>{
  const html='<table>'+row(expected)+'</table>';
  assert.equal(inspectRunJournalHtml(html,{...expected,runKey:'genuinely-missing-key'}).found,false);
  assert.equal(inspectRunJournalHtml(html,expected).status,'succeeded');
  for(const invalid of ['<html>Sign in</html>','<table></table>','<table>'+row(expected)+row(expected)+'</table>'])
    assert.throws(()=>inspectRunJournalHtml(invalid,expected),/MANAGEMENT_JOURNAL_/);
  await assert.rejects(()=>inspectRunJournal({baseUrl:'https://example.test',siteToken:'synthetic',expected,
    fetchImpl:async()=>new Response('denied',{status:403})}),/READ_FAILED/);
  const got=await inspectRunJournal({baseUrl:'https://example.test',siteToken:'synthetic',expected,
    fetchImpl:async(url,options)=>{assert.equal(options.method,'GET');return new Response(html);}});
  assert.equal(got.inspectionVerified,true);assert.equal(got.found,true);
});
test('existing completed server receipt prevents a terminal rewrite even when native file is missing',async t=>{
  const f=await failedFixture(t);let reports=0;
  f.maintenance.inspectReceipt=async runKey=>({inspectionVerified:true,found:true,runKey,hostSlug:'maya-front-office',
    status:'succeeded',mode:'report_only',evidenceRef:'prior-receipt',externalWrites:0,externalSends:0,observedAt:new Date().toISOString()});
  f.maintenance.reportFailedAttempt=async()=>{reports++;throw new Error('must not write');};
  await assert.rejects(()=>reconcileMayaFailedReview(f.reconcileArgs,f.maintenance),/SERVER_RECEIPT_EXISTS/);
  assert.equal(reports,0);assert.equal(sha(await readFile(f.path)),sha(f.original));
});

function completedTailFixture() {
  const original = startEvent('2026-12-01T06:56:21.536Z');
  const complete = (at,id) => ({timestamp:at,type:'event_msg',payload:{type:'task_complete',turn_id:id}});
  const next = '01a23108-b2d3-7ba3-9788-d45d8da3911a', last = '01a231b1-310a-7593-b533-fd525cb8e945';
  const events = [original,complete('2026-12-01T07:06:23.616Z',turn),
    startEvent('2026-12-01T09:56:23.852Z',next),complete('2026-12-01T10:05:26.430Z',next),
    startEvent('2026-12-01T13:00:26.198Z',last),complete('2026-12-01T13:08:37.964Z',last)];
  const claim = {native:verifyNativeScheduledTurn(JSON.stringify(original),turn,new Date('2026-12-01T06:56:22Z')),
    startedAt:'2026-12-01T06:58:55.457Z'};
  return {events,claim,now:new Date('2026-12-01T16:00:00Z'),serialize:items=>items.map(x=>JSON.stringify(x)).join('\n')};
}
test('completed original attempt remains reconcilable after later completed owner turns',()=>{
  const f=completedTailFixture();
  const result=verifyClosedScheduledTurn(f.serialize(f.events),f.claim,f.now);
  assert.equal(result.finishedAt,f.events[1].timestamp);
  assert.equal(result.completionDigest,sha(JSON.stringify(f.events[1])));
  assert.match(result.ownerTailDigest,/^[a-f0-9]{64}$/);
  assert.notEqual(result.ownerTailDigest,verifyClosedScheduledTurn(f.serialize(f.events.slice(0,2)),f.claim,f.now).ownerTailDigest);
});
test('reconciliation still rejects active, overlapping, duplicate or malformed later owner turns',()=>{
  const f=completedTailFixture();
  const malformed=structuredClone(f.events);malformed[3].timestamp='invalid';
  const overlap=structuredClone(f.events);overlap[4].timestamp='2026-12-01T10:00:00Z';
  for(const events of [f.events.slice(0,-1),f.events.filter((_,i)=>i!==3),[...f.events,...f.events.slice(2,4)],malformed,overlap]) {
    assert.throws(()=>verifyClosedScheduledTurn(f.serialize(events),f.claim,f.now),/MAYA_/);
  }
});
test('reconciliation detects an owner turn completed during server verification',async t=>{
  const f=await failedFixture(t);let reads=0;
  const at=JSON.parse(f.transcript.split('\n').at(-1)).timestamp;
  const later='01a23108-b2d3-7ba3-9788-d45d8da3911a';
  const extended=f.transcript+'\n'+JSON.stringify(startEvent(at,later))+'\n'+JSON.stringify({timestamp:at,type:'event_msg',payload:{type:'task_complete',turn_id:later}});
  f.maintenance.readOwnerRollout=async()=>++reads===1?f.transcript:extended;
  await assert.rejects(()=>reconcileMayaFailedReview(f.reconcileArgs,f.maintenance),/CLAIM_CHANGED/);
  assert.equal(sha(await readFile(f.path)),sha(f.original));
  assert.deepEqual(await readdir(join(f.vault,'AI-Sales','_bus','maya-to-manager')),[]);
});

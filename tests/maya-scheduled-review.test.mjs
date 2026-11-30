import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {verifyNativeScheduledTurn,runMayaReadOnlyWorkerCommand} from '../.claude/skills/ai-sales-manager/scripts/maya-review-worker.mjs';
import {validateMayaWorkerProof,readBrownMayaEvidence} from '../.claude/skills/ai-marketing-manager/scripts/maya-worker-evidence.mjs';
import {matchRunJournal,readRunJournal} from '../.claude/skills/management-system-telemetry/scripts/run-journal.mjs';
import {createMayaSalesTask,createMayaSalesTaskAck,createMayaSalesTaskResult} from '../.claude/skills/ai-sales-manager/scripts/maya-vault-bridge.mjs';
const turn = '01a22c87-4d62-7410-b022-af7054f896ae', sha = x => createHash('sha256').update(x).digest('hex');
const zero = {externalSends:0,gmailMutations:0,mondayWrites:0};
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

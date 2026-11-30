import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,readFile} from 'node:fs/promises';import {join,basename} from 'node:path';import {tmpdir} from 'node:os';
import {checkBrownCalendar,makeInternalAssignment,runBrownWorkerCycle,israelClock,unresolvedPriorAttempt} from '../.claude/skills/ai-marketing-manager/scripts/worker-cycle.mjs';
import {WORKER_ROLES} from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';
test('Jerusalem dates and Saturday/eve gates are checked without network',async()=>{
 assert.equal(israelClock(new Date('2026-11-30T23:00:00Z')).date,'2026-12-01');
 for(const at of ['2026-12-05T03:00:00Z','2026-12-04T11:00:00Z']){
   assert.equal((await checkBrownCalendar({now:new Date(at),fetchImpl:async()=>{throw new Error('must not fetch');}})).allowed,false);
 }
});
test('holiday source must match Israel/year and unknown calendars remain closed',async()=>{
 const payload={title:'Hebcal Israel 2026',items:Array.from({length:12},()=>({date:'2026-12-01',yomtov:true}))};
 assert.equal((await checkBrownCalendar({now:new Date('2026-12-01T03:00:00Z'),fetchImpl:async()=>new Response(JSON.stringify(payload))})).allowed,false);
 assert.equal((await checkBrownCalendar({now:new Date('2026-11-30T03:00:00Z'),fetchImpl:async()=>new Response(JSON.stringify({...payload,title:'Diaspora'}))})).allowed,false);
 assert.equal((await checkBrownCalendar({now:new Date('2026-11-30T03:00:00Z'),fetchImpl:async()=>{throw new Error('offline');}})).reason,'CALENDAR_UNVERIFIED');
});
test('same route/day has stable id; each role has a distinct intent and objective',()=>{
 const rows=WORKER_ROLES.map(role=>makeInternalAssignment({role,now:new Date('2026-11-30T03:00:00Z'),policy:'Read only.',sourceRef:'existing-plan'}));
 assert.equal(new Set(rows.map(r=>r.id)).size,14);assert.equal(new Set(rows.map(r=>r.intentId)).size,14);
 assert.equal(rows[0].id,makeInternalAssignment({role:WORKER_ROLES[0],now:new Date('2026-11-30T08:00:00Z'),policy:'Read only.',sourceRef:'existing-plan'}).id);
});
test('existing runtime is opt-in; disabled config never calls calendar or workers',async()=>{
 const root=await mkdtemp(join(tmpdir(),'brown-cycle-'));const path=join(root,'config.json');await writeFile(path,'{}');
 const r=await runBrownWorkerCycle({configPath:path,calendarChecker:()=>{throw new Error('must not call');}});
 assert.equal(r.status,'DISABLED');
});
test('office cycle dispatches only 14 distinct children, reconciles claims and preserves Maya',async()=>{
 const root=await mkdtemp(join(tmpdir(),'brown-cycle-'));const path=join(root,'config.json');
 await writeFile(path,JSON.stringify({maturity:0,runtimeRoot:root,brownWorkers:{enabled:true,mode:'report_only',executable:join(root,'codex.exe'),telemetryCommandPath:join(root,'wrapper.ps1')}}));
 let calls=0;const seen=new Set();
 const options={configPath:path,host:'desktop-d1d7o8u',now:new Date(),calendarChecker:async()=>({allowed:true}),
  workerSpawner:async({assignmentPath,trigger})=>{const a=JSON.parse(await readFile(assignmentPath,'utf8'));assert.equal(trigger,'manual_acceptance');assert.ok(!seen.has(a.id));seen.add(a.id);calls++;await mkdir(join(root,'state','assignment-receipts'),{recursive:true});await writeFile(join(root,'state','assignment-receipts',basename(assignmentPath)),'{}');},
  receiptVerifier:async({assignment})=>({route:assignment.route,status:'WORKER_RESULT_REPORTED',assignmentId:assignment.id,sessionId:assignment.id})};
 const first=await runBrownWorkerCycle(options);assert.equal(calls,14);assert.equal(first.reportedResults,14);assert.equal(first.verifiedAutonomous,0);assert.equal(first.workerResults.length,15);
 assert.equal(first.workerResults.find(r=>r.route==='H03').status,'MAYA_HOST_RECEIPT_REQUIRED');
 await runBrownWorkerCycle(options);assert.equal(calls,14);
});

test('a prior unresolved route attempt prevents changing the daily key to bypass it',async()=>{
 const root=await mkdtemp(join(tmpdir(),'brown-prior-'));const dir=join(root,'state','assignment-receipts');await mkdir(dir,{recursive:true});
 await writeFile(join(dir,'brown-v01-previous.json'),JSON.stringify({assignmentId:'brown-v01-previous',executorId:'brown-worker-v01',status:'requires_reconciliation'}));
 assert.equal(await unresolvedPriorAttempt({runtimeRoot:root,route:'V01',currentId:'brown-v01-today'}),'brown-v01-previous');
 assert.equal(await unresolvedPriorAttempt({runtimeRoot:root,route:'V02',currentId:'brown-v02-today'}),null);
});
test('cycle budget stops new dispatches before the existing 30 minute task limit',async()=>{
 const root=await mkdtemp(join(tmpdir(),'brown-budget-'));const path=join(root,'config.json');
 await writeFile(path,JSON.stringify({maturity:0,runtimeRoot:root,brownWorkers:{enabled:true,mode:'report_only',executable:join(root,'codex.exe'),telemetryCommandPath:join(root,'wrapper.ps1')}}));
 let tick=0;
 const r=await runBrownWorkerCycle({configPath:path,host:'desktop-d1d7o8u',clock:()=>tick++===0?0:16*60000,calendarChecker:async()=>({allowed:true}),workerSpawner:async()=>{throw new Error('must not spawn');}});
 assert.equal(r.reportedResults,0);assert.equal(r.workerResults.filter(x=>x.status==='DEFERRED_CYCLE_BUDGET').length,14);
});

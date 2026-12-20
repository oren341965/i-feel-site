import { spawn } from 'node:child_process';
import { mkdir,readFile,writeFile,readdir,stat } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join,isAbsolute,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readBrownMayaEvidence } from './maya-worker-evidence.mjs';
import { readManagedJournal } from '../../ai-sales-manager/scripts/managed-telemetry.mjs';
import { WORKER_ROLES } from './worker-roster.mjs';
import { resolveCodexExecutable } from './codex-executable.mjs';
import { buildBusinessWorkPlan, assignmentBusinessContract } from './business-work-plan.mjs';
const selfRoot=fileURLToPath(new URL('.',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
export function israelClock(now=new Date()) {
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,year:p.year,weekday:p.weekday,hour:Number(p.hour)};
}
// Hebcal Israel calendar: https://www.hebcal.com/home/195/jewish-calendar-rest-api
// CC BY 4.0, https://www.hebcal.com/home/developer-apis
export async function checkBrownCalendar({now=new Date(),fetchImpl=fetch}={}) {
 const local=israelClock(now);
 if(local.weekday==='Sat'||(local.weekday==='Fri'&&local.hour>=12))return {allowed:false,reason:'SHABBAT_WINDOW',localDate:local.date};
 try {
   const source='https://www.hebcal.com/hebcal?v=1&cfg=json&year='+local.year+'&i=on&maj=on';
   const response=await fetchImpl(source,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw new Error('calendar');
   const raw=await response.text();if(Buffer.byteLength(raw)>150000)throw new Error('calendar');
   const calendar=JSON.parse(raw);
   if(calendar.title!=='Hebcal Israel '+local.year||!Array.isArray(calendar.items)||calendar.items.length<10||calendar.items.length>100)throw new Error('calendar');
   const tomorrow=new Date(new Date(local.date+'T12:00:00Z').getTime()+86400000).toISOString().slice(0,10);
   const dayOff=calendar.items.some(x=>x.yomtov===true&&(x.date===local.date||(x.date===tomorrow&&local.hour>=12)));
   return {allowed:!dayOff,reason:dayOff?'ISRAELI_HOLIDAY':'BUSINESS_CALENDAR_OPEN',localDate:local.date,source,calendarDigest:sha(raw),checkedAt:now.toISOString()};
 }catch{return {allowed:false,reason:'CALENDAR_UNVERIFIED',localDate:local.date};}
}
export function makeInternalAssignment({role,now=new Date(),policy,sourceRef,cycle='daily'}) {
 const local=israelClock(now);const date=local.date.replaceAll('-','');
 const id='brown-'+role.route.toLowerCase()+'-'+cycle+'-'+date+'-v1';
 const dueAt=new Date(now.getTime()+12*3600000).toISOString();
 const plan=buildBusinessWorkPlan({route:role.route,assignedAt:now.toISOString(),dueAt});
 return {id,intentId:'brown-'+role.route.toLowerCase()+'-'+cycle+'-review-'+date,route:role.route,executorId:'brown-worker-'+role.route.toLowerCase(),ownerAgent:'ai-marketing-manager',mode:'report_only',objective:role.objective+' '+assignmentBusinessContract(plan),sourceRef,
  assignedAt:now.toISOString(),dueAt,
  evidence:[{id:'canonical-policy',text:policy.slice(0,17000),observedAt:now.toISOString(),kind:'canonical_policy'},
   {id:'business-work-plan',text:JSON.stringify(plan),observedAt:now.toISOString(),kind:'canonical_policy'}]};
}
export async function verifyLocalWorkerReceipt({receiptPath,assignment,telemetryCommandPath,journalReader=readManagedJournal}) {
 const receipt=JSON.parse(await readFile(receiptPath,'utf8'));
 if(receipt.assignmentId!==assignment.id||receipt.intentId!==assignment.intentId||receipt.route!==assignment.route||
   receipt.executorId!==assignment.executorId||receipt.hostId!=='desktop-d1d7o8u')throw new Error('BROWN_RECEIPT_BINDING_MISMATCH');
 if(!receipt.ack)return {route:assignment.route,assignmentId:assignment.id,status:'RECONCILIATION_REQUIRED'};
 if(receipt.status!=='succeeded'||receipt.result?.status!=='succeeded'||receipt.ack.runId!==receipt.result.runId||!receipt.deliverable)
   return {route:assignment.route,assignmentId:assignment.id,runId:receipt.ack.runId,status:receipt.status,requiresReconciliation:true};
 const raw=await readFile(receipt.deliverable.path,'utf8');const artifact=JSON.parse(raw);
 if(sha(JSON.stringify(artifact))!==receipt.deliverable.digest||artifact.proof?.inputDigest!==receipt.collectedInputDigest||
    !Number.isSafeInteger(artifact.proof.processId)||typeof artifact.proof.sessionId!=='string'||
    artifact.result.assignmentId!==assignment.id||artifact.result.route!==assignment.route||
    artifact.result.externalWrites!==0||artifact.result.externalSends!==0||artifact.proof.protectedToolCalls!==0)
   throw new Error('BROWN_RESULT_INTEGRITY_MISMATCH');
 if(receipt.result.evidenceRef!=='brown:'+assignment.route.toLowerCase()+':'+assignment.executorId+':sha256:'+receipt.deliverable.digest)
   throw new Error('BROWN_SERVER_RESULT_DIGEST_MISMATCH');
 const journal = await journalReader({runKey:assignment.id,hostSlug:receipt.hostId,status:'succeeded',
   mode:'live_read_only',evidenceRef:receipt.result.evidenceRef},{telemetryCommandPath});
 return {route:assignment.route,assignmentId:assignment.id,runId:receipt.result.runId,journal,executorId:receipt.executorId,
   workerProcessId:receipt.workerProcessId,engineProcessId:artifact.proof.processId,sessionId:artifact.proof.sessionId,
   trigger:receipt.trigger,status:'WORKER_RESULT_REPORTED',outcome:artifact.result.outcome,evidenceRef:receipt.result.evidenceRef,
   deliverablePath:receipt.deliverable.path,qualifiedLeadCount:null,externalWrites:0,externalSends:0};
}
export function spawnOfficeWorker({assignmentPath,configPath,executable,telemetryCommandPath,trigger,spawnImpl=spawn}) {
 return new Promise((ok,no)=>{
   const child=spawnImpl(process.execPath,[join(selfRoot,'codex-worker.mjs'),'--assignment',assignmentPath,'--config',configPath,'--engine',executable,'--telemetry-command',telemetryCommandPath,'--trigger',trigger],{windowsHide:true,stdio:['ignore','pipe','pipe']});
   let size=0,settled=false;
   const done=(error)=>{if(settled)return;settled=true;clearTimeout(timer);error?no(error):ok();};
   const timer=setTimeout(()=>{child.kill();done(new Error('BROWN_CHILD_OUTCOME_UNCERTAIN'));},450000);
   for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{size+=data.length;if(size>65536){child.kill();done(new Error('BROWN_CHILD_OUTPUT_LIMIT'));}});
   child.once('error',()=>done(new Error('BROWN_CHILD_START_FAILED')));
   child.once('close',code=>done(code===0?null:new Error('BROWN_CHILD_FAILED')));
 });
}
/** Previous-cycle results affect ordering only, never authorization or proof.
 * A malformed/missing log preserves the canonical roster. Only the native
 * existing morning cycle participates; manual acceptance keeps roster order.
 */
export async function prioritizeDeferredRoles({runtimeRoot,now,trigger,roles=WORKER_ROLES}) {
 if(trigger!=='existing_morning_runtime')return [...roles];
 const date=israelClock(now).date;const directory=join(runtimeRoot,'logs','brown-workers');
 try{
   const files=(await readdir(directory)).filter(f=>/^cycle-\d{4}-\d{2}-\d{2}-existing_morning_runtime\.json$/u.test(f)&&f.slice(6,16)<date).sort();
   if(!files.length)return [...roles];
   const file=files.at(-1);const path=join(directory,file);
   if((await stat(path)).size>256*1024)return [...roles];
   const last=JSON.parse(await readFile(path,'utf8'));
   if(last.status!=='CYCLE_RECONCILED'||last.trigger!==trigger||last.calendar?.localDate!==file.slice(6,16)||!Array.isArray(last.workerResults)||last.workerResults.length!==roles.length+1)return [...roles];
   const routeSet=new Set([...roles.map(r=>r.route),'H03']);
   const rows=new Map(last.workerResults.map(r=>[r?.route,r?.status]));
   if(rows.size!==routeSet.size||[...routeSet].some(r=>typeof rows.get(r)!=='string'))return [...roles];
   // Previously unstarted routes come first, then previously blocked routes;
   // other roles keep stable canonical order. Prior claim checks still apply.
   const priority=r=>rows.get(r.route)==='DEFERRED_CYCLE_BUDGET'?0:['RECONCILIATION_REQUIRED','RECONCILE_PRIOR_ATTEMPT','failed'].includes(rows.get(r.route))?1:2;
   return [...roles].sort((a,b)=>priority(a)-priority(b));
 }catch{return [...roles];}
}
export async function runBrownWorkerCycle({configPath,now=new Date(),trigger='manual_acceptance',calendarChecker=checkBrownCalendar,workerSpawner=spawnOfficeWorker,receiptVerifier=verifyLocalWorkerReceipt,mayaReader=readBrownMayaEvidence,host=hostname().toLowerCase(),clock=Date.now}={}) {
 const cycleStarted=clock();
 const config=JSON.parse((await readFile(configPath,'utf8')).replace(/^\uFEFF/u,''));const cfg=config.brownWorkers;
 if(cfg?.enabled!==true)return {status:'DISABLED',workerResults:[],externalWrites:0,externalSends:0};
 if(config.maturity!==0||cfg.mode!=='report_only'||host!=='desktop-d1d7o8u'||
   !isAbsolute(config.runtimeRoot??'')||!isAbsolute(cfg.executable??'')||!isAbsolute(cfg.telemetryCommandPath??'')||
   !['manual_acceptance','existing_morning_runtime'].includes(trigger))throw new Error('BROWN_CYCLE_CONFIG_INVALID');
 const calendar=await calendarChecker({now});
 if(calendar.allowed!==true)return {status:'CALENDAR_HELD',calendar,workerResults:[],externalWrites:0,externalSends:0};
 const executable=await resolveCodexExecutable(cfg.executable);
 const policy=await readFile(join(selfRoot,'../references/growth-and-sales-leadership.md'),'utf8');
 const sourceRef='Existing Brown route plan 5760457045 and issue 700; internal route review only; no customer reassignment';
 const root=join(config.runtimeRoot,'state','assignment-inputs');await mkdir(root,{recursive:true});
 const workerResults=[];let next=0;const orderedRoles=await prioritizeDeferredRoles({runtimeRoot:config.runtimeRoot,now,trigger});
 const pump=async()=>{
   while(next<orderedRoles.length){
     const role=orderedRoles[next++];
     if(clock()-cycleStarted>=15*60000){workerResults.push({route:role.route,status:'DEFERRED_CYCLE_BUDGET'});continue;}
     let assignment=makeInternalAssignment({role,now,policy,sourceRef,cycle:trigger==='manual_acceptance'?'worker-acceptance':'daily'});
     const assignmentPath=join(root,assignment.id+'.json');
     const receiptPath=join(config.runtimeRoot,'state','assignment-receipts',assignment.id+'.json');
     try{
       const prior=await unresolvedPriorAttempt({runtimeRoot:config.runtimeRoot,route:role.route,currentId:assignment.id});
       if(prior){workerResults.push({route:role.route,status:'RECONCILE_PRIOR_ATTEMPT',assignmentId:prior});continue;}
       try{await writeFile(assignmentPath,JSON.stringify(assignment,null,2),{flag:'wx'});}
       catch(error){if(error.code!=='EEXIST')throw error;const existing=JSON.parse(await readFile(assignmentPath,'utf8'));if(existing.id!==assignment.id||existing.route!==role.route||existing.executorId!==assignment.executorId)throw new Error('BROWN_ASSIGNMENT_BINDING_MISMATCH');assignment=existing;}
       let existing=false;
       try{await readFile(receiptPath);existing=true;}catch(error){if(error.code!=='ENOENT')throw error;}
       if(!existing)await workerSpawner({assignmentPath,configPath,executable,telemetryCommandPath:cfg.telemetryCommandPath,trigger});
       workerResults.push(await receiptVerifier({receiptPath,assignment,telemetryCommandPath:cfg.telemetryCommandPath}));
     }catch{workerResults.push({route:role.route,assignmentId:assignment.id,status:'RECONCILIATION_REQUIRED'});}
   }
 };
 await Promise.all([pump(),pump()]);
 workerResults.sort((a,b)=>a.route.localeCompare(b.route));
 // H03 is NEVER fabricated as an office worker. Its canonical Maya host bridge
 // remains the only owner of Maya's native Assignment/ACK/Result.
 try {
   if (!cfg.mayaServiceIdentityId) workerResults.push({route:'H03',status:'MAYA_HOST_RECEIPT_REQUIRED',existingQueuePreserved:true});
   else workerResults.push(await mayaReader({configPath,telemetryCommandPath:cfg.telemetryCommandPath,
     serviceIdentityId:cfg.mayaServiceIdentityId,now}));
 } catch (error) {workerResults.push({route:'H03',status:'MAYA_PROOF_RECONCILIATION_REQUIRED',blocker:/^(MAYA|MANAGEMENT)_[A-Z_]+$/.test(error.message??'')?error.message:'MAYA_READ_FAILED',existingQueuePreserved:true});}
 const sessions=workerResults.filter(r=>r.sessionId).map(r=>r.sessionId);
 if(new Set(sessions).size!==sessions.length)throw new Error('BROWN_SHARED_ENGINE_EXECUTION');
 const result={status:'CYCLE_RECONCILED',generatedAt:new Date().toISOString(),calendar,trigger,workerResults,
   reportedResults:workerResults.filter(r=>r.status==='WORKER_RESULT_REPORTED').length,
   verifiedReadOnlyResults:workerResults.filter(r=>r.journal?.verified===true || r.status==='MAYA_SCHEDULED_REVIEW_VERIFIED').length,
   verifiedAutonomous:0,verificationNote:'Fresh authenticated journal read-back and native Maya scheduled evidence are reconciled when available. Office trigger labels alone do not prove an unattended wake; qualified leads and full business autonomy are not certified.',
   qualifiedLeadCount:null,externalWrites:0,externalSends:0};
 const logs=join(config.runtimeRoot,'logs','brown-workers');await mkdir(logs,{recursive:true});
 const destination=join(logs,'cycle-'+israelClock(now).date+'-'+trigger+'.json');
 await writeFile(destination,JSON.stringify(result,null,2)+'\n');
 return {...result,reportPath:destination};
}

export async function unresolvedPriorAttempt({runtimeRoot,route,currentId}) {
 const directory=join(runtimeRoot,'state','assignment-receipts');let files;
 try{files=await readdir(directory);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 const matches=files.filter(f=>f.startsWith('brown-'+route.toLowerCase()+'-')&&f.endsWith('.json')&&f!==currentId+'.json');
 if(matches.length>2000)throw new Error('BROWN_RECEIPT_REVIEW_LIMIT');
 for(const file of matches){const raw=await readFile(join(directory,file),'utf8');if(Buffer.byteLength(raw)>128*1024)throw new Error('BROWN_RECEIPT_REVIEW_LIMIT');const r=JSON.parse(raw);
 if(r.executorId==='brown-worker-'+route.toLowerCase()&&['claimed','acknowledged','requires_reconciliation'].includes(r.status))return r.assignmentId;
 }
 return null;
}

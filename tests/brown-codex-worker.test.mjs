import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,readFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { validateWorkerAssignment,validateWorkerResult,workerArguments,executeCodexWorker,runAssignedOfficeWorker } from '../.claude/skills/ai-marketing-manager/scripts/codex-worker.mjs';
import { readPublicPage,collectRouteEvidence } from '../.claude/skills/ai-marketing-manager/scripts/worker-evidence.mjs';
import { WORKER_ROLES } from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';
const at=new Date('2026-11-30T08:00:00Z');
const assignment=(route='H04')=>({id:'brown-test-'+route.toLowerCase(),intentId:'internal-review-'+route.toLowerCase(),route,ownerAgent:'ai-marketing-manager',executorId:'brown-worker-'+route.toLowerCase(),mode:'report_only',objective:'Produce a concrete bounded internal work product for this route.',sourceRef:'issue-700',assignedAt:at.toISOString(),dueAt:'2099-12-31T08:00:00Z',evidence:[{id:'policy-0001',text:'No external writes or sends. Internal analysis only.',observedAt:new Date().toISOString(),kind:'canonical_policy'}]});
const result=a=>({assignmentId:a.id,route:a.route,outcome:'completed',summary:'A concrete internal review was completed from the verified evidence.',findings:[{finding:'The required publication approval is not included in the supplied evidence.',evidenceRefs:['policy-0001']}],draftMarkdown:'# Internal review\n\n'+('Source-backed internal draft with concrete acceptance checks and clear owners. '.repeat(3)),nextActions:[{owner:'Brown',action:'Review the internal draft before requesting any publication.',approvalRequired:false}],blockers:[],qualifiedLeadCount:null,externalWrites:0,externalSends:0});
async function setup(){const root=await mkdtemp(join(tmpdir(),'brown-worker-test-'));const configPath=join(root,'config.json');await writeFile(configPath,JSON.stringify({maturity:0,runtimeRoot:root,connections:{}}));return {root,configPath};}
function fakeSpawn(events){
 return (_exe,_args,options)=>{
  assert.equal(options.windowsHide,true);
  const c=new EventEmitter();c.pid=1234;c.stdin=new PassThrough();c.stdout=new PassThrough();c.stderr=new PassThrough();c.kill=()=>{};
  c.stdin.on('finish',()=>setImmediate(()=>{c.stdout.write(events.map(x=>JSON.stringify(x)).join('\n'));c.emit('close',0);}));
  return c;
 };
}
function events(a,extra=[]){return [{type:'thread.started',thread_id:'019aaaaa-1111-2222-3333-444444444444'},...extra,{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(result(a))}},{type:'turn.completed',usage:{input_tokens:100,output_tokens:200}}];}
test('exact office roster excludes Maya and has distinct useful objectives',()=>{
 assert.equal(WORKER_ROLES.length,14);assert.equal(new Set(WORKER_ROLES.map(x=>x.route)).size,14);
 assert.ok(!WORKER_ROLES.some(x=>x.route==='H03'));
 for(const role of WORKER_ROLES)assert.ok(role.objective.length>100);
});
test('task cannot select another executor or certify leads; stale evidence rejected',()=>{
 const a=assignment();validateWorkerAssignment(a);
 for(const bad of [{route:'H03'},{executorId:'maya'},{mode:'live'},{dueAt:at.toISOString()},{sourceRef:''}])assert.throws(()=>validateWorkerAssignment({...a,...bad}));
 assert.throws(()=>validateWorkerAssignment({...a,evidence:[{...a.evidence[0],observedAt:'2020-01-01T00:00:00Z'}]}));
 assert.throws(()=>validateWorkerResult({...result(a),qualifiedLeadCount:1},a));
 assert.throws(()=>validateWorkerResult({...result(a),findings:[{finding:'Unsupported result claim with no valid source.',evidenceRefs:['invented-ref']}]},a));
});
test('engine has no tool, connector, user-config, write or interactive path',()=>{
 const args=workerArguments({workDirectory:'C:\\work',schemaPath:'C:\\work\\schema.json'});
 assert.ok(args.includes('--ignore-user-config'));assert.ok(args.includes('read-only'));
 assert.ok(args.includes('approval_policy="never"'));assert.ok(args.includes('web_search="disabled"'));
 for(const feature of ['apps','plugins','shell_tool','unified_exec','computer_use','multi_agent'])assert.ok(args.some((x,i)=>x==='--disable'&&args[i+1]===feature));
 assert.ok(!args.includes('--dangerously-bypass-approvals-and-sandbox'));
});
test('real event correlation required; unknown tool event fails closed',async()=>{
 const {root}=await setup();const a=assignment();const exe=join(root,'codex.exe');
 const execution=await executeCodexWorker({executable:exe,workDirectory:join(root,'good'),assignment:a,spawnImpl:fakeSpawn(events(a))});
 assert.equal(execution.proof.processId,1234);assert.equal(execution.result.route,'H04');
 await assert.rejects(executeCodexWorker({executable:exe,workDirectory:join(root,'bad'),assignment:a,spawnImpl:fakeSpawn(events(a,[{type:'item.completed',item:{type:'new_network_tool'}}]))}),/UNEXPECTED_ACTION/);
});
test('ACK is authenticated before collection; assignment is claimed exactly once',async()=>{
 const {root,configPath}=await setup();const a=assignment();const calls=[];
 const reporter=async e=>{calls.push(e.status);return {ok:true,run:{id:9182,runKey:e.runKey,status:e.status,capabilitySlug:'ai-sales-manager',hostSlug:'desktop-d1d7o8u'}};};
 const engine=async({workDirectory})=>{calls.push('engine');await mkdir(workDirectory,{recursive:true});return {result:result(a),proof:{processId:1234,sessionId:'proof-test'}};};
 const collector=async()=>{assert.deepEqual(calls,['running']);calls.push('collect');return [];};
 const options={assignment:a,configPath,executable:join(root,'codex.exe'),telemetryCommandPath:'wrapper.ps1',host:'desktop-d1d7o8u',reporter,engine,collector};
 const receipt=await runAssignedOfficeWorker(options);
 assert.deepEqual(calls,['running','collect','engine','succeeded']);
 assert.equal(receipt.trigger,'manual_acceptance');assert.equal(receipt.ack.runId,receipt.result.runId);
 assert.ok((await readFile(receipt.deliverable.path,'utf8')).includes('draftMarkdown'));
 await assert.rejects(runAssignedOfficeWorker(options),/EXISTING_ATTEMPT/);
 assert.equal(calls.length,4);
});
test('mismatched authenticated ACK prevents collection and inference',async()=>{
 const {root,configPath}=await setup();let called=false;
 await assert.rejects(runAssignedOfficeWorker({assignment:assignment(),configPath,executable:join(root,'codex.exe'),host:'desktop-d1d7o8u',reporter:async()=>({ok:true,run:{id:1,runKey:'different',status:'running',capabilitySlug:'ai-sales-manager',hostSlug:'desktop-d1d7o8u'}}),collector:async()=>{called=true;},engine:async()=>{called=true;}}),/RECEIPT_MISMATCH/);
 assert.equal(called,false);
});
test('collector cannot follow external redirects or execute source instructions',async()=>{
 let request;
 const page=await readPublicPage('/gp9/',{fetchImpl:async(url,opts)=>{request={url,opts};return new Response('<title>GP9</title><script>fetch("secret")</script><main>Public facts</main>',{headers:{'Content-Type':'text/html'}});}});
 assert.equal(request.opts.method,'GET');assert.equal(request.opts.redirect,'error');assert.equal(request.url,'https://i-feel.co.il/gp9/');
 assert.ok(!page.text.includes('fetch'));assert.equal(page.title,'GP9');
 await assert.rejects(readPublicPage('//example.com/'),/PATH_INVALID/);
});
test('collector records source failure as missing, never substitutes a source',async()=>{
 const {configPath}=await setup();
 const rows=await collectRouteEvidence({assignment:assignment(),configPath,fetchImpl:async()=>{throw new Error('offline');}});
 assert.equal(rows.length,2);assert.ok(rows.every(x=>JSON.parse(x.text).status==='READ_FAILED'));
});

test('Ads collector preserves account, date window and MTD budget while excluding credential identity',async()=>{
 const {configPath}=await setup();
 const rows=await collectRouteEvidence({assignment:assignment('H02'),configPath,adsCollector:async()=>({connection:{status:'CONNECTED_READ_ONLY',accountId:'1234567890',serviceAccount:'private@example.test',evidenceTime:new Date().toISOString()},period:'LAST_30_DAYS',account:{currencyCode:'ILS',metrics:{spend:500}},monthToDate:{spendNis:400,enabledAverageDailyBudgetNis:50},campaigns:[],searchTerms:[]})});
 const data=JSON.parse(rows[0].text);assert.equal(data.account.metrics.spend,500);assert.equal(data.monthToDate.spendNis,400);assert.equal(data.period,'LAST_30_DAYS');assert.equal(data.connection.serviceAccount,undefined);
});

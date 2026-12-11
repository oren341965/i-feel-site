import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyMorningTaskSnapshot,captureMorningTaskProof} from '../.claude/skills/ai-sales-manager/scripts/morning-task-proof.mjs';
import {runManagedMorning} from '../.claude/skills/ai-sales-manager/scripts/run-morning-managed.mjs';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const now=new Date('2026-12-13T03:00:03Z');
const options={nodePid:103,configPath:'C:\\ifeel-sales\\config\\config.json',runtimeRoot:'C:\\ifeel-sales',now};
function snapshot(){return {observedAt:now.toISOString(),nodePid:103,launcherMatchesAction:true,taskPath:'\\I Feel AI Sales Manager - Morning Read Only',
  lastRunAt:'2026-12-13T03:00:01Z',chain:[
    {pid:103,parentPid:102,name:'node.exe',createdAt:'2026-12-13T03:00:02Z'},
    {pid:102,parentPid:101,name:'powershell.exe',createdAt:'2026-12-13T03:00:01Z'},
    {pid:101,parentPid:100,name:'taskeng.exe',createdAt:'2026-12-13T02:59:00Z'}],
  instances:[{path:'\\I Feel AI Sales Manager - Morning Read Only',instanceGuid:'{a1234567-1234-1234-1234-123456789abc}',enginePid:101,state:4}],
  actions:[{path:'powershell.exe',arguments:'-NoProfile -ExecutionPolicy Bypass -File "C:\\ifeel-sales\\jobs\\run-morning-dry-run.ps1" -ConfigPath "C:\\ifeel-sales\\config\\config.json"'}]};}
test('binds one live scheduled instance to current ancestry and exact action',()=>{
  const result=verifyMorningTaskSnapshot(snapshot(),options);
  assert.equal(result.verified,true); assert.equal(result.enginePid,101); assert.equal(result.launcherPid,102);
});
test('supports Task Scheduler identifying the exact PowerShell action as its engine',()=>{
  const s=snapshot();s.instances[0].enginePid=102;
  assert.equal(verifyMorningTaskSnapshot(s,options).verified,true);
});
for(const [name,mutate] of [
  ['manual launch while task exists',s=>s.chain[1].parentPid=999],
  ['unrelated action under a shared task engine',s=>s.launcherMatchesAction=false],
  ['different engine instance',s=>s.instances[0].enginePid=999],
  ['shared service ancestry',s=>s.chain[2].name='svchost.exe'],
  ['multiple instances',s=>s.instances.push({...s.instances[0]})],
  ['missing instance',s=>s.instances=[]],
  ['stale snapshot',s=>s.observedAt='2026-12-13T02:59:00Z'],
  ['future snapshot',s=>s.observedAt='2026-12-13T03:00:04Z'],
  ['stale last run',s=>s.lastRunAt='2026-12-12T03:00:01Z'],
  ['run outside the regular 05:00 window',s=>{s.lastRunAt='2026-12-13T03:01:01Z';s.observedAt='2026-12-13T03:01:02Z'}],
  ['reused parent PID',s=>s.chain[2].createdAt='2026-12-13T03:00:02Z'],
  ['other config',s=>s.actions[0].arguments=s.actions[0].arguments.replace('config.json','other.json')],
  ['extra argument',s=>s.actions[0].arguments+=' -RunNow'],
  ['other task',s=>s.instances[0].path='\\Other'],
])test('rejects '+name,()=>{const s=snapshot();mutate(s);assert.equal(verifyMorningTaskSnapshot(s,options).verified,false);});
test('unsupported platform and recovery keys never probe or write evidence',async()=>{
  const probe=()=>{throw Error('must not probe')};
  assert.equal((await captureMorningTaskProof({platform:'linux',probe})).verified,false);
  assert.equal((await captureMorningTaskProof({platform:'win32',runKey:'morning-sales-20261213-recovery-1',probe})).verified,false);
});
test('hash binds provenance to both server transitions without extra business execution',async()=>{
  const events=[];let worked=0;
  const output=await runManagedMorning({now,configPath:options.configPath,
    wakeCollector:async()=>({verified:true,sha256:'a'.repeat(64),vaultArchived:true}),
    manager:async()=>{worked++;return {safe:true}},reporter:async e=>{events.push(e);return {ok:true,run:{runKey:e.runKey,capabilitySlug:'ai-sales-manager',status:e.status,id:5}}}});
  assert.equal(worked,1);assert.equal(events.length,2);
  assert.match(events[0].evidenceRef,/:wake-sha256:a{64}$/);assert.equal(events[0].evidenceRef,events[1].evidenceRef);
  assert.equal(output.managementTelemetry.scheduledWakeProof.verified,true);
});
test('unverified capture keeps the original evidence key and never grants a scheduled claim',async()=>{
  const events=[];
  await runManagedMorning({now,wakeCollector:async()=>({verified:false,code:'UNAVAILABLE'}),manager:async()=>({}),
    reporter:async e=>{events.push(e);return {ok:true,run:{runKey:e.runKey,capabilitySlug:'ai-sales-manager',status:e.status}}}});
  assert.equal(events[1].evidenceRef,'sales-manager:morning:20261213');
});
test('archives only verified bounded proof, binds exact bytes, and never replaces a prior launch', {skip:process.platform!=='win32'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'morning-native-proof-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const runtimeRoot=join(root,'runtime'),VAULT_ROOT=join(root,'vault'),configPath=join(root,'config.json');
  await mkdir(join(VAULT_ROOT,'.obsidian'),{recursive:true});
  await writeFile(configPath,JSON.stringify({maturity:0,runtimeRoot,VAULT_ROOT}));
  const s=snapshot();
  s.actions[0].arguments=`-NoProfile -ExecutionPolicy Bypass -File "${join(runtimeRoot,'jobs','run-morning-dry-run.ps1')}" -ConfigPath "${configPath}"`;
  const args={configPath,runKey:'morning-sales-20261213',nodePid:103,clock:()=>now,probe:async()=>s};
  const result=await captureMorningTaskProof(args);
  assert.equal(result.verified,true);assert.equal(result.vaultArchived,true);
  const bytes=await readFile(result.path);
  assert.equal(result.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(bytes,await readFile(join(VAULT_ROOT,'AI-Sales','_logs','scheduled-execution','morning-sales-20261213.json')));
  assert.equal(JSON.parse(bytes).triggerReasonVerified,false);
  assert.equal((await captureMorningTaskProof(args)).verified,false);
  assert.deepEqual(bytes,await readFile(result.path));
  assert.equal((await captureMorningTaskProof({...args,runKey:'morning-sales-20261214'})).code,'NATIVE_SCHEDULER_DATE_MISMATCH');
});

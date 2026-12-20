import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {runPowerShell} from './managed-telemetry.mjs';
const TASK='\\I Feel AI Sales Manager - Morning Read Only';
const guid=/^\{?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\}?$/i;
const sha=x=>createHash('sha256').update(x).digest('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();

export function verifyMorningTaskSnapshot(s,{nodePid,configPath,runtimeRoot,now=new Date()}={}) {
  const fail=()=>({verified:false,code:'NATIVE_SCHEDULER_BINDING_UNVERIFIED'});
  if(!s||s.nodePid!==nodePid||s.taskPath!==TASK||s.launcherMatchesAction!==true||!Array.isArray(s.chain)||!Array.isArray(s.instances)
    ||s.chain.length<2||s.chain.length>32||s.instances.length!==1||s.actions?.length!==1)return fail();
  const age=+now-Date.parse(s.observedAt), taskAt=Date.parse(s.lastRunAt);
  if(!Number.isFinite(age)||age<0||age>30000||!Number.isFinite(taskAt)||+now-taskAt<0||+now-taskAt>120000)return fail();
  const local=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(taskAt)).map(p=>[p.type,p.value]));
  if(local.hour!=='05'||local.minute!=='00'||Number(local.second)>30)return fail();
  const chain=s.chain, ids=new Set();
  for(let i=0;i<chain.length;i++) {
    const p=chain[i];
    if(!Number.isSafeInteger(p.pid)||p.pid<=0||ids.has(p.pid)||!Number.isFinite(Date.parse(p.createdAt)))return fail();
    ids.add(p.pid);
    if(i&& (chain[i-1].parentPid!==p.pid||Date.parse(p.createdAt)>Date.parse(chain[i-1].createdAt)))return fail();
  }
  if(chain[0].pid!==nodePid||!same(chain[0].name,'node.exe')||!same(chain[1].name,'powershell.exe')
    ||Math.abs(Date.parse(chain[1].createdAt)-taskAt)>10000)return fail();
  const instance=s.instances[0], engine=chain.slice(1).find(p=>p.pid===instance.enginePid);
  // Shared services (svchost/services) are never enough to establish provenance.
  if(instance.path!==TASK||instance.state!==4||!guid.test(instance.instanceGuid??'')||!engine
    ||!(engine.pid===chain[1].pid&&same(engine.name,'powershell.exe'))
      &&!['taskeng.exe','taskhost.exe','taskhostw.exe'].includes(engine.name.toLowerCase()))return fail();
  const action=s.actions[0], tokens=action.arguments?.match(/"[^"]*"|[^\s]+/g)?.map(x=>x.replace(/^"|"$/g,''));
  const expected=['-NoProfile','-ExecutionPolicy','Bypass','-File',win32.join(runtimeRoot,'jobs','run-morning-dry-run.ps1'),'-ConfigPath',configPath];
  if(!same(win32.basename(action.path??''),'powershell.exe')||tokens?.length!==expected.length
    ||!tokens.every((x,i)=>same(x,expected[i])))return fail();
  return {verified:true,source:'TASK_SCHEDULER_COM_AND_LIVE_PROCESS_ANCESTRY',taskPath:TASK,
    instanceGuid:instance.instanceGuid,enginePid:instance.enginePid,nodePid,launcherPid:chain[1].pid,
    taskStartedAt:s.lastRunAt,observedAt:s.observedAt,
    triggerReasonVerified:false};
}

export async function captureMorningTaskProof({configPath,runKey,clock=()=>new Date(),probe=runPowerShell,nodePid=process.pid,platform=process.platform}={}) {
  if(platform!=='win32')return {verified:false,code:'NATIVE_SCHEDULER_WINDOWS_REQUIRED'};
  if(!/^morning-sales-\d{8}$/.test(runKey??''))return {verified:false,code:'NATIVE_SCHEDULER_DAILY_KEY_REQUIRED'};
  try {
    const config=JSON.parse((await readFile(configPath,'utf8')).replace(/^\uFEFF/,''));
    if(config.maturity!==0||!win32.isAbsolute(config.runtimeRoot??''))throw Error('config');
    const raw=await probe(fileURLToPath(new URL('./capture-morning-task.ps1',import.meta.url)),['-NodeProcessId',String(nodePid)],{timeoutMs:15000});
    const binding=verifyMorningTaskSnapshot(raw,{nodePid,configPath,runtimeRoot:config.runtimeRoot,now:clock()});
    if(!binding.verified)return binding;
    const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(binding.taskStartedAt)).replaceAll('-','');
    if(runKey!=='morning-sales-'+localDate)return {verified:false,code:'NATIVE_SCHEDULER_DATE_MISMATCH'};
    const record={schemaVersion:1,runKey,...binding,nativeSnapshot:{
      observedAt:raw.observedAt,nodePid:raw.nodePid,taskPath:raw.taskPath,lastRunAt:raw.lastRunAt,
      launcherMatchesAction:raw.launcherMatchesAction,
      chain:raw.chain.map(({pid,parentPid,name,createdAt})=>({pid,parentPid,name,createdAt})),
      instances:raw.instances.map(({path,instanceGuid,enginePid,state})=>({path,instanceGuid,enginePid,state})),
      actions:raw.actions.map(({path,arguments:args})=>({path,arguments:args})),
    }};
    const serialized=JSON.stringify(record,null,2)+'\n';
    const dir=win32.join(config.runtimeRoot,'state','scheduled-execution');
    await mkdir(dir,{recursive:true});
    // Never replace historical evidence or adopt a previous launch's proof.
    const path=win32.join(dir,runKey+'.json');
    await writeFile(path,serialized,{flag:'wx'});
    let vaultArchived=false;
    try {
      const vault=config.VAULT_ROOT;
      if(!win32.isAbsolute(vault??''))throw Error('vault');
      const {stat}=await import('node:fs/promises');
      if(!(await stat(win32.join(vault,'.obsidian'))).isDirectory())throw Error('vault');
      const archive=win32.join(vault,'AI-Sales','_logs','scheduled-execution');
      await mkdir(archive,{recursive:true});
      await writeFile(win32.join(archive,runKey+'.json'),serialized,{flag:'wx'});
      vaultArchived=true;
    } catch { /* Provenance and delivery are separate facts. */ }
    return {...record,path,sha256:sha(serialized),vaultArchived};
  } catch {return {verified:false,code:'NATIVE_SCHEDULER_CAPTURE_UNAVAILABLE'};}
}

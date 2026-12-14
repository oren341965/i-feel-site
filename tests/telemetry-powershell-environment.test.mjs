import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPowerShell} from '../.claude/skills/ai-sales-manager/scripts/managed-telemetry.mjs';
import {invokeMayaTelemetry,classifyMayaTelemetryFailure} from '../.claude/skills/ai-sales-manager/scripts/maya-review-worker.mjs';

test('both telemetry callers isolate child module discovery without changing the parent or other environment',async t=>{
  const previous=process.env.PSModulePath;
  process.env.PSModulePath='parent-PowerShell-Core-module-path';
  t.after(()=>{if(previous===undefined)delete process.env.PSModulePath;else process.env.PSModulePath=previous;});
  let calls=0;
  const spawnImpl=(executable,args,options)=>{
    calls++;
    assert.equal(executable,'powershell.exe');
    assert.equal(options.windowsHide,true);
    assert.equal(Object.keys(options.env).some(key=>key.toLowerCase()==='psmodulepath'),false);
    assert.deepEqual(options.env,Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='psmodulepath')));
    assert.equal(process.env.PSModulePath,'parent-PowerShell-Core-module-path');
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};
    queueMicrotask(()=>{child.stdout.end('{"ok":true}');child.emit('close',0);});
    return child;
  };
  assert.equal((await runPowerShell('existing-wrapper.ps1',[],{spawnImpl})).ok,true);
  assert.equal((await invokeMayaTelemetry('existing-wrapper.ps1',[],{spawnImpl,checkWrapper:async()=>{}})).ok,true);
  assert.equal(calls,2);
});

test('module discovery errors are distinct from DPAPI errors and never expose raw stderr',()=>{
  assert.equal(classifyMayaTelemetryFailure("ConvertTo-SecureString: module could not be loaded; private-test-value",1),'MAYA_TELEMETRY_POWERSHELL_MODULE_FAILED');
  assert.equal(classifyMayaTelemetryFailure('CouldNotAutoloadMatchingModule; private-test-value',1),'MAYA_TELEMETRY_POWERSHELL_MODULE_FAILED');
  assert.equal(classifyMayaTelemetryFailure('ConvertTo-SecureString: Key not valid for use in specified state; private-test-value',1),'MAYA_TELEMETRY_DPAPI_FAILED');
});

test('real Windows PowerShell loads its security module from both callers with an incompatible inherited module path', {skip:process.platform!=='win32'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'ifeel-ps-module-test-'));
  const previous=process.env.PSModulePath;
  t.after(async()=>{if(previous===undefined)delete process.env.PSModulePath;else process.env.PSModulePath=previous;await rm(root,{recursive:true,force:true});});
  const wrapper=join(root,'module probe.ps1');
  await writeFile(wrapper,`$ErrorActionPreference = 'Stop'
Get-Command ConvertTo-SecureString -ErrorAction Stop | Out-Null
$probe = ConvertTo-SecureString -String 'public-test-fixture' -AsPlainText -Force
if ($probe.Length -le 0) { exit 1 }
[Console]::Write('{"ok":true}')`);
  process.env.PSModulePath=join(root,'incompatible-parent-module-directory');
  assert.equal((await runPowerShell(wrapper,[])).ok,true);
  assert.equal((await invokeMayaTelemetry(wrapper,[])).ok,true);
  assert.equal(process.env.PSModulePath,join(root,'incompatible-parent-module-directory'));
});

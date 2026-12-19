import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCodexExecutable } from '../.claude/skills/ai-marketing-manager/scripts/codex-executable.mjs';

const base='C:\\Program Files\\WindowsApps\\OpenAI.Codex_';
const suffix='_x64__2p2nqsd0c76g0';
const old=base+'26.1201.5006.0'+suffix+'\\app\\resources\\codex.exe';
const active=base+'26.1215.4371.0'+suffix;
const activeExe=active+'\\app\\resources\\codex.exe';

test('resolves installed registered package after a version update',async()=>{
 assert.equal(await resolveCodexExecutable(old,{platform:'win32',queryInstallLocation:async()=>active,checkFile:async p=>p===activeExe}),activeExe);
});
test('preserves custom engine and non-Windows behavior',async()=>{
 for(const [platform,configured] of [['win32','C:\\custom\\codex.exe'],['linux',old]]){
  assert.equal(await resolveCodexExecutable(configured,{platform,queryInstallLocation:async()=>{throw new Error('must not query');}}),configured);
 }
});
test('fails closed for an absent package, invalid location or missing executable',async()=>{
 for(const loc of ['C:\\Temp\\OpenAI.Codex_26.1215.4371.0'+suffix, active+'\\..\\evil','',active+'\nC:\\other']){
  await assert.rejects(resolveCodexExecutable(old,{platform:'win32',queryInstallLocation:async()=>loc,checkFile:async()=>true}),/BROWN_CODEX_PACKAGE_UNAVAILABLE/);
 }
 await assert.rejects(resolveCodexExecutable(old,{platform:'win32',queryInstallLocation:async()=>active,checkFile:async()=>false}),/BROWN_CODEX_PACKAGE_UNAVAILABLE/);
 await assert.rejects(resolveCodexExecutable(old,{platform:'win32',queryInstallLocation:async()=>{throw new Error('query failed');}}),/BROWN_CODEX_PACKAGE_UNAVAILABLE/);
});


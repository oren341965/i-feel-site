import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import { win32 } from 'node:path';

const execFileAsync=promisify(execFile);
const packageLocation=/^[A-Z]:\\Program Files\\WindowsApps\\OpenAI\.Codex_\d+\.\d+\.\d+\.\d+_(?:x64|arm64)__2p2nqsd0c76g0$/iu;
const packageExecutable=/^[A-Z]:\\Program Files\\WindowsApps\\OpenAI\.Codex_\d+\.\d+\.\d+\.\d+_(?:x64|arm64)__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/iu;

async function queryRegisteredPackage(){
 const systemRoot=process.env.SystemRoot;
 if(!systemRoot||!win32.isAbsolute(systemRoot))throw new Error('BROWN_CODEX_PACKAGE_UNAVAILABLE');
 const powershell=win32.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const command="$ErrorActionPreference='Stop'; $p=Get-AppxPackage -Name OpenAI.Codex | Where-Object {$_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0'} | Sort-Object Version -Descending | Select-Object -First 1; if(!$p){exit 2}; [Console]::Write($p.InstallLocation)";
 const {stdout}=await execFileAsync(powershell,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:10000,maxBuffer:8192,encoding:'utf8'});
 return stdout.trim();
}

// Only the known Microsoft Store package path is resolved dynamically; other
// explicitly configured engines keep their existing behavior. No PATH search,
// untrusted shell interpolation, or fallback to a stale package executable.
export async function resolveCodexExecutable(configured,{
 platform=process.platform,queryInstallLocation=queryRegisteredPackage,
 checkFile=async p=>(await stat(p)).isFile(),
}={}){
 if(platform!=='win32'||!packageExecutable.test(configured))return configured;
 try{
   const location=await queryInstallLocation();
   if(typeof location!=='string'||!packageLocation.test(location))throw new Error('invalid location');
   const executable=win32.join(location,'app','resources','codex.exe');
   if(!await checkFile(executable))throw new Error('missing executable');
   return executable;
 }catch{throw new Error('BROWN_CODEX_PACKAGE_UNAVAILABLE');}
}


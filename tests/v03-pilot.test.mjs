import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reservePilotSlot,reportPilot} from '../.claude/skills/ai-marketing-manager/scripts/v03-pilot.mjs';
test('pilot reserves at most three sources across concurrent cycles, rejects technicians and never authorizes sends',async()=>{
 const root=await mkdtemp(join(tmpdir(),'v03-pilot-'));
 const config={runtimeRoot:root,v03Pilot:{enabled:true,id:'synthetic-pilot',maxProposals:3,approver:'Oren',customerSendsAllowed:false,activatedAt:'2026-01-01T00:00:00Z'}};
 const call=(n,kind='arik_assignment')=>({config,assignmentId:'test-'+n,row:{requestKey:String(n).padStart(64,'0'),itemId:String(n),updateId:String(n),kind,requesterRef:'monday-user:35965333'},packet:{provenance:[{itemId:String(n),updateId:String(n),sourceCreatedAt:'2026-01-02T00:00:00Z'}]}});
 assert.equal((await reservePilotSlot(call(9,'technician_observation'))).allowed,false);
 const reservations=await Promise.all([1,2,3,4,5].map(n=>reservePilotSlot(call(n))));assert.equal(reservations.filter(x=>x.allowed).length,3);
 let report=await reportPilot(config);assert.equal(report.reserved,3);assert.equal(report.prepared,0);
 await mkdir(join(root,'state','v03-service-claims'),{recursive:true});
 for(const row of report.rows)await writeFile(join(root,'state','v03-service-claims',row.requestKey+'.json'),JSON.stringify({status:'draft_prepared_pending_review',runId:123,deliverable:{path:'synthetic'}}));
 report=await reportPilot(config);assert.equal(report.prepared,3);assert.equal(report.status,'THREE_DRAFTS_READY_FOR_OREN_REVIEW');assert.equal(report.customerSendsAllowed,false);assert.equal(report.approvalTransfer,'NEVER_AUTOMATIC');assert.equal((await reservePilotSlot(call(6))).allowed,false);
});

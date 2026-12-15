import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSegmentResearch } from '../.claude/skills/ai-marketing-manager/scripts/segment-research.mjs';
import { collectRouteEvidence } from '../.claude/skills/ai-marketing-manager/scripts/worker-evidence.mjs';
import { makeInternalAssignment } from '../.claude/skills/ai-marketing-manager/scripts/worker-cycle.mjs';
import { roleFor } from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';
import { validateWorkerAssignment } from '../.claude/skills/ai-marketing-manager/scripts/codex-worker.mjs';
import { SALES_SCHEMA_VERSION } from '../.claude/skills/ai-sales-manager/scripts/analyze-sales.mjs';
const now = new Date('2026-12-02T03:00:00Z');
const row = route => ({ route, candidateName:'Example public project', sourceUrl:'https://example.com/project', signal:'Official project listing; no purchasing intent verified.', observedAt:'2026-12-01T19:00:00Z', evidenceDate:null, unknowns:['Project stage, interest and permission remain unverified.'], nextAction:'Brown verifies stage and existing CRM ownership before requesting contact approval.', draftInquiry:'Internal draft for approval only: would a controls planning review be relevant to this project?', classification:'research_candidate_unqualified' });
async function setup(t) {
 const root=await mkdtemp(join(tmpdir(),'brown-research-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'state'));
 const path=join(root,'state','brown-segment-research-2026-12-02.json');
 const packet={schemaVersion:1,workDate:'2026-12-02',generatedAt:'2026-12-01T20:00:00Z',rows:[row('V01'),row('V08')]};
 await writeFile(path,JSON.stringify(packet));return {root,path,packet};
}
test('dated private research supplies only route candidates without authorizing contact or counting leads',async t=>{
 const {root}=await setup(t);const r=await readSegmentResearch({config:{runtimeRoot:root},route:'V01',now});
 assert.equal(r.status,'RESEARCH_READY_FOR_REVIEW');assert.equal(r.rows.length,1);assert.equal(r.rows[0].route,'V01');assert.equal(r.qualifiedLeadCount,null);assert.equal(r.contactAuthorized,false);assert.equal(r.rows[0].evidenceDate,null);
 assert.equal((await readSegmentResearch({config:{runtimeRoot:root},route:'V02',now})).status,'SOURCE_REQUIRED');
 assert.equal((await readSegmentResearch({config:{runtimeRoot:root},route:'V01',now:new Date('2026-12-03T03:00:00Z')})).status,'SOURCE_REQUIRED');
});
test('stale, malformed and overbroad research cannot gain freshness from a copied file',async t=>{
 const {root,path,packet}=await setup(t);
 for(const bad of [
  {...packet,generatedAt:'2026-11-01T20:00:00Z'},
  {...packet,rows:[{...row('V01'),observedAt:'2026-11-01T20:00:00Z'}]},
  {...packet,rows:[{...row('V01'),classification:'qualified_lead'}]},
  {...packet,rows:[{...row('V01'),sourceUrl:'file:///private/file'}]},
  {...packet,rows:[row('V01'),row('V01')]},
 ]){
  await writeFile(path,JSON.stringify(bad));await utimes(path,now,now);
  const r=await readSegmentResearch({config:{runtimeRoot:root},route:'V01',now});assert.equal(r.status,'RESEARCH_INVALID_OR_STALE');assert.deepEqual(r.rows,[]);
 }
});
test('research reader rejects symlinked packets',async t=>{
 const {root,path,packet}=await setup(t);const other=join(root,'other.json');await writeFile(other,JSON.stringify(packet));await rm(path);
 try {await symlink(other,path);} catch(error) {
  if(process.platform!=='win32'||error.code!=='EPERM')throw error;
  t.skip('Windows account cannot create file symlinks; run this path-safety case on a symlink-capable host');return;
 }
 assert.equal((await readSegmentResearch({config:{runtimeRoot:root},route:'V01',now})).status,'RESEARCH_INVALID_OR_STALE');
});
test('preplanned assignments retain their bound research when the new collector is installed',async t=>{
 const {root}=await setup(t);const configPath=join(root,'config.json');await writeFile(configPath,JSON.stringify({runtimeRoot:root}));
 const assignment=makeInternalAssignment({role:roleFor('V01'),now,policy:'Read-only policy.',sourceRef:'existing-route-plan'});
 assignment.evidence.push({id:'segment-research-candidates',text:JSON.stringify({status:'RESEARCH_READY_FOR_REVIEW',rows:[row('V01')]}),observedAt:now.toISOString(),kind:'verified_existing_artifact'});
 const original=JSON.stringify(assignment);
 const collected=await collectRouteEvidence({assignment,configPath,now,fetchImpl:async()=>{throw new Error('offline');}});
 assert.equal(collected.some(r=>r.id==='segment-research-candidates'),false);
 assert.equal(JSON.stringify(assignment),original);
 validateWorkerAssignment({...assignment,evidence:[...assignment.evidence,...collected]},now.getTime());
});
test('oversized Hebrew research remains an explicit source gap instead of stranding a daily worker claim',async t=>{
 const {root,path,packet}=await setup(t);
 packet.rows=Array.from({length:3},(_,i)=>({...row('V01'),sourceUrl:`https://example.com/${i}`,signal:'א'.repeat(1800),nextAction:'א'.repeat(1200),draftInquiry:'א'.repeat(2000),unknowns:Array(8).fill('א'.repeat(400))}));
 await writeFile(path,JSON.stringify(packet));
 assert.equal((await readSegmentResearch({config:{runtimeRoot:root},route:'V01',now})).status,'RESEARCH_OVER_LIMIT');
 const configPath=join(root,'config.json');await writeFile(configPath,JSON.stringify({runtimeRoot:root}));
 const assignment=makeInternalAssignment({role:roleFor('V01'),now,policy:'Read-only policy. '.repeat(900),sourceRef:'existing-route-plan'});
 const collected=await collectRouteEvidence({assignment,configPath,now,fetchImpl:async()=>new Response('<title>Project</title><main>'+('א'.repeat(13500))+'</main>',{headers:{'Content-Type':'text/html'}})});
 assert.equal(JSON.parse(collected.find(r=>r.id==='segment-research-candidates').text).status,'RESEARCH_OVER_LIMIT');
 validateWorkerAssignment({...assignment,evidence:[...assignment.evidence,...collected]},now.getTime());
});
test('collector uses embedded aggregate generation time, withholds stale aggregate and includes unqualified research',async t=>{
 const {root}=await setup(t);const configPath=join(root,'config.json');const snapshot=join(root,'aggregate.json');
 await writeFile(configPath,JSON.stringify({runtimeRoot:root,connections:{monday:{snapshotFile:snapshot}}}));
 const snap={schemaVersion:SALES_SCHEMA_VERSION,boardId:'2732725332',analysisComplete:true,generatedAt:'2026-11-01T03:00:00Z',counts:{open:55}};
 await writeFile(snapshot,JSON.stringify(snap));await utimes(snapshot,now,now);
 const get=()=>collectRouteEvidence({assignment:{route:'V01'},configPath,now,fetchImpl:async()=>{throw new Error('offline');}});
 let rows=await get();let aggregate=JSON.parse(rows.find(r=>r.id==='sales-aggregate').text);
 assert.equal(aggregate.usableAsCurrent,false);assert.equal(aggregate.aggregate,null);assert.equal(aggregate.sourceObservedAt,snap.generatedAt);
 assert.equal(JSON.parse(rows.find(r=>r.id==='segment-research-candidates').text).rows.length,1);
 await writeFile(snapshot,JSON.stringify({...snap,generatedAt:now.toISOString()}));rows=await get();aggregate=JSON.parse(rows.find(r=>r.id==='sales-aggregate').text);
 assert.equal(aggregate.usableAsCurrent,true);assert.equal(aggregate.aggregate.counts.open,55);
 await writeFile(snapshot,JSON.stringify({...snap,schemaVersion:SALES_SCHEMA_VERSION-1,generatedAt:now.toISOString()}));rows=await get();aggregate=JSON.parse(rows.find(r=>r.id==='sales-aggregate').text);
 assert.equal(aggregate.usableAsCurrent,false);assert.equal(aggregate.aggregate,null);
});

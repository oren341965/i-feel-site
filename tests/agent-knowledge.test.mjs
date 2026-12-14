import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readAgentKnowledge } from '../.claude/skills/ai-marketing-manager/scripts/agent-knowledge.mjs';
import { collectRouteEvidence } from '../.claude/skills/ai-marketing-manager/scripts/worker-evidence.mjs';
import { makeInternalAssignment } from '../.claude/skills/ai-marketing-manager/scripts/worker-cycle.mjs';
import { roleFor } from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';
import { validateWorkerAssignment } from '../.claude/skills/ai-marketing-manager/scripts/codex-worker.mjs';
const hash = data => createHash('sha256').update(data).digest('hex');
const now = new Date('2026-12-05T05:00:00Z');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ifeel-knowledge-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const release = join(root, 'Knowledge', 'Agents', '2026-12-05');
  await mkdir(join(release, 'v01'), {recursive:true});
  const packet = {schemaVersion:1,role:'V01',sourceDate:'2026-12-05',status:'DRAFT_KNOWLEDGE_NOT_POLICY',
    sources:[{sourceDate:'2022-05-29',status:'historical_requires_review',summary:'Historical payment terms require current contract verification.'}],limits:['No action authority.']};
  const manifest = {schemaVersion:1,roles:[{role:'V01',runtimeEvidencePath:'v01/evidence.json'}],files:[]};
  const config = {runtimeRoot:root,VAULT_ROOT:root,agentKnowledge:{enabled:true,release:'2026-12-05',manifestSha256:''}};
  const publish = async () => {
    const raw = JSON.stringify(packet);
    await writeFile(join(release,'v01','evidence.json'), raw);
    manifest.files = [{path:'v01/evidence.json',bytes:Buffer.byteLength(raw),sha256:hash(raw)}];
    const index = JSON.stringify(manifest);
    await writeFile(join(release,'manifest.json'),index);
    config.agentKnowledge.manifestSha256=hash(index);
  };
  await publish();return {root,release,packet,manifest,config,publish};
}
test('pinned packet preserves historical dates and never asserts worker consumption', async t => {
  const {config}=await fixture(t);
  const result=await readAgentKnowledge({config,route:'V01'});
  assert.equal(result.status,'KNOWLEDGE_READY_FOR_REVIEW');
  assert.equal(result.content.sources[0].sourceDate,'2022-05-29');
  assert.equal(result.content.sources[0].status,'historical_requires_review');
  assert.equal(result.automaticConsumptionProven,false);
  assert.equal((await readAgentKnowledge({config:{},route:'V01'})).status,'KNOWLEDGE_DISABLED');
});
test('synced packet edits and unpinned manifest edits are withheld', async t => {
  const f=await fixture(t);
  await writeFile(join(f.release,'v01','evidence.json'),'{}');
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
  await f.publish();await writeFile(join(f.release,'manifest.json'),'{}');
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).status,'KNOWLEDGE_INVALID_OR_MISSING');
});
test('wrong role, traversal, duplicate role and oversized packets remain unavailable', async t => {
  const f=await fixture(t);
  for(const route of ['V02','../V01']) assert.equal((await readAgentKnowledge({config:f.config,route})).content,null);
  f.manifest.roles.push({...f.manifest.roles[0]});await f.publish();
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
  f.manifest.roles.pop();f.manifest.roles[0].runtimeEvidencePath='../outside.json';await f.publish();
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
  f.manifest.roles[0].runtimeEvidencePath='v01/evidence.json';f.packet.role='V08';await f.publish();
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
  f.packet.role='V01';f.packet.title='א'.repeat(30000);await f.publish();
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
});
test('junction or symlink directory cannot redirect a packet read', async t => {
  const f=await fixture(t);const source=join(f.release,'v01'),other=join(f.root,'other');
  await rename(source,other);await symlink(other,source,process.platform==='win32'?'junction':'dir');
  assert.equal((await readAgentKnowledge({config:f.config,route:'V01'})).content,null);
});
test('existing collector binds knowledge to an assignment without overwriting prior evidence', async t => {
  const f=await fixture(t);const configPath=join(f.root,'config.json');await writeFile(configPath,JSON.stringify(f.config));
  const assignment=makeInternalAssignment({role:roleFor('V01'),now,policy:'Read only.',sourceRef:'knowledge-test'});
  const collect=()=>collectRouteEvidence({assignment,configPath,now,fetchImpl:async()=>{throw new Error('offline');}});
  const rows=await collect();const knowledge=rows.find(row=>row.id==='agent-knowledge');
  assert.equal(JSON.parse(knowledge.text).status,'KNOWLEDGE_READY_FOR_REVIEW');
  validateWorkerAssignment({...assignment,evidence:[...assignment.evidence,...rows]},now.getTime());
  assignment.evidence.push(knowledge);const before=JSON.stringify(assignment);
  assert.equal((await collect()).some(row=>row.id==='agent-knowledge'),false);
  assert.equal(JSON.stringify(assignment),before);
  f.config.agentKnowledge.enabled=false;await writeFile(configPath,JSON.stringify(f.config));assignment.evidence.pop();
  assert.equal((await collect()).some(row=>row.id==='agent-knowledge'),false);
});

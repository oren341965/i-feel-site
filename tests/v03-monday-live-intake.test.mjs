import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {collectMondayServiceIntake,selectServiceRequest,claimServiceRequests,finalizeServiceClaims} from '../.claude/skills/ai-marketing-manager/scripts/monday-service-intake.mjs';
const now=new Date('2026-12-04T10:00:00Z');
const source=()=>({id:'456',item_id:'123',text_body:'V03: להכין הצעה להחלפת מפסק בחדר',created_at:'2026-12-04T09:00:00Z',updated_at:'2026-12-04T09:00:00Z',creator:{id:'35965333',email:'support@i-feel.co.il'},replies:[]});
const item=()=>({id:'123',name:'Synthetic case',state:'active',board:{id:'3011387201'},group:{id:'topics'},column_values:[{id:'status',text:'4. בטיפול'},{id:'multiple_person_mkt2hdnw',value:JSON.stringify({personsAndTeams:[{id:999,kind:'person'}]})},{id:'long_text2',text:'Existing wiring requires technician confirmation'}],updates:[source()]});
const config=root=>({runtimeRoot:root,maturity:0,v03ServiceIntake:{enabled:true,boardId:'3011387201',ownerUserId:'35965333',mode:'draft_only',customerSendsAllowed:false,since:'2026-12-04T00:00:00Z'},connections:{monday:{readOnly:true,writesAllowed:false,structuralChangesAllowed:false,connected:true,liveVerified:true,localBridge:{enabled:true}}}});
const client=async(q,v)=>q.includes('boards(')?{boards:[{id:'3011387201',updates:[source()]}]}:{items:[item()]};
test('live discovery verifies board, source and requester without inheriting send permission',async()=>{
 const r=await collectMondayServiceIntake({config:config(tmpdir()),now,client});
 assert.equal(r.requests.length,1);assert.equal(r.paginationComplete,true);assert.equal(r.requests[0].customerSendAuthorized,false);
 assert.deepEqual(r.requests[0].productIds,['zwave-switch']);assert.match(r.requests[0].sourceUrl,/123\/posts\/456$/);
});
test('assigned technician is accepted; unrelated users, forged owner email and team assignment are rejected',()=>{
 const u=source();u.creator={id:'999',email:'technician@i-feel.co.il'};
 assert.equal(selectServiceRequest(item(),u,[u],now).request.kind,'technician_observation');
 for(const creator of [{id:'998',email:'technician@i-feel.co.il'},{id:'35965333',email:'other@example.com'}]){u.creator=creator;assert.equal(selectServiceRequest(item(),u,[u],now).reason,'REQUESTER_NOT_VERIFIED');}
 u.creator={id:'999',email:'technician@i-feel.co.il'};const i=item();i.column_values[1].value=JSON.stringify({personsAndTeams:[{id:999,kind:'team'}]});assert.equal(selectServiceRequest(i,u,[u],now).reason,'REQUESTER_NOT_VERIFIED');
});
test('closed, unknown, changed, cancelled and KNX requests never become quote inputs',()=>{
 for(const status of ['8. הסתיים','PDF','unknown']){const i=item();i.column_values[0].text=status;assert.equal(selectServiceRequest(i,source(),[source()],now).reason,'CASE_NOT_CONFIRMED_OPEN');}
 const changed=source();changed.text_body+=' new text';assert.equal(selectServiceRequest(item(),source(),[changed],now).reason,'SOURCE_CHANGED');
 for(const text of ['V03: בטל הצעה למפסק','V03: הצעה למפסק KNX']){const u=source();u.text_body=text;assert.equal(selectServiceRequest(item(),u,[u],now).reason,'CANCELLED_OR_OUT_OF_SCOPE');}
 const reply={id:'789',created_at:'2026-12-04T09:30:00Z',text_body:'Please cancel',creator:{id:'999'}};const u=source();u.replies=[reply];assert.equal(selectServiceRequest(item(),source(),[u],now).reason,'NEWER_CONTEXT_REQUIRES_REVIEW');
});
test('disabled connector does no reads; config and incomplete pagination fail closed',async()=>{
 const c=config(tmpdir());c.v03ServiceIntake.enabled=false;
 const r=await collectMondayServiceIntake({config:c,client:()=>{throw Error('must not read');}});assert.equal(r.status,'SERVICE_INTAKE_NOT_CONNECTED');
 c.v03ServiceIntake.enabled=true;c.v03ServiceIntake.customerSendsAllowed=true;await assert.rejects(collectMondayServiceIntake({config:c,now,client}),/CONFIG_INVALID/);
 const repeated=async()=>({boards:[{id:'3011387201',updates:Array.from({length:100},(_,i)=>({...source(),id:String(i+1000)}))}]});
 await assert.rejects(collectMondayServiceIntake({config:config(tmpdir()),now,client:repeated}),/PAGINATION_DUPLICATE/);
 await assert.rejects(collectMondayServiceIntake({config:config(tmpdir()),now,client:async()=>{throw Error('missing updates:read');}}),/updates:read/);
});
test('claims deduplicate across assignments and keep failed or ambiguous work for reconciliation',async()=>{
 const root=await mkdtemp(join(tmpdir(),'v03-claims-'));try{
 const c=config(root);const packet=await collectMondayServiceIntake({config:c,now,client});
 const first=await claimServiceRequests(packet,{config:c,assignmentId:'assignment-one'});assert.equal(first.requests.length,1);
 const second=await claimServiceRequests(packet,{config:c,assignmentId:'assignment-two'});assert.equal(second.requests.length,0);assert.equal(second.duplicates.length,1);
 const key=first.requests[0].requestKey;const path=join(root,'state','v03-service-claims',key+'.json');
 await finalizeServiceClaims({config:c,assignmentId:'assignment-one',receipt:{status:'failed'}});assert.equal(JSON.parse(await readFile(path)).status,'claimed');
 const artifact={result:{draftMarkdown:'Actual draft linked to '+first.requests[0].sourceUrl}};const resultPath=join(root,'result.json');await writeFile(resultPath,JSON.stringify(artifact));
 const digest=createHash('sha256').update(JSON.stringify(artifact)).digest('hex');
 await finalizeServiceClaims({config:c,assignmentId:'assignment-one',receipt:{status:'succeeded',result:{runId:123},deliverable:{path:resultPath,digest}}});
 const final=JSON.parse(await readFile(path));assert.equal(final.status,'draft_prepared_pending_review');assert.equal(final.customerSendAuthorized,false);
 }finally{await rm(root,{recursive:true,force:true});}
});

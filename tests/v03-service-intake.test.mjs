import test from 'node:test';
import assert from 'node:assert/strict';
import { validateServiceIntake, priceDraft } from '../.claude/skills/ai-marketing-manager/scripts/service-upgrade-intake.mjs';
const now=new Date('2026-12-04T06:00:00Z');
const packet=()=>({schemaVersion:1,boardId:'3011387201',observedAt:now.toISOString(),requests:[{itemId:'123',updateId:'456',kind:'technician_observation',requesterRef:'verified-monday-user',summary:'Resident requests a GP9 scene change',productIds:['scene-programming']}]});
test('technician and Arik source records remain draft-only and bind to exact Monday updates',()=>{
 for(const kind of ['arik_assignment','technician_observation']){
 const p=packet();p.requests[0].kind=kind;p.requests[0].customerSendAuthorized=true;
 const r=validateServiceIntake(p,now).requests[0];assert.equal(r.arikReviewRequired,true);assert.equal(r.customerSendAuthorized,false);assert.match(r.sourceUrl,/123\/posts\/456$/);
 }
});
test('wrong board, duplicate, stale and oversized source records fail closed',()=>{
 const p=packet();p.boardId='2732725332';assert.throws(()=>validateServiceIntake(p,now));
 const q=packet();q.requests.push(q.requests[0]);assert.throws(()=>validateServiceIntake(q,now));
 const stale=packet();stale.observedAt='2026-12-01T06:00:00Z';assert.throws(()=>validateServiceIntake(stale,now));
 const huge=packet();huge.requests[0].summary='x'.repeat(1501);assert.throws(()=>validateServiceIntake(huge,now));
});
const terms={vatBasisPoints:1800,priceObservedAt:'2026-12-04T05:00:00Z',validUntil:'2026-12-05T05:00:00Z',now};
test('quote arithmetic includes explicitly priced labor and never authorizes sending',()=>{
 const q=priceDraft([{quantity:2,unitAgorot:39500,sourceRef:'test-equipment'},{quantity:1,unitAgorot:10000,sourceRef:'synthetic-test-labor'}],terms);
 assert.equal(q.subtotalAgorot,89000);assert.equal(q.vatAgorot,16020);assert.equal(q.totalAgorot,105020);assert.equal(q.sendAuthorized,false);
});
test('unknown labor, missing source, expiry and overflow cannot produce a total',()=>{
 for(const line of [{quantity:1,unitAgorot:null,sourceRef:'labor'},{quantity:1,unitAgorot:100,sourceRef:''}])assert.equal(priceDraft([line],terms).totalAgorot,null);
 assert.equal(priceDraft([{quantity:1,unitAgorot:100,sourceRef:'price'}],{...terms,validUntil:'2026-12-01'}).totalAgorot,null);
 assert.throws(()=>priceDraft([{quantity:2,unitAgorot:Number.MAX_SAFE_INTEGER,sourceRef:'test'}],terms));
});

test('new service categories remain source-bound and cannot authorize sending',()=>{
 const p=packet();p.requests[0].productIds=['ir-ac-control','controller-replacement','monthly-service'];
 const r=validateServiceIntake(p,now).requests[0];
 assert.deepEqual(r.productIds,p.requests[0].productIds);assert.equal(r.customerSendAuthorized,false);
 p.requests[0].productIds=['knx'];assert.throws(()=>validateServiceIntake(p,now));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectRouteEvidence} from '../.claude/skills/ai-marketing-manager/scripts/worker-evidence.mjs';
test('V03 privately loads approved price evidence; unsafe send configuration fails closed',async()=>{
 const root=await mkdtemp(join(tmpdir(),'v03-pricebook-'));await mkdir(join(root,'config'));
 const configPath=join(root,'config.json');await writeFile(configPath,JSON.stringify({runtimeRoot:root}));
 const path=join(root,'config','v03-owner-pricebook.json');
 const book={schemaVersion:1,approvedBy:'Oren',approvedAt:'2026-01-01T00:00:00Z',currency:'ILS',vatIncluded:false,customerSendsAllowed:false,items:[{id:'synthetic-item',price:123}]};
 const args={assignment:{route:'V03',id:'test-pricebook',evidence:[{id:'service-upgrade-intake',text:'synthetic'}]},configPath,fetchImpl:async()=>{throw Error('no-network');}};
 await writeFile(path,JSON.stringify(book));
 let rows=await collectRouteEvidence(args);let data=JSON.parse(rows.find(x=>x.id==='v03-owner-pricebook').text);
 assert.equal(data.status,'OWNER_APPROVED_PRICEBOOK');assert.equal(data.items[0].price,123);assert.equal(data.customerSendsAllowed,false);assert.equal(data.approvedAt,book.approvedAt);
 book.customerSendsAllowed=true;await writeFile(path,JSON.stringify(book));rows=await collectRouteEvidence(args);data=JSON.parse(rows.find(x=>x.id==='v03-owner-pricebook').text);assert.equal(data.status,'PRICEBOOK_UNAVAILABLE');assert.equal(data.prices,null);
});

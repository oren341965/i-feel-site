import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, open, lstat } from 'node:fs/promises';
import { join, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONTACT_BOARD = '3040781819';
export const SALES_BOARD = '2732725332';
const GROUP = '1661692623______________';
const CONTACT_COLS = ['text77','text6','email','text_mm7a6gn8','text_mm7aawbb','boolean_mm6wggnf','long_text8'];
const SALES_COLS = ['status','multiple_person_mm3skptj','text_mm777ab1','date_mm3svrkx'];
const digest = s => createHash('sha256').update(s).digest('hex');
const fail = c => { throw new Error(c); };
const str = (v,n=250) => typeof v==='string' && v.trim().length>0 && v.length<=n && !/[\u0000-\u001f]/u.test(v);
const norm = v => String(v??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const id = v => typeof v==='string' && /^\d{1,20}$/.test(v);
const validEmail = v => str(v,254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const validDate = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const validSource = v => { try {const u=new URL(v);return str(v,700)&&u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&!u.hostname.endsWith('.local');}catch{return false;} };
const fields = (x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const vals = item => Object.fromEntries((item.column_values??[]).map(c=>[c.id,c.text??'']));
const owners = item => { const col=(item.column_values??[]).find(c=>c.id==='multiple_person_mm3skptj');if(!col)fail('OWNER_COLUMN_MISSING');try{const a=JSON.parse(col.value??'{}')?.personsAndTeams??[];if(!Array.isArray(a))fail('OWNER_VALUE_INVALID');return a;}catch{fail('OWNER_VALUE_INVALID');} };
const suppressed = item => {const c=(item.column_values??[]).find(x=>x.id==='boolean_mm6wggnf');try{const v=JSON.parse(c?.value??'null');if(v?.checked===true||v?.checked==='true')return true;}catch{}return ['true','v','checked','1','כן'].includes(norm(c?.text));};
const salesActive = s => /^(?:[1-9]|10|11)\. /u.test(s) && !/הסתיים|נסגרה|הועבר/u.test(s);
const sourceId = a => 'brown:contact:'+digest(norm(a.email)+'|'+norm(a.sourceUrl)).slice(0,32);

export function validateBatch(batch,now=new Date()) {
 if(!fields(batch,['schemaVersion','batchId','createdAt','actions'])||batch.schemaVersion!==1||!str(batch.batchId,80)||!/^[a-z0-9-]+$/.test(batch.batchId)||!Number.isFinite(Date.parse(batch.createdAt))||Date.parse(batch.createdAt)>now.getTime()+60000||now.getTime()-Date.parse(batch.createdAt)>24*3600000||!Array.isArray(batch.actions)||batch.actions.length<1||batch.actions.length>50)fail('BATCH_INVALID');
 const seen=new Set();
 for(const a of batch.actions) {
  if(a?.kind==='contact_create'){
   if(!fields(a,['kind','name','company','email','segment','sourceUrl','verifiedAt','contactPermission'])||!str(a.name)||!str(a.company)||!validEmail(a.email)||!str(a.segment,100)||!validSource(a.sourceUrl)||!Number.isFinite(Date.parse(a.verifiedAt))||Date.parse(a.verifiedAt)>now.getTime()+60000||now.getTime()-Date.parse(a.verifiedAt)>72*3600000||a.contactPermission!=='not_granted')fail('CONTACT_ACTION_INVALID');
   const key=norm(a.email);if(seen.has(key))fail('BATCH_DUPLICATE');seen.add(key);
  }else if(a?.kind==='sales_followup'){
   if(!fields(a,['kind','itemId','expectedUpdatedAt','expectedStatus','ownerId','nextAction','followupDate'])||!id(a.itemId)||!Number.isFinite(Date.parse(a.expectedUpdatedAt))||!salesActive(a.expectedStatus)||!id(a.ownerId)||!Number.isSafeInteger(Number(a.ownerId))||!str(a.nextAction,500)||!validDate(a.followupDate)||a.followupDate<now.toISOString().slice(0,10))fail('SALES_ACTION_INVALID');
   if(seen.has(a.itemId))fail('BATCH_DUPLICATE');seen.add(a.itemId);
  }else fail('ACTION_NOT_ALLOWED');
 }
 return batch;
}

// This adapter is intentionally not available to child workers. A separate
// authorized writer credential is required; do not use the read-only bridge.
export function mondayAdapter({token,fetchImpl=fetch}) {
 if(!str(token,16384))fail('WRITER_CREDENTIAL_INVALID');
 async function request(query,variables){
  const r=await fetchImpl('https://api.monday.com/v2',{method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(25000),redirect:'error'});
  if(!r.ok)fail('MONDAY_HTTP_FAILED');
  const j=await r.json();if(j.errors?.length||!j.data)fail('MONDAY_GRAPHQL_FAILED');return j.data;
 }
 const selection = cols => 'id name updated_at board { id } column_values(ids:'+JSON.stringify(cols)+') { id text value }';
 return {
  async contacts(){
   const first=await request('query($b:[ID!]!){boards(ids:$b){id items_count items_page(limit:500){cursor items{'+selection(CONTACT_COLS)+'}}}}',{b:[CONTACT_BOARD]});
   const b=first.boards?.[0];if(String(b?.id)!==CONTACT_BOARD||!Number.isSafeInteger(b.items_count))fail('CONTACT_BOARD_UNVERIFIED');
   let page=b.items_page;const rows=[];const cursors=new Set();
   while(page){rows.push(...page.items);if(rows.length>20000)fail('CONTACT_SNAPSHOT_LIMIT');if(!page.cursor)break;if(cursors.has(page.cursor))fail('CONTACT_CURSOR_REPEAT');cursors.add(page.cursor);page=(await request('query($c:String!){next_items_page(cursor:$c,limit:500){cursor items{'+selection(CONTACT_COLS)+'}}}',{c:page.cursor})).next_items_page;if(!page)fail('CONTACT_SNAPSHOT_INCOMPLETE');}
   if(rows.length!==b.items_count||new Set(rows.map(r=>r.id)).size!==rows.length)fail('CONTACT_SNAPSHOT_INCOMPLETE');return rows;
  },
  async item(itemId,board){
   const d=await request('query($i:[ID!]!){items(ids:$i){'+selection(board===CONTACT_BOARD?CONTACT_COLS:SALES_COLS)+'}}',{i:[itemId]});const i=d.items?.[0];if(String(i?.board?.id)!==board)fail('ITEM_BOARD_MISMATCH');return i;
  },
  async createContact(a){
   const cv={text77:a.name,text6:a.company,email:{email:a.email,text:a.email},text_mm7a6gn8:sourceId(a),text_mm7aawbb:a.segment,boolean_mm6wggnf:{checked:'true'},long_text8:{text:'Verified source: '+a.sourceUrl+' | '+a.verifiedAt+' | No marketing permission granted'}};
   const d=await request('mutation($b:ID!,$g:String!,$n:String!,$v:JSON!){create_item(board_id:$b,group_id:$g,item_name:$n,column_values:$v){id}}',{b:CONTACT_BOARD,g:GROUP,n:a.name+' | '+a.company,v:JSON.stringify(cv)});if(!id(String(d.create_item?.id??'')))fail('CREATE_RECEIPT_MISSING');return String(d.create_item.id);
  },
  async updateFollowup(a,assignOwner){
   const cv={text_mm777ab1:a.nextAction,date_mm3svrkx:{date:a.followupDate}};
   if(assignOwner)cv.multiple_person_mm3skptj={personsAndTeams:[{id:Number(a.ownerId),kind:'person'}]};
   const d=await request('mutation($b:ID!,$i:ID!,$v:JSON!){change_multiple_column_values(board_id:$b,item_id:$i,column_values:$v){id}}',{b:SALES_BOARD,i:a.itemId,v:JSON.stringify(cv)});if(String(d.change_multiple_column_values?.id)!==a.itemId)fail('UPDATE_RECEIPT_MISSING');return a.itemId;
  }
 };
}

export async function executeBatch({batch,adapter,apply=false,now=new Date(),allowedOwners=[]}){
 validateBatch(batch,now);
 const results=[];let writes=0;
 const contacts=batch.actions.some(a=>a.kind==='contact_create')?await adapter.contacts():[];
 const contactKeys=new Set(contacts.flatMap(i=>{const v=vals(i);return [norm(v.email),norm(v.text_mm7a6gn8),norm(v.text77)+'|'+norm(v.text6)].filter(Boolean);}));
 // Fail before writes if an owner is not authorized. Existing owner is never replaced.
 for(const a of batch.actions)if(a.kind==='sales_followup'&&!allowedOwners.includes(a.ownerId))fail('OWNER_NOT_ALLOWLISTED');
 for(const [index,a] of batch.actions.entries()){
  if(a.kind==='contact_create'){
   const keys=[norm(a.email),norm(sourceId(a)),norm(a.name)+'|'+norm(a.company)];
   if(keys.some(k=>contactKeys.has(k))){results.push({index,status:'DUPLICATE_SKIPPED'});continue;}
   if(!apply){results.push({index,status:'READY_PREVIEW'});keys.forEach(k=>contactKeys.add(k));continue;}
   // Refresh before the mutation, fail on incomplete pagination, and never retry an uncertain mutation.
   const current=await adapter.contacts();
   if(current.some(i=>{const v=vals(i);return keys.includes(norm(v.email))||keys.includes(norm(v.text_mm7a6gn8))||keys.includes(norm(v.text77)+'|'+norm(v.text6));})){results.push({index,status:'DUPLICATE_SKIPPED'});continue;}
   let itemId;try{itemId=await adapter.createContact(a);writes++;const i=await adapter.item(itemId,CONTACT_BOARD),v=vals(i);if(norm(v.email)!==norm(a.email)||v.text_mm7a6gn8!==sourceId(a)||norm(v.text77)!==norm(a.name)||norm(v.text6)!==norm(a.company)||norm(v.text_mm7aawbb)!==norm(a.segment)||!String(v.long_text8??'').includes(a.sourceUrl)||!suppressed(i))fail('CONTACT_READBACK_MISMATCH');}catch{results.push({index,itemId,status:'RECONCILE_WRITE_UNCERTAIN'});break;}
   keys.forEach(k=>contactKeys.add(k));results.push({index,itemId,status:'VERIFIED_CREATED'});
  }else{
   const i=await adapter.item(a.itemId,SALES_BOARD),v=vals(i),o=owners(i);
   const sameOwner=o.some(p=>String(p.id)===a.ownerId&&p.kind==='person');
   if(v.text_mm777ab1===a.nextAction&&v.date_mm3svrkx===a.followupDate&&sameOwner&&v.status===a.expectedStatus){results.push({index,itemId:a.itemId,status:'ALREADY_APPLIED'});continue;}
   if(i.updated_at!==a.expectedUpdatedAt||v.status!==a.expectedStatus||(o.length&&!sameOwner)){results.push({index,itemId:a.itemId,status:'STALE_OR_OWNER_CONFLICT'});continue;}
   if(!apply){results.push({index,itemId:a.itemId,status:'READY_PREVIEW'});continue;}
   try{await adapter.updateFollowup(a,!o.length);writes++;const fresh=await adapter.item(a.itemId,SALES_BOARD),f=vals(fresh);if(f.status!==a.expectedStatus||f.text_mm777ab1!==a.nextAction||f.date_mm3svrkx!==a.followupDate||!owners(fresh).some(p=>String(p.id)===a.ownerId&&p.kind==='person'))fail('SALES_READBACK_MISMATCH');}catch{results.push({index,itemId:a.itemId,status:'RECONCILE_WRITE_UNCERTAIN'});break;}
   results.push({index,itemId:a.itemId,status:'VERIFIED_UPDATED'});
  }
 }
 return {batchId:batch.batchId,mode:apply?'SCOPED_WRITE':'PREVIEW',requested:batch.actions.length,processed:results.length,writes,verified:results.filter(x=>x.status.startsWith('VERIFIED_')).length,externalSends:0,results};
}

export async function runApprovedWriter({configPath,batchPath,apply=false,now=new Date(),adapterFactory=mondayAdapter}){
 const config=JSON.parse((await readFile(configPath,'utf8')).replace(/^\uFEFF/u,''));const w=config.boundedCrmWriter;
 if(!w||w.enabled!==true||!isAbsolute(config.runtimeRoot??'')||!Array.isArray(w.allowedOwners)||!w.allowedOwners.every(id)||!isAbsolute(w.credentialFile??'')||!isAbsolute(batchPath))fail('WRITER_NOT_COMMISSIONED');
 if(w.credentialFile===config.connections?.monday?.localBridge?.apiTokenCredentialFile)fail('READ_ONLY_CREDENTIAL_FORBIDDEN');
 const meta=await lstat(batchPath);if(!meta.isFile()||meta.isSymbolicLink()||meta.size>128000)fail('BATCH_FILE_INVALID');
 const raw=await readFile(batchPath,'utf8');if(digest(raw)!==w.approvedBatchSha256)fail('BATCH_NOT_APPROVED');
 const batch=validateBatch(JSON.parse(raw.replace(/^\uFEFF/u,'')),now);
 if(apply&&w.allowWrite!==true)fail('WRITE_NOT_AUTHORIZED');
 const root=join(config.runtimeRoot,'state','bounded-crm-writer');await mkdir(root,{recursive:true});
 const lock=await open(join(root,'writer.lock'),'wx');
 let release=!apply;
 try{
  await lock.writeFile(JSON.stringify({batchId:batch.batchId,batchSha256:digest(raw),mode:apply?'apply':'preview',startedAt:now.toISOString()}));
  await lock.sync();
  const token=(await readFile(w.credentialFile,'utf8')).trim();
  const report=await executeBatch({batch,adapter:adapterFactory({token}),apply,now,allowedOwners:w.allowedOwners});
  await writeFile(join(root,batch.batchId+'-'+(apply?'apply':'preview')+'-'+Date.now()+'.json'),JSON.stringify(report,null,2),{flag:'wx'});
  release=!apply||!report.results.some(r=>r.status==='RECONCILE_WRITE_UNCERTAIN');
  return report;
 }finally{await lock.close();if(release)await import('node:fs/promises').then(fs=>fs.unlink(join(root,'writer.lock')));}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [configPath,batchPath,mode]=process.argv.slice(2);if(!configPath||!batchPath||!['preview','apply'].includes(mode))fail('USAGE_CONFIG_BATCH_PREVIEW_OR_APPLY');console.log(JSON.stringify(await runApprovedWriter({configPath,batchPath,apply:mode==='apply'}),null,2));}catch(e){console.error(/^[A-Z_]+$/.test(e.message)?e.message:'BOUNDED_WRITER_FAILED');process.exitCode=1;}
}

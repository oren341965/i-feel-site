import {readFile, stat, mkdir, open, readdir, writeFile} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateServiceIntake} from './service-upgrade-intake.mjs';
import {reservePilotSlot,reportPilot} from './v03-pilot.mjs';

const BOARD='3011387201';
const OWNER='35965333';
const ENDPOINT='https://api.monday.com/v2';
const sha=x=>createHash('sha256').update(x).digest('hex');
const fail=code=>{throw new Error('V03_'+code);};
const UPDATE='id item_id text_body created_at updated_at creator { id email }';
const DISCOVER=`query ($board: [ID!]!, $page: Int!) { boards(ids:$board) { id updates(limit:100,page:$page,board_updates_only:false) { ${UPDATE} } } }`;
const DETAIL=`query ($ids: [ID!]!, $page: Int!) { items(ids:$ids) { id name state board { id } group { id } column_values(ids:["status","multiple_person_mkt2hdnw","long_text2"]) { id text value } updates(limit:100,page:$page) { ${UPDATE} replies { id text_body created_at creator { id email } } } } }`;
const OPEN_STATUSES=new Set(['1. פניה חדשה','2. טופס קריאת שירות','3. המתנה לטופס קריאת שירות מהלקוח','4. בטיפול','5א – תואם ביקור טכנאי','5. בטיפול אדמין-פרויקטים','6. בטיפול ישות מקצועית','7. הוחזר לשירות לקוחות','פניה מטופס / אתר החברה','פניה מהאתר-אישור לתשלום','ממתין ללקוח','בהמתנה','העברה למכירות']);
const CATEGORIES=[['scene-programming',/תרחיש|GP9/i],['zwave-switch',/מפסק|מתג|zwave-switch/i],['glass-standard',/שקע|זכוכית|glass-standard/i],['glass-smart',/glass-smart/i],['wireless-alarm',/אזעקה|wireless-alarm/i],['smart-tv',/טלוויז|טלויז|smart-tv/i],['wireless-audio',/רמקול|wireless-audio/i],['wireless-network',/רשת אלחוטית|wifi|wi-fi|wireless-network/i],['ir-ac-control',/סנסיבו|sensibo|\bIR\b|ir-ac-control/i],['controller-replacement',/קונטרולר|החלפת בקר|controller-replacement/i],['monthly-service',/מנוי|שירות חודשי|monthly-service/i]];
const automatic=u=>/^Outgoing\b|Document generated|התראה על קריאת שירות/i.test(u.text_body??'');
const command=u=>/^\s*V03\s*[:：-]/i.test(u.text_body??'');
const cancelled=s=>/V03\s*[:：-]\s*(עצור|בטל|ביטול|cancel|stop)|לא להכין|לא להציע|נשלחה הצע|הצעה נשלחה|כבר בוצע/i.test(s);
const excluded=s=>/\bKNX\b|חציבה|השחלות|תשתית חדשה|שינוי בלוח/i.test(s);
const cv=(item,id)=>item.column_values?.find(c=>c.id===id);
function technicianIds(item) {
  try {const v=JSON.parse(cv(item,'multiple_person_mkt2hdnw')?.value??'null');return (v?.personsAndTeams??[]).filter(x=>x.kind==='person').map(x=>String(x.id));} catch {return [];}
}
export function requesterKind(update,item) {
  const id=String(update.creator?.id??'');const email=(update.creator?.email??'').toLowerCase();
  if(id===OWNER&&email==='support@i-feel.co.il')return 'arik_assignment';
  if(technicianIds(item).includes(id)&&/^[^@\s]+@i-feel\.co\.il$/.test(email))return 'technician_observation';
  return null;
}
export function selectServiceRequest(item,source,history,now=new Date()) {
  if(String(item.board?.id)!==BOARD||item.state!=='active'||item.group?.id==='group_title'||!OPEN_STATUSES.has(cv(item,'status')?.text))return {reason:'CASE_NOT_CONFIRMED_OPEN'};
  const live=history.find(u=>String(u.id)===String(source.id));
  if(!live||!command(live)||automatic(live)||live.text_body!==source.text_body||live.updated_at!==source.updated_at)return {reason:'SOURCE_CHANGED'};
  const kind=requesterKind(live,item);if(!kind)return {reason:'REQUESTER_NOT_VERIFIED'};
  const when=Date.parse(live.created_at);if(!Number.isFinite(when)||when>now.getTime())return {reason:'SOURCE_TIME_INVALID'};
  // Any newer human context, including a reply, requires a renewed top-level instruction.
  const later=history.flatMap(u=>[u,...(u.replies??[])]).some(u=>String(u.id)!==String(live.id)&&u.creator?.id&&!automatic(u)&&Date.parse(u.created_at)>=when);
  if(later)return {reason:'NEWER_CONTEXT_REQUIRES_REVIEW'};
  if(cancelled(live.text_body)||excluded(live.text_body))return {reason:'CANCELLED_OR_OUT_OF_SCOPE'};
  const productIds=CATEGORIES.filter(([,re])=>re.test(live.text_body)).map(([id])=>id);
  if(!productIds.length)return {reason:'PRODUCT_SCOPE_REQUIRED'};
  const notes=cv(item,'long_text2')?.text??'';
  const summary=`הנחיה מפורשת: ${live.text_body}\nכרטיס: ${item.name}\nהערות טכנאי (הקשר בלבד; אינן הוראה חדשה): ${notes}`;
  if(summary.length>1500)return {reason:'SOURCE_REQUIRES_SHORTER_INSTRUCTION'};
  return {request:{itemId:String(item.id),updateId:String(live.id),kind,requesterRef:`monday-user:${live.creator.id}`,summary,productIds},sourceDigest:sha(JSON.stringify({id:live.id,text:live.text_body,updated:live.updated_at,creator:live.creator.id})),sourceCreatedAt:live.created_at};
}
async function request(query,variables,{token,apiVersion,fetchImpl}) {
  const response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:token,'API-Version':apiVersion,'Content-Type':'application/json'},body:JSON.stringify({query,variables})});
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024)fail('RESPONSE_OVER_LIMIT');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail('RESPONSE_INVALID');}
  if(!response.ok||body.errors||!body.data)fail('MONDAY_READ_FAILED');return body.data;
}
export async function collectMondayServiceIntake({config,now=new Date(),fetchImpl=fetch,readToken=true,client}={}) {
  const cfg=config.v03ServiceIntake;
  if(cfg?.enabled!==true)return {status:'SERVICE_INTAKE_NOT_CONNECTED',requests:[],customerSendAuthorized:false};
  const since=Date.parse(cfg.since);const bridge=config.connections?.monday?.localBridge;const m=config.connections?.monday;
  if(config.maturity!==0||String(cfg.boardId)!==BOARD||cfg.mode!=='draft_only'||cfg.customerSendsAllowed!==false||cfg.ownerUserId!==OWNER||!Number.isFinite(since)||since>now.getTime()||!isAbsolute(config.runtimeRoot??''))fail('CONFIG_INVALID');
  if(m?.readOnly!==true||m?.writesAllowed!==false||m?.structuralChangesAllowed!==false||bridge?.enabled!==true||m?.connected!==true||m?.liveVerified!==true)fail('READ_ONLY_BRIDGE_REQUIRED');
  let api=client;
  if(!api){
    if(!readToken||!isAbsolute(bridge.apiTokenCredentialFile??''))fail('CREDENTIAL_PATH_INVALID');
    const st=await stat(bridge.apiTokenCredentialFile);if(!st.isFile()||st.size<10||st.size>16384)fail('CREDENTIAL_INVALID');
    const token=(await readFile(bridge.apiTokenCredentialFile,'utf8')).trim();
    const apiVersion=bridge.apiVersion;if(!/^\d{4}-\d{2}$/.test(apiVersion??''))fail('API_VERSION_REQUIRED');
    api=(q,v)=>request(q,v,{token,apiVersion,fetchImpl});
  }
  const candidates=[];let complete=false,pages=0;const seen=new Set();
  for(let page=1;page<=20;page++){
    const data=await api(DISCOVER,{board:[BOARD],page});const board=data.boards?.[0];
    if(String(board?.id)!==BOARD||!Array.isArray(board.updates))fail('BOARD_RESPONSE_INVALID');
    pages++;let oldest=Infinity;
    for(const u of board.updates){
      if(seen.has(String(u.id)))fail('PAGINATION_DUPLICATE');seen.add(String(u.id));
      const at=Date.parse(u.created_at);if(!Number.isFinite(at))fail('SOURCE_TIME_INVALID');oldest=Math.min(oldest,at);
      if(at>=since&&command(u)&&!automatic(u)&&/^\d+$/.test(u.item_id??''))candidates.push(u);
    }
    if(board.updates.length<100||oldest<since){complete=true;break;}
  }
  if(!complete)fail('DISCOVERY_INCOMPLETE');
  const requests=[],provenance=[],held=[];
  for(const source of candidates.slice(0,30)){
    let item,history=[],historyComplete=false;
    for(let page=1;page<=5;page++){
      const data=await api(DETAIL,{ids:[source.item_id],page});const current=data.items?.[0];
      if(!current||String(current.id)!==source.item_id||!Array.isArray(current.updates))fail('ITEM_RESPONSE_INVALID');
      if(!item)item=current;else if(JSON.stringify(current.column_values)!==JSON.stringify(item.column_values))fail('ITEM_CHANGED_DURING_READ');
      history.push(...current.updates);
      if(current.updates.length<100||current.updates.some(u=>Date.parse(u.created_at)<Date.parse(source.created_at))){historyComplete=true;break;}
    }
    if(!historyComplete){held.push({itemId:source.item_id,updateId:source.id,reason:'HISTORY_INCOMPLETE'});continue;}
    const chosen=selectServiceRequest(item,source,history,now);
    if(chosen.request){requests.push(chosen.request);provenance.push({itemId:source.item_id,updateId:source.id,sourceDigest:chosen.sourceDigest,sourceCreatedAt:chosen.sourceCreatedAt});}
    else held.push({itemId:source.item_id,updateId:source.id,reason:chosen.reason});
  }
  if(candidates.length>30||requests.length>10)fail('QUEUE_OVER_LIMIT');
  const packet=validateServiceIntake({schemaVersion:1,boardId:BOARD,observedAt:now.toISOString(),requests},now);
  return {...packet,status:requests.length?'LIVE_REQUESTS_VERIFIED':'NO_NEW_SERVICE_INSTRUCTIONS',provenance,held,pages,paginationComplete:true,limitations:'Live read-only Monday source. Explicit top-level V03 instruction from Arik or assigned technician only. No send, billing or CRM write authority. Recheck source and Oren approval before any customer send.'};
}
export async function claimServiceRequests(packet,{config,assignmentId}) {
  if(!/^[A-Za-z0-9._-]{4,128}$/.test(assignmentId))fail('ASSIGNMENT_ID_INVALID');
  const directory=join(config.runtimeRoot,'state','v03-service-claims');await mkdir(directory,{recursive:true});
  if(JSON.stringify(packet).length>16000)fail('EVIDENCE_OVER_LIMIT');
  const requests=[];const duplicates=[];const pilotHeld=[];let deferred=0;
  for(const row of packet.requests){
    if(requests.length>=3){deferred++;continue;}
    const path=join(directory,row.requestKey+'.json');let handle;
    try{await stat(path);duplicates.push(row.requestKey);continue;}catch(e){if(e.code!=='ENOENT')throw e;}
    const pilot=await reservePilotSlot({config,row,packet,assignmentId});
    if(!pilot.allowed){pilotHeld.push({itemId:row.itemId,updateId:row.updateId,reason:pilot.reason});continue;}
    try{handle=await open(path,'wx');}catch(e){if(e.code!=='EEXIST')throw e;duplicates.push(row.requestKey);continue;}
    try{await handle.writeFile(JSON.stringify({requestKey:row.requestKey,itemId:row.itemId,updateId:row.updateId,assignmentId,status:'claimed',claimedAt:new Date().toISOString(),customerSendAuthorized:false}));await handle.sync();}finally{await handle.close();}
    requests.push(row);
  }
  return {...packet,requests,duplicates,deferred,pilotHeld,pilot:await reportPilot(config),status:requests.length?'LIVE_REQUESTS_CLAIMED':'NO_UNCLAIMED_SERVICE_INSTRUCTIONS'};
}
export async function finalizeServiceClaims({config,assignmentId,receipt}) {
  if(receipt.status!=='succeeded'||!receipt.deliverable?.path)return;
  const artifact=JSON.parse(await readFile(receipt.deliverable.path,'utf8'));
  if(sha(JSON.stringify(artifact))!==receipt.deliverable.digest)fail('RESULT_DIGEST_MISMATCH');
  const dir=join(config.runtimeRoot,'state','v03-service-claims');let files;try{files=await readdir(dir);}catch(e){if(e.code==='ENOENT')return;throw e;}
  for(const file of files.filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){
    const path=join(dir,file);const claim=JSON.parse(await readFile(path,'utf8'));
    if(claim.assignmentId!==assignmentId||claim.status!=='claimed')continue;
    const source=`https://i-feel.monday.com/boards/${BOARD}/pulses/${claim.itemId}/posts/${claim.updateId}`;
    const bound=artifact.result?.draftMarkdown?.includes(source);
    await writeFile(path,JSON.stringify({...claim,status:bound?'draft_prepared_pending_review':'result_requires_review',deliverable:receipt.deliverable,runId:receipt.result?.runId,customerSendAuthorized:false}));
  }
  await reportPilot(config);
}

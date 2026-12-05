import { readServiceIntake } from './service-upgrade-intake.mjs';
import {collectMondayServiceIntake,claimServiceRequests} from './monday-service-intake.mjs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { roleFor } from './worker-roster.mjs';
import { collectGoogleAdsReadOnly } from '../../google-ads-manager/scripts/google-ads-readonly.mjs';
import { readSegmentResearch } from './segment-research.mjs';
import { readAgentKnowledge } from './agent-knowledge.mjs';
import { SALES_SCHEMA_VERSION } from '../../ai-sales-manager/scripts/analyze-sales.mjs';
const LIMIT=1024*1024;
const digest=x=>createHash('sha256').update(x).digest('hex');
const evidence=(id,text,now,kind='live_read_only')=>({id,text:typeof text==='string'?text:JSON.stringify(text),observedAt:now.toISOString(),kind});
export async function readPublicPage(path,{fetchImpl=fetch}={}) {
 if(!/^\/[a-z0-9/_-]*\/$/u.test(path))throw new Error('BROWN_PUBLIC_PATH_INVALID');
 const url='https://i-feel.co.il'+path;
 const response=await fetchImpl(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'text/html','User-Agent':'I-Feel-Brown-Read-Only/1.0'}});
 if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))throw new Error('BROWN_PUBLIC_SOURCE_UNAVAILABLE');
 const reader=response.body.getReader();const chunks=[];let length=0;
 try {while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>LIMIT)throw new Error('BROWN_PUBLIC_SOURCE_OVER_LIMIT');chunks.push(value);}}
 finally {await reader.cancel().catch(()=>{});}
 const html=Buffer.concat(chunks).toString('utf8');
 const title=(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/iu)?.[1]??'').trim();
 const body=html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/giu,' ').replace(/<[^>]+>/gu,' ').replace(/\s+/gu,' ').trim();
 const pageText=body.slice(0,13500);
 return {url,status:response.status,title,htmlSha256:digest(html),truncated:body.length>13500,text:pageText,scope:'HTML GET only; interactive controls and form delivery are not tested'};
}
export async function collectRouteEvidence({assignment,configPath,now=new Date(),fetchImpl=fetch,adsCollector=collectGoogleAdsReadOnly}) {
 const role=roleFor(assignment.route);const rows=[];
 const config=JSON.parse((await readFile(configPath,'utf8')).replace(/^\uFEFF/u,''));
 if(config.agentKnowledge?.enabled===true&&!assignment.evidence?.some(row=>row.id==='agent-knowledge')) {
   rows.push(evidence('agent-knowledge',await readAgentKnowledge({config,route:assignment.route}),now,'verified_existing_artifact'));
 }
 if(assignment.route==='V03') {
   // Private commercial data stays in the authorized runtime, never in the repository.
   try {
     const path=join(config.runtimeRoot,'config','v03-owner-pricebook.json');
     const meta=await stat(path);if(meta.size>24000)throw new Error('limit');
     const book=JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/u,''));
     if(book.schemaVersion!==1||book.approvedBy!=='Oren'||book.currency!=='ILS'||book.vatIncluded!==false||book.customerSendsAllowed!==false||!Array.isArray(book.items)||book.items.length>30||!book.approvedAt||!Number.isFinite(Date.parse(book.approvedAt))||Date.parse(book.approvedAt)>now.getTime())throw new Error('invalid');
     rows.push(evidence('v03-owner-pricebook',{status:'OWNER_APPROVED_PRICEBOOK',...book,sourceSha256:digest(JSON.stringify(book)),rule:'Use these owner-approved commercial rates in preference to generic unpriced templates. Preserve the source approval date; collection time does not renew price validity. Missing models, quantities, service eligibility and labor hours still require confirmation. Never infer send authority.'},now,'verified_existing_artifact'));
   } catch {
     rows.push(evidence('v03-owner-pricebook',{status:'PRICEBOOK_UNAVAILABLE',prices:null,customerSendsAllowed:false},now,'verified_existing_artifact'));
   }
 }
 if(assignment.route==='V03'&&!assignment.evidence?.some(row=>row.id==='service-upgrade-intake')) {
   if(config.v03ServiceIntake?.enabled===true){
     const live=await collectMondayServiceIntake({config,now,fetchImpl});
     rows.push(evidence('service-upgrade-intake',await claimServiceRequests(live,{config,assignmentId:assignment.id}),now));
   }else rows.push(evidence('service-upgrade-intake',await readServiceIntake({config,now}),now,'verified_existing_artifact'));
 }
 for(let i=0;i<role.paths.length;i++){
   try {rows.push(evidence('public-source-'+(i+1),await readPublicPage(role.paths[i],{fetchImpl}),now));}
   catch {rows.push(evidence('public-source-'+(i+1),{url:'https://i-feel.co.il'+role.paths[i],status:'READ_FAILED',content:null},now));}
 }
 if(assignment.route==='H02'){
   const ads=await adsCollector({configPath,now});
   if(ads.connection?.status!=='CONNECTED_READ_ONLY')throw new Error('BROWN_GOOGLE_ADS_UNVERIFIED');
   const bounded={connection:{status:ads.connection.status,accountId:ads.connection.accountId,apiVersion:ads.connection.apiVersion,evidenceTime:ads.connection.evidenceTime},period:ads.period,account:ads.account,monthToDate:ads.monthToDate,campaigns:ads.campaigns?.slice(0,20),searchTerms:ads.searchTerms?.slice(0,25),limits:'No conversion is a human-qualified lead. Search-term sample is bounded.'};
   while(JSON.stringify(bounded).length>17500&&bounded.searchTerms?.length)bounded.searchTerms.pop();
   if(JSON.stringify(bounded).length>17500)throw new Error('BROWN_ADS_SUMMARY_OVER_LIMIT');
   rows.push(evidence('google-ads-live',bounded,now));
 }

 const snapshot=config.connections?.monday?.snapshotFile;
 if(snapshot){
   try{
     const raw=await readFile(snapshot,'utf8');if(Buffer.byteLength(raw)>20000)throw new Error('limit');
     const snap=JSON.parse(raw.replace(/^\uFEFF/u,''));
     const ageMs=now.getTime()-Date.parse(snap.generatedAt);
     const usableAsCurrent=snap.schemaVersion===SALES_SCHEMA_VERSION&&String(snap.boardId)==='2732725332'&&snap.analysisComplete===true&&Number.isFinite(ageMs)&&ageMs>=0&&ageMs<=86400000;
     rows.push(evidence('sales-aggregate',{ageMs:Number.isFinite(ageMs)?ageMs:null,sourceObservedAt:snap.generatedAt??null,usableAsCurrent,aggregate:usableAsCurrent?snap:null,limit:'Aggregate cannot verify individual contact, attribution or human qualification. Stale or invalid content is withheld; collection time does not refresh source time.'},now));
   }catch {rows.push(evidence('sales-aggregate',{status:'READ_FAILED'},now));}
 }
 if(assignment.route==='H05'){
   try {
     const root=config.VAULT_ROOT;const path=join(root,'ai-visibility','prompts.json');
     const raw=await readFile(path,'utf8');if(Buffer.byteLength(raw)>20000)throw new Error('limit');
     const p=JSON.parse(raw.replace(/^\uFEFF/u,''));const meta=await stat(path);
     rows.push(evidence('geo-existing-protocol',{modifiedAt:meta.mtime.toISOString(),version:p.version,lockedSince:p.locked_since,promptCount:p.prompts?.length,engines:p.engines,prompts:p.prompts,requiredCurrentSample:40,currentSampleMeasured:false,limit:'Historic protocol inspected now; this is not a fresh live-engine sample.'},now,'verified_existing_artifact'));
   } catch {rows.push(evidence('geo-existing-protocol',{status:'READ_FAILED',currentSampleMeasured:false,requiredCurrentSample:40},now));}
 }
 // Operator-prepared assignments may already bind research immutably. Do not
 // replace that source or append a duplicate evidence ID during installation.
 if(/^V(?:0[1-9]|10)$/u.test(assignment.route)&&!assignment.evidence?.some(row=>row.id==='segment-research-candidates')){
   rows.push(evidence('segment-research-candidates',await readSegmentResearch({config,route:assignment.route,now}),now,'verified_existing_artifact'));
 }
 // Collected source sizes must fit the real worker envelope before inference.
 // Oversized data is an explicit missing-source condition, never a half-read
 // project record or a daily claim stranded by an oversized grounded input.
 const bounded=[];
 for(const row of rows){
   const candidate={...assignment,evidence:[...(assignment.evidence??[]),...bounded,row]};
   if(row.text.length>18000||Buffer.byteLength(JSON.stringify(candidate),'utf8')>98000){
     bounded.push(evidence(row.id,{status:'SOURCE_OVER_LIMIT',content:null,limit:'Source omitted to preserve the bounded worker input; do not infer missing facts.'},now,row.kind));
   }else bounded.push(row);
 }
 return bounded;
}


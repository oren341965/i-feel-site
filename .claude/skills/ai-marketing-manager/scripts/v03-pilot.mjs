import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
function policy(config){
 const p=config.v03Pilot;if(!p?.enabled)return null;
 if(!/^[a-z0-9-]{4,80}$/.test(p.id)||p.maxProposals!==3||p.approver!=='Oren'||p.customerSendsAllowed!==false||!Number.isFinite(Date.parse(p.activatedAt)))throw Error('V03_PILOT_CONFIG_INVALID');
 return p;
}
async function json(path){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export async function reservePilotSlot({config,row,packet,assignmentId}){
 const p=policy(config);if(!p)return {allowed:true};
 const provenance=packet.provenance?.find(x=>x.itemId===row.itemId&&x.updateId===row.updateId);
 if(row.kind!=='arik_assignment'||row.requesterRef!=='monday-user:35965333'||!(Date.parse(provenance?.sourceCreatedAt)>=Date.parse(p.activatedAt)))return {allowed:false,reason:'PILOT_REQUIRES_NEW_ARIK_INSTRUCTION'};
 const dir=join(config.runtimeRoot,'state','v03-pilots',p.id);await mkdir(dir,{recursive:true});
 for(let slot=1;slot<=3;slot++){
  const path=join(dir,slot+'.json');let handle;
  try{handle=await open(path,'wx');}catch(e){if(e.code!=='EEXIST')throw e;const prior=await json(path);if(prior?.requestKey===row.requestKey)return {allowed:false,reason:'PILOT_SOURCE_ALREADY_RESERVED'};continue;}
  try{await handle.writeFile(JSON.stringify({slot,requestKey:row.requestKey,itemId:row.itemId,updateId:row.updateId,assignmentId,reservedAt:new Date().toISOString(),customerSendAuthorized:false}));await handle.sync();}finally{await handle.close();}
  return {allowed:true,pilotId:p.id,pilotSlot:slot};
 }
 return {allowed:false,reason:'PILOT_LIMIT_REACHED_OWNER_REVIEW_REQUIRED'};
}
export async function reportPilot(config){
 const p=policy(config);if(!p)return null;
 const dir=join(config.runtimeRoot,'state','v03-pilots',p.id);await mkdir(dir,{recursive:true});const rows=[];
 for(let slot=1;slot<=3;slot++){
  const reservation=await json(join(dir,slot+'.json'));if(!reservation)continue;
  const claim=await json(join(config.runtimeRoot,'state','v03-service-claims',reservation.requestKey+'.json'));
  rows.push({...reservation,status:claim?.status??'reserved_requires_review',runId:claim?.runId??null,deliverable:claim?.deliverable??null,ownerSendApproval:'not_recorded',customerSendStatus:'not_authorized_by_pilot'});
 }
 const prepared=rows.filter(x=>x.status==='draft_prepared_pending_review').length;
 const report={pilotId:p.id,maxProposals:3,reserved:rows.length,prepared,status:prepared===3?'THREE_DRAFTS_READY_FOR_OREN_REVIEW':rows.length===3?'CAPACITY_RESERVED_AWAITING_RESULTS':'AWAITING_ARIK_INSTRUCTIONS',approvalTransfer:'NEVER_AUTOMATIC',customerSendsAllowed:false,rows,reviewCriteria:['Prices and quantities','No duplicate labor charges','Technical scope and warranty','Maya proposal skill: ONE branded PDF including product specifications, photos, company description and contents; PDF production must be verified separately from model draft completion','Oren approval before every customer send','Corrections and failures; decide whether Arik may approve later'],updatedAt:new Date().toISOString()};
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));
 await writeFile(join(dir,'review.md'),'# V03 pilot: '+p.id+'\n\nStatus: '+report.status+'\n\n'+rows.map(x=>'- Proposal '+x.slot+': '+x.status+'; run '+x.runId+'; source https://i-feel.monday.com/boards/3011387201/pulses/'+x.itemId+'/posts/'+x.updateId+'; artifact '+(x.deliverable?.path??'pending')).join('\n')+'\n\nCustomer sends require Oren approval. No automatic transfer to Arik.\nReview: '+report.reviewCriteria.join('; '));
 return report;
}

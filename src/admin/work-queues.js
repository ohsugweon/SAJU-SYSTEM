'use strict';
// P12: read-only operations summary, aggregate metadata only. No emails, numbers, notes or PDF URLs.
const {authorize,ACTIONS}=require('./policy');
const CATEGORIES=Object.freeze(['intake','payment','review','reports','delivery','retention']);
function requireTrusted(actor){
 if(!authorize(actor,ACTIONS.CASE_LIST,{requireMfa:true}))throw Error('FORBIDDEN');
}
async function getWorkQueues(db,actor){
 if(!db||typeof db.query!=='function')throw Error('DB_REQUIRED');
 requireTrusted(actor);
 // Independent count queries avoid joining case rows into a multiplicative count.
 const queries=[
  "SELECT count(*)::int AS n FROM counsel_cases WHERE status='RECEIVED'",
  "SELECT count(*)::int AS n FROM counsel_cases WHERE status='PENDING_PAYMENT'",
  "SELECT count(*)::int AS n FROM counsel_cases WHERE status='PENDING_REVIEW'",
  "SELECT count(*)::int AS n FROM counsel_cases WHERE status IN ('APPROVED','PROCESSING','READY')",
  "SELECT count(*)::int AS n FROM delivery_outbox WHERE status IN ('READY','CLAIMED','FAILED','UNKNOWN')",
  "SELECT count(*)::int AS n FROM counsel_cases WHERE status='DELETION_PENDING'"
 ];
 const values=[];
 for(const q of queries){
  const r=await db.query(q);
  const n=Number(r.rows?.[0]?.n);
  if(r.rowCount!==1||!Number.isSafeInteger(n)||n<0)throw Error('INVALID_COUNT');
  values.push(n);
 }
 return Object.freeze({queues:CATEGORIES.map((category,i)=>Object.freeze({category,count:values[i]})),
  readOnly:true,personalDataIncluded:false});
}
module.exports={getWorkQueues,CATEGORIES};

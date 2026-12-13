'use strict';
// P3: PostgreSQL-backed, NO network sending. Production must verify consent / provider results independently.
const CASE=/^SAJU-[0-9]{1,20}$/;
const CHANNEL=new Set(['EMAIL','SMS']);
class OutboxError extends Error {constructor(code){super(code);this.code=code}}
function keyFor(caseId,channel){return caseId+':INTAKE:'+channel.toLowerCase()+':v1'}
function validate(caseId,channel){
 if(!CASE.test(caseId||'')||!CHANNEL.has(channel))throw new OutboxError('INVALID_REQUEST');
}
async function enqueueIntake(pool,{caseId,channel}){
 validate(caseId,channel);
 const client=await pool.connect();let tx=false;
 try{
  await client.query('BEGIN');tx=true;
  const data=await client.query("SELECT status FROM counsel_cases WHERE case_id=$1 AND case_kind='SAJU' FOR UPDATE",[caseId]);
  if(data.rowCount!==1 || ['CANCELLED','DELETION_PENDING'].includes(data.rows[0].status))throw new OutboxError('CASE_NOT_ELIGIBLE');
  const cons=await client.query("SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SERVICE' ORDER BY recorded_at DESC,consent_id DESC LIMIT 1",[caseId]);
  if(cons.rowCount!==1||cons.rows[0].granted!==true||cons.rows[0].revoked_at!==null)throw new OutboxError('CONSENT_REQUIRED');
  if(channel==='SMS'){
   const sms=await client.query("SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SMS_NOTICE' ORDER BY recorded_at DESC,consent_id DESC LIMIT 1",[caseId]);
   if(sms.rowCount!==1||sms.rows[0].granted!==true||sms.rows[0].revoked_at!==null)throw new OutboxError('SMS_CONSENT_REQUIRED');
  }
  const key=keyFor(caseId,channel);
  const result=await client.query("INSERT INTO delivery_outbox(delivery_key,case_id,event_type,channel,status) VALUES($1,$2,'INTAKE',$3,'READY') ON CONFLICT DO NOTHING RETURNING delivery_key",[key,caseId,channel]);
  await client.query('COMMIT');tx=false;
  return {key,created:result.rowCount===1};
 }catch(error){if(tx)await client.query('ROLLBACK');throw error}finally{client.release()}
}
async function claimIntake(pool,key){
 if(typeof key!=='string'||!/^SAJU-[0-9]{1,20}:INTAKE:(email|sms):v1$/.test(key))throw new OutboxError('INVALID_KEY');
 // No external network request occurs within the transaction. Atomically reserves one unique notification.
 const r=await pool.query(
  "UPDATE delivery_outbox SET status='CLAIMED',attempts=attempts+1,claimed_at=NOW() WHERE delivery_key=$1 AND event_type='INTAKE' AND status='READY' RETURNING delivery_key,case_id,channel,status,attempts",
  [key]);
 return r.rowCount===1?{claimed:true,record:r.rows[0]}:{claimed:false};
}
async function recordOutcome(pool,{key,outcome,providerReference}){
 if(typeof key!=='string'||!/^SAJU-[0-9]{1,20}:INTAKE:(email|sms):v1$/.test(key))throw new OutboxError('INVALID_KEY');
 if(!['SENT','FAILED','UNKNOWN'].includes(outcome))throw new OutboxError('INVALID_OUTCOME');
 // A provider reference is evidence of provider acceptance, not proof of recipient delivery.
 if(outcome==='SENT' && (typeof providerReference!=='string'||!/^[\w:.-]{1,128}$/.test(providerReference)))throw new OutboxError('REFERENCE_REQUIRED');
 const r=await pool.query(
  "UPDATE delivery_outbox SET status=$2,provider_message_id=$3,completed_at=NOW() WHERE delivery_key=$1 AND status='CLAIMED' RETURNING delivery_key,status,case_id,channel",
  [key,outcome,outcome==='SENT'?providerReference:null]);
 if(r.rowCount!==1)throw new OutboxError('NOT_CLAIMED_OR_ALREADY_RESOLVED');
 return r.rows[0];
}
async function getStatus(pool,key){
 if(typeof key!=='string'||!/^SAJU-[0-9]{1,20}:INTAKE:(email|sms):v1$/.test(key))throw new OutboxError('INVALID_KEY');
 const r=await pool.query('SELECT delivery_key,status,attempts,created_at,claimed_at,completed_at FROM delivery_outbox WHERE delivery_key=$1',[key]);
 return r.rowCount===1?r.rows[0]:null;
}
module.exports={enqueueIntake,claimIntake,recordOutcome,getStatus,keyFor,OutboxError};

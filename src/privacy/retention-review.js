'use strict';
// P8 preparation: hold and withdrawal orchestration, NO actual deletion or external calls.
// Authoritative authentication comes from a trusted server-side adapter only.
const {authorize,ACTIONS}=require('../admin/policy');
const ID=/^(SAJU|MBTI|PSY)-[0-9]{1,20}$/;
class RetentionError extends Error {constructor(code){super(code);this.code=code}}
function checkActor(actor){
 if(!authorize(actor,ACTIONS.RETENTION_REVIEW,{requireMfa:true,requireFreshAuth:true}) ||
    typeof actor.subjectId!=='string'||!actor.subjectId)throw new RetentionError('FORBIDDEN');
}
function validateCase(caseId){if(!ID.test(caseId||''))throw new RetentionError('INVALID_CASE')}
function deletionDecision({expiresAt,now,holdReason,withdrawal,externalDeletionConfirmed}){
 const n=Date.parse(now),e=Date.parse(expiresAt);
 if(!Number.isFinite(n)||!Number.isFinite(e))throw new RetentionError('INVALID_DATES');
 if(holdReason)return Object.freeze({ready:false,reason:'LEGAL_HOLD'});
 if(!withdrawal&&n<e)return Object.freeze({ready:false,reason:'NOT_EXPIRED'});
 if(externalDeletionConfirmed!==true)return Object.freeze({ready:false,reason:'EXTERNAL_ERASURE_UNCONFIRMED'});
 return Object.freeze({ready:true,reason:'ELIGIBLE_FOR_FINAL_REVIEW'});
}
async function markWithdrawal({pool,authenticate,request,caseId,recordedAt}){
 validateCase(caseId);
 if(!pool||typeof pool.connect!=='function'||typeof authenticate!=='function')throw new RetentionError('TRUSTED_DEPENDENCIES_REQUIRED');
 const actor=await authenticate(request);
 checkActor(actor);
 if(typeof recordedAt!=='string'||!Number.isFinite(Date.parse(recordedAt)))throw new RetentionError('INVALID_TIMESTAMP');
 const client=await pool.connect();let tx=false;
 try{
  await client.query('BEGIN');tx=true;
  const current=await client.query('SELECT status FROM counsel_cases WHERE case_id=$1 FOR UPDATE',[caseId]);
  if(current.rowCount!==1)throw new RetentionError('CASE_NOT_FOUND');
  if(current.rows[0].status==='DELETION_PENDING')throw new RetentionError('ALREADY_PENDING');
  // Withhold any unsent queue entries; CLAIMED/SENT need reconciliation and provider follow-up.
  await client.query("UPDATE delivery_outbox SET status='CANCELLED',completed_at=NOW() WHERE case_id=$1 AND status='READY'",[caseId]);
  const pending=await client.query("SELECT count(*)::int AS n FROM delivery_outbox WHERE case_id=$1 AND status IN ('CLAIMED','UNKNOWN')",[caseId]);
  const pendingCount=Number(pending.rows[0]?.n||0);
  await client.query("UPDATE counsel_cases SET status='DELETION_PENDING',updated_at=NOW() WHERE case_id=$1",[caseId]);
  await client.query("INSERT INTO retention_queue(case_id,expires_at,last_checked_at) VALUES($1,$2::timestamptz,NOW()) ON CONFLICT(case_id) DO UPDATE SET last_checked_at=NOW()",[caseId,recordedAt]);
  await client.query('INSERT INTO audit_events(case_id,actor_type,action,result) VALUES($1,$2,$3,$4)',[caseId,'ADMIN','WITHDRAWAL_HOLD','QUEUED_REVIEW']);
  await client.query('COMMIT');tx=false;
  return Object.freeze({caseId,state:'DELETION_PENDING',requiresDeliveryReconciliation:pendingCount>0,externalDeletionPerformed:false});
 }catch(error){if(tx)await client.query('ROLLBACK');throw error}finally{client.release()}
}
// This method reads only metadata. It never deletes database, Drive, email or backups.
async function retentionReview({pool,authenticate,request,caseId,now,externalDeletionConfirmed=false}){
 validateCase(caseId);const actor=await authenticate(request);checkActor(actor);
 const r=await pool.query('SELECT expires_at,hold_reason,deleted_at FROM retention_queue WHERE case_id=$1',[caseId]);
 if(r.rowCount!==1)throw new RetentionError('NOT_SCHEDULED');
 const row=r.rows[0];
 if(row.deleted_at)return Object.freeze({caseId,ready:false,reason:'ALREADY_RECORDED'});
 const decision=deletionDecision({expiresAt:row.expires_at,now,holdReason:row.hold_reason,withdrawal:false,externalDeletionConfirmed});
 return Object.freeze({caseId,...decision,destructiveActionsPerformed:false});
}
module.exports={RetentionError,checkActor,deletionDecision,markWithdrawal,retentionReview};

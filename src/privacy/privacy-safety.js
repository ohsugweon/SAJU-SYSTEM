'use strict';
// P34: non-destructive privacy eligibility; no publish/send/delete methods.
const CASE=/^(?:SAJU|MBTI|PSY)-[0-9]{1,20}$/;
async function privacySafetyReview({pool,caseId,now=new Date()}={}){
 if(!pool||typeof pool.query!=='function'||!CASE.test(caseId||'')||
   !(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error('INVALID_PRIVACY_REVIEW');
 const reasons=[];
 const c=await pool.query('SELECT status FROM counsel_cases WHERE case_id=$1',[caseId]);
 if(c.rowCount!==1)return Object.freeze({safe:false,reasons:['CASE_UNKNOWN'],
  automaticDeletion:false,publicPostingAllowed:false,notificationSent:false});
 if(['CANCELLED','DELETION_PENDING'].includes(c.rows[0].status))reasons.push('CASE_WITHDRAWN');
 const consent=await pool.query(
  "SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SERVICE' "+
  'ORDER BY recorded_at DESC,consent_id DESC LIMIT 1',[caseId]);
 if(consent.rowCount!==1||consent.rows[0].granted!==true||consent.rows[0].revoked_at!==null)
  reasons.push('CONSENT_MISSING_OR_REVOKED');
 const retention=await pool.query('SELECT expires_at,hold_reason FROM retention_queue WHERE case_id=$1',[caseId]);
 if(retention.rowCount!==1)reasons.push('RETENTION_UNKNOWN');
 else{
  if(retention.rows[0].hold_reason)reasons.push('LEGAL_HOLD_REVIEW');
  if(new Date(retention.rows[0].expires_at).getTime()<=now.getTime())reasons.push('RETENTION_EXPIRED');
 }
 return Object.freeze({safe:reasons.length===0,reasons:Object.freeze(reasons),
  automaticDeletion:false,publicPostingAllowed:false,notificationSent:false});
}
module.exports={privacySafetyReview};
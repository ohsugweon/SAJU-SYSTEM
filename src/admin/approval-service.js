'use strict';
const {authorize,ACTIONS}=require('./policy');

// Fail-closed: these product codes are proposed for the new DB, not a mapping of legacy Google form strings.
const PRODUCTS=Object.freeze({
  FREE_BASIC:0, TRIAL_DETAIL:0, TRIAL_DEEP:0,
  PAID_DETAIL:9900, PAID_DEEP:29900
});
const CASE_ID=/^SAJU-[0-9]{1,20}$/;
class ApprovalError extends Error {
  constructor(code){super(code);this.code=code}
}
async function approveCase({pool,authenticate,request,caseId,action}) {
  if(!pool || typeof pool.connect!=='function' || typeof authenticate!=='function')throw new Error('TRUSTED_DEPENDENCIES_REQUIRED');
  if(!CASE_ID.test(caseId||'') || !['APPROVE','RESULT_READY'].includes(action))throw new ApprovalError('INVALID_REQUEST');
  // Authenticate on the server using a trusted session provider. Do not trust client-supplied flags.
  const actor=await authenticate(request);
  const permission=action==='APPROVE'?ACTIONS.CASE_APPROVE:ACTIONS.RESULT_APPROVE;
  if(!authorize(actor,permission,{requireMfa:true,requireFreshAuth:true}) || !actor.subjectId)
    throw new ApprovalError('FORBIDDEN');
  const client=await pool.connect();
  let inTx=false;
  try {
    await client.query('BEGIN'); inTx=true;
    const result=await client.query(
      'SELECT case_id,case_kind,product_code,status FROM counsel_cases WHERE case_id=$1 FOR UPDATE',[caseId]
    );
    if(result.rowCount!==1)throw new ApprovalError('CASE_NOT_FOUND');
    const row=result.rows[0];
    if(row.case_kind!=='SAJU' || !Object.hasOwn(PRODUCTS,row.product_code))throw new ApprovalError('UNSUPPORTED_PRODUCT');
    const from=action==='APPROVE'?'PENDING_REVIEW':'PROCESSING';
    if(row.status!==from)throw new ApprovalError('INVALID_STATE');
    const consent=await client.query(
      "SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SERVICE' ORDER BY recorded_at DESC,consent_id DESC LIMIT 1",[caseId]
    );
    if(consent.rowCount!==1 || consent.rows[0].granted!==true || consent.rows[0].revoked_at!==null)
      throw new ApprovalError('CONSENT_INACTIVE');
    if(PRODUCTS[row.product_code]>0) {
      const payment=await client.query(
        "SELECT amount_krw,status FROM verified_payments WHERE case_id=$1 FOR UPDATE",[caseId]
      );
      if(payment.rowCount!==1 || payment.rows[0].status!=='VERIFIED' || Number(payment.rows[0].amount_krw)!==PRODUCTS[row.product_code])
        throw new ApprovalError('PAYMENT_UNVERIFIED');
    }
    if(action==='RESULT_READY') {
      const doc=await client.query(
        "SELECT document_id FROM stored_documents WHERE case_id=$1 AND document_kind='REPORT_PDF' AND approved_at IS NOT NULL LIMIT 1",[caseId]
      );
      if(doc.rowCount!==1)throw new ApprovalError('REPORT_UNVERIFIED');
    }
    const next=action==='APPROVE'?'APPROVED':'READY';
    const update=await client.query(
      'UPDATE counsel_cases SET status=$1,updated_at=NOW() WHERE case_id=$2 AND status=$3 RETURNING case_id,status',
      [next,caseId,from]
    );
    if(update.rowCount!==1)throw new ApprovalError('CONCURRENT_UPDATE');
    await client.query(
      'INSERT INTO audit_events(case_id,actor_type,action,result) VALUES ($1,$2,$3,$4)',
      [caseId,'ADMIN',action,'SUCCESS']
    );
    await client.query('COMMIT');inTx=false;
    return {caseId,status:next};
  } catch(error) {
    if(inTx) await client.query('ROLLBACK');
    throw error;
  } finally {client.release()}
}
module.exports={approveCase,ApprovalError,PRODUCTS};

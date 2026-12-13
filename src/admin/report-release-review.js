'use strict';
// P33: read-only paid/report gate, not a delivery authorization.
const {PRODUCTS}=require('../admin/approval-service');
const CASE=/^SAJU-[0-9]{1,20}$/;
async function checkReportRelease({pool,caseId,expectedSha256}={}){
 if(!pool||typeof pool.query!=='function'||!CASE.test(caseId||'')||
   !/^[a-f0-9]{64}$/.test(expectedSha256||''))throw Error('INVALID_REPORT_VERIFICATION');
 const reasons=[];
 const c=await pool.query('SELECT status,product_code FROM counsel_cases WHERE case_id=$1',[caseId]);
 if(c.rowCount!==1)return Object.freeze({ready:false,reasons:['CASE_NOT_FOUND'],deliveryPermitted:false});
 const v=c.rows[0];
 if(!['PROCESSING','READY'].includes(v.status))reasons.push('CASE_STATE_NOT_READY');
 if(!Object.hasOwn(PRODUCTS,v.product_code))reasons.push('UNKNOWN_PRODUCT');
 const consent=await pool.query(
  "SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SERVICE' ORDER BY recorded_at DESC,consent_id DESC LIMIT 1",[caseId]);
 if(consent.rowCount!==1||consent.rows[0].granted!==true||consent.rows[0].revoked_at!==null)
  reasons.push('CONSENT_NOT_ACTIVE');
 if(PRODUCTS[v.product_code]>0){
  const p=await pool.query('SELECT status,amount_krw FROM verified_payments WHERE case_id=$1',[caseId]);
  if(p.rowCount!==1||p.rows[0].status!=='VERIFIED'||Number(p.rows[0].amount_krw)!==PRODUCTS[v.product_code])
   reasons.push('PAYMENT_NOT_VERIFIED');
 }
 const d=await pool.query(
  "SELECT d.sha256_hex,d.approved_at,r.review_id,r.verified_sha256 FROM stored_documents d "+
  "LEFT JOIN report_review_events r ON r.document_id=d.document_id "+
  "WHERE d.case_id=$1 AND d.document_kind='REPORT_PDF' ORDER BY d.created_at DESC LIMIT 1",[caseId]);
 if(d.rowCount!==1||!d.rows[0].approved_at||
   d.rows[0].sha256_hex.trim()!==expectedSha256||
   !d.rows[0].review_id||d.rows[0].verified_sha256.trim()!==expectedSha256)
   reasons.push('REPORT_REVIEW_OR_DIGEST_MISMATCH');
 return Object.freeze({ready:reasons.length===0,reasons:Object.freeze(reasons),
  deliveryPermitted:false,notificationSent:false});
}
module.exports={checkReportRelease};
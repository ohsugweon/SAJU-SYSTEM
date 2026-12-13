'use strict';
// P13: server-side verified evidence review. No access to banking network or object storage by itself.
// Bank/byte verifiers must be independently authenticated integrations, never request-controlled.
const {createHash}=require('node:crypto');
const {authorize,ACTIONS}=require('./policy');
const {PRODUCTS}=require('./approval-service');
const CASE=/^SAJU-[0-9]{1,20}$/;
const REF=/^[A-Za-z0-9:_-]{8,128}$/;
class ReviewError extends Error {constructor(code){super(code);this.code=code}}
function validate(caseId,actor,action){
 if(!CASE.test(caseId||''))throw new ReviewError('INVALID_CASE');
 if(!authorize(actor,action,{requireMfa:true,requireFreshAuth:true})||
   typeof actor?.subjectId!=='string'||!REF.test(actor.subjectId))throw new ReviewError('FORBIDDEN');
}
async function withCase(pool,caseId,fn){
 if(!pool||typeof pool.connect!=='function')throw new ReviewError('POOL_REQUIRED');
 const c=await pool.connect();let started=false;
 try{
  await c.query('BEGIN');started=true;
  const r=await c.query('SELECT case_id,case_kind,status,product_code FROM counsel_cases WHERE case_id=$1 FOR UPDATE',[caseId]);
  if(r.rowCount!==1||r.rows[0].case_kind!=='SAJU')throw new ReviewError('CASE_NOT_FOUND');
  const x=await fn(c,r.rows[0]);
  await c.query('COMMIT');started=false;
  return x;
 }catch(e){if(started)await c.query('ROLLBACK');throw e}finally{c.release()}
}
async function verifyPayment({pool,authenticate,request,caseId,bankEvidenceVerifier,evidenceRef}){
 if(typeof authenticate!=='function'||typeof bankEvidenceVerifier!=='function')throw new ReviewError('TRUSTED_PROVIDERS_REQUIRED');
 const actor=await authenticate(request);validate(caseId,actor,ACTIONS.PAYMENT_VERIFY);
 if(typeof evidenceRef!=='string'||!REF.test(evidenceRef))throw new ReviewError('INVALID_EVIDENCE_REF');
 return withCase(pool,caseId,async(c,row)=>{
  const expected=PRODUCTS[row.product_code];
  if(!Number.isSafeInteger(expected)||expected<=0)throw new ReviewError('NOT_PAID_PRODUCT');
  if(!['PENDING_PAYMENT','PENDING_REVIEW'].includes(row.status))throw new ReviewError('INVALID_STATE');
  const prior=await c.query('SELECT status FROM verified_payments WHERE case_id=$1 FOR UPDATE',[caseId]);
  if(prior.rowCount!==1||prior.rows[0].status!=='PENDING')throw new ReviewError('PAYMENT_REVIEW_NOT_PENDING');
  // The verifier must confirm the transaction against bank evidence independently.
  const verified=await bankEvidenceVerifier({caseId,evidenceRef,expectedAmount:expected});
  if(!verified||verified.verified!==true||verified.caseId!==caseId||
    verified.evidenceRef!==evidenceRef||verified.amountKrw!==expected||
    verified.refunded===true||verified.revoked===true)throw new ReviewError('BANK_PROOF_UNVERIFIED');
  const update=await c.query(
   "UPDATE verified_payments SET status='VERIFIED',amount_krw=$2,verified_by=$3,verified_at=NOW(),evidence_ref=$4,updated_at=NOW() WHERE case_id=$1 AND status='PENDING' RETURNING case_id",
   [caseId,expected,actor.subjectId,evidenceRef]);
  if(update.rowCount!==1)throw new ReviewError('CONCURRENT_UPDATE');
  await c.query('INSERT INTO audit_events(case_id,actor_type,action,result) VALUES($1,$2,$3,$4)',
   [caseId,'ADMIN','BANK_PAYMENT_VERIFIED','SUCCESS']);
  return Object.freeze({caseId,verified:true,notificationSent:false});
 });
}
async function reviewReport({pool,authenticate,request,caseId,documentId,readApprovedDocument}){
 if(typeof authenticate!=='function'||typeof readApprovedDocument!=='function')throw new ReviewError('TRUSTED_PROVIDERS_REQUIRED');
 const actor=await authenticate(request);validate(caseId,actor,ACTIONS.RESULT_APPROVE);
 if(typeof documentId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId))throw new ReviewError('INVALID_DOCUMENT_ID');
 return withCase(pool,caseId,async(c,row)=>{
  if(row.status!=='PROCESSING')throw new ReviewError('INVALID_STATE');
  const consent=await c.query("SELECT granted,revoked_at FROM consent_records WHERE case_id=$1 AND purpose='SERVICE' ORDER BY recorded_at DESC,consent_id DESC LIMIT 1",[caseId]);
  if(consent.rowCount!==1||consent.rows[0].granted!==true||consent.rows[0].revoked_at!==null)throw new ReviewError('CONSENT_INACTIVE');
  const doc=await c.query("SELECT document_id,sha256_hex,object_storage_key,approved_at FROM stored_documents WHERE case_id=$1 AND document_id=$2::uuid AND document_kind='REPORT_PDF' FOR UPDATE",[caseId,documentId]);
  if(doc.rowCount!==1)throw new ReviewError('DOCUMENT_NOT_FOUND');
  if(doc.rows[0].approved_at!==null)throw new ReviewError('DOCUMENT_ALREADY_REVIEWED');
  // Trusted reader uses private object key from DB, not arbitrary request URL.
  const bytes=await readApprovedDocument({storageKey:doc.rows[0].object_storage_key,caseId});
  if(!Buffer.isBuffer(bytes)||bytes.length<5||bytes.subarray(0,5).toString('ascii')!=='%PDF-')throw new ReviewError('INVALID_PDF_BYTES');
  const sha=createHash('sha256').update(bytes).digest('hex');
  if(sha!==String(doc.rows[0].sha256_hex).trim())throw new ReviewError('DOCUMENT_HASH_MISMATCH');
  const update=await c.query("UPDATE stored_documents SET approved_at=NOW() WHERE case_id=$1 AND document_id=$2::uuid AND approved_at IS NULL RETURNING document_id",[caseId,documentId]);
  if(update.rowCount!==1)throw new ReviewError('CONCURRENT_UPDATE');
  await c.query('INSERT INTO report_review_events(case_id,document_id,reviewer_ref,verified_sha256) VALUES($1,$2::uuid,$3,$4)',[caseId,documentId,actor.subjectId,sha]);
  await c.query('INSERT INTO audit_events(case_id,actor_type,action,result) VALUES($1,$2,$3,$4)',[caseId,'ADMIN','REPORT_PDF_REVIEWED','SUCCESS']);
  return Object.freeze({caseId,documentId,hashVerified:true,manualContentReviewStillRequired:true,notificationSent:false});
 });
}
module.exports={verifyPayment,reviewReport,ReviewError};

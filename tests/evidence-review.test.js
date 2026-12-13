'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {verifyPayment,reviewReport}=require('../src/admin/evidence-review');
const actor={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:10,subjectId:'reviewer-001'};
const docId='00000000-0000-4000-8000-000000000001';
const pdf=Buffer.from('%PDF-1.7\nSynthetic unit fixture\n%%EOF\n');
const hash=createHash('sha256').update(pdf).digest('hex');
function mock({status='PENDING_REVIEW',product='PAID_DETAIL',payment='PENDING',docApproved=null,consent=true,hashValue=hash}={}){
 const log=[];
 const client={async query(sql,args){log.push({sql,args});
  if(sql.startsWith('SELECT case_id,case_kind'))return {rowCount:1,rows:[{case_id:'SAJU-111',case_kind:'SAJU',status,product_code:product}]};
  if(sql.startsWith('SELECT status FROM verified_payments'))return {rowCount:1,rows:[{status:payment}]};
  if(sql.startsWith('SELECT granted'))return {rowCount:1,rows:[{granted:consent,revoked_at:null}]};
  if(sql.startsWith('SELECT document_id,sha256_hex'))return {rowCount:1,rows:[{document_id:docId,sha256_hex:hashValue,object_storage_key:'PRIVATE/SYNTHETIC',approved_at:docApproved}]};
  return {rowCount:1,rows:[]};
 },release(){}};
 return {log,pool:{connect:async()=>client}};
}
const bank=async({caseId,evidenceRef,expectedAmount})=>({verified:true,caseId,evidenceRef,amountKrw:expectedAmount,refunded:false,revoked:false});
function payArgs(m,extra={}){return {pool:m.pool,authenticate:async()=>actor,request:{claimedVerified:true},caseId:'SAJU-111',bankEvidenceVerifier:bank,evidenceRef:'synthetic-bank-ref',...extra}}
function pdfArgs(m,extra={}){return {pool:m.pool,authenticate:async()=>actor,request:{},caseId:'SAJU-111',documentId:docId,readApprovedDocument:async()=>pdf,...extra}}
test('bank evidence is confirmed by trusted server-side verifier and audited',async()=>{const m=mock();const r=await verifyPayment(payArgs(m));assert.equal(r.verified,true);assert.equal(r.notificationSent,false);assert(m.log.some(x=>x.sql.includes("SET status='VERIFIED'")));assert(m.log.some(x=>x.sql==='COMMIT'))});
test('user verified flag without bank proof blocked',async()=>{const m=mock();await assert.rejects(verifyPayment(payArgs(m,{bankEvidenceVerifier:async()=>({verified:false})})),/BANK_PROOF_UNVERIFIED/);assert(m.log.some(x=>x.sql==='ROLLBACK'))});
test('wrong amount from bank evidence rejected',async()=>{const m=mock();await assert.rejects(verifyPayment(payArgs(m,{bankEvidenceVerifier:async({caseId,evidenceRef})=>({verified:true,caseId,evidenceRef,amountKrw:100,refunded:false})})),/BANK_PROOF_UNVERIFIED/)});
test('refund evidence rejected',async()=>{const m=mock();await assert.rejects(verifyPayment(payArgs(m,{bankEvidenceVerifier:async({caseId,evidenceRef,expectedAmount})=>({verified:true,caseId,evidenceRef,amountKrw:expectedAmount,refunded:true})})),/BANK_PROOF_UNVERIFIED/)});
test('trial/free payment confirmation not allowed',async()=>{const m=mock({product:'TRIAL_DETAIL'});await assert.rejects(verifyPayment(payArgs(m)),/NOT_PAID_PRODUCT/)});
test('previous confirmed payment cannot verify again',async()=>{const m=mock({payment:'VERIFIED'});await assert.rejects(verifyPayment(payArgs(m)),/PAYMENT_REVIEW_NOT_PENDING/)});
test('payment requires MFA and reviewer permission',async()=>{const m=mock();await assert.rejects(verifyPayment(payArgs(m,{authenticate:async()=>({...actor,mfaVerified:false})})),/FORBIDDEN/);assert.equal(m.log.length,0)});
test('PDF SHA256 is verified and audit record written',async()=>{const m=mock({status:'PROCESSING'});const r=await reviewReport(pdfArgs(m));assert.equal(r.hashVerified,true);assert.equal(r.manualContentReviewStillRequired,true);assert(m.log.some(x=>x.sql.startsWith('INSERT INTO report_review_events')));assert(m.log.some(x=>x.sql==='COMMIT'))});
test('tampered PDF is rejected and rolled back',async()=>{const m=mock({status:'PROCESSING'});await assert.rejects(reviewReport(pdfArgs(m,{readApprovedDocument:async()=>Buffer.from('%PDF-TAMPERED')})),/DOCUMENT_HASH_MISMATCH/);assert(m.log.some(x=>x.sql==='ROLLBACK'))});
test('non PDF content rejected',async()=>{const m=mock({status:'PROCESSING'});await assert.rejects(reviewReport(pdfArgs(m,{readApprovedDocument:async()=>Buffer.from('not pdf')})),/INVALID_PDF_BYTES/)});
test('withdrawn consent blocks review',async()=>{const m=mock({status:'PROCESSING',consent:false});await assert.rejects(reviewReport(pdfArgs(m)),/CONSENT_INACTIVE/)});
test('already reviewed PDF blocks duplicate',async()=>{const m=mock({status:'PROCESSING',docApproved:new Date()});await assert.rejects(reviewReport(pdfArgs(m)),/DOCUMENT_ALREADY_REVIEWED/)});
test('wrong workflow state blocks PDF review',async()=>{const m=mock();await assert.rejects(reviewReport(pdfArgs(m)),/INVALID_STATE/)});
test('wrong case number rejected before DB read',async()=>{const m=mock();await assert.rejects(reviewReport(pdfArgs(m,{caseId:'PSY-111'})),/INVALID_CASE/);assert.equal(m.log.length,0)});

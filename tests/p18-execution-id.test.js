'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validExecutionId,executionKey,validateMakeEvidence,verifyPipeline,caseContract,MAKE,STAGES}=require('../src/integration/make-bridge');
const {signature,parse}=require('../src/integration/signed-make-receipt');
const key=Buffer.alloc(32,42),now=2000000000000,opaque='a'.repeat(32);
const contract=caseContract({caseId:'SAJU-800',sourceRow:800,productLabel:'명리상담 무료 기본형',consentVersion:'formal-v1'});
test('Make 32-char opaque ID supported, no numeric parsing',()=>{assert.equal(validExecutionId(opaque),true);assert.equal(executionKey(opaque),opaque);assert.equal(validExecutionId(81),true)});
test('dangerous numeric-string ambiguity rejected',()=>{for(const v of ['81','00081','A'.repeat(32),'g'.repeat(32),'',0,-3,1.1,Number.MAX_SAFE_INTEGER+1])assert.equal(validExecutionId(v),false)});
test('opaque Make execution passed through HMAC and bridge unchanged',()=>{
 const raw=JSON.stringify({caseId:'SAJU-800',stage:'INTAKE',scenarioId:MAKE.INTAKE,executionId:opaque,evidenceDigest:'b'.repeat(64),success:true});
 const timestamp=String(now),nonce='opaque_nonce_0123456789';
 const signatureHex=signature({secret:key,timestamp,nonce,raw});
 const verified=parse({secret:key,timestamp,nonce,raw,signatureHex,nowMs:now});
 assert.equal(verified.executionId,opaque);
 const evidence=validateMakeEvidence(contract,{caseId:'SAJU-800',stage:'INTAKE',scenarioId:MAKE.INTAKE,executionId:opaque,evidenceDigest:'b'.repeat(64),success:true,trustedSource:true});
 assert.equal(evidence.executionId,opaque);
});
test('four opaque execution IDs accepted without repeated IDs',()=>{
 const receipts=STAGES.map((stage,i)=>({caseId:'SAJU-800',stage,scenarioId:MAKE[stage],executionId:String(i+1).repeat(32),evidenceDigest:'a'.repeat(64),success:true,trustedSource:true}));
 const r=verifyPipeline({contract,receipts,serviceConsent:true,adminApproved:true,paymentVerified:false,pdfHashVerified:true,manualReportReviewed:true});
 assert.equal(r.readyForManualHandoff,true);
 receipts[1].executionId=receipts[0].executionId;
 assert.throws(()=>verifyPipeline({contract,receipts,serviceConsent:true,adminApproved:true,paymentVerified:false,pdfHashVerified:true,manualReportReviewed:true}),/REUSED_EXECUTION_ID/);
});

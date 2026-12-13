'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MAKE,STAGES,caseContract,validateMakeEvidence,verifyPipeline}=require('../src/integration/make-bridge');
const c=()=>caseContract({caseId:'SAJU-100',sourceRow:100,productLabel:'명리상담 유료 상세형 (9,900원)',consentVersion:'formal-v1'});
const receipts=()=>STAGES.map((stage,i)=>({stage,scenarioId:MAKE[stage],caseId:'SAJU-100',trustedSource:true,
 success:true,executionId:1000+i,evidenceDigest:'a'.repeat(64)}));
const pass=()=>({contract:c(),receipts:receipts(),serviceConsent:true,adminApproved:true,paymentVerified:true,
 pdfHashVerified:true,manualReportReviewed:true});
test('source-row derived case id and price are stable',()=>assert.equal(c().payableKrw,9900));
test('legacy id mismatch rejected',()=>assert.throws(()=>caseContract({caseId:'SAJU-101',sourceRow:100,productLabel:'명리상담 무료 기본형',consentVersion:'formal-v1'}),/LEGACY_ID_MISMATCH/));
test('trial expected payable zero',()=>{const x=caseContract({caseId:'SAJU-100',sourceRow:100,productLabel:'명리상담 상세형 무료 체험 (0원)',consentVersion:'formal-v1'});assert.equal(x.payableKrw,0)});
test('success requires four distinct synthetic Make receipts',()=>{const r=verifyPipeline(pass());assert.equal(r.readyForManualHandoff,true);assert.equal(r.customerEmailSent,false);assert.equal(r.customerSmsSent,false)});
test('Make scenario id must match exact stage',()=>{const e=receipts()[1];assert.throws(()=>validateMakeEvidence(c(),{...e,scenarioId:8951444}),/WRONG_SCENARIO/)});
test('cross-case evidence cannot be accepted',()=>{const e=receipts()[2];assert.throws(()=>validateMakeEvidence(c(),{...e,caseId:'SAJU-111'}),/CROSS_CASE_EVIDENCE/)});
test('untrusted execution is blocked',()=>{const e=receipts()[2];assert.throws(()=>validateMakeEvidence(c(),{...e,trustedSource:false}),/UNVERIFIED_MAKE_EXECUTION/)});
test('raw applicant data not allowed in receipts',()=>{const e=receipts()[0];assert.throws(()=>validateMakeEvidence(c(),{...e,email:'synthetic@example.invalid'}),/UNEXPECTED_EVIDENCE_FIELD/)});
test('stage reorder blocked',()=>{const p=pass();[p.receipts[0],p.receipts[1]]=[p.receipts[1],p.receipts[0]];assert.throws(()=>verifyPipeline(p),/OUT_OF_ORDER/)});
test('missing stage blocked',()=>{const p=pass();p.receipts.pop();assert.throws(()=>verifyPipeline(p),/STAGES_INCOMPLETE/)});
test('duplicate execution id blocked',()=>{const p=pass();p.receipts[1].executionId=1000;assert.throws(()=>verifyPipeline(p),/REUSED_EXECUTION_ID/)});
test('paid without independently verified deposit is held',()=>{const x=verifyPipeline({...pass(),paymentVerified:false});assert(x.blocks.includes('PAYMENT_REQUIRED'))});
test('PDF hash check and human review separate',()=>{const x=verifyPipeline({...pass(),manualReportReviewed:false});assert(x.blocks.includes('MANUAL_REPORT_REVIEW_REQUIRED'))});
test('withdrawn service consent blocks handoff',()=>{const x=verifyPipeline({...pass(),serviceConsent:false});assert(x.blocks.includes('SERVICE_CONSENT_REQUIRED'))});
test('approval must exist separately from Make execution',()=>{const x=verifyPipeline({...pass(),adminApproved:false});assert(x.blocks.includes('ADMIN_APPROVAL_REQUIRED'))});
test('free basic case does not require deposit',()=>{const x=caseContract({caseId:'SAJU-100',sourceRow:100,productLabel:'명리상담 무료 기본형',consentVersion:'formal-v1'});assert.equal(verifyPipeline({...pass(),contract:x,paymentVerified:false}).readyForManualHandoff,true)});

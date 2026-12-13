'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {RESPONSE_HEADERS}=require('../src/integration/legacy-schema');
const {APPENDED_FIELDS,inspectAppendOnlyHeaders,smsEligibility,reconcileTrial}=require('../src/integration/intake-upgrade');
test('proposed append-only form retains all existing columns',()=>{const r=inspectAppendOnlyHeaders([...RESPONSE_HEADERS,...APPENDED_FIELDS]);assert.equal(r.ready,true);assert.equal(r.expectedHeaders.length,31)});
test('existing form is not yet SMS ready',()=>assert.equal(inspectAppendOnlyHeaders(RESPONSE_HEADERS).ready,false));
test('inserted field invalidates existing Make positional references',()=>{const x=[...RESPONSE_HEADERS];x.splice(5,0,...APPENDED_FIELDS);assert.equal(inspectAppendOnlyHeaders(x).ready,false)});
test('duplicate SMS heading is blocked',()=>assert(inspectAppendOnlyHeaders([...RESPONSE_HEADERS,...APPENDED_FIELDS,APPENDED_FIELDS[0]]).problems.includes('DUPLICATE_HEADERS')));
test('no SMS without express consent',()=>assert.equal(smsEligibility({mobile:'010-1234-5678',consentText:'동의하지 않습니다.'}).eligible,false));
test('valid SMS eligibility does not expose telephone',()=>assert.equal(JSON.stringify(smsEligibility({mobile:'010-1234-5678',consentText:'동의합니다.'})).includes('1234'),false));
test('invalid SMS mobile blocked',()=>assert.equal(smsEligibility({mobile:'000',consentText:'동의합니다.'}).reason,'INVALID_MOBILE'));
test('trial list price not payable',()=>{const r=reconcileTrial({productLabel:'명리상담 상세형 무료 체험 (0원)',legacyListPrice:9900,legacyPaymentStatus:'입금 대기',actualReceivedAmount:null});assert.equal(r.payableAmount,0);assert.equal(r.migrationAllowed,false);assert(r.flags.includes('LEGACY_LIST_PRICE_NOT_PAYABLE'));assert(r.flags.includes('LEGACY_TRIAL_PENDING_PAYMENT_REVIEW'))});
test('trial with actual receipt requires manual review',()=>{const r=reconcileTrial({productLabel:'명리상담 심화형 무료 체험 (0원)',legacyListPrice:29900,legacyPaymentStatus:'입금 완료',actualReceivedAmount:29900,verifiedAt:'2026-12-01'});assert.equal(r.migrationAllowed,false);assert(r.flags.includes('NONZERO_ACTUAL_RECEIPT_REVIEW'))});
test('paid products still require verification',()=>assert.equal(reconcileTrial({productLabel:'명리상담 유료 상세형 (9,900원)',legacyListPrice:9900}).requiresBankVerification,true));
test('unknown product blocked',()=>assert.throws(()=>reconcileTrial({productLabel:'fake'}),/UNKNOWN_PRODUCT/));

test('trial with no pending state and no receipts can migrate after other guards',()=>{const r=reconcileTrial({productLabel:'명리상담 상세형 무료 체험 (0원)',legacyListPrice:9900,legacyPaymentStatus:'무료',actualReceivedAmount:null});assert.equal(r.migrationAllowed,true)});

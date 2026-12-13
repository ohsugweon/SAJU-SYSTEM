'use strict';
const {RESPONSE_HEADERS,LEGACY_PRODUCTS}=require('./legacy-schema');
const {koreanMobile}=require('../notifications/intake-notification');
const APPENDED_FIELDS=Object.freeze(['휴대전화 번호','문자 안내 수신 동의']);
const ALLOWED_SMS_CONSENT='동의합니다.';

// Append-only plan; never write to a live Google Form or Sheet.
function inspectAppendOnlyHeaders(headers) {
 if (!Array.isArray(headers)) throw Error('HEADERS_REQUIRED');
 const problems=[];
 for(let i=0;i<RESPONSE_HEADERS.length;i++) if(headers[i]!==RESPONSE_HEADERS[i]) problems.push('LEGACY_COLUMN_CHANGED_'+(i+1));
 if(headers.length!==RESPONSE_HEADERS.length+APPENDED_FIELDS.length) problems.push('UNEXPECTED_COLUMN_COUNT');
 APPENDED_FIELDS.forEach((f,i)=>{if(headers[RESPONSE_HEADERS.length+i]!==f)problems.push('APPENDED_FIELD_MISMATCH_'+f)});
 if(new Set(headers).size!==headers.length)problems.push('DUPLICATE_HEADERS');
 return Object.freeze({ready:problems.length===0,problems,expectedHeaders:Object.freeze([...RESPONSE_HEADERS,...APPENDED_FIELDS])});
}
function smsEligibility({mobile,consentText}) {
 const normalized=koreanMobile(mobile);
 if(consentText!==ALLOWED_SMS_CONSENT)return Object.freeze({eligible:false,reason:'SMS_CONSENT_NOT_GRANTED'});
 if(!normalized)return Object.freeze({eligible:false,reason:'INVALID_MOBILE'});
 return Object.freeze({eligible:true,reason:'ELIGIBLE'}); // Never return phone to logs or GitHub.
}
// Reconciliation is advisory: do NOT mutate legacy transaction data or mark bank payment verified.
function reconcileTrial({productLabel,legacyListPrice,legacyPaymentStatus,actualReceivedAmount,verifiedAt}) {
 const product=LEGACY_PRODUCTS[productLabel];
 if(!product)throw Error('UNKNOWN_PRODUCT');
 const trial=product.code.startsWith('TRIAL_');
 if(!trial)return Object.freeze({isTrial:false,requiresBankVerification:product.price>0,operatorReviewRequired:false});
 const amount=Number(actualReceivedAmount);
 const hasAmount=actualReceivedAmount!==null&&actualReceivedAmount!==undefined&&String(actualReceivedAmount).trim()!=='';
 const inconsistentAmount=hasAmount&&(!Number.isFinite(amount)||amount!==0);
 const status=String(legacyPaymentStatus||'').trim();
 const suspiciousPayment=['입금 완료','환불 완료','부분 환불'].includes(status) || Boolean(verifiedAt);
 const pendingForTrial=status==='입금 대기';
 const legacyPrice=Number(legacyListPrice);
 const priceDiffersFromZero=Number.isFinite(legacyPrice)&&legacyPrice!==0;
 return Object.freeze({
  isTrial:true, payableAmount:0, requiresBankVerification:false,
  operatorReviewRequired:inconsistentAmount||suspiciousPayment||pendingForTrial,
  flags:Object.freeze([...(priceDiffersFromZero?['LEGACY_LIST_PRICE_NOT_PAYABLE']:[]),
   ...(inconsistentAmount?['NONZERO_ACTUAL_RECEIPT_REVIEW']:[]),
   ...(suspiciousPayment?['EXISTING_PAYMENT_HISTORY_REVIEW']:[]),
   ...(pendingForTrial?['LEGACY_TRIAL_PENDING_PAYMENT_REVIEW']:[])]),
  migrationAllowed:!(inconsistentAmount||suspiciousPayment||pendingForTrial)
 });
}
module.exports={APPENDED_FIELDS,inspectAppendOnlyHeaders,smsEligibility,reconcileTrial};

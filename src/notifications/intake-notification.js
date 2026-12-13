'use strict';
// Preparation only: this file never sends or stores customer information.
const PRODUCTS = Object.freeze({
  '명리상담 무료 기본형': ['무료 기본형',0],
  '명리상담 유료 상세형 (9,900원)': ['유료 상세형',9900],
  '명리상담 유료 심화형 (29,900원)': ['유료 심화형',29900],
  '명리상담 상세형 무료 체험 (0원)': ['상세형 무료 체험',0],
  '명리상담 심화형 무료 체험 (0원)': ['심화형 무료 체험',0]
});
function koreanMobile(value) {
  const v=String(value||'').replace(/[\s().-]/g,'');
  if (/^010[0-9]{8}$/.test(v)) return '+82'+v.slice(1);
  if (/^\+8210[0-9]{8}$/.test(v)) return v;
  if (/^8210[0-9]{8}$/.test(v)) return '+'+v;
  return null;
}
function prepareIntakeNotifications(data) {
  if (!data || !/^SAJU-[0-9]{1,20}$/.test(String(data.caseId||''))) throw Error('INVALID_CASE_ID');
  const product=PRODUCTS[data.product];
  if (!product) throw Error('UNSUPPORTED_PRODUCT');
  if (data.registrationStatus!=='REGISTERED') throw Error('RECEIPT_NOT_REGISTERED');
  if (data.identityConsent!==true || data.ageConfirmed!==true) throw Error('CONSENT_REQUIRED');
  const email=String(data.email||'').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.endsWith('@example.invalid')) throw Error('INVALID_EMAIL');
  const [label,amount]=product, id=data.caseId;
  const notice=amount===0 ? '무료 신청입니다. 입금하지 마십시오.' : '입금 안내 및 확인은 별도로 진행됩니다. 이 안내만으로 입금하지 마십시오.';
  const message='명리상담 신청이 접수되었습니다.\n상담번호: '+id+'\n상품: '+label+'\n'+notice+'\n본 안내는 결과서가 아닙니다.';
  const outputs=[{channel:'email',recipient:email,subject:'[상담 접수] 마음과 운명 사이 | '+label,body:'마음과 운명 사이\n'+message,idempotencyKey:id+':INTAKE:email:v1'}];
  const phone=koreanMobile(data.mobile);
  if (data.smsNoticeConsent===true && phone)
    outputs.push({channel:'sms',recipient:phone,body:'[마음과 운명 사이]\n'+message,idempotencyKey:id+':INTAKE:sms:v1'});
  return {caseId:id,outputs,skippedSmsReason:outputs.length===1?(data.smsNoticeConsent!==true?'SMS_NOTICE_NOT_AUTHORIZED':'INVALID_OR_MISSING_MOBILE'):null};
}
module.exports={prepareIntakeNotifications,koreanMobile};

'use strict';
// Schema-only legacy Google Forms/Make mapping. No personal data moved or fetched.
const RESPONSE_HEADERS=['타임스탬프','이메일 주소','신청 자격 확인','이름 또는 상담용 별칭','달력 구분','출생 연도','출생 월','출생 일','출생시간 확인 여부','출생 시','출생 분','출생지역','세부 출생지역','전통 대운 계산 기준','어떤 분야의 상담을 원하시나요?','현재 알고 있는 MBTI 유형','MBTI 유형을 어떻게 확인하셨나요?','현재 직업 또는 주요 활동 분야','삶에서 중요하게 생각하는 가치는 무엇인가요?','자신의 강점이나 잘하는 것은 무엇인가요?','자신이 보완하고 싶은 점은 무엇인가요?','현재 가장 고민하고 있는 문제는 무엇인가요?','앞으로 이루고 싶은 목표는 무엇인가요?','이번 상담을 통해 특별히 알고 싶은 것은 무엇인가요?','개인정보 수집 및 이용에 동의하십니까?','외부 AI 처리 동의','상담 서비스의 목적과 한계를 확인하셨습니까?','네이버 블로그 주소 (이웃 확인용)','결과서 수신 이메일'];
const CASE_HEADERS=['상담번호','신청일시','상담용별칭','이메일','상담유형','신청자격','개인정보동의','외부AI동의','진행상태','만세력분석일시','AI분석일시','관리자검수','보고서URL','발송일시','오류내용','관리자메모','개인정보삭제예정일','개인정보삭제일','원본응답ID','처리중단 요청유형','처리중단 기록일시','처리중단 이전상태','후속 검토상태','정식동의버전','네이버 블로그 주소','이웃 확인 일시','이웃 확인 상태','관리자 확인·분석 승인','자동 처리 상태','관리자 PDF 열람','관리자 동의 확인 기록'];
const PAYMENT_HEADERS=['거래번호','상담번호','상품구분','결제예정금액','결제상태','실제입금금액','입금확인일시','환불금액','환불일시','거래기록보존기한','추가 문의 제공 횟수','추가 문의 이용 횟수','추가 문의 처리 상태','추가 문의 처리일시'];
const LEGACY_PRODUCTS=Object.freeze({
 '명리상담 무료 기본형':{code:'FREE_BASIC',price:0},
 '명리상담 유료 상세형 (9,900원)':{code:'PAID_DETAIL',price:9900},
 '명리상담 유료 심화형 (29,900원)':{code:'PAID_DEEP',price:29900},
 '명리상담 상세형 무료 체험 (0원)':{code:'TRIAL_DETAIL',price:0},
 '명리상담 심화형 무료 체험 (0원)':{code:'TRIAL_DEEP',price:0}
});
const REQUIRED=Object.freeze({
 response:['타임스탬프','이메일 주소','신청 자격 확인','이름 또는 상담용 별칭','어떤 분야의 상담을 원하시나요?','개인정보 수집 및 이용에 동의하십니까?','외부 AI 처리 동의','상담 서비스의 목적과 한계를 확인하셨습니까?','결과서 수신 이메일'],
 case:['상담번호','상담유형','신청자격','개인정보동의','외부AI동의','진행상태','관리자검수','원본응답ID','정식동의버전','개인정보삭제예정일','개인정보삭제일'],
 payment:['상담번호','상품구분','결제예정금액','결제상태','실제입금금액','입금확인일시','환불금액']
});
function auditHeaders(input) {
 const missing={}; const changed={}; const source=input||{};
 for(const name of ['response','case','payment']){
  const actual=source[name];
  if(!Array.isArray(actual))throw Error('INVALID_HEADERS_'+name.toUpperCase());
  const expected={response:RESPONSE_HEADERS,case:CASE_HEADERS,payment:PAYMENT_HEADERS}[name];
  missing[name]=REQUIRED[name].filter(h=>!actual.includes(h));
  changed[name]=expected.filter((h,i)=>actual[i]!==h);
 }
 const blockers=[];
 if(missing.response.length||missing.case.length||missing.payment.length)blockers.push('MISSING_REQUIRED_HEADERS');
 if(changed.response.length||changed.case.length||changed.payment.length)blockers.push('COLUMN_ORDER_CHANGED');
 // Consent cannot be inferred from merely possessing a contact number.
 if(!source.response.includes('휴대전화 번호'))blockers.push('MISSING_MOBILE_FIELD');
 if(!source.response.includes('문자 안내 수신 동의'))blockers.push('MISSING_SMS_NOTICE_CONSENT');
 return Object.freeze({readyForMigration:blockers.length===0,blockers,missing,changed});
}
function productFor(label) {
 if(!Object.hasOwn(LEGACY_PRODUCTS,label))throw Error('UNKNOWN_PRODUCT');
 return Object.freeze({...LEGACY_PRODUCTS[label]});
}
function migrationPlan() {
 return Object.freeze({
   caseId:{source:"상담관리.상담번호",target:'counsel_cases.case_id',note:'SAJU-<sheet source row> is a legacy ID; preserve unchanged'},
   sourceId:{source:'상담관리.원본응답ID',target:'counsel_cases.source_record_id'},
   product:{source:'원본응답.어떤 분야의 상담을 원하시나요?',target:'counsel_cases.product_code',note:'Map exact labels; trial means zero payable even when legacy list price is shown'},
   payment:{source:'거래관리.결제상태 + 실제입금금액 + 입금확인일시',target:'verified_payments',note:'Never equate 예정금액 with confirmed payment; refund states must block'},
   pii:{source:'원본응답의 생년월일·출생지역·이메일·상담내용',target:'case_secrets',note:'Encrypt before write; no direct logs or JSON transport without legal review'},
   consent:{source:'상담관리.개인정보동의 + 외부AI동의 + 정식동의버전',target:'consent_records',note:'Purpose/version and historic proof require separate reconciliation'},
   sms:{source:null,target:'consent_records(SMS_NOTICE)',note:'No observed mobile number or SMS consent column; do not send'},
   retention:{source:'상담관리.개인정보삭제예정일 + 개인정보삭제일',target:'retention_queue'}
 });
}
module.exports={RESPONSE_HEADERS,CASE_HEADERS,PAYMENT_HEADERS,LEGACY_PRODUCTS,auditHeaders,productFor,migrationPlan};

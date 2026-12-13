'use strict';
// Pure authorization and review policy. Not an HTTP server or deployed access control.
const ROLES=Object.freeze({OWNER:'OWNER',REVIEWER:'REVIEWER',OPERATOR:'OPERATOR',AUDITOR:'AUDITOR'});
const ACTIONS=Object.freeze({
  CASE_LIST:'case:list',
  CASE_REVIEW:'case:review',
  CASE_APPROVE:'case:approve',
  PAYMENT_VERIFY:'payment:verify',
  RESULT_APPROVE:'result:approve',
  DELIVERY_REVIEW:'delivery:review',
  RETENTION_REVIEW:'retention:review',
  AUDIT_READ:'audit:read'
});
const PERMISSIONS=Object.freeze({
  OWNER:Object.values(ACTIONS),
  REVIEWER:[ACTIONS.CASE_LIST,ACTIONS.CASE_REVIEW,ACTIONS.CASE_APPROVE,ACTIONS.RESULT_APPROVE,ACTIONS.DELIVERY_REVIEW],
  OPERATOR:[ACTIONS.CASE_LIST,ACTIONS.PAYMENT_VERIFY,ACTIONS.DELIVERY_REVIEW],
  AUDITOR:[ACTIONS.CASE_LIST,ACTIONS.AUDIT_READ]
});
function authorize(actor,action,opts={}) {
  if(!actor || actor.enabled!==true || !Object.hasOwn(PERMISSIONS,actor.role))return false;
  if(!PERMISSIONS[actor.role].includes(action))return false;
  if(opts.requireMfa && actor.mfaVerified!==true)return false;
  if(opts.requireFreshAuth && (typeof actor.authAgeSeconds!=='number'||actor.authAgeSeconds>300||actor.authAgeSeconds<0))return false;
  return true;
}
function allowedTransition({from,to,kind,actor,consentActive,paymentVerified,reportVerified}) {
  if(!['SAJU','MBTI','PSY'].includes(kind))return {ok:false,reason:'UNSUPPORTED_KIND'};
  const allowed={
    RECEIVED:['PENDING_PAYMENT','PENDING_REVIEW','CANCELLED'],
    PENDING_PAYMENT:['PENDING_REVIEW','CANCELLED'],
    PENDING_REVIEW:['APPROVED','CANCELLED'],
    APPROVED:['PROCESSING','CANCELLED'],
    PROCESSING:['READY','CANCELLED'],
    READY:['CLOSED','CANCELLED'],
    CLOSED:[],CANCELLED:[],DELETION_PENDING:[]
  };
  if(!Object.hasOwn(allowed,from)||!allowed[from].includes(to))return {ok:false,reason:'INVALID_TRANSITION'};
  const action=(to==='APPROVED')?ACTIONS.CASE_APPROVE:(to==='READY')?ACTIONS.RESULT_APPROVE:ACTIONS.CASE_REVIEW;
  if(!authorize(actor,action,{requireMfa:to==='APPROVED'||to==='READY',requireFreshAuth:to==='READY'}))return {ok:false,reason:'UNAUTHORIZED'};
  if(!consentActive && to!=='CANCELLED')return {ok:false,reason:'CONSENT_INACTIVE'};
  if(from==='PENDING_PAYMENT'&&to==='PENDING_REVIEW'&&!paymentVerified)return {ok:false,reason:'PAYMENT_UNVERIFIED'};
  if(to==='READY'&&!reportVerified)return {ok:false,reason:'REPORT_UNVERIFIED'};
  return {ok:true,reason:'ALLOW'};
}
function safeCaseView(row){
  if(!row||typeof row!=='object')throw Error('INVALID_CASE');
  const keys=['case_id','case_kind','product_code','status','created_at','updated_at'];
  return Object.fromEntries(keys.map(k=>[k,row[k]??null]));
}
module.exports={ROLES,ACTIONS,authorize,allowedTransition,safeCaseView};

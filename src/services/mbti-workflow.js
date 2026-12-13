'use strict';
// P4 preparation only. No external provider connection, exam scoring, or sending.
// Server MUST verify permission and approved provider list from a trusted store.
const CASE_PATTERN=/^MBTI-[0-9]{1,20}$/;
const STATES=Object.freeze({RECEIVED:'RECEIVED',LINK_READY:'LINK_READY',LINK_SENT:'LINK_SENT',RESULT_PENDING:'RESULT_PENDING',RESULT_REVIEW:'RESULT_REVIEW',RESULT_READY:'RESULT_READY',CANCELLED:'CANCELLED'});
const ALLOWED=Object.freeze({
  RECEIVED:['LINK_READY','CANCELLED'],
  LINK_READY:['LINK_SENT','CANCELLED'],
  LINK_SENT:['RESULT_PENDING','CANCELLED'],
  RESULT_PENDING:['RESULT_REVIEW','CANCELLED'],
  RESULT_REVIEW:['RESULT_READY','CANCELLED'],
  RESULT_READY:['CANCELLED'],
  CANCELLED:[]
});
class MbtiError extends Error {constructor(code){super(code);this.code=code}}
function validApprovedLink(link, approvedHosts) {
  if(typeof link!=='string'||!Array.isArray(approvedHosts)||!approvedHosts.length)return false;
  try {
    const url=new URL(link);
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash)return false;
    if(!approvedHosts.includes(url.hostname.toLowerCase()))return false;
    if(url.hostname.endsWith('.')||url.hostname.includes('..'))return false;
    return true;
  }catch{return false}
}
function prepareAssessmentLink({caseId,status,serviceConsent,sharingConsent,providerPermission,link,approvedHosts}) {
  if(!CASE_PATTERN.test(caseId||''))throw new MbtiError('INVALID_CASE');
  if(status!==STATES.RECEIVED)throw new MbtiError('INVALID_STATE');
  if(serviceConsent!==true)throw new MbtiError('SERVICE_CONSENT_REQUIRED');
  if(sharingConsent!==true)throw new MbtiError('THIRD_PARTY_CONSENT_REQUIRED');
  if(providerPermission!==true)throw new MbtiError('PROVIDER_AUTHORIZATION_REQUIRED');
  if(!validApprovedLink(link,approvedHosts))throw new MbtiError('UNAPPROVED_LINK');
  // Do not include email, name, birth date, test response, secret, or result.
  return Object.freeze({caseId, nextStatus:STATES.LINK_READY, providerHost:new URL(link).hostname, sendAuthorized:false});
}
function advanceMbti({caseId,from,to,serviceConsent,actorApproved,resultVerified,providerPermission}) {
  if(!CASE_PATTERN.test(caseId||''))throw new MbtiError('INVALID_CASE');
  if(!Object.hasOwn(ALLOWED,from)||!ALLOWED[from].includes(to))throw new MbtiError('INVALID_TRANSITION');
  if(to==='CANCELLED')return Object.freeze({caseId,nextStatus:to});
  if(serviceConsent!==true)throw new MbtiError('SERVICE_CONSENT_REQUIRED');
  if(['LINK_READY','LINK_SENT','RESULT_PENDING'].includes(to)&&providerPermission!==true)throw new MbtiError('PROVIDER_AUTHORIZATION_REQUIRED');
  if(['RESULT_REVIEW','RESULT_READY'].includes(to)&&actorApproved!==true)throw new MbtiError('REVIEW_REQUIRED');
  if(to==='RESULT_READY'&&resultVerified!==true)throw new MbtiError('RESULT_UNVERIFIED');
  return Object.freeze({caseId,nextStatus:to});
}
module.exports={STATES,ALLOWED,MbtiError,validApprovedLink,prepareAssessmentLink,advanceMbti};

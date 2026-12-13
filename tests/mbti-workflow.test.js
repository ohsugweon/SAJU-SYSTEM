'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {prepareAssessmentLink,advanceMbti,validApprovedLink}=require('../src/services/mbti-workflow');
const good={caseId:'MBTI-100',status:'RECEIVED',serviceConsent:true,sharingConsent:true,providerPermission:true,
  link:'https://assessment.example.org/start',approvedHosts:['assessment.example.org']};
test('authorized provider link prepared without sending',()=>assert.deepEqual({...prepareAssessmentLink(good)},{caseId:'MBTI-100',nextStatus:'LINK_READY',providerHost:'assessment.example.org',sendAuthorized:false}));
test('without third-party consent blocked',()=>assert.throws(()=>prepareAssessmentLink({...good,sharingConsent:false}),/THIRD_PARTY_CONSENT_REQUIRED/));
test('without vendor permission blocked',()=>assert.throws(()=>prepareAssessmentLink({...good,providerPermission:false}),/PROVIDER_AUTHORIZATION_REQUIRED/));
test('lookalike host blocked',()=>assert.equal(validApprovedLink('https://assessment.example.org.evil.test/path',good.approvedHosts),false));
test('http and userinfo and port denied',()=>{for(const url of ['http://assessment.example.org','https://user@assessment.example.org','https://assessment.example.org:8443/'])assert.equal(validApprovedLink(url,good.approvedHosts),false)});
test('no arbitrary exam links accepted',()=>assert.throws(()=>prepareAssessmentLink({...good,link:'https://other.invalid/test'}),/UNAPPROVED_LINK/));
test('result approval and verified result required',()=>assert.throws(()=>advanceMbti({caseId:'MBTI-100',from:'RESULT_REVIEW',to:'RESULT_READY',serviceConsent:true,actorApproved:true,resultVerified:false}),/RESULT_UNVERIFIED/));
test('cancelled assessment never restarts',()=>assert.throws(()=>advanceMbti({caseId:'MBTI-100',from:'CANCELLED',to:'LINK_READY',serviceConsent:true,providerPermission:true}),/INVALID_TRANSITION/));
test('result state with proper review',()=>assert.equal(advanceMbti({caseId:'MBTI-100',from:'RESULT_REVIEW',to:'RESULT_READY',serviceConsent:true,actorApproved:true,resultVerified:true}).nextStatus,'RESULT_READY'));
test('link not emitted as unrestricted email event',()=>assert.equal(Object.hasOwn(prepareAssessmentLink(good),'email'),false));

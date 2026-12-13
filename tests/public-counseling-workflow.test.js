'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {reviewPublicTransition,publicListing}=require('../src/services/public-counseling-workflow');
const actor={enabled:true,mfaVerified:true,role:'OWNER',subjectId:'reviewer-test'};
const safe={caseId:'PSY-100',from:'REDACTION_REVIEW',to:'PUBLIC_APPROVED',serviceConsent:true,publicationConsent:true,
 publicationConsentVersion:'public-v1',approvedConsentVersion:'public-v1',moderator:actor,redactionApproved:true,safetyReviewed:true,
 approvedArtifactRef:'reviewed:synthetic1234'};
test('public approval returns metadata only',()=>{const x=reviewPublicTransition(safe);assert.equal(x.nextStatus,'PUBLIC_APPROVED');assert.equal(Object.hasOwn(x,'approvedArtifactRef'),false);assert.equal(x.mayPublish,false)});
test('separate publication consent required',()=>assert.throws(()=>reviewPublicTransition({...safe,publicationConsent:false}),/SEPARATE_PUBLICATION_CONSENT_REQUIRED/));
test('consent version mismatch blocked',()=>assert.throws(()=>reviewPublicTransition({...safe,approvedConsentVersion:'other'}),/CONSENT_VERSION_MISMATCH/));
test('moderator MFA required',()=>assert.throws(()=>reviewPublicTransition({...safe,moderator:{...actor,mfaVerified:false}}),/MODERATOR_REQUIRED/));
test('human review mandatory',()=>assert.throws(()=>reviewPublicTransition({...safe,redactionApproved:false}),/MANUAL_REVIEW_REQUIRED/));
test('cannot reference unreviewed document',()=>assert.throws(()=>reviewPublicTransition({...safe,approvedArtifactRef:'raw:abc'}),/REVIEWED_ARTIFACT_REQUIRED/));
test('publication only after approval',()=>assert.throws(()=>reviewPublicTransition({...safe,from:'PRIVATE_RECEIVED',to:'PUBLIC'}),/INVALID_TRANSITION/));
test('publication requires recheck',()=>assert.equal(reviewPublicTransition({...safe,from:'PUBLIC_APPROVED',to:'PUBLIC'}).mayPublish,true));
test('withdrawal of public text requires unpublish',()=>{const x=reviewPublicTransition({caseId:'PSY-100',from:'PUBLIC',to:'WITHDRAWN'});assert.equal(x.requiresUnpublish,true)});
test('withdrawal cannot be revived',()=>assert.throws(()=>reviewPublicTransition({...safe,from:'WITHDRAWN',to:'PUBLIC'}),/INVALID_TRANSITION/));
test('public listing exposes only opaque approved artifact metadata',()=>{const record={caseId:'PSY-100',status:'PUBLIC',publicationConsentActive:true,safetyReviewed:true,redactionApproved:true,approvedArtifactRef:'reviewed:synthetic1234',email:'secret@example.org',narrative:'private story'};const x=publicListing(record);assert.equal(x.email,undefined);assert.equal(x.narrative,undefined);assert.equal(x.caseId,'PSY-100')});
test('unapproved listing hidden',()=>assert.equal(publicListing({caseId:'PSY-100',status:'PUBLIC',publicationConsentActive:false}),null));

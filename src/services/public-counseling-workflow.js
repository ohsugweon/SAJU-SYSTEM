'use strict';
// Prepare metadata ONLY: public body must be separately, manually reviewed and safely stored.
// No auto-redaction or publication of raw counseling narratives is provided.
const CASE=/^PSY-[0-9]{1,20}$/;
const STATES=Object.freeze({PRIVATE_RECEIVED:'PRIVATE_RECEIVED',CONSENT_REVIEW:'CONSENT_REVIEW',REDACTION_REVIEW:'REDACTION_REVIEW',PUBLIC_APPROVED:'PUBLIC_APPROVED',PUBLIC:'PUBLIC',WITHDRAWN:'WITHDRAWN',REJECTED:'REJECTED'});
const STEPS=Object.freeze({
  PRIVATE_RECEIVED:['CONSENT_REVIEW','WITHDRAWN','REJECTED'],
  CONSENT_REVIEW:['REDACTION_REVIEW','WITHDRAWN','REJECTED'],
  REDACTION_REVIEW:['PUBLIC_APPROVED','WITHDRAWN','REJECTED'],
  PUBLIC_APPROVED:['PUBLIC','WITHDRAWN','REJECTED'],
  PUBLIC:['WITHDRAWN'],
  WITHDRAWN:[],REJECTED:[]
});
class PublicReviewError extends Error {constructor(code){super(code);this.code=code}}
function reviewPublicTransition({caseId,from,to,serviceConsent,publicationConsent,publicationConsentVersion,approvedConsentVersion,moderator,redactionApproved,safetyReviewed,approvedArtifactRef}) {
  if(!CASE.test(caseId||''))throw new PublicReviewError('INVALID_CASE');
  if(!Object.hasOwn(STEPS,from)||!STEPS[from].includes(to))throw new PublicReviewError('INVALID_TRANSITION');
  if(to==='WITHDRAWN'||to==='REJECTED')return Object.freeze({caseId,nextStatus:to,mayPublish:false,requiresUnpublish:from==='PUBLIC'});
  if(serviceConsent!==true)throw new PublicReviewError('SERVICE_CONSENT_REQUIRED');
  if(publicationConsent!==true)throw new PublicReviewError('SEPARATE_PUBLICATION_CONSENT_REQUIRED');
  if(!publicationConsentVersion||publicationConsentVersion!==approvedConsentVersion)throw new PublicReviewError('CONSENT_VERSION_MISMATCH');
  if(to==='PUBLIC_APPROVED'||to==='PUBLIC') {
    if(!moderator||moderator.enabled!==true||moderator.mfaVerified!==true||!['OWNER','REVIEWER'].includes(moderator.role)||typeof moderator.subjectId!=='string'||moderator.subjectId.length===0)throw new PublicReviewError('MODERATOR_REQUIRED');
    if(redactionApproved!==true||safetyReviewed!==true)throw new PublicReviewError('MANUAL_REVIEW_REQUIRED');
    if(typeof approvedArtifactRef!=='string'||!/^reviewed:[a-zA-Z0-9_-]{10,100}$/.test(approvedArtifactRef))throw new PublicReviewError('REVIEWED_ARTIFACT_REQUIRED');
  }
  // Intentional no content or public URL: caller must still recheck consent and moderation
  // transactionally at the actual publication boundary.
  return Object.freeze({caseId,nextStatus:to,mayPublish:to==='PUBLIC',requiresUnpublish:false,
    ...(to==='PUBLIC'?{approvedArtifactRef}: {})});
}
function publicListing(record) {
  if(!record||record.status!=='PUBLIC'||record.publicationConsentActive!==true||
      record.safetyReviewed!==true||record.redactionApproved!==true||
      !/^reviewed:[a-zA-Z0-9_-]{10,100}$/.test(record.approvedArtifactRef||''))
      return null;
  if(!CASE.test(record.caseId||''))return null;
  // Identifiers only; no story text, real name, contact, health info or birth details.
  return Object.freeze({caseId:record.caseId,approvedArtifactRef:record.approvedArtifactRef});
}
module.exports={STATES,STEPS,PublicReviewError,reviewPublicTransition,publicListing};

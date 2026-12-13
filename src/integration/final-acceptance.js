'use strict';
// P36 final safety check is advisory, NEVER a release or deployment authorization.
const {dryRunDeploymentGate}=require('../deploy/deployment-dry-run');
const {privacySafetyReview}=require('../privacy/privacy-safety');
async function finalAcceptanceReview({pool,caseId,config,evidence,verifyEvidence,nowMs}={}){
 const [deployment,privacy]=await Promise.all([
  dryRunDeploymentGate({config,evidence,verifyEvidence,nowMs}),
  privacySafetyReview({pool,caseId,now:new Date(nowMs)})
 ]);
 const blockers=[...deployment.reasons,...privacy.reasons];
 if(!deployment.operatorReview)blockers.push('LIVE_DEPLOYMENT_EVIDENCE_REQUIRED');
 // The code does not enable customer messaging even after all test checks.
 blockers.push('HUMAN_GO_LIVE_AUTHORIZATION_REQUIRED');
 return Object.freeze({codeValidationCompleted:true,goLive:false,
  blockers:Object.freeze([...new Set(blockers)]),
  customerDataMoved:false,customerMessagesSent:false});
}
module.exports={finalAcceptanceReview};
'use strict';
// P35: pre-deployment decisions ONLY. No Oracle networking or commands.
const {deploymentPreflight}=require('./preflight');
const {evaluateReleaseEvidence}=require('./release-evidence-gate');
async function dryRunDeploymentGate({config,evidence,verifyEvidence,nowMs}={}){
 const first=deploymentPreflight(config);
 if(!first.ready)return Object.freeze({deploy:false,operatorReview:false,
  reasons:first.failures,customerDataMoved:false,customerMessagesSent:false});
 const review=await evaluateReleaseEvidence({config,evidence,verifyEvidence,nowMs});
 return Object.freeze({deploy:false,operatorReview:review.readyForOperatorReview,
  reasons:review.reasons,customerDataMoved:false,customerMessagesSent:false});
}
module.exports={dryRunDeploymentGate};
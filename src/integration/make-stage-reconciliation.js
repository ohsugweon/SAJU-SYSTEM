'use strict';
// P32: offline ONLY, compare provider evidence before accepting any Make output.
// This adapter never executes Make/Google or transmits customer information.
const {inspectExecution,retryDecision}=require('./make-execution-reader');
const {receiptStatus}=require('./relay-ingress');
async function reconcileMakeStage({makeClient,pool,caseId,stage,executionId,identity}={}){
 const status=await receiptStatus({pool,caseId,stage,identity});
 if(status.recorded)return Object.freeze({action:'NO_RETRY',reason:'RECEIPT_ALREADY_RECORDED',
  notificationSent:false,makeExecuted:false});
 const inspected=await inspectExecution({makeClient,caseId,stage,executionId});
 const decision=retryDecision({receiptRecorded:false,makeResult:inspected,
  providerOutcomeKnown:inspected.verified===true});
 return Object.freeze({action:decision.action,reason:decision.reason,
  notificationSent:false,makeExecuted:false});
}
module.exports={reconcileMakeStage};
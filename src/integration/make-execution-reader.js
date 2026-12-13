'use strict';
// P17: read-only Make execution verification adapter. Never starts/replays scenarios.
// The injected Make client MUST be server-side, authenticated, least-privileged.
const {MAKE,STAGES}=require('./make-bridge');
const {createHash}=require('node:crypto');
const EXEC=/^[0-9a-f]{32}$/;
const CASE=/^SAJU-[0-9]{1,20}$/;
class ExecutionCheckError extends Error {constructor(code){super(code);this.code=code}}
function validateRequest({caseId,stage,executionId}){
 if(!CASE.test(caseId||''))throw new ExecutionCheckError('INVALID_CASE');
 if(!STAGES.includes(stage))throw new ExecutionCheckError('INVALID_STAGE');
 if(typeof executionId!=='string'||!EXEC.test(executionId))throw new ExecutionCheckError('INVALID_EXECUTION_ID');
 return MAKE[stage];
}
function normalizeExecution({caseId,stage,executionId},response){
 if(!response||!response.execution||response.execution.id!==executionId||
    typeof response.execution.status!=='string')throw new ExecutionCheckError('UNVERIFIED_EXECUTION_RESPONSE');
 const status=response.execution.status;
 if(status==='running'||status==='pending')return Object.freeze({verified:false,decision:'WAIT_READ_ONLY',reason:'RUN_IN_PROGRESS'});
 if(status!=='success')return Object.freeze({verified:false,decision:'MANUAL_RECONCILIATION',reason:'EXECUTION_NOT_SUCCESSFUL'});
 // Run success alone is NOT proof of this case's identity. A verified output
 // contract must bind caseId and stage; no raw customer data is copied.
 const output=response.outputs;
 if(!output||typeof output!=='object'||Array.isArray(output)||Object.keys(output).some(k=>!['caseId','stage','evidenceDigest'].includes(k))||
    output.caseId!==caseId||output.stage!==stage||
    typeof output.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(output.evidenceDigest))
  return Object.freeze({verified:false,decision:'MANUAL_RECONCILIATION',reason:'MISSING_CASE_BOUND_OUTPUT'});
 return Object.freeze({verified:true,decision:'RELAY_CAN_SIGN',caseId,stage,executionId,evidenceDigest:output.evidenceDigest});
}
async function inspectExecution({makeClient,caseId,stage,executionId}){
 if(!makeClient||typeof makeClient.getExecution!=='function')throw new ExecutionCheckError('TRUSTED_MAKE_CLIENT_REQUIRED');
 const scenarioId=validateRequest({caseId,stage,executionId});
 let response;
 try{response=await makeClient.getExecution({scenarioId,executionId})}
 catch {return Object.freeze({verified:false,decision:'MANUAL_RECONCILIATION',reason:'MAKE_READ_UNAVAILABLE'})}
 return normalizeExecution({caseId,stage,executionId},response);
}
function retryDecision({receiptRecorded,makeResult,providerOutcomeKnown}){
 if(receiptRecorded===true)return Object.freeze({action:'NO_RETRY',reason:'RECEIPT_ALREADY_RECORDED'});
 if(providerOutcomeKnown!==true)return Object.freeze({action:'RECONCILE_FIRST',reason:'AMBIGUOUS_PROVIDER_OUTCOME'});
 if(makeResult?.verified!==true)return Object.freeze({action:'RECONCILE_FIRST',reason:'MAKE_VERIFICATION_REQUIRED'});
 // Only re-deliver the same evidence to our own relay; never replay Make itself.
 return Object.freeze({action:'REDELIVER_SAME_RECEIPT',reason:'VERIFIED_MAKE_RUN'});
}
function minimalEvidence({caseId,stage,executionId,evidenceDigest}){
 if(!CASE.test(caseId||'')||!STAGES.includes(stage)||!EXEC.test(executionId||'')||
    !/^[0-9a-f]{64}$/.test(evidenceDigest||''))throw new ExecutionCheckError('INVALID_EVIDENCE');
 // Existing P15 schema expects a positive number executionId; this is incompatible
 // with Make's opaque 32-hex IDs. DO NOT issue a relay signature until DB/schema
 // and P15 validators are upgraded for opaque IDs.
 return Object.freeze({readyForP15:false,reason:'EXECUTION_ID_SCHEMA_MISMATCH',
   caseId,stage,executionDigest:createHash('sha256').update(executionId).digest('hex'),evidenceDigest});
}
module.exports={inspectExecution,retryDecision,normalizeExecution,minimalEvidence,ExecutionCheckError};

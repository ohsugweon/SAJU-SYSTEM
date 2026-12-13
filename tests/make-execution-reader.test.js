'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inspectExecution,retryDecision,minimalEvidence}=require('../src/integration/make-execution-reader');
const executionId='a'.repeat(32),caseId='SAJU-100',stage='CALCULATION';
function client({status='success',output=true,throws=false,wrongId=false}={}){
 const calls=[];
 return {calls,async getExecution(args){
  calls.push(args);if(throws)throw Error('NETWORK_PRIVATE');
  return {execution:{id:wrongId?'b'.repeat(32):executionId,status},
   ...(output?{outputs:{caseId,stage,evidenceDigest:'b'.repeat(64)}}:{})};
 }};
}
test('read-only verified Make outcome with exact scenario and case binding',async()=>{
 const c=client();const x=await inspectExecution({makeClient:c,caseId,stage,executionId});
 assert.equal(x.verified,true);assert.equal(x.decision,'RELAY_CAN_SIGN');
 assert.deepEqual(c.calls,[{scenarioId:8882625,executionId}]);
});
test('opaque execution ids are mandatory',async()=>await assert.rejects(inspectExecution({makeClient:client(),caseId,stage,executionId:'12345'}),/INVALID_EXECUTION_ID/));
test('failed Make execution never approved',async()=>assert.equal((await inspectExecution({makeClient:client({status:'error'}),caseId,stage,executionId})).decision,'MANUAL_RECONCILIATION'));
test('pending Make execution is wait only',async()=>assert.equal((await inspectExecution({makeClient:client({status:'running'}),caseId,stage,executionId})).decision,'WAIT_READ_ONLY'));
test('success without case-bound output is not trusted',async()=>assert.equal((await inspectExecution({makeClient:client({output:false}),caseId,stage,executionId})).reason,'MISSING_CASE_BOUND_OUTPUT'));
test('unavailable Make API never triggers rerun',async()=>assert.equal((await inspectExecution({makeClient:client({throws:true}),caseId,stage,executionId})).reason,'MAKE_READ_UNAVAILABLE'));
test('mismatched execution response rejected',async()=>await assert.rejects(inspectExecution({makeClient:client({wrongId:true}),caseId,stage,executionId}),/UNVERIFIED_EXECUTION_RESPONSE/));
test('case id validation blocks call before network',async()=>{const c=client();await assert.rejects(inspectExecution({makeClient:c,caseId:'bad',stage,executionId}),/INVALID_CASE/);assert.equal(c.calls.length,0)});
test('already stored receipt cannot be resent',()=>assert.equal(retryDecision({receiptRecorded:true}).action,'NO_RETRY'));
test('uncertain provider result requires reconciliation',()=>assert.equal(retryDecision({receiptRecorded:false,makeResult:{verified:true},providerOutcomeKnown:false}).action,'RECONCILE_FIRST'));
test('successful read permits only same receipt redelivery',()=>assert.equal(retryDecision({receiptRecorded:false,makeResult:{verified:true},providerOutcomeKnown:true}).action,'REDELIVER_SAME_RECEIPT'));
test('P18 execution ID format supported, pending live provider verification',()=>{
 const x=minimalEvidence({caseId,stage,executionId,evidenceDigest:'b'.repeat(64)});
 assert.equal(x.readyForP15,false);assert.equal(x.reason,'LIVE_MAKE_AUTH_UNCONFIGURED');
 assert.equal(JSON.stringify(x).includes(executionId),false);
});

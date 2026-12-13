'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createReadOnlyRelay}=require('../src/integration/read-only-relay');
const {parse}=require('../src/integration/signed-make-receipt');
const secret=Buffer.alloc(32,19),time=2000000000000,executionId='a'.repeat(32);
const goodResponse={execution:{id:executionId,status:'success'},
 outputs:{caseId:'SAJU-191001',stage:'AI_REVIEW',evidenceDigest:'b'.repeat(64)}};
function setup({auth=true,status='success',output=true,key=true,readFailure=false}={}){
 const calls=[];
 const client={async getExecution(args){calls.push(['getExecution',args]);if(readFailure)throw Error('MAKE_UNAVAILABLE');
   return {...goodResponse,execution:{...goodResponse.execution,status},...(output?{}:{outputs:undefined})}}};
 const relay=createReadOnlyRelay({makeClient:client,
  verifyRelayAuthority:async()=>auth?{verified:true,enabled:true,relayId:'private-relay',scope:'make:execution:read'}:null,
  resolveSigningKey:async()=>{calls.push(['key']);return key?{active:true,keyId:'p19-key-1',relayId:'private-relay',secret}:null},
  clock:()=>time,randomNonce:()=> 'nonce_p19_synthetic_123456789'});
 return {relay,calls};
}
const input={request:{claimedAdmin:true},caseId:'SAJU-191001',stage:'AI_REVIEW',executionId};
test('verified Make read-only response generates P15-compatible signed receipt',async()=>{
 const x=setup(),r=await x.relay(input);
 assert.equal(r.ready,true);assert.equal(r.makeRerunPerformed,false);assert.equal(r.notificationSent,false);
 const verified=parse({secret,raw:r.raw,nowMs:time,timestamp:r.headers['x-saju-timestamp'],
   nonce:r.headers['x-saju-nonce'],signatureHex:r.headers['x-saju-signature']});
 assert.equal(verified.executionId,executionId);
 assert.deepEqual(x.calls[0],[ 'getExecution',{scenarioId:8951412,executionId} ]);
 assert.equal(x.calls.filter(c=>c[0]==='getExecution').length,1);
});
test('untrusted caller cannot reach Make',async()=>{const x=setup({auth:false});await assert.rejects(x.relay(input),/RELAY_UNAUTHORIZED/);assert.equal(x.calls.length,0)});
test('failed Make run cannot produce signature',async()=>{const x=setup({status:'error'}),r=await x.relay(input);assert.equal(r.ready,false);assert.equal(x.calls.some(c=>c[0]==='key'),false)});
test('missing case-bound outputs fails closed',async()=>{const x=setup({output:false}),r=await x.relay(input);assert.equal(r.ready,false);assert.equal(r.reason,'MISSING_CASE_BOUND_OUTPUT')});
test('read-only API outage cannot issue signature',async()=>{const x=setup({readFailure:true}),r=await x.relay(input);assert.equal(r.ready,false);assert.equal(r.reason,'MAKE_READ_UNAVAILABLE')});
test('unavailable secret rejects and never returns raw evidence',async()=>{const x=setup({key:false});await assert.rejects(x.relay(input),/SIGNING_KEY_UNAVAILABLE/)});
test('bad executionId cannot call Make',async()=>{const x=setup();await assert.rejects(x.relay({...input,executionId:'1'}),/INVALID_EXECUTION_ID/);assert.equal(x.calls.length,0)});
test('never include customer private data in receipt',async()=>{const x=setup(),r=await x.relay(input);assert.equal(r.raw.includes('email'),false);assert.equal(r.raw.includes('mobile'),false);assert.equal(r.raw.includes('birth'),false)});
test('must supply real read-only client and verifiers',()=>assert.throws(()=>createReadOnlyRelay({}),/RELAY_DEPENDENCIES_REQUIRED/));

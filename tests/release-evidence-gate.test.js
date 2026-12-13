'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CHECKS,evaluateReleaseEvidence}=require('../src/deploy/release-evidence-gate');
const NOW=2000000000000;
const config={region:'ap-seoul-1',instanceActive:true,costReviewed:true,staticPublicIpVerified:true,
 tlsReady:true,adminMfaReady:true,leastPrivilegeDbUser:true,migrationDryRunPassed:true,
 backupEncrypted:true,restoreTestPassed:true,secretsExternal:true,crossBorderLegalReview:true,
 operatorApproved:true,databaseExposedToInternet:false,databaseHost:'127.0.0.1',
 productionAutoSendEnabled:false};
const evidence=()=>CHECKS.map(check=>({check,ref:'vault://synthetic/'+check,
 digest:'a'.repeat(64),observedAtMs:NOW-1000,passed:true}));
const verifyEvidence=async ({check,ref,digest})=>({verified:true,sourceAuthenticated:true,
 environment:'production',check,ref,digest});
test('empty attestation set is denied, no release actions',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:[],verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);assert.equal(r.releaseApproved,false);
 assert.equal(r.customerDataMoved,false);assert.equal(r.customerMessagesSent,false);
 assert.equal(r.reasons.filter(x=>x.startsWith('MISSING_')).length,CHECKS.length);
});
test('synthetic fully verified adapter only produces operator-review eligibility, never automatic deployment',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:evidence(),verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,true);assert.equal(r.releaseApproved,false);
 assert.equal(r.deployExecuted,false);assert.equal(r.checks.length,CHECKS.length);
});
test('user supplied passed=true cannot override rejected verifier',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:evidence(),
  verifyEvidence:async()=>({verified:false}),nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
 assert.equal(r.reasons.filter(x=>x.startsWith('UNVERIFIED_')).length,CHECKS.length);
});
test('preflight blocks even if all proof records are verified',async()=>{
 const r=await evaluateReleaseEvidence({config:{...config,productionAutoSendEnabled:true},
  evidence:evidence(),verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);assert(r.reasons.includes('PREFLIGHT_AUTOSEND_NOT_DISABLED'));
});
test('stale attestation rejected',async()=>{
 const items=evidence();items[0].observedAtMs=NOW-86400001;
 const r=await evaluateReleaseEvidence({config,evidence:items,verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
 assert(r.reasons.includes('MISSING_OCI_INVENTORY'));
});
test('duplicate check is not accepted as a clean set',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:[...evidence(),evidence()[0]],verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
 assert(r.reasons.includes('MALFORMED_DUPLICATE_OR_STALE_EVIDENCE'));
});
test('verifier cannot substitute another digest/ref/environment',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:evidence(),verifyEvidence:async({check,ref})=>({
  check,ref,digest:'b'.repeat(64),environment:'test',verified:true,sourceAuthenticated:true
 }),nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
});
test('missing verifier dependency rejects evaluation',async()=>await assert.rejects(
 evaluateReleaseEvidence({config,evidence:evidence(),nowMs:NOW}),/TRUSTED_VERIFIER_REQUIRED/));
test('failed verifier does not leak error or private source details',async()=>{
 const r=await evaluateReleaseEvidence({config,evidence:evidence(),
  verifyEvidence:async()=>{throw Error('PRIVATE_KEY_SUPER_SECRET')},nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
 assert.equal(JSON.stringify(r).includes('PRIVATE_KEY_SUPER_SECRET'),false);
});

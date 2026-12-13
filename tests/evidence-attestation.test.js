'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {canonicalEvidence,createEvidenceAttestationVerifier}=require('../src/security/evidence-attestation');
const {CHECKS,evaluateReleaseEvidence}=require('../src/deploy/release-evidence-gate');
const NOW=2000000000000;
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const anchor=()=>new Map([['synthetic-issuer',{publicKey,checks:[...CHECKS]}]]);
const specimen=(check='identity_mfa',overrides={})=>{
 const body={version:1,issuerId:'synthetic-issuer',check,
   ref:'evidence://synthetic/'+check,digest:'a'.repeat(64),
   observedAtMs:NOW-1000,expiresAtMs:NOW+60000,environment:'production',
   verified:true,...overrides};
 return {body,signature:sign(null,Buffer.from(canonicalEvidence(body)),privateKey).toString('base64url')};
};
const make=(obj=specimen(),anchors=anchor())=>createEvidenceAttestationVerifier({
 loadAttestation:async()=>obj,trustAnchors:anchors,clock:()=>NOW
});
const q=(s=specimen())=>({check:s.body.check,ref:s.body.ref,digest:s.body.digest,observedAtMs:s.body.observedAtMs});
const config={region:'ap-seoul-1',instanceActive:true,costReviewed:true,staticPublicIpVerified:true,
 tlsReady:true,adminMfaReady:true,leastPrivilegeDbUser:true,migrationDryRunPassed:true,
 backupEncrypted:true,restoreTestPassed:true,secretsExternal:true,crossBorderLegalReview:true,
 operatorApproved:true,databaseExposedToInternet:false,databaseHost:'127.0.0.1',productionAutoSendEnabled:false};
test('synthetic pinned Ed25519 issuer verifies exact evidence record',async()=>{
 const s=specimen(),r=await make(s)(q(s));assert.equal(r.verified,true);assert.equal(r.sourceAuthenticated,true);
});
test('bare user-supplied passed or verified flags never authenticate',async()=>{
 const r=await make({verified:true,body:specimen().body})(q());assert.equal(r.verified,false);
});
test('tampered body fails after the signature was created',async()=>{
 const s=specimen();s.body.digest='b'.repeat(64);
 assert.equal((await make(s)(q(s))).verified,false);
});
test('attacker-signed evidence with unpinned key is rejected',async()=>{
 const s=specimen();const attacker=generateKeyPairSync('ed25519');
 s.signature=sign(null,Buffer.from(canonicalEvidence(s.body)),attacker.privateKey).toString('base64url');
 assert.equal((await make(s)(q(s))).verified,false);
});
test('cross-check re-use of trusted signature rejected',async()=>{
 const s=specimen();assert.equal((await make(s)({...q(s),check:'network_tls_mtls'})).verified,false);
});
test('issuer only allowed to attest listed checks',async()=>{
 const s=specimen();const pins=new Map([['synthetic-issuer',{publicKey,checks:['postgres_private']}]]);
 assert.equal((await make(s,pins)(q(s))).verified,false);
});
test('expired signed certificate-like record rejected',async()=>{
 const s=specimen('identity_mfa',{expiresAtMs:NOW-1});
 assert.equal((await make(s)(q(s))).verified,false);
});
test('wrong environment is not a release attestation',async()=>{
 const s=specimen('identity_mfa',{environment:'development'});
 assert.equal((await make(s)(q(s))).verified,false);
});
test('stale signed statement rejected independently of P21',async()=>{
 const s=specimen('identity_mfa',{observedAtMs:NOW-2*60*60*1000});
 assert.equal((await make(s)(q(s))).verified,false);
});
test('key could not be substituted through input data',async()=>{
 assert.throws(()=>createEvidenceAttestationVerifier({
  loadAttestation:async()=>specimen(),trustAnchors:new Map([['synthetic-issuer',{publicKey:privateKey,checks:[...CHECKS]}]])
 }),/INVALID_TRUST_ANCHOR/);
});
test('full P21 gate stays non-deploying with signed synthetic attestations',async()=>{
 const e=CHECKS.map(check=>specimen(check));
 const store=new Map(e.map(s=>[s.body.ref,s]));
 const verifyEvidence=createEvidenceAttestationVerifier({trustAnchors:anchor(),
  loadAttestation:async ref=>store.get(ref),clock:()=>NOW});
 const r=await evaluateReleaseEvidence({config,evidence:e.map(s=>({
  check:s.body.check,ref:s.body.ref,digest:s.body.digest,observedAtMs:s.body.observedAtMs
 })),verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,true);
 assert.equal(r.releaseApproved,false);assert.equal(r.deployExecuted,false);
 assert.equal(r.customerMessagesSent,false);
});
test('forged or missing one check blocks the P21 operator-review gate',async()=>{
 const e=CHECKS.map(check=>specimen(check));
 const store=new Map(e.map(s=>[s.body.ref,s]));
 const x=store.get('evidence://synthetic/make_readonly_contract');
 x.signature='a'.repeat(86);
 const verifyEvidence=createEvidenceAttestationVerifier({trustAnchors:anchor(),
  loadAttestation:async ref=>store.get(ref),clock:()=>NOW});
 const r=await evaluateReleaseEvidence({config,evidence:e.map(s=>({
  check:s.body.check,ref:s.body.ref,digest:s.body.digest,observedAtMs:s.body.observedAtMs
 })),verifyEvidence,nowMs:NOW});
 assert.equal(r.readyForOperatorReview,false);
 assert(r.reasons.includes('UNVERIFIED_MAKE_READONLY_CONTRACT'));
});

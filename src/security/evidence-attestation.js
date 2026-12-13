'use strict';
// P27: attestation signature verifier for the P21 NON-DEPLOYING release gate.
// Trust anchors, attestation store and observed facts must be obtained out-of-band.
// Ed25519 signatures prove issuer identity, NOT that its assertions reflect reality.
const {verify,KeyObject}=require('node:crypto');
const CHECKS=new Set(require('../deploy/release-evidence-gate').CHECKS);
const REF=/^[A-Za-z0-9:_./-]{8,180}$/;
const SHA=/^[0-9a-f]{64}$/;
const ID=/^[A-Za-z0-9_-]{3,64}$/;
const FIELDS=['version','issuerId','check','ref','digest','observedAtMs',
 'expiresAtMs','environment','verified'];
const HOUR=60*60*1000;
function canonicalEvidence(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||
   Object.keys(body).length!==FIELDS.length||
   Object.keys(body).some(key=>!FIELDS.includes(key)))throw Error('INVALID_ATTESTATION_BODY');
 return JSON.stringify(FIELDS.map(key=>body[key]));
}
function createEvidenceAttestationVerifier({
 loadAttestation,trustAnchors,clock=()=>Date.now(),maxAgeMs=HOUR
}={}){
 if(typeof loadAttestation!=='function'||!(trustAnchors instanceof Map)||
    !trustAnchors.size||typeof clock!=='function'||
    !Number.isSafeInteger(maxAgeMs)||maxAgeMs<1000||maxAgeMs>24*HOUR)
  throw Error('EVIDENCE_DEPENDENCIES_REQUIRED');
 // Server operator must provision these anchors from protected configuration,
 // never select or import keys supplied by the HTTP request.
 const pins=new Map();
 for(const [issuerId,entry] of trustAnchors){
  if(!ID.test(issuerId)||!entry||!(entry.publicKey instanceof KeyObject)||
    entry.publicKey.type!=='public'||entry.publicKey.asymmetricKeyType!=='ed25519'||
    !Array.isArray(entry.checks)||entry.checks.length===0||
    entry.checks.some(c=>!CHECKS.has(c)))throw Error('INVALID_TRUST_ANCHOR');
  pins.set(issuerId,{publicKey:entry.publicKey,checks:new Set(entry.checks)});
 }
 return async function verifyEvidence({check,ref,digest,observedAtMs}={}){
  const deny=Object.freeze({verified:false,sourceAuthenticated:false});
  if(!CHECKS.has(check)||!REF.test(ref||'')||!SHA.test(digest||'')||
     !Number.isSafeInteger(observedAtMs))return deny;
  let signed;
  try{signed=await loadAttestation(ref)}catch{return deny}
  if(!signed||Object.keys(signed).sort().join('|')!=='body|signature')return deny;
  const body=signed.body;
  let bytes;
  try{bytes=Buffer.from(canonicalEvidence(body),'utf8')}catch{return deny}
  const pin=pins.get(body.issuerId);
  const now=clock();
  if(!pin||!pin.checks.has(check)||body.version!==1||
     body.check!==check||body.ref!==ref||body.digest!==digest||
     body.observedAtMs!==observedAtMs||body.environment!=='production'||
     body.verified!==true||!ID.test(body.issuerId||'')||
     !Number.isSafeInteger(body.expiresAtMs)||body.expiresAtMs<=now||
     !Number.isSafeInteger(now)||now<observedAtMs||now-observedAtMs>maxAgeMs)
    return deny;
  if(typeof signed.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signed.signature))
    return deny;
  let accepted=false;
  try{accepted=verify(null,bytes,pin.publicKey,Buffer.from(signed.signature,'base64url'))}
  catch{return deny}
  if(!accepted)return deny;
  // No private assertion data and no signing keys leave the verifier.
  return Object.freeze({verified:true,sourceAuthenticated:true,environment:'production',
   check,ref,digest});
 };
}
module.exports={createEvidenceAttestationVerifier,canonicalEvidence};

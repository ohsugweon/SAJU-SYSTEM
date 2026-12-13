'use strict';
// P19 local relay builder; no network listener, no Make execution/replay, no customer sends.
// Only server-injected, authenticated READ client and key vault may be used.
const {randomBytes}=require('node:crypto');
const {inspectExecution}=require('./make-execution-reader');
const {MAKE}=require('./make-bridge');
const {signature}=require('./signed-make-receipt');
const ID=/^[a-zA-Z0-9_-]{3,64}$/;
class RelayBuildError extends Error {constructor(code){super(code);this.code=code}}
function createReadOnlyRelay({makeClient,resolveSigningKey,verifyRelayAuthority,clock=()=>Date.now(),randomNonce=()=>randomBytes(24).toString('base64url')}){
 if(!makeClient||typeof makeClient.getExecution!=='function'||
    typeof resolveSigningKey!=='function'||typeof verifyRelayAuthority!=='function'||
    typeof clock!=='function'||typeof randomNonce!=='function')
   throw Error('RELAY_DEPENDENCIES_REQUIRED');
 return async function buildReceipt({request,caseId,stage,executionId}){
  // Authorization must come from server-validated credentials, never from request flags.
  const principal=await verifyRelayAuthority(request);
  if(!principal||principal.verified!==true||principal.enabled!==true||
     principal.scope!=='make:execution:read'||!ID.test(principal.relayId||''))
    throw new RelayBuildError('RELAY_UNAUTHORIZED');
  const examined=await inspectExecution({makeClient,caseId,stage,executionId});
  if(examined.verified!==true||examined.decision!=='RELAY_CAN_SIGN')
    return Object.freeze({ready:false,decision:examined.decision,reason:examined.reason,
      makeRerunPerformed:false,notificationSent:false});
  const resolved=await resolveSigningKey({relayId:principal.relayId,scope:'make:receipt:sign'});
  if(!resolved||resolved.active!==true||resolved.relayId!==principal.relayId||
     !ID.test(resolved.keyId||'')||!Buffer.isBuffer(resolved.secret)||
     resolved.secret.length<32)throw new RelayBuildError('SIGNING_KEY_UNAVAILABLE');
  const timestamp=String(clock());
  if(!/^[0-9]{13}$/.test(timestamp))throw new RelayBuildError('INVALID_CLOCK');
  const nonce=randomNonce();
  if(typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))
    throw new RelayBuildError('INVALID_NONCE_SOURCE');
  const raw=JSON.stringify({caseId:examined.caseId,stage:examined.stage,scenarioId:MAKE[examined.stage],
    executionId:examined.executionId,evidenceDigest:examined.evidenceDigest,success:true});
  const signatureHex=signature({secret:resolved.secret,raw,timestamp,nonce});
  // Ready to hand off internally; no HTTP, email, SMS or Make scenario calls.
  return Object.freeze({ready:true,decision:'SIGNED_INTERNAL_RECEIPT',raw,
    headers:Object.freeze({'content-type':'application/json','x-saju-key-id':resolved.keyId,
     'x-saju-nonce':nonce,'x-saju-timestamp':timestamp,'x-saju-signature':signatureHex}),
    makeRerunPerformed:false,notificationSent:false});
 };
}
module.exports={createReadOnlyRelay,RelayBuildError};

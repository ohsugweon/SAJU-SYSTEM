'use strict';
// P30 offline OIDC ID Token signature verifier: no JWKS fetching, no network.
// Pinned, server-provisioned RSA public keys ONLY; no token key URL/kid fallback.
// External authorization-code + PKCE flow must validate state/nonce independently.
const {createPublicKey,verify:cryptoVerify}=require('node:crypto');
const ID=/^[-_A-Za-z0-9]{1,128}$/;
const B64=/^[A-Za-z0-9_-]+$/;
class OidcError extends Error{constructor(code){super(code);this.code=code}}
function decode(segment,max=8192){
 if(typeof segment!=='string'||segment.length>max||!B64.test(segment))
  throw new OidcError('INVALID_TOKEN_ENCODING');
 const b=Buffer.from(segment,'base64url');
 if(b.toString('base64url')!==segment)throw new OidcError('INVALID_TOKEN_ENCODING');
 try{const x=JSON.parse(b.toString('utf8'));if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x}
 catch{throw new OidcError('INVALID_TOKEN_JSON')}
}
function createPinnedOidcVerifier({issuer,audience,keys,clock=()=>Date.now(),clockSkewSec=60}={}){
 if(typeof issuer!=='string'||!/^https:\/\/[^?#]+\/?$/.test(issuer)||!issuer.includes('.')||
    typeof audience!=='string'||audience.length<3||audience.length>256||
    !(keys instanceof Map)||keys.size===0||keys.size>8||typeof clock!=='function'||
    !Number.isInteger(clockSkewSec)||clockSkewSec<0||clockSkewSec>120)
  throw new OidcError('PINNED_OIDC_CONFIG_REQUIRED');
 const pinned=new Map();
 for(const [kid,jwk] of keys){
  if(typeof kid!=='string'||!ID.test(kid)||!jwk||jwk.kty!=='RSA'||jwk.alg!=='RS256'||
     jwk.use!=='sig'||typeof jwk.n!=='string'||typeof jwk.e!=='string'||jwk.d!==undefined)
   throw new OidcError('INVALID_PINNED_JWK');
  let publicKey;
  try{publicKey=createPublicKey({key:jwk,format:'jwk'})}catch{throw new OidcError('INVALID_PINNED_JWK')}
  if(publicKey.asymmetricKeyType!=='rsa'||publicKey.asymmetricKeyDetails?.modulusLength<2048)
   throw new OidcError('WEAK_PINNED_KEY');
  pinned.set(kid,publicKey);
 }
 return function verifyIdToken({idToken,expectedNonce}={}){
  if(typeof idToken!=='string'||idToken.length>16384||typeof expectedNonce!=='string'||
     !/^[A-Za-z0-9_-]{24,128}$/.test(expectedNonce))
   throw new OidcError('INVALID_OIDC_INPUT');
  const parts=idToken.split('.');
  if(parts.length!==3||!B64.test(parts[2]||'')||parts[2].length>1024)
   throw new OidcError('INVALID_JWT');
  const head=decode(parts[0],2048),payload=decode(parts[1],8192);
  if(head.alg!=='RS256'||head.typ!=='JWT'||typeof head.kid!=='string'||
     !pinned.has(head.kid)||Object.keys(head).some(k=>!['alg','typ','kid'].includes(k)))
   throw new OidcError('UNTRUSTED_ALGORITHM_OR_KEY');
  if(!cryptoVerify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),
    pinned.get(head.kid),Buffer.from(parts[2],'base64url')))
   throw new OidcError('INVALID_TOKEN_SIGNATURE');
  const seconds=Math.floor(clock()/1000);
  const audOk=payload.aud===audience||
   (Array.isArray(payload.aud)&&payload.aud.includes(audience)&&payload.azp===audience);
  if(payload.iss!==issuer||audOk!==true||payload.nonce!==expectedNonce||
     typeof payload.sub!=='string'||!ID.test(payload.sub)||
     !Number.isSafeInteger(payload.iat)||!Number.isSafeInteger(payload.exp)||
     !Number.isSafeInteger(payload.auth_time)||payload.exp<=seconds-clockSkewSec||
     payload.iat>seconds+clockSkewSec||payload.auth_time>seconds+clockSkewSec||
     payload.auth_time>payload.iat||seconds-payload.auth_time>300||
     payload.exp<=payload.iat)
   throw new OidcError('INVALID_TOKEN_CLAIMS');
  // Only an authenticated multi-factor method acceptable to this app.
  if(!Array.isArray(payload.amr)||!payload.amr.includes('mfa')||
     payload.amr.some(s=>typeof s!=='string'))
   throw new OidcError('MFA_NOT_PROVEN');
  return Object.freeze({verified:true,enabled:true,mfaVerified:true,
   subjectId:payload.sub,authTimeMs:payload.auth_time*1000});
 };
}
module.exports={createPinnedOidcVerifier,OidcError};

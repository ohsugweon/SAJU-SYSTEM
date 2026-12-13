'use strict';
// P28: compose P11 session management with server-side LIVE authority state.
// No IdP, database connector, login listener or production credentials are bundled.
// "verifyIdpProof" MUST cryptographically verify issuer, audience, nonce, expiry and MFA.
const {createSessionManager}=require('./session-manager');
const ROLES=new Set(['OWNER','REVIEWER','OPERATOR','AUDITOR']);
const SUBJECT=/^[-_A-Za-z0-9]{1,128}$/;
class AuthorityError extends Error{constructor(code){super(code);this.code=code}}
function validAuthority(a){
 return a&&a.sourceAuthenticated===true&&a.enabled===true&&
  SUBJECT.test(a.subjectId||'')&&ROLES.has(a.role)&&
  Number.isSafeInteger(a.sessionNotBeforeMs)&&a.sessionNotBeforeMs>=0;
}
function createAuthorityBoundSession({
 store,verifyIdpProof,readAuthority,clock=()=>Date.now(),ttlMs
}={}){
 if(typeof verifyIdpProof!=='function'||typeof readAuthority!=='function'||
    typeof clock!=='function')throw new AuthorityError('TRUSTED_IDP_AND_DIRECTORY_REQUIRED');
 const manager=createSessionManager({store,clock,ttlMs,
  authenticateWithProvider:async proof=>{
   // Never infer identity, MFA, role or enabled state from HTTP headers or proof body.
   let id;
   try{id=await verifyIdpProof(proof)}catch{throw new AuthorityError('IDP_VERIFICATION_FAILED')}
   const now=clock();
   if(!id||id.verified!==true||id.mfaVerified!==true||
      !SUBJECT.test(id.subjectId||'')||!Number.isSafeInteger(id.authTimeMs)||
      id.authTimeMs>now||now-id.authTimeMs>300000)
    throw new AuthorityError('IDP_VERIFICATION_FAILED');
   let authority;
   try{authority=await readAuthority(id.subjectId)}catch{throw new AuthorityError('AUTHORITY_UNAVAILABLE')}
   if(!validAuthority(authority)||authority.subjectId!==id.subjectId||
      id.authTimeMs<authority.sessionNotBeforeMs)
    throw new AuthorityError('AUTHORITY_DENIED');
   // Role is assigned only by authoritative server-side directory, never by IdP claims.
   return Object.freeze({verified:true,subjectId:id.subjectId,enabled:true,
    mfaVerified:true,role:authority.role,authTimeMs:id.authTimeMs});
  }
 });
 async function current(req){
  const verified=await manager.verifySession(req);
  if(!verified)return null;
  let authority;
  try{authority=await readAuthority(verified.subjectId)}catch{return null}
  if(!validAuthority(authority)||authority.subjectId!==verified.subjectId||
     authority.role!==verified.role||
     verified.authTimeMs<authority.sessionNotBeforeMs){
   // Best effort revocation; denying this request does not rely on deletion succeeding.
   try{await manager.revoke(req)}catch{}
   return null;
  }
  return verified;
 }
 async function checkCsrf(req,verified){
  const actor=await current(req);
  if(!actor||!verified||actor.subjectId!==verified.subjectId||
     actor.role!==verified.role||actor.authTimeMs!==verified.authTimeMs)
    return false;
  return manager.checkCsrf(req,verified);
 }
 return Object.freeze({issue:manager.issue,verifySession:current,checkCsrf,
  revoke:manager.revoke,cookieName:manager.cookieName});
}
module.exports={createAuthorityBoundSession,AuthorityError};

'use strict';
// P11 session adapter. No IdP or HTTP listener. Never persist plaintext session/CSRF tokens.
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const COOKIE='__Host-saju_admin';
const ROLES=new Set(['OWNER','REVIEWER','OPERATOR','AUDITOR']);
const hexHash=v=>createHash('sha256').update(v).digest('hex');
class SessionError extends Error{constructor(code){super(code);this.code=code}}
function parseCookie(raw){
 if(typeof raw!=='string'||raw.length>8192)return null;
 let found=null;
 for(const part of raw.split(';')){
  const trimmed=part.trim();
  if(!trimmed.startsWith(COOKIE+'='))continue;
  if(found!==null)return null; // Duplicate or cookie fixation.
  const token=trimmed.slice(COOKIE.length+1);
  if(!/^[a-f0-9]{64}$/.test(token))return null;
  found=token;
 }
 return found;
}
function constantEqual(hexA,hexB){
 if(!/^[a-f0-9]{64}$/.test(hexA||'')||!/^[a-f0-9]{64}$/.test(hexB||''))return false;
 return timingSafeEqual(Buffer.from(hexA,'hex'),Buffer.from(hexB,'hex'));
}
function createSessionManager({store,authenticateWithProvider,clock=()=>Date.now(),ttlMs=30*60*1000}){
 if(!store||typeof store.put!=='function'||typeof store.get!=='function'||typeof store.del!=='function'||
    typeof authenticateWithProvider!=='function'||typeof clock!=='function'||
    !Number.isSafeInteger(ttlMs)||ttlMs<60000||ttlMs>8*60*60*1000)throw Error('SESSION_DEPENDENCIES_REQUIRED');
 async function issue(proof){
  // Only the real IdP adapter can prove possession of login credentials and a completed MFA.
  const id=await authenticateWithProvider(proof);
  const issuedAt=clock();
  if(!id||id.verified!==true||id.enabled!==true||id.mfaVerified!==true||
     typeof id.subjectId!=='string'||!/^[-_a-zA-Z0-9]{1,128}$/.test(id.subjectId)||
     !ROLES.has(id.role)||!Number.isSafeInteger(id.authTimeMs)||
     id.authTimeMs>issuedAt||issuedAt-id.authTimeMs>300000)throw new SessionError('IDENTITY_NOT_VERIFIED');
  const raw=randomBytes(32).toString('hex');
  const csrf=randomBytes(32).toString('hex');
  const expiresAtMs=issuedAt+ttlMs;
  const record=Object.freeze({subjectId:id.subjectId,role:id.role,enabled:true,mfaVerified:true,
   verified:true,authTimeMs:id.authTimeMs,expiresAtMs,csrfHash:hexHash(csrf)});
  await store.put(hexHash(raw),record,expiresAtMs);
  return Object.freeze({cookie:COOKIE+'='+raw+'; Path=/; HttpOnly; Secure; SameSite=Strict',
    csrfToken:csrf,expiresAtMs}); // caller sends csrf over authenticated same-origin response; never logs it.
 }
 async function lookup(req){
  const raw=parseCookie(req?.headers?.cookie);
  if(!raw)return null;
  const record=await store.get(hexHash(raw));
  if(!record||record.verified!==true||record.enabled!==true||record.mfaVerified!==true||
     !ROLES.has(record.role)||typeof record.subjectId!=='string'||
     !Number.isSafeInteger(record.expiresAtMs)||clock()>=record.expiresAtMs||
     !Number.isSafeInteger(record.authTimeMs)||clock()<record.authTimeMs)return null;
  // never supply csrfHash to request-scoped authorization layer
  return Object.freeze({verified:true,enabled:true,subjectId:record.subjectId,role:record.role,
    mfaVerified:true,authTimeMs:record.authTimeMs,expiresAtMs:record.expiresAtMs});
 }
 async function verifySession(req){return lookup(req)}
 async function checkCsrf(req,verified){
  const raw=parseCookie(req?.headers?.cookie);
  const token=req?.headers?.['x-csrf-token'];
  if(!raw||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||!verified)return false;
  const record=await store.get(hexHash(raw));
  if(!record||record.subjectId!==verified.subjectId||clock()>=record.expiresAtMs||
    record.enabled!==true||record.verified!==true||record.mfaVerified!==true)return false;
  return constantEqual(record.csrfHash,hexHash(token));
 }
 async function revoke(req){
  const raw=parseCookie(req?.headers?.cookie);
  if(!raw)return false;
  await store.del(hexHash(raw));
  return true;
 }
 return Object.freeze({issue,verifySession,checkCsrf,revoke,cookieName:COOKIE});
}
module.exports={createSessionManager,SessionError,parseCookie};

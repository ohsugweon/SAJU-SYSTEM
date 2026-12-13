'use strict';
// P9 server-boundary adapter: no IdP keys, sessions or credentials in this repository.
// verifySession must cryptographically validate a secure server-side session.
const {authorize,ACTIONS}=require('../admin/policy');
const SAFE_METHODS=new Set(['GET','HEAD']);
class SecurityBoundaryError extends Error {
 constructor(code,status=403){super(code);this.code=code;this.status=status}
}
function exactOrigin(origin,allowed) {
 if(typeof origin!=='string'||!Array.isArray(allowed)||!allowed.length)return false;
 try {
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return false;
  return allowed.includes(url.origin) && origin===url.origin;
 }catch{return false}
}
function createSecurityBoundary({verifySession,checkCsrf,allowedOrigins,clock=()=>Date.now()}) {
 if(typeof verifySession!=='function'||typeof checkCsrf!=='function'||!Array.isArray(allowedOrigins)||allowedOrigins.length===0)
  throw Error('SECURITY_DEPENDENCIES_REQUIRED');
 return async function authorizeRequest(request,{action=ACTIONS.CASE_LIST,mutation=false}={}){
  if(!request||typeof request.method!=='string')throw new SecurityBoundaryError('INVALID_REQUEST',400);
  const method=request.method.toUpperCase();
  if(mutation===true && SAFE_METHODS.has(method))throw new SecurityBoundaryError('METHOD_NOT_MUTATING',405);
  if(mutation!==true && !SAFE_METHODS.has(method))throw new SecurityBoundaryError('METHOD_NOT_READ_ONLY',405);
  const verified=await verifySession(request); // MUST return trusted, verified claims from an IdP or server store.
  const now=clock();
  if(!verified||verified.verified!==true||typeof verified.subjectId!=='string'||!verified.subjectId||
     verified.enabled!==true||typeof verified.expiresAtMs!=='number'||now>=verified.expiresAtMs||
     typeof verified.authTimeMs!=='number'||now<verified.authTimeMs)
   throw new SecurityBoundaryError('UNAUTHENTICATED',401);
  // Server-verified MFA evidence, never from arbitrary user HTTP headers.
  const actor={
   subjectId:verified.subjectId,enabled:true,role:verified.role,
   mfaVerified:verified.mfaVerified===true,
   authAgeSeconds:(now-verified.authTimeMs)/1000
  };
  if(!authorize(actor,action,{requireMfa:true,requireFreshAuth:mutation===true}))
   throw new SecurityBoundaryError('FORBIDDEN');
  if(mutation===true){
   const origin=request.headers?.origin;
   if(!exactOrigin(origin,allowedOrigins))throw new SecurityBoundaryError('ORIGIN_REJECTED');
   // Require actual server-side double-submit/session-bound token verification.
   if(await checkCsrf(request,verified)!==true)throw new SecurityBoundaryError('CSRF_REJECTED');
  }
  return Object.freeze(actor);
 };
}
module.exports={createSecurityBoundary,SecurityBoundaryError,exactOrigin};

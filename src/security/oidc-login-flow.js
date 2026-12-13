'use strict';
// P30 authorization-code callback orchestration without a socket.
// start() returns transient state, nonce and PKCE verifier to trusted caller.
// Caller MUST bind state to a browser using secure same-site/CSRF protection;
// never accept state/nonce/verifier from untrusted callback input.
const {randomBytes,createHash}=require('node:crypto');
const CODE=/^[A-Za-z0-9._~-]{8,512}$/;
const hex=v=>createHash('sha256').update(v).digest('hex');
class LoginFlowError extends Error{constructor(code){super(code);this.code=code}}
function createOidcLoginFlow({stateStore,exchangeAuthorizationCode,verifyIdToken,session,clock=()=>Date.now()}={}){
 if(!stateStore||typeof stateStore.put!=='function'||typeof stateStore.take!=='function'||
   typeof exchangeAuthorizationCode!=='function'||typeof verifyIdToken!=='function'||
   !session||typeof session.issue!=='function'||typeof session.revoke!=='function'||
   typeof clock!=='function')
  throw new LoginFlowError('OIDC_LOGIN_DEPENDENCIES_REQUIRED');
 async function start({browserBinding}={}){
  if(typeof browserBinding!=='string'||!CODE.test(browserBinding))throw new LoginFlowError('BROWSER_BINDING_REQUIRED');
  const state=randomBytes(32).toString('base64url'),nonce=randomBytes(32).toString('base64url');
  const codeVerifier=randomBytes(32).toString('base64url');
  await stateStore.put(hex(state),Object.freeze({nonce,codeVerifier,
   browserHash:hex(browserBinding),expiresAtMs:clock()+300000}));
  return Object.freeze({state,nonce,codeChallenge:createHash('sha256').update(codeVerifier).digest('base64url'),
   codeChallengeMethod:'S256'});
 }
 async function callback({state,code,browserBinding}={}){
  if(typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)||
     typeof code!=='string'||!CODE.test(code)||
     typeof browserBinding!=='string'||!CODE.test(browserBinding))
   throw new LoginFlowError('INVALID_CALLBACK');
  // take() must be ATOMIC single-consumption across workers/instances.
  const transient=await stateStore.take(hex(state));
  if(!transient||transient.expiresAtMs<=clock()||
     transient.browserHash!==hex(browserBinding))
   throw new LoginFlowError('STATE_EXPIRED_OR_REPLAYED');
  let token;
  try{token=await exchangeAuthorizationCode({code,codeVerifier:transient.codeVerifier})}
  catch{throw new LoginFlowError('CODE_EXCHANGE_FAILED')}
  const claims=verifyIdToken({idToken:token?.id_token,expectedNonce:transient.nonce});
  // P28/P29 session.issue() independently checks directory role and MFA.
  const ticket=await session.issue(claims);
  return Object.freeze({cookie:ticket.cookie,csrfToken:ticket.csrfToken,
   expiresAtMs:ticket.expiresAtMs,redirectPath:'/api/admin/summary'});
 }
 async function logout({request}={}){
  if(!request||!request.headers)throw new LoginFlowError('INVALID_LOGOUT');
  const revoked=await session.revoke(request);
  return Object.freeze({revoked,clearCookie:'__Host-saju_admin=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict',
    notificationSent:false});
 }
 return Object.freeze({start,callback,logout});
}
module.exports={createOidcLoginFlow,LoginFlowError};

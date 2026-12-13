'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {generateKeyPairSync,sign,randomBytes,createHash}=require('node:crypto');
const {createPinnedOidcVerifier}=require('../src/security/pinned-oidc');
const {createOidcLoginFlow}=require('../src/security/oidc-login-flow');
const {createAuthorityBoundSession}=require('../src/security/authority-session');
const NOW=2000000000000,sec=Math.floor(NOW/1000);
const issuer='https://idp.example.test',audience='saju-admin-client';
const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const kid='p30-trusted-rsa';
const jwk={...keys.publicKey.export({format:'jwk'}),kid,alg:'RS256',use:'sig'};
const verifyIdToken=createPinnedOidcVerifier({
 issuer,audience,keys:new Map([[kid,jwk]]),clock:()=>NOW});
function token(nonce,overrides={},key=keys.privateKey,header={}){
 const head={alg:'RS256',typ:'JWT',kid,...header};
 const payload={iss:issuer,aud:audience,sub:'synthetic-owner',nonce,
  iat:sec-30,exp:sec+300,auth_time:sec-60,amr:['pwd','mfa'],...overrides};
 const one=Buffer.from(JSON.stringify(head)).toString('base64url');
 const two=Buffer.from(JSON.stringify(payload)).toString('base64url');
 return one+'.'+two+'.'+sign('RSA-SHA256',Buffer.from(one+'.'+two),key).toString('base64url');
}
const nonce='n'.repeat(43);
test('P30 signed pinned RS256 token verifies MFA, issuer, audience, nonce and fresh auth',()=>{
 const result=verifyIdToken({idToken:token(nonce),expectedNonce:nonce});
 assert.equal(result.subjectId,'synthetic-owner');assert.equal(result.mfaVerified,true);
 assert.equal(result.authTimeMs,(sec-60)*1000);
 assert.equal(result.role,undefined);
});
test('untrusted signing key cannot authenticate a forged token',()=>{
 const forged=generateKeyPairSync('rsa',{modulusLength:2048});
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{},forged.privateKey),expectedNonce:nonce}),/INVALID_TOKEN_SIGNATURE/);
});
test('unsigned and algorithm substitution are rejected',()=>{
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{},keys.privateKey,{alg:'none'}),expectedNonce:nonce}),/UNTRUSTED_ALGORITHM_OR_KEY/);
});
test('issuer spoof and wrong audience cannot authenticate',()=>{
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{iss:'https://evil.test'}),expectedNonce:nonce}),/INVALID_TOKEN_CLAIMS/);
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{aud:'wrong-client'}),expectedNonce:nonce}),/INVALID_TOKEN_CLAIMS/);
});
test('nonce replay and mismatch cannot authenticate',()=>assert.throws(
 ()=>verifyIdToken({idToken:token(nonce),expectedNonce:'m'.repeat(43)}),/INVALID_TOKEN_CLAIMS/));
test('expired token and future authentication cannot authenticate',()=>{
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{exp:sec-100}) ,expectedNonce:nonce}),/INVALID_TOKEN_CLAIMS/);
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{auth_time:sec+200}) ,expectedNonce:nonce}),/INVALID_TOKEN_CLAIMS/);
});
test('password-only login cannot bypass MFA requirement',()=>{
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{amr:['pwd']}),expectedNonce:nonce}),/MFA_NOT_PROVEN/);
});
test('unknown kid and unpinned JWK claims cannot inject keys',()=>{
 assert.throws(()=>verifyIdToken({idToken:token(nonce,{},keys.privateKey,{kid:'foreign-key',jku:'https://evil.test/keys'}),expectedNonce:nonce}),/UNTRUSTED_ALGORITHM_OR_KEY/);
});
test('P30 code+PKCE flow consumes state exactly once, issues authority-bound session and logs out',async()=>{
 const transient=new Map(),sessions=new Map(),browserBinding='trusted-browser-binding-p30';
 const stateStore={async put(k,v){transient.set(k,v)},async take(k){const x=transient.get(k);transient.delete(k);return x}};
 let exchanged=0,receivedCodeVerifier=null;
 const session=createAuthorityBoundSession({
  store:{async put(k,v){sessions.set(k,v)},async get(k){return sessions.get(k)||null},
    async del(k){sessions.delete(k)}},
  clock:()=>NOW,
  verifyIdpProof:async proof=>proof,
  readAuthority:async subjectId=>({sourceAuthenticated:true,subjectId,role:'OWNER',
   enabled:true,sessionNotBeforeMs:NOW-120000})
 });
 const flow=createOidcLoginFlow({stateStore,verifyIdToken,session,clock:()=>NOW,
  exchangeAuthorizationCode:async ({code,codeVerifier})=>{
   assert.equal(code,'synthetic-authorization-code');
   exchanged++;receivedCodeVerifier=codeVerifier;
   return {id_token:token(initiated.nonce)};
  }});
 const initiated=await flow.start({browserBinding});
 assert.equal(initiated.state.length,43);
 assert.equal(initiated.codeChallengeMethod,'S256');
 const t=await flow.callback({state:initiated.state,
  code:'synthetic-authorization-code',browserBinding});
 assert.equal(exchanged,1);
 assert.equal(createHash('sha256').update(receivedCodeVerifier).digest('base64url'),initiated.codeChallenge);
 assert.equal((await session.verifySession({headers:{cookie:t.cookie}})).role,'OWNER');
 assert.match(t.cookie,/HttpOnly; Secure; SameSite=Strict/);
 assert.equal(t.redirectPath,'/api/admin/summary');
 await assert.rejects(flow.callback({state:initiated.state,
  code:'synthetic-authorization-code',browserBinding}),/STATE_EXPIRED_OR_REPLAYED/);
 assert.equal(exchanged,1);
 const logout=await flow.logout({request:{headers:{cookie:t.cookie}}});
 assert.equal(logout.revoked,true);assert.equal(logout.notificationSent,false);
 assert.equal(await session.verifySession({headers:{cookie:t.cookie}}),null);
});
test('P30 wrong browser-binding consumes transient state and prevents token exchange',async()=>{
 let exchanges=0;const mem=new Map();
 const stateStore={async put(k,v){mem.set(k,v)},async take(k){const v=mem.get(k);mem.delete(k);return v}};
 const flow=createOidcLoginFlow({stateStore,verifyIdToken,
  session:{issue:async()=>{throw Error('MUST_NOT_ISSUE')},revoke:async()=>false},
  clock:()=>NOW,exchangeAuthorizationCode:async()=>{exchanges++;return {id_token:token(nonce)}}});
 const started=await flow.start({browserBinding:'browser-binding-good'});
 await assert.rejects(flow.callback({state:started.state,code:'any-valid-code',browserBinding:'browser-binding-evil'}),/STATE_EXPIRED_OR_REPLAYED/);
 await assert.rejects(flow.callback({state:started.state,code:'any-valid-code',browserBinding:'browser-binding-good'}),/STATE_EXPIRED_OR_REPLAYED/);
 assert.equal(exchanges,0);
});
test('P30 no trust anchors or missing dependencies fail closed',()=>{
 assert.throws(()=>createPinnedOidcVerifier({issuer,audience,keys:new Map()}),/PINNED_OIDC_CONFIG_REQUIRED/);
 assert.throws(()=>createOidcLoginFlow({}),/OIDC_LOGIN_DEPENDENCIES_REQUIRED/);
});

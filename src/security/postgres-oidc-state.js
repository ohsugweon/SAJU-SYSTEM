'use strict';
// P31: private PostgreSQL atomic one-time state store; no actual network login.
const HASH=/^[0-9a-f]{64}$/;
const B64=/^[A-Za-z0-9_-]{43,128}$/;
class StateStoreError extends Error {constructor(code){super(code);this.code=code}}
function createPostgresOidcStateStore({pool,clock=()=>Date.now()}={}){
 if(!pool||typeof pool.query!=='function'||typeof clock!=='function')
  throw new StateStoreError('TRUSTED_POSTGRES_REQUIRED');
 function validKey(key){return typeof key==='string'&&HASH.test(key)}
 return Object.freeze({
  async put(key,value){
   if(!validKey(key)||!value||!B64.test(value.nonce||'')||
     !B64.test(value.codeVerifier||'')||!validKey(value.browserHash)||
     !Number.isSafeInteger(value.expiresAtMs)||value.expiresAtMs<=clock()||
     value.expiresAtMs>clock()+300000)
    throw new StateStoreError('INVALID_LOGIN_STATE');
   const r=await pool.query(
    'INSERT INTO admin_oidc_states(state_hash,nonce,code_verifier,browser_hash,expires_at_ms) '+
    'VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING state_hash',
    [key,value.nonce,value.codeVerifier,value.browserHash,value.expiresAtMs]);
   if(r.rowCount!==1)throw new StateStoreError('STATE_COLLISION');
  },
  async take(key){
   if(!validKey(key))return null;
   // Single atomic UPDATE ... RETURNING makes replay across workers impossible.
   const r=await pool.query(
    'UPDATE admin_oidc_states SET consumed_at=now() WHERE state_hash=$1 '+
    'AND consumed_at IS NULL AND expires_at_ms>$2 '+
    'RETURNING nonce,code_verifier,browser_hash,expires_at_ms',[key,clock()]);
   if(r.rowCount!==1)return null;
   const v=r.rows[0];
   return Object.freeze({nonce:v.nonce,codeVerifier:v.code_verifier,
    browserHash:v.browser_hash,expiresAtMs:Number(v.expires_at_ms)});
  }
 });
}
module.exports={createPostgresOidcStateStore,StateStoreError};
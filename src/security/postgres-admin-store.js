'use strict';
const HASH=/^[a-f0-9]{64}$/;
const SUBJECT=/^[-_A-Za-z0-9]{1,128}$/;
const ROLES=new Set(['OWNER','REVIEWER','OPERATOR','AUDITOR']);
class AdminStoreError extends Error{constructor(code){super(code);this.code=code}}
function validateHash(value){if(typeof value!=='string'||!HASH.test(value))throw new AdminStoreError('INVALID_TOKEN_HASH')}
function createPostgresAdminStore({pool,clock=()=>Date.now()}={}){
 if(!pool||typeof pool.query!=='function'||typeof clock!=='function')throw new AdminStoreError('TRUSTED_POOL_REQUIRED');
 const store={
  async put(tokenHash,record,expiresAtMs){
   validateHash(tokenHash);
   if(!record||record.verified!==true||record.mfaVerified!==true||record.enabled!==true||
      !SUBJECT.test(record.subjectId||'')||!ROLES.has(record.role)||
      !HASH.test(record.csrfHash||'')||!Number.isSafeInteger(record.authTimeMs)||
      !Number.isSafeInteger(expiresAtMs)||expiresAtMs<=clock()||record.authTimeMs>clock())
    throw new AdminStoreError('INVALID_SESSION_RECORD');
   const r=await pool.query(
    'INSERT INTO admin_sessions(token_hash,subject_id,role,csrf_hash,auth_time_ms,expires_at_ms) '+
    'SELECT $1,a.subject_id,a.role,$4,$5,$6 FROM admin_authorities a '+
    'WHERE a.subject_id=$2 AND a.role=$3 AND a.enabled=true AND a.session_not_before_ms<=$5 '+
    'ON CONFLICT DO NOTHING RETURNING token_hash',
    [tokenHash,record.subjectId,record.role,record.csrfHash,record.authTimeMs,expiresAtMs]);
   if(r.rowCount!==1)throw new AdminStoreError('AUTHORITY_NOT_CURRENT');
  },
  async get(tokenHash){
   validateHash(tokenHash);
   const r=await pool.query(
    'SELECT s.subject_id,s.role,s.csrf_hash,s.auth_time_ms,s.expires_at_ms '+
    'FROM admin_sessions s JOIN admin_authorities a ON a.subject_id=s.subject_id '+
    'WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at_ms>$2 '+
    'AND a.enabled=true AND a.role=s.role AND s.auth_time_ms>=a.session_not_before_ms',
    [tokenHash,clock()]);
   if(r.rowCount!==1)return null;
   const v=r.rows[0];
   return {subjectId:v.subject_id,role:v.role,csrfHash:v.csrf_hash,
    authTimeMs:Number(v.auth_time_ms),expiresAtMs:Number(v.expires_at_ms),
    verified:true,mfaVerified:true,enabled:true};
  },
  async del(tokenHash){
   validateHash(tokenHash);
   await pool.query('UPDATE admin_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',[tokenHash]);
  }
 };
 async function readAuthority(subjectId){
  if(!SUBJECT.test(subjectId||''))throw new AdminStoreError('INVALID_SUBJECT');
  const r=await pool.query('SELECT subject_id,role,enabled,session_not_before_ms FROM admin_authorities WHERE subject_id=$1',[subjectId]);
  if(r.rowCount!==1)return null;
  const v=r.rows[0];
  return Object.freeze({sourceAuthenticated:true,subjectId:v.subject_id,role:v.role,
   enabled:v.enabled,sessionNotBeforeMs:Number(v.session_not_before_ms)});
 }
 return Object.freeze({store:Object.freeze(store),readAuthority});
}
module.exports={createPostgresAdminStore,AdminStoreError};

'use strict';
const {authorize,ACTIONS}=require('../admin/policy');
const SUBJECT=/^[-_A-Za-z0-9]{1,128}$/;
const ROLES=new Set(['OWNER','REVIEWER','OPERATOR','AUDITOR']);
class AuthorityChangeError extends Error{constructor(code){super(code);this.code=code}}
async function changeAdminAuthority({pool,actor,targetSubjectId,newRole,newEnabled,forceLogout=false,nowMs=Date.now()}={}){
 if(!pool||typeof pool.connect!=='function')throw new AuthorityChangeError('DATABASE_REQUIRED');
 if(!SUBJECT.test(targetSubjectId||'')||!Number.isSafeInteger(nowMs)||nowMs<0)
  throw new AuthorityChangeError('INVALID_CHANGE');
 if(newRole!==undefined&&!ROLES.has(newRole))throw new AuthorityChangeError('INVALID_ROLE');
 if(newEnabled!==undefined&&typeof newEnabled!=='boolean')throw new AuthorityChangeError('INVALID_ENABLED');
 if(forceLogout!==true&&newRole===undefined&&newEnabled===undefined)throw new AuthorityChangeError('EMPTY_CHANGE');
 if(!authorize(actor,ACTIONS.CASE_APPROVE,{requireMfa:true,requireFreshAuth:true})||
    actor.role!=='OWNER'||!SUBJECT.test(actor.subjectId||''))
  throw new AuthorityChangeError('FORBIDDEN');
 const c=await pool.connect();let tx=false;
 try{
  await c.query('BEGIN');tx=true;
  await c.query('SELECT pg_advisory_xact_lock(29029)');
  const actorState=await c.query('SELECT role,enabled,session_not_before_ms FROM admin_authorities WHERE subject_id=$1 FOR UPDATE',[actor.subjectId]);
  if(actorState.rowCount!==1||actorState.rows[0].role!=='OWNER'||actorState.rows[0].enabled!==true)
   throw new AuthorityChangeError('ACTOR_NO_LONGER_OWNER');
  const target=await c.query('SELECT role,enabled,session_not_before_ms FROM admin_authorities WHERE subject_id=$1 FOR UPDATE',[targetSubjectId]);
  if(target.rowCount!==1)throw new AuthorityChangeError('TARGET_NOT_FOUND');
  const prev=target.rows[0],role=newRole===undefined?prev.role:newRole;
  const enabled=newEnabled===undefined?prev.enabled:newEnabled;
  if(prev.role==='OWNER'&&prev.enabled===true&&(role!=='OWNER'||enabled===false)){
   const owners=await c.query("SELECT count(*)::int AS n FROM admin_authorities WHERE role='OWNER' AND enabled=true");
   if(Number(owners.rows[0]?.n)<=1)throw new AuthorityChangeError('LAST_OWNER_PROTECTED');
  }
  if(role===prev.role&&enabled===prev.enabled&&forceLogout!==true)throw new AuthorityChangeError('NO_CHANGE');
  const epoch=Math.max(nowMs+1,Number(prev.session_not_before_ms)+1);
  await c.query('UPDATE admin_authorities SET role=$2,enabled=$3,session_not_before_ms=$4,changed_at=now() WHERE subject_id=$1',[targetSubjectId,role,enabled,epoch]);
  await c.query('UPDATE admin_sessions SET revoked_at=now() WHERE subject_id=$1 AND revoked_at IS NULL',[targetSubjectId]);
  let action='FORCE_LOGOUT';
  if(role!==prev.role)action='ROLE_CHANGED';
  else if(enabled!==prev.enabled)action=enabled?'ACCOUNT_ENABLED':'ACCOUNT_DISABLED';
  await c.query('INSERT INTO admin_authority_audit(subject_id,actor_subject_id,previous_role,next_role,previous_enabled,next_enabled,action) VALUES($1,$2,$3,$4,$5,$6,$7)',
   [targetSubjectId,actor.subjectId,prev.role,role,prev.enabled,enabled,action]);
  await c.query('COMMIT');tx=false;
  return Object.freeze({subjectId:targetSubjectId,role,enabled,action,allSessionsRevoked:true,customerMessagesSent:false});
 }catch(e){if(tx)await c.query('ROLLBACK');throw e}finally{c.release()}
}
module.exports={changeAdminAuthority,AuthorityChangeError};

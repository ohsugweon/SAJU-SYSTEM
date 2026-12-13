'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createPostgresAdminStore}=require('../src/security/postgres-admin-store');
const {createAuthorityBoundSession}=require('../src/security/authority-session');
const {changeAdminAuthority}=require('../src/security/admin-authority-change');
const {createAdminGateway}=require('../src/admin/gateway');
const pgUrl=process.env.TEST_DATABASE_URL,pg=pgUrl?require('pg'):null;
const now=2000000000000;
const core=fs.readFileSync(path.resolve(__dirname,'../db/migrations/001_core_schema.sql'),'utf8');
const script=fs.readFileSync(path.resolve(__dirname,'../db/migrations/007_admin_authority_sessions.sql'),'utf8');
function request(cookie,csrf,method='GET',url='/api/admin/summary'){
 return {headers:{cookie,origin:'https://admin.example.test','x-csrf-token':csrf,
 'x-role':'OWNER','x-mfa':'true'},method,url};
}
async function simulate(gateway,req){
 const result={status:null,body:null,writeHead(code){this.status=code},end(raw){this.body=JSON.parse(raw)}};
 await gateway(req,result);return result;
}
test('P29 PostgreSQL: durable hashes, authority changes, forced logout and audit',{
 skip:!pgUrl?'Disposable PostgreSQL unavailable':false,timeout:60000},async()=>{
 const bootstrap=new pg.Pool({connectionString:pgUrl});
 try{await bootstrap.query('CREATE SCHEMA IF NOT EXISTS p29_isolated')}finally{await bootstrap.end()}
 const pool=new pg.Pool({connectionString:pgUrl,max:6,options:'-c search_path=p29_isolated'});
 try{
  await pool.query(core);
  await pool.query(script);
  await pool.query("INSERT INTO admin_authorities(subject_id,role,enabled,session_not_before_ms) VALUES('synthetic-owner','OWNER',true,$1),('synthetic-reviewer','REVIEWER',true,$1)",[now-60000]);
  const {store,readAuthority}=createPostgresAdminStore({pool,clock:()=>now});
  const makeSession=()=>createAuthorityBoundSession({store,readAuthority,clock:()=>now,
   verifyIdpProof:async proof=>({verified:true,mfaVerified:true,subjectId:proof.subjectId,
    authTimeMs:now-1000})});
  const initial=makeSession();
  const ownerTicket=await initial.issue({subjectId:'synthetic-owner'});
  const reviewerTicket=await initial.issue({subjectId:'synthetic-reviewer'});
  // A second app instance can read server-backed tokens across a restart.
  const nextInstance=makeSession();
  assert.equal((await nextInstance.verifySession(request(reviewerTicket.cookie,reviewerTicket.csrfToken))).role,'REVIEWER');
  const saved=await pool.query('SELECT token_hash,csrf_hash FROM admin_sessions');
  assert.equal(saved.rowCount,2);
  assert(saved.rows.every(row=>/^[a-f0-9]{64}$/.test(row.token_hash)&&/^[a-f0-9]{64}$/.test(row.csrf_hash)));
  assert(saved.rows.every(row=>!JSON.stringify(row).includes(reviewerTicket.cookie.slice(18,82))));
  const gateway=createAdminGateway({pool,verifySession:nextInstance.verifySession,checkCsrf:nextInstance.checkCsrf,
   clock:()=>now,allowedOrigins:['https://admin.example.test']});
  assert.equal((await simulate(gateway,request(reviewerTicket.cookie,reviewerTicket.csrfToken))).status,200);
  const owner={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:2,subjectId:'synthetic-owner'};
  const changed=await changeAdminAuthority({pool,actor:owner,targetSubjectId:'synthetic-reviewer',
   newRole:'AUDITOR',nowMs:now});
  assert.equal(changed.action,'ROLE_CHANGED');
  assert.equal((await simulate(gateway,request(reviewerTicket.cookie,reviewerTicket.csrfToken))).status,401);
  assert.equal((await nextInstance.verifySession(request(reviewerTicket.cookie,reviewerTicket.csrfToken))),null);
  const audit=await pool.query('SELECT action,actor_subject_id,subject_id FROM admin_authority_audit');
  assert.equal(audit.rowCount,1);assert.equal(audit.rows[0].action,'ROLE_CHANGED');
  assert.equal(audit.rows[0].actor_subject_id,'synthetic-owner');
  const disabled=await changeAdminAuthority({pool,actor:owner,targetSubjectId:'synthetic-reviewer',
   newEnabled:false,nowMs:now+1000});
  assert.equal(disabled.action,'ACCOUNT_DISABLED');
  await assert.rejects(initial.issue({subjectId:'synthetic-reviewer'}),/AUTHORITY_DENIED/);
  await assert.rejects(changeAdminAuthority({pool,actor:owner,targetSubjectId:'synthetic-owner',
   newEnabled:false,nowMs:now+2000}),/LAST_OWNER_PROTECTED/);
  const count=await pool.query('SELECT count(*)::int AS n FROM admin_authority_audit');
  assert.equal(count.rows[0].n,2,'failed last-owner modification rolls back');
  const oldOwnerSession=await nextInstance.verifySession(request(ownerTicket.cookie,ownerTicket.csrfToken));
  assert.equal(oldOwnerSession.role,'OWNER');
  const logout=await changeAdminAuthority({pool,actor:owner,targetSubjectId:'synthetic-owner',
   forceLogout:true,nowMs:now+3000});
  assert.equal(logout.action,'FORCE_LOGOUT');
  assert.equal(await nextInstance.verifySession(request(ownerTicket.cookie,ownerTicket.csrfToken)),null);
  const all=await pool.query('SELECT action FROM admin_authority_audit ORDER BY audit_id');
  assert.deepEqual(all.rows.map(x=>x.action),['ROLE_CHANGED','ACCOUNT_DISABLED','FORCE_LOGOUT']);
  const row=await pool.query('SELECT count(*)::int AS n FROM admin_sessions WHERE revoked_at IS NOT NULL');
  assert.equal(row.rows[0].n,2);
 }finally{await pool.end()}
});
test('P29 privilege guard denies reviewer mutations before DB access',async()=>{
 let reads=0;
 await assert.rejects(changeAdminAuthority({pool:{connect:async()=>{reads++;throw Error('BAD')}},actor:{
  enabled:true,role:'REVIEWER',mfaVerified:true,authAgeSeconds:1,subjectId:'synthetic-reviewer'},
  targetSubjectId:'synthetic-owner',forceLogout:true,nowMs:now}),/FORBIDDEN/);
 assert.equal(reads,0);
});
test('P29 malformed token hash never reaches pool',async()=>{
 let calls=0;const p={query:async()=>{calls++;return {rowCount:0,rows:[]}}};
 const x=createPostgresAdminStore({pool:p});
 await assert.rejects(x.store.get('raw-cookie'),/INVALID_TOKEN_HASH/);
 assert.equal(calls,0);
});

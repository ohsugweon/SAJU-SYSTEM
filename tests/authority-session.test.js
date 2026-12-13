'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAuthorityBoundSession}=require('../src/security/authority-session');
const {createAdminGateway}=require('../src/admin/gateway');
const NOW=2000000000000;
function fixture(){
 const records=new Map(),state={now:NOW,role:'OWNER',enabled:true,
  sessionNotBeforeMs:NOW-60000,directoryDown:false,idpGood:true};
 const stats={read:0,db:0};
 const store={async put(key,value){records.set(key,value)},async get(key){return records.get(key)||null},
  async del(key){records.delete(key)}};
 const session=createAuthorityBoundSession({store,clock:()=>state.now,
  verifyIdpProof:async()=>state.idpGood?{verified:true,mfaVerified:true,role:'OWNER',
   subjectId:'synthetic-admin',authTimeMs:NOW-1000}:null,
  readAuthority:async subjectId=>{
   stats.read++;
   if(state.directoryDown)throw Error('AUTHORITY_BACKEND_OFFLINE');
   return {sourceAuthenticated:true,subjectId,role:state.role,enabled:state.enabled,
    sessionNotBeforeMs:state.sessionNotBeforeMs};
  }});
 const pool={query:async()=>{stats.db++;return {rowCount:0,rows:[]}},
  connect:async()=>{stats.db++;throw Error('P28_DB_MUTATION_NOT_EXPECTED')}};
 const gateway=createAdminGateway({pool,verifySession:session.verifySession,
  checkCsrf:session.checkCsrf,allowedOrigins:['https://admin.example.test'],
  clock:()=>state.now});
 const req=(token,csrf)=>({method:'POST',url:'/api/admin/cases/SAJU-100/approve',
  headers:{cookie:token,origin:'https://admin.example.test','x-csrf-token':csrf,
    'x-role':'OWNER','x-verified':'true'}});
 const hit=async(t,csrf)=>{const r={status:0,body:null,writeHead(s){this.status=s},
  end(s){this.body=JSON.parse(s)}};await gateway(req(t,csrf),r);return r};
 return {state,stats,session,hit};
}
test('trusted IdP with current directory OWNER session can be issued',async()=>{
 const f=fixture(),t=await f.session.issue({role:'AUDITOR',mfaVerified:false});
 const identity=await f.session.verifySession({headers:{cookie:t.cookie}});
 assert.equal(identity.role,'OWNER');assert.equal(identity.mfaVerified,true);
});
test('role downgrade immediately invalidates existing OWNER session and blocks approval before DB',async()=>{
 const f=fixture(),t=await f.session.issue({});
 f.state.role='AUDITOR';
 const r=await f.hit(t.cookie,t.csrfToken);
 assert.equal(r.status,401);assert.equal(f.stats.db,0);
 assert.equal(await f.session.verifySession({headers:{cookie:t.cookie}}),null);
});
test('account disabled invalidates existing session',async()=>{
 const f=fixture(),t=await f.session.issue({});
 f.state.enabled=false;assert.equal((await f.hit(t.cookie,t.csrfToken)).status,401);
 assert.equal(f.stats.db,0);
});
test('revocation epoch invalidates old session after password reset',async()=>{
 const f=fixture(),t=await f.session.issue({});
 f.state.sessionNotBeforeMs=NOW;
 assert.equal((await f.hit(t.cookie,t.csrfToken)).status,401);
 assert.equal(f.stats.db,0);
});
test('directory outage fails closed for active session without changing DB',async()=>{
 const f=fixture(),t=await f.session.issue({});
 f.state.directoryDown=true;assert.equal((await f.hit(t.cookie,t.csrfToken)).status,401);
 assert.equal(f.stats.db,0);
});
test('cannot issue session without trusted IdP proof',async()=>{
 const f=fixture();f.state.idpGood=false;
 await assert.rejects(f.session.issue({verified:true,role:'OWNER'}),/IDP_VERIFICATION_FAILED/);
});
test('cannot issue new session if directory is unavailable',async()=>{
 const f=fixture();f.state.directoryDown=true;
 await assert.rejects(f.session.issue({}),/AUTHORITY_UNAVAILABLE/);
});
test('cannot issue session when directory role is missing',async()=>{
 const f=fixture();f.state.role='SUPER_ADMIN';
 await assert.rejects(f.session.issue({}),/AUTHORITY_DENIED/);
});
test('role escalation requires a new session, never updates an old session role in place',async()=>{
 const f=fixture();f.state.role='AUDITOR';
 const t=await f.session.issue({});
 f.state.role='OWNER';
 assert.equal((await f.hit(t.cookie,t.csrfToken)).status,401);
 assert.equal(f.stats.db,0);
});
test('old CSRF token cannot be reused with newly issued session',async()=>{
 const f=fixture(),old=await f.session.issue({});
 await f.session.revoke({headers:{cookie:old.cookie}});
 const newer=await f.session.issue({});
 assert.equal(await f.session.checkCsrf({headers:{cookie:newer.cookie,'x-csrf-token':old.csrfToken}},
   await f.session.verifySession({headers:{cookie:newer.cookie}})),false);
});
test('session remains valid for read while directory unchanged',async()=>{
 const f=fixture(),t=await f.session.issue({});
 assert.equal((await f.session.verifySession({headers:{cookie:t.cookie}})).role,'OWNER');
 const verified=await f.session.verifySession({headers:{cookie:t.cookie}});
 const allowed=await f.session.checkCsrf(
  {headers:{cookie:t.cookie,'x-csrf-token':t.csrfToken}},verified);
 assert.equal(allowed,true);
});
test('missing authoritative dependencies never silently allow login',()=>assert.throws(
 ()=>createAuthorityBoundSession({}),/TRUSTED_IDP_AND_DIRECTORY_REQUIRED/));

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createPostgresOidcStateStore}=require('../src/security/postgres-oidc-state');
const {createOidcLoginFlow}=require('../src/security/oidc-login-flow');
const {createLoginHttpAdapter}=require('../src/security/oidc-login-http');
const dbUrl=process.env.TEST_DATABASE_URL,pg=dbUrl?require('pg'):null;
const NOW=2000000000000;
const migration=fs.readFileSync(path.resolve(__dirname,'../db/migrations/008_admin_oidc_state.sql'),'utf8');
test('P31 PostgreSQL state is atomic once even with simultaneous consumers',{
 skip:!dbUrl?'No disposable PostgreSQL':false,timeout:60000
},async()=>{
 const admin=new pg.Pool({connectionString:dbUrl});
 try{await admin.query('CREATE SCHEMA IF NOT EXISTS p31_isolated')}finally{await admin.end()}
 const pool=new pg.Pool({connectionString:dbUrl,max:5,options:'-c search_path=p31_isolated'});
 try{
  await pool.query(migration);
  const s1=createPostgresOidcStateStore({pool,clock:()=>NOW});
  const s2=createPostgresOidcStateStore({pool,clock:()=>NOW});
  const key='a'.repeat(64);
  await s1.put(key,{nonce:'n'.repeat(43),codeVerifier:'c'.repeat(43),
   browserHash:'b'.repeat(64),expiresAtMs:NOW+300000});
  const consumed=await Promise.all([s1.take(key),s2.take(key)]);
  assert.equal(consumed.filter(Boolean).length,1);
  assert.equal((await s1.take(key)),null);
  await assert.rejects(s1.put(key,{nonce:'n'.repeat(43),codeVerifier:'c'.repeat(43),
   browserHash:'b'.repeat(64),expiresAtMs:NOW+300000}),/STATE_COLLISION/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM admin_oidc_states WHERE consumed_at IS NOT NULL')).rows[0].n,1);
 }finally{await pool.end()}
});
function response(){return {code:null,body:null,headers:null,writeHead(code,h){this.code=code;this.headers=h},
 end(body){this.body=JSON.parse(body)}}}
async function hit(handler,url,extras={}){const out=response();await handler({url,method:'POST',...extras},out);return out}
test('P31 trusted TLS and browser-binding required; no caller supplied bypass',async()=>{
 let calls=0;
 const flow={start:async()=>{calls++;return {state:'s',nonce:'n',codeChallenge:'c',codeChallengeMethod:'S256'}},
  callback:async()=>{calls++;return {csrfToken:'token',cookie:'cookie',redirectPath:'/api/admin/summary'}},
  logout:async()=>{calls++;return {revoked:true,clearCookie:'clear'}}};
 let tls=false,bind={sourceAuthenticated:false,value:'client-browser'};
 const handler=createLoginHttpAdapter({flow,verifyTrustedTls:async()=>tls,
  resolveBrowserBinding:async()=>bind,authorizeLoginStart:async()=>true});
 assert.equal((await hit(handler,'/internal/admin/login/start')).code,403);
 tls=true;assert.equal((await hit(handler,'/internal/admin/login/start')).code,403);
 bind={sourceAuthenticated:true,value:'trusted-browser-binding'};
 assert.equal((await hit(handler,'/internal/admin/login/start')).code,200);
 assert.equal(calls,1);
 assert.equal((await hit(handler,'/internal/admin/login/callback',{body:{state:'s',code:'c',extra:'forged'}})).code,400);
 assert.equal(calls,1);
 const callback=await hit(handler,'/internal/admin/login/callback',{body:{state:'s',code:'c'}});
 assert.equal(callback.code,200);assert.equal(callback.headers['set-cookie'],'cookie');
 const logout=await hit(handler,'/internal/admin/login/logout',{headers:{cookie:'test'}});
 assert.equal(logout.code,200);assert.equal(logout.body.notificationSent,false);
});
test('P31 OIDC state requires trusted dependencies and validates hashes',async()=>{
 assert.throws(()=>createPostgresOidcStateStore({}),/TRUSTED_POSTGRES_REQUIRED/);
 let count=0;const x=createPostgresOidcStateStore({pool:{query:async()=>{count++;throw Error('DB')}}});
 assert.equal(await x.take('raw-session'),null);assert.equal(count,0);
});

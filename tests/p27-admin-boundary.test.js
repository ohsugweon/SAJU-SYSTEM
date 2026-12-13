'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createSessionManager}=require('../src/security/session-manager');
const {createAdminGateway}=require('../src/admin/gateway');
const NOW=2000000000000;
function context(role='AUDITOR'){
 const records=new Map();let dbCalls=0;
 const store={async put(k,v){records.set(k,v)},async get(k){return records.get(k)||null},
  async del(k){records.delete(k)}};
 const manager=createSessionManager({store,clock:()=>NOW,authenticateWithProvider:async()=>({
  verified:true,enabled:true,mfaVerified:true,role,subjectId:'synthetic-operator',authTimeMs:NOW-1000
 })});
 const pool={query:async()=>{dbCalls++;return {rowCount:0,rows:[]}},
  connect:async()=>{dbCalls++;throw Error('DB_MUST_NOT_BE_REACHED')}};
 const gateway=createAdminGateway({pool,verifySession:manager.verifySession,
  checkCsrf:manager.checkCsrf,allowedOrigins:['https://admin.example.test'],clock:()=>NOW});
 return {manager,gateway,count:()=>dbCalls};
}
function response(){return {status:null,body:null,writeHead(n){this.status=n},end(s){this.body=JSON.parse(s)}}}
async function hit(gateway,url,cookie,csrf,headers={}){
 const r=response();await gateway({url,method:'POST',headers:{origin:'https://admin.example.test',
  cookie,'x-csrf-token':csrf,...headers}},r);return r;
}
test('P27: forged owner headers never elevate real AUDITOR into an approval',async()=>{
 const x=context('AUDITOR'),t=await x.manager.issue({});
 const r=await hit(x.gateway,'/api/admin/cases/SAJU-100/approve',t.cookie,t.csrfToken,
  {'x-admin-role':'OWNER','x-role':'OWNER','x-mfa-verified':'true','x-subject-id':'owner'});
 assert.equal(r.status,403);assert.equal(r.body.error,'FORBIDDEN');assert.equal(x.count(),0);
});
test('P27: valid OWNER session without CSRF cannot reach mutation DB',async()=>{
 const x=context('OWNER'),t=await x.manager.issue({});
 const r=await hit(x.gateway,'/api/admin/cases/SAJU-100/approve',t.cookie,'a'.repeat(64));
 assert.equal(r.status,403);assert.equal(r.body.error,'CSRF_REJECTED');assert.equal(x.count(),0);
});
test('P27: revoked OWNER session plus forged identity headers stays 401',async()=>{
 const x=context('OWNER'),t=await x.manager.issue({});
 await x.manager.revoke({headers:{cookie:t.cookie}});
 const r=await hit(x.gateway,'/api/admin/cases/SAJU-100/approve',t.cookie,t.csrfToken,
  {'x-admin-role':'OWNER','x-verified':'true'});
 assert.equal(r.status,401);assert.equal(r.body.error,'UNAUTHENTICATED');assert.equal(x.count(),0);
});
test('P27: owner with stale MFA authentication cannot mutate',async()=>{
 const records=new Map();
 const manager=createSessionManager({store:{put:async(k,v)=>records.set(k,v),
  get:async k=>records.get(k)||null,del:async k=>records.delete(k)},
  clock:()=>NOW,authenticateWithProvider:async()=>({verified:true,enabled:true,mfaVerified:true,
   role:'OWNER',subjectId:'synthetic',authTimeMs:NOW-290000})});
 const t=await manager.issue({});
 const gateway=createAdminGateway({pool:{query:async()=>({rowCount:0,rows:[]}),
  connect:async()=>{throw Error('MUST_NOT_CONNECT')}},verifySession:manager.verifySession,
  checkCsrf:manager.checkCsrf,allowedOrigins:['https://admin.example.test'],clock:()=>NOW+12000});
 const r=await hit(gateway,'/api/admin/cases/SAJU-100/approve',t.cookie,t.csrfToken);
 assert.equal(r.status,403);assert.equal(r.body.error,'FORBIDDEN');
});

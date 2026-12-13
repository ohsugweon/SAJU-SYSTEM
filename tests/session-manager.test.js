'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createSessionManager,parseCookie}=require('../src/security/session-manager');
const {createAdminGateway}=require('../src/admin/gateway');
const now=2000000000000;
function setup({proofOk=true,mfa=true,age=10000}={}){
 const entries=new Map();const state={now};
 const store={
  async put(key,data,expires){entries.set(key,{...data,expiresAtMs:expires})},
  async get(key){return entries.get(key)||null},
  async del(key){entries.delete(key)}
 };
 const manager=createSessionManager({store,clock:()=>state.now,authenticateWithProvider:async()=>(
  proofOk?{verified:true,enabled:true,mfaVerified:mfa,role:'OWNER',subjectId:'synthetic',authTimeMs:state.now-age}:null
 )});
 return {manager,entries,state};
}
const req=(cookie,token,method='GET',origin='https://admin.example.test')=>({method,
 url:'/api/admin/summary',headers:{cookie,origin,'x-csrf-token':token}});
test('session only issued after trusted provider identity and MFA',async()=>{const x=setup({proofOk:false});await assert.rejects(x.manager.issue({}),/IDENTITY_NOT_VERIFIED/);assert.equal(x.entries.size,0)});
test('MFA required at issuance',async()=>await assert.rejects(setup({mfa:false}).manager.issue({}),/IDENTITY_NOT_VERIFIED/));
test('fresh verified identity required',async()=>await assert.rejects(setup({age:400000}).manager.issue({}),/IDENTITY_NOT_VERIFIED/));
test('secure host cookie with session token and csrf',async()=>{const x=setup();const ticket=await x.manager.issue({});assert.match(ticket.cookie,/^__Host-saju_admin=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict$/);assert.equal(ticket.csrfToken.length,64);assert.equal(x.entries.size,1);assert.equal(JSON.stringify([...x.entries.keys()]).includes(ticket.cookie.slice(18,82)),false)});
test('cookie parsing refuses duplicates and bad values',()=>{assert.equal(parseCookie('__Host-saju_admin=abc'),null);assert.equal(parseCookie('__Host-saju_admin='+ 'a'.repeat(64)+'; __Host-saju_admin='+ 'b'.repeat(64)),null)});
test('valid cookie authorizes but no csrf secret is reflected in actor',async()=>{const x=setup();const t=await x.manager.issue({});const identity=await x.manager.verifySession(req(t.cookie,t.csrfToken));assert.equal(identity.role,'OWNER');assert.equal(identity.csrfHash,undefined)});
test('correct csrf accepted and wrong csrf refused',async()=>{const x=setup();const t=await x.manager.issue({});const identity=await x.manager.verifySession(req(t.cookie,t.csrfToken));assert.equal(await x.manager.checkCsrf(req(t.cookie,t.csrfToken),identity),true);assert.equal(await x.manager.checkCsrf(req(t.cookie,'a'.repeat(64)),identity),false)});
test('session expires and is invalidated',async()=>{const x=setup();const t=await x.manager.issue({});x.state.now+=31*60*1000;assert.equal(await x.manager.verifySession(req(t.cookie,t.csrfToken)),null)});
test('logout revokes token and csrf',async()=>{const x=setup();const t=await x.manager.issue({});assert.equal(await x.manager.revoke(req(t.cookie,t.csrfToken)),true);assert.equal(await x.manager.verifySession(req(t.cookie,t.csrfToken)),null)});
test('request headers with fake verified and MFA cannot elevate privileges',async()=>{const x=setup();const q={method:'GET',headers:{'x-role':'OWNER','x-verified':'true','x-mfa':'true'}};assert.equal(await x.manager.verifySession(q),null)});
test('integration: session verification passed into existing admin gateway',async()=>{
 const x=setup();const t=await x.manager.issue({});
 const pool={query:async()=>({rowCount:0,rows:[]}),connect:async()=>{throw Error('UNUSED')}};
 const gateway=createAdminGateway({pool,verifySession:x.manager.verifySession,
  checkCsrf:x.manager.checkCsrf,allowedOrigins:['https://admin.example.test'],clock:()=>x.state.now});
 const res=()=>({status:null,body:null,writeHead(status){this.status=status},end(text){this.body=JSON.parse(text)}});
 const ok=res();await gateway(req(t.cookie,t.csrfToken),ok);assert.equal(ok.status,200);
 const denied=res();await gateway(req('',t.csrfToken),denied);assert.equal(denied.status,401);
 const csrfDenied=res();await gateway({...req(t.cookie,'b'.repeat(64),'POST'),url:'/api/admin/cases/SAJU-123/approve'},csrfDenied);assert.equal(csrfDenied.status,403);
});
test('untrusted dependencies cannot initialize',()=>assert.throws(()=>createSessionManager({}),/SESSION_DEPENDENCIES_REQUIRED/));

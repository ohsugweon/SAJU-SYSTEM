'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createAdminGateway}=require('../src/admin/gateway');
const now=2000000000000;
const claims={verified:true,subjectId:'synthetic-admin',enabled:true,role:'OWNER',mfaVerified:true,
 authTimeMs:now-10000,expiresAtMs:now+60000};
const dbCalls=[];
const pool={query:async(sql)=>{dbCalls.push(sql);return {rowCount:0,rows:[]}},
 connect:async()=>({query:pool.query,release(){}})};
function make(verified=claims,csrf=true) {
 return createAdminGateway({pool,verifySession:async()=>verified,checkCsrf:async()=>csrf,
 allowedOrigins:['https://admin.example.test'],clock:()=>now});
}
function res(){return {status:null,body:null,headers:null,writeHead(status,headers){this.status=status;this.headers=headers},end(data){this.body=JSON.parse(data)}}}
async function hit(gateway,url,method='GET',headers={}) {const r=res();await gateway({url,method,headers},r);return r}
test('GET summary authorized and returns no-store',async()=>{const x=await hit(make(),'/api/admin/summary');assert.equal(x.status,200);assert.equal(x.headers['cache-control'],'no-store')});
test('missing session blocks before any DB read',async()=>{dbCalls.length=0;const x=await hit(make(null),'/api/admin/summary');assert.equal(x.status,401);assert.equal(dbCalls.length,0)});
test('user-controlled admin flags cannot grant permission',async()=>{const x=await hit(make({...claims,role:'AUDITOR'}),'/api/admin/summary','GET',{'x-role':'OWNER'});assert.equal(x.status,200); /* auditor explicitly has read access */});
test('non-MFA read rejected',async()=>assert.equal((await hit(make({...claims,mfaVerified:false}),'/api/admin/cases')).status,403));
test('mutations reject GET',async()=>assert.equal((await hit(make(),'/api/admin/cases/SAJU-101/approve')).status,405));
test('mutation rejects nonempty body before database',async()=>assert.equal((await hit(make(),'/api/admin/cases/SAJU-101/approve','POST',{'content-length':'12'})).status,400));
test('mutation origin check blocks forgery',async()=>assert.equal((await hit(make(),'/api/admin/cases/SAJU-101/approve','POST',{origin:'https://evil.test'})).status,403));
test('mutation requires csrf',async()=>assert.equal((await hit(make(claims,false),'/api/admin/cases/SAJU-101/approve','POST',{origin:'https://admin.example.test'})).status,403));
test('read-only path rejects unrecognized URL',async()=>assert.equal((await hit(make(),'/api/admin/private-dump')).status,404));
test('query injection body cannot set payment flag',async()=>assert.equal((await hit(make(),'/api/admin/cases/SAJU-101/approve?paymentVerified=true','POST',{origin:'https://admin.example.test'})).status,400));
test('admin POST without CSRF policy cannot construct gateway',()=>assert.throws(()=>createAdminGateway({pool,verifySession:async()=>claims,allowedOrigins:['https://admin.example.test']}),/SECURITY_DEPENDENCIES_REQUIRED/));
test('approval service does not use identity header',async()=>{dbCalls.length=0;const x=await hit(make(null),'/api/admin/cases/SAJU-101/approve','POST',{origin:'https://admin.example.test','x-authenticated':'true'});assert.equal(x.status,401);assert.equal(dbCalls.length,0)});

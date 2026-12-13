'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createSecurityBoundary,exactOrigin}=require('../src/security/request-boundary');
const {ACTIONS}=require('../src/admin/policy');
const now=2000000000000;
const claims={verified:true,subjectId:'synthetic-admin',enabled:true,role:'OWNER',mfaVerified:true,
 authTimeMs:now-30000,expiresAtMs:now+60000};
const request=(method='GET',origin='https://admin.example.test')=>({method,headers:{origin,'x-admin-role':'OWNER','x-mfa':'true','x-authenticated':'true'}});
function build(verified=claims,csrf=true){return createSecurityBoundary({verifySession:async()=>verified,checkCsrf:async()=>csrf,allowedOrigins:['https://admin.example.test'],clock:()=>now})}
test('valid read access with verified principal and MFA',async()=>assert.equal((await build()(request())).role,'OWNER'));
test('spoofed headers cannot replace verified session',async()=>await assert.rejects(build(null)(request()),/UNAUTHENTICATED/));
test('MFA denied even with role header',async()=>await assert.rejects(build({...claims,mfaVerified:false})(request()),/FORBIDDEN/));
test('expired token blocked',async()=>await assert.rejects(build({...claims,expiresAtMs:now})(request()),/UNAUTHENTICATED/));
test('unverified token blocked',async()=>await assert.rejects(build({...claims,verified:false})(request()),/UNAUTHENTICATED/));
test('read route disallows POST',async()=>await assert.rejects(build()(request('POST')),/METHOD_NOT_READ_ONLY/));
test('mutation requires unsafe HTTP method',async()=>await assert.rejects(build()(request(),{action:ACTIONS.CASE_APPROVE,mutation:true}),/METHOD_NOT_MUTATING/));
test('mutation requires exact trusted origin and CSRF',async()=>assert.equal((await build()(request('POST'),{action:ACTIONS.CASE_APPROVE,mutation:true})).subjectId,'synthetic-admin'));
test('wrong origin blocked',async()=>await assert.rejects(build()(request('POST','https://evil.example'),{action:ACTIONS.CASE_APPROVE,mutation:true}),/ORIGIN_REJECTED/));
test('lookalike host blocked',()=>assert.equal(exactOrigin('https://admin.example.test.evil.test',['https://admin.example.test']),false));
test('origin userinfo and http blocked',()=>{assert.equal(exactOrigin('https://x@admin.example.test',['https://admin.example.test']),false);assert.equal(exactOrigin('http://admin.example.test',['https://admin.example.test']),false)});
test('CSRF false blocked',async()=>await assert.rejects(build(claims,false)(request('POST'),{action:ACTIONS.CASE_APPROVE,mutation:true}),/CSRF_REJECTED/));
test('mutations require recent auth',async()=>await assert.rejects(build({...claims,authTimeMs:now-360000})(request('POST'),{action:ACTIONS.CASE_APPROVE,mutation:true}),/FORBIDDEN/));
test('role must allow specified permission',async()=>await assert.rejects(build({...claims,role:'AUDITOR'})(request('POST'),{action:ACTIONS.CASE_APPROVE,mutation:true}),/FORBIDDEN/));
test('fails closed without trusted verifiers',()=>assert.throws(()=>createSecurityBoundary({}),/SECURITY_DEPENDENCIES_REQUIRED/));

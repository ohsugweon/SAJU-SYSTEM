'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdminReadHandler}=require('../src/admin/read-api');
function response(){return {status:null,headers:null,body:null,writeHead(status,headers){this.status=status;this.headers=headers},end(body){this.body=JSON.parse(body)}}}
async function request(handler,url='/api/admin/cases',method='GET'){const res=response();await handler({method,url,headers:{'x-role':'OWNER','x-mfa':'true'}},res);return res}
const owner={enabled:true,role:'OWNER',mfaVerified:true};
const fakeRow={case_id:'SAJU-1',case_kind:'SAJU',product_code:'FREE',status:'RECEIVED',created_at:'2026-12-13T00:00:00Z',updated_at:'2026-12-13T00:00:00Z',email:'private@example.org',birth:'2000-01-01',secret:'nope'};
test('fails closed without authentication adapter',()=>assert.throws(()=>createAdminReadHandler({db:{query:async()=>({rows:[]})}}),/TRUSTED_AUTHENTICATE_REQUIRED/));
test('ignores spoofable request headers and denies untrusted actor',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[fakeRow]})},authenticate:async()=>null}));assert.equal(r.status,403)});
test('denies non-MFA administrator',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[]})},authenticate:async()=>({...owner,mfaVerified:false})}));assert.equal(r.status,403)});
test('returns only whitelisted metadata and no-store header',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[fakeRow]})},authenticate:async()=>owner}));assert.equal(r.status,200);assert.equal(r.headers['cache-control'],'no-store');assert.equal(r.body.items[0].email,undefined);assert.equal(r.body.items[0].birth,undefined)});
test('kind filters are parameterized',async()=>{let args;let sql;const r=await request(createAdminReadHandler({db:{query:async(s,v)=>{sql=s;args=v;return {rows:[]}}},authenticate:async()=>owner}),'/api/admin/cases?kind=MBTI&limit=20');assert.equal(r.status,200);assert.match(sql,/case_kind=\$1/);assert.deepEqual(args,['MBTI',20])});
test('invalid kind rejected before SQL',async()=>{let called=false;const r=await request(createAdminReadHandler({db:{query:async()=>{called=true;return {rows:[]}}},authenticate:async()=>owner}),'/api/admin/cases?kind=HACK');assert.equal(r.status,400);assert.equal(called,false)});
test('large pagination rejected',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[]})},authenticate:async()=>owner}),'/api/admin/cases?limit=999');assert.equal(r.status,400)});
test('summary aggregates statuses',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[{case_kind:'SAJU',status:'READY',count:'3'}]})},authenticate:async()=>owner}),'/api/admin/summary');assert.deepEqual(r.body.counts,[{kind:'SAJU',status:'READY',count:3}])});
test('non-GET denied',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>({rows:[]})},authenticate:async()=>owner}),'/api/admin/cases','POST');assert.equal(r.status,405)});
test('DB error is redacted',async()=>{const r=await request(createAdminReadHandler({db:{query:async()=>{throw Error('SECRET_CONNECTION_PASSWORD')}},authenticate:async()=>owner}));assert.equal(r.status,500);assert.equal(r.body.error,'INTERNAL_ERROR')});

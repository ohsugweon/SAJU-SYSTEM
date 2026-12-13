'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {getWorkQueues,CATEGORIES}=require('../src/admin/work-queues');
const {createAdminGateway}=require('../src/admin/gateway');
const actor={enabled:true,role:'OWNER',mfaVerified:true,subjectId:'synthetic'};
function db(){
 const statements=[];let i=0;
 return {statements,async query(q){statements.push(q);return {rowCount:1,rows:[{n:[2,1,3,4,5,6][i++]}]}},connect:async()=>{throw Error('MUTATION_NOT_ALLOWED')}};
}
test('work queue returns only six totals',async()=>{const x=await getWorkQueues(db(),actor);assert.deepEqual(x.queues.map(y=>y.count),[2,1,3,4,5,6]);assert.deepEqual(x.queues.map(y=>y.category),CATEGORIES);assert.equal(JSON.stringify(x).includes('@'),false)});
test('work queue SQL only SELECT',async()=>{const x=db();await getWorkQueues(x,actor);assert.equal(x.statements.length,6);assert(x.statements.every(s=>s.startsWith('SELECT count(')))});
test('auditor role can view aggregates',async()=>assert.equal((await getWorkQueues(db(),{...actor,role:'AUDITOR'})).readOnly,true));
test('unauthenticated actor blocked before querying',async()=>{const x=db();await assert.rejects(getWorkQueues(x,{...actor,enabled:false}),/FORBIDDEN/);assert.equal(x.statements.length,0)});
test('lack of MFA blocked',async()=>await assert.rejects(getWorkQueues(db(),{...actor,mfaVerified:false}),/FORBIDDEN/));
test('invalid count fails closed',async()=>{const x={query:async()=>({rowCount:1,rows:[{n:'NaN'}]})};await assert.rejects(getWorkQueues(x,actor),/INVALID_COUNT/)});
test('integration gateway GET /workflow requires verified session',async()=>{
 const mock=db();
 const t=2000000000000;
 const g=createAdminGateway({pool:mock,verifySession:async()=>({verified:true,subjectId:'mock',role:'OWNER',enabled:true,mfaVerified:true,authTimeMs:t-10000,expiresAtMs:t+60000}),checkCsrf:async()=>false,allowedOrigins:['https://admin.example.test'],clock:()=>t});
 const reply={status:0,json:null,writeHead(status){this.status=status},end(payload){this.json=JSON.parse(payload)}};
 await g({url:'/api/admin/workflow',method:'GET',headers:{}},reply);
 assert.equal(reply.status,200);assert.equal(reply.json.queues.length,6);
});
test('workflow query cannot use POST',async()=>{
 const mock=db(),t=2000000000000;
 const g=createAdminGateway({pool:mock,verifySession:async()=>({verified:true,subjectId:'mock',role:'OWNER',enabled:true,mfaVerified:true,authTimeMs:t-10000,expiresAtMs:t+60000}),checkCsrf:async()=>false,allowedOrigins:['https://admin.example.test'],clock:()=>t});
 const reply={status:0,writeHead(status){this.status=status},end(){}};
 await g({url:'/api/admin/workflow',method:'POST',headers:{}},reply);
 assert.equal(reply.status,405);
});

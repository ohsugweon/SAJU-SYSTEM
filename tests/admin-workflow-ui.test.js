'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.resolve(__dirname,'../src/admin/ui/admin.html'),'utf8');
const script=fs.readFileSync(path.resolve(__dirname,'../src/admin/ui/admin-dashboard.js'),'utf8');
const gateway=fs.readFileSync(path.resolve(__dirname,'../src/admin/gateway.js'),'utf8');
const keys=['intake','payment','review','reports','delivery','retention'];
test('workflow dashboard includes six queues without editable forms',()=>{
 for(const key of keys)assert(html.includes('id="queue-'+key+'"'),key);
 assert.doesNotMatch(html,/<form\b|id="approve"|id="send"|id="delete"/);
});
test('all work queues fed from authenticated internal API only',()=>{
 assert(script.includes("get('/api/admin/workflow')"));
 assert(gateway.includes("await gate(req,{action:ACTIONS.CASE_LIST,mutation:false})"));
 assert(gateway.includes("await getWorkQueues(pool,actor)"));
});
test('workflow DOM uses textContent rather than HTML injection',()=>{
 assert(script.includes("$('queue-'+key).textContent="));
 assert.doesNotMatch(script,/innerHTML|insertAdjacentHTML|localStorage|sessionStorage/);
});
test('no customer data or public gateway URL embedded in UI',()=>{
 assert.doesNotMatch(html+script,/010-\d{4}-\d{4}|mailto:|https:\/\/api\.|password=/i);
});

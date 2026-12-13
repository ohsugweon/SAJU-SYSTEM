'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {approveCase}=require('../src/admin/approval-service');
const actor={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:5,subjectId:'test-admin'};
function mock({product='PAID_DETAIL',status='PENDING_REVIEW',consent=true,payment='VERIFIED',amount=9900,report=true}={}) {
 const calls=[];
 const client={
  async query(sql,args){
   calls.push({sql,args});
   if(sql.startsWith('SELECT case_id,case_kind'))return {rowCount:1,rows:[{case_id:'SAJU-100',case_kind:'SAJU',product_code:product,status}]};
   if(sql.startsWith('SELECT granted'))return {rowCount:1,rows:[{granted:consent,revoked_at:null}]};
   if(sql.startsWith('SELECT amount_krw'))return {rowCount:1,rows:[{amount_krw:amount,status:payment}]};
   if(sql.startsWith('SELECT document_id'))return {rowCount:report?1:0,rows:report?[{document_id:'x'}]:[]};
   if(sql.startsWith('UPDATE counsel_cases'))return {rowCount:1,rows:[{case_id:'SAJU-100',status:args[0]}]};
   return {rowCount:1,rows:[]};
  },
  release(){calls.push({sql:'RELEASE'})}
 };
 return {pool:{connect:async()=>client},calls};
}
async function run(options,action='APPROVE',who=actor) {
 const m=mock(options);
 try {const output=await approveCase({pool:m.pool,authenticate:async()=>who,request:{},caseId:'SAJU-100',action});return {output,calls:m.calls}}
 catch(error){return {error:error.code||error.message,calls:m.calls}}
}
test('paid with bank evidence approves, locks and audits in same transaction',async()=>{
 const r=await run();assert.equal(r.output.status,'APPROVED');assert.equal(r.calls.filter(x=>x.sql==='COMMIT').length,1);assert(r.calls.some(x=>x.sql.includes('FOR UPDATE')));assert(r.calls.some(x=>x.sql.startsWith('INSERT INTO audit_events')));
});
test('paid without proof is rejected and rolled back',async()=>{const r=await run({payment:'PENDING'});assert.equal(r.error,'PAYMENT_UNVERIFIED');assert(r.calls.some(x=>x.sql==='ROLLBACK'))});
test('wrong amount blocks',async()=>assert.equal((await run({amount:2000})).error,'PAYMENT_UNVERIFIED'));
test('free product requires no payment lookup',async()=>{const r=await run({product:'FREE_BASIC'});assert.equal(r.output.status,'APPROVED');assert(!r.calls.some(x=>x.sql.startsWith('SELECT amount_krw')))});
test('consent withdrawn blocks',async()=>assert.equal((await run({consent:false})).error,'CONSENT_INACTIVE'));
test('wrong state blocks duplicate approval',async()=>assert.equal((await run({status:'APPROVED'})).error,'INVALID_STATE'));
test('result ready requires approved report',async()=>assert.equal((await run({status:'PROCESSING',report:false},'RESULT_READY')).error,'REPORT_UNVERIFIED'));
test('result ready with approved report succeeds',async()=>assert.equal((await run({status:'PROCESSING'},'RESULT_READY')).output.status,'READY'));
test('no mfa fails before DB connection',async()=>{const r=await run({},'APPROVE',{...actor,mfaVerified:false});assert.equal(r.error,'FORBIDDEN');assert.equal(r.calls.length,0)});
test('unsupported product fails closed',async()=>assert.equal((await run({product:'UNKNOWN'})).error,'UNSUPPORTED_PRODUCT'));
test('untrusted supplied payment flag has no bearing',async()=>{const m=mock({payment:'PENDING'});await assert.rejects(approveCase({pool:m.pool,authenticate:async()=>actor,request:{paymentVerified:true},caseId:'SAJU-100',action:'APPROVE'}),/PAYMENT_UNVERIFIED/)});

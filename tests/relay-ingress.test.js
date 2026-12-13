'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {signature}=require('../src/integration/signed-make-receipt');
const {createRelayIngress,receiptStatus}=require('../src/integration/relay-ingress');
const secret=Buffer.alloc(32,13),now=2000000000000;
function request(){
 const body=Buffer.from(JSON.stringify({caseId:'SAJU-960001',stage:'INTAKE',scenarioId:8880453,executionId:960001,evidenceDigest:'a'.repeat(64),success:true}));
 const timestamp=String(now),nonce='recovery_nonce_1234567890';
 return {method:'POST',url:'/internal/make/receipts',rawBody:body,headers:{
   'content-type':'application/json','content-length':String(body.length),'x-saju-key-id':'testing-1',
   'x-saju-nonce':nonce,'x-saju-timestamp':timestamp,
   'x-saju-signature':signature({secret,raw:body.toString(),timestamp,nonce})}};
}
function res(){return {status:0,data:null,writeHead(status){this.status=status},end(text){this.data=JSON.parse(text)}}}
function handler({identity=true,key=true,pool=null}={}) {
 const calls=[];
 const p=pool||{connect:async()=>({query:async(sql)=>{calls.push(sql);
  if(sql.startsWith('SELECT status'))return {rowCount:1,rows:[{case_kind:'SAJU',status:'RECEIVED'}]};
  if(sql.startsWith('SELECT event_type'))return {rowCount:0,rows:[]};
  return {rowCount:1,rows:[{}]};
 },release(){}}),query:async()=>({rowCount:0,rows:[]})};
 return {calls,ingress:createRelayIngress({pool:p,verifyRelayClient:async()=>identity?{
  verified:true,enabled:true,relayId:'synthetic-relay',scope:'make:receipt:write'}:null,
  resolveSecret:async()=>key?{active:true,relayId:'synthetic-relay',secret}:null,clock:()=>now})};
}
async function send(h,req=request()){const r=res();await h.ingress(req,r);return r}
test('accepts verified mTLS identity and trusted key without calling Make',async()=>{
 const h=handler();const r=await send(h);
 assert.equal(r.status,202);assert.equal(r.data.code,'ACCEPTED');assert.equal(r.data.notificationSent,false);
 assert(h.calls.some(x=>x==='COMMIT'));
});
test('missing trusted identity fails before database',async()=>{const h=handler({identity:false});assert.equal((await send(h)).status,401);assert.equal(h.calls.length,0)});
test('unavailable key fails closed',async()=>assert.equal((await send(handler({key:false}))).status,401));
test('tampered signed body fails without DB writes',async()=>{
 const h=handler(),r=request();r.rawBody=Buffer.from(r.rawBody.toString().replace('SAJU-960001','SAJU-960002'));r.headers['content-length']=String(r.rawBody.length);
 assert.equal((await send(h,r)).status,400);assert.equal(h.calls.length,0);
});
test('wrong content type rejected',async()=>{const r=request();r.headers['content-type']='text/plain';assert.equal((await send(handler(),r)).status,415)});
test('oversized payload rejected before DB',async()=>{const r=request();r.rawBody=Buffer.alloc(2500);assert.equal((await send(handler(),r)).status,413)});
test('framing ambiguity denied',async()=>{const r=request();r.headers['transfer-encoding']='chunked';assert.equal((await send(handler(),r)).status,400)});
test('wrong declared length denied',async()=>{const r=request();r.headers['content-length']='1';assert.equal((await send(handler(),r)).status,400)});
test('unrecognized route returns no information',async()=>{const r=request();r.url='/wrong';assert.equal((await send(handler(),r)).status,404)});
test('db unavailable gives outcome-unknown response, not accepted',async()=>{
 const h=handler({pool:{connect:async()=>{throw Error('DB_OFFLINE')},query:async()=>{}}});
 const r=await send(h);assert.equal(r.status,503);assert.equal(r.data.code,'RECEIPT_OUTCOME_UNKNOWN');
});
test('read status requires independent authenticated scope',async()=>{
 const pool={query:async()=>({rowCount:1,rows:[{receipt_digest:'b'.repeat(64)}]})};
 await assert.rejects(receiptStatus({pool,caseId:'SAJU-1',stage:'INTAKE',identity:{verified:true,enabled:true,relayId:'test-relay',scope:'make:receipt:write'}}),/UNAUTHORIZED_RELAY/);
 const x=await receiptStatus({pool,caseId:'SAJU-1',stage:'INTAKE',identity:{verified:true,enabled:true,relayId:'test-relay',scope:'make:receipt:read'}});
 assert.equal(x.recorded,true);assert.equal(x.receiptDigest,'b'.repeat(64));
});

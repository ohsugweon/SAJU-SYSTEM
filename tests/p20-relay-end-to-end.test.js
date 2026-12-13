'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {createReadOnlyRelay}=require('../src/integration/read-only-relay');
const {createRelayIngress,receiptStatus}=require('../src/integration/relay-ingress');
const {retryDecision}=require('../src/integration/make-execution-reader');
const {MAKE,STAGES}=require('../src/integration/make-bridge');
const pgUrl=process.env.TEST_DATABASE_URL;
const pg=pgUrl?require('pg'):null;
const file=p=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',p),'utf8');
const secret=Buffer.alloc(32,83),now=2000000000000,caseId='SAJU-200001';
const executions=STAGES.map((stage,i)=>({
 stage,scenarioId:MAKE[stage],executionId:(i+1).toString(16).repeat(32),
 evidenceDigest:createHash('sha256').update('SYNTHETIC:'+stage).digest('hex')
}));
function makeRequest(signed){
 const body=Buffer.from(signed.raw);
 return {url:'/internal/make/receipts',method:'POST',rawBody:body,headers:{
  ...signed.headers,'content-length':String(body.length)}};
}
function response(){
 return {status:null,data:null,writeHead(status){this.status=status},end(raw){this.data=JSON.parse(raw)}};
}
test('P20 P19→P16→P15→PostgreSQL: end to end, replay, lost response, no customer sends',{
 skip:!pgUrl?'Disposable PostgreSQL unavailable':false,timeout:60000
},async()=>{
 const root=new pg.Pool({connectionString:pgUrl,max:1});
 try{await root.query('CREATE SCHEMA IF NOT EXISTS p20_isolated')}finally{await root.end()}
 const pool=new pg.Pool({connectionString:pgUrl,max:8,options:'-c search_path=p20_isolated'});
 let makeReads=0, signingKeyReads=0, ingressKeyReads=0;
 try{
  await pool.query(file('001_core_schema.sql'));
  await pool.query(file('005_make_relay_receipts.sql'));
  await pool.query(file('006_make_execution_id_text.sql'));
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,subject_ref) VALUES($1,'SAJU','FREE_BASIC','P20_SYNTHETIC','synthetic')",[caseId]);
  const makeClient={async getExecution({scenarioId,executionId}){
   makeReads++;
   const e=executions.find(x=>x.scenarioId===scenarioId&&x.executionId===executionId);
   if(!e)throw Error('NO_SUCH_SYNTHETIC_EXECUTION');
   return {execution:{id:executionId,status:'success'},
    outputs:{caseId,stage:e.stage,evidenceDigest:e.evidenceDigest}};
  }};
  const relay=createReadOnlyRelay({
   makeClient,verifyRelayAuthority:async()=>({verified:true,enabled:true,scope:'make:execution:read',relayId:'internal-p20'}),
   resolveSigningKey:async()=>{signingKeyReads++;return {active:true,relayId:'internal-p20',keyId:'p20-key-1',secret}},
   randomNonce:(()=>{let n=0;return ()=>('p20_unique_nonce_'+(++n).toString().padStart(16,'0'))})(),
   clock:()=>now
  });
  const ingress=createRelayIngress({
   pool,verifyRelayClient:async()=>({verified:true,enabled:true,scope:'make:receipt:write',relayId:'internal-p20'}),
   resolveSecret:async()=>{ingressKeyReads++;return {active:true,relayId:'internal-p20',secret}},
   clock:()=>now
  });
  const signedReceipts=[];
  for(const e of executions){
   const signed=await relay({request:{},caseId,stage:e.stage,executionId:e.executionId});
   assert.equal(signed.ready,true);
   signedReceipts.push(signed);
   const r=response();await ingress(makeRequest(signed),r);
   assert.equal(r.status,202,'signed stage accepted in order');
   assert.equal(r.data.code,'ACCEPTED');
   assert.equal(r.data.notificationSent,false);
  }
  assert.equal(makeReads,4);
  assert.equal(signingKeyReads,4);
  assert.equal(ingressKeyReads,4);

  const recorded=await pool.query(
   'SELECT stage,execution_id FROM make_relay_receipts WHERE case_id=$1 ORDER BY receipt_id',[caseId]);
  assert.equal(recorded.rowCount,4);
  assert.deepEqual(recorded.rows.map(x=>x.stage),STAGES);
  assert.deepEqual(recorded.rows.map(x=>x.execution_id),executions.map(x=>x.executionId));

  // Simulate acknowledgement lost AFTER first commit: do not restart Make or sign a new receipt.
  const lostAck=signedReceipts[3];
  const repeated=response();await ingress(makeRequest(lostAck),repeated);
  assert.equal(repeated.status,409);
  assert.equal(repeated.data.code,'RECONCILIATION_REQUIRED');
  const status=await receiptStatus({pool,caseId,stage:'PDF_CREATED',
   identity:{verified:true,enabled:true,scope:'make:receipt:read',relayId:'internal-p20'}});
  assert.equal(status.recorded,true);
  assert.equal(status.receiptDigest,createHash('sha256').update(lostAck.raw).digest('hex'));
  assert.equal(retryDecision({receiptRecorded:status.recorded,makeResult:{verified:true},providerOutcomeKnown:false}).action,'NO_RETRY');
  assert.equal(makeReads,4,'never rerun or re-read Make after lost reply');

  const events=await pool.query("SELECT event_payload FROM workflow_events WHERE case_id=$1 AND event_type='MAKE_STAGE_CONFIRMED' ORDER BY event_id",[caseId]);
  assert.deepEqual(events.rows.map(x=>x.event_payload.stage),STAGES);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM delivery_outbox')).rows[0].n,0);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM stored_documents')).rows[0].n,0);
 }finally{await pool.end()}
});
test('P20 aborted Make result never produces a relay receipt',async()=>{
 let signingCalled=0;
 const relay=createReadOnlyRelay({
  makeClient:{getExecution:async()=>({execution:{id:'a'.repeat(32),status:'warning'}})},
  verifyRelayAuthority:async()=>({verified:true,enabled:true,scope:'make:execution:read',relayId:'internal-p20'}),
  resolveSigningKey:async()=>{signingCalled++;return {active:true,relayId:'internal-p20',keyId:'p20-key-1',secret}},
  clock:()=>now
 });
 const r=await relay({request:{},caseId,stage:'INTAKE',executionId:'a'.repeat(32)});
 assert.equal(r.ready,false);assert.equal(signingCalled,0);
});

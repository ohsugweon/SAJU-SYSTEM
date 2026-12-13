'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {reconcileMakeStage}=require('../src/integration/make-stage-reconciliation');
const {checkReportRelease}=require('../src/admin/report-release-review');
const {privacySafetyReview}=require('../src/privacy/privacy-safety');
const {dryRunDeploymentGate}=require('../src/deploy/deployment-dry-run');
const {finalAcceptanceReview}=require('../src/integration/final-acceptance');
const {MAKE}=require('../src/integration/make-bridge');
const dbUrl=process.env.TEST_DATABASE_URL,pg=dbUrl?require('pg'):null;
const CASE='SAJU-360001',NOW=2000000000000;
const migrations=['001_core_schema.sql','002_verified_payments.sql','004_report_review_events.sql','005_make_relay_receipts.sql','006_make_execution_id_text.sql'];
test('P32 read-only Make reconciliation does not call provider after receipt already recorded',async()=>{
 const pool={query:async()=>({rowCount:1,rows:[{receipt_digest:'a'.repeat(64)}]})};
 let calls=0;
 const result=await reconcileMakeStage({pool,caseId:CASE,stage:'INTAKE',
  executionId:'a'.repeat(32),identity:{verified:true,enabled:true,scope:'make:receipt:read',relayId:'synthetic'},
  makeClient:{getExecution:async()=>{calls++;throw Error('PROVIDER_SHOULD_NOT_RUN')}}});
 assert.equal(result.action,'NO_RETRY');assert.equal(calls,0);
 assert.equal(result.notificationSent,false);assert.equal(result.makeExecuted,false);
});
test('P32 missing provider bound outputs demands manual reconciliation, no replay',async()=>{
 const pool={query:async()=>({rowCount:0,rows:[]})};
 let calls=0;
 const result=await reconcileMakeStage({pool,caseId:CASE,stage:'INTAKE',
  executionId:'a'.repeat(32),identity:{verified:true,enabled:true,scope:'make:receipt:read',relayId:'synthetic'},
  makeClient:{getExecution:async()=>{calls++;return {execution:{id:'a'.repeat(32),status:'success'},outputs:null}}}});
 assert.equal(result.action,'RECONCILE_FIRST');assert.equal(calls,1);assert.equal(result.makeExecuted,false);
});
test('P32 unauthorized receipt status refuses any Make read',async()=>{
 let calls=0;await assert.rejects(reconcileMakeStage({pool:{query:async()=>({rowCount:0,rows:[]})},
  caseId:CASE,stage:'INTAKE',executionId:'a'.repeat(32),identity:{verified:false},
  makeClient:{getExecution:async()=>{calls++}}}),/UNAUTHORIZED_RELAY/);
 assert.equal(calls,0);
});
test('P35 deployment preflight rejects missing live proof without network work',async()=>{
 const r=await dryRunDeploymentGate({config:{},evidence:[],verifyEvidence:async()=>({verified:true})});
 assert.equal(r.deploy,false);assert.equal(r.operatorReview,false);assert(r.reasons.length>0);
});
test('P32-P36 real ephemeral PostgreSQL metadata, payment and withdrawal gates',{
 skip:!dbUrl?'No disposable PostgreSQL':false,timeout:60000},async()=>{
 const base=new pg.Pool({connectionString:dbUrl});
 try{await base.query('CREATE SCHEMA IF NOT EXISTS p36_isolated')}finally{await base.end()}
 const pool=new pg.Pool({connectionString:dbUrl,max:6,options:'-c search_path=p36_isolated'});
 try{
  for(const file of migrations)await pool.query(fs.readFileSync(path.resolve(__dirname,'../db/migrations',file),'utf8'));
  const sha=createHash('sha256').update('SYNTHETIC_P36_PDF_METADATA').digest('hex');
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,subject_ref) VALUES($1,'SAJU','PAID_DETAIL','PROCESSING','P36_SYNTHETIC','synthetic')",[CASE]);
  await pool.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES($1,'SERVICE',true,'synthetic-v1')",[CASE]);
  await pool.query("INSERT INTO retention_queue(case_id,expires_at) VALUES($1,'2040-01-01T00:00:00Z')",[CASE]);
  await pool.query("INSERT INTO verified_payments(case_id,amount_krw,status,verified_by,verified_at,evidence_ref) VALUES($1,9900,'VERIFIED','synthetic-operator',now(),'synthetic-bank')",[CASE]);
  await pool.query("INSERT INTO stored_documents(document_id,case_id,document_kind,object_storage_key,sha256_hex,approved_at) VALUES('00000000-0000-4000-8000-000000000036',$1,'REPORT_PDF','synthetic/p36/report.pdf',$2,now())",[CASE,sha]);
  await pool.query("INSERT INTO report_review_events(case_id,document_id,reviewer_ref,verified_sha256) VALUES($1,'00000000-0000-4000-8000-000000000036','synthetic-reviewer',$2)",[CASE,sha]);
  const good=await checkReportRelease({pool,caseId:CASE,expectedSha256:sha});
  assert.equal(good.ready,true);assert.equal(good.deliveryPermitted,false);
  assert.equal((await checkReportRelease({pool,caseId:CASE,expectedSha256:'f'.repeat(64)})).ready,false);
  const active=await privacySafetyReview({pool,caseId:CASE,now:new Date(NOW)});
  assert.equal(active.safe,true);assert.equal(active.automaticDeletion,false);
  const gate=await finalAcceptanceReview({pool,caseId:CASE,config:{},
   evidence:[],verifyEvidence:async()=>({verified:true}),nowMs:NOW});
  assert.equal(gate.goLive,false);assert(gate.blockers.includes('HUMAN_GO_LIVE_AUTHORIZATION_REQUIRED'));
  assert.equal(gate.customerMessagesSent,false);
  await pool.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES($1,'SERVICE',false,'synthetic-v2')",[CASE]);
  assert.equal((await checkReportRelease({pool,caseId:CASE,expectedSha256:sha})).ready,false);
  const withdrawn=await privacySafetyReview({pool,caseId:CASE,now:new Date(NOW)});
  assert.equal(withdrawn.safe,false);assert(withdrawn.reasons.includes('CONSENT_MISSING_OR_REVOKED'));
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM delivery_outbox')).rows[0].n,0);
 }finally{await pool.end()}
});

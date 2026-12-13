'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {caseContract,STAGES,MAKE,verifyPipeline}=require('../src/integration/make-bridge');
const {enqueueIntake}=require('../src/notifications/postgres-outbox');
const {approveCase}=require('../src/admin/approval-service');
const url=process.env.TEST_DATABASE_URL;
const pg=url?require('pg'):null;
const sql=p=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',p),'utf8');
const admin={enabled:true,role:'OWNER',subjectId:'synthetic-admin',mfaVerified:true,authAgeSeconds:5};
test('P14 isolated PostgreSQL synthetic 01→02→03A→03B, approval and no send',{
 skip:!url?'Disposable PostgreSQL unavailable':false,timeout:60000},async()=>{
 const bootstrap=new pg.Pool({connectionString:url,max:1});
 try{await bootstrap.query('CREATE SCHEMA IF NOT EXISTS p14_isolated')}finally{await bootstrap.end()}
 const pool=new pg.Pool({connectionString:url,max:6,options:'-c search_path=p14_isolated'});
 try{
  for(const migration of ['001_core_schema.sql','002_verified_payments.sql','004_report_review_events.sql'])
   await pool.query(sql(migration));
  const contract=caseContract({caseId:'SAJU-940001',sourceRow:940001,
   productLabel:'명리상담 유료 상세형 (9,900원)',consentVersion:'formal-v1'});
  const caseId=contract.caseId;
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref) VALUES($1,'SAJU',$2,'PENDING_REVIEW','SYNTHETIC_MAKE','940001','synthetic')",
   [caseId,contract.productCode]);
  await pool.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES($1,'SERVICE',true,'formal-v1')",[caseId]);
  await pool.query("INSERT INTO verified_payments(case_id,amount_krw,status,verified_by,verified_at,evidence_ref) VALUES($1,9900,'VERIFIED','synthetic-bank',NOW(),'synthetic-verified-evidence')",[caseId]);
  const res=await approveCase({pool,authenticate:async()=>admin,request:{},caseId,action:'APPROVE'});
  assert.equal(res.status,'APPROVED');
  const events=STAGES.map((stage,i)=>({stage,scenarioId:MAKE[stage],caseId,trustedSource:true,
   success:true,executionId:940100+i,evidenceDigest:createHash('sha256').update(stage+caseId).digest('hex')}));
  for(const e of events){
   const key=e.caseId+':MAKE:'+e.stage+':v1';
   const r=await pool.query('INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id',
    [caseId,'MAKE_STAGE_CONFIRMED',key,JSON.stringify({stage:e.stage,scenarioId:e.scenarioId,executionId:e.executionId,digest:e.evidenceDigest})]);
   assert.equal(r.rowCount,1);
   const duplicate=await pool.query('INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id',
    [caseId,'MAKE_STAGE_CONFIRMED',key,JSON.stringify({stage:e.stage,scenarioId:e.scenarioId,executionId:e.executionId,digest:e.evidenceDigest})]);
   assert.equal(duplicate.rowCount,0);
  }
  const pipeline=verifyPipeline({contract,receipts:events,serviceConsent:true,
   adminApproved:true,paymentVerified:true,pdfHashVerified:true,manualReportReviewed:true});
  assert.equal(pipeline.readyForManualHandoff,true);
  assert.equal(pipeline.providerInvoked,false);
  // An EMAIL READY queue is not actual sending and does not imply customer email success.
  const queued=await enqueueIntake(pool,{caseId,channel:'EMAIL'});
  assert.equal(queued.created,true);
  const outbox=await pool.query('SELECT status,attempts,provider_message_id FROM delivery_outbox WHERE case_id=$1',[caseId]);
  assert.equal(outbox.rows[0].status,'READY');
  assert.equal(outbox.rows[0].attempts,0);
  assert.equal(outbox.rows[0].provider_message_id,null);
  const count=await pool.query('SELECT count(*)::int n FROM workflow_events WHERE case_id=$1',[caseId]);
  assert.equal(count.rows[0].n,4);
 }finally{await pool.end()}
});

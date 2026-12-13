'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {enqueueIntake,claimIntake,recordOutcome,getStatus,keyFor}=require('../src/notifications/postgres-outbox');
const url=process.env.TEST_DATABASE_URL;
const pg=url?require('pg'):null;
const sql=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
async function caseInsert(pool,caseId,opts={}){
 await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref) VALUES($1,'SAJU','FREE_BASIC',$2,'TEST_P3',$3,'synthetic')",[caseId,opts.status||'RECEIVED',caseId]);
 await pool.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES ($1,'SERVICE',$2,'test'),($1,'SMS_NOTICE',$3,'test')",[caseId,opts.service!==false,opts.sms===true]);
}
test('P3 PostgreSQL real concurrent outbox, permissions, terminal state',{skip:!url?'Requires isolated TEST_DATABASE_URL':false,timeout:60000},async()=>{
 const bootstrap=new pg.Pool({connectionString:url,max:1});
 try {await bootstrap.query('CREATE SCHEMA IF NOT EXISTS p3_isolated')} finally {await bootstrap.end()}
 const pool=new pg.Pool({connectionString:url,max:8,options:'-c search_path=p3_isolated'});
 try{
  await pool.query(sql('db/migrations/001_core_schema.sql'));
  const id='SAJU-920001';await caseInsert(pool,id,{sms:true});
  const [a,b]=await Promise.all([enqueueIntake(pool,{caseId:id,channel:'EMAIL'}),enqueueIntake(pool,{caseId:id,channel:'EMAIL'})]);
  assert.equal([a,b].filter(x=>x.created).length,1,'only one enqueue succeeds');
  const sms=await enqueueIntake(pool,{caseId:id,channel:'SMS'});assert.equal(sms.created,true);
  const key=keyFor(id,'EMAIL');
  const [first,second]=await Promise.all([claimIntake(pool,key),claimIntake(pool,key)]);
  assert.equal([first,second].filter(x=>x.claimed).length,1,'only one claim succeeds');
  assert.equal((await getStatus(pool,key)).attempts,1);
  await recordOutcome(pool,{key,outcome:'SENT',providerReference:'synthetic-provider-001'});
  assert.equal((await getStatus(pool,key)).status,'SENT');
  assert.equal((await claimIntake(pool,key)).claimed,false,'sent must not re-claim');
  await assert.rejects(recordOutcome(pool,{key,outcome:'SENT',providerReference:'synthetic-provider-001'}),/NOT_CLAIMED/);
  const smsKey=keyFor(id,'SMS');
  assert.equal((await claimIntake(pool,smsKey)).claimed,true);
  await recordOutcome(pool,{key:smsKey,outcome:'UNKNOWN'});
  assert.equal((await claimIntake(pool,smsKey)).claimed,false,'unknown must not automatically retry');
  const invalid='SAJU-920002';await caseInsert(pool,invalid,{sms:false});
  await assert.rejects(enqueueIntake(pool,{caseId:invalid,channel:'SMS'}),/SMS_CONSENT_REQUIRED/);
  assert.equal((await enqueueIntake(pool,{caseId:invalid,channel:'EMAIL'})).created,true,'SMS refusal cannot block email');
  const cancelled='SAJU-920003';await caseInsert(pool,cancelled,{status:'CANCELLED',sms:true});
  await assert.rejects(enqueueIntake(pool,{caseId:cancelled,channel:'EMAIL'}),/CASE_NOT_ELIGIBLE/);
  const denied='SAJU-920004';await caseInsert(pool,denied,{service:false});
  await assert.rejects(enqueueIntake(pool,{caseId:denied,channel:'EMAIL'}),/CONSENT_REQUIRED/);
  const count=await pool.query("SELECT count(*)::int AS n FROM delivery_outbox WHERE case_id=$1 AND event_type='INTAKE'",[id]);
  assert.equal(count.rows[0].n,2,'one delivery per channel');
 }finally{await pool.end()}
});
test('invalid keys rejected without database',async()=>{
 const pool={query:async()=>{throw Error('SHOULD_NOT_CALL')}};
 await assert.rejects(claimIntake(pool,'evil'),/INVALID_KEY/);
 await assert.rejects(recordOutcome(pool,{key:'evil',outcome:'SENT'}),/INVALID_KEY/);
 await assert.rejects(getStatus(pool,'evil'),/INVALID_KEY/);
});
test('provider acceptance requires reference',async()=>{
 const pool={query:async()=>{throw Error('SHOULD_NOT_CALL')}};
 await assert.rejects(recordOutcome(pool,{key:'SAJU-920001:INTAKE:email:v1',outcome:'SENT'}),/REFERENCE_REQUIRED/);
});

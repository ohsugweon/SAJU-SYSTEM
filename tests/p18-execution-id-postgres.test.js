'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {signature,acceptSignedReceipt}=require('../src/integration/signed-make-receipt');
const url=process.env.TEST_DATABASE_URL,pg=url?require('pg'):null;
const read=p=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',p),'utf8');
const secret=Buffer.alloc(32,51),nowMs=2000000000000;
function signed(stage,scenarioId,executionId,nonce){
 const raw=JSON.stringify({caseId:'SAJU-980001',stage,scenarioId,executionId,evidenceDigest:createHash('sha256').update(stage).digest('hex'),success:true});
 const timestamp=String(nowMs);return {secret,raw,timestamp,nonce,nowMs,signatureHex:signature({secret,raw,timestamp,nonce})};
}
test('P18 PostgreSQL preserves legacy bigint records then accepts opaque IDs and rejects replay',{skip:!url?'No isolated Postgres':false,timeout:60000},async()=>{
 const admin=new pg.Pool({connectionString:url,max:1});
 try{await admin.query('CREATE SCHEMA IF NOT EXISTS p18_isolated')}finally{await admin.end()}
 const pool=new pg.Pool({connectionString:url,max:6,options:'-c search_path=p18_isolated'});
 try{
  await pool.query(read('001_core_schema.sql'));
  await pool.query(read('005_make_relay_receipts.sql'));
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,subject_ref) VALUES('SAJU-980001','SAJU','FREE_BASIC','P18_TEST','synthetic')");
  const nonceHash=createHash('sha256').update('legacy').digest('hex');
  await pool.query("INSERT INTO make_relay_receipts(case_id,stage,scenario_id,execution_id,nonce_hash,receipt_digest) VALUES('SAJU-980001','INTAKE',8880453,980001,$1,$2)",[nonceHash,'a'.repeat(64)]);
  await pool.query("INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES('SAJU-980001','MAKE_STAGE_CONFIRMED','SAJU-980001:MAKE:INTAKE:v1',$1::jsonb)",[JSON.stringify({stage:'INTAKE',scenarioId:8880453,executionId:980001,digest:'a'.repeat(64)})]);
  await pool.query(read('006_make_execution_id_text.sql'));
  let rows=await pool.query("SELECT execution_id,pg_typeof(execution_id)::text AS typ FROM make_relay_receipts WHERE case_id='SAJU-980001'");
  assert.equal(rows.rows[0].execution_id,'980001');
  assert.equal(rows.rows[0].typ,'text');
  const e=signed('CALCULATION',8882625,'b'.repeat(32),'p18_nonce_12345678901');
  const [a,b]=await Promise.allSettled([acceptSignedReceipt({pool,...e}),acceptSignedReceipt({pool,...e})]);
  assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);
  assert.equal([a,b].filter(x=>x.status==='rejected').length,1);
  rows=await pool.query("SELECT execution_id FROM make_relay_receipts WHERE stage='CALCULATION'");
  assert.equal(rows.rows[0].execution_id,'b'.repeat(32));
  await assert.rejects(pool.query("INSERT INTO make_relay_receipts(case_id,stage,scenario_id,execution_id,nonce_hash,receipt_digest) VALUES('SAJU-980001','AI_REVIEW',8951412,'bad-id',$1,$2)",['c'.repeat(64),'d'.repeat(64)]),e=>e.code==='23514');
  const out=await pool.query('SELECT count(*)::int AS n FROM delivery_outbox');
  assert.equal(out.rows[0].n,0);
 }finally{await pool.end()}
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const dbUrl=process.env.TEST_DATABASE_URL;
const pg=dbUrl?require('pg'):null;
const migration=(n)=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',n),'utf8');
test('P5 isolated PostgreSQL migration 001-003 and integrity checks',{
  skip:!dbUrl?'isolated PostgreSQL not configured':false,timeout:60000
},async()=>{
 const admin=new pg.Pool({connectionString:dbUrl,max:1});
 try{await admin.query('CREATE SCHEMA IF NOT EXISTS p5_isolated')}finally{await admin.end()}
 const pool=new pg.Pool({connectionString:dbUrl,max:3,options:'-c search_path=p5_isolated'});
 try{
   for(const f of ['001_core_schema.sql','002_verified_payments.sql','003_mbti_public_tracking.sql'])await pool.query(migration(f));
   const tables=await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='p5_isolated'");
   for(const expected of ['counsel_cases','delivery_outbox','verified_payments','mbti_assessment_tracking','public_counseling_tracking'])
     assert(tables.rows.some(row=>row.tablename===expected),expected+' missing');
   await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,source_record_id,subject_ref) VALUES ('MBTI-990001','MBTI','ASSESSMENT','P5_TEST','synthetic-1','dummy')");
   await pool.query("INSERT INTO mbti_assessment_tracking(case_id,provider_code) VALUES ('MBTI-990001','TEST_PROVIDER')");
   let result=await pool.query("SELECT state FROM mbti_assessment_tracking WHERE case_id='MBTI-990001'");
   assert.equal(result.rows[0].state,'RECEIVED');
   await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,source_record_id,subject_ref) VALUES ('PSY-990001','PSY','PUBLIC_COUNSELING','P5_TEST','synthetic-2','dummy')");
   await assert.rejects(pool.query("INSERT INTO public_counseling_tracking(case_id,state) VALUES ('PSY-990001','PUBLIC')"),e=>e.code==='23514');
   await pool.query("INSERT INTO public_counseling_tracking(case_id) VALUES ('PSY-990001')");
   result=await pool.query("SELECT state FROM public_counseling_tracking WHERE case_id='PSY-990001'");
   assert.equal(result.rows[0].state,'PRIVATE_RECEIVED');
 }finally{await pool.end()}
});

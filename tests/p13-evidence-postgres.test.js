'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {verifyPayment,reviewReport}=require('../src/admin/evidence-review');
const dbUrl=process.env.TEST_DATABASE_URL;
const pg=dbUrl?require('pg'):null;
const sql=x=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',x),'utf8');
const actor={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:5,subjectId:'reviewer-synthetic'};
test('P13 PostgreSQL transaction: bank verified and PDF evidence auditable',{skip:!dbUrl?'No disposable PostgreSQL':false,timeout:60000},async()=>{
 const root=new pg.Pool({connectionString:dbUrl,max:1});
 try{await root.query('CREATE SCHEMA IF NOT EXISTS p13_isolated')}finally{await root.end()}
 const pool=new pg.Pool({connectionString:dbUrl,max:4,options:'-c search_path=p13_isolated'});
 try{
  for(const f of ['001_core_schema.sql','002_verified_payments.sql','004_report_review_events.sql'])await pool.query(sql(f));
  const id='SAJU-930001',doc='00000000-0000-4000-8000-000000000013';
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,subject_ref) VALUES($1,'SAJU','PAID_DETAIL','PENDING_REVIEW','TEST_P13','synthetic')",[id]);
  await pool.query("INSERT INTO verified_payments(case_id,amount_krw,status) VALUES($1,9900,'PENDING')",[id]);
  const args={pool,authenticate:async()=>actor,request:{},caseId:id,evidenceRef:'test-bank-ref-1',
    bankEvidenceVerifier:async({caseId,evidenceRef,expectedAmount})=>({verified:true,caseId,evidenceRef,amountKrw:expectedAmount})};
  const [a,b]=await Promise.allSettled([verifyPayment(args),verifyPayment(args)]);
  assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);
  const p=await pool.query('SELECT status,amount_krw,verified_by FROM verified_payments WHERE case_id=$1',[id]);
  assert.equal(p.rows[0].status,'VERIFIED');assert.equal(p.rows[0].verified_by,actor.subjectId);
  await pool.query("UPDATE counsel_cases SET status='PROCESSING' WHERE case_id=$1",[id]);
  await pool.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES($1,'SERVICE',true,'test-v1')",[id]);
  const bytes=Buffer.from('%PDF-1.4\nsynthetic fixture %%EOF');
  const sha=createHash('sha256').update(bytes).digest('hex');
  await pool.query("INSERT INTO stored_documents(document_id,case_id,document_kind,object_storage_key,sha256_hex) VALUES($1,$2,'REPORT_PDF',$3,$4)",[doc,id,'synthetic/test.pdf',sha]);
  const result=await reviewReport({pool,authenticate:async()=>actor,request:{},caseId:id,documentId:doc,
    readApprovedDocument:async()=>bytes});
  assert.equal(result.hashVerified,true);
  const recorded=await pool.query('SELECT reviewer_ref,verified_sha256 FROM report_review_events WHERE case_id=$1',[id]);
  assert.equal(recorded.rowCount,1);assert.equal(recorded.rows[0].verified_sha256.trim(),sha);
  await assert.rejects(reviewReport({pool,authenticate:async()=>actor,caseId:id,documentId:doc,
    readApprovedDocument:async()=>bytes}),/DOCUMENT_ALREADY_REVIEWED/);
  const audit=await pool.query("SELECT action FROM audit_events WHERE case_id=$1 ORDER BY audit_id",[id]);
  assert.deepEqual(audit.rows.map(x=>x.action),['BANK_PAYMENT_VERIFIED','REPORT_PDF_REVIEWED']);
 }finally{await pool.end()}
});

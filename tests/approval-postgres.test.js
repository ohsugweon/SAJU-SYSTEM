'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {approveCase}=require('../src/admin/approval-service');
const dbUrl=process.env.TEST_DATABASE_URL;
const owner={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:5,subjectId:'integration-admin'};
const pg=dbUrl?require('pg'):null;
function file(p){return fs.readFileSync(path.resolve(__dirname,'..',p),'utf8')}
function cid(n){return 'SAJU-'+(910000+n)}
async function record(pool,id,product,status,{consent=true,payment=false,amount=9900,document=false}={}) {
 await pool.query('INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref) VALUES ($1,$2,$3,$4,$5,$6,$7)',[id,'SAJU',product,status,'TEST_P2',id,'synthetic']);
 await pool.query('INSERT INTO consent_records(case_id,purpose,granted,policy_version) VALUES ($1,$2,$3,$4)',[id,'SERVICE',consent,'test-v1']);
 if(payment)await pool.query('INSERT INTO verified_payments(case_id,amount_krw,status,verified_by,verified_at,evidence_ref) VALUES ($1,$2,$3,$4,NOW(),$5)',[id,amount,'VERIFIED','synthetic-reviewer','TEST_REF_ONLY']);
 if(document)await pool.query("INSERT INTO stored_documents(document_id,case_id,document_kind,object_storage_key,sha256_hex,approved_at) VALUES ('00000000-0000-4000-8000-000000000001',$1,'REPORT_PDF',$2,$3,NOW())",[id,id+'/synthetic.pdf','a'.repeat(64)]);
}
async function attempt(pool,id,action='APPROVE'){
 try{return {value:await approveCase({pool,authenticate:async()=>owner,request:{},caseId:id,action})}}
 catch(error){return {error:error.code||error.message}}
}
test('P2 PostgreSQL integration: transaction, concurrent approval and refusal cases',{skip:!dbUrl?'TEST_DATABASE_URL not configured':false,timeout:60000},async()=>{
 const pool=new pg.Pool({connectionString:dbUrl,max:5});
 try{
  await pool.query(file('db/migrations/001_core_schema.sql'));
  await pool.query(file('db/migrations/002_verified_payments.sql'));
  const id1=cid(1);
  await record(pool,id1,'PAID_DETAIL','PENDING_REVIEW',{consent:true,payment:true});
  const [one,two]=await Promise.all([attempt(pool,id1),attempt(pool,id1)]);
  assert.equal([one,two].filter(r=>r.value?.status==='APPROVED').length,1);
  assert.equal([one,two].filter(r=>r.error==='INVALID_STATE').length,1);
  const audit=await pool.query('SELECT count(*)::int n FROM audit_events WHERE case_id=$1 AND action=$2',[id1,'APPROVE']);
  assert.equal(audit.rows[0].n,1);

  const id2=cid(2);
  await record(pool,id2,'PAID_DETAIL','PENDING_REVIEW',{consent:true});
  assert.equal((await attempt(pool,id2)).error,'PAYMENT_UNVERIFIED');
  const id3=cid(3);
  await record(pool,id3,'FREE_BASIC','PENDING_REVIEW',{consent:false});
  assert.equal((await attempt(pool,id3)).error,'CONSENT_INACTIVE');
  const id4=cid(4);
  await record(pool,id4,'FREE_BASIC','PENDING_REVIEW',{consent:true});
  assert.equal((await attempt(pool,id4)).value.status,'APPROVED');
  const id5=cid(5);
  await record(pool,id5,'FREE_BASIC','PROCESSING',{consent:true});
  assert.equal((await attempt(pool,id5,'RESULT_READY')).error,'REPORT_UNVERIFIED');
 }finally{await pool.end()}
});

'use strict';
// P24 CI ONLY: creates and checks disposable, entirely synthetic databases.
// Never point TEST_DATABASE_URL or arguments at a production database.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {Pool}=require('pg');
const URL_BASE='postgresql://saju_ci:synthetic_ci_password@127.0.0.1:5432/';
const DATABASES=Object.freeze(['p24_synthetic_source','p24_synthetic_restored']);
const TABLES=Object.freeze([
 'counsel_cases','case_secrets','consent_records','workflow_events',
 'delivery_outbox','stored_documents','audit_events','retention_queue',
 'verified_payments','mbti_assessment_tracking','public_counseling_tracking',
 'report_review_events','make_relay_receipts','admin_authorities','admin_sessions',
 'admin_authority_audit','admin_oidc_states','admin_login_audit'
]);
const connection=db=>URL_BASE+db;
async function initialize(){
 const pool=new Pool({connectionString:connection('saju_test')});
 try {
  for(const db of DATABASES){
   const exists=await pool.query('SELECT 1 FROM pg_database WHERE datname=$1',[db]);
   if(exists.rowCount!==0)throw Error('P24_REQUIRES_FRESH_DATABASES');
   await pool.query('CREATE DATABASE '+db);
  }
 }finally{await pool.end()}
 const source=new Pool({connectionString:connection(DATABASES[0])});
 try{
  for(let n=1;n<=8;n++){
   const p=path.resolve(__dirname,'../db/migrations/'+String(n).padStart(3,'0')+'_');
   const file=fs.readdirSync(path.dirname(p)).find(v=>v.startsWith(path.basename(p))&&v.endsWith('.sql'));
   assert.ok(file,'migration '+n);
   await source.query(fs.readFileSync(path.join(path.dirname(p),file),'utf8'));
  }
  const caseId='SAJU-240001',docId='00000000-0000-4000-8000-000000000024';
  await source.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref) VALUES($1,'SAJU','PAID_DETAIL','PENDING_REVIEW','P24_SYNTHETIC','fixture-24','synthetic')",[caseId]);
  await source.query('INSERT INTO case_secrets(case_id,ciphertext,encryption_key_id) VALUES($1,$2,$3)',
   [caseId,Buffer.from('FAKE_NON_PERSONAL_BYTES'),'synthetic-key-only']);
  await source.query("INSERT INTO consent_records(case_id,purpose,granted,policy_version,evidence_ref) VALUES($1,'SERVICE',true,'synthetic-v1','test-consent')",[caseId]);
  await source.query("INSERT INTO verified_payments(case_id,amount_krw,status,verified_by,verified_at,evidence_ref) VALUES($1,9900,'VERIFIED','fake-bank-check',NOW(),'synthetic-bank-proof')",[caseId]);
  await source.query("INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,'MAKE_STAGE_CONFIRMED','p24-stage-intake',$2)",[caseId,JSON.stringify({stage:'INTAKE',scenarioId:8880453,executionId:'a'.repeat(32)})]);
  await source.query("INSERT INTO delivery_outbox(delivery_key,case_id,event_type,channel,status) VALUES('synthetic-p24-intake',$1,'INTAKE','EMAIL','READY')",[caseId]);
  const hash=crypto.createHash('sha256').update('SYNTHETIC_PDF_BYTES_NOT_ACTUAL_FILE').digest('hex');
  await source.query("INSERT INTO stored_documents(document_id,case_id,document_kind,object_storage_key,sha256_hex) VALUES($1,$2,'REPORT_PDF','p24/synthetic/metadata-only.pdf',$3)",[docId,caseId,hash]);
  await source.query("INSERT INTO report_review_events(case_id,document_id,reviewer_ref,verified_sha256) VALUES($1,$2,'synthetic-reviewer',$3)",[caseId,docId,hash]);
  await source.query("INSERT INTO audit_events(case_id,actor_type,action,result) VALUES($1,'ADMIN','P24_SYNTHETIC_AUDIT','SUCCESS')",[caseId]);
  await source.query("INSERT INTO retention_queue(case_id,expires_at) VALUES($1,'2030-01-01T00:00:00Z')",[caseId]);
  await source.query("INSERT INTO make_relay_receipts(case_id,stage,scenario_id,execution_id,nonce_hash,receipt_digest) VALUES($1,'INTAKE',8880453,$2,$3,$4)",
   [caseId,'a'.repeat(32),'b'.repeat(64),'c'.repeat(64)]);
  await source.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,subject_ref) VALUES('MBTI-240001','MBTI','NONE','RECEIVED','P24_SYNTHETIC','synthetic')");
  await source.query("INSERT INTO mbti_assessment_tracking(case_id,state,provider_code) VALUES('MBTI-240001','RECEIVED','SYNTHETIC')");
  await source.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,subject_ref) VALUES('PSY-240001','PSY','NONE','RECEIVED','P24_SYNTHETIC','synthetic')");
  await source.query("INSERT INTO public_counseling_tracking(case_id,state) VALUES('PSY-240001','PRIVATE_RECEIVED')");
  await source.query("INSERT INTO admin_authorities(subject_id,role,enabled,session_not_before_ms) VALUES('synthetic-p24-admin','OWNER',true,0)");
  await source.query("INSERT INTO admin_sessions(token_hash,subject_id,role,csrf_hash,auth_time_ms,expires_at_ms) VALUES($1,'synthetic-p24-admin','OWNER',$2,1000000000000,2000000000000)",['d'.repeat(64),'e'.repeat(64)]);
  await source.query("INSERT INTO admin_authority_audit(subject_id,actor_subject_id,previous_role,next_role,previous_enabled,next_enabled,action) VALUES('synthetic-p24-admin','synthetic-p24-admin','OWNER','OWNER',true,true,'FORCE_LOGOUT')");
  await source.query("INSERT INTO admin_oidc_states(state_hash,nonce,code_verifier,browser_hash,expires_at_ms) VALUES($1,$2,$3,$4,2000000000000)",['f'.repeat(64),'n'.repeat(43),'v'.repeat(43),'a'.repeat(64)]);
  await source.query("INSERT INTO admin_login_audit(event_type,state_hash) VALUES('START',$1)",['f'.repeat(64)]);
 }finally{await source.end()}
}
async function fingerprint(pool){
 const metadata={};let nonempty=0;
 for(const table of TABLES){
  const q=await pool.query('SELECT to_jsonb(t) AS record FROM '+table+' t ORDER BY to_jsonb(t)::text');
  const records=q.rows.map(v=>v.record);
  const digest=crypto.createHash('sha256').update(JSON.stringify(records)).digest('hex');
  metadata[table]={count:records.length,digest};
  nonempty+=records.length;
 }
 return {tables:metadata,nonempty};
}
async function verify(){
 const from=new Pool({connectionString:connection(DATABASES[0])});
 const to=new Pool({connectionString:connection(DATABASES[1])});
 try {
  const [first,second]=await Promise.all([fingerprint(from),fingerprint(to)]);
  assert.deepEqual(second,first,'full schema table data hashes must be identical');
  assert.equal(Object.keys(first.tables).length,18);
  assert.equal(first.tables.case_secrets.count,1);
  assert.equal(first.tables.verified_payments.count,1);
  assert.equal(first.tables.consent_records.count,1);
  assert.equal(first.tables.audit_events.count,1);
  assert.equal(first.tables.make_relay_receipts.count,1);
  assert.equal(first.tables.stored_documents.count,1);
  assert.equal(first.tables.admin_authorities.count,1);
  assert.equal(first.tables.admin_sessions.count,1);
  assert.equal(first.tables.admin_authority_audit.count,1);
  assert.equal(first.tables.admin_oidc_states.count,1);
  assert.equal(first.tables.admin_login_audit.count,1);
  assert.equal(first.tables.mbti_assessment_tracking.count,1);
  assert.equal(first.tables.public_counseling_tracking.count,1);
  const out=await to.query("SELECT status,attempts,provider_message_id FROM delivery_outbox");
  assert.equal(out.rows[0].status,'READY');assert.equal(out.rows[0].attempts,0);
  assert.equal(out.rows[0].provider_message_id,null);
  const seq=await to.query("SELECT nextval(pg_get_serial_sequence('audit_events','audit_id')) AS val");
  assert.ok(Number(seq.rows[0].val)>1,'sequence state must be restored too');
  const noReal=await to.query("SELECT count(*)::int AS n FROM counsel_cases WHERE source_system <> 'P24_SYNTHETIC'");
  assert.equal(noReal.rows[0].n,0);
  process.stdout.write('P24_OFFICIAL_PG_RESTORE_VERIFIED tables=18 synthetic_records='+first.nonempty+' customer_messages=0\n');
 }finally{await Promise.all([from.end(),to.end()])}
}
const task=process.argv[2];
if(!['init','verify'].includes(task)||process.env.P24_SYNTHETIC_ONLY!=='1')
 throw Error('P24_CI_ONLY');
(task==='init'?initialize():verify()).catch(e=>{process.stderr.write('P24_CHECK_FAILED '+e.message+'\n');process.exitCode=1});

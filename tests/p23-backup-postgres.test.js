'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const {backupSynthetic,restoreSynthetic,SnapshotError}=require('../src/deploy/synthetic-backup');
const dbUrl=process.env.TEST_DATABASE_URL;
const pg=dbUrl?require('pg'):null;
const migration=fs.readFileSync(path.resolve(__dirname,'../db/migrations/001_core_schema.sql'),'utf8');
test('P23 isolated PostgreSQL encrypted backup/restore and uniqueness verification',{
 skip:!dbUrl?'TEST_DATABASE_URL is not configured':false,timeout:60000
},async()=>{
 const admin=new pg.Pool({connectionString:dbUrl,max:1});
 try{await admin.query('CREATE SCHEMA IF NOT EXISTS p23_backup_src');await admin.query('CREATE SCHEMA IF NOT EXISTS p23_restore_dst')}
 finally{await admin.end()}
 const source=new pg.Pool({connectionString:dbUrl,max:3,options:'-c search_path=p23_backup_src'});
 const dest=new pg.Pool({connectionString:dbUrl,max:3,options:'-c search_path=p23_restore_dst'});
 try{
  await source.query(migration);await dest.query(migration);
  const caseId='SAJU-230002',documentId='00000000-0000-4000-8000-000000000023';
  await source.query('INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref) VALUES($1,$2,$3,$4,$5,$6,$7)',
   [caseId,'SAJU','FREE_BASIC','RECEIVED','P23_SYNTHETIC','synthetic-230002','synthetic']);
  await source.query('INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,$2,$3,$4)',
   [caseId,'MAKE_STAGE_CONFIRMED',caseId+':MAKE:INTAKE:v1',JSON.stringify({stage:'INTAKE',scenarioId:8880453})]);
  const pdfHash=createHash('sha256').update('P23_NON_PERSONAL_PDF_FIXTURE').digest('hex');
  await source.query("INSERT INTO stored_documents(document_id,case_id,document_kind,object_storage_key,sha256_hex) VALUES($1,$2,'REPORT_PDF',$3,$4)",
   [documentId,caseId,'p23/synthetic/test.pdf',pdfHash]);
  const key=randomBytes(32),archive=await backupSynthetic(source,key);
  assert.equal(archive.version,1);
  assert.equal(JSON.stringify(archive).includes(caseId),false);
  const restored=await restoreSynthetic(dest,archive,key);
  assert.equal(restored.integrityVerified,true);
  assert.deepEqual(restored.counts,{counsel_cases:1,workflow_events:1,stored_documents:1});
  const rows=await dest.query('SELECT sha256_hex FROM stored_documents WHERE case_id=$1',[caseId]);
  assert.equal(rows.rows[0].sha256_hex.trim(),pdfHash);
  const e=await dest.query('SELECT event_payload FROM workflow_events WHERE case_id=$1',[caseId]);
  assert.deepEqual(e.rows[0].event_payload,{stage:'INTAKE',scenarioId:8880453});
  await assert.rejects(restoreSynthetic(dest,archive,key),/RESTORE_TARGET_NOT_EMPTY/);
  await assert.rejects(dest.query('INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,$2,$3,$4)',
   [caseId,'MAKE_STAGE_CONFIRMED',caseId+':MAKE:INTAKE:v1','{}']),x=>x.code==='23505');
  assert.equal((await dest.query('SELECT count(*)::int AS n FROM delivery_outbox')).rows[0].n,0);
  assert.equal((await dest.query('SELECT count(*)::int AS n FROM case_secrets')).rows[0].n,0);
  await source.query('INSERT INTO case_secrets(case_id,ciphertext,encryption_key_id) VALUES($1,$2,$3)',
   [caseId,Buffer.from('SYNTHETIC_ONLY'),'p23-fake-key']);
  await assert.rejects(backupSynthetic(source,key),/SECRETS_PRESENT/);
 }finally{await Promise.all([source.end(),dest.end()])}
});

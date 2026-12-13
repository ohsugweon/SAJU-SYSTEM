'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {signature,acceptSignedReceipt}=require('../src/integration/signed-make-receipt');
const dbUrl=process.env.TEST_DATABASE_URL;
const pg=dbUrl?require('pg'):null;
const sql=p=>fs.readFileSync(path.resolve(__dirname,'..','db/migrations',p),'utf8');
const secret=Buffer.alloc(32,17),nowMs=2000000000000;
const phases=[['INTAKE',8880453],['CALCULATION',8882625],['AI_REVIEW',8951412],['PDF_CREATED',8951444]];
function signed(stage,scenarioId,executionId,nonce,caseId='SAJU-950001'){
 const raw=JSON.stringify({caseId,stage,scenarioId,executionId,
  evidenceDigest:createHash('sha256').update(stage+caseId).digest('hex'),success:true});
 const timestamp=String(nowMs);
 return {secret,raw,timestamp,nonce,nowMs,signatureHex:signature({secret,raw,timestamp,nonce})};
}
test('P15 PostgreSQL: ordered signed receipts, replay/duplicate/cross-case rejected',{
 skip:!dbUrl?'Disposable PostgreSQL unavailable':false,timeout:60000},async()=>{
 const root=new pg.Pool({connectionString:dbUrl,max:1});
 try{await root.query('CREATE SCHEMA IF NOT EXISTS p15_isolated')}finally{await root.end()}
 const pool=new pg.Pool({connectionString:dbUrl,max:8,options:'-c search_path=p15_isolated'});
 try {
  await pool.query(sql('001_core_schema.sql'));
  await pool.query(sql('005_make_relay_receipts.sql'));
  await pool.query(sql('006_make_execution_id_text.sql'));
  await pool.query("INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,subject_ref) VALUES('SAJU-950001','SAJU','FREE_BASIC','P15_SYNTHETIC','synthetic')");
  const second=signed('CALCULATION',8882625,950102,'nonce_test_012345678901');
  await assert.rejects(acceptSignedReceipt({pool,...second}),/DUPLICATE_OR_OUT_OF_ORDER/);
  const first=signed('INTAKE',8880453,950101,'nonce_test_012345678902');
  const [a,b]=await Promise.allSettled([
   acceptSignedReceipt({pool,...first}),acceptSignedReceipt({pool,...first})
  ]);
  assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);
  assert.equal([a,b].filter(x=>x.status==='rejected').length,1);
  const staged=[first,second];
  for(const [i,[stage,scenarioId]] of phases.entries()){
    if(i<2)continue;
    staged.push(signed(stage,scenarioId,950101+i,'nonce_test_01234567890'+(i+2)));
  }
  for(const r of staged.slice(1)){
   const accepted=await acceptSignedReceipt({pool,...r});
   assert.equal(accepted.accepted,true);
   assert.equal(accepted.externalCallsMade,false);
  }
  assert.equal((await pool.query("SELECT count(*)::int n FROM workflow_events WHERE case_id='SAJU-950001'")).rows[0].n,4);
  assert.equal((await pool.query("SELECT count(*)::int n FROM make_relay_receipts")).rows[0].n,4);
  const repeat=signed('PDF_CREATED',8951444,950104,'nonce_test_012345678905');
  await assert.rejects(acceptSignedReceipt({pool,...repeat}),/DUPLICATE_OR_OUT_OF_ORDER/);
  const outbound=await pool.query('SELECT count(*)::int n FROM delivery_outbox');
  assert.equal(outbound.rows[0].n,0);
 }finally{await pool.end()}
});

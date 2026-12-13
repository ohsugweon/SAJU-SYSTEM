'use strict';
// P23: SYNTHETIC ONLY, narrowly scoped encrypted logical fixture snapshot.
// NOT a full PostgreSQL/physical backup or a substitute for pg_dump/PITR.
const {randomBytes,createHash,createCipheriv,createDecipheriv}=require('node:crypto');
const TABLES=Object.freeze({
 counsel_cases:Object.freeze(['case_id','case_kind','product_code','status','source_system','source_record_id','subject_ref']),
 workflow_events:Object.freeze(['case_id','event_type','event_key','event_payload']),
 stored_documents:Object.freeze(['document_id','case_id','document_kind','object_storage_key','sha256_hex'])
});
const ORDER=['counsel_cases','workflow_events','stored_documents'];
const AAD=Buffer.from('SAJU-P23-SYNTHETIC-SNAPSHOT-V1');
const MAX_ROWS=100;
class SnapshotError extends Error{constructor(code){super(code);this.code=code}}
const sha=x=>createHash('sha256').update(x).digest('hex');
function validKey(key){if(!Buffer.isBuffer(key)||key.length!==32)throw new SnapshotError('BACKUP_KEY_REQUIRED')}
function checkRows(data){
 if(!data||Object.keys(data).sort().join('|')!==[...ORDER].sort().join('|'))
  throw new SnapshotError('INVALID_SNAPSHOT_SCHEMA');
 const cases=new Set();
 for(const table of ORDER){
  if(!Array.isArray(data[table])||data[table].length>MAX_ROWS)throw new SnapshotError('INVALID_SNAPSHOT_ROWS');
  for(const row of data[table]){
   if(!row||Object.keys(row).sort().join('|')!==[...TABLES[table]].sort().join('|'))
    throw new SnapshotError('INVALID_SNAPSHOT_ROW');
  }
 }
 for(const c of data.counsel_cases){
  if(c.source_system!=='P23_SYNTHETIC'||c.subject_ref!=='synthetic'||
   typeof c.case_id!=='string'||!/^SAJU-[0-9]{1,20}$/.test(c.case_id)||cases.has(c.case_id))
   throw new SnapshotError('REAL_DATA_OR_DUPLICATE_FORBIDDEN');
  cases.add(c.case_id);
 }
 if(!cases.size)throw new SnapshotError('EMPTY_SNAPSHOT');
 for(const e of data.workflow_events){
  if(!cases.has(e.case_id)||typeof e.event_key!=='string'||!/^[a-zA-Z0-9:_-]{1,120}$/.test(e.event_key)||
   !e.event_payload||typeof e.event_payload!=='object'||Array.isArray(e.event_payload)||
   JSON.stringify(e.event_payload).length>500)
   throw new SnapshotError('INVALID_EVENT');
 }
 for(const d of data.stored_documents){
  if(!cases.has(d.case_id)||typeof d.sha256_hex!=='string'||!/^[0-9a-f]{64}$/.test(d.sha256_hex)||
   typeof d.object_storage_key!=='string'||!d.object_storage_key.startsWith('p23/synthetic/'))
   throw new SnapshotError('UNSAFE_DOCUMENT_REFERENCE');
 }
 return data;
}
function encryptSnapshot(data,key){
 validKey(key);checkRows(data);
 const plain=Buffer.from(JSON.stringify({version:1,data,integrity:sha(JSON.stringify(data))}));
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(AAD);
 const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);
 return Object.freeze({version:1,nonce:nonce.toString('hex'),
  tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('base64')});
}
function decryptSnapshot(archive,key){
 validKey(key);
 if(!archive||Object.keys(archive).sort().join('|')!=='ciphertext|nonce|tag|version'||
  archive.version!==1||!/^[0-9a-f]{24}$/.test(archive.nonce||'')||
  !/^[0-9a-f]{32}$/.test(archive.tag||'')||
  typeof archive.ciphertext!=='string'||archive.ciphertext.length>300000)
  throw new SnapshotError('INVALID_BACKUP_ENVELOPE');
 try{
  const dec=createDecipheriv('aes-256-gcm',key,Buffer.from(archive.nonce,'hex'));
  dec.setAAD(AAD);dec.setAuthTag(Buffer.from(archive.tag,'hex'));
  const bytes=Buffer.concat([dec.update(Buffer.from(archive.ciphertext,'base64')),dec.final()]);
  const payload=JSON.parse(bytes.toString('utf8'));
  if(payload.version!==1||payload.integrity!==sha(JSON.stringify(payload.data)))
   throw new SnapshotError('BACKUP_INTEGRITY_FAILED');
  return checkRows(payload.data);
 }catch(e){if(e instanceof SnapshotError)throw e;throw new SnapshotError('BACKUP_AUTHENTICATION_FAILED')}
}
async function withTx(pool,readOnly,fn){
 if(!pool||typeof pool.connect!=='function')throw new SnapshotError('DATABASE_REQUIRED');
 const c=await pool.connect();let open=false;
 try{
  await c.query(readOnly?'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
  open=true;
  const value=await fn(c);
  await c.query('COMMIT');open=false;return value;
 }catch(e){if(open)await c.query('ROLLBACK');throw e}
 finally{c.release()}
}
async function backupSynthetic(pool,key){
 const data=await withTx(pool,true,async c=>{
  const hasSecrets=await c.query('SELECT count(*)::int AS n FROM case_secrets');
  if(Number(hasSecrets.rows[0]?.n)!==0)throw new SnapshotError('SECRETS_PRESENT');
  const out={};
  for(const table of ORDER){
   const cols=TABLES[table];
   // Static allowlist columns/table: never SQL interpolate client input.
   const order=table==='counsel_cases'?'case_id':table==='workflow_events'?'event_key':'document_id';
   const r=await c.query('SELECT '+cols.join(',')+' FROM '+table+' ORDER BY '+order);
   out[table]=r.rows;
  }
  return checkRows(out);
 });
 return encryptSnapshot(data,key);
}
async function restoreSynthetic(pool,archive,key){
 const data=decryptSnapshot(archive,key);
 // Restore only into a pre-created, empty, disposable schema with migrations applied.
 return withTx(pool,false,async c=>{
  for(const table of ORDER){
   const count=await c.query('SELECT count(*)::int AS n FROM '+table);
   if(Number(count.rows[0]?.n)!==0)throw new SnapshotError('RESTORE_TARGET_NOT_EMPTY');
  }
  for(const table of ORDER){
   const cols=TABLES[table],placeholders=cols.map((_,i)=>'$'+(i+1)).join(',');
   for(const row of data[table]){
    await c.query('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+placeholders+')',
     cols.map(k=>k==='event_payload'?JSON.stringify(row[k]):row[k]));
   }
  }
  const result={};
  for(const table of ORDER)result[table]=Number((await c.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n);
  if(ORDER.some(t=>result[t]!==data[t].length))throw new SnapshotError('RESTORE_COUNT_MISMATCH');
  return Object.freeze({restored:true,counts:Object.freeze(result),
   integrityVerified:true,customerMessagesSent:false});
 });
}
module.exports={TABLES,SnapshotError,encryptSnapshot,decryptSnapshot,backupSynthetic,restoreSynthetic};

'use strict';
// P15: verifies RECEIPTS SIGNED BY OUR TRUSTED RELAY, NOT native Make webhooks.
// No network listener, Make execution, customer data, or customer messaging.
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {MAKE,STAGES,validateMakeEvidence,validExecutionId,executionKey}=require('./make-bridge');
const CASE=/^SAJU-[0-9]{1,20}$/;
const HEX=/^[0-9a-f]{64}$/;
const NONCE=/^[a-zA-Z0-9_-]{16,128}$/;
class ReceiptError extends Error {constructor(code){super(code);this.code=code}}
function signature({secret,timestamp,nonce,raw}) {
 if(!Buffer.isBuffer(secret)||secret.length<32)throw new ReceiptError('SECRET_NOT_READY');
 return createHmac('sha256',secret).update('SAJU-MAKE-RELAY-v1\n'+timestamp+'\n'+nonce+'\n'+raw).digest('hex');
}
function parse({raw,timestamp,nonce,signatureHex,secret,nowMs,maxSkewMs=300000}){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>2048||Buffer.byteLength(raw)===0)throw new ReceiptError('INVALID_PAYLOAD');
 if(typeof timestamp!=='string'||!/^[0-9]{13}$/.test(timestamp)||!Number.isSafeInteger(Number(timestamp))||
  !Number.isSafeInteger(nowMs)||Math.abs(nowMs-Number(timestamp))>maxSkewMs)throw new ReceiptError('EXPIRED_RECEIPT');
 if(!NONCE.test(nonce||''))throw new ReceiptError('INVALID_NONCE');
 if(typeof signatureHex!=='string'||!HEX.test(signatureHex))throw new ReceiptError('INVALID_SIGNATURE');
 const expected=signature({secret,timestamp,nonce,raw});
 if(!timingSafeEqual(Buffer.from(signatureHex,'hex'),Buffer.from(expected,'hex')))throw new ReceiptError('INVALID_SIGNATURE');
 let payload;
 try{payload=JSON.parse(raw)}catch{throw new ReceiptError('INVALID_JSON')}
 if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new ReceiptError('INVALID_PAYLOAD');
 const keys=['caseId','stage','scenarioId','executionId','evidenceDigest','success'];
 if(Object.keys(payload).length!==keys.length||Object.keys(payload).some(k=>!keys.includes(k)))
  throw new ReceiptError('UNEXPECTED_FIELD');
 if(!CASE.test(payload.caseId||'')||!STAGES.includes(payload.stage)||
  payload.scenarioId!==MAKE[payload.stage]||
  !validExecutionId(payload.executionId)||
  payload.success!==true||!HEX.test(payload.evidenceDigest||''))
  throw new ReceiptError('INVALID_RECEIPT');
 return Object.freeze({...payload,nonce,receiptDigest:createHash('sha256').update(raw).digest('hex')});
}
async function acceptSignedReceipt({pool,secret,raw,timestamp,nonce,signatureHex,nowMs}){
 // Only a server-side secure vault may supply secret and verified relay caller identity.
 const item=parse({secret,raw,timestamp,nonce,signatureHex,nowMs});
 if(!pool||typeof pool.connect!=='function')throw new ReceiptError('DATABASE_REQUIRED');
 const client=await pool.connect();let active=false;
 try{
  await client.query('BEGIN');active=true;
  const c=await client.query('SELECT status,case_kind,product_code FROM counsel_cases WHERE case_id=$1 FOR UPDATE',[item.caseId]);
  if(c.rowCount!==1||c.rows[0].case_kind!=='SAJU'||['CANCELLED','DELETION_PENDING'].includes(c.rows[0].status))
    throw new ReceiptError('CASE_INELIGIBLE');
  // Serialize stage order per case; no stale/duplicate stage may be accepted.
  const r=await client.query("SELECT event_type,event_payload FROM workflow_events WHERE case_id=$1 AND event_type='MAKE_STAGE_CONFIRMED' ORDER BY event_id",[item.caseId]);
  const stages=r.rows.map(x=>x.event_payload?.stage);
  if(stages.length>=STAGES.length||item.stage!==STAGES[stages.length])throw new ReceiptError('DUPLICATE_OR_OUT_OF_ORDER');
  if(stages.some((s,i)=>s!==STAGES[i]))throw new ReceiptError('CORRUPTED_HISTORY');
  // Replay protection survives worker restarts. Both unique constraints must be in the same DB transaction.
  const saved=await client.query(
    'INSERT INTO make_relay_receipts(case_id,stage,scenario_id,execution_id,nonce_hash,receipt_digest) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING receipt_id',
    [item.caseId,item.stage,item.scenarioId,executionKey(item.executionId),createHash('sha256').update(nonce).digest('hex'),item.receiptDigest]);
  if(saved.rowCount!==1)throw new ReceiptError('REPLAY_OR_DUPLICATE');
  const receipt=validateMakeEvidence({caseId:item.caseId},{
   caseId:item.caseId,stage:item.stage,scenarioId:item.scenarioId,executionId:item.executionId,
   evidenceDigest:item.evidenceDigest,success:true,trustedSource:true // derived AFTER HMAC verification, not read from payload
  });
  const key=item.caseId+':MAKE:'+item.stage+':v1';
  const event=await client.query(
   "INSERT INTO workflow_events(case_id,event_type,event_key,event_payload) VALUES($1,'MAKE_STAGE_CONFIRMED',$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING event_id",
   [item.caseId,key,JSON.stringify({stage:receipt.stage,scenarioId:receipt.scenarioId,
    executionId:receipt.executionId,digest:receipt.evidenceDigest})]);
  if(event.rowCount!==1)throw new ReceiptError('DUPLICATE_EVENT');
  await client.query('COMMIT');active=false;
  return Object.freeze({accepted:true,caseId:item.caseId,stage:item.stage,externalCallsMade:false});
 }catch(e){if(active)await client.query('ROLLBACK');throw e}finally{client.release()}
}
module.exports={signature,parse,acceptSignedReceipt,ReceiptError};

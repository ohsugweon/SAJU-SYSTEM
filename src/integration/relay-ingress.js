'use strict';
// P16 composable ingress handler. NO HTTP listener, Make API calls or customer sends.
// Requires a trusted TLS/proxy identity verifier. Never trust X-Relay-* headers as identity.
const {acceptSignedReceipt,ReceiptError}=require('./signed-make-receipt');
const {createHash}=require('node:crypto');
const BODY_LIMIT=2048;
const KEY_ID=/^[a-zA-Z0-9_-]{3,40}$/;
const RELAY_ID=/^[a-zA-Z0-9_-]{3,64}$/;
const RECEIPT_KEY=/^SAJU-[0-9]{1,20}$/;
function reply(res,status,code,additional={}){
 res.writeHead(status,{'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store','x-content-type-options':'nosniff','retry-after':status===503?'30':'0'});
 res.end(JSON.stringify({code,...additional}));
}
function createRelayIngress({pool,verifyRelayClient,resolveSecret,clock=()=>Date.now()}) {
 if(!pool||typeof pool.connect!=='function'||typeof pool.query!=='function'||
   typeof verifyRelayClient!=='function'||typeof resolveSecret!=='function'||typeof clock!=='function')
   throw Error('TRUSTED_RELAY_DEPENDENCIES_REQUIRED');
 return async function relayIngress(req,res) {
  try{
   if(!req||req.method!=='POST'||req.url!=='/internal/make/receipts')
    return reply(res,404,'NOT_FOUND');
   // The TLS-aware proxy must independently authenticate the relay peer, e.g. mTLS.
   const identity=await verifyRelayClient(req);
   if(!identity||identity.verified!==true||!RELAY_ID.test(identity.relayId||'')||
      identity.scope!=='make:receipt:write'||identity.enabled!==true)
    return reply(res,401,'UNAUTHORIZED_RELAY');
   if(req.headers?.['content-type']!=='application/json')
    return reply(res,415,'CONTENT_TYPE_REQUIRED');
   if(req.headers?.['transfer-encoding'])
    return reply(res,400,'AMBIGUOUS_FRAMING');
   const body=req.rawBody;
   if(!Buffer.isBuffer(body)||body.length===0||body.length>BODY_LIMIT)
    return reply(res,413,'BODY_LIMIT');
   const length=req.headers?.['content-length'];
   if(length!==undefined && (!/^[0-9]+$/.test(String(length))||Number(length)!==body.length))
    return reply(res,400,'LENGTH_MISMATCH');
   const keyId=req.headers?.['x-saju-key-id'];
   const nonce=req.headers?.['x-saju-nonce'];
   const timestamp=req.headers?.['x-saju-timestamp'];
   const signatureHex=req.headers?.['x-saju-signature'];
   if(!KEY_ID.test(keyId||'')||typeof nonce!=='string'||typeof timestamp!=='string'||
      typeof signatureHex!=='string')
    return reply(res,400,'INVALID_RECEIPT_HEADERS');
   // Resolve key only from trusted server-side vault with explicit relay binding.
   const resolved=await resolveSecret({relayId:identity.relayId,keyId});
   if(!resolved||resolved.active!==true||resolved.relayId!==identity.relayId||
      !Buffer.isBuffer(resolved.secret)||resolved.secret.length<32)
    return reply(res,401,'RELAY_KEY_UNAVAILABLE');
   const accepted=await acceptSignedReceipt({
    pool,secret:resolved.secret,raw:body.toString('utf8'),timestamp,nonce,
    signatureHex,nowMs:clock()
   });
   return reply(res,202,'ACCEPTED',{caseId:accepted.caseId,stage:accepted.stage,
    notificationSent:false});
  }catch(e){
   if(e instanceof ReceiptError){
    if(['DUPLICATE_OR_OUT_OF_ORDER','REPLAY_OR_DUPLICATE','DUPLICATE_EVENT'].includes(e.code))
      return reply(res,409,'RECONCILIATION_REQUIRED');
    if(e.code==='CASE_INELIGIBLE')return reply(res,409,'CASE_INELIGIBLE');
    return reply(res,400,'INVALID_SIGNED_RECEIPT');
   }
   // DB / vault errors: do NOT claim receipt was accepted. Caller must reconcile
   // GET outcome via an independent, authenticated read path before deciding retry.
   return reply(res,503,'RECEIPT_OUTCOME_UNKNOWN');
  }
 };
}
// Read-only receipt status for trusted relay operator. Does NOT re-submit or retry.
async function receiptStatus({pool,caseId,stage,identity}){
 if(!identity||identity.verified!==true||identity.enabled!==true||
    identity.scope!=='make:receipt:read'||!RELAY_ID.test(identity.relayId||''))
  throw Error('UNAUTHORIZED_RELAY');
 if(!RECEIPT_KEY.test(caseId||'')||!['INTAKE','CALCULATION','AI_REVIEW','PDF_CREATED'].includes(stage))
  throw Error('INVALID_STATUS_LOOKUP');
 const r=await pool.query(
  'SELECT stage,scenario_id,execution_id,receipt_digest FROM make_relay_receipts WHERE case_id=$1 AND stage=$2',
  [caseId,stage]);
 return Object.freeze({caseId,stage,recorded:r.rowCount===1,
  receiptDigest:r.rowCount===1?r.rows[0].receipt_digest.trim():null});
}
module.exports={createRelayIngress,receiptStatus};

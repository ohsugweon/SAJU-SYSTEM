'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {signature,parse,acceptSignedReceipt}=require('../src/integration/signed-make-receipt');
const key=Buffer.alloc(32,7), nowMs=2000000000000;
const nonce='synthetic_nonce_0123456789';
function receipt(stage='INTAKE',overrides={}){
 const scenarioIds={INTAKE:8880453,CALCULATION:8882625,AI_REVIEW:8951412,PDF_CREATED:8951444};
 const raw=JSON.stringify({caseId:'SAJU-100',stage,scenarioId:scenarioIds[stage],executionId:12345,evidenceDigest:'a'.repeat(64),success:true,...overrides});
 const timestamp=String(nowMs);return {secret:key,raw,timestamp,nonce,nowMs,signatureHex:signature({secret:key,raw,timestamp,nonce})};
}
test('valid trusted relay HMAC verified without exposing shared key',()=>{const x=parse(receipt());assert.equal(x.stage,'INTAKE');assert.equal(x.receiptDigest.length,64);assert.equal(Object.hasOwn(x,'secret'),false)});
test('unsigned content rejected',()=>assert.throws(()=>parse({...receipt(),signatureHex:''}),/INVALID_SIGNATURE/));
test('modified body rejected',()=>{const x=receipt();assert.throws(()=>parse({...x,raw:x.raw.replace('SAJU-100','SAJU-101')}),/INVALID_SIGNATURE/)});
test('forged key signature rejected',()=>{const x=receipt();const wrong=signature({secret:randomBytes(32),raw:x.raw,timestamp:x.timestamp,nonce:x.nonce});assert.throws(()=>parse({...x,signatureHex:wrong}),/INVALID_SIGNATURE/)});
test('old timestamp rejected',()=>assert.throws(()=>parse({...receipt(),nowMs:nowMs+300001}),/EXPIRED_RECEIPT/));
test('future timestamp rejected',()=>assert.throws(()=>parse({...receipt(),nowMs:nowMs-300001}),/EXPIRED_RECEIPT/));
test('non-canonical timestamp rejected',()=>assert.throws(()=>parse({...receipt(),timestamp:'123'}),/EXPIRED_RECEIPT/));
test('nonce quality required',()=>assert.throws(()=>parse({...receipt(),nonce:'tiny'}),/INVALID_NONCE/));
test('weak relay secret rejected',()=>assert.throws(()=>signature({secret:Buffer.alloc(12),raw:'x',timestamp:String(nowMs),nonce}),/SECRET_NOT_READY/));
test('oversized payload refused',()=>{const x=receipt();assert.throws(()=>parse({...x,raw:'x'.repeat(5000)}),/INVALID_PAYLOAD/)});
test('no unrecognized source metadata accepted',()=>{const x=receipt('INTAKE',{email:'private@example.invalid'});assert.throws(()=>parse(x),/UNEXPECTED_FIELD/)});
test('user controlled trustedSource not accepted',()=>{const x=receipt('INTAKE',{trustedSource:true});assert.throws(()=>parse(x),/UNEXPECTED_FIELD/)});
test('incorrect scenario refused',()=>{const x=receipt('INTAKE',{scenarioId:8951444});assert.throws(()=>parse(x),/INVALID_RECEIPT/)});
test('Make failure cannot be accepted',()=>{const x=receipt('INTAKE',{success:false});assert.throws(()=>parse(x),/INVALID_RECEIPT/)});
test('reject prior to database when HMAC fails',async()=>{const x=receipt();const pool={connect:async()=>{throw Error('MUST_NOT_CONNECT')}};await assert.rejects(acceptSignedReceipt({pool,...x,signatureHex:'f'.repeat(64)}),/INVALID_SIGNATURE/)});

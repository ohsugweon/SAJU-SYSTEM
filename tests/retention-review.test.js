'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {deletionDecision,checkActor,markWithdrawal,retentionReview}=require('../src/privacy/retention-review');
const owner={enabled:true,role:'OWNER',mfaVerified:true,authAgeSeconds:10,subjectId:'synthetic-admin'};
test('90-day deadline not inferred from creation time',()=>assert.equal(deletionDecision({expiresAt:'2027-03-01T00:00:00Z',now:'2027-02-28T00:00:00Z',externalDeletionConfirmed:true}).reason,'NOT_EXPIRED'));
test('expired but external deletion unverified cannot finalize',()=>assert.equal(deletionDecision({expiresAt:'2026-12-01T00:00:00Z',now:'2026-12-13T00:00:00Z',externalDeletionConfirmed:false}).reason,'EXTERNAL_ERASURE_UNCONFIRMED'));
test('legal hold blocks even after expiry',()=>assert.equal(deletionDecision({expiresAt:'2026-12-01T00:00:00Z',now:'2026-12-13T00:00:00Z',holdReason:'legal',externalDeletionConfirmed:true}).reason,'LEGAL_HOLD'));
test('eligible only after expiry, no hold and external proof',()=>assert.equal(deletionDecision({expiresAt:'2026-12-01T00:00:00Z',now:'2026-12-13T00:00:00Z',externalDeletionConfirmed:true}).ready,true));
test('withdrawal bypasses retention timer but not external proof',()=>assert.equal(deletionDecision({expiresAt:'2027-12-01T00:00:00Z',now:'2026-12-13T00:00:00Z',withdrawal:true,externalDeletionConfirmed:false}).ready,false));
test('unknown dates rejected',()=>assert.throws(()=>deletionDecision({expiresAt:'n/a',now:'bad'}),/INVALID_DATES/));
test('no MFA actor denied',()=>assert.throws(()=>checkActor({...owner,mfaVerified:false}),/FORBIDDEN/));
function mock({status='RECEIVED',unresolved=0}={}){
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});
 if(sql.startsWith('SELECT status'))return {rowCount:1,rows:[{status}]};
 if(sql.startsWith('SELECT count'))return {rowCount:1,rows:[{n:unresolved}]};
 if(sql.startsWith('SELECT expires_at'))return {rowCount:1,rows:[{expires_at:new Date('2026-12-01'),hold_reason:null,deleted_at:null}]};
 return {rowCount:1,rows:[]}},release:()=>{}};
 return {pool:{connect:async()=>client,query:client.query},calls};
}
test('withdrawal holds queued messages, not sent messages, no deletion',async()=>{const m=mock();
 const x=await markWithdrawal({pool:m.pool,authenticate:async()=>owner,request:{},caseId:'SAJU-999',recordedAt:'2026-12-13T00:00:00Z'});
 assert.equal(x.externalDeletionPerformed,false);assert(m.calls.some(x=>x.sql.includes("status='READY'")));assert(!m.calls.some(x=>/DELETE FROM|DROP TABLE|TRUNCATE/.test(x.sql)));assert(m.calls.some(x=>x.sql==='COMMIT'))});
test('claimed or unknown delivery requires reconciliation',async()=>{const m=mock({unresolved:1});const x=await markWithdrawal({pool:m.pool,authenticate:async()=>owner,request:{},caseId:'MBTI-999',recordedAt:'2026-12-13T00:00:00Z'});assert.equal(x.requiresDeliveryReconciliation,true)});
test('previous pending withdrawal does not silently repeat',async()=>{const m=mock({status:'DELETION_PENDING'});await assert.rejects(markWithdrawal({pool:m.pool,authenticate:async()=>owner,caseId:'PSY-999',recordedAt:'2026-12-13T00:00:00Z'}),/ALREADY_PENDING/);assert(m.calls.some(x=>x.sql==='ROLLBACK'))});
test('review read-only without external erasure evidence',async()=>{const m=mock();const x=await retentionReview({pool:m.pool,authenticate:async()=>owner,caseId:'SAJU-999',now:'2026-12-13T00:00:00Z'});assert.equal(x.ready,false);assert.equal(x.destructiveActionsPerformed,false)});

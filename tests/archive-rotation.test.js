'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {encryptSynthetic,openSynthetic,rotateSynthetic,retentionDecision}=require('../src/deploy/archive-rotation');
const now=2000000000000,key=randomBytes(32),next=randomBytes(32),metadataKey=randomBytes(32);
const original=Buffer.from('SYNTHETIC_P26_BACKUP_NO_CUSTOMER_INFORMATION');
const create=()=>encryptSynthetic({plaintext:original,key,keyId:'key-p26-v1',
 archiveId:'synthetic-archive-p26-001',createdAtMs:now-1000,metadataKey});
const load=(archive,options={})=>openSynthetic({archive,metadataKey,nowMs:now,
 resolveKey:id=>id==='key-p26-v1'?key:next,...options});
test('authenticated synthetic backup decrypts with right key',()=>assert.deepEqual(load(create()),original));
test('archive envelope never contains raw fixture bytes',()=>assert.equal(JSON.stringify(create()).includes(original.toString()),false));
test('manifest change fails before decrypt',()=>{const a=create();assert.throws(()=>load({...a,createdAtMs:a.createdAtMs-1}),/MANIFEST_AUTH_FAILED/)});
test('ciphertext change fails even when manifest unchanged',()=>{const a=create();const flipped=a.ciphertext[0]==='A'?'B':'A';assert.throws(()=>load({...a,ciphertext:flipped+a.ciphertext.slice(1)}),/ARCHIVE_INTEGRITY_FAILED/)});
test('wrong encryption key cannot open archive',()=>assert.throws(()=>load(create(),{resolveKey:()=>randomBytes(32)}),/ARCHIVE_AUTH_FAILED/));
test('revoked key cannot open archive',()=>assert.throws(()=>load(create(),{revokedKeyIds:['key-p26-v1']}),/KEY_REVOKED/));
test('rotation decrypts old archive and encrypts with independent new key',()=>{
 const old=create();const newer=rotateSynthetic({archive:old,resolveKey:()=>key,
  metadataKey,nowMs:now,newKey:next,newKeyId:'key-p26-v2'});
 assert.equal(newer.keyId,'key-p26-v2');assert.notEqual(newer.ciphertext,old.ciphertext);
 assert.deepEqual(load(newer),original);
 assert.throws(()=>load(newer,{resolveKey:()=>key}),/ARCHIVE_AUTH_FAILED/);
});
test('rotation rejects same key id',()=>assert.throws(()=>rotateSynthetic({archive:create(),resolveKey:()=>key,
 metadataKey,nowMs:now,newKey:next,newKeyId:'key-p26-v1'}),/NEW_KEY_ID_REQUIRED/));
test('rotation with invalid or unavailable old key fails closed',()=>assert.throws(()=>rotateSynthetic({
 archive:create(),resolveKey:()=>randomBytes(32),metadataKey,nowMs:now,
 newKey:next,newKeyId:'key-p26-v2'}),/ARCHIVE_AUTH_FAILED/));
test('faked metadata proof cannot be accepted',()=>{const a=create();assert.throws(()=>load({...a,metadataMac:'a'.repeat(64)}),/MANIFEST_AUTH_FAILED/)});
test('legal hold prevents automatic deletion',()=>{const r=retentionDecision({nowMs:now,createdAtMs:now-10000,retainUntilMs:now-5000,
 legalHold:true,restoreVerified:true,operatorApproved:true});assert.equal(r.automaticDeletion,false);assert.equal(r.reason,'LEGAL_HOLD_OR_UNKNOWN')});
test('unknown legal hold is also blocked',()=>assert.equal(retentionDecision({nowMs:now,createdAtMs:now-10000,
 retainUntilMs:now-5000,restoreVerified:true,operatorApproved:true}).reason,'LEGAL_HOLD_OR_UNKNOWN'));
test('retention not expired remains protected',()=>assert.equal(retentionDecision({nowMs:now,createdAtMs:now-10000,
 retainUntilMs:now+5000,legalHold:false,restoreVerified:true,operatorApproved:true}).reason,'RETENTION_NOT_EXPIRED'));
test('unverified restore blocks deletion eligibility',()=>assert.equal(retentionDecision({nowMs:now,createdAtMs:now-10000,
 retainUntilMs:now-5000,legalHold:false,restoreVerified:false,operatorApproved:true}).reason,'RESTORE_NOT_VERIFIED'));
test('even eligible archive never auto deleted',()=>{const r=retentionDecision({nowMs:now,createdAtMs:now-10000,
 retainUntilMs:now-5000,legalHold:false,restoreVerified:true,operatorApproved:true});
 assert.equal(r.reason,'ELIGIBLE_FOR_SEPARATE_DELETION_REVIEW');assert.equal(r.deletionPerformed,false)});

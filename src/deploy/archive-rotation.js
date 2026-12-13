'use strict';
// P26 synthetic archive envelope and key-rotation drill, not an operational vault.
// This module NEVER deletes an archive and never retrieves customer data.
const {randomBytes,createHash,createHmac,createCipheriv,createDecipheriv,timingSafeEqual}=require('node:crypto');
const MAGIC='SAJU-P26-SYNTHETIC-AES256GCM';
const KEY=/^[a-zA-Z0-9_-]{3,48}$/;
const SHA=/^[0-9a-f]{64}$/;
const LIMIT=4*1024*1024;
const MANIFEST_FIELDS=['version','format','keyId','createdAtMs','archiveId','nonce','tag','ciphertext','cipherSha256','metadataMac'];
class ArchiveError extends Error{constructor(code){super(code);this.code=code}}
const hash=value=>createHash('sha256').update(value).digest('hex');
function checkKey(key){if(!Buffer.isBuffer(key)||key.length!==32)throw new ArchiveError('INVALID_KEY')}
function checkDescriptor({keyId,archiveId,createdAtMs}){
 if(!KEY.test(keyId||'')||!/^synthetic-[a-z0-9_-]{8,80}$/.test(archiveId||'')||
    !Number.isSafeInteger(createdAtMs)||createdAtMs<0)throw new ArchiveError('INVALID_DESCRIPTOR');
}
function aad({keyId,archiveId,createdAtMs}){
 return Buffer.from(JSON.stringify([MAGIC,keyId,archiveId,createdAtMs]));
}
function macInput(envelope){
 return JSON.stringify([envelope.version,envelope.format,envelope.keyId,envelope.createdAtMs,
   envelope.archiveId,envelope.nonce,envelope.tag,envelope.cipherSha256]);
}
function encryptSynthetic({plaintext,key,keyId,archiveId,createdAtMs,metadataKey,nonce=randomBytes(12)}){
 checkKey(key);checkKey(metadataKey);checkDescriptor({keyId,archiveId,createdAtMs});
 if(!Buffer.isBuffer(plaintext)||plaintext.length===0||plaintext.length>LIMIT)
  throw new ArchiveError('INVALID_SYNTHETIC_BYTES');
 if(!Buffer.isBuffer(nonce)||nonce.length!==12)throw new ArchiveError('INVALID_NONCE');
 const cipher=createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(aad({keyId,archiveId,createdAtMs}));
 const bytes=Buffer.concat([cipher.update(plaintext),cipher.final()]);
 const env={version:1,format:MAGIC,keyId,createdAtMs,archiveId,nonce:nonce.toString('hex'),
  tag:cipher.getAuthTag().toString('hex'),ciphertext:bytes.toString('base64'),cipherSha256:hash(bytes)};
 env.metadataMac=createHmac('sha256',metadataKey).update(macInput(env)).digest('hex');
 return Object.freeze(env);
}
function openSynthetic({archive,resolveKey,metadataKey,nowMs,revokedKeyIds=[]}){
 checkKey(metadataKey);
 if(!archive||typeof archive!=='object'||Array.isArray(archive)||
    Object.keys(archive).sort().join('|')!==MANIFEST_FIELDS.slice().sort().join('|')||
    archive.version!==1||archive.format!==MAGIC)throw new ArchiveError('INVALID_ARCHIVE');
 checkDescriptor(archive);
 if(!Number.isSafeInteger(nowMs)||archive.createdAtMs>nowMs)throw new ArchiveError('INVALID_ARCHIVE_TIME');
 if(!/^[0-9a-f]{24}$/.test(archive.nonce||'')||!/^[0-9a-f]{32}$/.test(archive.tag||'')||
  !SHA.test(archive.cipherSha256||'')||!SHA.test(archive.metadataMac||'')||
  typeof archive.ciphertext!=='string'||archive.ciphertext.length>LIMIT*2)
  throw new ArchiveError('INVALID_ARCHIVE');
 const calculated=createHmac('sha256',metadataKey).update(macInput(archive)).digest();
 if(!timingSafeEqual(calculated,Buffer.from(archive.metadataMac,'hex')))
  throw new ArchiveError('MANIFEST_AUTH_FAILED');
 if(revokedKeyIds.includes(archive.keyId))throw new ArchiveError('KEY_REVOKED');
 if(typeof resolveKey!=='function')throw new ArchiveError('KEY_RESOLVER_REQUIRED');
 const bytes=Buffer.from(archive.ciphertext,'base64');
 if(bytes.length===0||bytes.length>LIMIT||hash(bytes)!==archive.cipherSha256)
  throw new ArchiveError('ARCHIVE_INTEGRITY_FAILED');
 const key=resolveKey(archive.keyId);
 checkKey(key);
 try{
  const decoder=createDecipheriv('aes-256-gcm',key,Buffer.from(archive.nonce,'hex'));
  decoder.setAAD(aad(archive));decoder.setAuthTag(Buffer.from(archive.tag,'hex'));
  return Buffer.concat([decoder.update(bytes),decoder.final()]);
 }catch{throw new ArchiveError('ARCHIVE_AUTH_FAILED')}
}
function rotateSynthetic({archive,resolveKey,metadataKey,nowMs,oldRevoked=[],newKey,newKeyId,newMetadataKey=metadataKey}){
 if(archive?.keyId===newKeyId)throw new ArchiveError('NEW_KEY_ID_REQUIRED');
 checkKey(newKey);checkKey(newMetadataKey);
 const plaintext=openSynthetic({archive,resolveKey,metadataKey,nowMs,revokedKeyIds:oldRevoked});
 try{
  return encryptSynthetic({plaintext,key:newKey,keyId:newKeyId,
   archiveId:archive.archiveId,createdAtMs:nowMs,metadataKey:newMetadataKey});
 }finally{plaintext.fill(0)}
}
function retentionDecision({nowMs,createdAtMs,retainUntilMs,legalHold,restoreVerified,operatorApproved}){
 if(![nowMs,createdAtMs,retainUntilMs].every(Number.isSafeInteger)||
    createdAtMs>nowMs||retainUntilMs<createdAtMs)throw new ArchiveError('INVALID_RETENTION');
 let reason='MANUAL_REVIEW_REQUIRED';
 if(legalHold!==false)reason='LEGAL_HOLD_OR_UNKNOWN';
 else if(nowMs<retainUntilMs)reason='RETENTION_NOT_EXPIRED';
 else if(restoreVerified!==true)reason='RESTORE_NOT_VERIFIED';
 else if(operatorApproved!==true)reason='OPERATOR_APPROVAL_REQUIRED';
 else reason='ELIGIBLE_FOR_SEPARATE_DELETION_REVIEW';
 return Object.freeze({reason,automaticDeletion:false,deletionPerformed:false});
}
module.exports={ArchiveError,encryptSynthetic,openSynthetic,rotateSynthetic,retentionDecision};

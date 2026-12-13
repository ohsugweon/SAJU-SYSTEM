'use strict';
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const fs=require('node:fs');
const assert=require('node:assert/strict');
// CLI only for disposable CI fixtures; not for real backup archives.
const [operation,input,output]=process.argv.slice(2);
if(process.env.P24_SYNTHETIC_ONLY!=='1'||!['encrypt','decrypt'].includes(operation)||
 !input||!output||input===output)throw Error('SYNTHETIC_ARCHIVE_ONLY');
const hex=process.env.P24_SECRET_HEX;
if(typeof hex!=='string'||!/^[0-9a-f]{64}$/.test(hex))throw Error('EPHEMERAL_KEY_REQUIRED');
const key=Buffer.from(hex,'hex');
const aad=Buffer.from('SAJU-P24-DISPOSABLE-PGDUMP-V1');
const magic=Buffer.from('P24GCM01');
const raw=fs.readFileSync(input);
assert.ok(raw.length>0&&raw.length<30*1024*1024,'BOUND_FIXTURE_SIZE');
if(operation==='encrypt'){
 const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',key,nonce);
 c.setAAD(aad);
 const bytes=Buffer.concat([c.update(raw),c.final()]);
 fs.writeFileSync(output,Buffer.concat([magic,nonce,c.getAuthTag(),bytes]),{flag:'wx',mode:0o600});
}else{
 assert.ok(raw.length>36&&raw.subarray(0,8).equals(magic),'INVALID_ARCHIVE');
 const d=createDecipheriv('aes-256-gcm',key,raw.subarray(8,20));
 d.setAAD(aad);d.setAuthTag(raw.subarray(20,36));
 const plain=Buffer.concat([d.update(raw.subarray(36)),d.final()]);
 fs.writeFileSync(output,plain,{flag:'wx',mode:0o600});
}

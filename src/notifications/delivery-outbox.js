'use strict';
// Pure decisions only. Production requires an adapter with atomic compare-and-set.
const STATES=Object.freeze({READY:'READY',CLAIMED:'CLAIMED',SENT:'SENT',FAILED:'FAILED',UNKNOWN:'UNKNOWN'});
const CHANNELS=new Set(['email','sms']);
function validateJob(job){
  if(!job||!CHANNELS.has(job.channel)||!/^SAJU-[0-9]{1,20}:INTAKE:(email|sms):v1$/.test(job.idempotencyKey||''))throw Error('INVALID_JOB');
  if(!job.idempotencyKey.includes(':INTAKE:'+job.channel+':'))throw Error('KEY_CHANNEL_MISMATCH');
  return true;
}
function initialRecord(job){
  validateJob(job);
  return {key:job.idempotencyKey,channel:job.channel,status:STATES.READY,attempts:0,providerReference:null};
}
function claim(record){
  if(!record||record.status!==STATES.READY)return {allowed:false,record};
  return {allowed:true,record:{...record,status:STATES.CLAIMED,attempts:record.attempts+1}};
}
function confirm(record,outcome,providerReference=null){
  if(!record||record.status!==STATES.CLAIMED)throw Error('NOT_CLAIMED');
  if(!['accepted','rejected','indeterminate'].includes(outcome))throw Error('INVALID_OUTCOME');
  const status=outcome==='accepted'?STATES.SENT:outcome==='rejected'?STATES.FAILED:STATES.UNKNOWN;
  return {...record,status,providerReference:status===STATES.SENT?String(providerReference||'').slice(0,128):null};
}
function decideRetry(record){
  if(!record)return 'CREATE';
  if(record.status===STATES.SENT)return 'SKIP_ALREADY_SENT';
  if(record.status===STATES.UNKNOWN||record.status===STATES.CLAIMED)return 'MANUAL_RECONCILIATION';
  if(record.status===STATES.FAILED)return 'REVIEW_BEFORE_RETRY';
  return 'CLAIM_ATOMICALLY';
}
module.exports={STATES,validateJob,initialRecord,claim,confirm,decideRetry};

'use strict';
// P21: non-deploying release gate. All evidence must be checked by a trusted
// server-side verifier. Self-attested 'passed' flags are never proof.
const {deploymentPreflight}=require('./preflight');
const CHECKS=Object.freeze([
 'oci_inventory','network_tls_mtls','identity_mfa','postgres_private',
 'migration_rollback','encrypted_backup','isolated_restore',
 'vault_key_rotation','make_readonly_contract','relay_failure_recovery',
 'consent_privacy','payment_pdf_review','send_disabled',
 'operator_change_approval'
]);
const REF=/^[A-Za-z0-9:_./-]{8,180}$/;
const HEX=/^[0-9a-f]{64}$/;
class ReleaseGateError extends Error{constructor(code){super(code);this.code=code}}
function immutableReport({preflight,checks,reasons}){
 return Object.freeze({releaseApproved:false, // never a deployment authorization
  readyForOperatorReview:reasons.length===0,
  reasons:Object.freeze(reasons),
  checks:Object.freeze(checks),
  preflight:Object.freeze({ready:preflight.ready,failures:Object.freeze([...preflight.failures])}),
  deployExecuted:false,customerDataMoved:false,customerMessagesSent:false});
}
async function evaluateReleaseEvidence({config,evidence,verifyEvidence,nowMs=Date.now()}){
 if(typeof verifyEvidence!=='function'||!Number.isSafeInteger(nowMs))
  throw new ReleaseGateError('TRUSTED_VERIFIER_REQUIRED');
 const preflight=deploymentPreflight(config);
 const reasons=preflight.failures.map(x=>'PREFLIGHT_'+x);
 const rows=[],byCheck=new Map();
 if(!Array.isArray(evidence)||evidence.length>64)throw new ReleaseGateError('INVALID_EVIDENCE_SET');
 for(const item of evidence){
  if(!item||typeof item!=='object'||!CHECKS.includes(item.check)||
    typeof item.ref!=='string'||!REF.test(item.ref)||
    typeof item.digest!=='string'||!HEX.test(item.digest)||
    !Number.isSafeInteger(item.observedAtMs)||item.observedAtMs>nowMs||
    nowMs-item.observedAtMs>24*60*60*1000||byCheck.has(item.check)){
   reasons.push('MALFORMED_DUPLICATE_OR_STALE_EVIDENCE');
   continue;
  }
  byCheck.set(item.check,item);
 }
 for(const check of CHECKS){
  const item=byCheck.get(check);
  if(!item){reasons.push('MISSING_'+check.toUpperCase());rows.push(Object.freeze({check,verified:false}));continue}
  let verdict;
  try{verdict=await verifyEvidence(Object.freeze({
   check,ref:item.ref,digest:item.digest,observedAtMs:item.observedAtMs
  }))}catch{verdict=null}
  // Verification comes from an independently authenticated external source:
  // no actorId, client-sent boolean or raw evidence body is accepted as proof.
  const verified=verdict?.verified===true&&verdict?.sourceAuthenticated===true&&
    verdict?.ref===item.ref&&verdict?.digest===item.digest&&
    verdict?.check===check&&verdict?.environment==='production';
  if(!verified)reasons.push('UNVERIFIED_'+check.toUpperCase());
  rows.push(Object.freeze({check,verified}));
 }
 return immutableReport({preflight,checks:rows,reasons:[...new Set(reasons)]});
}
module.exports={CHECKS,ReleaseGateError,evaluateReleaseEvidence};

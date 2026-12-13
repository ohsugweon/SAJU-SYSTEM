'use strict';
// P14 contract-only Make -> PostgreSQL bridge. NO Make calls, emails, notifications or personal content.
// The caller must obtain trusted server-side Make run evidence, not user-supplied booleans.
const {productFor}=require('./legacy-schema');
const CASE=/^SAJU-[0-9]{1,20}$/;
const STAGES=Object.freeze(['INTAKE','CALCULATION','AI_REVIEW','PDF_CREATED']);
const MAKE=Object.freeze({
 INTAKE:8880453,CALCULATION:8882625,AI_REVIEW:8951412,PDF_CREATED:8951444
});
class BridgeError extends Error {constructor(code){super(code);this.code=code}}
// Make's current execution IDs are opaque 32-hex strings. Preserve synthetic legacy
// numeric IDs during a versioned DB migration; never coerce opaque IDs to numbers.
const OPAQUE_EXECUTION=/^[0-9a-f]{32}$/;
function validExecutionId(id){return (typeof id==='string'&&OPAQUE_EXECUTION.test(id)) || (Number.isSafeInteger(id)&&id>0)}
function executionKey(id){if(!validExecutionId(id))throw new BridgeError('INVALID_EXECUTION_ID');return String(id)}
function caseContract({caseId,sourceRow,productLabel,consentVersion}) {
 if(!CASE.test(caseId||'')||!Number.isSafeInteger(sourceRow)||sourceRow<2||
   caseId!=='SAJU-'+sourceRow)throw new BridgeError('LEGACY_ID_MISMATCH');
 const product=productFor(productLabel);
 if(typeof consentVersion!=='string'||!/^[-_a-zA-Z0-9]{3,64}$/.test(consentVersion))
  throw new BridgeError('CONSENT_VERSION_REQUIRED');
 return Object.freeze({caseId,sourceRow,productCode:product.code,payableKrw:product.price,consentVersion});
}
function validateMakeEvidence(contract,evidence){
 if(!evidence||typeof evidence!=='object'||!STAGES.includes(evidence.stage))
  throw new BridgeError('INVALID_STAGE');
 if(evidence.scenarioId!==MAKE[evidence.stage])throw new BridgeError('WRONG_SCENARIO');
 if(evidence.caseId!==contract.caseId)throw new BridgeError('CROSS_CASE_EVIDENCE');
 if(evidence.trustedSource!==true||evidence.success!==true||
    !validExecutionId(evidence.executionId))
  throw new BridgeError('UNVERIFIED_MAKE_EXECUTION');
 // All evidence is an opaque receipt. No report text, original form response or JSON is accepted.
 const allowed=['stage','scenarioId','caseId','trustedSource','success','executionId','evidenceDigest'];
 if(Object.keys(evidence).some(k=>!allowed.includes(k)))throw new BridgeError('UNEXPECTED_EVIDENCE_FIELD');
 if(typeof evidence.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(evidence.evidenceDigest))
  throw new BridgeError('INVALID_EVIDENCE_DIGEST');
 return Object.freeze({stage:evidence.stage,scenarioId:evidence.scenarioId,caseId:evidence.caseId,
  executionId:evidence.executionId,evidenceDigest:evidence.evidenceDigest});
}
function verifyPipeline({contract,receipts,serviceConsent,adminApproved,paymentVerified,pdfHashVerified,manualReportReviewed}){
 if(!contract||!CASE.test(contract.caseId||''))throw new BridgeError('INVALID_CONTRACT');
 if(!Array.isArray(receipts)||receipts.length!==STAGES.length)throw new BridgeError('STAGES_INCOMPLETE');
 const validated=receipts.map((r,i)=>{
  if(r.stage!==STAGES[i])throw new BridgeError('OUT_OF_ORDER');
  return validateMakeEvidence(contract,r);
 });
 if(new Set(validated.map(x=>executionKey(x.executionId))).size!==STAGES.length)throw new BridgeError('REUSED_EXECUTION_ID');
 const blocks=[];
 if(serviceConsent!==true)blocks.push('SERVICE_CONSENT_REQUIRED');
 if(adminApproved!==true)blocks.push('ADMIN_APPROVAL_REQUIRED');
 if(contract.payableKrw>0&&paymentVerified!==true)blocks.push('PAYMENT_REQUIRED');
 if(pdfHashVerified!==true)blocks.push('PDF_HASH_UNVERIFIED');
 if(manualReportReviewed!==true)blocks.push('MANUAL_REPORT_REVIEW_REQUIRED');
 return Object.freeze({caseId:contract.caseId,readyForManualHandoff:blocks.length===0,
  blocks:Object.freeze(blocks),completedStages:Object.freeze([...STAGES]),
  customerEmailSent:false,customerSmsSent:false,providerInvoked:false});
}
module.exports={MAKE,STAGES,BridgeError,caseContract,validateMakeEvidence,verifyPipeline,validExecutionId,executionKey};

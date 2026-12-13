'use strict';
// Pure, non-network deployment gate. Caller must source the observed values from OCI/DB,
// not from self-attested browser input. No secrets should be written to logs.
const ALLOWED_REGIONS=new Set(['ap-osaka-1','ap-seoul-1']);
const PRIVATE_DB=/^(127\.0\.0\.1|localhost|::1)$/;
function deploymentPreflight(config){
  const c=config&&typeof config==='object'?config:{};
  const failures=[];
  const requireTrue=(field,code)=>{if(c[field]!==true)failures.push(code)};
  if(!ALLOWED_REGIONS.has(c.region))failures.push('REGION_NOT_VERIFIED');
  requireTrue('instanceActive','INSTANCE_NOT_READY');
  requireTrue('costReviewed','COST_NOT_REVIEWED');
  requireTrue('staticPublicIpVerified','STATIC_EGRESS_IP_NOT_VERIFIED');
  requireTrue('tlsReady','TLS_NOT_READY');
  requireTrue('adminMfaReady','ADMIN_MFA_NOT_READY');
  requireTrue('leastPrivilegeDbUser','DB_PRIVILEGE_NOT_VERIFIED');
  requireTrue('migrationDryRunPassed','MIGRATION_NOT_VERIFIED');
  requireTrue('backupEncrypted','BACKUP_NOT_ENCRYPTED');
  requireTrue('restoreTestPassed','RESTORE_NOT_VERIFIED');
  requireTrue('secretsExternal','SECRET_STORAGE_NOT_READY');
  requireTrue('crossBorderLegalReview','PRIVACY_REVIEW_REQUIRED');
  requireTrue('operatorApproved','OPERATOR_APPROVAL_REQUIRED');
  if(c.databaseExposedToInternet!==false)failures.push('DATABASE_PUBLICLY_EXPOSED_OR_UNKNOWN');
  if(!PRIVATE_DB.test(String(c.databaseHost||'')))failures.push('DATABASE_HOST_NOT_LOOPBACK');
  if(c.productionAutoSendEnabled!==false)failures.push('AUTOSEND_NOT_DISABLED');
  return Object.freeze({ready:failures.length===0,failures:Object.freeze(failures)});
}
module.exports={deploymentPreflight};

'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {deploymentPreflight}=require('../src/deploy/preflight');
const good={region:'ap-osaka-1',instanceActive:true,costReviewed:true,staticPublicIpVerified:true,
 tlsReady:true,adminMfaReady:true,leastPrivilegeDbUser:true,migrationDryRunPassed:true,
 backupEncrypted:true,restoreTestPassed:true,secretsExternal:true,crossBorderLegalReview:true,
 operatorApproved:true,databaseExposedToInternet:false,databaseHost:'127.0.0.1',productionAutoSendEnabled:false};
test('missing all credentials fails closed',()=>assert.equal(deploymentPreflight({}).ready,false));
test('verified complete isolated plan passes pure gate',()=>assert.equal(deploymentPreflight(good).ready,true));
test('internet accessible db blocked',()=>assert(deploymentPreflight({...good,databaseExposedToInternet:true}).failures.includes('DATABASE_PUBLICLY_EXPOSED_OR_UNKNOWN')));
test('remote db host blocked',()=>assert(deploymentPreflight({...good,databaseHost:'0.0.0.0'}).failures.includes('DATABASE_HOST_NOT_LOOPBACK')));
test('sms auto send enabled blocked',()=>assert(deploymentPreflight({...good,productionAutoSendEnabled:true}).failures.includes('AUTOSEND_NOT_DISABLED')));
test('unverified region blocked',()=>assert(deploymentPreflight({...good,region:'unknown'}).failures.includes('REGION_NOT_VERIFIED')));
test('operator must approve',()=>assert(deploymentPreflight({...good,operatorApproved:false}).failures.includes('OPERATOR_APPROVAL_REQUIRED')));
test('privacy review required',()=>assert(deploymentPreflight({...good,crossBorderLegalReview:false}).failures.includes('PRIVACY_REVIEW_REQUIRED')));
test('backup restore checked separately',()=>assert(deploymentPreflight({...good,restoreTestPassed:false}).failures.includes('RESTORE_NOT_VERIFIED')));
test('unknown database exposure fails closed',()=>assert(deploymentPreflight({...good,databaseExposedToInternet:undefined}).ready===false));
test('external secrets needed',()=>assert(deploymentPreflight({...good,secretsExternal:false}).failures.includes('SECRET_STORAGE_NOT_READY')));
test('does not echo secrets supplied in config',()=>assert.equal(JSON.stringify(deploymentPreflight({...good,apiSecret:'CANARY_SECRET'})).includes('CANARY_SECRET'),false));

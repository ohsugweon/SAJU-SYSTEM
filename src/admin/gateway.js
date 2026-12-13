'use strict';
// P10 trusted server composition only; deliberately no network listener or IdP.
const {createSecurityBoundary,SecurityBoundaryError}=require('../security/request-boundary');
const {createAdminReadHandler}=require('../admin/read-api');
const {approveCase,ApprovalError}=require('../admin/approval-service');
const {ACTIONS}=require('../admin/policy');
const {getWorkQueues}=require('./work-queues');
const MUTATION=/^\/api\/admin\/cases\/(SAJU-[0-9]{1,20})\/(approve|result-ready)$/;
function send(res,status,body) {
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',
 'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
 res.end(JSON.stringify(body));
}
function createAdminGateway({pool,verifySession,checkCsrf,allowedOrigins,clock}) {
 if(!pool||typeof pool.query!=='function'||typeof pool.connect!=='function')
  throw Error('POSTGRES_POOL_REQUIRED');
 const gate=createSecurityBoundary({verifySession,checkCsrf,allowedOrigins,clock});
 return async function gateway(req,res) {
  try {
   if(!req||typeof req.url!=='string'||typeof req.method!=='string')return send(res,400,{error:'INVALID_REQUEST'});
   let url;
   try{url=new URL(req.url,'https://internal.invalid')}catch{return send(res,400,{error:'INVALID_REQUEST'})}
   const match=url.pathname.match(MUTATION);
   if(match) {
    if(req.method!=='POST')return send(res,405,{error:'METHOD_NOT_ALLOWED'});
    if(url.search||url.hash)return send(res,400,{error:'INVALID_REQUEST'});
    const len=req.headers?.['content-length'];
    if(len!==undefined && (!/^[0-9]+$/.test(String(len))||Number(len)!==0))return send(res,400,{error:'BODY_NOT_ACCEPTED'});
    if(req.headers?.['transfer-encoding'])return send(res,400,{error:'BODY_NOT_ACCEPTED'});
    const action=match[2]==='approve'?'APPROVE':'RESULT_READY';
    const permission=action==='APPROVE'?ACTIONS.CASE_APPROVE:ACTIONS.RESULT_APPROVE;
    const actor=await gate(req,{action:permission,mutation:true});
    const result=await approveCase({pool,authenticate:async()=>actor,request:req,caseId:match[1],action});
    return send(res,200,{caseId:result.caseId,status:result.status});
   }
   if(!['/api/admin/summary','/api/admin/cases','/api/admin/workflow'].includes(url.pathname))
    return send(res,404,{error:'NOT_FOUND'});
   const actor=await gate(req,{action:ACTIONS.CASE_LIST,mutation:false});
   if(url.pathname==='/api/admin/workflow'){
    if(req.method!=='GET')return send(res,405,{error:'METHOD_NOT_ALLOWED'});
    if(url.search||url.hash)return send(res,400,{error:'INVALID_REQUEST'});
    const result=await getWorkQueues(pool,actor);
    return send(res,200,result);
   }
   const read=createAdminReadHandler({db:pool,authenticate:async()=>actor});
   return read(req,res);
  }catch(e) {
   if(e instanceof SecurityBoundaryError)return send(res,e.status,{error:e.code});
   if(e instanceof ApprovalError) {
    const rejected=new Set(['FORBIDDEN','INVALID_REQUEST','CASE_NOT_FOUND','INVALID_STATE','CONSENT_INACTIVE',
      'PAYMENT_UNVERIFIED','REPORT_UNVERIFIED','UNSUPPORTED_PRODUCT','CONCURRENT_UPDATE']);
    return send(res,rejected.has(e.code)?(e.code==='FORBIDDEN'?403:409):500,
      {error:rejected.has(e.code)?e.code:'INTERNAL_ERROR'});
   }
   return send(res,500,{error:'INTERNAL_ERROR'});
  }
 };
}
module.exports={createAdminGateway};

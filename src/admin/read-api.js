'use strict';
// Server-side read-only HTTP request handler. No listener or authentication provider is installed here.
// IMPORTANT: authenticate MUST verify an authenticated server-side session, never trust request headers.
const {authorize,ACTIONS,safeCaseView}=require('./policy');
const VALID_KINDS=new Set(['SAJU','MBTI','PSY']);
const VALID_STATUS=new Set(['RECEIVED','PENDING_PAYMENT','PENDING_REVIEW','APPROVED','PROCESSING','READY','CLOSED','CANCELLED','DELETION_PENDING']);
function parseFilters(rawUrl){
  const url=new URL(rawUrl,'http://localhost');
  const kind=url.searchParams.get('kind');
  const status=url.searchParams.get('status');
  if(kind && !VALID_KINDS.has(kind))throw Object.assign(Error('INVALID_KIND'),{httpStatus:400});
  if(status && !VALID_STATUS.has(status))throw Object.assign(Error('INVALID_STATUS'),{httpStatus:400});
  const rawLimit=url.searchParams.get('limit')||'25';
  if(!/^[0-9]{1,3}$/.test(rawLimit) || Number(rawLimit)<1 || Number(rawLimit)>100)throw Object.assign(Error('INVALID_LIMIT'),{httpStatus:400});
  const before=url.searchParams.get('before');
  if(before && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(before)||!Number.isFinite(Date.parse(before))))throw Object.assign(Error('INVALID_CURSOR'),{httpStatus:400});
  return {url,kind:kind||null,status:status||null,limit:Number(rawLimit),before:before||null};
}
function reply(res,status,data){
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(data));
}
function createAdminReadHandler({db,authenticate}){
  if(!db || typeof db.query!=='function')throw Error('DB_QUERY_REQUIRED');
  if(typeof authenticate!=='function')throw Error('TRUSTED_AUTHENTICATE_REQUIRED');
  return async function adminReadHandler(req,res){
    try {
      if(req.method!=='GET')return reply(res,405,{error:'METHOD_NOT_ALLOWED'});
      const actor=await authenticate(req); // trusted server-side authenticator; no fallback to headers.
      if(!authorize(actor,ACTIONS.CASE_LIST,{requireMfa:true}))return reply(res,403,{error:'FORBIDDEN'});
      const {url,kind,status,limit,before}=parseFilters(req.url);
      if(url.pathname==='/api/admin/summary'){
        const result=await db.query(
          'SELECT case_kind,status,COUNT(*)::int AS count FROM counsel_cases GROUP BY case_kind,status ORDER BY case_kind,status'
        );
        return reply(res,200,{counts:result.rows.map(row=>({kind:row.case_kind,status:row.status,count:Number(row.count)}))});
      }
      if(url.pathname==='/api/admin/cases'){
        const values=[];
        const filters=[];
        if(kind){values.push(kind);filters.push('case_kind=$'+values.length)}
        if(status){values.push(status);filters.push('status=$'+values.length)}
        if(before){values.push(before);filters.push('created_at<$'+values.length+'::timestamptz')}
        values.push(limit);
        const sql='SELECT case_id,case_kind,product_code,status,created_at,updated_at FROM counsel_cases '+
          (filters.length?'WHERE '+filters.join(' AND ')+' ':'')+
          'ORDER BY created_at DESC,case_id DESC LIMIT $'+values.length;
        const result=await db.query(sql,values);
        return reply(res,200,{items:result.rows.map(safeCaseView),limit});
      }
      return reply(res,404,{error:'NOT_FOUND'});
    } catch(error){
      if(error && error.httpStatus===400)return reply(res,400,{error:error.message});
      // Never leak DB, connection, user records, or authentication internals in client responses.
      return reply(res,500,{error:'INTERNAL_ERROR'});
    }
  };
}
module.exports={createAdminReadHandler,parseFilters};

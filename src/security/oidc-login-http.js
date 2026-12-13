'use strict';
// P31: composable HTTPS-reverse-proxy-only handler, not an HTTP listener.
// No authorization URL or code exchange is configured by this module.
class LoginHttpError extends Error{constructor(code){super(code);this.code=code}}
function createLoginHttpAdapter({flow,verifyTrustedTls,resolveBrowserBinding,authorizeLoginStart,
 clock=()=>Date.now()}={}){
 if(!flow||typeof flow.start!=='function'||typeof flow.callback!=='function'||
   typeof flow.logout!=='function'||typeof verifyTrustedTls!=='function'||
   typeof resolveBrowserBinding!=='function'||typeof authorizeLoginStart!=='function'||
   typeof clock!=='function')throw new LoginHttpError('LOGIN_HTTP_DEPENDENCIES_REQUIRED');
 const send=(res,status,obj,headers={})=>{
  res.writeHead(status,{'content-type':'application/json; charset=utf-8',
   'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',...headers});
  res.end(JSON.stringify(obj));
 };
 return async (req,res)=>{
  if(!req||!['POST'].includes(req.method)||!['/internal/admin/login/start',
   '/internal/admin/login/callback','/internal/admin/login/logout'].includes(req.url))
   return send(res,404,{code:'NOT_FOUND'});
  try{
   if(await verifyTrustedTls(req)!==true)return send(res,403,{code:'TLS_REQUIRED'});
   if(await authorizeLoginStart(req)!==true)return send(res,403,{code:'LOGIN_POLICY_REJECTED'});
   const bind=await resolveBrowserBinding(req);
   if(!bind||bind.sourceAuthenticated!==true||typeof bind.value!=='string')
    return send(res,403,{code:'BROWSER_BINDING_REQUIRED'});
   if(req.url==='/internal/admin/login/start'){
    const started=await flow.start({browserBinding:bind.value});
    return send(res,200,{state:started.state,nonce:started.nonce,
     codeChallenge:started.codeChallenge,codeChallengeMethod:started.codeChallengeMethod});
   }
   if(req.url==='/internal/admin/login/callback'){
    const body=req.body; // parsed by trusted body middleware; never use caller headers as credentials.
    if(!body||Object.keys(body).sort().join('|')!=='code|state')
     return send(res,400,{code:'INVALID_CALLBACK'});
    const ticket=await flow.callback({state:body.state,code:body.code,browserBinding:bind.value});
    return send(res,200,{csrfToken:ticket.csrfToken,redirectPath:ticket.redirectPath},
     {'set-cookie':ticket.cookie});
   }
   const auth=await flow.logout({request:req});
   return send(res,200,{revoked:auth.revoked,notificationSent:false},
    {'set-cookie':auth.clearCookie});
  }catch{return send(res,403,{code:'LOGIN_NOT_ACCEPTED'})}
 };
}
module.exports={createLoginHttpAdapter,LoginHttpError};
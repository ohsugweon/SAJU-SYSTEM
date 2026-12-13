'use strict';
// Same-origin read-only dashboard. Must only be served after server-side admin MFA.
(() => {
 const $=id=>document.getElementById(id);
 const names={SAJU:'명리상담',MBTI:'MBTI',PSY:'심리상담'};
 const states={RECEIVED:'접수',PENDING_PAYMENT:'입금 대기',PENDING_REVIEW:'검수 대기',APPROVED:'승인',PROCESSING:'처리 중',READY:'결과서 준비',CLOSED:'완료',CANCELLED:'취소',DELETION_PENDING:'파기 대기'};
 let seq=0;
 const feedback=(message,error=false)=>{$('feedback').textContent=message;$('feedback').setAttribute('role',error?'alert':'status')};
 async function get(url){
  const r=await fetch(url,{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  if(!r.ok)throw Error(r.status===403?'관리자 권한 또는 다중인증이 필요합니다.':'서버 조회 실패');
  return r.json();
 }
 function rows(items){
  const body=$('case-rows'),fragment=document.createDocumentFragment();
  if(!Array.isArray(items)||!items.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.textContent='조회 결과가 없습니다.';tr.appendChild(td);fragment.appendChild(tr)}
  else for(const item of items){const tr=document.createElement('tr');const values=[item.case_id,names[item.case_kind]||item.case_kind,item.product_code,states[item.status]||item.status,item.created_at?new Date(item.created_at).toLocaleString('ko-KR'):'—'];for(const value of values){const td=document.createElement('td');td.textContent=String(value??'—');tr.appendChild(td)}fragment.appendChild(tr)}
  body.replaceChildren(fragment);
 }
 async function refresh(){
  const current=++seq; $('refresh').disabled=true;$('search').disabled=true;feedback('조회 중입니다.');
  const q=new URLSearchParams({limit:'25'});
  if($('kind').value)q.set('kind',$('kind').value);
  if($('status').value)q.set('status',$('status').value);
  try{
   const [summary,cases,workflow]=await Promise.all([get('/api/admin/summary'),get('/api/admin/cases?'+q),get('/api/admin/workflow')]);
   if(current!==seq)return;
   const totals={SAJU:0,MBTI:0,PSY:0};
   for(const item of summary.counts||[])if(Object.hasOwn(totals,item.kind))totals[item.kind]+=Number(item.count)||0;
   for(const kind of Object.keys(totals))$(kind.toLowerCase()+'-count').textContent=String(totals[kind]);
   const categories=['intake','payment','review','reports','delivery','retention'];
   const observed=new Map((workflow.queues||[]).map(x=>[x.category,x.count]));
   if(workflow.readOnly!==true||workflow.personalDataIncluded!==false||observed.size!==categories.length||categories.some(x=>!Number.isSafeInteger(observed.get(x))||observed.get(x)<0))throw Error('운영 집계 응답이 올바르지 않습니다.');
   for(const key of categories)$('queue-'+key).textContent=String(observed.get(key));
   rows(cases.items);feedback('조회 완료 · 최대 25건');
  }catch(error){if(current!==seq)return;rows([]);for(const k of ['saju','mbti','psy'])$(k+'-count').textContent='—';for(const k of ['intake','payment','review','reports','delivery','retention'])$('queue-'+k).textContent='—';feedback(error.message||'서버 오류',true)}
  finally{if(current===seq){$('refresh').disabled=false;$('search').disabled=false}}
 }
 $('refresh').addEventListener('click',refresh);
 $('search').addEventListener('click',refresh);
 refresh();
})();
// Existing browser data is intentionally discarded, never migrated.
localStorage.clear(); sessionStorage.clear();
function api(url,body) {
 const request=new XMLHttpRequest();request.open(body===undefined?'GET':'POST',url,false);
 if(body!==undefined)request.setRequestHeader('Content-Type','application/json');
 request.send(body===undefined?null:JSON.stringify(body));
 
 // PUBLIC_READ_FALLBACK
 // 公网受限读取只在浏览器中显示空状态，不解除服务端权限。
 if(request.status===403 && body===undefined){
   const parsedURL=new URL(url,window.location.origin);
   if(parsedURL.pathname==='/api/read'){
     const key=parsedURL.searchParams.get('key');
     return ['nuangzhao_records','nz_donations_v2','nz_notices_global','warmpaw_users'].includes(key)?[]:null;
   }
 }
 let result;try{result=JSON.parse(request.responseText);}catch(e){throw new Error('后端不可用，请使用启动网站.cmd打开网站');}
 if(request.status<200||request.status>=300)throw new Error(result.error||'保存失败');return result;
}
const projectStorage={
 getItem(key){const value=api('/api/read?key='+encodeURIComponent(key));return value===null?null:typeof value==='string'?value:JSON.stringify(value);},
 setItem(key,value){let parsed;try{parsed=JSON.parse(value);}catch(e){parsed=String(value);}api('/api/write',{k:key,value:parsed});},
 removeItem(key){api('/api/write',{k:key,remove:true});}
};
window.addEventListener('error',e=>{if(e.message)alert('操作未完成：'+e.message+",网页不可用，请使用启动网站.cmd打开网站");});

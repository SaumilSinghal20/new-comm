const base=(import.meta.env.VITE_CONTENT_API_URL||(import.meta.env.PROD?'/api':'http://127.0.0.1:4000/api')).replace(/\/$/,'')
export const contentUrl=path=>base+path
export async function contentApi(path,{body,method,timeout=960000}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout)
 try{const form=body instanceof FormData;const response=await fetch(contentUrl(path),{method:method||(body?'POST':'GET'),credentials:'include',signal:controller.signal,headers:body&&!form?{'Content-Type':'application/json'}:{},body:body?(form?body:JSON.stringify(body)):undefined});const data=await response.json();if(!response.ok)throw new Error(data.error||'The request could not be completed.');return data}
 catch(e){throw new Error(e.name==='AbortError'?'This took longer than expected. Your draft is still here; try again.':e.message==='Failed to fetch'?'The Node backend is offline. Start it and retry.':e.message)}finally{clearTimeout(timer)}
}

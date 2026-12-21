import {responseJson} from './responseJson'
const base=(import.meta.env.VITE_CONTENT_API_URL||(import.meta.env.PROD?'/api':'http://127.0.0.1:4000/api')).replace(/\/$/,'')
export const contentUrl=path=>base+path
// Fire-and-forget warmup: wakes the sleeping free-tier AI service while the
// user is still picking a file or typing, so the first real AI click does
// not pay the cold start. Throttled so page mounts do not spam it.
let lastWarm=0
export function warmAi(){const now=Date.now();if(now-lastWarm<5*60*1000)return;lastWarm=now;fetch(contentUrl('/ai/health'),{credentials:'include'}).catch(()=>{})}
export async function contentApi(path,{body,method,timeout=path.includes('transcribe')?240000:120000}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout)
 try{const form=body instanceof FormData;const response=await fetch(contentUrl(path),{method:method||(body?'POST':'GET'),credentials:'include',signal:controller.signal,headers:body&&!form?{'Content-Type':'application/json'}:{},body:body?(form?body:JSON.stringify(body)):undefined});return await responseJson(response)}
 catch(e){throw new Error(e.name==='AbortError'?'This took longer than expected. Your draft is still here; try again.':e.message==='Failed to fetch'?'Could not reach the server. Check your connection and retry.':e.message)}finally{clearTimeout(timer)}
}

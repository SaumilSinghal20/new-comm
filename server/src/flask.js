import {fetch, Agent, FormData as HttpFormData} from 'undici'
const aiDispatcher=new Agent({headersTimeout:210000,bodyTimeout:210000})
import {openAsBlob} from 'node:fs'
import {fail} from './security.js'
export async function aiRequest(path,body){
 const timeout=path.includes('transcribe')?190000:path.includes('resources')||path.includes('assignments')||path.includes('photo-chat')?120000:55000
 const token=process.env.AI_SERVICE_TOKEN
 if(!token)fail(503,'AI connection is not configured. Ask the administrator to check the server settings.')
 const form=body instanceof FormData||body instanceof HttpFormData
 // Node's built-in FormData and the standalone HTTP client's implementation differ.
 // Rebuild multipart payloads using the same implementation as fetch.
 if(form&&!(body instanceof HttpFormData)){const converted=new HttpFormData();for(const [key,value] of body.entries()){if(typeof value==='string')converted.append(key,value);else converted.append(key,value,value.name||'upload');}body=converted}
 try{
  const response=await fetch((process.env.FLASK_URL||'http://127.0.0.1:5000').replace(/\/$/,'')+path,{method:'POST',dispatcher:aiDispatcher,headers:{Authorization:'Bearer '+token,...(form?{}:{'Content-Type':'application/json'})},body:form?body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)})
  let data;try{data=JSON.parse(await response.text())}catch{fail(503,'The AI host returned an error page or is still starting. Please retry shortly.')}
  if(!data||typeof data!=='object'||Array.isArray(data))fail(503,'The AI service returned an invalid response. Please retry.')
  if(!response.ok)fail(response.status>=500?503:response.status,data.error||'The AI service could not complete this request.')
  return data
 }catch(error){if(error.status)throw error;const timedOut=error.name==='TimeoutError'||error.cause?.code?.includes('TIMEOUT');fail(503,timedOut?'The AI request exceeded its time limit. Your draft is still here. Retry with a shorter lecture or transcript section.':'Could not reach the AI service. It may be starting; please retry shortly.')}
}
// Real AI health check: actually pings Flask so the frontend can warm a
// sleeping free-tier instance before the user clicks an AI action, instead
// of paying the cold start inside the first transcription/chat request.
export async function aiHealth(){
 const started=Date.now()
 try{
  const response=await fetch((process.env.FLASK_URL||'http://127.0.0.1:5000').replace(/\/$/,'')+'/health',{dispatcher:aiDispatcher,signal:AbortSignal.timeout(75000)})
  let data;try{data=JSON.parse(await response.text())}catch{fail(503,'The AI service is still starting. Please retry shortly.')}
  if(!response.ok||data.status!=='ok')fail(503,'The AI service is still starting. Please retry shortly.')
  return {status:'ok',ai:'awake',provider:data.provider||'unknown',latencyMs:Date.now()-started}
 }catch(error){if(error.status)throw error;fail(503,'Could not reach the AI service. It may be starting; please retry shortly.')}
}
export async function imageForm(file,question,lecture){
 if(!file)fail(400,'Choose a question photo.')
 const form=new FormData();form.append('image',await openAsBlob(file.path),file.originalname);form.append('question',question);form.append('lecture',JSON.stringify(lecture));return form
}

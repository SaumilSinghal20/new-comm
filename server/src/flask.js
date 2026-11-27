import {fetch, Agent, FormData as HttpFormData} from 'undici'
const aiDispatcher=new Agent({headersTimeout:960000,bodyTimeout:960000})
import {openAsBlob} from 'node:fs'
import {fail} from './security.js'
export async function aiRequest(path,body){
 const token=process.env.AI_SERVICE_TOKEN
 if(!token)fail(503,'AI connection is not configured. Ask the administrator to start Flask.')
 const form=body instanceof FormData||body instanceof HttpFormData
 // Node's built-in FormData and the standalone HTTP client's implementation differ.
 // Rebuild multipart payloads using the same implementation as fetch.
 if(form&&!(body instanceof HttpFormData)){const converted=new HttpFormData();for(const [key,value] of body.entries()){if(typeof value==='string')converted.append(key,value);else converted.append(key,value,value.name||'upload');}body=converted}
 try{
  const response=await fetch((process.env.FLASK_URL||'http://127.0.0.1:5000').replace(/\/$/,'')+path,{method:'POST',dispatcher:aiDispatcher,headers:{Authorization:'Bearer '+token,...(form?{}:{'Content-Type':'application/json'})},body:form?body:JSON.stringify(body),signal:AbortSignal.timeout(950000)})
  const data=await response.json()
  if(!response.ok)fail(response.status>=500?503:response.status,data.error||'The AI service could not complete this request.')
  return data
 }catch(error){if(error.status)throw error;const timedOut=error.name==='TimeoutError'||error.cause?.code?.includes('TIMEOUT');fail(503,timedOut?'The AI request exceeded its time limit. Your draft is still here. Retry with a shorter lecture or transcript section.':'Could not connect to the local AI service. Start Flask and Ollama, then retry.')}
}
export async function imageForm(file,question,lecture){
 if(!file)fail(400,'Choose a question photo.')
 const form=new FormData();form.append('image',await openAsBlob(file.path),file.originalname);form.append('question',question);form.append('lecture',JSON.stringify(lecture));return form
}

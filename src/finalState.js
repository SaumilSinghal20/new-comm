import {useEffect,useState} from 'react'
import {read} from './teacherStorage'
import {FINAL_KEY,initialFinalState} from './finalModel'
export const learnerId=()=>localStorage.getItem('ap_learner_id')||'preview-student'
export function useFinalState(){
 const [state,setState]=useState(()=>read(FINAL_KEY,initialFinalState()))
 useEffect(()=>{const refresh=()=>setState(read(FINAL_KEY,initialFinalState()));window.addEventListener('storage',refresh);window.addEventListener('final-updated',refresh);return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('final-updated',refresh)}},[])
 function update(transform){const next=transform(read(FINAL_KEY,initialFinalState()));localStorage.setItem(FINAL_KEY,JSON.stringify(next));setState(next);window.dispatchEvent(new Event('final-updated'));return next}
 return [state,update]
}
export async function callAssignmentAI(path,body){
 if(!import.meta.env.VITE_AI_API_URL)throw new Error('AI service is not connected. Your work is saved locally; no AI result has been generated.')
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000)
 try{const response=await fetch(import.meta.env.VITE_AI_API_URL.replace(/\/$/,'')+path,{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json',...(localStorage.getItem('ap_token')?{Authorization:'Bearer '+localStorage.getItem('ap_token')}:{})},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||'The AI service could not complete this request. Please retry.');return data}catch(e){if(e.name==='AbortError')throw new Error('AI request timed out. Please retry.');throw e}finally{clearTimeout(timeout)}
}

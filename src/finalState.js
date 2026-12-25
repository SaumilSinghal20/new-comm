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
 // Same-origin Node gateway (Vercel rewrites /api to Render); the browser
 // never talks to Flask or holds the AI service token. Grading stays
 // unconnected until submissions are server-owned.
 if(path.includes('/grade'))throw new Error('Grading happens in the Assignments section: your teacher grades submissions (AI-assisted) and releases grades there.')
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),150000)
 try{const response=await fetch('/api'+path,{method:'POST',signal:controller.signal,credentials:'include',headers:{'Content-Type':'application/json',...(localStorage.getItem('ap_token')?{Authorization:'Bearer '+localStorage.getItem('ap_token')}:{})},body:JSON.stringify(body)});let data;try{data=await response.json()}catch{throw new Error('The AI service is still starting. Your draft is saved here; please retry shortly.')}if(!response.ok)throw new Error(data.error||'The AI service could not complete this request. Please retry.');return data}catch(e){if(e.name==='AbortError')throw new Error('AI request timed out. Your draft is saved here; try fewer questions or retry.');throw e}finally{clearTimeout(timeout)}
}

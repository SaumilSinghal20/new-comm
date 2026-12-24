import {responseJson} from './responseJson'
import QuestionPhotoInput from './QuestionPhotoInput'
import {useEffect,useRef,useState} from 'react'
import {contentApi,contentUrl,warmAi} from './contentApi'
export default function StudentAssistant({lecture}){
 const [mode,setMode]=useState('lecture')
 const [lectures,setLectures]=useState([]),[id,setId]=useState(lecture?.id||''),[error,setError]=useState(''),[loading,setLoading]=useState(!lecture)
 async function load(){setLoading(true);try{const data=await contentApi('/student/lectures');data.lectures=data.lectures.filter(l=>!l.locked);setLectures(data.lectures);setId(old=>data.lectures.some(l=>l.id===old)?old:data.lectures[0]?.id||'');setError('')}catch(e){setError(e.message)}finally{setLoading(false)}}
 useEffect(()=>{warmAi();if(!lecture)load()},[lecture])
 const selected=lecture||lectures.find(l=>l.id===id)
 return <section className="buddy-workspace panel lecture-buddy"><span className="spark-box"></span><h2>Ask about a lecture</h2><div className="photo-mode-tabs" role="group" aria-label="AI help mode"><button type="button" className="outline-button" aria-pressed={mode==='lecture'} onClick={()=>setMode('lecture')}>From this lecture</button><button type="button" className="outline-button" aria-pressed={mode==='general'} onClick={()=>setMode('general')}>General AI help</button></div><p>{mode==='general'?'Explore concepts beyond your lecture. Answers use general AI knowledge and are not verified against your course materials.':'Answers use the published lecture transcript, or teacher notes when no transcript is available.'}</p>{!lecture&&mode==='lecture'&&<><label className="published-search">Choose a lecture<select aria-label="Choose a lecture for AI questions" value={id} disabled={loading} onChange={e=>setId(e.target.value)}><option value="">Select a published lecture</option>{lectures.map(l=><option value={l.id} key={l.id}>{l.course} / {l.title}</option>)}</select></label><button className="outline-button" onClick={load}>Refresh lectures ↻</button></>}{loading&&<p role="status">Loading lectures…</p>}{error&&<p role="alert">{error}</p>}{mode==='general'?<LectureChat key="general" general/>:selected?<LectureChat key={selected.id+'-'+selected.revision} lecture={selected}/>:!loading&&<p>Your teacher needs to review and publish a lecture before you can ask questions about it. Draft uploads are not available to students.</p>}</section>
}
function statusLabel(m){
 if(m.role==='you')return 'YOU'
 if(m.status==='general')return 'GENERAL ANSWER · NOT FROM THIS LECTURE'
 if(m.status==='answered-other-lecture')return 'FROM ANOTHER LECTURE IN THIS COURSE'+(m.sourceLecture?.title?' · '+m.sourceLecture.title.toUpperCase():'')
 if(m.status==='retrieval-only')return 'LECTURE EXCERPTS · FALLBACK'
 if(m.status==='not-covered')return 'NOT COVERED BY THIS LECTURE'
 if(m.status==='needs-clarification')return 'CLEARER DETAILS NEEDED'
 if(m.status==='person-photo')return 'PERSON PHOTO · NOT IDENTIFIED'
 return 'STUDY BUDDY'
}
function LectureChat({lecture,general=false}){
 const userId=localStorage.getItem('ap_learner_id')
 const storageKey=userId?'cl_chat:'+userId+':'+(general?'general':lecture.id+':'+lecture.revision):null
 function saved(){try{const data=JSON.parse(localStorage.getItem(storageKey)||'{}');return data&&typeof data==='object'?data:{}}catch{return {}}}
 const [photo,setPhoto]=useState({attached:false,text:'',ready:true})
 const [photoKey,setPhotoKey]=useState(0)
 const [text,setText]=useState(()=>saved().draft||'')
 const [messages,setMessages]=useState(()=>Array.isArray(saved().messages)?saved().messages.slice(-40):[])
 const [busy,setBusy]=useState(false)
 const [actionBusy,setActionBusy]=useState('')
 const [error,setError]=useState('')
 const active=useRef(null)
 useEffect(()=>()=>active.current?.abort(),[])
 useEffect(()=>{if(storageKey)try{localStorage.setItem(storageKey,JSON.stringify({draft:text,messages:messages.slice(-40)}))}catch{}},[storageKey,text,messages])
 function history(){const result=[];let size=0;for(const m of messages.slice(-8).reverse()){const content=m.text.slice(0,6000);if(size+content.length>24000)break;result.unshift({role:m.role==='you'?'user':'assistant',content});size+=content.length}return result}
 const questionText=[photo.attached?photo.text.trim():'',text.trim()].filter(Boolean).join('\n\n')
 const canSend=(!!photo.file||questionText.length>0)&&questionText.length<=2000&&(!photo.attached||photo.ready)

 async function ask(question,photoFile){
  if(busy||!question&&!photoFile)return
  setBusy(true);setError('')
  const controller=new AbortController();active.current=controller
  const timeout=setTimeout(()=>controller.abort(),65000)
  try{
   let body,headers={},path='/chat'
   if(photoFile){path='/photo-chat';body=new FormData();body.append('image',photoFile);body.append('question',question);body.append('revision',lecture.revision);body.append('history',JSON.stringify(history()))}
   else{headers={'Content-Type':'application/json'};body=JSON.stringify({question,revision:lecture?.revision,history:history()})}
   const response=await fetch(contentUrl(general?'/student/general-chat':'/student/lectures/'+lecture.id+path),{method:'POST',credentials:'include',headers,body,signal:controller.signal})
   const data=await responseJson(response)
   if(typeof data.answer!=='string')throw new Error('The AI returned an incomplete response. Please retry.')
   setMessages(m=>{
    // Never repeat the identical refusal for the identical question.
    const repeated=data.status==='not-covered'&&m.some((old,i)=>old.role==='buddy'&&old.status==='not-covered'&&old.question&&old.question.trim().toLowerCase()===question.trim().toLowerCase())
    const answer=repeated?'Still not covered in this lecture or the rest of this course — the answer has not changed. Use “Answer generally” for a general explanation, “Ask teacher” to send it to your teacher, or try a related question below.':data.answer
    return [...m.slice(-38),
     {role:'you',text:question||(photoFile?'Explain my uploaded photo.':'')},
     {role:'buddy',text:answer,question:question||data.interpretation?.question||'',sources:data.sources,status:data.status,scope:data.scope,
      actions:data.actions,suggestions:data.suggestions,sourceLecture:data.source_lecture,
      interpretation:data.interpretation,imageWarning:data.image_warning}]
   })
   setText('');setPhoto({attached:false,text:'',ready:true});setPhotoKey(k=>k+1)
  }catch(e){
   if(active.current===controller)setError(e.name==='AbortError'?'The AI service took too long. Your question is still here to retry.':e.message==='Failed to fetch'?'Could not reach the AI service. Check your connection and try again.':e.message)
  }finally{clearTimeout(timeout);if(active.current===controller){setBusy(false);active.current=null}}
 }
 function send(e){e.preventDefault();if(canSend)ask(questionText,photo.file)}

 async function answerGenerally(index,question){
  if(actionBusy||!question)return
  setActionBusy('general-'+index);setError('')
  try{
   const data=await contentApi('/student/general-chat',{body:{question,history:history()}})
   if(typeof data.answer!=='string')throw new Error('The AI returned an incomplete response. Please retry.')
   setMessages(m=>[...m.slice(-38),{role:'buddy',status:'general',scope:'general',question,
    text:(data.disclaimer||'General answer — not from this lecture or your course.')+'\n\n'+data.answer}])
  }catch(e){setError(e.message)}finally{setActionBusy('')}
 }
 async function askTeacher(index,question){
  if(actionBusy||!question||!lecture)return
  setActionBusy('teacher-'+index);setError('')
  try{
   await contentApi('/student/lectures/'+lecture.id+'/doubts',{body:{question}})
   setMessages(m=>m.map((old,i)=>i===index?{...old,doubtSent:true}:old))
  }catch(e){setError(e.message)}finally{setActionBusy('')}
 }

 return <>
  <button type="button" className="outline-button" disabled={busy} onClick={()=>{setMessages([]);setText('');setError('');setPhoto({attached:false,text:'',ready:true});setPhotoKey(k=>k+1)}}>New conversation</button>
  <p className="final-muted">Recent messages and your draft are saved on this browser for your account. The AI uses up to 8 recent messages for follow-ups. New conversation clears this chat.</p>
  <span className="mini-badge">{general?'GENERAL KNOWLEDGE · NOT LECTURE VERIFIED':'LECTURE GROUNDED · '+lecture.title}</span>
  <div className="messages" aria-live="polite">
   {messages.map((m,i)=><div className={'message '+m.role} key={i}>
    <small>{statusLabel(m)}</small>
    <p style={{whiteSpace:'pre-wrap'}}>{m.text}</p>
    {m.imageWarning&&<p className="image-caution">{m.imageWarning}</p>}
    {m.interpretation&&<details className="answer-sources" open={m.status==='needs-clarification'}><summary>What I read from your photo</summary><p><b>Question:</b> {m.interpretation.question}</p><p><b>Visible details:</b> {m.interpretation.observations}</p>{m.interpretation.uncertainties?.length>0&&<ul>{m.interpretation.uncertainties.map((u,j)=><li key={j}>{u}</li>)}</ul>}<small>This is an AI interpretation of your photo, not lecture evidence.</small></details>}
    {m.sources?.length>0&&<details className="answer-sources"><summary>View lecture evidence · {m.sources.length} passages</summary>{m.sources.map(s=><blockquote key={s.id}><b>Source {s.id} · {s.label}</b><p>{s.text}</p></blockquote>)}</details>}
    {!general&&(m.status==='not-covered'||m.status==='person-photo')&&(m.question||m.interpretation?.question)&&<div className="chat-next-steps">
     <div className="chat-actions">
      <button type="button" className="primary-button" disabled={!!actionBusy||busy} onClick={()=>answerGenerally(i,m.question||m.interpretation?.question)}>{actionBusy==='general-'+i?'Answering…':'Answer generally'}</button>
      {m.status!=='person-photo'&&<button type="button" className="outline-button" disabled={!!actionBusy||busy||m.doubtSent} onClick={()=>askTeacher(i,m.question||m.interpretation?.question)}>{m.doubtSent?'Sent to your teacher':actionBusy==='teacher-'+i?'Sending…':'Ask teacher'}</button>}
     </div>
     <small>“Answer generally” is not from this lecture or your course. “Ask teacher” sends this exact question to your teacher’s doubt inbox.</small>
     {m.suggestions?.length>0&&<><p className="chat-suggestions-label">Related questions this lecture can answer:</p>
      <div className="suggestions">{m.suggestions.map(s=><button type="button" key={s} disabled={busy||!!actionBusy} onClick={()=>ask(s)}>{s}</button>)}</div></>}
    </div>}
   </div>)}
  </div>
  <form onSubmit={send}>
   {!general&&<QuestionPhotoInput key={photoKey} lecture={lecture} disabled={busy} onChange={setPhoto}/>}
   <label htmlFor={'lecture-question-'+(lecture?.id||'general')}>{photo.attached?'Add a follow-up (optional)':'What would you like to understand?'}</label>
   <div className="chat-input">
    <input id={'lecture-question-'+(lecture?.id||'general')} value={text} maxLength={2000} disabled={busy} onChange={e=>setText(e.target.value)} placeholder={general?'e.g. What are tokens in AI?':'Ask about this lecture’s content'}/>
    <button className="primary-button" disabled={busy||!canSend}>{busy?'Thinking…':'Ask ↗'}</button>
   </div>
   <small>{questionText.length>2000?'Shorten your combined question to 2,000 characters.':busy&&general?'Preparing an explanation… Temporary rate limits may require a short automatic wait.':busy?'Reading your question/photo and finding lecture evidence. Keep this page open.':general?'General knowledge, not lecture evidence. Ask follow-up questions and check important facts.':'Answers come from this lecture first, then other lectures in the course. If neither covers it, you can choose a general answer or ask your teacher.'}</small>
   {error&&<p role="alert">{error}</p>}
  </form>
 </>
}

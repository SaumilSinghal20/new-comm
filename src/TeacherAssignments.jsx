import {useEffect,useRef,useState} from 'react'
import {contentApi,warmAi} from './contentApi'
import {COURSES,validateAssignment} from './finalModel'
import {useFinalState,callAssignmentAI} from './finalState'
import {saveMedia,getMedia,download} from './teacherStorage'
import {buildAssignmentPdf,downloadBlob,shareAssignmentPdf} from './assignmentPdf'
import './final.css'

const blankQuestion=()=>({prompt:'',solution:'',rubric:''})
function newDraft(){return {id:'',courseId:'web',title:'Course final assignment',count:20,points:100,deadline:'',brief:'',lectureId:'',lectureTitle:'',difficulty:'mixed',questionType:'mixed',questions:[],reviewed:false,status:'Draft',source:'Teacher'}}
const fmtDate=v=>v?new Date(v).toLocaleString([],{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):''

export default function TeacherAssignments(){
 const [state,update]=useFinalState()
 const [draft,setDraft]=useState(newDraft)
 const [busy,setBusy]=useState(false)
 const [lectures,setLectures]=useState(null)
 const [lectureError,setLectureError]=useState('')
 const [recent,setRecent]=useState(null) // null = loading
 const [recentError,setRecentError]=useState('')
 // One clear status area: generating (with elapsed) / success / failed.
 const [status,setStatus]=useState({kind:'idle',text:''})
 const [elapsed,setElapsed]=useState(0)
 const [pdfBusy,setPdfBusy]=useState('')
 const [pickerCourse,setPickerCourse]=useState('')
 const [deleting,setDeleting]=useState('')
 const [pendingDelete,setPendingDelete]=useState(null)
 const [deleteError,setDeleteError]=useState('')
 const [subsFor,setSubsFor]=useState(null) // {id,title,submissions,questions,autoGrade} | 'loading'
 const [gradeBusy,setGradeBusy]=useState('')
 const [gradeEdits,setGradeEdits]=useState({}) // subId -> [{score,feedback}]
 const cancelDeleteRef=useRef(null)
 const deleteTriggerRef=useRef(null)
 const draftRef=useRef(null)
 const startedRef=useRef(0)

 useEffect(()=>{if(pendingDelete)cancelDeleteRef.current?.focus()},[pendingDelete])
 const scrollToDraft=()=>requestAnimationFrame(()=>draftRef.current?.scrollIntoView({behavior:'smooth',block:'start'}))

 async function loadRecent(openLatest=false){
  try{
   const d=await contentApi('/teacher/assignments')
   const list=d.assignments||[]
   setRecent(list);setRecentError('')
   if(openLatest&&list.length){
    const latest=await contentApi('/teacher/assignments/'+list[0].id)
    if(latest.assignment?.questions?.length){
     setDraft({...newDraft(),...latest.assignment})
     setStatus({kind:'success',text:`Restored your last generated assignment: ${latest.assignment.questions.length} questions${latest.assignment.lectureTitle?' from “'+latest.assignment.lectureTitle+'”':''}, saved ${fmtDate(latest.assignment.updatedAt)}. It is open below — review, edit, then release.`})
    }
   }
   return list
  }catch(e){setRecent([]);setRecentError(e.message);return []}
 }

 useEffect(()=>{warmAi()
  contentApi('/teacher/lectures').then(d=>setLectures(d.lectures||[])).catch(e=>{setLectures([]);setLectureError(e.message)})
  loadRecent(true)
 },[])

 useEffect(()=>{
  if(status.kind!=='generating')return
  const t=setInterval(()=>setElapsed(Math.floor((Date.now()-startedRef.current)/1000)),1000)
  return ()=>clearInterval(t)
 },[status.kind])

 const selectedLecture=(lectures||[]).find(l=>l.id===draft.lectureId)
 const transcriptReady=!!(selectedLecture&&((selectedLecture.transcript||'').trim()||(selectedLecture.notes||'').trim()))
 const released=draft.status==='Released'
 const edit=patch=>setDraft(d=>({...d,...patch,reviewed:false}))

 function fail(text){setStatus({kind:'error',text})}

 async function persist(next){
  // Server is the source of truth; local preview state mirrors it so the
  // student preview / submissions flow keeps working on this device.
  const saved=next.id&&recent?.some(a=>a.id===next.id)
   ?(await contentApi('/teacher/assignments/'+next.id,{method:'PUT',body:next})).assignment
   :(await contentApi('/teacher/assignments',{body:next})).assignment
  update(s=>({...s,assignments:[...s.assignments.filter(a=>a.id!==saved.id),saved]}))
  setDraft({...newDraft(),...saved})
  await loadRecent(false)
  return saved
 }

 async function save(release=false){
  setBusy(true)
  try{
   if(release){
    const error=validateAssignment(draft);if(error)throw new Error(error)
    if(Date.parse(draft.deadline)<=Date.now())throw new Error('Choose a future deadline before releasing.')
    if(state.assignments.some(a=>a.id!==draft.id&&a.courseId===draft.courseId&&a.status==='Released'))throw new Error('This course already has a released final assignment.')
   }
   const saved=await persist({...draft,status:release?'Released':'Draft'})
   setStatus({kind:'success',text:release?'Released. Questions, deadline and solutions are now locked.':`Draft saved — ${saved.questions.length} questions. It will still be here after refresh, under Recent assignments.`})
   scrollToDraft()
  }catch(e){fail(e.message)}finally{setBusy(false)}
 }

 function checkQuestions(data){
  if(!Array.isArray(data.questions)||data.questions.length!==draft.count||data.questions.some(q=>typeof q.prompt!=='string'||typeof q.solution!=='string'||typeof q.rubric!=='string'))
   throw new Error('Expected '+draft.count+' questions with prompt, solution and rubric text.')
 }

 async function generate(attempt=0){let retrying=false;
  if(!draft.lectureId){fail('Select one of your lecture videos first. The assignment is created from that lecture.');return}
  if(selectedLecture&&!transcriptReady){fail('This lecture has no transcript or notes yet. Open the Lectures tab, transcribe the video or add notes, save it, then come back.');return}
  setBusy(true);startedRef.current=Date.now();setElapsed(0)
  setStatus({kind:'generating',text:`Generating ${draft.count} questions from “${selectedLecture?.title||'your lecture'}”…`})
  try{
   const data=await callAssignmentAI('/teacher/assignments/generate',{lectureId:draft.lectureId,courseId:draft.courseId,title:draft.title,count:draft.count,points:draft.points,deadline:draft.deadline,teacherPrompt:draft.brief,difficulty:draft.difficulty||'mixed',questionType:draft.questionType||'mixed'})
   checkQuestions(data)
   const saved=data.assignment?{...newDraft(),...data.assignment}:{...draft,questions:data.questions,source:'AI draft',lectureTitle:data.lectureTitle||selectedLecture?.title||''}
   setDraft(saved)
   update(s=>({...s,assignments:[...s.assignments.filter(a=>a.id!==saved.id),saved]}))
   await loadRecent(false)
   setStatus({kind:'success',text:`Assignment generated and saved: ${saved.questions.length} questions from “${saved.lectureTitle||selectedLecture?.title||'your lecture'}”. Review every question, solution and rubric below, then release. Refresh-safe — find it anytime under Recent assignments.`})
   scrollToDraft()
  }catch(e){
   const wait=/rate.?limit/i.test(e.message)?Math.min(30,Math.max(5,parseInt((e.message.match(/(\d+)\s*(?:s|seconds)/i)||[])[1]||'10',10))):0
   if(wait&&attempt<2){retrying=true;
    for(let left=wait;left>0;left--){setStatus({kind:'generating',text:`AI provider is rate-limited. Auto-retrying in ${left}s (attempt ${attempt+2} of 3) — your lecture and prompt are kept, nothing is lost.`});await new Promise(r=>setTimeout(r,1000))}
    return generate(attempt+1)
   }
   fail('Generation failed: '+e.message+' Nothing was saved. Check the lecture and prompt, then retry — fewer questions (20–25) is faster.')
  }finally{if(!retrying)setBusy(false)}
 }

 async function openRecent(id){
  setBusy(true)
  try{
   const d=await contentApi('/teacher/assignments/'+id)
   setDraft({...newDraft(),...d.assignment})
   setStatus({kind:'success',text:`Opened “${d.assignment.title}” — ${d.assignment.questions.length} questions, ${d.assignment.status}, last saved ${fmtDate(d.assignment.updatedAt)}.`})
   scrollToDraft()
  }catch(e){fail(e.message)}finally{setBusy(false)}
 }

 async function viewSubmissions(a){setSubsFor('loading');try{const d=await contentApi('/teacher/assignments/'+a.id+'/submissions');setSubsFor({id:a.id,title:a.title,...d})}catch(e){setSubsFor(null);fail(e.message)}}
 async function refreshSubs(){if(!subsFor||subsFor==='loading')return;const d=await contentApi('/teacher/assignments/'+subsFor.id+'/submissions');setSubsFor({id:subsFor.id,title:subsFor.title,...d})}
 async function gradeAll(submissionId){
  setGradeBusy(submissionId||'all')
  try{
   const d=await contentApi('/teacher/assignments/'+subsFor.id+'/grade',{body:submissionId?{submissionId}:{}})
   await refreshSubs()
   const sm=d.summary
   setStatus({kind:sm.failed&&!sm.graded&&!sm.partial?'error':'success',text:`AI-assisted grading: ${sm.graded} graded, ${sm.partial} partly graded (retry to finish), ${sm.failed} failed — no grade was saved for failures, ${sm.skipped} already graded. Students see nothing until you release grades.`})
  }catch(e){fail('Grading failed: '+e.message+' No grade was saved.')}finally{setGradeBusy('')}
 }
 async function toggleAutoGrade(enabled){
  try{await contentApi('/teacher/assignments/'+subsFor.id+'/auto-grade',{body:{enabled}});setSubsFor(v=>({...v,autoGrade:enabled}));setStatus({kind:'success',text:enabled?'Auto-grading on: new submissions are AI-graded on submit. You still review and release grades.':'Auto-grading off. Use “Grade submissions” when ready.'})}catch(e){fail(e.message)}
 }
 async function releaseGrades(released=true){
  setGradeBusy('release')
  try{const d=await contentApi('/teacher/assignments/'+subsFor.id+'/release-grades',{body:{released}});await refreshSubs();setStatus({kind:'success',text:released?`Grades released to ${d.changed} student(s).${d.notReady?' '+d.notReady+' submission(s) are not fully graded yet.':''}`:`Grades hidden again for ${d.changed} student(s).`})}catch(e){fail(e.message)}finally{setGradeBusy('')}
 }
 function editGrade(sub,i,patch){
  setGradeEdits(prev=>{
   const base=prev[sub.id]||subsFor.questions.map((_,j)=>({score:sub.grading?.results?.[j]?.score??'',feedback:sub.grading?.results?.[j]?.feedback||''}))
   return {...prev,[sub.id]:base.map((r,j)=>j===i?{...r,...patch}:r)}
  })
 }
 async function saveOverride(sub){
  const results=gradeEdits[sub.id]||subsFor.questions.map((_,j)=>({score:sub.grading?.results?.[j]?.score??'',feedback:sub.grading?.results?.[j]?.feedback||''}))
  if(results.some(r=>r.score===''||Number(r.score)<0||Number(r.score)>10)){fail('Give every question a mark between 0 and 10 before saving your override.');return}
  setGradeBusy('save'+sub.id)
  try{await contentApi('/teacher/assignments/'+subsFor.id+'/submissions/'+sub.id+'/grade',{method:'PUT',body:{results}});setGradeEdits(prev=>{const next={...prev};delete next[sub.id];return next});await refreshSubs();setStatus({kind:'success',text:`Your marks saved for ${sub.studentName}.`})}catch(e){fail(e.message)}finally{setGradeBusy('')}
 }
 function askDelete(a,event){deleteTriggerRef.current=event?.currentTarget||null;setDeleteError('');setPendingDelete(a)}
 function closeDelete(){if(deleting)return;setPendingDelete(null);setDeleteError('');requestAnimationFrame(()=>deleteTriggerRef.current?.focus())}
 async function confirmDelete(){
  const a=pendingDelete;if(!a||deleting)return
  setDeleting(a.id);setBusy(true);setDeleteError('')
  try{
   await contentApi('/teacher/assignments/'+a.id,{method:'DELETE'})
   update(st=>({...st,assignments:st.assignments.filter(x=>x.id!==a.id)}))
   if(draft.id===a.id)setDraft(newDraft())
   setRecent(list=>(list||[]).filter(x=>x.id!==a.id))
   setPendingDelete(null)
   await loadRecent(false)
   setStatus({kind:'success',text:`Deleted “${a.title}” permanently.`})
  }catch(e){setDeleteError('Delete failed: '+e.message);fail('Delete failed: '+e.message)}finally{setDeleting('');setBusy(false)}
 }

 async function upload(e){
  const file=e.target.files[0];e.target.value='';if(!file)return;setBusy(true)
  try{
   if(!/\.(pdf|docx|txt)$/i.test(file.name)||file.size>20*1024*1024)throw new Error('Choose PDF, DOCX or TXT up to 20 MB.')
   const id=crypto.randomUUID();await saveMedia(id,file)
   edit({paper:{id,name:file.name},source:'Teacher upload'})
   setStatus({kind:'success',text:'Assignment paper attached. Add the matching numbered prompts, solutions and rubrics below.'})
  }catch(err){fail(err.message)}finally{setBusy(false)}
 }
 async function downloadPaper(){
  try{const blob=await getMedia(draft.paper.id);if(!blob)throw new Error('This file is unavailable on this device.');download(draft.paper.name,blob,blob.type)}catch(e){fail(e.message)}
 }

 const courseName=id=>(COURSES.find(([cid])=>cid===id)||[])[1]||''
 async function pdfFor(assignment,variant){
  const key=variant+(assignment.id||'draft');setPdfBusy(key)
  try{
   const {blob,filename,pages,questionCount}=await buildAssignmentPdf(assignment,variant,courseName(assignment.courseId))
   downloadBlob(blob,filename)
   setStatus({kind:'success',text:`${variant==='teacher'?'Teacher':'Student'} PDF downloaded: ${filename} — ${questionCount} questions, ${pages} page${pages>1?'s':''}.${variant==='student'?' Questions only, no solutions.':' Includes solutions and rubrics — do not share with students.'}`})
  }catch(e){fail('PDF failed: '+e.message)}finally{setPdfBusy('')}
 }
 async function sharePdf(assignment){
  setPdfBusy('share'+(assignment.id||'draft'))
  try{
   const r=await shareAssignmentPdf(assignment,courseName(assignment.courseId))
   setStatus({kind:'success',text:r.shared?`Shared ${r.filename} (student PDF, questions only).`:`Sharing files is not supported in this browser, so ${r.filename} was downloaded${r.copied?' and a share message was copied — paste it in WhatsApp/email and attach the PDF.':'. Attach it in WhatsApp/email to share.'}`})
  }catch(e){if(e.name!=='AbortError')fail('Share failed: '+e.message)}finally{setPdfBusy('')}
 }
 async function recentPdf(id,variant){
  setPdfBusy(variant+id)
  try{
   const d=await contentApi('/teacher/assignments/'+id)
   const assignment={...newDraft(),...d.assignment}
   if(variant==='share'){setPdfBusy('');await sharePdf(assignment);return}
   setPdfBusy('');await pdfFor(assignment,variant)
  }catch(e){fail(e.message);setPdfBusy('')}
 }

 const submissions=state.submissions.filter(s=>s.assignmentId===draft.id)
 const batches=Math.ceil(draft.count/10)

 return <div className="final-space">
  <div className="final-hero"><span className="final-kicker">FINAL ASSIGNMENT</span><h2>Final assignment</h2>
   <p>Pick a lecture video, add your prompt, generate. The draft is saved automatically and stays here after refresh.</p>
   <div className="final-steps"><span>01 Generate</span><span>02 Review &amp; release</span><span>03 Submit &amp; learn</span></div></div>

  {status.kind!=='idle'&&<div className={'assignment-status '+status.kind} role="status" aria-live="polite">
   <strong>{status.kind==='generating'?'Generating…':status.kind==='success'?'Done':'Not generated'}</strong>
   <span>{status.text}{status.kind==='generating'&&<> Elapsed {elapsed}s. Questions are written in batches of 10 ({batches} batch{batches>1?'es':''} for {draft.count}), so this can take 1–2 minutes. Keep this tab open.</>}</span>
   {status.kind==='error'&&<button type="button" className="t-button secondary" disabled={busy} onClick={generate}>Retry generation</button>}
   {status.kind==='success'&&draft.questions.length>0&&<button type="button" className="t-button secondary" onClick={scrollToDraft}>View {draft.questions.length} questions</button>}
  </div>}

  <section className="t-panel">
   <div className="t-section-heading"><h3>Recent assignments</h3><span className="t-status">{recent===null?'Loading…':recent.length+' saved'}</span></div>
   {recentError&&<p className="final-muted">Could not load saved assignments: {recentError}</p>}
   {recent!==null&&!recent.length&&!recentError&&<p className="final-muted">No saved assignments yet. Generate one below — it will appear here and survive refresh.</p>}
   <div className="assignment-recent">
    {(recent||[]).map(a=><div className={'assignment-recent-row'+(a.id===draft.id?' active':'')} key={a.id}>
     <div><strong>{a.title}</strong><small>{a.questionCount} questions{a.lectureTitle?' · from “'+a.lectureTitle+'”':''} · {a.status} · {a.source} · saved {fmtDate(a.updatedAt)}</small></div>
     <span className="assignment-pdf-actions">
      <button type="button" className="t-button secondary" disabled={busy||a.id===draft.id} onClick={()=>openRecent(a.id)}>{a.id===draft.id?'Open below':'View / Edit'}</button>
      <button type="button" className="t-button secondary" disabled={!!pdfBusy} onClick={()=>recentPdf(a.id,'student')}>Student PDF ↓</button>
      <button type="button" className="t-button secondary" disabled={!!pdfBusy} onClick={()=>recentPdf(a.id,'share')}>Share PDF</button>
      <button type="button" className="t-button secondary" disabled={busy} onClick={()=>viewSubmissions(a)}>Submissions ({a.submissionCount||0})</button>
      <button type="button" className="t-button secondary danger" disabled={busy} onClick={e=>askDelete(a,e)}>{deleting===a.id?'Deleting…':'Delete'}</button>
     </span>
    </div>)}
   </div>
   {subsFor==='loading'&&<p className="final-muted">Loading submissions…</p>}
   {subsFor&&subsFor!=='loading'&&<div className="assignment-submissions">
    <div className="t-section-heading"><h4>Submissions — {subsFor.title} ({subsFor.submissions.length})</h4><button type="button" className="t-button secondary" onClick={()=>setSubsFor(null)}>Close</button></div>
    <div className="final-toolbar">
     <button type="button" className="t-button" disabled={!!gradeBusy||!subsFor.submissions.length} onClick={()=>gradeAll()}>{gradeBusy==='all'?'Grading with AI…':'Grade submissions (AI-assisted)'}</button>
     <button type="button" className="t-button secondary" disabled={!!gradeBusy||!subsFor.submissions.length} onClick={()=>releaseGrades(true)}>{gradeBusy==='release'?'Releasing…':'Release grades to students'}</button>
     <button type="button" className="t-button secondary" disabled={!!gradeBusy} onClick={()=>releaseGrades(false)}>Hide released grades</button>
     <label className="final-check"><input type="checkbox" checked={!!subsFor.autoGrade} onChange={e=>toggleAutoGrade(e.target.checked)}/>Auto-grade on submit</label>
    </div>
    <p className="final-muted">AI-assisted grading marks each answer out of 10 against your solution and rubric. Review and override any mark — students see grades and feedback only after you release them. If AI fails, no grade is saved and you can retry.</p>
    {!subsFor.submissions.length&&<p className="final-muted">No student has submitted yet. Released assignments appear in the student Assignments section.</p>}
    {subsFor.submissions.map(sub=>{const g=sub.grading;const edits=gradeEdits[sub.id];return <details key={sub.id} className="assignment-submission">
     <summary><strong>{sub.studentName}</strong> · {sub.studentEmail} · {fmtDate(sub.submittedAt)} · {sub.answers.filter(t=>t.trim()).length}/{subsFor.questions.length} answered · {g?.releasedAt?`Released: ${g.total}/${g.maxTotal}`:g?.status==='graded'?`AI-graded: ${g.total}/${g.maxTotal} (not released)`:g?.status==='partial'?`Partly graded: ${g.total}/${g.maxTotal} so far — retry to finish`:'Not graded'}{g?.error?' · '+g.error:''}</summary>
     <div className="final-toolbar">
      <button type="button" className="t-button secondary" disabled={!!gradeBusy} onClick={()=>gradeAll(sub.id)}>{gradeBusy===sub.id?'Grading…':g?'Re-grade missing with AI':'Grade with AI'}</button>
      <button type="button" className="t-button secondary" disabled={!!gradeBusy} onClick={()=>saveOverride(sub)}>{gradeBusy==='save'+sub.id?'Saving…':'Save my marks (override)'}</button>
     </div>
     {subsFor.questions.map((q,i)=>{const r=edits?.[i]||{score:g?.results?.[i]?.score??'',feedback:g?.results?.[i]?.feedback||''};return <div key={i}>
      <p><strong>Q{i+1}. {q.prompt}</strong></p>
      <p>{sub.answers[i]?.trim()||<em className="final-muted">No answer</em>}</p>
      <div className="final-grid">
       <label>Marks / 10<input type="number" min="0" max="10" step="0.5" value={r.score} onChange={e=>editGrade(sub,i,{score:e.target.value})}/></label>
       <label>Feedback{g?.results?.[i]?.source==='ai'?' (AI-assisted)':g?.results?.[i]?.source==='teacher'?' (yours)':''}<textarea value={r.feedback} maxLength={1200} onChange={e=>editGrade(sub,i,{feedback:e.target.value})} placeholder="Feedback for the student…"/></label>
      </div>
     </div>})}
    </details>})}
   </div>}
   <div className="final-toolbar"><span className="final-muted">Saved on the server under your teacher account — not just this browser.</span>
    <button className="t-button secondary" disabled={busy} onClick={()=>{setDraft(newDraft());setStatus({kind:'idle',text:''})}}>＋ New assignment</button></div>
  </section>

  <section className="t-panel" ref={draftRef}>
   <div className="t-section-heading"><h3>{draft.questions.length?'Generated assignment — review it here':'Assignment details'}</h3>
    <span className="t-status">{draft.status} · {draft.source}{draft.questions.length?' · '+draft.questions.length+' questions':''}</span></div>

   {draft.questions.length>0&&<div className="assignment-summary">
    <span><strong>{draft.questions.length}</strong> questions</span>
    <span>Lecture: <strong>{draft.lectureTitle||selectedLecture?.title||'—'}</strong></span>
    <span>Status: <strong>{draft.status}</strong></span>
    <span>{draft.id?'Saved on server':'Not saved yet — press Save draft'}</span>
    {!released&&<button type="button" className="t-button secondary" disabled={busy} onClick={()=>save(false)}>Save edits</button>}
    <span className="assignment-pdf-actions">
     <button type="button" className="t-button secondary" disabled={!!pdfBusy} onClick={()=>pdfFor(draft,'student')}>{pdfBusy.startsWith('student')?'Making PDF…':'Student PDF ↓'}</button>
     <button type="button" className="t-button secondary" disabled={!!pdfBusy} onClick={()=>pdfFor(draft,'teacher')}>{pdfBusy.startsWith('teacher')?'Making PDF…':'Teacher PDF ↓'}</button>
     <button type="button" className="t-button" disabled={!!pdfBusy} onClick={()=>sharePdf(draft)}>{pdfBusy.startsWith('share')?'Preparing…':'Share PDF'}</button>
    </span>
    <small className="final-muted">Student PDF = questions only, with answer space. Teacher PDF = solutions + rubrics.</small>
   </div>}

   <fieldset disabled={released||busy} className="final-fields">
    <div className="final-grid">
     <label>Course<select value={draft.courseId} onChange={e=>edit({courseId:e.target.value})}>{COURSES.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
     <label>Assignment title<input maxLength={120} value={draft.title} onChange={e=>edit({title:e.target.value})}/></label>
     <label>Number of questions<input type="number" min="20" max="100" value={draft.count} onChange={e=>edit({count:Number(e.target.value)})}/></label>
     <label>Submission deadline (your local time)<input type="datetime-local" value={draft.deadline} onChange={e=>edit({deadline:e.target.value})}/></label>
     <label>On-time reward points<input type="number" min="0" max="1000" value={draft.points} onChange={e=>edit({points:Number(e.target.value)})}/></label>
    </div>
    <div className="final-grid">
     <label>Course first
      <select aria-label="Course for lecture video" value={pickerCourse||selectedLecture?.courseId||selectedLecture?.course||''} onChange={e=>{setPickerCourse(e.target.value);edit({lectureId:'',lectureTitle:''})}}>
       <option value="">{lectures===null?'Loading your courses…':'Select a course'}</option>
       {[...new Map((lectures||[]).map(l=>[l.courseId||l.course||'Uncategorised',l.course||'Uncategorised'])).entries()].map(([cid,name])=><option value={cid} key={cid}>{name} · {(lectures||[]).filter(l=>(l.courseId||l.course||'Uncategorised')===cid).length} videos</option>)}
      </select></label>
     <label>Lecture video for this assignment
      <select aria-label="Lecture video" value={draft.lectureId||''} disabled={!(pickerCourse||selectedLecture)} onChange={e=>{const l=(lectures||[]).find(v=>v.id===e.target.value);edit({lectureId:e.target.value,lectureTitle:l?.title||''})}}>
       <option value="">{lectures===null?'Loading…':(pickerCourse||selectedLecture)?'Select a lecture video':'Select a course first'}</option>
       {(lectures||[]).filter(l=>(l.courseId||l.course||'Uncategorised')===(pickerCourse||selectedLecture?.courseId||selectedLecture?.course)).map(l=><option value={l.id} key={l.id}>{l.title} · {l.published?'Published':'Draft'} · {(l.transcript||'').trim()?'Transcript ready':(l.notes||'').trim()?'Notes ready':'No transcript yet'}</option>)}
      </select></label>
    </div>
    {lectureError&&<p className="final-muted">Could not load your lectures: {lectureError}</p>}
    {lectures!==null&&!lectures.length&&!lectureError&&<p className="final-muted">No lecture videos yet. Add one in the Lectures tab, transcribe it, then generate an assignment from it.</p>}
    {selectedLecture&&<p className="final-muted">{selectedLecture.videoName||selectedLecture.video?.name||'Lecture video'}{selectedLecture.video?.size?' · '+Math.max(1,Math.round(selectedLecture.video.size/1048576))+' MB':''} · {transcriptReady?'Questions will be based only on this lecture.':'No transcript or notes yet — transcribe this video in the Lectures tab first.'}</p>}
    <div className="final-grid">
     <label>Difficulty<select value={draft.difficulty||'mixed'} onChange={e=>edit({difficulty:e.target.value})}><option value="mixed">Mixed</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>
     <label>Question type<select value={draft.questionType||'mixed'} onChange={e=>edit({questionType:e.target.value})}><option value="mixed">Mixed</option><option value="conceptual">Conceptual</option><option value="application">Application</option><option value="numerical">Numerical</option><option value="practical">Practical task</option></select></label>
    </div>
    <label>Your prompt for the AI (optional)<textarea value={draft.brief} maxLength={12000} onChange={e=>edit({brief:e.target.value})} placeholder="e.g. Focus on the examples from this lecture. More reasoning questions, include one practical task…"/></label>
    <div className="final-toolbar">
     <button type="button" className="t-button" disabled={busy} onClick={generate}>{busy&&status.kind==='generating'?`Generating… ${elapsed}s`:'Generate assignment & solutions with AI'}</button>
     <button type="button" className="t-button secondary" disabled={busy} onClick={()=>{if(!Number.isInteger(draft.count)||draft.count<20||draft.count>100){fail('Choose 20–100 questions.');return}edit({questions:Array.from({length:draft.count},(_,i)=>draft.questions[i]||blankQuestion())});setStatus({kind:'success',text:'Question editor ready below. Existing questions within the selected count were kept.'});scrollToDraft()}}>Prepare manual question editor</button>
    </div>
    <p className="final-muted">Select a lecture video, add your prompt, then generate. The draft saves automatically when generation finishes — you will see a green “Done” box with the question count, and the questions open below. 20–25 questions is a typical starting point.</p>
    <div className="final-grid">
     <label>Upload your assignment paper<input type="file" accept=".pdf,.docx,.txt" onChange={upload}/></label>
     <label>Import questions &amp; solutions (JSON)<input type="file" accept=".json" onChange={async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{if(f.size>2*1024*1024)throw new Error('JSON must be under 2 MB.');const data=JSON.parse(await f.text());checkQuestions(data);edit({questions:data.questions,source:'Teacher import'});setStatus({kind:'success',text:`Imported ${data.questions.length} questions below. Press Save draft to keep them after refresh.`});scrollToDraft()}catch(err){fail(err.message)}}}/></label>
    </div>
    <button className="t-text-button" type="button" onClick={()=>download('assignment-template.json',JSON.stringify({questions:Array.from({length:Number.isInteger(draft.count)&&draft.count>=20&&draft.count<=100?draft.count:20},(_,i)=>({prompt:'Question '+(i+1)+': replace with your course question',solution:'Replace with a complete written solution.',rubric:'Replace with the criteria for a score out of 10.'}))},null,2),'application/json')}>Download import template ↓</button>
   </fieldset>

   {draft.paper&&<div className="final-toolbar"><button className="t-text-button" onClick={downloadPaper}>{draft.paper.name} ↓</button>{!released&&<button className="t-text-button" disabled={busy} onClick={()=>edit({paper:null})}>Remove paper</button>}</div>}

   {draft.questions.length>0
    ?<div className="final-question-list">
      <h4 className="assignment-questions-heading">{draft.questions.length} questions — click any question to see its solution and rubric</h4>
      {draft.questions.map((q,i)=><details className="final-question" key={i} open={i===0}>
       <summary>Question {i+1} <span>{q.prompt||'Write a question'}</span></summary>
       <fieldset className="final-fields" disabled={released||busy}>
        {[['prompt','Question'],['solution','Written solution — shown after submission'],['rubric','Grading rubric — score out of 10']].map(([key,label])=>
         <label key={key}>{label}<textarea maxLength={10000} value={q[key]} onChange={e=>edit({questions:draft.questions.map((v,j)=>j===i?{...v,[key]:e.target.value}:v)})}/></label>)}
       </fieldset></details>)}
     </div>
    :<p className="final-muted">No questions yet. Generate from a lecture above, import JSON, or prepare the manual editor — generated questions will appear here.</p>}

   {!released&&<>
    <label className="final-check"><input type="checkbox" disabled={busy} checked={draft.reviewed} onChange={e=>setDraft({...draft,reviewed:e.target.checked})}/>I reviewed every question, solution and rubric, and checked the deadline.</label>
    <div className="final-toolbar">
     <button className="t-button secondary" disabled={busy} onClick={()=>save(false)}>Save draft</button>
     <button className="t-button" disabled={busy||!draft.reviewed} onClick={()=>save(true)}>Release to student preview ↗</button>
    </div></>}
   {released&&<p className="final-muted">Released assignments are locked so submitted work and deadlines stay consistent.</p>}
  </section>

  <section className="t-panel"><h3>Submissions <span>{submissions.length}</span></h3>
   {submissions.length?submissions.map(s=><details className="final-question" key={s.id}>
    <summary>{s.user} · {s.onTime?'On time':'Late'} · {s.grading?'AI checked':'Awaiting AI check'}</summary>
    <p>{new Date(s.submittedAt).toLocaleString()} · {s.points} preview points</p>
    {s.answers.map((answer,i)=><div key={i}><h4>Question {i+1}</h4><p className="final-written">{answer}</p>{s.grading&&<p>{s.grading.results[i].score}/10 · {s.grading.results[i].feedback}</p>}</div>)}
   </details>):<p>No submissions yet. Students unlock this after all four preview lecture quizzes.</p>}
  </section>
  {pendingDelete&&<div className="delete-modal-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeDelete()}}>
   <div className="delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-assignment-title" aria-describedby="delete-assignment-desc"
    onKeyDown={e=>{if(e.key==='Escape')closeDelete();if(e.key==='Tab'){const f=[...e.currentTarget.querySelectorAll('button:not(:disabled)')];if(!f.length)return;const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}}}>
    <h3 id="delete-assignment-title">Delete assignment?</h3>
    <p id="delete-assignment-desc">“{pendingDelete.title}” will be deleted permanently. This cannot be undone.{pendingDelete.status==='Released'&&<strong> This assignment is released — students will no longer see it.</strong>}</p>
    {deleteError&&<p className="delete-modal-error" role="alert">{deleteError}</p>}
    <div className="delete-modal-actions">
     <button type="button" ref={cancelDeleteRef} className="t-button secondary" disabled={!!deleting} onClick={closeDelete}>Cancel</button>
     <button type="button" className="t-button danger-solid" disabled={!!deleting} onClick={confirmDelete}>{deleting?'Deleting…':'Delete permanently'}</button>
    </div>
   </div>
  </div>}
  <p className="final-muted">Drafts are saved on the server under your teacher account. Release still mirrors to the local student preview on this device.</p>
 </div>
}

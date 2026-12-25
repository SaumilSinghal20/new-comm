import {useEffect,useState} from 'react'
import {contentApi} from './contentApi'
import {buildAssignmentPdf,downloadBlob} from './assignmentPdf'
import './connectedLectures.css'

const fmt=v=>v?new Date(v).toLocaleString([],{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'No deadline'

export default function StudentAssignments(){
 const [list,setList]=useState(null),[error,setError]=useState(''),[open,setOpen]=useState(null)
 async function load(){try{setList((await contentApi('/student/assignments')).assignments||[]);setError('')}catch(e){setList([]);setError(e.message)}}
 useEffect(()=>{load()},[])
 if(open)return <AssignmentDetail id={open} onBack={()=>{setOpen(null);load()}}/>
 return <section className="published-lessons" aria-labelledby="student-assignments-heading">
  <div className="section-heading"><div><h2 id="student-assignments-heading">Assignments</h2><p>Assignments your teachers have released. Open one to read the questions, download the student PDF, and submit your answers.</p></div><button className="outline-button" onClick={load}>Refresh</button></div>
  {error&&<p role="alert">{error}</p>}
  {list===null&&<p>Loading assignments…</p>}
  {list?.length===0&&!error&&<div className="panel empty"><h3>No assignments yet</h3><p>When a teacher releases an assignment, it will appear here.</p></div>}
  <div className="published-grid">{(list||[]).map(a=><button className="published-card" key={a.id} onClick={()=>setOpen(a.id)}>
   <div className="published-cover"><span>{a.courseTitle||a.lectureTitle||'ASSIGNMENT'}</span><b>{a.mySubmission?'✓':'✎'}</b></div>
   <div><h3>{a.title}</h3><p>{[a.courseTitle,a.lectureTitle&&'Lecture: '+a.lectureTitle,a.teacherName&&'By '+a.teacherName].filter(Boolean).join(' · ')}</p>
   <p>{a.questionCount} questions · Deadline: {fmt(a.deadline)}</p>
   <p>{a.mySubmission?`Submitted ${fmt(a.mySubmission.submittedAt)}`:'Not submitted yet'}{a.mySubmission?.grade?` · Grade: ${a.mySubmission.grade.total}/${a.mySubmission.grade.maxTotal}`:''}</p>
   <strong>{a.mySubmission?'View / update answers →':'Open assignment →'}</strong></div>
  </button>)}</div>
 </section>
}

function AssignmentDetail({id,onBack}){
 const [a,setA]=useState(null),[answers,setAnswers]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(''),[notice,setNotice]=useState('')
 useEffect(()=>{contentApi('/student/assignments/'+id).then(d=>{setA(d.assignment);setAnswers(d.assignment.questions.map((_,i)=>d.assignment.mySubmission?.answers?.[i]||''))}).catch(e=>setError(e.message))},[id])
 if(error&&!a)return <section className="published-lessons"><button className="outline-button" onClick={onBack}>← All assignments</button><p role="alert">{error}</p></section>
 if(!a)return <section className="published-lessons"><p>Loading assignment…</p></section>
 const answered=answers.filter(t=>t.trim()).length
 async function downloadPdf(){setBusy('pdf');setError('');try{const {blob,filename}=await buildAssignmentPdf({title:a.title,lectureTitle:a.lectureTitle,deadline:a.deadline,questions:a.questions.map(q=>({prompt:q.prompt}))},'student',a.courseTitle);downloadBlob(blob,filename);setNotice('Student PDF downloaded — questions only, with space to write.')}catch(e){setError(e.message)}finally{setBusy('')}}
 async function submit(e){e.preventDefault();setBusy('submit');setError('');setNotice('');try{const d=await contentApi('/student/assignments/'+id+'/submit',{body:{answers}});setA({...a,mySubmission:d.submission});setNotice(`Submitted ${fmt(d.submission.submittedAt)}. Your teacher can now see your answers. You can update and resubmit anytime.`)}catch(err){setError(err.message)}finally{setBusy('')}}
 return <section className="published-lessons">
  <button className="outline-button" onClick={onBack}>← All assignments</button>
  <div className="section-heading"><div><span className="eyebrow">{a.courseTitle||'Assignment'}</span><h2>{a.title}</h2>
  <p>{[a.lectureTitle&&'Lecture: '+a.lectureTitle,a.teacherName&&'By '+a.teacherName,`${a.questions.length} questions`,`Deadline: ${fmt(a.deadline)}`].filter(Boolean).join(' · ')}</p>
  {a.mySubmission&&<p>✓ Submitted {fmt(a.mySubmission.submittedAt)} — you can update your answers below and resubmit.{a.mySubmission.grade?' Resubmitting clears this grade until your teacher grades and releases again.':''}</p>}
  {a.mySubmission?.grade&&<div className="panel" role="status"><h3>Your grade: {a.mySubmission.grade.total} / {a.mySubmission.grade.maxTotal}</h3><p>{a.mySubmission.grade.label}. Released {fmt(a.mySubmission.grade.releasedAt)}. Per-question marks and feedback are under each answer below.</p></div>}</div>
  <button className="outline-button" disabled={!!busy} onClick={downloadPdf}>{busy==='pdf'?'Preparing PDF…':'Download student PDF ↓'}</button></div>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  <form onSubmit={submit}>
   {a.questions.map((q,i)=><div className="panel" key={i} style={{marginBottom:12}}>
    <h3>Q{i+1}. {q.prompt}</h3>
    <label>Your answer<textarea value={answers[i]||''} maxLength={10000} rows={4} style={{width:'100%'}} placeholder="Write your answer in your own words…" onChange={e=>setAnswers(answers.map((v,j)=>j===i?e.target.value:v))}/></label>
    {a.mySubmission?.grade?.results?.[i]&&<p><strong>{a.mySubmission.grade.results[i].score} / 10</strong> — {a.mySubmission.grade.results[i].feedback}</p>}
   </div>)}
   <p>{answered} of {a.questions.length} answered</p>
   <button className="primary-button" disabled={!!busy||answered===0}>{busy==='submit'?'Submitting…':a.mySubmission?'Update submission':'Submit answers'}</button>
  </form>
 </section>
}

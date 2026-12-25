import {useEffect,useState} from 'react'
import {contentApi} from './contentApi'

// Real, server-backed course feedback: one review per student per course,
// stored against the database courseId and visible only to that course's
// teacher (and administrators). Sample preview courses have no courseId and
// get an honest note instead of a browser-local fake review.
export function CourseFeedback({courseId,title}){
 const [rating,setRating]=useState(0),[feedback,setFeedback]=useState('')
 const [existing,setExisting]=useState(null),[summary,setSummary]=useState(null)
 const [loading,setLoading]=useState(!!courseId),[busy,setBusy]=useState(false)
 const [status,setStatus]=useState(''),[blocked,setBlocked]=useState('')
 useEffect(()=>{
  if(!courseId)return
  let live=true
  contentApi('/student/courses/'+courseId+'/feedback')
   .then(data=>{
    if(!live)return
    setExisting(data.feedback);setSummary(data.summary)
    if(data.feedback){setRating(data.feedback.rating);setFeedback(data.feedback.feedback)}
   })
   .catch(e=>{if(live)setBlocked(e.message)})
   .finally(()=>{if(live)setLoading(false)})
  return()=>{live=false}
 },[courseId])
 if(!courseId)return <section className="course-feedback"><span className="mini-badge">YOUR VOICE MATTERS</span><h3>How was this course?</h3><p>Feedback is collected on real published courses and goes to that course’s teacher. Sample preview courses do not collect feedback.</p></section>
 if(loading)return <section className="course-feedback"><span className="mini-badge">YOUR VOICE MATTERS</span><h3>How was this course?</h3><p>Loading your feedback…</p></section>
 if(blocked)return <section className="course-feedback"><span className="mini-badge">YOUR VOICE MATTERS</span><h3>How was this course?</h3><p>{blocked}</p></section>
 async function submit(e){
  e.preventDefault()
  if(!rating||!feedback.trim())return
  setBusy(true);setStatus('')
  try{
   const data=await contentApi('/student/courses/'+courseId+'/feedback',{body:{rating,feedback:feedback.trim()}})
   setExisting(data.feedback)
   setStatus(existing?'Feedback updated. Your teacher sees the new version.':'Feedback sent. Your teacher can see your name, rating and feedback.')
  }catch(err){setStatus(err.message)}
  finally{setBusy(false)}
 }
 return <form className="course-feedback" onSubmit={submit}><span className="mini-badge">YOUR VOICE MATTERS</span><h3>How was {title||'this course'}?</h3><p>Rate it out of 5 and tell your teacher what helped, or what could be clearer.</p>
  {summary?.count>0&&<p>{summary.average} / 5 average from {summary.count} {summary.count===1?'student review':'student reviews'}.</p>}
  <div className="rating-stars" role="group" aria-label="Course rating">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-label={n+' out of 5 stars'} aria-pressed={rating===n} onClick={()=>{setRating(n);setStatus('')}} className={n<=rating?'selected':''}>★</button>)}<span>{rating?rating+'/5':'Choose a rating'}</span></div>
  <label>Your feedback<textarea required maxLength={2000} value={feedback} onChange={e=>{setFeedback(e.target.value);setStatus('')}} placeholder="What worked well? What would you improve?"/></label>
  <button className="primary-button" disabled={busy||!rating||!feedback.trim()}>{busy?'Sending…':existing?'Update feedback':'Submit feedback'} ↗</button>
  <small>One review per student per course. Your teacher can view your name, rating and feedback.</small>
  {status&&<p role="status">{status}</p>}
 </form>
}

export function TeacherFeedback(){
 const [rows,setRows]=useState([]),[summary,setSummary]=useState(null),[filter,setFilter]=useState('All')
 const [loading,setLoading]=useState(true),[error,setError]=useState('')
 useEffect(()=>{
  contentApi('/teacher/feedback')
   .then(data=>{setRows(data.feedback);setSummary(data.summary)})
   .catch(e=>setError(e.message))
   .finally(()=>setLoading(false))
 },[])
 const courses=[...new Set(rows.map(r=>r.courseTitle))]
 const shown=rows.filter(r=>filter==='All'||r.courseTitle===filter)
 const shownAverage=shown.length?(shown.reduce((sum,r)=>sum+r.rating,0)/shown.length).toFixed(1):null
 return <section className="t-panel"><span className="t-eyebrow">LISTEN. REFINE. KEEP TEACHING.</span><h2>Student feedback</h2><p>Ratings and feedback from students on your courses. Only you and administrators can see these reviews.</p>
  {error&&<p role="alert">{error}</p>}
  {loading?<p>Loading feedback…</p>:<>
   <div className="t-section-heading"><h3>{shownAverage?shownAverage+' / 5':'No ratings yet'} <small>· {shown.length} reviews{summary&&filter==='All'&&summary.average!==null?' · overall average '+summary.average+' / 5':''}</small></h3><label>Course<select value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option>{courses.map(c=><option key={c}>{c}</option>)}</select></label></div>
   {shown.map(r=><article className="feedback-review" key={r.id}><span className="feedback-stars" aria-label={r.rating+' out of 5 stars'}>{'★'.repeat(r.rating)}{'☆'.repeat(5-r.rating)}</span><h3>{r.courseTitle}</h3><small>{r.authorName} · {new Date(r.updatedAt||r.createdAt).toLocaleDateString()}</small><p>{r.feedback}</p></article>)}
   {!shown.length&&<p>Student reviews will appear here after students submit feedback from your courses. Feedback opens to enrolled students, and to everyone on free courses.</p>}
  </>}
 </section>
}

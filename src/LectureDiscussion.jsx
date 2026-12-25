import {useCallback,useEffect,useState} from 'react'
import {contentApi} from './contentApi'
import './discussion.css'

const REPORT_REASONS=['Spam or advertising','Harassment or bullying','Hate or abusive content','Off-topic or misleading','Other']

// Real, server-backed discussion for a published lecture. `thread` must
// carry the database lectureId; sample/preview courses have none and get an
// honest note instead of a browser-local fake thread.
export function LectureDiscussion({thread,teacher=false}){
 const lectureId=thread?.lectureId
 const [comments,setComments]=useState([]),[canModerate,setCanModerate]=useState(false),[hasMore,setHasMore]=useState(false)
 const [loading,setLoading]=useState(!!lectureId),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [text,setText]=useState(''),[sort,setSort]=useState('Newest')
 const [replyTo,setReplyTo]=useState(null),[reply,setReply]=useState('')
 const [expanded,setExpanded]=useState({}),[reporting,setReporting]=useState(null)
 const [reason,setReason]=useState(REPORT_REASONS[0]),[details,setDetails]=useState('')
 const base='/student/lectures/'+lectureId+'/discussion'
 const refresh=useCallback(async()=>{
  if(!lectureId)return
  try{
   const data=await contentApi(base)
   setComments(data.comments);setCanModerate(data.canModerate);setHasMore(data.hasMore);setError('')
  }catch(e){setError(e.message)}finally{setLoading(false)}
 },[base,lectureId])
 useEffect(()=>{refresh()},[refresh])
 if(!lectureId)return <section className="lecture-discussion"><div className="discussion-heading"><div><span className="discussion-eyebrow">LEARN TOGETHER</span><h3>Lecture discussion</h3></div></div><p className="discussion-local">Discussions live on real published lectures, where your classmates and teacher can see them. Open a lecture from your course folders to join its discussion — sample preview courses do not have one.</p></section>
 const roots=comments.filter(c=>!c.parentId).sort((a,b)=>sort==='Top liked'
  ? b.likes-a.likes||new Date(b.createdAt)-new Date(a.createdAt)
  : new Date(b.createdAt)-new Date(a.createdAt))
 async function act(action,success){
  setBusy(true);setError('')
  try{await action();if(success)setNotice(success);await refresh();return true}
  catch(e){setError(e.message);return false}
  finally{setBusy(false)}
 }
 async function post(e,target){
  e.preventDefault()
  const body=(target?reply:text).trim()
  if(!body||body.length>2000)return
  const parentId=target?target.parentId||target.id:null
  if(await act(()=>contentApi(base,{body:{body,parentId}}),'Posted to the lecture discussion.')){
   if(target){setReply('');setReplyTo(null);setExpanded(prev=>({...prev,[parentId]:true}))}
   else setText('')
  }
 }
 function renderComment(c,isReply=false){
  const children=comments.filter(r=>r.parentId===c.id)
  return <article key={c.id} className={'lecture-comment '+(isReply?'is-reply':'')}>
   <span className="discussion-avatar" aria-hidden="true">{c.authorName.slice(0,2).toUpperCase()}</span>
   <div className="comment-content"><div className="comment-byline"><b>{c.authorName}</b>{c.authorRole==='teacher'&&<span className="discussion-teacher">Teacher</span>}{c.authorRole==='admin'&&<span className="discussion-teacher">Admin</span>}{c.hidden&&<span className="discussion-teacher">Hidden</span>}{canModerate&&c.reportCount>0&&<span className="discussion-teacher">{c.reportCount} {c.reportCount===1?'report':'reports'}</span>}<time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></div>
    {c.deleted?<p><em>This comment was deleted.</em></p>:<p>{c.replyToName&&<strong className="reply-mention">@{c.replyToName} </strong>}{c.body}</p>}
    {canModerate&&c.reports?.length>0&&<ul className="discussion-reports">{c.reports.map((r,i)=><li key={i}>Reported by {r.reporterName}: {r.reason}{r.details?' — '+r.details:''}</li>)}</ul>}
    {!c.deleted&&<div className="comment-actions">
     <button type="button" disabled={busy} aria-label={'Like comment by '+c.authorName} aria-pressed={c.myVote===1} onClick={()=>act(()=>contentApi(base+'/'+c.id+'/vote',{body:{value:1}}))}>↑ Like <span>{c.likes}</span></button>
     <button type="button" disabled={busy} aria-label={'Dislike comment by '+c.authorName} aria-pressed={c.myVote===-1} onClick={()=>act(()=>contentApi(base+'/'+c.id+'/vote',{body:{value:-1}}))}>↓ Dislike <span>{c.dislikes}</span></button>
     <button type="button" onClick={()=>{setReplyTo(c.id);setReply('')}}>Reply</button>
     {!c.mine&&<button type="button" disabled={c.reportedByMe} onClick={()=>{setReporting(c.id);setReason(REPORT_REASONS[0]);setDetails('')}}>{c.reportedByMe?'Reported':'Report'}</button>}
     {c.mine&&<button type="button" disabled={busy} onClick={()=>act(()=>contentApi(base+'/'+c.id,{method:'DELETE'}),'Comment deleted.')}>Delete</button>}
     {canModerate&&<button type="button" disabled={busy} onClick={()=>act(()=>contentApi(base+'/'+c.id+'/hide',{body:{hidden:!c.hidden}}),c.hidden?'Comment is visible again.':'Comment hidden from students.')}>{c.hidden?'Unhide':'Hide'}</button>}
    </div>}
    {replyTo===c.id&&<form className="discussion-composer reply-composer" onSubmit={e=>post(e,c)}><label>Reply to {c.authorName}<textarea autoFocus required maxLength={2000} value={reply} onChange={e=>setReply(e.target.value)} placeholder="Add to the conversation…"/></label><div><small>{reply.length}/2000</small><button type="button" onClick={()=>{setReplyTo(null);setReply('')}}>Cancel</button><button type="submit" className="discussion-primary" disabled={busy||!reply.trim()}>Post reply</button></div></form>}
    {reporting===c.id&&<form className="discussion-report" onSubmit={async e=>{e.preventDefault();if(await act(()=>contentApi(base+'/'+c.id+'/report',{body:{reason,details:details.trim()}}),'Report sent to the lecture teacher for review.'))setReporting(null)}}><h4>Report this comment</h4><p>Choose a reason. Reporting does not remove the comment automatically; the teacher reviews reports.</p><label>Report reason<select value={reason} onChange={e=>setReason(e.target.value)}>{REPORT_REASONS.map(r=><option key={r}>{r}</option>)}</select></label><label>Additional context (optional)<textarea maxLength={500} value={details} onChange={e=>setDetails(e.target.value)}/></label><div><button type="button" onClick={()=>setReporting(null)}>Cancel</button><button className="discussion-primary" type="submit" disabled={busy}>Send report</button></div></form>}
    {!isReply&&children.length>0&&<button type="button" className="discussion-replies" aria-expanded={!!expanded[c.id]} onClick={()=>setExpanded({...expanded,[c.id]:!expanded[c.id]})}>{expanded[c.id]?'Hide':'View'} {children.length} {children.length===1?'reply':'replies'} ↓</button>}
    {!isReply&&expanded[c.id]&&<div className="discussion-thread">{children.map(r=>renderComment(r,true))}</div>}
   </div>
  </article>
 }
 return <section className="lecture-discussion"><div className="discussion-heading"><div><span className="discussion-eyebrow">LEARN TOGETHER</span><h3>Lecture discussion <span>{comments.length}</span></h3></div><label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option>Newest</option><option>Top liked</option></select></label></div>
  <p className="discussion-context">{thread.lecture} · {thread.course}</p>
  <form className="discussion-composer" onSubmit={e=>post(e,null)}><label>{teacher?'Add a teacher comment':'Join the discussion'}<textarea required maxLength={2000} value={text} onChange={e=>setText(e.target.value)} placeholder="Share a question, a helpful example, or your take on the lecture…"/></label><div><small>{text.length}/2000 · Be kind. Stay on topic.</small><button className="discussion-primary" type="submit" disabled={busy||!text.trim()}>Post comment</button></div></form>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status" className="discussion-notice">{notice}</p>}
  {loading?<p>Loading discussion…</p>:roots.length?roots.map(c=>renderComment(c)):<div className="discussion-empty"><b>Start something worth discussing.</b><p>Be the first to share a question or help someone understand.</p></div>}
  {hasMore&&<p className="discussion-local">Showing the most recent comments in this discussion.</p>}
 </section>
}

export function TeacherDiscussions(){
 const [lectures,setLectures]=useState([]),[selected,setSelected]=useState(''),[course,setCourse]=useState('')
 const [loading,setLoading]=useState(true),[error,setError]=useState('')
 useEffect(()=>{
  contentApi('/teacher/discussions')
   .then(data=>{setLectures(data.lectures)})
   .catch(e=>setError(e.message))
   .finally(()=>setLoading(false))
 },[])
 const courseLectures=lectures.filter(l=>(l.courseId||l.course)===course)
 const lecture=courseLectures.find(l=>l.id===selected)||courseLectures[0]
 return <section className="t-panel"><span className="t-eyebrow">YOUR CLASSROOM CONVERSATIONS</span><h2>Lecture discussions</h2><p>Reply to students on your published lectures, review reports, and hide comments that break the rules. Only you (and administrators) see reports.</p>
  {error&&<p role="alert">{error}</p>}
  {loading?<p>Loading discussions…</p>:lectures.length?<>
   <label>Course first<select aria-label="Course" value={course} onChange={e=>{setCourse(e.target.value);setSelected('')}}><option value="">Select a course</option>{[...new Map(lectures.map(l=>[l.courseId||l.course,l.course])).entries()].map(([cid,name])=><option key={cid} value={cid}>{name} · {lectures.filter(l=>(l.courseId||l.course)===cid).length} videos</option>)}</select></label>
   {course&&lecture?<>
    <label>Lecture video<select value={lecture.id} onChange={e=>setSelected(e.target.value)}>{courseLectures.map(l=><option key={l.id} value={l.id}>{l.title} · {l.commentCount} comments{l.reportCount?' · '+l.reportCount+' reports':''}</option>)}</select></label>
    <LectureDiscussion key={lecture.id} thread={{lectureId:lecture.id,lecture:lecture.title,course:lecture.course,courseId:lecture.courseId}} teacher/>
   </>:<p>Select a course to see its lecture discussions.</p>}
  </>:<div className="discussion-empty"><h3>No published lectures yet.</h3><p>Publish a lecture and its student discussion will appear here.</p></div>}
 </section>
}

import {useEffect, useState} from 'react'
import {read} from './teacherStorage'
import {DISCUSSION_KEY, emptyDiscussion, changeVote, voteCount, addReport} from './discussionModel'
import './discussion.css'

function useDiscussions() {
  const [data, setData] = useState(() => read(DISCUSSION_KEY, emptyDiscussion()))
  const [error, setError] = useState('')
  useEffect(() => {
    const refresh = () => setData(read(DISCUSSION_KEY, emptyDiscussion()))
    window.addEventListener('storage', refresh)
    window.addEventListener('discussions-updated', refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('discussions-updated', refresh)
    }
  }, [])
  function update(transform) {
    try {
      const next = transform(read(DISCUSSION_KEY, emptyDiscussion()))
      localStorage.setItem(DISCUSSION_KEY, JSON.stringify(next))
      setData(next)
      setError('')
      window.dispatchEvent(new Event('discussions-updated'))
      return true
    } catch { setError('Could not save. Your text is still here; please try again.'); return false }
  }
  return {data, update, error}
}
function identity(teacher) {
  const profile = read(teacher ? 'ap_teacher_public_profile' : 'ap_profile', {})
  return {
    id: (teacher ? 'teacher:' : 'student:') + (localStorage.getItem('ap_learner_id') || 'preview'),
    name: teacher ? profile.name || 'Preview teacher' : localStorage.getItem('ap_full_name') || profile.name || 'Preview student',
    role: teacher ? 'Teacher' : 'Student',
  }
}
export function LectureDiscussion({thread, teacher = false}) {
  const {data, update, error} = useDiscussions()
  const [text, setText] = useState(''), [sort, setSort] = useState('Newest')
  const [replyTo, setReplyTo] = useState(null), [reply, setReply] = useState('')
  const [expanded, setExpanded] = useState({}), [reporting, setReporting] = useState(null)
  const [reason, setReason] = useState('Spam or advertising'), [details, setDetails] = useState(''), [notice, setNotice] = useState('')
  const actor = identity(teacher)
  const comments = data.comments.filter(c => c.threadId === thread.id)
  const roots = comments.filter(c => !c.parentId).sort((a,b) => sort === 'Top liked'
    ? voteCount(data.votes,b.id,1)-voteCount(data.votes,a.id,1) || b.createdAt.localeCompare(a.createdAt)
    : b.createdAt.localeCompare(a.createdAt))
  function post(e, target) {
    e.preventDefault()
    const body = (target ? reply : text).trim()
    if (!body || body.length > 2000) return
    const parentId = target ? target.parentId || target.id : null
    const comment = {id: crypto.randomUUID(), threadId: thread.id, parentId, replyTo: target?.name || null, name: actor.name, role: actor.role, authorId: actor.id, body, createdAt: new Date().toISOString()}
    if (update(d => ({...d, threads: d.threads.some(t => t.id === thread.id) ? d.threads : [...d.threads, thread], comments: [...d.comments, comment]}))) {
      if (target) { setReply(''); setReplyTo(null); setExpanded({...expanded,[parentId]:true}) }
      else setText('')
      setNotice('Posted in this browser’s lecture discussion.')
    }
  }
  function vote(c,value) { update(d => ({...d,votes:changeVote(d.votes,c.id,actor.id,value)})) }
  function renderComment(c, isReply=false) {
    const children = comments.filter(r => r.parentId === c.id)
    const reported = data.reports.some(r => r.commentId === c.id && r.actorId === actor.id)
    return <article key={c.id} className={'lecture-comment '+(isReply?'is-reply':'')}>
      <span className="discussion-avatar" aria-hidden="true">{c.name.slice(0,2).toUpperCase()}</span>
      <div className="comment-content"><div className="comment-byline"><b>{c.name}</b>{c.role==='Teacher'&&<span className="discussion-teacher">Teacher · preview</span>}<time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></div>
        <p>{c.replyTo&&<strong className="reply-mention">@{c.replyTo} </strong>}{c.body}</p>
        <div className="comment-actions">
          <button type="button" aria-label={'Like comment by '+c.name} aria-pressed={data.votes[c.id]?.[actor.id]===1} onClick={()=>vote(c,1)}>↑ Like <span>{voteCount(data.votes,c.id,1)}</span></button>
          <button type="button" aria-label={'Dislike comment by '+c.name} aria-pressed={data.votes[c.id]?.[actor.id]===-1} onClick={()=>vote(c,-1)}>↓ Dislike <span>{voteCount(data.votes,c.id,-1)}</span></button>
          <button type="button" onClick={()=>{setReplyTo(c.id);setReply('')}}>Reply</button>
          <button type="button" disabled={reported} onClick={()=>{setReporting(c.id);setReason('Spam or advertising');setDetails('')}}>{reported?'Report saved':'Report'}</button>
        </div>
        {replyTo===c.id&&<form className="discussion-composer reply-composer" onSubmit={e=>post(e,c)}><label>Reply to {c.name}<textarea autoFocus required maxLength={2000} value={reply} onChange={e=>setReply(e.target.value)} placeholder="Add to the conversation…"/></label><div><small>{reply.length}/2000</small><button type="button" onClick={()=>{setReplyTo(null);setReply('')}}>Cancel</button><button type="submit" className="discussion-primary" disabled={!reply.trim()}>Post reply</button></div></form>}
        {reporting===c.id&&<form className="discussion-report" onSubmit={e=>{e.preventDefault();if(update(d=>({...d,reports:addReport(d.reports,{id:crypto.randomUUID(),commentId:c.id,threadId:thread.id,actorId:actor.id,reason,details:details.trim(),createdAt:new Date().toISOString()})}))){setReporting(null);setNotice('Report saved locally. It has not been sent to moderators; moderation needs the backend.')}}}><h4>Report this comment</h4><p>Choose a reason. Reporting does not remove the comment.</p><label>Report reason<select value={reason} onChange={e=>setReason(e.target.value)}>{['Spam or advertising','Harassment or bullying','Hate or abusive content','Off-topic or misleading','Other'].map(r=><option key={r}>{r}</option>)}</select></label><label>Additional context (optional)<textarea maxLength={500} value={details} onChange={e=>setDetails(e.target.value)}/></label><div><button type="button" onClick={()=>setReporting(null)}>Cancel</button><button className="discussion-primary" type="submit">Save report</button></div></form>}
        {!isReply&&children.length>0&&<button type="button" className="discussion-replies" aria-expanded={!!expanded[c.id]} onClick={()=>setExpanded({...expanded,[c.id]:!expanded[c.id]})}>{expanded[c.id]?'Hide':'View'} {children.length} {children.length===1?'reply':'replies'} ↓</button>}
        {!isReply&&expanded[c.id]&&<div className="discussion-thread">{children.map(r=>renderComment(r,true))}</div>}
      </div>
    </article>
  }
  return <section className="lecture-discussion"><div className="discussion-heading"><div><span className="discussion-eyebrow">LEARN TOGETHER</span><h3>Lecture discussion <span>{comments.length}</span></h3></div><label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option>Newest</option><option>Top liked</option></select></label></div><p className="discussion-context">{thread.lecture} · {thread.course}</p><p className="discussion-local">Local preview · shared between student and teacher views in this browser. Live classmates and moderation require the backend.</p><form className="discussion-composer" onSubmit={e=>post(e,null)}><label>{teacher?'Add a teacher comment':'Join the discussion'}<textarea required maxLength={2000} value={text} onChange={e=>setText(e.target.value)} placeholder="Share a question, a helpful example, or your take on the lecture…"/></label><div><small>{text.length}/2000 · Be kind. Stay on topic.</small><button className="discussion-primary" type="submit" disabled={!text.trim()}>Post comment</button></div></form>{error&&<p role="alert">{error}</p>}{notice&&<p role="status" className="discussion-notice">{notice}</p>}{roots.length?roots.map(c=>renderComment(c)):<div className="discussion-empty"><b>Start something worth discussing.</b><p>Be the first to share a question or help someone understand.</p></div>}</section>
}
export function TeacherDiscussions() {
  const {data} = useDiscussions()
  const [selected,setSelected] = useState('')
  const thread = data.threads.find(t=>t.id===selected) || data.threads[0]
  return <section className="t-panel"><span className="t-eyebrow">YOUR CLASSROOM CONVERSATIONS</span><h2>Lecture discussions</h2><p>Reply to students, join a thread, and keep the conversation helpful.</p>{thread?<><label>Choose a lecture discussion<select value={thread.id} onChange={e=>setSelected(e.target.value)}>{data.threads.map(t=><option key={t.id} value={t.id}>{t.course} / {t.lecture}</option>)}</select></label><LectureDiscussion key={thread.id} thread={thread} teacher/></>:<div className="discussion-empty"><h3>No conversations yet.</h3><p>Post a comment from a student lecture to see its discussion here.</p></div>}</section>
}

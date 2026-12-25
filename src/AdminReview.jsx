import EnrollmentAdmin from './EnrollmentAdmin'
import AdminPayments from './AdminPayments'
import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {contentApi} from './contentApi'
import './teacher.css'
export default function AdminReview(){const [applications,setApplications]=useState([]),[error,setError]=useState(''),[feedback,setFeedback]=useState({}),[busy,setBusy]=useState(false)
 async function load(){try{setApplications((await contentApi('/admin/applications')).applications)}catch(e){setError(e.message)}}
 useEffect(()=>{load()},[])
 async function review(userId,status){setBusy(true);setError('');try{await contentApi('/admin/applications/'+userId+'/review',{body:{status,feedback:feedback[userId]||''}});await load()}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <div className="teacher-entry" style={{padding:32}}><div style={{maxWidth:1000,margin:'auto'}}><Link to="/dashboard">Student workspace</Link><AdminPayments/><EnrollmentAdmin/><h1>Teacher application review</h1><p>Approve verified educators before they can upload and publish.</p>{error&&<p role="alert">{error}</p>}{!applications.length&&<p>No applications yet.</p>}{applications.map(a=><section className="t-panel application-form" style={{marginBottom:20}} key={a.userId}><h2>{a.name} <small>· {a.status}</small></h2><p>{a.email} · {a.subject} · {a.experience} years</p><p>{a.qualification} / {a.institution}</p><p>{a.bio}</p><p><a href={a.portfolio} target="_blank" rel="noreferrer">Portfolio</a> · <a href={a.sample} target="_blank" rel="noreferrer">Teaching sample</a></p><label>Feedback<textarea value={feedback[a.userId]||''} onChange={e=>setFeedback({...feedback,[a.userId]:e.target.value})}/></label><div className="t-actions"><button className="t-button" disabled={busy} onClick={()=>review(a.userId,'approved')}>Approve</button><button className="t-button secondary" disabled={busy} onClick={()=>review(a.userId,'rejected')}>Request improvements</button></div></section>)}</div></div>
}

import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {me} from './api/api'
export default function BackendGate({teacher=false,admin=false,children}){
 const [user,setUser]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 useEffect(()=>{me().then(setUser).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[])
 if(loading)return <section className="panel" style={{margin:'60px auto',maxWidth:650,padding:32}}>Loading your account…</section>
 if(error||!user)return <section className="panel" style={{margin:'60px auto',maxWidth:650,padding:32}}><h2>Sign in to continue.</h2><p>{error}</p><Link className="primary-button" to={'/login?next='+(teacher?'teacher':admin?'admin':'student')}>Sign in</Link><p><Link to="/signup">Create an account</Link></p></section>
 if(admin&&user.role!=='admin')return <section className="panel" style={{padding:32}}><h2>Review team access required.</h2><Link to="/dashboard">Go to your workspace</Link></section>
 if(teacher&&user.role!=='admin'&&user.teacherStatus!=='approved')return <section className="panel" style={{margin:'60px auto',maxWidth:650,padding:32}}><h2>Your teaching journey starts with approval.</h2><p>Submit your details for review. Approved teachers can upload and publish lectures.</p><Link className="primary-button" to="/teacher">View teacher application</Link><p><Link to="/dashboard">Student workspace</Link></p></section>
 return children
}

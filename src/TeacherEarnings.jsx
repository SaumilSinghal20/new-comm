import {useEffect,useState} from 'react'
import {contentApi} from './contentApi'
const rupees=paise=>'₹'+(paise/100).toLocaleString('en-IN',{maximumFractionDigits:2})
export default function TeacherEarnings(){
 const [data,setData]=useState(null),[error,setError]=useState('')
 useEffect(()=>{contentApi('/teacher/earnings').then(setData).catch(e=>setError(e.message))},[])
 if(error)return <p role="alert">{error}</p>
 if(!data)return <p role="status">Loading earnings…</p>
 if(!data.enabled)return <><section className="payout-banner"><div><span className="t-eyebrow">PAYMENTS NOT CONNECTED</span><h3>No sales or payouts yet</h3><p>Razorpay keys are not added on the server yet, so students cannot buy courses and no sales have been recorded. Set a course price in Lectures; once keys are added, real sales appear here.</p></div><span className="t-status">Payments not connected</span></section></>
 const t=data.totals
 return <><section className="payout-banner"><div><span className="t-eyebrow">RAZORPAY · {data.mode==='live'?'LIVE':'TEST MODE'}</span><h3>{rupees(t.teacherNetPaise??t.netPaise)} net payable from {t.sales} sale{t.sales===1?'':'s'}</h3><p>Gross {rupees(t.grossPaise)} · Platform fee (2%) −{rupees(t.platformFeePaise)} · Refunded {rupees(t.refundedPaise)}. Your net is gross minus the 2% platform fee; Razorpay's own processing fees are separate.</p></div><span className="t-status">{data.mode==='live'?'Live payments':'Test mode'}</span></section>
 <div className="t-panel"><h3>Course sales</h3>{!data.payments.length&&<p>No sales yet. Set a price on a paid course and students will see a Buy button.</p>}
 {data.payments.map(p=><div className="reward-transaction" key={p.id}><span>{p.courseTitle}<small>{p.studentName} · {new Date(p.createdAt).toLocaleString()} · {p.status}{p.refundStatus?' ('+p.refundStatus+')':''}{p.mode==='test'?' · test':''}</small></span><b>{rupees(p.teacherNetPaise??p.amountPaise)} net<small>gross {rupees(p.amountPaise)} · platform fee −{rupees(p.platformFeePaise)}</small></b></div>)}</div></>
}

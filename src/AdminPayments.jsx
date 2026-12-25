import {useEffect,useState} from 'react'
import {contentApi} from './contentApi'
import './adminPayments.css'
const rupees=paise=>'₹'+((paise||0)/100).toLocaleString('en-IN',{maximumFractionDigits:2})
export default function AdminPayments(){
 const [data,setData]=useState(null),[error,setError]=useState('')
 useEffect(()=>{contentApi('/admin/payments').then(setData).catch(e=>setError(e.message))},[])
 if(error)return <section className="t-panel"><h2>Payments</h2><p role="alert">{error}</p></section>
 if(!data)return <section className="t-panel"><h2>Payments</h2><p role="status">Loading payments…</p></section>
 const t=data.totals
 return <section aria-label="All platform payments">
  <h2>Payments</h2>
  <p>Every course payment on CommunityLearn. The platform keeps a 2% cut of each sale; the teacher's net is the rest. Razorpay settles the full amount to your account, so teacher payouts are the net amounts below.</p>
  <div className="admin-pay-cards">
   <div className="t-panel"><span className="t-eyebrow">GROSS COLLECTED</span><b>{rupees(t.grossPaise)}</b><small>{t.sales} sale{t.sales===1?'':'s'} · {t.counts.paid} paid · {t.counts.refunded} refunded</small></div>
   <div className="t-panel"><span className="t-eyebrow">YOUR 2% PLATFORM CUT</span><b>{rupees(t.platformFeePaise)}</b><small>Kept from every transaction</small></div>
   <div className="t-panel"><span className="t-eyebrow">TEACHER NET PAYABLE</span><b>{rupees(t.teacherNetPaise)}</b><small>Across all teachers</small></div>
   <div className="t-panel"><span className="t-eyebrow">REFUNDED</span><b>{rupees(t.refundedPaise)}</b><small>{data.mode==='live'?'Live payments':'Test mode'}</small></div>
  </div>
  {!!data.byTeacher.length&&<div className="t-panel"><h3>By teacher</h3>
   {data.byTeacher.map(x=><div className="reward-transaction" key={x.teacherId}><span>{x.teacherName}<small>{x.teacherEmail} · {x.totals.sales} sale{x.totals.sales===1?'':'s'} · gross {rupees(x.totals.grossPaise)} · platform cut {rupees(x.totals.platformFeePaise)}</small></span><b>{rupees(x.totals.teacherNetPaise)} net</b></div>)}
  </div>}
  <div className="t-panel"><h3>All transactions</h3>
   {!data.payments.length&&<p>No payments yet.</p>}
   {!!data.payments.length&&<div className="admin-pay-scroll"><table className="admin-pay-table">
    <thead><tr><th>Date</th><th>Student</th><th>Teacher</th><th>Course</th><th>Amount</th><th>Your 2%</th><th>Teacher net</th><th>Status</th></tr></thead>
    <tbody>{data.payments.map(p=><tr key={p.id}>
     <td>{new Date(p.paidAt||p.createdAt).toLocaleString('en-IN')}<small>{p.mode==='test'?'test · ':''}{p.razorpayPaymentId||p.razorpayOrderId}</small></td>
     <td>{p.studentName}<small>{p.studentEmail}</small></td>
     <td>{p.teacherName}<small>{p.teacherEmail}</small></td>
     <td>{p.courseTitle}</td>
     <td>{rupees(p.amountPaise)}</td><td>{rupees(p.platformFeePaise)}</td><td>{rupees(p.teacherNetPaise)}</td>
     <td>{p.status}{p.refundStatus?' ('+p.refundStatus+')':''}</td>
    </tr>)}</tbody>
   </table></div>}
  </div>
 </section>
}

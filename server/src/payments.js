import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'
import {fail,text} from './security.js'

// Razorpay integration. Secrets live only in server env:
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
// Test mode = rzp_test_ keys, live = rzp_live_ keys; same code path.
// Without keys every endpoint answers honestly with payments-not-connected
// instead of pretending checkout exists. No SDK dependency: orders go
// through Razorpay's REST API with Basic auth, signatures are HMAC-SHA256.
export function razorpayConfig(env=process.env){
 const keyId=(env.RAZORPAY_KEY_ID||'').trim(),keySecret=(env.RAZORPAY_KEY_SECRET||'').trim(),webhookSecret=(env.RAZORPAY_WEBHOOK_SECRET||'').trim()
 return {keyId,keySecret,webhookSecret,enabled:!!(keyId&&keySecret),mode:keyId.startsWith('rzp_live_')?'live':'test'}
}
export function validSignature(payload,signature,secret){
 if(!payload||!signature||!secret)return false
 const expected=createHmac('sha256',secret).update(payload).digest('hex')
 const a=Buffer.from(expected),b=Buffer.from(String(signature))
 return a.length===b.length&&timingSafeEqual(a,b)
}
export function pricePaiseFrom(body,current=0){
 if(body.pricePaise!==undefined){
  const v=Number(body.pricePaise)
  if(!Number.isInteger(v)||v<0||v>10000000)fail(400,'Course price must be ₹0–₹1,00,000.')
  if(v>0&&v<100)fail(400,'Paid course price must be at least ₹1.')
  return v
 }
 if(body.priceRupees!==undefined){
  const v=Number(body.priceRupees)
  if(!Number.isFinite(v)||v<0||v>100000)fail(400,'Course price must be ₹0–₹1,00,000.')
  const paise=Math.round(v*100)
  if(paise>0&&paise<100)fail(400,'Paid course price must be at least ₹1.')
  return paise
 }
 return current||0
}

export const PLATFORM_FEE_RATE=0.02
export function platformSplit(amountPaise){
 const platformFeePaise=Math.round((amountPaise||0)*PLATFORM_FEE_RATE)
 return {platformFeePaise,teacherNetPaise:(amountPaise||0)-platformFeePaise}
}
// Old payments predate the split fields; compute the same 2% on read
// instead of mutating stored records.
export function paymentSplit(p){
 if(Number.isInteger(p.platformFeePaise)&&Number.isInteger(p.teacherNetPaise))return{platformFeePaise:p.platformFeePaise,teacherNetPaise:p.teacherNetPaise}
 return platformSplit(p.amountPaise||0)
}
function paymentTotals(list){
 const settled=list.filter(p=>p.status==='paid'||p.status==='refunded')
 const grossPaise=settled.reduce((s,p)=>s+p.amountPaise,0)
 const refundedPaise=list.filter(p=>p.status==='refunded').reduce((s,p)=>s+(p.refundAmountPaise||p.amountPaise),0)
 // Fee/net only on money actually kept: a refund reverses its share.
 let platformFeePaise=0,teacherNetPaise=0
 for(const p of settled){
  const kept=p.status==='refunded'?Math.max(0,p.amountPaise-(p.refundAmountPaise||p.amountPaise)):p.amountPaise
  const split=platformSplit(kept);platformFeePaise+=split.platformFeePaise;teacherNetPaise+=split.teacherNetPaise
 }
 return {grossPaise,refundedPaise,platformFeePaise,teacherNetPaise,netPaise:teacherNetPaise,sales:settled.length,
  counts:{total:list.length,paid:list.filter(p=>p.status==='paid').length,refunded:list.filter(p=>p.status==='refunded').length,created:list.filter(p=>p.status==='created').length,failed:list.filter(p=>p.status==='failed').length}}
}

export function paymentRoutes(app,db,auth,teacher,admin,options={}){
 const courses=db.collection('courses'),payments=db.collection('payments'),enrollments=db.collection('enrollments'),users=db.collection('users')
 const config=()=>options.razorpay||razorpayConfig()
 const fetchImpl=options.fetchImpl||fetch
 function requireEnabled(){const c=config();if(!c.enabled)fail(503,'Payments not connected yet. The administrator has not added Razorpay keys.');return c}
 async function markPaid(payment,razorpayPaymentId){
  await payments.updateOne({_id:payment._id},{$set:{status:'paid',razorpayPaymentId:razorpayPaymentId||payment.razorpayPaymentId||null,paidAt:payment.paidAt||new Date(),updatedAt:new Date()}})
  await enrollments.updateOne({userId:payment.userId,courseId:payment.courseId},{$set:{userId:payment.userId,courseId:payment.courseId,source:'razorpay',paymentId:payment._id,createdAt:new Date()}},{upsert:true})
 }
 app.get('/api/payments/status',auth,(req,res)=>{const c=config();res.json({enabled:c.enabled,mode:c.enabled?c.mode:null,provider:'razorpay'})})
 app.post('/api/student/courses/:id/order',auth,async(req,res)=>{
  const c=requireEnabled()
  const course=await courses.findOne({_id:req.params.id});if(!course)fail(404,'Course not found.')
  if(course.access==='free')fail(400,'This course is free — no payment needed.')
  const amount=course.pricePaise||0
  if(amount<100)fail(400,'The teacher has not set a price for this course yet.')
  if(course.ownerId===req.user._id||req.user.role==='admin')fail(400,'You already have full access to this course.')
  if(await enrollments.findOne({userId:req.user._id,courseId:course._id}))fail(409,'You are already enrolled in this course.')
  const receipt='cl_'+randomUUID().replaceAll('-','').slice(0,24)
  let order
  try{
   const response=await fetchImpl('https://api.razorpay.com/v1/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(c.keyId+':'+c.keySecret).toString('base64')},body:JSON.stringify({amount,currency:'INR',receipt,notes:{courseId:course._id,userId:req.user._id}})})
   order=await response.json().catch(()=>null)
   if(!response.ok||!order?.id)fail(502,'Razorpay could not create the order. Please retry.')
  }catch(e){if(e.status)throw e;fail(502,'Could not reach Razorpay. Please retry.')}
  const now=new Date()
  const payment={_id:randomUUID(),userId:req.user._id,courseId:course._id,teacherId:course.ownerId,amountPaise:amount,...platformSplit(amount),currency:'INR',status:'created',refundStatus:null,razorpayOrderId:order.id,razorpayPaymentId:null,mode:c.mode,createdAt:now,updatedAt:now}
  await payments.insertOne(payment)
  res.json({keyId:c.keyId,orderId:order.id,amount,currency:'INR',courseTitle:course.title,prefill:{name:req.user.full_name||'',email:req.user.email}})
 })
 app.post('/api/student/courses/:id/verify',auth,async(req,res)=>{
  const c=requireEnabled()
  const orderId=text(req.body.razorpay_order_id,'Order ID',80),paymentId=text(req.body.razorpay_payment_id,'Payment ID',80),signature=text(req.body.razorpay_signature,'Signature',200)
  const payment=await payments.findOne({razorpayOrderId:orderId,userId:req.user._id,courseId:req.params.id})
  if(!payment)fail(404,'Payment order not found.')
  if(payment.status==='paid')return res.json({status:'paid',enrolled:true})
  if(!validSignature(orderId+'|'+paymentId,signature,c.keySecret))fail(400,'Payment verification failed. If money was deducted, it is auto-refunded by Razorpay; contact your teacher.')
  await markPaid(payment,paymentId)
  res.json({status:'paid',enrolled:true})
 })
 // Webhook: Razorpay signs the raw body with the webhook secret. This is
 // the source of truth if the student closes the tab after paying, and
 // how refunds reach us. Always 200 on a valid signature so Razorpay
 // does not retry events we have already handled.
 app.post('/api/payments/webhook',async(req,res)=>{
  const c=config()
  if(!c.webhookSecret)fail(503,'Payments not connected yet.')
  const raw=req.rawBody?req.rawBody.toString('utf8'):JSON.stringify(req.body||{})
  if(!validSignature(raw,req.get('x-razorpay-signature'),c.webhookSecret))fail(400,'Invalid webhook signature.')
  const event=req.body?.event,entity=req.body?.payload?.payment?.entity||req.body?.payload?.order?.entity||{}
  const orderId=entity.order_id||entity.id
  const payment=orderId?await payments.findOne({razorpayOrderId:orderId}):null
  if(payment&&(event==='payment.captured'||event==='order.paid'))await markPaid(payment,entity.id?.startsWith('pay_')?entity.id:payment.razorpayPaymentId)
  else if(payment&&event==='payment.failed')await payments.updateOne({_id:payment._id,status:'created'},{$set:{status:'failed',updatedAt:new Date()}})
  else if(event==='refund.created'||event==='refund.processed'){
   const refund=req.body?.payload?.refund?.entity||{}
   const target=refund.payment_id?await payments.findOne({razorpayPaymentId:refund.payment_id}):payment
   if(target){
    await payments.updateOne({_id:target._id},{$set:{status:'refunded',refundStatus:event==='refund.processed'?'processed':'created',refundAmountPaise:refund.amount||target.amountPaise,updatedAt:new Date()}})
    // Full refund ends the access it bought; admin-granted enrollments
    // (no paymentId match) are untouched.
    if((refund.amount||target.amountPaise)>=target.amountPaise)await enrollments.deleteOne({userId:target.userId,courseId:target.courseId,paymentId:target._id})
   }
  }
  res.json({status:'ok'})
 })
 app.get('/api/teacher/earnings',auth,teacher,async(req,res)=>{
  const c=config()
  const query=req.user.role==='admin'?{}:{teacherId:req.user._id}
  const list=await payments.find(query).sort({createdAt:-1}).limit(500).toArray()
  const [courseRows,studentRows]=await Promise.all([
   courses.find({_id:{$in:[...new Set(list.map(p=>p.courseId))]}}).toArray(),
   users.find({_id:{$in:[...new Set(list.map(p=>p.userId))]}}).toArray()])
  const courseTitle=Object.fromEntries(courseRows.map(x=>[x._id,x.title])),studentName=Object.fromEntries(studentRows.map(x=>[x._id,x.full_name]))
  res.json({enabled:c.enabled,mode:c.enabled?c.mode:null,platformFeeRate:PLATFORM_FEE_RATE,
   totals:paymentTotals(list),
   payments:list.map(p=>({id:p._id,courseTitle:courseTitle[p.courseId]||'Course',studentName:studentName[p.userId]||'Student',amountPaise:p.amountPaise,...paymentSplit(p),status:p.status,refundStatus:p.refundStatus,refundAmountPaise:p.refundAmountPaise||0,mode:p.mode,createdAt:p.createdAt,paidAt:p.paidAt||null}))})
 })
 // Admin ledger: every payment on the platform with the 2% platform cut.
 // This is accounting only — Razorpay still settles to the admin account;
 // actual split payouts need Razorpay Route linked teacher accounts.
 app.get('/api/admin/payments',auth,admin,async(req,res)=>{
  const c=config()
  const list=await payments.find({}).sort({createdAt:-1}).limit(1000).toArray()
  const [courseRows,userRows]=await Promise.all([
   courses.find({_id:{$in:[...new Set(list.map(p=>p.courseId))]}}).toArray(),
   users.find({_id:{$in:[...new Set([...list.map(p=>p.userId),...list.map(p=>p.teacherId)])]}}).toArray()])
  const courseTitle=Object.fromEntries(courseRows.map(x=>[x._id,x.title]))
  const userById=Object.fromEntries(userRows.map(x=>[x._id,x]))
  const rows=list.map(p=>({id:p._id,
   studentName:userById[p.userId]?.full_name||'Student',studentEmail:userById[p.userId]?.email||'',
   teacherName:userById[p.teacherId]?.full_name||'Teacher',teacherEmail:userById[p.teacherId]?.email||'',teacherId:p.teacherId,
   courseTitle:courseTitle[p.courseId]||'Course',amountPaise:p.amountPaise,...paymentSplit(p),
   status:p.status,refundStatus:p.refundStatus,refundAmountPaise:p.refundAmountPaise||0,mode:p.mode,
   razorpayOrderId:p.razorpayOrderId,razorpayPaymentId:p.razorpayPaymentId||null,
   createdAt:p.createdAt,paidAt:p.paidAt||null}))
  const byTeacherMap=new Map()
  for(const p of list){
   if(!byTeacherMap.has(p.teacherId))byTeacherMap.set(p.teacherId,{teacherId:p.teacherId,teacherName:userById[p.teacherId]?.full_name||'Teacher',teacherEmail:userById[p.teacherId]?.email||'',payments:[]})
   byTeacherMap.get(p.teacherId).payments.push(p)
  }
  const byTeacher=[...byTeacherMap.values()].map(t=>{const{payments:tp,...rest}=t;return{...rest,totals:paymentTotals(tp)}})
   .sort((a,b)=>b.totals.grossPaise-a.totals.grossPaise)
  res.json({enabled:c.enabled,mode:c.enabled?c.mode:null,platformFeeRate:PLATFORM_FEE_RATE,
   totals:paymentTotals(list),byTeacher,payments:rows})
 })
}

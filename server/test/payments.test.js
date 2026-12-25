import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {createApp} from '../src/app.js'
import {validSignature,pricePaiseFrom,razorpayConfig,platformSplit,paymentSplit} from '../src/payments.js'

// In-memory Mongo stand-in (same approach as emailAuth.test.js) plus a
// fake Razorpay orders API, so the full buy -> verify -> enrol -> refund
// loop runs without keys or a database.
function matches(doc,query){
 return Object.entries(query).every(([key,value])=>{
  if(value&&typeof value==='object'&&!(value instanceof Date)){
   if('$gt' in value)return doc[key]>value.$gt
   if('$in' in value)return value.$in.includes(doc[key])
   if('$ne' in value)return doc[key]!==value.$ne
   return false
  }
  return doc[key]===value
 })
}
class FakeCollection{
 constructor(){this.docs=new Map()}
 async insertOne(doc){if(this.docs.has(doc._id)){const e=new Error('duplicate');e.code=11000;throw e}this.docs.set(doc._id,{...doc});return{insertedId:doc._id}}
 async findOne(query){for(const doc of this.docs.values())if(matches(doc,query))return doc;return null}
 find(query={}){const rows=[...this.docs.values()].filter(d=>matches(d,query));const cursor={sort(){return cursor},limit(){return cursor},async toArray(){return rows}};return cursor}
 async updateOne(query,update,options={}){
  for(const doc of this.docs.values())if(matches(doc,query)){Object.assign(doc,update.$set||{});return{matchedCount:1,modifiedCount:1}}
  if(options.upsert){const doc={...(update.$setOnInsert||{}),...(update.$set||{})};if(!doc._id)doc._id=query.userId+':'+query.courseId;this.docs.set(doc._id,doc);return{matchedCount:0,upsertedCount:1}}
  return{matchedCount:0,modifiedCount:0}
 }
 async deleteOne(query){for(const doc of this.docs.values())if(matches(doc,query)){this.docs.delete(doc._id);return{deletedCount:1}}return{deletedCount:0}}
 async deleteMany(query){let n=0;for(const doc of[...this.docs.values()])if(matches(doc,query)){this.docs.delete(doc._id);n++}return{deletedCount:n}}
 aggregate(){return{async toArray(){return[]}}}
 async countDocuments(query={}){return[...this.docs.values()].filter(d=>matches(d,query)).length}
}
function fakeDb(){const collections=new Map();return{collection(name){if(!collections.has(name))collections.set(name,new FakeCollection());return collections.get(name)},async command(){return{ok:1}}}}

const SECRET='test-secret',WEBHOOK='wh-secret'
let server,base,db,student,teacher
async function request(path,{method='POST',body,token,headers}={}){
 const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)})
 return{status:response.status,data:await response.json().catch(()=>({}))}
}
async function account(email){const r=await request('/auth/signup',{body:{email,password:'password-123',full_name:email}});return r.data}

before(async()=>{
 db=fakeDb()
 const fetchImpl=async(url,opts)=>{assert.match(url,/api\.razorpay\.com\/v1\/orders/);const body=JSON.parse(opts.body);return{ok:true,async json(){return{id:'order_test1',amount:body.amount,currency:'INR'}}}}
 server=createApp({db,bucket:null},{disableRateLimit:true,fetchImpl,razorpay:{keyId:'rzp_test_abc',keySecret:SECRET,webhookSecret:WEBHOOK,enabled:true,mode:'test'}}).listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port+'/api'
 student=await account('student@pay.test');teacher=await account('teacher@pay.test')
 await db.collection('users').updateOne({_id:teacher.id},{$set:{role:'teacher',teacherStatus:'approved'}})
})
after(()=>server.close())

test('signature and price helpers',()=>{
 const sig=createHmac('sha256',SECRET).update('order_1|pay_1').digest('hex')
 assert.equal(validSignature('order_1|pay_1',sig,SECRET),true)
 assert.equal(validSignature('order_1|pay_2',sig,SECRET),false)
 assert.equal(pricePaiseFrom({priceRupees:499}),49900)
 assert.throws(()=>pricePaiseFrom({priceRupees:0.5}),/at least ₹1/)
 assert.equal(razorpayConfig({}).enabled,false)
 assert.equal(razorpayConfig({RAZORPAY_KEY_ID:'rzp_live_x',RAZORPAY_KEY_SECRET:'s'}).mode,'live')
})

test('buy course: order, bad signature rejected, good signature enrols, earnings, refund webhook unenrols',async()=>{
 const course=(await request('/teacher/courses',{token:teacher.token,body:{title:'Physics',access:'paid',priceRupees:499}})).data
 assert.equal(course.pricePaise,49900)
 const order=await request('/student/courses/'+course._id+'/order',{token:student.token,body:{}})
 assert.equal(order.status,200);assert.equal(order.data.amount,49900);assert.equal(order.data.keyId,'rzp_test_abc')
 const bad=await request('/student/courses/'+course._id+'/verify',{token:student.token,body:{razorpay_order_id:'order_test1',razorpay_payment_id:'pay_1',razorpay_signature:'deadbeef'}})
 assert.equal(bad.status,400)
 assert.equal(await db.collection('enrollments').findOne({userId:student.id,courseId:course._id}),null)
 const signature=createHmac('sha256',SECRET).update('order_test1|pay_1').digest('hex')
 const good=await request('/student/courses/'+course._id+'/verify',{token:student.token,body:{razorpay_order_id:'order_test1',razorpay_payment_id:'pay_1',razorpay_signature:signature}})
 assert.equal(good.status,200);assert.equal(good.data.enrolled,true)
 assert.ok(await db.collection('enrollments').findOne({userId:student.id,courseId:course._id}))
 const again=await request('/student/courses/'+course._id+'/order',{token:student.token,body:{}})
 assert.equal(again.status,409)
 const earnings=await request('/teacher/earnings',{method:'GET',token:teacher.token})
 assert.equal(earnings.data.totals.grossPaise,49900);assert.equal(earnings.data.totals.platformFeePaise,998);assert.equal(earnings.data.totals.teacherNetPaise,48902);assert.equal(earnings.data.totals.netPaise,48902);assert.equal(earnings.data.totals.sales,1);assert.equal(earnings.data.payments[0].platformFeePaise,998)
 const payload=JSON.stringify({event:'refund.processed',payload:{refund:{entity:{payment_id:'pay_1',amount:49900}}}})
 const whSig=createHmac('sha256',WEBHOOK).update(payload).digest('hex')
 const wh=await request('/payments/webhook',{body:payload,headers:{'x-razorpay-signature':whSig}})
 assert.equal(wh.status,200)
 assert.equal(await db.collection('enrollments').findOne({userId:student.id,courseId:course._id}),null)
 const after2=await request('/teacher/earnings',{method:'GET',token:teacher.token})
 assert.equal(after2.data.totals.netPaise,0);assert.equal(after2.data.totals.platformFeePaise,0);assert.equal(after2.data.totals.refundedPaise,49900);assert.equal(after2.data.payments[0].status,'refunded')
 const badWh=await request('/payments/webhook',{body:payload,headers:{'x-razorpay-signature':'nope'}})
 assert.equal(badWh.status,400)
})

test('platform split: 2% rounding and old-payment fallback',()=>{
 assert.deepEqual(platformSplit(10000),{platformFeePaise:200,teacherNetPaise:9800})
 assert.deepEqual(platformSplit(49900),{platformFeePaise:998,teacherNetPaise:48902})
 assert.deepEqual(platformSplit(101),{platformFeePaise:2,teacherNetPaise:99})
 assert.deepEqual(paymentSplit({amountPaise:10000}),{platformFeePaise:200,teacherNetPaise:9800})
 assert.deepEqual(paymentSplit({amountPaise:10000,platformFeePaise:200,teacherNetPaise:9800}),{platformFeePaise:200,teacherNetPaise:9800})
})

test('admin payments: admin sees all with totals/by-teacher, others blocked',async()=>{
 const admin=await account('admin@pay.test')
 await db.collection('users').updateOne({_id:admin.id},{$set:{role:'admin'}})
 // an old-style paid payment with no split fields, another teacher
 await db.collection('payments').insertOne({_id:'old1',userId:student.id,courseId:'c-old',teacherId:teacher.id,amountPaise:10000,status:'paid',mode:'live',razorpayOrderId:'order_old',razorpayPaymentId:'pay_old',createdAt:new Date(),paidAt:new Date()})
 const r=await request('/admin/payments',{method:'GET',token:admin.token})
 assert.equal(r.status,200)
 const old=r.data.payments.find(p=>p.id==='old1')
 assert.equal(old.platformFeePaise,200);assert.equal(old.teacherNetPaise,9800)
 assert.equal(old.studentEmail,'student@pay.test');assert.equal(old.teacherEmail,'teacher@pay.test')
 assert.equal(r.data.totals.grossPaise,59900) // 499 refunded + 100 paid
 assert.equal(r.data.totals.platformFeePaise,200) // refund reverses its fee
 assert.equal(r.data.totals.teacherNetPaise,9800)
 assert.equal(r.data.totals.refundedPaise,49900)
 assert.equal(r.data.byTeacher.length,1);assert.equal(r.data.byTeacher[0].totals.teacherNetPaise,9800)
 assert.equal((await request('/admin/payments',{method:'GET',token:teacher.token})).status,403)
 assert.equal((await request('/admin/payments',{method:'GET',token:student.token})).status,403)
 assert.equal((await request('/admin/payments',{method:'GET'})).status,401)
})

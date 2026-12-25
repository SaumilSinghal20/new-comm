import test from 'node:test'
import assert from 'node:assert/strict'
import {communityRoutes} from '../src/community.js'
import {teacher} from '../src/security.js'

// In-memory stand-in for the Mongo collections community.js touches,
// supporting the operators it uses ($gt/$ne, $set/$unset/$push/$setOnInsert,
// upsert, sort/limit).
function fakeDb(seed={}){
 const store=new Map(Object.entries(seed).map(([name,rows])=>[name,rows.map(r=>structuredClone(r))]))
 const get=(row,key)=>key.split('.').reduce((value,part)=>value?.[part],row)
 const matches=(row,query)=>Object.entries(query).every(([key,condition])=>{
  const value=get(row,key)
  if(condition&&typeof condition==='object'&&!(condition instanceof Date)){
   if('$gt'in condition)return value>condition.$gt
   if('$ne'in condition)return value!==condition.$ne
  }
  return value===condition
 })
 const setPath=(row,key,value)=>{const parts=key.split('.');let target=row;for(const part of parts.slice(0,-1))target=target[part]??={};target[parts.at(-1)]=value}
 const unsetPath=(row,key)=>{const parts=key.split('.');let target=row;for(const part of parts.slice(0,-1))target=target?.[part];if(target)delete target[parts.at(-1)]}
 return {store,collection(name){
  if(!store.has(name))store.set(name,[])
  const rows=store.get(name)
  return {
   findOne:async query=>rows.find(row=>matches(row,query))||null,
   find:query=>{let result=rows.filter(row=>matches(row,query));const cursor={sort:spec=>{const keys=Object.entries(spec);result=[...result].sort((a,b)=>{for(const [key,dir] of keys){if(get(a,key)>get(b,key))return dir;if(get(a,key)<get(b,key))return -dir}return 0});return cursor},limit:n=>{result=result.slice(0,n);return cursor},toArray:async()=>result};return cursor},
   countDocuments:async query=>rows.filter(row=>matches(row,query)).length,
   insertOne:async doc=>{rows.push(doc);return {insertedId:doc._id}},
   updateOne:async(query,update,options={})=>{
    let row=rows.find(r=>matches(r,query)),upserted=false
    if(!row&&options.upsert){row={_id:query._id};rows.push(row);upserted=true;for(const [k,v] of Object.entries(update.$setOnInsert||{}))setPath(row,k,v)}
    if(!row)return {matchedCount:0,upsertedCount:0}
    for(const [k,v] of Object.entries(update.$set||{}))setPath(row,k,v)
    for(const k of Object.keys(update.$unset||{}))unsetPath(row,k)
    for(const [k,v] of Object.entries(update.$push||{})){const list=get(row,k)||[];list.push(v);setPath(row,k,list)}
    return {matchedCount:1,upsertedCount:upserted?1:0}
   },
  }
 }}
}

const student={_id:'student',full_name:'Learner One',role:'student',teacherStatus:'not-applied'}
const otherStudent={_id:'student2',full_name:'Learner Two',role:'student',teacherStatus:'not-applied'}
const owner={_id:'teacher',full_name:'Teacher One',role:'teacher',teacherStatus:'approved'}
const otherTeacher={_id:'teacher2',full_name:'Teacher Two',role:'teacher',teacherStatus:'approved'}
const admin={_id:'admin',full_name:'Admin',role:'admin',teacherStatus:'approved'}

function setup(){
 const db=fakeDb({
  lectures:[
   {_id:'lecture',ownerId:'teacher',published:{title:'Tokens',course:'AI Basics',courseId:'course'},updatedAt:new Date()},
   {_id:'lecture2',ownerId:'teacher2',published:{title:'Loops',course:'Python',courseId:'course2'},updatedAt:new Date()},
   {_id:'draft',ownerId:'teacher',published:null,updatedAt:new Date()},
  ],
  courses:[
   {_id:'course',ownerId:'teacher',title:'AI Basics',access:'paid'},
   {_id:'course2',ownerId:'teacher2',title:'Python',access:'paid'},
   {_id:'free-course',ownerId:'teacher',title:'Open Course',access:'free'},
  ],
  enrollments:[{userId:'student',courseId:'course'},{userId:'student2',courseId:'course2'}],
 })
 const routes={},locked=new Set()
 const app={get:(path,...fns)=>routes['GET '+path]=fns,post:(path,...fns)=>routes['POST '+path]=fns,delete:(path,...fns)=>routes['DELETE '+path]=fns}
 communityRoutes(app,db,(req,res,next)=>next(),teacher,{access:async(user,lecture)=>{if(locked.has(lecture._id)){const e=new Error('Full-course access is required after the free previews.');e.status=403;throw e}}},{disableRateLimit:true})
 async function call(route,{user=student,params={},body={},query={}}={}){
  const req={user,params,body,query};let status=200,data
  const res={status:code=>{status=code;return res},json:payload=>{data=payload}}
  const fns=routes[route];assert.ok(fns,'route registered: '+route)
  for(const fn of fns.slice(0,-1))await fn(req,res,()=>{})
  await fns.at(-1)(req,res)
  return {status,data}
 }
 return {db,call,locked}
}
const DISCUSSION='POST /api/student/lectures/:id/discussion'
const GET_DISCUSSION='GET /api/student/lectures/:id/discussion'

test('discussion posting uses server identity, threads replies, rejects cross-lecture parents',async()=>{
 const {call}=setup()
 const spoof=await call(DISCUSSION,{params:{id:'lecture'},body:{body:'What is a token?',authorName:'Fake Teacher',authorRole:'teacher'}})
 assert.equal(spoof.status,201)
 assert.equal(spoof.data.comment.authorName,'Learner One')
 assert.equal(spoof.data.comment.authorRole,'student')
 const rootId=spoof.data.comment.id
 const reply=await call(DISCUSSION,{user:owner,params:{id:'lecture'},body:{body:'A unit of text.',parentId:rootId}})
 assert.equal(reply.data.comment.authorRole,'teacher')
 assert.equal(reply.data.comment.parentId,rootId)
 const nested=await call(DISCUSSION,{user:otherStudent,params:{id:'lecture'},body:{body:'Thanks!',parentId:reply.data.comment.id}})
 assert.equal(nested.data.comment.parentId,rootId,'reply to a reply flattens to the root thread')
 assert.equal(nested.data.comment.replyToName,'Teacher One')
 await assert.rejects(call(DISCUSSION,{params:{id:'lecture2'},body:{body:'Wrong thread',parentId:rootId}}),/not found in this lecture/)
 await assert.rejects(call(DISCUSSION,{params:{id:'lecture'},body:{body:'  '}}),/required/)
 await assert.rejects(call(DISCUSSION,{params:{id:'lecture'},body:{body:'x'.repeat(2001)}}),/at most 2000/)
 await assert.rejects(call(DISCUSSION,{params:{id:'draft'},body:{body:'hi'}}),/not published/)
 const list=await call(GET_DISCUSSION,{params:{id:'lecture'}})
 assert.equal(list.data.comments.length,3)
 assert.equal(list.data.canModerate,false)
 const teacherList=await call(GET_DISCUSSION,{user:owner,params:{id:'lecture'}})
 assert.equal(teacherList.data.canModerate,true)
})

test('locked lecture blocks discussion reads and writes',async()=>{
 const {call,locked}=setup();locked.add('lecture')
 await assert.rejects(call(GET_DISCUSSION,{params:{id:'lecture'}}),/Full-course access/)
 await assert.rejects(call(DISCUSSION,{params:{id:'lecture'},body:{body:'hi'}}),/Full-course access/)
})

test('votes toggle and switch; invalid values rejected',async()=>{
 const {call}=setup()
 const {data:{comment}}=await call(DISCUSSION,{params:{id:'lecture'},body:{body:'Vote on me'}})
 const vote=value=>call('POST /api/student/lectures/:id/discussion/:commentId/vote',{user:otherStudent,params:{id:'lecture',commentId:comment.id},body:{value}})
 assert.equal((await vote(1)).data.comment.likes,1)
 assert.equal((await vote(1)).data.comment.likes,0,'same vote again toggles off')
 const switched=await vote(-1);assert.equal(switched.data.comment.dislikes,1);assert.equal(switched.data.comment.myVote,-1)
 const back=await vote(1);assert.equal(back.data.comment.likes,1);assert.equal(back.data.comment.dislikes,0)
 await assert.rejects(vote(2),/Vote must be/)
})

test('reports are one per user, cannot target own comment, and owner can hide',async()=>{
 const {call}=setup()
 const {data:{comment}}=await call(DISCUSSION,{params:{id:'lecture'},body:{body:'Buy followers now'}})
 const report=user=>call('POST /api/student/lectures/:id/discussion/:commentId/report',{user,params:{id:'lecture',commentId:comment.id},body:{reason:'Spam or advertising',details:'ads'}})
 await assert.rejects(report(student),/your own comment/)
 assert.equal((await report(otherStudent)).status,201)
 await assert.rejects(report(otherStudent),/already reported/)
 await assert.rejects(call('POST /api/student/lectures/:id/discussion/:commentId/report',{user:owner,params:{id:'lecture',commentId:comment.id},body:{reason:'Made up'}}),/Choose a report reason/)
 const hide=user=>call('POST /api/student/lectures/:id/discussion/:commentId/hide',{user,params:{id:'lecture',commentId:comment.id},body:{hidden:true}})
 await assert.rejects(hide(otherTeacher),/Only this lecture/)
 await assert.rejects(hide(otherStudent),/Only this lecture/)
 const hidden=await hide(owner)
 assert.equal(hidden.data.comment.hidden,true)
 assert.equal(hidden.data.comment.reportCount,1)
 assert.equal((await call(GET_DISCUSSION,{params:{id:'lecture'}})).data.comments.length,0,'hidden comment leaves the student view')
 assert.equal((await call(GET_DISCUSSION,{user:owner,params:{id:'lecture'}})).data.comments.length,1,'teacher still sees it for moderation')
 await call('POST /api/student/lectures/:id/discussion/:commentId/hide',{user:admin,params:{id:'lecture',commentId:comment.id},body:{hidden:false}})
 assert.equal((await call(GET_DISCUSSION,{params:{id:'lecture'}})).data.comments.length,1,'admin can unhide')
})

test('only the author (or admin) can delete; delete is soft and scrubs text',async()=>{
 const {call}=setup()
 const root=(await call(DISCUSSION,{params:{id:'lecture'},body:{body:'Root'}})).data.comment
 await call(DISCUSSION,{user:otherStudent,params:{id:'lecture'},body:{body:'Reply stays',parentId:root.id}})
 await assert.rejects(call('DELETE /api/student/lectures/:id/discussion/:commentId',{user:otherStudent,params:{id:'lecture',commentId:root.id}}),/only delete your own/)
 await call('DELETE /api/student/lectures/:id/discussion/:commentId',{params:{id:'lecture',commentId:root.id}})
 const list=(await call(GET_DISCUSSION,{params:{id:'lecture'}})).data.comments
 assert.equal(list.length,2)
 const deleted=list.find(c=>c.id===root.id)
 assert.equal(deleted.deleted,true);assert.equal(deleted.body,'')
 assert.equal(list.find(c=>c.parentId===root.id).body,'Reply stays')
})

test('teacher discussions only include own lectures; admin sees all; students are refused',async()=>{
 const {call}=setup()
 await call(DISCUSSION,{params:{id:'lecture'},body:{body:'On teacher one lecture'}})
 await call(DISCUSSION,{user:otherStudent,params:{id:'lecture2'},body:{body:'On teacher two lecture'}})
 const mine=await call('GET /api/teacher/discussions',{user:owner})
 assert.deepEqual(mine.data.comments.map(c=>c.body),['On teacher one lecture'])
 assert.deepEqual(mine.data.lectures.map(l=>l.id),['lecture'])
 assert.equal(mine.data.lectures[0].commentCount,1)
 const theirs=await call('GET /api/teacher/discussions',{user:otherTeacher})
 assert.deepEqual(theirs.data.comments.map(c=>c.body),['On teacher two lecture'])
 const all=await call('GET /api/teacher/discussions',{user:admin})
 assert.equal(all.data.comments.length,2)
 await assert.rejects(call('GET /api/teacher/discussions',{user:student}),/Teacher approval/)
})

test('comment rate limit stops the sixth post in a minute',async()=>{
 const {call}=setup()
 for(let i=0;i<5;i++)await call(DISCUSSION,{params:{id:'lecture'},body:{body:'comment '+i}})
 await assert.rejects(call(DISCUSSION,{params:{id:'lecture'},body:{body:'one too many'}}),/wait a minute/)
})

test('course feedback requires access, upserts one review, validates rating and text',async()=>{
 const {call,db}=setup()
 const post=(user,courseId,body)=>call('POST /api/student/courses/:id/feedback',{user,params:{id:courseId},body})
 await assert.rejects(post(otherStudent,'course',{rating:5,feedback:'Great'}),/full-course access/,'paid course without enrollment is refused')
 await assert.rejects(post(owner,'course',{rating:5,feedback:'My own course'}),/own course/)
 await assert.rejects(post(student,'missing',{rating:5,feedback:'Great'}),/not found/)
 await assert.rejects(post(student,'course',{rating:0,feedback:'Great'}),/1 to 5/)
 await assert.rejects(post(student,'course',{rating:6,feedback:'Great'}),/1 to 5/)
 await assert.rejects(post(student,'course',{rating:4.5,feedback:'Great'}),/1 to 5/)
 await assert.rejects(post(student,'course',{rating:5,feedback:' '}),/required/)
 const first=await post(student,'course',{rating:4,feedback:'Clear examples.'})
 assert.equal(first.data.feedback.authorName,'Learner One')
 const updated=await post(student,'course',{rating:5,feedback:'Even better on rewatch.'})
 assert.equal(updated.data.feedback.rating,5)
 assert.equal(db.store.get('courseFeedback').length,1,'resubmitting updates instead of duplicating')
 const own=await call('GET /api/student/courses/:id/feedback',{params:{id:'course'}})
 assert.equal(own.data.feedback.feedback,'Even better on rewatch.')
 assert.deepEqual(own.data.summary,{count:1,average:5})
 const free=await post(otherStudent,'free-course',{rating:3,feedback:'Decent open course.'})
 assert.equal(free.data.feedback.rating,3,'free courses accept feedback from any signed-in student')
})

test('teacher feedback only includes own courses, with an average; admin sees all',async()=>{
 const {call}=setup()
 await call('POST /api/student/courses/:id/feedback',{params:{id:'course'},body:{rating:4,feedback:'Good'}})
 await call('POST /api/student/courses/:id/feedback',{user:otherStudent,params:{id:'free-course'},body:{rating:2,feedback:'Meh'}})
 await call('POST /api/student/courses/:id/feedback',{user:otherStudent,params:{id:'course2'},body:{rating:5,feedback:'Superb'}})
 const mine=await call('GET /api/teacher/feedback',{user:owner})
 assert.equal(mine.data.feedback.length,2)
 assert.deepEqual(mine.data.summary,{count:2,average:3})
 assert.ok(mine.data.feedback.every(r=>r.courseTitle!=='Python'))
 const theirs=await call('GET /api/teacher/feedback',{user:otherTeacher})
 assert.deepEqual(theirs.data.feedback.map(r=>r.courseTitle),['Python'],'other teacher sees only their own course reviews')
 assert.equal(theirs.data.summary.average,5)
 const all=await call('GET /api/teacher/feedback',{user:admin})
 assert.equal(all.data.feedback.length,3)
 await assert.rejects(call('GET /api/teacher/feedback',{user:student}),/Teacher approval/)
})

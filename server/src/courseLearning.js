import {fail} from './security.js'
export const POLICY={passPercent:70,quizPoints:10,challengePoints:50,challengeMinutes:30}
export function orderLectures(records){return [...records].sort((a,b)=>(a.published.position||999999)-(b.published.position||999999)||new Date(a.createdAt)-new Date(b.createdAt)||a._id.localeCompare(b._id))}
export function accessState(index,previewCount,fullAccess,previousPassed){if(fullAccess)return {locked:false};if(index>=previewCount)return {locked:true,reason:'Full-course access is required after the free previews.'};if(index>0&&!previousPassed)return {locked:true,reason:'Pass the previous lecture quiz with 70% to unlock this preview.'};return {locked:false}}
export function learningService(db){
 const lectures=db.collection('lectures'),courses=db.collection('courses'),progress=db.collection('lectureProgress'),ledger=db.collection('rewardLedger'),challenges=db.collection('courseChallenges')
 async function context(user,course){
  const records=orderLectures(await lectures.find({'published.courseId':course._id,published:{$ne:null}}).toArray())
  const privileged=user.role==='admin'||user._id===course.ownerId
  const enrolled=!!await db.collection('enrollments').findOne({userId:user._id,courseId:course._id})
  const passed=new Set((await progress.find({userId:user._id,courseId:course._id,passed:true}).toArray()).map(p=>p.lectureId+':'+p.revision))
  // A course the teacher set to 'free' is open to every signed-in student,
  // exactly like an enrollment; 'paid' (the default) keeps preview gating.
  return {records,privileged,enrolled,fullAccess:privileged||enrolled||course.access==='free',passed,previewCount:course.previewCount===2?2:3}
 }
 function state(record,ctx){const index=ctx.records.findIndex(r=>r._id===record._id);if(index<0)fail(404,'Lecture not found.');const previous=ctx.records[index-1];return {...accessState(index,ctx.previewCount,ctx.fullAccess,!previous||ctx.passed.has(previous._id+':'+previous.published.revision)),position:index+1,passed:ctx.passed.has(record._id+':'+record.published.revision),preview:index<ctx.previewCount}}
 async function access(user,record){const course=await courses.findOne({_id:record.published.courseId});if(!course)fail(404,'Course not found.');const ctx=await context(user,course),s=state(record,ctx);if(s.locked)fail(403,s.reason);return ctx}
 // Other published lectures in the same course that this student can
 // already open, for lecture-chat fallback search. Locked lectures are
 // never included, so their transcript/notes cannot leak through chat.
 async function courseLectures(user,record){const course=await courses.findOne({_id:record.published.courseId});if(!course)return [];const ctx=await context(user,course);return ctx.records.filter(r=>r._id!==record._id&&!state(r,ctx).locked).slice(0,12).map(r=>({id:r._id,title:r.published.title,transcript:(r.published.transcript||'').slice(0,24000),notes:(r.published.notes||'').slice(0,8000)}))}
 async function award(userId,id,points,label,courseId){let result;try{result=await ledger.updateOne({_id:userId+':'+id},{$setOnInsert:{userId,courseId,points,label,createdAt:new Date()}},{upsert:true})}catch(e){if(e.code===11000)return 0;throw e}return result.upsertedCount?points:0}
 async function grade(user,record,score,total){
  const course=await courses.findOne({_id:record.published.courseId});if(!course)fail(404,'Course not found.');const ctx=await context(user,course),passed=score*100>=total*POLICY.passPercent
  let points=0
  if(passed){
   await progress.updateOne({_id:user._id+':'+record._id+':'+record.published.revision},{$set:{userId:user._id,lectureId:record._id,courseId:course._id,revision:record.published.revision,passed:true,passedAt:new Date()}},{upsert:true})
   if(!ctx.privileged)points+=await award(user._id,'quiz:'+record._id,POLICY.quizPoints,'First quiz pass: '+record.published.title,course._id)
   const challenge=await challenges.findOne({_id:user._id+':'+course._id})
   if(ctx.enrolled&&!ctx.privileged&&challenge&&challenge.deadline>new Date()&&!challenge.completed&&challenge.lectures.some(l=>l.id===record._id&&l.revision===record.published.revision)){
    await challenges.updateOne({_id:challenge._id,startedAt:challenge.startedAt},{$addToSet:{passed:record._id}})
    const current=await challenges.findOne({_id:challenge._id})
    const unchanged=current.lectures.length===ctx.records.length&&current.lectures.every(l=>ctx.records.some(r=>r._id===l.id&&r.published.revision===l.revision))
    if(current.deadline>new Date()&&unchanged&&current.lectures.every(l=>current.passed.includes(l.id))){points+=await award(user._id,'challenge:'+course._id,POLICY.challengePoints,'Timed course challenge: '+course.title,course._id);await challenges.updateOne({_id:challenge._id,startedAt:challenge.startedAt},{$set:{completed:true}})}
   }
  }
  return {passed,passPercent:POLICY.passPercent,pointsAwarded:points}
 }
 async function catalog(user){const result=[];for(const course of await courses.find({}).toArray()){const ctx=await context(user,course);const owner=await db.collection('users').findOne({_id:course.ownerId});for(const record of ctx.records){const d=record.published,s=state(record,ctx);result.push({id:record._id,title:d.title,course:course.title,courseId:course._id,subject:d.subject,description:d.description,revision:d.revision,...s,fullAccess:ctx.fullAccess,enrolled:ctx.enrolled,courseAccess:course.access==='free'?'free':'paid',pricePaise:course.pricePaise||0,previewCount:ctx.previewCount,...(!s.locked?{notes:d.notes,questions:d.questions.map(q=>({question:q.question,options:q.options})),videoUrl:'/student/lectures/'+record._id+'/video',teacherName:owner?.full_name||'',notesFileUrl:d.notesFile?.type==='application/pdf'?'/student/lectures/'+record._id+'/notes-file':null}:{questions:[]})})}}return result}
 function routes(app,auth){
  app.get('/api/student/rewards',auth,async(req,res)=>{const entries=await ledger.find({userId:req.user._id}).sort({createdAt:-1}).toArray();res.json({balance:entries.reduce((sum,e)=>sum+e.points,0),entries,policy:POLICY})})
  app.get('/api/student/courses/:id/challenge',auth,async(req,res)=>{const c=await challenges.findOne({_id:req.user._id+':'+req.params.id});res.json({challenge:c,policy:POLICY})})
  app.post('/api/student/courses/:id/challenge',auth,async(req,res)=>{
   const course=await courses.findOne({_id:req.params.id});if(!course)fail(404,'Course not found.');const ctx=await context(req.user,course)
   if(!ctx.enrolled||ctx.privileged)fail(403,'This challenge is for enrolled students.');if(!ctx.records.length)fail(400,'No published lectures.')
   const id=req.user._id+':'+course._id,existing=await challenges.findOne({_id:id})
   if(existing&&(existing.completed||existing.deadline>new Date()))return res.json({challenge:existing,policy:POLICY})
   const startedAt=new Date(),challenge={_id:id,userId:req.user._id,courseId:course._id,startedAt,deadline:new Date(+startedAt+POLICY.challengeMinutes*60000),lectures:ctx.records.map(r=>({id:r._id,revision:r.published.revision})),passed:[],completed:false}
   if(existing)await challenges.replaceOne({_id:id,startedAt:existing.startedAt},challenge)
   else {try{await challenges.insertOne(challenge)}catch(e){if(e.code!==11000)throw e}}
   res.json({challenge:await challenges.findOne({_id:id}),policy:POLICY})
  })
 }
 return {access,courseLectures,grade,catalog,routes}
}

import {randomUUID} from 'node:crypto'
import {rateLimit} from 'express-rate-limit'
import {fail,text} from './security.js'

// Real lecture discussions + course feedback, stored in MongoDB.
// Author name/role always come from the signed-in user (req.user), never
// from the request body, so a client cannot post as someone else or claim
// a Teacher badge on another teacher's lecture.
const REPORT_REASONS=['Spam or advertising','Harassment or bullying','Hate or abusive content','Off-topic or misleading','Other']

export function communityRoutes(app,db,auth,teacher,learning,options={}){
 const comments=db.collection('discussionComments'),feedback=db.collection('courseFeedback')
 const lectures=db.collection('lectures'),courses=db.collection('courses'),enrollments=db.collection('enrollments')
 const writeLimit=options.disableRateLimit?(req,res,next)=>next():rateLimit({windowMs:60000,limit:60,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Please wait a minute before posting more.'}})

 const canModerate=(user,lecture)=>user.role==='admin'||lecture.ownerId===user._id
 function authorRole(user,lecture){
  if(user.role==='admin')return 'admin'
  if(lecture.ownerId===user._id)return 'teacher'
  return 'student'
 }
 async function publishedLecture(req){
  const lecture=await lectures.findOne({_id:req.params.id})
  if(!lecture?.published)fail(404,'Lecture is not published.')
  await learning.access(req.user,lecture)
  return lecture
 }
 function view(comment,user,moderator){
  const votes=comment.votes||{},values=Object.values(votes)
  return {
   id:comment._id,lectureId:comment.lectureId,courseId:comment.courseId,
   lectureTitle:comment.lectureTitle,courseTitle:comment.courseTitle,
   parentId:comment.parentId||null,replyToName:comment.replyToName||null,
   authorName:comment.authorName,authorRole:comment.authorRole,
   body:comment.deleted?'':comment.body,deleted:!!comment.deleted,hidden:!!comment.hidden,
   createdAt:comment.createdAt,
   likes:values.filter(v=>v===1).length,dislikes:values.filter(v=>v===-1).length,
   myVote:votes[user._id]||0,mine:comment.authorId===user._id,
   reportedByMe:(comment.reports||[]).some(r=>r.userId===user._id),
   ...(moderator?{reportCount:(comment.reports||[]).length,reports:(comment.reports||[]).map(r=>({reason:r.reason,details:r.details,reporterName:r.reporterName,createdAt:r.createdAt}))}:{}),
  }
 }
 async function commentInLecture(req,lecture){
  const comment=await comments.findOne({_id:req.params.commentId,lectureId:lecture._id})
  if(!comment)fail(404,'Comment not found.')
  if(comment.hidden&&!canModerate(req.user,lecture))fail(404,'Comment not found.')
  return comment
 }

 app.get('/api/student/lectures/:id/discussion',auth,async(req,res)=>{
  const lecture=await publishedLecture(req),moderator=canModerate(req.user,lecture)
  const requested=Number(req.query?.limit),limit=Number.isInteger(requested)?Math.min(200,Math.max(1,requested)):100
  const rows=await comments.find({lectureId:lecture._id}).sort({createdAt:-1,_id:-1}).limit(limit+1).toArray()
  const hasMore=rows.length>limit,page=rows.slice(0,limit).reverse()
  const hiddenIds=new Set(page.filter(c=>c.hidden).map(c=>c._id))
  const visible=moderator?page:page.filter(c=>!c.hidden&&!(c.parentId&&hiddenIds.has(c.parentId)))
  res.json({comments:visible.map(c=>view(c,req.user,moderator)),hasMore,canModerate:moderator,lecture:{id:lecture._id,title:lecture.published.title,course:lecture.published.course,courseId:lecture.published.courseId}})
 })

 app.post('/api/student/lectures/:id/discussion',auth,writeLimit,async(req,res)=>{
  const lecture=await publishedLecture(req)
  const body=text(req.body.body,'Comment',2000)
  let parentId=null,replyToName=null
  if(req.body.parentId!==undefined&&req.body.parentId!==null&&req.body.parentId!==''){
   if(typeof req.body.parentId!=='string')fail(400,'Invalid reply target.')
   const parent=await comments.findOne({_id:req.body.parentId,lectureId:lecture._id})
   if(!parent)fail(404,'The comment you are replying to was not found in this lecture.')
   if(parent.hidden&&!canModerate(req.user,lecture))fail(404,'The comment you are replying to was not found in this lecture.')
   // Threads are one level deep: replying to a reply joins its root thread.
   parentId=parent.parentId||parent._id
   replyToName=parent.parentId?parent.authorName:null
  }
  if(await comments.countDocuments({authorId:req.user._id,createdAt:{$gt:new Date(Date.now()-60000)}})>=5)fail(429,'Please wait a minute before posting another comment.')
  const comment={_id:randomUUID(),lectureId:lecture._id,courseId:lecture.published.courseId,teacherId:lecture.ownerId,lectureTitle:lecture.published.title,courseTitle:lecture.published.course,parentId,replyToName,authorId:req.user._id,authorName:req.user.full_name,authorRole:authorRole(req.user,lecture),body,votes:{},reports:[],hidden:false,deleted:false,createdAt:new Date()}
  await comments.insertOne(comment)
  res.status(201).json({comment:view(comment,req.user,canModerate(req.user,lecture))})
 })

 app.post('/api/student/lectures/:id/discussion/:commentId/vote',auth,writeLimit,async(req,res)=>{
  const lecture=await publishedLecture(req),comment=await commentInLecture(req,lecture)
  if(comment.deleted)fail(400,'This comment was deleted.')
  if(![1,-1].includes(req.body.value))fail(400,'Vote must be 1 (like) or -1 (dislike).')
  const current=(comment.votes||{})[req.user._id]||0
  // Same value again toggles the vote off; the opposite value switches it.
  if(current===req.body.value)await comments.updateOne({_id:comment._id},{$unset:{['votes.'+req.user._id]:''}})
  else await comments.updateOne({_id:comment._id},{$set:{['votes.'+req.user._id]:req.body.value}})
  const fresh=await comments.findOne({_id:comment._id})
  res.json({comment:view(fresh,req.user,canModerate(req.user,lecture))})
 })

 app.post('/api/student/lectures/:id/discussion/:commentId/report',auth,writeLimit,async(req,res)=>{
  const lecture=await publishedLecture(req),comment=await commentInLecture(req,lecture)
  if(comment.authorId===req.user._id)fail(400,'You cannot report your own comment. Delete it instead.')
  if(!REPORT_REASONS.includes(req.body.reason))fail(400,'Choose a report reason.')
  const details=text(req.body.details||'','Report details',500,false)
  if((comment.reports||[]).some(r=>r.userId===req.user._id))fail(409,'You have already reported this comment.')
  await comments.updateOne({_id:comment._id},{$push:{reports:{userId:req.user._id,reporterName:req.user.full_name,reason:req.body.reason,details,createdAt:new Date()}}})
  res.status(201).json({status:'reported',message:'Report sent to the lecture teacher for review. Reporting does not remove the comment automatically.'})
 })

 app.delete('/api/student/lectures/:id/discussion/:commentId',auth,writeLimit,async(req,res)=>{
  const lecture=await publishedLecture(req),comment=await commentInLecture(req,lecture)
  if(comment.authorId!==req.user._id&&req.user.role!=='admin')fail(403,'You can only delete your own comments.')
  // Soft delete keeps replies readable; the text itself is scrubbed.
  await comments.updateOne({_id:comment._id},{$set:{deleted:true,body:'',deletedAt:new Date()}})
  res.json({status:'deleted'})
 })

 app.post('/api/student/lectures/:id/discussion/:commentId/hide',auth,writeLimit,async(req,res)=>{
  const lecture=await publishedLecture(req)
  if(!canModerate(req.user,lecture))fail(403,'Only this lecture’s teacher or an administrator can hide comments.')
  const comment=await comments.findOne({_id:req.params.commentId,lectureId:lecture._id})
  if(!comment)fail(404,'Comment not found.')
  const hidden=req.body.hidden!==false
  await comments.updateOne({_id:comment._id},{$set:{hidden,hiddenBy:hidden?req.user._id:null,hiddenAt:hidden?new Date():null}})
  const fresh=await comments.findOne({_id:comment._id})
  res.json({comment:view(fresh,req.user,true)})
 })

 app.get('/api/teacher/discussions',auth,teacher,async(req,res)=>{
  const admin=req.user.role==='admin'
  const [rows,ownLectures]=await Promise.all([
   comments.find(admin?{}:{teacherId:req.user._id}).sort({createdAt:-1}).limit(300).toArray(),
   lectures.find(admin?{}:{ownerId:req.user._id}).sort({updatedAt:-1}).limit(200).toArray(),
  ])
  const counts=new Map()
  for(const c of rows){
   const entry=counts.get(c.lectureId)||{commentCount:0,reportCount:0}
   entry.commentCount++;entry.reportCount+=(c.reports||[]).length;counts.set(c.lectureId,entry)
  }
  res.json({
   comments:rows.map(c=>view(c,req.user,true)),
   lectures:ownLectures.filter(l=>l.published).map(l=>({id:l._id,title:l.published.title,course:l.published.course,courseId:l.published.courseId,...(counts.get(l._id)||{commentCount:0,reportCount:0})})),
  })
 })

 async function feedbackCourse(req){
  const course=await courses.findOne({_id:req.params.id})
  if(!course)fail(404,'Course not found.')
  if(course.ownerId===req.user._id)fail(403,'Teachers cannot review their own course.')
  const enrolled=!!await enrollments.findOne({userId:req.user._id,courseId:course._id})
  if(req.user.role!=='admin'&&!enrolled&&course.access!=='free')fail(403,'Course feedback opens with full-course access. Ask your teacher or administrator to enrol you.')
  return course
 }
 function feedbackView(row){return row?{id:row._id,courseId:row.courseId,courseTitle:row.courseTitle,authorName:row.authorName,rating:row.rating,feedback:row.feedback,createdAt:row.createdAt,updatedAt:row.updatedAt}:null}
 function summary(rows){return {count:rows.length,average:rows.length?Math.round(rows.reduce((sum,r)=>sum+r.rating,0)/rows.length*100)/100:null}}

 app.get('/api/student/courses/:id/feedback',auth,async(req,res)=>{
  const course=await feedbackCourse(req)
  const [own,all]=await Promise.all([
   feedback.findOne({_id:req.user._id+':'+course._id}),
   feedback.find({courseId:course._id}).sort({createdAt:-1}).limit(500).toArray(),
  ])
  res.json({feedback:feedbackView(own),summary:summary(all),course:{id:course._id,title:course.title}})
 })

 app.post('/api/student/courses/:id/feedback',auth,writeLimit,async(req,res)=>{
  const course=await feedbackCourse(req)
  if(!Number.isInteger(req.body.rating)||req.body.rating<1||req.body.rating>5)fail(400,'Choose a rating from 1 to 5 stars.')
  const body=text(req.body.feedback,'Feedback',2000)
  const now=new Date(),id=req.user._id+':'+course._id
  // One review per student per course: resubmitting updates it in place.
  await feedback.updateOne({_id:id},{$set:{courseId:course._id,teacherId:course.ownerId,courseTitle:course.title,userId:req.user._id,authorName:req.user.full_name,rating:req.body.rating,feedback:body,updatedAt:now},$setOnInsert:{createdAt:now}},{upsert:true})
  res.json({feedback:feedbackView(await feedback.findOne({_id:id}))})
 })

 app.get('/api/teacher/feedback',auth,teacher,async(req,res)=>{
  const rows=await feedback.find(req.user.role==='admin'?{}:{teacherId:req.user._id}).sort({createdAt:-1}).limit(500).toArray()
  res.json({feedback:rows.map(feedbackView),summary:summary(rows)})
 })
}

import {randomUUID} from 'node:crypto'
import {fail,text} from './security.js'
export function doubtRoutes(app,db,auth,teacher,learning){
 const doubts=db.collection('doubts'),lectures=db.collection('lectures')
 async function lecture(req){const l=await lectures.findOne({_id:req.params.id});if(!l?.published)fail(404,'Lecture is not published.');await learning.access(req.user,l);return l}
 app.get('/api/student/lectures/:id/doubts',auth,async(req,res)=>{await lecture(req);res.json({doubts:await doubts.find({lectureId:req.params.id,studentId:req.user._id}).sort({createdAt:-1}).limit(100).toArray()})})
 app.post('/api/student/lectures/:id/doubts',auth,async(req,res)=>{const l=await lecture(req),question=text(req.body.question,'Question',3000);if(await doubts.countDocuments({studentId:req.user._id,createdAt:{$gt:new Date(Date.now()-60000)}})>=5)fail(429,'Please wait a minute before sending another question.');const d={_id:randomUUID(),lectureId:l._id,teacherId:l.ownerId,studentId:req.user._id,studentName:req.user.full_name,lecture:l.published.title,course:l.published.course,question,reply:null,createdAt:new Date()};await doubts.insertOne(d);res.status(201).json({doubt:d})})
 app.get('/api/teacher/doubts',auth,teacher,async(req,res)=>res.json({doubts:await doubts.find({teacherId:req.user._id}).sort({createdAt:-1}).limit(200).toArray()}))
 app.post('/api/teacher/doubts/:id/reply',auth,teacher,async(req,res)=>{const reply=text(req.body.reply,'Reply',6000);const result=await doubts.updateOne({_id:req.params.id,teacherId:req.user._id},{$set:{reply,repliedAt:new Date()}});if(!result.matchedCount)fail(404,'Question not found in your inbox.');res.json({status:'sent'})})
}

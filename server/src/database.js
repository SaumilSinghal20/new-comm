import {MongoClient,GridFSBucket} from 'mongodb'
export async function connectDatabase(uri=process.env.MONGODB_URI||'mongodb://127.0.0.1:27017',name=process.env.MONGODB_DB||'communitylearn'){
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000});await client.connect();const db=client.db(name)
 // createIndex is idempotent for identical specs. Every index added after
 // the original set is non-unique, so building it can never fail on (or
 // reject) pre-existing duplicate data.
 const indexes=[
  ['users',{email:1},{unique:true}],
  ['sessions',{expiresAt:1},{expireAfterSeconds:0}],
  ['authTokens',{expiresAt:1},{expireAfterSeconds:0}],
  ['authTokens',{userId:1,purpose:1}],
  ['courses',{ownerId:1,title:1},{unique:true}],
  ['enrollments',{userId:1,courseId:1},{unique:true}],
  ['lectures',{ownerId:1}],
  ['lectures',{ownerId:1,updatedAt:-1}],
  ['lectures',{'published.courseId':1}],
  ['lectures',{'published.courseId':1,'published.position':1}],
  ['lectures',{'draft.courseId':1}],
  ['applications',{userId:1},{unique:true}],
  ['applications',{submittedAt:-1}],
  ['applications',{status:1,submittedAt:-1}],
  ['lectureProgress',{userId:1,courseId:1}],
  ['rewardLedger',{userId:1,createdAt:-1}],
  ['doubts',{teacherId:1,createdAt:-1}],
  ['doubts',{studentId:1,createdAt:-1}],
  ['doubts',{lectureId:1,studentId:1,createdAt:-1}],
  ['assignmentDrafts',{ownerId:1,updatedAt:-1}],
  ['assignmentDrafts',{courseId:1,status:1,updatedAt:-1}],
  ['quizAttempts',{userId:1,lectureId:1,revision:1,createdAt:-1}],
  ['quizAttempts',{lectureId:1,createdAt:-1}],
  ['discussionComments',{lectureId:1,createdAt:1}],
  ['discussionComments',{teacherId:1,createdAt:-1}],
  ['discussionComments',{authorId:1,createdAt:-1}],
  ['courseFeedback',{teacherId:1,createdAt:-1}],
  ['courseFeedback',{courseId:1,createdAt:-1}],
  ['payments',{razorpayOrderId:1}],
  ['payments',{teacherId:1,createdAt:-1}],
  ['payments',{userId:1,courseId:1,createdAt:-1}],
 ]
 await Promise.all(indexes.map(([collection,keys,options])=>db.collection(collection).createIndex(keys,options)))
 return {client,db,bucket:new GridFSBucket(db,{bucketName:'assets'})}
}

import {MongoClient,GridFSBucket} from 'mongodb'
export async function connectDatabase(uri=process.env.MONGODB_URI||'mongodb://127.0.0.1:27017',name=process.env.MONGODB_DB||'communitylearn'){
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000});await client.connect();const db=client.db(name)
 await Promise.all([db.collection('users').createIndex({email:1},{unique:true}),db.collection('sessions').createIndex({expiresAt:1},{expireAfterSeconds:0}),db.collection('courses').createIndex({ownerId:1,title:1},{unique:true}),db.collection('enrollments').createIndex({userId:1,courseId:1},{unique:true}),db.collection('lectures').createIndex({ownerId:1}),db.collection('applications').createIndex({userId:1},{unique:true}),db.collection('lectureProgress').createIndex({userId:1,courseId:1}),db.collection('rewardLedger').createIndex({userId:1,createdAt:-1}),db.collection('lectures').createIndex({'published.courseId':1})])
 return {client,db,bucket:new GridFSBucket(db,{bucketName:'assets'})}
}

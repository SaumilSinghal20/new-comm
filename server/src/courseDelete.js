// Permanent course deletion cascade. Payments are deliberately NOT
// touched: earnings history must survive the course it came from.
export async function deleteCourseCascade(db,bucket,course){
 const courseId=course._id
 const lectures=await db.collection('lectures').find({$or:[{'draft.courseId':courseId},{'published.courseId':courseId}]}).toArray()
 const lectureIds=lectures.map(l=>l._id)
 const fileIds=new Set()
 for(const lecture of lectures)for(const version of [lecture.draft,lecture.published])for(const asset of [version?.video,version?.notesFile])if(asset?.id)fileIds.add(asset.id)
 const assignments=await db.collection('assignmentDrafts').find({$or:[{courseId},{lectureId:{$in:lectureIds}}]}).toArray()
 const assignmentIds=assignments.map(a=>a._id)
 const counts={}
 const wipe=async(name,query)=>{counts[name]=(await db.collection(name).deleteMany(query)).deletedCount||0}
 await wipe('assignmentSubmissions',{assignmentId:{$in:assignmentIds}})
 await wipe('assignmentDrafts',{_id:{$in:assignmentIds}})
 await wipe('discussionComments',{$or:[{courseId},{lectureId:{$in:lectureIds}}]})
 await wipe('courseFeedback',{courseId})
 await wipe('doubts',{lectureId:{$in:lectureIds}})
 await wipe('quizAttempts',{lectureId:{$in:lectureIds}})
 await wipe('lectureProgress',{$or:[{courseId},{lectureId:{$in:lectureIds}}]})
 await wipe('courseChallenges',{courseId})
 await wipe('enrollments',{courseId})
 await wipe('lectures',{_id:{$in:lectureIds}})
 // GridFS last among children: a missing/already-deleted file must not
 // block the cascade.
 let files=0
 for(const id of fileIds){try{await bucket.delete(id);files++}catch{}}
 counts.files=files
 counts.courses=(await db.collection('courses').deleteOne({_id:courseId})).deletedCount||0
 return counts
}

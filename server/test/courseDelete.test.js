import test from 'node:test'
import assert from 'node:assert/strict'
import {deleteCourseCascade} from '../src/courseDelete.js'

// Minimal in-memory Mongo stand-in: equality, $in, $or, dotted paths.
function fakeDb(seed){
 const store=new Map(Object.entries(seed).map(([n,rows])=>[n,rows.map(r=>structuredClone(r))]))
 const get=(row,key)=>key.split('.').reduce((v,p)=>v?.[p],row)
 const matches=(row,q)=>Object.entries(q).every(([k,c])=>{
  if(k==='$or')return c.some(sub=>matches(row,sub))
  const v=get(row,k)
  if(c&&typeof c==='object'&&'$in'in c)return c.$in.includes(v)
  return v===c
 })
 return {store,collection(name){
  if(!store.has(name))store.set(name,[])
  const rows=store.get(name)
  return {
   find:q=>({toArray:async()=>rows.filter(r=>matches(r,q))}),
   deleteMany:async q=>{const before=rows.length;for(let i=rows.length-1;i>=0;i--)if(matches(rows[i],q))rows.splice(i,1);return {deletedCount:before-rows.length}},
   deleteOne:async q=>{const i=rows.findIndex(r=>matches(r,q));if(i<0)return {deletedCount:0};rows.splice(i,1);return {deletedCount:1}},
  }
 }}
}

test('course deletion cascades children and files, keeps payments',async()=>{
 const db=fakeDb({
  courses:[{_id:'c1',ownerId:'t1',title:'Gone'},{_id:'c2',ownerId:'t1',title:'Kept'}],
  lectures:[
   {_id:'l1',ownerId:'t1',draft:{courseId:'c1',video:{id:'f1'},notesFile:{id:'f2'}},published:{courseId:'c1',video:{id:'f1'}}},
   {_id:'l2',ownerId:'t1',draft:{courseId:'c2',video:{id:'f3'}},published:null},
  ],
  assignmentDrafts:[{_id:'a1',courseId:'c1',lectureId:'l1'},{_id:'a2',courseId:'web',lectureId:'l1'},{_id:'a3',courseId:'c2',lectureId:'l2'}],
  assignmentSubmissions:[{_id:'s1',assignmentId:'a1'},{_id:'s2',assignmentId:'a2'},{_id:'s3',assignmentId:'a3'}],
  enrollments:[{_id:'e1',courseId:'c1',userId:'u1'},{_id:'e2',courseId:'c2',userId:'u1'}],
  courseFeedback:[{_id:'fb1',courseId:'c1'},{_id:'fb2',courseId:'c2'}],
  discussionComments:[{_id:'d1',courseId:'c1',lectureId:'l1'},{_id:'d2',courseId:'c2',lectureId:'l2'}],
  doubts:[{_id:'q1',lectureId:'l1'},{_id:'q2',lectureId:'l2'}],
  quizAttempts:[{_id:'qa1',lectureId:'l1'}],
  lectureProgress:[{_id:'p1',courseId:'c1',lectureId:'l1'}],
  courseChallenges:[{_id:'ch1',courseId:'c1'}],
  payments:[{_id:'pay1',courseId:'c1',teacherId:'t1',amountPaise:10000,status:'paid'}],
 })
 const deletedFiles=[]
 const bucket={delete:async id=>{if(id==='f2')throw new Error('missing');deletedFiles.push(id)}}
 const counts=await deleteCourseCascade(db,bucket,{_id:'c1',ownerId:'t1'})
 assert.equal(counts.courses,1)
 assert.equal(counts.lectures,1)
 assert.equal(counts.assignmentDrafts,2)
 assert.equal(counts.assignmentSubmissions,2)
 assert.equal(counts.enrollments,1)
 assert.deepEqual(deletedFiles,['f1']) // f2 missing does not block; f1 deduped
 const left=name=>db.store.get(name).map(r=>r._id)
 assert.deepEqual(left('courses'),['c2'])
 assert.deepEqual(left('lectures'),['l2'])
 assert.deepEqual(left('assignmentDrafts'),['a3'])
 assert.deepEqual(left('assignmentSubmissions'),['s3'])
 assert.deepEqual(left('enrollments'),['e2'])
 assert.deepEqual(left('courseFeedback'),['fb2'])
 assert.deepEqual(left('discussionComments'),['d2'])
 assert.deepEqual(left('doubts'),['q2'])
 assert.deepEqual(left('payments'),['pay1']) // earnings history survives
})

test('deleting an empty course still removes it',async()=>{
 const db=fakeDb({courses:[{_id:'c9',ownerId:'t1'}]})
 const counts=await deleteCourseCascade(db,{delete:async()=>{}},{_id:'c9'})
 assert.equal(counts.courses,1)
 assert.equal(counts.lectures,0)
})

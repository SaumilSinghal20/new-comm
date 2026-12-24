import test from 'node:test'
import assert from 'node:assert/strict'
import {learningService} from '../src/courseLearning.js'

function fakeDb(){
 const course={_id:'c1',ownerId:'teacher',title:'AI',access:'paid',previewCount:2}
 const rows=[1,2,3].map(i=>({_id:'l'+i,ownerId:'teacher',createdAt:new Date(i),
  published:{courseId:'c1',course:'AI',title:'Lecture '+i,revision:1,position:i,
   transcript:'TRANSCRIPT '+i,notes:'NOTES '+i}}))
 const collections={
  lectures:{find:()=>({toArray:async()=>rows})},
  courses:{findOne:async()=>course},
  enrollments:{findOne:async()=>null},
  lectureProgress:{find:()=>({toArray:async()=>[]})},
 }
 return {rows,db:{collection:name=>collections[name]}}
}

test('courseLectures returns only unlocked other lectures, never locked content',async()=>{
 const {rows,db}=fakeDb()
 const learning=learningService(db)
 // Preview count 2, nothing passed: lecture 2 is locked behind lecture 1's
 // quiz and lecture 3 is beyond the previews, so neither may be searched.
 const others=await learning.courseLectures({_id:'student',role:'student'},rows[0])
 assert.deepEqual(others,[])
 // Enrolled/admin users see the other lectures with capped context.
 const all=await learning.courseLectures({_id:'admin',role:'admin'},rows[0])
 assert.deepEqual(all.map(l=>l.id),['l2','l3'])
 assert.equal(all[0].title,'Lecture 2')
 assert.ok(all.every(l=>l.transcript.length<=24000&&l.notes.length<=8000))
})

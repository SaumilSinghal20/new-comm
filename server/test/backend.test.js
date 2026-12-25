import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {connectDatabase} from '../src/database.js'
import {createApp} from '../src/app.js'
import {parseRange} from '../src/files.js'
let connection,server,base,student,teacher,other,admin,pending,lecture
let aiCalls=[], aiHook=null
async function fakeAI(path,body){aiCalls.push({path,body});if(aiHook){const override=await aiHook(path,body);if(override!==undefined)return override}if(path.includes('/grade'))return {results:body.items.map(i=>({index:i.index,score:7,feedback:'AI feedback '+i.index})),provider:'fake'};return {answer:'Lecture answer',sources:[],status:'answered',notes:details.notes,questions:details.questions}}
const dbName='communitylearn_test_'+randomUUID().replaceAll('-','')
async function request(path,{token,body,method,cookie,headers={}}={}){const multipart=body instanceof FormData;const response=await fetch(base+path,{method:method||(body?'POST':'GET'),headers:{...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{}),...(body&&!multipart?{'Content-Type':'application/json'}:{}),...headers},body:body?(multipart?body:JSON.stringify(body)):undefined});const data=response.headers.get('content-type')?.includes('json')?await response.json():Buffer.from(await response.arrayBuffer());return {status:response.status,data,headers:response.headers}}
async function account(name){return (await request('/auth/signup',{body:{full_name:name,email:name+'@example.test',password:'Fixture-only-password-482!',role:'admin',teacherStatus:'approved'}})).data}
const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(2048,7)])
function payload(data,file=video,notes=false){const body=new FormData();body.append('lecture',JSON.stringify(data));if(file)body.append('video',new Blob([file],{type:'video/mp4'}),'test.mp4');if(notes)body.append('notesFile',new Blob(['%PDF-1.7 test notes'],{type:'application/pdf'}),'notes.pdf');return body}
const details={title:'Published test lecture',course:'Test course',subject:'Technology',description:'For integration verification',transcript:'Tokens split text into pieces.',notes:'Review tokens and prompts.',questions:[{question:'What do tokens represent?',options:['Pieces of text','Batteries','Screens','Files only'],answer:0}]}
before(async()=>{connection=await connectDatabase(process.env.MONGODB_URI||'mongodb://127.0.0.1:27017',dbName);server=createApp(connection,{disableRateLimit:true,aiRequest:fakeAI}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port+'/api';student=await account('student');teacher=await account('teacher');other=await account('other');admin=await account('reviewer');pending=await account('applicant');await connection.db.collection('users').updateOne({_id:teacher.id},{$set:{teacherStatus:'approved',role:'teacher'}});await connection.db.collection('users').updateOne({_id:other.id},{$set:{teacherStatus:'approved',role:'teacher'}});await connection.db.collection('users').updateOne({_id:admin.id},{$set:{role:'admin'}})})
after(async()=>{if(server)await new Promise(r=>server.close(r));if(connection){assert.equal(connection.db.databaseName,dbName);assert.ok(dbName.startsWith('communitylearn_test_'));await connection.db.dropDatabase();await connection.client.close()}})
test('sign-up cannot self-assign roles; auth and origin boundaries',async()=>{assert.equal(student.role,'student');assert.equal(student.teacherStatus,'not-applied');assert.equal((await request('/student/lectures')).status,401);assert.equal((await request('/teacher/lectures',{token:student.token})).status,403);assert.equal((await request('/admin/applications',{token:teacher.token})).status,403);assert.equal((await request('/health',{headers:{Origin:'https://untrusted.example'}})).status,403);const cookieLogin=await request('/auth/login',{body:{email:'student@example.test',password:'Fixture-only-password-482!'}});assert.match(cookieLogin.headers.get('set-cookie'),/HttpOnly/i);assert.equal((await request('/auth/me',{cookie:cookieLogin.headers.get('set-cookie').split(';')[0]})).data.id,student.id)})
test('applications require admin review and persist the reviewed status',async()=>{const application={name:'Applicant',phone:'1234567890',qualification:'B.Tech',institution:'Test school',subject:'Technology',bio:'I teach through practical examples.',portfolio:'https://example.com/profile',sample:'https://example.com/lesson',experience:2,status:'approved'};assert.equal((await request('/teacher/application',{token:pending.token,body:application})).data.application.status,'pending');assert.equal((await request('/teacher/lectures',{token:pending.token})).status,403);assert.equal((await request('/admin/applications/'+pending.id+'/review',{token:student.token,body:{status:'approved'}})).status,403);assert.equal((await request('/admin/applications/'+pending.id+'/review',{token:admin.token,body:{status:'approved',feedback:'Reviewed'}})).status,200);assert.equal((await request('/teacher/lectures',{token:pending.token})).status,200)})
test('uploads are stored in GridFS and drafts are private',async()=>{const saved=await request('/teacher/lectures',{token:teacher.token,body:payload(details,video,true)});assert.equal(saved.status,200,JSON.stringify(saved.data));lecture=saved.data;assert.equal(await connection.db.collection('assets.files').countDocuments({}),2);assert.equal((await request('/student/lectures',{token:student.token})).data.lectures.length,0);assert.equal((await request('/student/lectures/'+lecture.id+'/video',{token:student.token})).status,404);assert.equal((await request('/teacher/lectures/'+lecture.id+'/video',{token:other.token})).status,403)})
test('publish requires review, approval, ownership and current revision',async()=>{const path='/teacher/lectures/'+lecture.id+'/publish';assert.equal((await request(path,{token:student.token,body:{reviewed:true,revision:1}})).status,403);assert.equal((await request(path,{token:other.token,body:{reviewed:true,revision:1}})).status,403);assert.equal((await request(path,{token:teacher.token,body:{revision:1}})).status,400);assert.equal((await request(path,{token:teacher.token,body:{reviewed:true,revision:0}})).status,409);assert.equal((await request(path,{token:teacher.token,body:{reviewed:true,revision:1}})).status,200)})
test('student resources omit quiz keys and support protected range streaming',async()=>{const list=(await request('/student/lectures',{token:student.token})).data.lectures;assert.equal(list.length,1);assert.equal(list[0].questions[0].answer,undefined);assert.equal(list[0].transcript,undefined);assert.equal((await request(list[0].videoUrl)).status,401);const range=await request(list[0].videoUrl,{token:student.token,headers:{Range:'bytes=4-11'}});assert.equal(range.status,206);assert.equal(range.data.toString(),'ftypisom');assert.equal((await request(list[0].videoUrl,{token:student.token,headers:{Range:'bytes=999999-'}})).status,416);const notes=await request(list[0].notesFileUrl,{token:student.token});assert.match(notes.headers.get('content-disposition'),/attachment/);assert.equal(notes.data.toString(),'%PDF-1.7 test notes')})
test('quiz is graded and recorded by the server',async()=>{const score=await request('/student/lectures/'+lecture.id+'/quiz',{token:student.token,body:{revision:1,answers:[0],score:999}});assert.equal(score.data.score,1);assert.equal(await connection.db.collection('quizAttempts').countDocuments({userId:student.id}),1);assert.equal((await request('/student/lectures/'+lecture.id+'/quiz',{token:student.token,body:{revision:1,answers:[true]}})).status,400)})
test('draft edits preserve published snapshot and reject stale writes',async()=>{const saved=await request('/teacher/lectures',{token:teacher.token,body:payload({...lecture,notes:'New draft notes'},null)});assert.equal(saved.status,200);assert.equal((await request('/student/lectures',{token:student.token})).data.lectures[0].notes,details.notes);assert.equal((await request('/teacher/lectures',{token:teacher.token,body:payload(lecture,null)})).status,409);assert.equal((await request('/teacher/lectures/'+lecture.id+'/publish',{token:teacher.token,body:{reviewed:true,revision:1}})).status,409);lecture=saved.data})
test('first preview remains accessible and only admin can grant full access',async()=>{await request('/teacher/courses/'+lecture.courseId+'/access',{token:teacher.token,body:{access:'paid'}});assert.equal((await request('/student/lectures/'+lecture.id+'/video',{token:student.token})).status,200);assert.equal((await request('/student/lectures',{token:student.token})).data.lectures.length,1);assert.equal((await request('/admin/enrollments',{token:student.token,body:{userId:student.id,courseId:lecture.courseId}})).status,403);await request('/admin/enrollments',{token:admin.token,body:{userId:student.id,courseId:lecture.courseId}});assert.equal((await request('/student/lectures/'+lecture.id+'/video',{token:student.token})).status,200)})
test('invalid uploads and publication cannot enter the student library',async()=>{const count=await connection.db.collection('assets.files').countDocuments({});assert.equal((await request('/teacher/lectures',{token:teacher.token,body:payload(details,Buffer.from('not video'))})).status,400);assert.equal(await connection.db.collection('assets.files').countDocuments({}),count);const empty=await request('/teacher/lectures',{token:teacher.token,body:payload({...details,questions:[{question:'',options:['','','',''],answer:0}]},null)});assert.equal(empty.status,200);assert.equal((await request('/teacher/lectures/'+empty.data.id+'/publish',{token:teacher.token,body:{reviewed:true,revision:1}})).status,400)})
test('AI uses published MongoDB context and enforces access and revision',async()=>{
 const path='/student/lectures/'+lecture.id+'/chat'
 assert.equal((await request(path,{body:{question:'Tokens?',revision:1}})).status,401)
 assert.equal((await request(path,{token:other.token,body:{question:'Tokens?',revision:1}})).status,200)
 assert.equal((await request(path,{token:student.token,body:{question:'Tokens?',revision:99}})).status,409)
 assert.equal((await request(path,{token:student.token,body:{question:'Tokens?',revision:1,lecture:{notes:'Forged'}}})).status,200)
 assert.deepEqual(aiCalls.at(-1).body.lecture,{transcript:details.transcript,notes:details.notes})
 const photo=new FormData();photo.append('image',new Blob(['test-image']),'question.png');photo.append('revision','1')
 assert.equal((await request('/student/lectures/'+lecture.id+'/photo-chat',{token:student.token,body:photo})).status,200)
 assert.equal(JSON.parse(aiCalls.at(-1).body.get('lecture')).notes,details.notes)
 assert.equal((await request('/teacher/resources',{token:student.token,body:{transcript:'Test'}})).status,403)
 assert.equal((await request('/teacher/resources',{token:teacher.token,body:{transcript:details.transcript}})).status,200)
 const audio=new FormData();audio.append('video',new Blob([video]),'lecture.mp4')
 assert.equal((await request('/teacher/transcribe',{token:teacher.token,body:audio})).status,200)
 assert.equal(aiCalls.at(-1).path,'/teacher/transcribe')
 assert.equal(aiCalls.at(-1).body.get('video').size,video.length)
 const published=(await connection.db.collection('lectures').findOne({_id:lecture.id})).published
 aiHook=()=>connection.db.collection('lectures').updateOne({_id:lecture.id},{$set:{published:null}})
 assert.equal((await request(path,{token:student.token,body:{question:'Tokens?',revision:1}})).status,404)
 aiHook=null;await connection.db.collection('lectures').updateOne({_id:lecture.id},{$set:{published}})
})
test('general help requires login and never forwards lecture context or exposes sources',async()=>{
 assert.equal((await request('/student/general-chat',{body:{question:'What are tokens?'}})).status,401)
 const r=await request('/student/general-chat',{token:student.token,body:{question:'What are tokens?',lecture:{transcript:'Untrusted'},sources:[{id:1}]}})
 assert.equal(r.status,200);assert.equal(r.data.status,'general');assert.deepEqual(r.data.sources,[])
 assert.equal(aiCalls.at(-1).path,'/internal/general-chat');assert.deepEqual(aiCalls.at(-1).body,{question:'What are tokens?'})
 assert.equal((await request('/student/general-chat',{token:student.token,body:{question:''}})).status,400)
})
test('profile survives a new database connection; logout revokes session',async()=>{await request('/profile',{token:student.token,method:'PUT',body:{name:'Learner',background:'tech',exam:'GATE',interests:['AI'],marks10:90}});const second=await connectDatabase(process.env.MONGODB_URI||'mongodb://127.0.0.1:27017',dbName);try{assert.equal((await second.db.collection('users').findOne({_id:student.id})).profile.exam,'GATE')}finally{await second.client.close()}await request('/auth/logout',{token:student.token,method:'POST'});assert.equal((await request('/auth/me',{token:student.token})).status,401)})
test('unpublish revokes student access while preserving the draft',async()=>{await request('/teacher/lectures/'+lecture.id+'/unpublish',{token:teacher.token,body:{}});assert.equal((await request('/student/lectures/'+lecture.id+'/video',{token:other.token})).status,404);assert.equal((await request('/teacher/lectures',{token:teacher.token})).data.lectures.length,2)})
test('byte range parser handles suffixes and rejects multiple/invalid ranges',()=>{assert.deepEqual(parseRange('bytes=-4',10),{start:6,end:9});assert.deepEqual(parseRange('bytes=2-',10),{start:2,end:9});for(const value of ['bytes=-0','bytes=9-1','bytes=20-','bytes=0-1,4-5'])assert.equal(parseRange(value,10),false)})
test('teacher deletes only own assignments, draft or released',async()=>{
 const qs=Array.from({length:20},(_,i)=>({prompt:'Q'+i,solution:'S',rubric:'R'}))
 const created=await request('/teacher/assignments',{token:teacher.token,body:{courseId:'web',title:'Delete me',count:20,points:100,deadline:'2099-01-01T00:00:00Z',questions:qs,status:'Draft'}})
 assert.equal(created.status,201,JSON.stringify(created.data))
 const id=created.data.assignment.id
 assert.equal((await request('/teacher/assignments/'+id,{token:other.token,method:'DELETE'})).status,403)
 assert.equal((await request('/teacher/assignments/'+id,{token:student.token,method:'DELETE'})).status,403)
 assert.equal((await request('/teacher/assignments/'+id,{token:teacher.token,method:'DELETE'})).status,200)
 assert.equal((await request('/teacher/assignments/'+id,{token:teacher.token})).status,404)
 assert.equal((await request('/teacher/assignments/'+id,{token:teacher.token,method:'DELETE'})).status,404)
})
test('student assignments: released only, no solutions leak, submit + teacher sees it',async()=>{
 const qs=Array.from({length:20},(_,i)=>({prompt:'SQ'+i,solution:'SECRET'+i,rubric:'R'}))
 const draft=await request('/teacher/assignments',{token:teacher.token,body:{courseId:'web',title:'Hidden draft',count:20,points:100,questions:qs,status:'Draft'}})
 const rel=await request('/teacher/assignments',{token:teacher.token,body:{courseId:'web',title:'Released one',count:20,points:100,deadline:'2099-01-01T00:00:00Z',questions:qs,status:'Released'}})
 assert.equal(rel.status,201,JSON.stringify(rel.data))
 const stu=await account('student2')
 const list=(await request('/student/assignments',{token:stu.token})).data.assignments
 assert.ok(list.some(a=>a.id===rel.data.assignment.id));assert.ok(!list.some(a=>a.id===draft.data.assignment.id))
 assert.equal((await request('/student/assignments/'+draft.data.assignment.id,{token:stu.token})).status,404)
 const detail=await request('/student/assignments/'+rel.data.assignment.id,{token:stu.token})
 assert.equal(detail.data.assignment.questions.length,20)
 assert.ok(!JSON.stringify(detail.data).includes('SECRET'))
 assert.equal((await request('/student/assignments/'+rel.data.assignment.id+'/submit',{token:stu.token,body:{answers:['only one']}})).status,400)
 const answers=Array.from({length:20},(_,i)=>i?'':'My answer')
 assert.equal((await request('/student/assignments/'+rel.data.assignment.id+'/submit',{token:stu.token,body:{answers}})).status,200)
 const mine=(await request('/student/assignments',{token:stu.token})).data.assignments.find(a=>a.id===rel.data.assignment.id)
 assert.equal(mine.mySubmission.answers[0],'My answer')
 const subs=await request('/teacher/assignments/'+rel.data.assignment.id+'/submissions',{token:teacher.token})
 assert.equal(subs.data.submissions.length,1);assert.equal(subs.data.submissions[0].answers[0],'My answer')
 assert.equal((await request('/teacher/assignments/'+rel.data.assignment.id+'/submissions',{token:other.token})).status,403)
 const teacherList=(await request('/teacher/assignments',{token:teacher.token})).data.assignments
 assert.equal(teacherList.find(a=>a.id===rel.data.assignment.id).submissionCount,1)
})

test('auto-grading: hidden until teacher releases, override wins, partial retry',async()=>{
 const qs=Array.from({length:20},(_,i)=>({prompt:'GQ'+i,solution:'SOL'+i,rubric:'R'}))
 const rel=await request('/teacher/assignments',{token:teacher.token,body:{courseId:'web',title:'Graded one',count:20,points:100,deadline:'2099-01-01T00:00:00Z',questions:qs,status:'Released',autoGrade:false}})
 assert.equal(rel.status,201,JSON.stringify(rel.data));const id=rel.data.assignment.id
 const stu=await account('student3')
 const answers=Array.from({length:20},(_,i)=>i===1?'':'Answer '+i)
 assert.equal((await request('/student/assignments/'+id+'/submit',{token:stu.token,body:{answers}})).status,200)
 // Other teacher cannot grade; owner grades (blank Q2 = 0, rest AI 7).
 assert.equal((await request('/teacher/assignments/'+id+'/grade',{token:other.token,body:{}})).status,403)
 const graded=await request('/teacher/assignments/'+id+'/grade',{token:teacher.token,body:{}})
 assert.equal(graded.data.summary.graded,1,JSON.stringify(graded.data))
 // Student sees no marks before release.
 let mine=(await request('/student/assignments/'+id,{token:stu.token})).data.assignment
 assert.equal(mine.mySubmission.grade,null)
 assert.ok(!JSON.stringify(mine).includes('AI feedback'))
 const subs=(await request('/teacher/assignments/'+id+'/submissions',{token:teacher.token})).data.submissions
 assert.equal(subs[0].grading.total,19*7);assert.equal(subs[0].grading.results[1].score,0)
 // Teacher override Q1 to 10, then release.
 const override=subs[0].grading.results.map((r,i)=>i?r:{score:10,feedback:'Excellent.'})
 assert.equal((await request('/teacher/assignments/'+id+'/submissions/'+subs[0].id+'/grade',{token:other.token,method:'PUT',body:{results:override}})).status,403)
 assert.equal((await request('/teacher/assignments/'+id+'/submissions/'+subs[0].id+'/grade',{token:teacher.token,method:'PUT',body:{results:override}})).status,200)
 assert.equal((await request('/teacher/assignments/'+id+'/release-grades',{token:teacher.token,body:{}})).data.changed,1)
 mine=(await request('/student/assignments/'+id,{token:stu.token})).data.assignment
 assert.equal(mine.mySubmission.grade.total,19*7+3)
 assert.equal(mine.mySubmission.grade.results[0].feedback,'Excellent.')
 assert.match(mine.mySubmission.grade.label,/AI-assisted/)
 // Resubmit clears the released grade.
 await request('/student/assignments/'+id+'/submit',{token:stu.token,body:{answers}})
 mine=(await request('/student/assignments/'+id,{token:stu.token})).data.assignment
 assert.equal(mine.mySubmission.grade,null)
 // Partial: AI fails on second batch -> partial saved, retry completes.
 let calls=0;aiHook=path=>{if(path.includes('/grade')&&++calls===2)throw Object.assign(new Error('rate-limited'),{status:503})}
 const partial=await request('/teacher/assignments/'+id+'/grade',{token:teacher.token,body:{}})
 assert.equal(partial.data.summary.partial,1,JSON.stringify(partial.data))
 aiHook=null
 const retry=await request('/teacher/assignments/'+id+'/grade',{token:teacher.token,body:{}})
 assert.equal(retry.data.summary.graded,1)
 // Auto-grade toggle is owner-only.
 assert.equal((await request('/teacher/assignments/'+id+'/auto-grade',{token:other.token,body:{enabled:true}})).status,403)
 assert.equal((await request('/teacher/assignments/'+id+'/auto-grade',{token:teacher.token,body:{enabled:true}})).data.autoGrade,true)
})

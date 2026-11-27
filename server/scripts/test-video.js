import 'dotenv/config'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {openAsBlob} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {connectDatabase} from '../src/database.js'
import {createApp} from '../src/app.js'
const out=new URL('../test-output/video-check/',import.meta.url);await mkdir(out,{recursive:true})
const dbName='communitylearn_test_video_'+randomUUID().replaceAll('-','');const c=await connectDatabase(undefined,dbName)
const server=createApp(c,{disableRateLimit:true}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/api';const report=[]
async function call(path,token,body){const form=body instanceof FormData;const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body&&!form?{'Content-Type':'application/json'}:{})},body:body?(form?body:JSON.stringify(body)):undefined});const data=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());return {status:r.status,data}}
async function record(name,fn){try{const detail=await fn();report.push({name,status:'passed',detail});console.log(JSON.stringify(report.at(-1)))}catch(e){report.push({name,status:'failed',error:e.message});console.log(JSON.stringify(report.at(-1)))}await writeFile(new URL('report.json',out),JSON.stringify(report,null,2))}
let teacher,student,lecture,transcript,resources
try{
 await record('Isolated teacher and student accounts',async()=>{for(const role of ['teacher','student']){const r=await call('/auth/signup',null,{email:role+'@video-test.invalid',full_name:'Video test '+role,password:randomUUID()});assert.equal(r.status,201);if(role==='teacher')teacher=r.data;else student=r.data}await c.db.collection('users').updateOne({_id:teacher.id},{$set:{role:'teacher',teacherStatus:'approved'}})})
 const video=await openAsBlob('C:/Users/pradi/Downloads/Generative-vs-Agentic-SnapYT.App.mp4')
 await record('Upload lecture to GridFS',async()=>{const form=new FormData();form.append('video',video,'Generative-vs-Agentic.mp4');form.append('lecture',JSON.stringify({title:'Generative vs Agentic AI',course:'AI verification course',subject:'AI',description:'Isolated video verification',notes:'',transcript:'',questions:[]}));const r=await call('/teacher/lectures',teacher.token,form);assert.equal(r.status,200,JSON.stringify(r.data));lecture=r.data;return {bytes:video.size}})
 await record('Private draft and video integrity',async()=>{assert.equal((await call('/student/lectures/'+lecture.id+'/video',student.token)).status,404);const r=await call('/teacher/lectures/'+lecture.id+'/video',teacher.token);assert.equal(r.status,200);assert.deepEqual(r.data,Buffer.from(await video.arrayBuffer()));return 'Downloaded video matches uploaded bytes'})
 await record('Whisper transcription through Node and Flask',async()=>{const form=new FormData();form.append('video',video,'Generative-vs-Agentic.mp4');const r=await call('/teacher/transcribe',teacher.token,form);assert.equal(r.status,200,JSON.stringify(r.data));assert.ok(r.data.transcript?.length>100);transcript=r.data.transcript;await writeFile(new URL('transcript.json',out),JSON.stringify(r.data,null,2));return {characters:transcript.length,language:r.data.language}})
 if(!transcript)throw Error('Transcription failed')
 await record('Generate notes and quiz',async()=>{const r=await call('/teacher/resources',teacher.token,{transcript});assert.equal(r.status,200,JSON.stringify(r.data));resources=r.data;await writeFile(new URL('resources.json',out),JSON.stringify(resources,null,2));assert.ok(resources.questions.length>0,'Only fallback notes returned');return {provider:resources.provider,questions:resources.questions.length,notesCharacters:resources.notes.length}})
 await writeFile(new URL('fixture.json',out),JSON.stringify({dbName,lectureId:lecture.id,teacherId:teacher.id,studentId:student.id},null,2))
 console.log('REVIEW_READY: isolated draft retained for inspection before test publishing.')
}finally{await new Promise(r=>server.close(r));await c.client.close()}

import test from 'node:test'
import assert from 'node:assert/strict'
import {doubtRoutes} from '../src/doubts.js'
test('private questions, owner replies and lecture access',async()=>{
 const routes={},rows=[];const matches=(r,q)=>Object.entries(q).every(([k,v])=>r[k]===v)
 const db={collection:name=>name==='lectures'?{findOne:async()=>({_id:'lecture',ownerId:'teacher',published:{title:'Tokens',course:'AI'}})}:{countDocuments:async()=>0,insertOne:async d=>rows.push(d),find:q=>({sort:()=>({limit:()=>({toArray:async()=>rows.filter(r=>matches(r,q))})})}),updateOne:async(q,u)=>{const d=rows.find(r=>matches(r,q));if(d)Object.assign(d,u.$set);return {matchedCount:d?1:0}}}}
 let locked=false;doubtRoutes({get:(p,...f)=>routes['GET '+p]=f.at(-1),post:(p,...f)=>routes['POST '+p]=f.at(-1)},db,()=>{},()=>{},{access:async()=>{if(locked)throw Error('locked')}})
 let data;const res={status:()=>res,json:d=>{data=d}};const req={params:{id:'lecture'},user:{_id:'student',full_name:'Learner'},body:{question:'Explain tokens'}}
 await routes['POST /api/student/lectures/:id/doubts'](req,res);assert.equal(rows[0].teacherId,'teacher')
 await routes['GET /api/student/lectures/:id/doubts']({...req,user:{_id:'other'}},res);assert.equal(data.doubts.length,0)
 const reply={params:{id:rows[0]._id},user:{_id:'wrong'},body:{reply:'A token is a unit of text.'}}
 await assert.rejects(routes['POST /api/teacher/doubts/:id/reply'](reply,res),/not found/)
 await routes['POST /api/teacher/doubts/:id/reply']({...reply,user:{_id:'teacher'}},res)
 await routes['GET /api/student/lectures/:id/doubts'](req,res);assert.equal(data.doubts[0].reply,reply.body.reply)
 locked=true;await assert.rejects(routes['POST /api/student/lectures/:id/doubts'](req,res),/locked/)
 locked=false;await assert.rejects(routes['POST /api/student/lectures/:id/doubts']({...req,body:{question:' '}},res),/required/)
})

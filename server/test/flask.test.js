import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {aiRequest} from '../src/flask.js'

test('Flask adapter preserves multipart video, image, filenames and fields',async()=>{
 const received=[]
 const server=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);received.push({headers:req.headers,body:Buffer.concat(chunks).toString()});res.setHeader('Content-Type','application/json');res.end('{"ok":true}')}).listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const previous={url:process.env.FLASK_URL,token:process.env.AI_SERVICE_TOKEN};process.env.FLASK_URL='http://127.0.0.1:'+server.address().port;process.env.AI_SERVICE_TOKEN='test-only'
 try{
  for(const [field,name] of [['video','lecture.mp4'],['image','question.png']]){
   const form=new FormData();form.append(field,new Blob(['fixture-bytes']),name);form.append('question','Explain this');
   assert.equal((await aiRequest('/test',form)).ok,true)
   const r=received.at(-1);assert.match(r.headers['content-type'],/^multipart\/form-data; boundary=/);assert.ok(r.body.includes('name="'+field+'"; filename="'+name+'"'));assert.ok(r.body.includes('fixture-bytes'));assert.ok(r.body.includes('Explain this'));assert.equal(r.headers.authorization,'Bearer test-only')
  }
 }finally{if(previous.url===undefined)delete process.env.FLASK_URL;else process.env.FLASK_URL=previous.url;if(previous.token===undefined)delete process.env.AI_SERVICE_TOKEN;else process.env.AI_SERVICE_TOKEN=previous.token;server.closeAllConnections();await new Promise(r=>server.close(r))}
})

test('Flask host error pages return actionable errors rather than JSON syntax failures',async()=>{
 const server=createServer((req,res)=>{res.writeHead(504,{'Content-Type':'text/plain'});res.end('An error occurred')}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r))
 const previous={url:process.env.FLASK_URL,token:process.env.AI_SERVICE_TOKEN};process.env.FLASK_URL='http://127.0.0.1:'+server.address().port;process.env.AI_SERVICE_TOKEN='test-only'
 try{await assert.rejects(aiRequest('/internal/general-chat',{question:'Hi'}),e=>e.status===503&&e.message.includes('error page'))}
 finally{if(previous.url===undefined)delete process.env.FLASK_URL;else process.env.FLASK_URL=previous.url;if(previous.token===undefined)delete process.env.AI_SERVICE_TOKEN;else process.env.AI_SERVICE_TOKEN=previous.token;server.closeAllConnections();await new Promise(r=>server.close(r))}
})

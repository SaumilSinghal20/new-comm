import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {extractAudio} from '../src/audio.js'
import {aiHealth} from '../src/flask.js'
import {createServer} from 'node:http'

const run=(cmd,args)=>new Promise((resolve,reject)=>execFile(cmd,args,error=>error?reject(error):resolve()))

test('extractAudio turns a lecture video into small mono speech audio',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cl-audio-test-'))
 const video=join(dir,'lecture.mp4')
 try{await run('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i','testsrc=duration=20:size=640x480:rate=15','-f','lavfi','-i','sine=frequency=440:duration=20','-c:v','libx264','-c:a','aac','-shortest',video])}
 catch{t.skip('ffmpeg unavailable');return}
 const audio=await extractAudio(video)
 assert.ok(audio,'expected extracted audio')
 try{
  const [videoSize,audioSize]=[(await stat(video)).size,(await stat(audio.path)).size]
  assert.ok(audioSize<videoSize,`audio ${audioSize} should be smaller than video ${videoSize}`)
  assert.ok(audioSize<25_000_000)
  assert.match(audio.name,/^lecture-audio\.(ogg|m4a)$/)
 }finally{await audio.cleanup()}
})

test('aiHealth really pings Flask and reports latency',async()=>{
 const server=createServer((req,res)=>{assert.equal(req.url,'/health');res.setHeader('Content-Type','application/json');res.end('{"status":"ok","provider":"groq"}')}).listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const previous=process.env.FLASK_URL;process.env.FLASK_URL='http://127.0.0.1:'+server.address().port
 try{
  const health=await aiHealth()
  assert.equal(health.status,'ok');assert.equal(health.ai,'awake');assert.equal(health.provider,'groq')
  assert.ok(Number.isFinite(health.latencyMs))
 }finally{if(previous===undefined)delete process.env.FLASK_URL;else process.env.FLASK_URL=previous;server.closeAllConnections();await new Promise(r=>server.close(r))}
})

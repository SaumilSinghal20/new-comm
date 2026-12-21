import {execFile} from 'node:child_process'
import {stat,unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

// Groq transcribes 16 kHz mono speech and caps free-tier uploads at 25 MB,
// so forwarding the raw lecture video wastes two network hops. Extract small
// mono Opus audio first (ffmpeg ships with Render's native runtimes).
// Returns {path,name,cleanup} or null when ffmpeg/extraction is unavailable.
export async function extractAudio(inputPath){
 const attempts=[['lecture-audio.ogg',['-c:a','libopus','-b:a','24k']],['lecture-audio.m4a',['-c:a','aac','-b:a','32k']]]
 for(const [name,codec] of attempts){
  const out=join(tmpdir(),'communitylearn-'+randomUUID()+'-'+name)
  try{
   await new Promise((resolve,reject)=>execFile('ffmpeg',['-nostdin','-v','error','-y','-i',inputPath,'-vn','-ac','1','-ar','16000',...codec,out],{timeout:120000},error=>error?reject(error):resolve()))
   const info=await stat(out)
   if(info.size>0)return {path:out,name,size:info.size,cleanup:()=>unlink(out).catch(()=>{})}
  }catch{await unlink(out).catch(()=>{})}
 }
 return null
}
export const GROQ_FREE_LIMIT=25_000_000

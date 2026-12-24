import {ObjectId} from 'mongodb'
import {createReadStream} from 'node:fs'
import {open,unlink} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {fail} from './security.js'
export async function storeFile(bucket,file,kind,ownerId){
 const handle=await open(file.path,'r');const buffer=Buffer.alloc(16);await handle.read(buffer,0,16,0);await handle.close()
 let type
 if(kind==='video'){
  if(buffer.toString('ascii',4,8)==='ftyp')type='video/mp4'
  else if(buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))type='video/webm'
  else if(buffer.toString('ascii',0,4)==='OggS')type='video/ogg'
  else fail(400,'Upload a valid MP4, WebM or Ogg video.')
 }else if(buffer.toString('ascii',0,5)==='%PDF-')type='application/pdf'
 else if(/\.(txt|md)$/i.test(file.originalname))type='text/plain; charset=utf-8'
 else fail(400,'Upload PDF, TXT or Markdown notes.')
 if(kind!=='video'&&file.size>10*1024*1024)fail(400,'Notes files must be under 10 MB.')
 const name=file.originalname.replace(/[\r\n\\/]/g,'_').slice(0,180)
 const stream=bucket.openUploadStream(name,{metadata:{ownerId,kind,contentType:type}})
 try{await pipeline(createReadStream(file.path),stream)}catch(e){await bucket.delete(stream.id).catch(()=>{});throw e}
 return {id:stream.id,name,type,size:file.size}
}
export function cleanupUploads(req,res,next){res.on('finish',()=>{const files=Object.values(req.files||{}).flat();if(req.file)files.push(req.file);for(const file of files)unlink(file.path).catch(()=>{})});next()}
export function parseRange(header,size){if(!header)return null;const match=/^bytes=(\d*)-(\d*)$/.exec(header);if(!match||(!match[1]&&!match[2]))return false;let start,end;if(!match[1]){const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return false;start=Math.max(0,size-suffix);end=size-1}else{start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),size-1):size-1}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return false;return {start,end}}
export async function sendAsset(req,res,db,bucket,id,download=false){
 if(!id||(typeof id!=='string'&&!(id instanceof ObjectId)))fail(404,'File not found.')
 let objectId;try{objectId=id instanceof ObjectId?id:new ObjectId(id)}catch{fail(404,'File not found.')}
 const file=await db.collection('assets.files').findOne({_id:objectId});if(!file)fail(404,'File not found.')
 const range=parseRange(req.get('Range'),file.length);res.set({'Accept-Ranges':'bytes','Content-Type':file.metadata?.contentType||'application/octet-stream','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-site'})
 if(download)res.set('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`)
 if(range===false){res.set('Content-Range',`bytes */${file.length}`);return res.sendStatus(416)}
 const start=range?.start||0,end=range?.end??file.length-1;res.set('Content-Length',String(end-start+1));if(range)res.status(206).set('Content-Range',`bytes ${start}-${end}/${file.length}`)
 if(req.method==='HEAD')return res.end()
 const stream=bucket.openDownloadStream(objectId,{start,end:end+1});res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res)
}

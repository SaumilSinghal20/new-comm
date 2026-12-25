// Student lecture notes as a clean PDF — the only notes download format.
// Selectable text via pdf-lib (dynamically imported); Devanagari font is
// embedded only when the notes actually contain Hindi.
import {downloadBlob} from './assignmentPdf'

const GREEN=[23/255,111/255,92/255],INK=[26/255,29/255,33/255],MUTED=[96/255,104/255,112/255],LINE=[227/255,229/255,224/255],PAPER=[250/255,250/255,248/255]
const DEVANAGARI=/[\u0900-\u097F]/
const clean=t=>String(t??'').replace(/₹/g,'Rs. ').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/…/g,'...').replace(/[—–]/g,'-').replace(/[✦♨↗↓＋]/g,'').replace(/[^\u0020-\u00FF\u0900-\u097F\n]/g,'?')
const slug=t=>String(t||'lecture-notes').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'lecture-notes'

export async function buildNotesPdf({title,course,teacher,notes,subject}={}){
 if(!String(notes||'').trim())throw new Error('No notes to download for this lecture yet.')
 await import('regenerator-runtime/runtime.js')
 const [{PDFDocument,StandardFonts,rgb},fontkitModule]=await Promise.all([import('pdf-lib'),import('@pdf-lib/fontkit')])
 const doc=await PDFDocument.create();doc.registerFontkit(fontkitModule.default||fontkitModule)
 const helv=await doc.embedFont(StandardFonts.Helvetica),helvBold=await doc.embedFont(StandardFonts.HelveticaBold)
 let deva=null,unicodeNote=''
 if(DEVANAGARI.test(title+' '+notes)){
  try{const res=await fetch('https://cdn.jsdelivr.net/gh/googlefonts/noto-fonts@main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf');if(!res.ok)throw new Error('font');deva=await doc.embedFont(await res.arrayBuffer(),{subset:true})}
  catch{unicodeNote='Note: Hindi text could not be embedded (font download failed), so Hindi characters are shown as ?. Reconnect and download again.'}
 }
 const runsOf=text=>{const runs=[];for(const ch of clean(text)){const d=DEVANAGARI.test(ch),last=runs[runs.length-1];if(last&&last.deva===d)last.text+=ch;else runs.push({text:ch,deva:d})}return runs}
 const fontFor=(run,bold)=>run.deva&&deva?deva:bold?helvBold:helv
 const widthOf=(text,size,bold)=>runsOf(text).reduce((s,run)=>run.deva&&deva?s+[...run.text].filter(c=>!/\p{Mn}/u.test(c)).length*size*0.54:s+fontFor(run,bold).widthOfTextAtSize(run.deva?run.text.replace(/./g,'?'):run.text,size),0)
 const W=595.28,H=841.89,M=51,CW=W-M*2
 let page=doc.addPage([W,H]),y=M
 const ensure=need=>{if(y+need>H-M-24){page=doc.addPage([W,H]);y=M}}
 function drawLine(text,x,size,bold,color){let cx=x;for(const run of runsOf(text)){const shown=run.deva&&!deva?run.text.replace(/./g,'?'):run.text;page.drawText(shown,{x:cx,y:H-y,size,font:fontFor(run,bold),color:rgb(...color)});cx+=widthOf(run.text,size,bold)}return cx}
 function wrap(text,size,bold,maxWidth){const lines=[];for(const para of String(text??'').split('\n')){let line='';for(let word of para.split(/\s+/).filter(Boolean)){while(widthOf(word,size,bold)>maxWidth){let cut=word.length-1;while(cut>1&&widthOf(word.slice(0,cut),size,bold)>maxWidth)cut--;if(line){lines.push(line);line=''}lines.push(word.slice(0,cut));word=word.slice(cut)}const cand=line?line+' '+word:word;if(widthOf(cand,size,bold)<=maxWidth)line=cand;else{lines.push(line);line=word}}lines.push(line)}return lines}
 function paragraph(text,{size=10.5,bold=false,color=INK,leading=15.5,gapAfter=6}={}){for(const line of wrap(text,size,bold,CW)){ensure(leading);if(line)drawLine(line,M,size,bold,color);y+=leading}y+=gapAfter}

 page.drawRectangle({x:0,y:H-84,width:W,height:84,color:rgb(...PAPER)});y=40
 drawLine('COMMUNITYLEARN',M,10,true,GREEN)
 const label='Lecture notes';drawLine(label,W-M-widthOf(label,9,false),9,false,MUTED)
 page.drawLine({start:{x:M,y:H-52},end:{x:W-M,y:H-52},thickness:1.6,color:rgb(...GREEN)});y=84
 paragraph(title||'Lecture notes',{size:19,bold:true,leading:23,gapAfter:4})
 const meta=[course?`Course: ${course}`:'',subject?`Subject: ${subject}`:'',teacher?`Teacher: ${teacher}`:'',`Date: ${new Date().toLocaleDateString([],{day:'numeric',month:'long',year:'numeric'})}`].filter(Boolean).join('   ·   ')
 paragraph(meta,{size:9.5,color:MUTED,leading:13.5,gapAfter:8})
 ensure(14);page.drawLine({start:{x:M,y:H-y},end:{x:W-M,y:H-y},thickness:0.7,color:rgb(...LINE)});y+=16
 if(unicodeNote)paragraph(unicodeNote,{size:9,color:[0.59,0.24,0.24],leading:13,gapAfter:10})
 // Light markdown handling: headings bold/larger, bullets indented text.
 for(const raw of String(notes).split(/\n{2,}/)){
  const block=raw.trim();if(!block)continue
  const heading=block.match(/^(#{1,3})\s+(.+)$/s)
  if(heading&&!heading[2].includes('\n')){paragraph(heading[2],{size:heading[1].length===1?14:12,bold:true,color:GREEN,leading:17,gapAfter:4});continue}
  const text=block.replace(/^#{1,6}\s+/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1')
  paragraph(text,{gapAfter:8})
 }
 const pages=doc.getPageCount()
 doc.getPages().forEach((p,idx)=>{
  const footer=clean(`${title||'Lecture notes'} — CommunityLearn`).replace(/[\u0900-\u097F]+/g,'').replace(/\s+/g,' ').trim()
  p.drawText(footer,{x:M,y:30,size:8.5,font:helv,color:rgb(...MUTED)})
  const pg=`Page ${idx+1} of ${pages}`;p.drawText(pg,{x:W-M-helv.widthOfTextAtSize(pg,8.5),y:30,size:8.5,font:helv,color:rgb(...MUTED)})
 })
 const bytes=await doc.save()
 return {blob:new Blob([bytes],{type:'application/pdf'}),filename:`${slug(title)}-notes.pdf`,pages}
}
export async function downloadNotesPdf(lecture){
 const {blob,filename}=await buildNotesPdf(lecture);downloadBlob(blob,filename);return filename
}

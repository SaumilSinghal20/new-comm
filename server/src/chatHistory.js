import {fail} from './security.js'
export function chatHistory(value){
 if(value===undefined)return undefined
 if(typeof value==='string'){try{value=JSON.parse(value)}catch{fail(400,'Invalid conversation history.')}}
 if(!Array.isArray(value)||value.length>8)fail(400,'Use up to 8 previous messages.')
 const result=value.map(item=>{if(!item||!['user','assistant'].includes(item.role)||typeof item.content!=='string'||!item.content.trim()||item.content.length>6000)fail(400,'Invalid conversation history.');return {role:item.role,content:item.content}})
 if(result.reduce((n,item)=>n+item.content.length,0)>24000)fail(400,'Conversation history is too long.')
 return result
}

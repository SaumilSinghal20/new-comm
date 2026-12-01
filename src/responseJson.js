export async function responseJson(response){
 const raw=await response.text();let data
 try{data=JSON.parse(raw)}catch{
  throw new Error([502,503,504].includes(response.status)?'The AI service is starting or timed out. Your question is saved. Wait a moment and retry.':response.status===429?'Too many requests. Please wait a minute before retrying.':'The server returned an unexpected response. Your work is saved; please retry shortly.')
 }
 if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('The server returned an invalid response. Please retry.')
 if(!response.ok)throw new Error(typeof data.error==='string'?data.error:'The request could not be completed. Please retry.')
 return data
}

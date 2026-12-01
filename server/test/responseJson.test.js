import {test} from 'node:test'
import assert from 'node:assert/strict'
import {responseJson} from '../../src/responseJson.js'
test('hosting text and HTML errors become safe messages',async()=>{
 for(const body of ['An error occurred','<html>Gateway timeout</html>'])await assert.rejects(responseJson(new Response(body,{status:504})),/starting or timed out/)
 await assert.rejects(responseJson(new Response('Too many requests',{status:429})),/wait a minute/)
})
test('JSON service errors and valid answers are preserved',async()=>{
 await assert.rejects(responseJson(new Response(JSON.stringify({error:'Quota reached'}),{status:503})),/Quota reached/)
 assert.deepEqual(await responseJson(new Response('{"answer":"OK"}')),{answer:'OK'})
 for(const body of ['null','[]','"text"'])await assert.rejects(responseJson(new Response(body)),/invalid response/)
})

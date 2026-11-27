import 'dotenv/config'
import {aiRequest} from '../src/flask.js'
const lecture={transcript:'Generative artificial intelligence creates new content such as text, images, music and code. It learns patterns from training data. Large language models use tokens, which are pieces of text. Prompts are instructions or questions given to a model. AI can make mistakes, so outputs must be reviewed.',notes:''}
const result=await aiRequest('/internal/lecture/chat',{question:'What are tokens?',lecture})
console.log(JSON.stringify({test:'live Node to Flask to local model',status:result.status,provider:result.provider,retrieval:result.retrieval,answer:result.answer,sources:result.sources?.length}))
const resources=await aiRequest('/teacher/resources',{transcript:lecture.transcript})
console.log(JSON.stringify({test:'live resource generation',provider:resources.provider,notesLength:resources.notes?.length,questions:resources.questions?.length,warning:resources.warning}))

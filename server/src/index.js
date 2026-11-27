import 'dotenv/config'
import {connectDatabase} from './database.js'
import {createApp} from './app.js'
const connection=await connectDatabase()
const port=Number(process.env.PORT||4000)
const server=createApp(connection).listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Community Learn Node API: http://127.0.0.1:${port}/api/health`))
server.requestTimeout=10*60*1000
async function shutdown(){server.close(async()=>{await connection.client.close();process.exit(0)})}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown)

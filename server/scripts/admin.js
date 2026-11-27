import 'dotenv/config'
import {connectDatabase} from '../src/database.js'
const email=process.argv[2]?.trim().toLowerCase()
if(!email){console.error('Usage: npm run admin -- your-existing-account-email');process.exit(1)}
const {client,db}=await connectDatabase()
try{const result=await db.collection('users').updateOne({email},{$set:{role:'admin'}});if(!result.matchedCount)throw new Error('Create this account through the sign-up page first.');console.log('Administrator access enabled for the existing account. Sign in again.')}finally{await client.close()}

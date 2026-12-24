import {randomBytes,scrypt as derive,timingSafeEqual,createHash} from 'node:crypto'
import {promisify} from 'node:util'
const scrypt=promisify(derive)
export const hashToken=t=>createHash('sha256').update(t).digest('hex')
export const fail=(status,message)=>{const error=new Error(message);error.status=status;throw error}
export function text(value,name,max=2000,required=true){if(typeof value!=='string'||value.length>max||(required&&!value.trim()))fail(400,`${name} is required and must be at most ${max} characters.`);return value.trim()}
export function safeUser(u){return {id:u._id,learner_id:u._id,full_name:u.full_name,email:u.email,role:u.role,teacherStatus:u.teacherStatus||'not-applied',emailVerified:u.role==='admin'||u.emailVerified!==false,profile:u.profile||{}}}
export async function passwordHash(password){const salt=randomBytes(16).toString('hex');const key=await scrypt(password,salt,64);return `${salt}:${key.toString('hex')}`}
// Well-formed but unwinnable hash: login verifies against this when the
// email is unknown so unknown-email and wrong-password take the same time.
export const DUMMY_PASSWORD_HASH=`${'0'.repeat(32)}:${'0'.repeat(128)}`
export async function verifyPassword(password,encoded){
 if(typeof password!=='string'||typeof encoded!=='string')return false
 const parts=encoded.split(':')
 if(parts.length!==2)return false
 const [salt,key]=parts
 // Stored hashes are hex salt + 64-byte hex key; anything else is malformed
 // data, not a reason to 500 (or to leak timing via an early throw).
 if(!/^[0-9a-f]+$/i.test(salt)||salt.length%2||salt.length<16||salt.length>128)return false
 if(!/^[0-9a-f]+$/i.test(key)||key.length%2)return false
 const expected=Buffer.from(key,'hex')
 if(expected.length<16||expected.length>128)return false
 try{const attempt=await scrypt(password,salt,expected.length);return timingSafeEqual(expected,attempt)}catch{return false}
}
export async function startSession(db,user,res){const token=randomBytes(32).toString('hex');const expiresAt=new Date(Date.now()+7*86400000);await db.collection('sessions').insertOne({_id:hashToken(token),userId:user._id,expiresAt});res.cookie('ap_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',maxAge:7*86400000,path:'/'});return {...safeUser(user),token}}
export function authentication(db){return async(req,res,next)=>{const bearer=req.get('Authorization');const token=bearer?.startsWith('Bearer ')?bearer.slice(7):req.cookies.ap_session;if(!token||typeof token!=='string'||token.length>256)fail(401,'Sign in to access your learning space.');const session=await db.collection('sessions').findOne({_id:hashToken(token),expiresAt:{$gt:new Date()}});if(!session)fail(401,'Your session expired. Please sign in again.');const user=await db.collection('users').findOne({_id:session.userId});if(!user)fail(401,'Account not found.');req.user=user;req.sessionId=session._id;next()}}
export function teacher(req,res,next){if(req.user.role!=='admin'&&req.user.teacherStatus!=='approved')fail(403,'Teacher approval is required. Submit your application and wait for review.');next()}
export function admin(req,res,next){if(req.user.role!=='admin')fail(403,'Administrator access is required.');next()}

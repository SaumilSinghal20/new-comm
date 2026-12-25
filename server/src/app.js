import {doubtRoutes} from './doubts.js'
import {communityRoutes} from './community.js'
import {learningService} from './courseLearning.js'
import {chatHistory} from './chatHistory.js'
import {aiRequest, aiHealth, imageForm} from './flask.js'
import {extractAudio, GROQ_FREE_LIMIT} from './audio.js'
import {openAsBlob} from 'node:fs'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import multer from 'multer'
import {rateLimit} from 'express-rate-limit'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {authentication,teacher,admin,fail,text,passwordHash,verifyPassword,DUMMY_PASSWORD_HASH,startSession,safeUser} from './security.js'
import {storeFile,sendAsset,cleanupUploads} from './files.js'
import {paymentRoutes,pricePaiseFrom} from './payments.js'
import {deleteCourseCascade} from './courseDelete.js'
import {isEmailVerified,consumeToken,sendVerificationEmail,sendPasswordResetEmail,verifyOtp} from './emailAuth.js'

export function createApp({db,bucket},options={}){
 const app=express();app.disable('x-powered-by');app.set('trust proxy',1)
 const origins=(process.env.CLIENT_ORIGINS||'http://127.0.0.1:5173,http://localhost:5173').split(',')
 app.use(helmet({crossOriginResourcePolicy:{policy:'same-site'}}));app.use((req,res,next)=>{if(req.get('Origin')&&!origins.includes(req.get('Origin')))return res.status(403).json({error:'Origin not allowed.'});res.set('Cache-Control','no-store');next()});app.use(cors({origin:origins,credentials:true}));app.use(cookieParser());app.use(express.json({limit:'4mb',verify:(req,res,buf)=>{req.rawBody=buf}}));
 // Every JSON endpoint here takes an object. Reject arrays/primitives with a
 // 400 instead of letting them fall through to defaults or a TypeError 500,
 // and normalise a missing body to {} so handlers can read fields safely.
 // (Multipart requests skip express.json and multer fills req.body later.)
 app.use((req,res,next)=>{if(req.body===undefined||req.body===null){req.body={};return next()}if(typeof req.body!=='object'||Array.isArray(req.body))return res.status(400).json({error:'Request body must be a JSON object.'});next()});
 const temp=resolve(options.uploadDir||fileURLToPath(new URL('../.uploads',import.meta.url)));mkdirSync(temp,{recursive:true});const upload=multer({dest:temp,limits:{fileSize:100*1024*1024,files:2,fields:10,fieldSize:1024*1024}})
 const auth=authentication(db),users=db.collection('users'),lectures=db.collection('lectures'),courses=db.collection('courses'),applications=db.collection('applications'),enrollments=db.collection('enrollments'),assignmentDrafts=db.collection('assignmentDrafts'),assignmentSubmissions=db.collection('assignmentSubmissions')
 app.get('/api/health',async(req,res)=>{await db.command({ping:1});res.json({status:'ok',service:'Community Learn Node API',database:'MongoDB',files:'GridFS',ai:'Flask gateway configured'})})
 const authLimit=options.disableRateLimit?(req,res,next)=>next():rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many sign-in attempts. Try again in 15 minutes.'}})
 // Only credential-guessing endpoints are limited; /me and /logout must stay
 // usable even after the limit trips (session checks, signing out).
 app.post('/api/auth/signup',authLimit,async(req,res)=>{const email=text(req.body.email,'Email',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Enter a valid email.');const password=text(req.body.password,'Password',128);if(password.length<8)fail(400,'Use a password of at least 8 characters.');const user={_id:randomUUID(),email,full_name:text(req.body.full_name,'Name',120),passwordHash:await passwordHash(password),role:'student',teacherStatus:'not-applied',emailVerified:false,profile:{},createdAt:new Date()};await users.insertOne(user);const mail=await sendVerificationEmail(db,user,{send:options.sendEmail});res.status(201).json({...await startSession(db,user,res),verificationEmailSent:mail.sent,otpSent:mail.sent,resendAfterSeconds:mail.retryAfterSeconds??60})})
 app.post('/api/auth/login',authLimit,async(req,res)=>{const email=text(req.body.email,'Email',254).toLowerCase(),password=text(req.body.password,'Password',128);const user=await users.findOne({email});const ok=await verifyPassword(password,user?.passwordHash||DUMMY_PASSWORD_HASH);if(!user||!ok)fail(401,'Email or password is incorrect.');res.json(await startSession(db,user,res))})
 app.get('/api/auth/me',auth,(req,res)=>res.json(safeUser(req.user)))
 app.post('/api/auth/logout',auth,async(req,res)=>{await db.collection('sessions').deleteOne({_id:req.sessionId});res.clearCookie('ap_session',{path:'/'});res.json({status:'signed-out'})})
 // Email verification + password reset. Resend/forgot always answer with
 // the same generic message whether or not the account exists, so these
 // endpoints cannot be used to probe which emails are registered. Existing
 // accounts without an emailVerified field are grandfathered as verified
 // (see isEmailVerified) and are never locked out; unverified new accounts
 // can still sign in, but the client shows a verify/resend notice.
 const emailLimit=options.disableRateLimit?(req,res,next)=>next():rateLimit({windowMs:60*60*1000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many email requests. Try again in an hour.'}})
 const validEmail=value=>{const email=text(value,'Email',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Enter a valid email.');return email}
 app.post('/api/auth/verify-email',authLimit,async(req,res)=>{const userId=await consumeToken(db,req.body.token,'verify');if(!userId)fail(400,'This verification link is invalid or has expired. Request a new one from the sign-in page.');await users.updateOne({_id:userId},{$set:{emailVerified:true,emailVerifiedAt:new Date()}});await db.collection('authTokens').deleteMany({userId,purpose:'otp',usedAt:null});res.json({status:'verified',message:'Your email is verified. You can now sign in.'})})
  app.post('/api/auth/verify-otp',authLimit,async(req,res)=>{const email=validEmail(req.body.email);const user=await users.findOne({email});const code=typeof req.body.code==='string'?req.body.code.trim():'';if(user&&isEmailVerified(user))return res.json({status:'verified',emailVerified:true,message:'Your email is already verified.'});const ok=user?await verifyOtp(db,user._id,code):false;if(!ok)fail(400,'That code is incorrect or has expired. Check the latest email or request a new code.');await users.updateOne({_id:user._id},{$set:{emailVerified:true,emailVerifiedAt:new Date()}});await db.collection('authTokens').deleteMany({userId:user._id,purpose:'verify',usedAt:null});res.json({status:'verified',emailVerified:true,message:'Your email is verified. Welcome to CommunityLearn.'})})
app.post('/api/auth/resend-verification',emailLimit,async(req,res)=>{const email=validEmail(req.body.email);const user=await users.findOne({email});if(user&&!isEmailVerified(user))await sendVerificationEmail(db,user,{send:options.sendEmail});res.json({status:'ok',message:'If that account still needs verification, a new verification code is on its way.',resendAfterSeconds:60})})
 app.post('/api/auth/forgot-password',emailLimit,async(req,res)=>{const email=validEmail(req.body.email);const user=await users.findOne({email});if(user)await sendPasswordResetEmail(db,user,{send:options.sendEmail});res.json({status:'ok',message:'If an account exists for that email, a password reset link is on its way.'})})
 app.post('/api/auth/reset-password',authLimit,async(req,res)=>{const password=text(req.body.password,'Password',128);if(password.length<8)fail(400,'Use a password of at least 8 characters.');const userId=await consumeToken(db,req.body.token,'reset');if(!userId)fail(400,'This reset link is invalid or has expired. Request a new one from the sign-in page.');await users.updateOne({_id:userId},{$set:{passwordHash:await passwordHash(password),emailVerified:true,emailVerifiedAt:new Date()}});await db.collection('sessions').deleteMany({userId});await db.collection('authTokens').deleteMany({userId,purpose:'reset',usedAt:null});res.clearCookie('ap_session',{path:'/'});res.json({status:'reset',message:'Your password has been reset. Sign in with your new password.'})})
 app.put('/api/profile',auth,async(req,res)=>{
  // Merge, don't replace: fields omitted from the body keep their stored
  // values; a field sent empty/null is cleared. Dot-notation updates keep
  // concurrent partial PUTs from clobbering each other's fields.
  const set={},unset={},has=key=>Object.prototype.hasOwnProperty.call(req.body,key)
  for(const key of ['name','phone','background','exam'])if(has(key))set['profile.'+key]=text(req.body[key]||'',key,120,false)
  if(has('interests'))set['profile.interests']=Array.isArray(req.body.interests)?req.body.interests.slice(0,20).map(v=>text(v,'Interest',80)):[]
  for(const key of ['marks10','marks12'])if(has(key)){const value=req.body[key];if(value===''||value==null)unset['profile.'+key]='';else{if(typeof value==='boolean'||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>100)fail(400,'Marks must be between 0 and 100.');set['profile.'+key]=Number(value)}}
  const update={};if(Object.keys(set).length)update.$set=set;if(Object.keys(unset).length)update.$unset=unset
  if(Object.keys(update).length)await users.updateOne({_id:req.user._id},update)
  const fresh=await users.findOne({_id:req.user._id});res.json({profile:fresh?.profile||{}})
 })
 app.get('/api/teacher/application',auth,async(req,res)=>res.json({application:await applications.findOne({userId:req.user._id},{projection:{_id:0}})}))
 app.post('/api/teacher/application',auth,async(req,res)=>{if(req.user.teacherStatus==='approved')fail(409,'Your teacher account is already approved.');const data={userId:req.user._id,name:text(req.body.name,'Name',120),email:req.user.email,status:'pending',submittedAt:new Date(),feedback:''};for(const key of ['phone','qualification','institution','subject','bio','portfolio','sample'])data[key]=text(req.body[key],key,key==='bio'?1500:500);for(const key of ['portfolio','sample']){try{if(!['http:','https:'].includes(new URL(data[key]).protocol))throw Error()}catch{fail(400,'Portfolio and sample must be valid web links.')}}const years=Number(req.body.experience);if(!Number.isFinite(years)||years<0||years>60)fail(400,'Enter teaching experience from 0 to 60 years.');data.experience=years;await applications.updateOne({userId:req.user._id},{$set:data},{upsert:true});await users.updateOne({_id:req.user._id},{$set:{teacherStatus:'pending'}});res.json({application:data})})
 app.get('/api/admin/applications',auth,admin,async(req,res)=>res.json({applications:await applications.find({}).sort({submittedAt:-1}).limit(200).toArray()}))
 app.post('/api/admin/applications/:id/review',auth,admin,async(req,res)=>{if(!['approved','rejected'].includes(req.body.status))fail(400,'Choose approved or rejected.');if(req.params.id===req.user._id)fail(403,'You cannot review your own application.');const application=await applications.findOne({userId:req.params.id});if(!application)fail(404,'Application not found.');const target=await users.findOne({_id:req.params.id});if(!target)fail(404,'User not found.');if(target.role==='admin')fail(403,'An administrator account cannot be reviewed or demoted here.');const feedback=text(req.body.feedback||'','Feedback',1500,false);await applications.updateOne({userId:req.params.id},{$set:{status:req.body.status,feedback,reviewedAt:new Date(),reviewedBy:req.user._id}});await users.updateOne({_id:req.params.id},{$set:{teacherStatus:req.body.status,role:req.body.status==='approved'?'teacher':'student'}});res.json({status:req.body.status})})
 app.get('/api/teacher/courses',auth,teacher,async(req,res)=>res.json({courses:await courses.find(req.user.role==='admin'?{}:{ownerId:req.user._id}).toArray()}))
 app.post('/api/teacher/courses',auth,teacher,async(req,res)=>{if(req.body.access!==undefined&&!['free','paid'].includes(req.body.access))fail(400,'Choose free or paid.');const course={_id:randomUUID(),ownerId:req.user._id,title:text(req.body.title,'Course title',120),access:req.body.access||'paid',previewCount:req.body.previewCount===2?2:3,pricePaise:pricePaiseFrom(req.body),createdAt:new Date()};await courses.insertOne(course);res.status(201).json(course)})
 app.post('/api/teacher/courses/:id/access',auth,teacher,async(req,res)=>{const course=await courses.findOne({_id:req.params.id});if(!course)fail(404,'Course not found.');if(course.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This course belongs to another teacher.');if(!['free','paid'].includes(req.body.access))fail(400,'Choose free or paid.');if(req.body.previewCount!==undefined&&![2,3].includes(req.body.previewCount))fail(400,'Choose 2 or 3 free previews.');const previewCount=req.body.previewCount??course.previewCount??3;const pricePaise=pricePaiseFrom(req.body,course.pricePaise||0);await courses.updateOne({_id:course._id},{$set:{access:req.body.access,previewCount,pricePaise}});res.json({status:'updated',access:req.body.access,previewCount,pricePaise})})
 app.delete('/api/teacher/courses/:id',auth,teacher,async(req,res)=>{
  const course=await courses.findOne({_id:req.params.id});if(!course)fail(404,'Course not found.')
  if(course.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This course belongs to another teacher.')
  // Owner (or admin) only; UI confirms first. Cascade removes lectures,
  // GridFS files, assignments/submissions, enrollments, feedback and
  // discussions — payments stay for earnings history.
  const deleted=await deleteCourseCascade(db,bucket,course)
  if(!deleted.courses)fail(404,'Course not found.')
  res.json({deleted:true,id:course._id,counts:deleted})
 })
 app.post('/api/admin/enrollments',auth,admin,async(req,res)=>{
  const present=v=>v!==undefined&&v!==null&&v!==''
  if(present(req.body.email)===present(req.body.userId))fail(400,'Provide exactly one of email or student ID.')
  const student=present(req.body.email)?await users.findOne({email:text(req.body.email,'Email',254).toLowerCase()}):null
  if(present(req.body.email)&&!student)fail(404,'Student or course not found.')
  const userId=student?student._id:text(req.body.userId,'Student ID',80),courseId=text(req.body.courseId,'Course ID',80)
  if(!await users.findOne({_id:userId})||!await courses.findOne({_id:courseId}))fail(404,'Student or course not found.')
  await enrollments.updateOne({userId,courseId},{$set:{userId,courseId,grantedBy:req.user._id,createdAt:new Date()}},{upsert:true});res.json({status:'enrolled'})
 })
 const learning=learningService(db);learning.routes(app,auth);doubtRoutes(app,db,auth,teacher,learning);communityRoutes(app,db,auth,teacher,learning,{disableRateLimit:options.disableRateLimit});paymentRoutes(app,db,auth,teacher,admin,options)
 async function owned(req){const lecture=await lectures.findOne({_id:req.params.id});if(!lecture)fail(404,'Lecture not found.');if(lecture.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This lecture belongs to another teacher.');return lecture}
 async function accessible(req){const record=await lectures.findOne({_id:req.params.id,published:{$ne:null}});if(!record?.published)fail(404,'Lecture is not published.');await learning.access(req.user,record);return record.published}
 function draftView(l){return {...l.draft,id:l._id,published:!!l.published}}
 function quizValid(questions,complete=false){if(!Array.isArray(questions)||questions.length>25||(complete&&!questions.length))fail(400,'Use 1–25 questions for publication.');const seen=new Set();for(const q of questions){if(!q||typeof q.question!=='string'||q.question.length>2000||!Array.isArray(q.options)||q.options.length!==4||q.options.some(o=>typeof o!=='string'||o.length>2000)||!Number.isInteger(q.answer)||q.answer<0||q.answer>3)fail(400,'Each question needs four options and a valid answer.');if(complete){const key=q.question.trim().toLowerCase();if(!key||seen.has(key)||q.options.some(o=>!o.trim())||new Set(q.options.map(o=>o.trim().toLowerCase())).size!==4)fail(400,'Complete the quiz with unique questions and four distinct options.');seen.add(key)}}}
 app.get('/api/teacher/lectures',auth,teacher,async(req,res)=>res.json({lectures:(await lectures.find(req.user.role==='admin'?{}:{ownerId:req.user._id}).sort({updatedAt:-1}).toArray()).map(draftView)}))
 app.post('/api/teacher/lectures',auth,teacher,cleanupUploads,upload.fields([{name:'video',maxCount:1},{name:'notesFile',maxCount:1}]),async(req,res)=>{
  let data;try{data=JSON.parse(req.body.lecture)}catch{fail(400,'Send lecture details as JSON in the lecture field.')}if(!data||typeof data!=='object'||Array.isArray(data))fail(400,'Invalid lecture details.')
  const previous=data.id?await lectures.findOne({_id:String(data.id)}):null;if(data.id&&!previous)fail(404,'Draft not found.');if(previous&&previous.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This lecture belongs to another teacher.');if(previous&&data.revision!==previous.draft.revision)fail(409,'This draft changed. Reload before saving.')
  const draft={};for(const [key,max,required] of [['title',120,true],['course',120,true],['subject',100,false],['description',4000,false],['transcript',24000,false],['notes',60000,false]])draft[key]=text(data[key]||'',key,max,required)
  draft.questions=data.questions||[];quizValid(draft.questions)
  if(data.position!==undefined&&(!Number.isInteger(data.position)||data.position<1||data.position>10000))fail(400,'Lecture position must be 1-10000.');draft.position=data.position||previous?.draft.position||1
  const ownerId=previous?.ownerId||req.user._id;let course=data.courseId?await courses.findOne({_id:String(data.courseId),ownerId}):await courses.findOne({ownerId,title:draft.course});if(data.courseId&&!course)fail(403,'Select one of your course folders.');if(!course){course={_id:randomUUID(),ownerId,title:draft.course,access:'paid',previewCount:3,createdAt:new Date()};try{await courses.insertOne(course)}catch(e){if(e.code!==11000)throw e;course=await courses.findOne({ownerId,title:draft.course})}}
  draft.course=course.title;draft.courseId=course._id;if(!previous&&!data.position)draft.position=1+await lectures.countDocuments({'draft.courseId':course._id});draft.revision=(previous?.draft.revision||0)+1;draft.video=previous?.draft.video||null;draft.notesFile=previous?.draft.notesFile||null;const created=[]
  try{
   if(req.files?.video){draft.video=await storeFile(bucket,req.files.video[0],'video',ownerId);created.push(draft.video.id)}
   if(req.files?.notesFile){draft.notesFile=await storeFile(bucket,req.files.notesFile[0],'notes',ownerId);created.push(draft.notesFile.id)}
   draft.videoName=draft.video?.name||'';draft.updatedAt=new Date().toISOString();const id=previous?previous._id:randomUUID()
   if(previous){const update=await lectures.updateOne({_id:id,'draft.revision':data.revision},{$set:{draft,updatedAt:new Date()}});if(!update.modifiedCount)fail(409,'This draft changed during upload. Reload it before saving.')}
   else await lectures.insertOne({_id:id,ownerId,draft,published:null,createdAt:new Date(),updatedAt:new Date()})
   res.json({...draft,id,published:!!previous?.published})
  }catch(e){await Promise.all(created.map(id=>bucket.delete(id).catch(()=>{})));throw e}
 })
 app.post('/api/teacher/lectures/:id/publish',auth,teacher,async(req,res)=>{const record=await owned(req),draft=record.draft;if(req.body.reviewed!==true)fail(400,'Confirm your review before publishing.');if(req.body.revision!==draft.revision)fail(409,'Review the latest draft before publishing.');if(!draft.video||!draft.notes.trim())fail(400,'Add a video and notes before publishing.');quizValid(draft.questions,true);if(!await db.collection('assets.files').findOne({_id:draft.video.id}))fail(400,'The lecture video is missing. Upload it again.');const published={...draft,id:record._id,publishedAt:new Date().toISOString()};const result=await lectures.updateOne({_id:record._id,'draft.revision':draft.revision},{$set:{published}});if(!result.matchedCount)fail(409,'The draft changed. Review it again.');res.json({status:'published',revision:draft.revision})})
 app.post('/api/teacher/lectures/:id/unpublish',auth,teacher,async(req,res)=>{const record=await owned(req);await lectures.updateOne({_id:record._id},{$set:{published:null}});res.json({status:'draft'})})
 app.get('/api/teacher/lectures/:id/video',auth,teacher,async(req,res)=>sendAsset(req,res,db,bucket,(await owned(req)).draft.video?.id))
 app.get('/api/teacher/lectures/:id/notes-file',auth,teacher,async(req,res)=>sendAsset(req,res,db,bucket,(await owned(req)).draft.notesFile?.id,true))
 app.get('/api/student/lectures',auth,async(req,res)=>res.json({lectures:await learning.catalog(req.user)}))
 app.get('/api/student/lectures/:id/video',auth,async(req,res)=>sendAsset(req,res,db,bucket,(await accessible(req)).video?.id))
 app.get('/api/student/lectures/:id/notes-file',auth,async(req,res)=>{const d=await accessible(req);if(d.notesFile&&d.notesFile.type!=='application/pdf')fail(415,'Notes are available as PDF only. Use the Download notes PDF button.');return sendAsset(req,res,db,bucket,d.notesFile?.id,true)})
 // Quiz attempts are capped per user+lecture+revision. A per-key promise
 // chain serialises count+insert+grade in this process so parallel submits
 // cannot race past the cap (single-instance deployment).
 const quizLocks=new Map()
 function withQuizLock(key,fn){const run=(quizLocks.get(key)||Promise.resolve()).then(fn,fn);const tail=run.then(()=>{},()=>{});quizLocks.set(key,tail);tail.then(()=>{if(quizLocks.get(key)===tail)quizLocks.delete(key)});return run}
 app.post('/api/student/lectures/:id/quiz',auth,async(req,res)=>{
  const d=await accessible(req)
  if(req.body.revision!==d.revision)fail(409,'This lecture changed. Refresh before submitting.')
  const answers=req.body.answers
  if(!Array.isArray(answers)||answers.length!==d.questions.length||answers.some(a=>!Number.isInteger(a)||a<0||a>3))fail(400,'Answer each question.')
  const keys=d.questions.map(q=>q.answer),score=answers.filter((a,i)=>a===keys[i]).length
  const result=await withQuizLock(req.user._id+':'+req.params.id+':'+d.revision,async()=>{
   // Someone who already passed this revision may re-submit to view the
   // result/answers; learning.grade's reward ledger is keyed by lecture, so
   // a repeat pass can never pay out twice.
   const alreadyPassed=!!await db.collection('lectureProgress').findOne({userId:req.user._id,lectureId:req.params.id,revision:d.revision,passed:true})
   if(!alreadyPassed&&await db.collection('quizAttempts').countDocuments({userId:req.user._id,lectureId:req.params.id,revision:d.revision})>=8)fail(429,'You have used all 8 attempts for this quiz. Review the lecture and ask your teacher if you need another try.')
   await db.collection('quizAttempts').insertOne({userId:req.user._id,lectureId:req.params.id,revision:d.revision,answers,score,total:keys.length,createdAt:new Date()})
   return learning.grade(req.user,{_id:req.params.id,published:d},score,keys.length)
  })
  res.json({score,total:keys.length,...result,...(result.passed?{answers:keys}:{})})
 })
 const callAI=options.aiRequest||aiRequest
 const aiLimit=options.disableRateLimit?(req,res,next)=>next():rateLimit({windowMs:60000,limit:12,message:{error:'Please wait a minute before requesting more AI help.'}})
 // Warmup/health: pings Flask for real so a sleeping AI service wakes while
 // the user is still choosing a file or typing, not after they click.
 const healthLimit=options.disableRateLimit?(req,res,next)=>next():rateLimit({windowMs:60000,limit:60,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Please wait a minute before checking AI status again.'}})
 // Singleflight + 30s cache (success and failure alike): a burst of warmup
 // pings shares one real Flask probe instead of stampeding a cold instance,
 // and a down AI service is not re-probed on every page mount.
 let healthCache=null
 function cachedAiHealth(){
  if(healthCache&&healthCache.expiresAt>Date.now())return healthCache.promise
  const promise=(async()=>(options.aiHealth||aiHealth)())()
  // In-flight probes never expire (a cold start can take over a minute);
  // the 30s cache window starts when the probe settles.
  const entry={promise,expiresAt:Infinity};healthCache=entry
  const settled=()=>{if(healthCache===entry)entry.expiresAt=Date.now()+30000}
  promise.then(settled,settled)
  return promise
 }
 app.get('/api/ai/health',auth,healthLimit,async(req,res)=>{res.json(await cachedAiHealth())})
 app.post('/api/teacher/resources',auth,teacher,aiLimit,async(req,res)=>{
  const transcript=text(req.body.transcript,'Transcript',24000)
  const result=await callAI('/teacher/resources',{transcript})
  if(typeof result.notes!=='string'||result.notes.length>60000)fail(502,'AI returned invalid notes. Please retry.')
  quizValid(result.questions,result.status!=='partial');res.json(result)
 })

 // Assignment drafts are server-owned so a generated draft survives refresh
 // and is visible in the teacher's recent list, not just React state.
 function assignmentView(a,full=true){const {ownerId,...rest}=a;const view={...rest,id:a._id};if(!full){view.questionCount=(a.questions||[]).length;delete view.questions}return view}
 function assignmentQuestions(value,requiredCount){if(!Array.isArray(value)||value.length>100)fail(400,'Use at most 100 questions.');if(requiredCount&&value.length!==requiredCount)fail(400,'Question count does not match the assignment.');return value.map(q=>{if(!q||typeof q!=='object')fail(400,'Each question needs prompt, solution and rubric text.');return {prompt:text(q.prompt||'','Question prompt',10000,false),solution:text(q.solution||'','Written solution',10000,false),rubric:text(q.rubric||'','Grading rubric',10000,false)}})}
 function assignmentFields(body,base={}){const count=body.count??base.count??20;if(!Number.isInteger(count)||count<20||count>100)fail(400,'Choose 20–100 questions.');const points=body.points??base.points??100;if(!Number.isFinite(Number(points))||Number(points)<0||Number(points)>1000)fail(400,'Reward points must be 0–1000.');const difficulty=body.difficulty||base.difficulty||'mixed',questionType=body.questionType||base.questionType||'mixed';if(!['easy','medium','hard','mixed'].includes(difficulty))fail(400,'Choose a valid difficulty.');if(!['mixed','conceptual','application','numerical','practical'].includes(questionType))fail(400,'Choose a valid question type.');const status=body.status||base.status||'Draft';if(!['Draft','Released'].includes(status))fail(400,'Choose Draft or Released.');return {courseId:text(body.courseId||base.courseId||'web','Course',80,false),title:text(body.title||base.title||'Course final assignment','Assignment title',120),count,points:Number(points),deadline:text(body.deadline??base.deadline??'','Deadline',40,false),brief:text(body.brief??body.teacherPrompt??base.brief??'','Teacher prompt',12000,false),lectureId:text(body.lectureId??base.lectureId??'','Lecture video',80,false),lectureTitle:text(body.lectureTitle??base.lectureTitle??'','Lecture title',160,false),difficulty,questionType,status,source:text(body.source||base.source||'Teacher','Source',60,false),autoGrade:typeof body.autoGrade==='boolean'?body.autoGrade:!!base.autoGrade,reviewed:status==='Released'}}
 async function ownedAssignment(req){const a=await assignmentDrafts.findOne({_id:req.params.id});if(!a)fail(404,'Assignment draft not found.');if(a.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This assignment belongs to another teacher.');return a}
 // One release gate for POST and PUT: a directly-created Released assignment
 // must meet exactly the same bar as a draft released later. `reviewed` in
 // the body is only the teacher's attestation; the stored flag is set by the
 // server (assignmentFields) once this passes, and any later draft save
 // resets it, so it can never be pre-claimed on unreviewed content.
 function validateRelease(body,fields,questions){
  if(fields.status!=='Released')return
  if(body.reviewed!==true)fail(400,'Confirm your review before releasing.')
  if(questions.length!==fields.count||questions.some(q=>!q.prompt.trim()||!q.solution.trim()||!q.rubric.trim()))fail(400,'Complete every question, solution and rubric before releasing.')
  if(!Number.isInteger(fields.points))fail(400,'Reward points must be a whole number from 0 to 1000.')
  const deadline=Date.parse(fields.deadline)
  if(!fields.deadline||!Number.isFinite(deadline)||deadline<=Date.now())fail(400,'Choose a future deadline before releasing.')
 }
 // Legacy catalog slugs the current UI sends instead of a database course id.
 const CATALOG_COURSES=new Set(['web','dsa','python','physics','math','chem','bio'])
 async function validateAssignmentLinks(req,fields){
  let course=null
  if(fields.courseId&&!CATALOG_COURSES.has(fields.courseId)){
   course=await courses.findOne({_id:fields.courseId})
   if(!course)fail(404,'Course not found.')
   if(course.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This course belongs to another teacher.')
  }
  if(fields.lectureId){
   const lecture=await lectures.findOne({_id:fields.lectureId})
   if(!lecture)fail(404,'Lecture video not found.')
   if(lecture.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This lecture belongs to another teacher.')
   const source=lecture.published||lecture.draft
   if(course&&source?.courseId&&source.courseId!==course._id)fail(400,'That lecture does not belong to the selected course.')
   if(source?.title)fields.lectureTitle=source.title.slice(0,160)
  }
 }
 app.get('/api/teacher/assignments',auth,teacher,async(req,res)=>{const list=await assignmentDrafts.find(req.user.role==='admin'?{}:{ownerId:req.user._id}).sort({updatedAt:-1}).limit(50).toArray();const counts=await assignmentSubmissions.aggregate([{$match:{assignmentId:{$in:list.map(a=>a._id)}}},{$group:{_id:'$assignmentId',count:{$sum:1}}}]).toArray();const byId=Object.fromEntries(counts.map(c=>[c._id,c.count]));res.json({assignments:list.map(a=>({...assignmentView(a,false),submissionCount:byId[a._id]||0}))})})
 app.post('/api/teacher/assignments',auth,teacher,async(req,res)=>{
  const fields=assignmentFields(req.body),questions=assignmentQuestions(req.body.questions||[])
  await validateAssignmentLinks(req,fields);validateRelease(req.body,fields,questions)
  const now=new Date(),doc={_id:randomUUID(),ownerId:req.user._id,...fields,questions,createdAt:now,updatedAt:now}
  await assignmentDrafts.insertOne(doc);res.status(201).json({assignment:assignmentView(doc)})
 })
 app.get('/api/teacher/assignments/:id',auth,teacher,async(req,res)=>res.json({assignment:assignmentView(await ownedAssignment(req))}))

 // --- Assignment auto-grading -------------------------------------------
 // Marks are per question out of 10. AI results are a draft for the
 // teacher: students see nothing until the teacher releases grades, the
 // teacher can override any mark/feedback, and an AI failure saves no
 // grade (partial batches keep only the questions that did grade, with
 // status 'partial' so the teacher can retry the rest).
 function gradingSummary(questions,results,extra={}){
  const done=results.filter(Boolean).length
  return {status:done===questions.length?'graded':done?'partial':'ungraded',results,
   total:Math.round(results.reduce((sum,r)=>sum+(r?r.score:0),0)*10)/10,maxTotal:questions.length*10,
   aiAssisted:true,...extra}
 }
 async function gradeSubmission(a,sub){
  const questions=a.questions||[]
  const previous=sub.grading?.results||[]
  const results=questions.map((q,i)=>{
   if(!(sub.answers[i]||'').trim())return {score:0,feedback:'No answer was submitted for this question.',source:'blank'}
   return previous[i]||null
  })
  let provider=sub.grading?.provider||null,error=''
  const pending=questions.map((q,i)=>i).filter(i=>!results[i])
  for(let start=0;start<pending.length;start+=5){
   const batch=pending.slice(start,start+5)
   try{
    const out=await callAI('/internal/assignments/grade',{items:batch.map(i=>({index:i,prompt:questions[i].prompt.slice(0,4000),solution:questions[i].solution.slice(0,4000),rubric:questions[i].rubric.slice(0,2000),answer:(sub.answers[i]||'').slice(0,6000)}))})
    if(!Array.isArray(out.results)||out.results.length!==batch.length)fail(502,'AI grading returned an incomplete result.')
    for(const r of out.results){
     if(!batch.includes(r.index)||!Number.isFinite(r.score)||r.score<0||r.score>10||typeof r.feedback!=='string'||!r.feedback.trim())fail(502,'AI grading returned an invalid result.')
     results[r.index]={score:Math.round(r.score*10)/10,feedback:r.feedback.trim().slice(0,1200),source:'ai'}
    }
    provider=out.provider||provider
   }catch(e){error=e.message||'AI grading failed.';break}
  }
  const grading=gradingSummary(questions,results,{provider,error,gradedAt:new Date(),
   releasedAt:sub.grading?.releasedAt&&results.every(Boolean)?sub.grading.releasedAt:null})
  await assignmentSubmissions.updateOne({_id:sub._id,submittedAt:sub.submittedAt},{$set:{grading}})
  return grading
 }
 // Student assignments: released only, solutions/rubrics never leave server.
 async function studentAssignmentView(a,userId,full=false){
  const [course,owner,mine]=await Promise.all([courses.findOne({_id:a.courseId}),users.findOne({_id:a.ownerId}),assignmentSubmissions.findOne({assignmentId:a._id,studentId:userId})])
  const view={id:a._id,title:a.title,courseId:a.courseId,courseTitle:course?.title||'',lectureId:a.lectureId,lectureTitle:a.lectureTitle,teacherName:owner?.full_name||'',deadline:a.deadline,points:a.points,questionCount:(a.questions||[]).length,mySubmission:mine?{answers:mine.answers,submittedAt:mine.submittedAt,grade:mine.grading?.releasedAt?{results:mine.grading.results,total:mine.grading.total,maxTotal:mine.grading.maxTotal,releasedAt:mine.grading.releasedAt,aiAssisted:mine.grading.aiAssisted!==false,label:'AI-assisted grading, reviewed by your teacher'}:null}:null}
  if(full)view.questions=(a.questions||[]).map(q=>({prompt:q.prompt}))
  return view
 }
 async function releasedAssignment(req){const a=await assignmentDrafts.findOne({_id:req.params.id});if(!a||a.status!=='Released')fail(404,'Assignment not found.');return a}
 app.get('/api/student/assignments',auth,async(req,res)=>{const list=await assignmentDrafts.find({status:'Released'}).sort({updatedAt:-1}).limit(100).toArray();res.json({assignments:await Promise.all(list.map(a=>studentAssignmentView(a,req.user._id)))})})
 app.get('/api/student/assignments/:id',auth,async(req,res)=>res.json({assignment:await studentAssignmentView(await releasedAssignment(req),req.user._id,true)}))
 app.post('/api/student/assignments/:id/submit',auth,async(req,res)=>{
  const a=await releasedAssignment(req)
  if(!Array.isArray(req.body.answers)||req.body.answers.length!==(a.questions||[]).length)fail(400,'Answer each question (blank answers are allowed, but send one entry per question).')
  const answers=req.body.answers.map((v,i)=>text(typeof v==='string'?v:'','Answer '+(i+1),10000,false))
  if(!answers.some(v=>v.trim()))fail(400,'Write at least one answer before submitting.')
  const now=new Date()
  // New answers invalidate any earlier grade (even a released one).
  await assignmentSubmissions.updateOne({assignmentId:a._id,studentId:req.user._id},{$set:{assignmentId:a._id,studentId:req.user._id,answers,submittedAt:now,grading:null}, $setOnInsert:{_id:randomUUID(),createdAt:now}},{upsert:true})
  if(a.autoGrade){
   const sub=await assignmentSubmissions.findOne({assignmentId:a._id,studentId:req.user._id})
   // Fire-and-forget: submission must succeed even if AI is down; the
   // teacher sees status partial/ungraded and can retry. Grades stay
   // hidden from the student until the teacher releases them.
   gradeSubmission(a,sub).catch(()=>{})
  }
  res.json({submission:{answers,submittedAt:now,grade:null},autoGrading:!!a.autoGrade})
 })
 app.get('/api/teacher/assignments/:id/submissions',auth,teacher,async(req,res)=>{
  const a=await ownedAssignment(req)
  const subs=await assignmentSubmissions.find({assignmentId:a._id}).sort({submittedAt:-1}).limit(200).toArray()
  const students=await users.find({_id:{$in:subs.map(x=>x.studentId)}}).toArray()
  const byId=Object.fromEntries(students.map(u=>[u._id,u]))
  res.json({submissions:subs.map(x=>({id:x._id,studentName:byId[x.studentId]?.full_name||'Student',studentEmail:byId[x.studentId]?.email||'',answers:x.answers,submittedAt:x.submittedAt,grading:x.grading||null})),autoGrade:!!a.autoGrade,questions:(a.questions||[]).map(q=>({prompt:q.prompt}))})
 })

 app.post('/api/teacher/assignments/:id/auto-grade',auth,teacher,async(req,res)=>{
  const a=await ownedAssignment(req)
  if(typeof req.body.enabled!=='boolean')fail(400,'Choose whether auto-grading on submit is on or off.')
  await assignmentDrafts.updateOne({_id:a._id},{$set:{autoGrade:req.body.enabled}})
  res.json({autoGrade:req.body.enabled})
 })
 app.post('/api/teacher/assignments/:id/grade',auth,teacher,aiLimit,async(req,res)=>{
  const a=await ownedAssignment(req)
  const query={assignmentId:a._id};if(req.body.submissionId)query._id=text(req.body.submissionId,'Submission',80)
  const subs=await assignmentSubmissions.find(query).sort({submittedAt:-1}).limit(50).toArray()
  if(req.body.submissionId&&!subs.length)fail(404,'Submission not found.')
  const summary={graded:0,partial:0,failed:0,skipped:0}
  for(const sub of subs){
   if(sub.grading?.status==='graded'||sub.grading?.releasedAt){summary.skipped++;continue}
   const grading=await gradeSubmission(a,sub)
   if(grading.status==='graded')summary.graded++
   else if(grading.status==='partial')summary.partial++
   else summary.failed++
  }
  res.json({summary,submissions:subs.length})
 })
 app.put('/api/teacher/assignments/:id/submissions/:submissionId/grade',auth,teacher,async(req,res)=>{
  const a=await ownedAssignment(req)
  const sub=await assignmentSubmissions.findOne({_id:req.params.submissionId,assignmentId:a._id})
  if(!sub)fail(404,'Submission not found.')
  const questions=a.questions||[]
  if(!Array.isArray(req.body.results)||req.body.results.length!==questions.length)fail(400,'Send one mark and feedback entry per question.')
  const results=req.body.results.map((r,i)=>{
   if(!r||!Number.isFinite(Number(r.score))||Number(r.score)<0||Number(r.score)>10)fail(400,'Marks must be between 0 and 10 for question '+(i+1)+'.')
   return {score:Math.round(Number(r.score)*10)/10,feedback:text(r.feedback||'','Feedback',1200,false),source:'teacher'}
  })
  const grading=gradingSummary(questions,results,{provider:sub.grading?.provider||null,error:'',gradedAt:sub.grading?.gradedAt||new Date(),overriddenAt:new Date(),releasedAt:sub.grading?.releasedAt||null})
  await assignmentSubmissions.updateOne({_id:sub._id},{$set:{grading}})
  res.json({grading})
 })
 app.post('/api/teacher/assignments/:id/release-grades',auth,teacher,async(req,res)=>{
  const a=await ownedAssignment(req)
  const released=req.body.released!==false
  const query={assignmentId:a._id};if(req.body.submissionId)query._id=text(req.body.submissionId,'Submission',80)
  const subs=await assignmentSubmissions.find(query).limit(200).toArray()
  if(req.body.submissionId&&!subs.length)fail(404,'Submission not found.')
  let changed=0,notReady=0
  for(const sub of subs){
   if(released&&sub.grading?.status!=='graded'){notReady++;continue}
   if(!sub.grading||(!released&&!sub.grading.releasedAt))continue
   await assignmentSubmissions.updateOne({_id:sub._id},{$set:{'grading.releasedAt':released?new Date():null,'grading.status':released?'released':'graded'}})
   changed++
  }
  res.json({released,changed,notReady})
 })
 app.delete('/api/teacher/assignments/:id',auth,teacher,async(req,res)=>{
  const existing=await ownedAssignment(req)
  // Owner (or admin) may delete own assignment, draft or released; the UI
  // confirms first. Released content stays immutable via PUT, deletion is
  // the explicit way to retire it.
  const result=await assignmentDrafts.deleteOne({_id:existing._id});await assignmentSubmissions.deleteMany({assignmentId:existing._id})
  if(!result.deletedCount)fail(404,'Assignment draft not found.')
  res.json({deleted:true,id:existing._id})
 })
 app.put('/api/teacher/assignments/:id',auth,teacher,async(req,res)=>{
  const existing=await ownedAssignment(req)
  // Released assignments are immutable, including a PUT that keeps the
  // status 'Released' while changing the content underneath it.
  if(existing.status==='Released')fail(409,'Released assignments cannot be changed. Create a new draft.')
  const fields=assignmentFields(req.body,existing),questions=assignmentQuestions(req.body.questions??existing.questions)
  await validateAssignmentLinks(req,fields);validateRelease(req.body,fields,questions)
  const doc={...existing,...fields,questions,updatedAt:new Date()}
  const result=await assignmentDrafts.updateOne({_id:existing._id,status:{$ne:'Released'}},{$set:doc})
  if(!result.matchedCount)fail(409,'Released assignments cannot be changed. Create a new draft.')
  res.json({assignment:assignmentView(doc)})
 })
 app.post('/api/teacher/assignments/generate',auth,teacher,aiLimit,async(req,res)=>{
  const count=req.body.count
  if(!Number.isInteger(count)||count<20||count>100)fail(400,'Choose 20–100 questions.')
  const lectureId=text(req.body.lectureId||'','Lecture video',80,false)
  if(!lectureId)fail(400,'Select one of your lecture videos first. The assignment is created from that lecture.')
  const record=await lectures.findOne({_id:lectureId})
  if(!record)fail(404,'Lecture video not found. Reload your lecture list.')
  if(record.ownerId!==req.user._id&&req.user.role!=='admin')fail(403,'This lecture belongs to another teacher.')
  const source=record.published||record.draft
  const transcript=(source.transcript||'').trim(),notes=(source.notes||'').trim()
  if(!transcript&&!notes)fail(400,'This lecture has no transcript or notes yet. Open Lectures, transcribe the video (or add notes), save it, then generate the assignment.')
  const teacherPrompt=text(req.body.teacherPrompt||req.body.requirements||'','Teacher prompt',12000,false)
  const difficulty=req.body.difficulty||'mixed',questionType=req.body.questionType||'mixed'
  if(!['easy','medium','hard','mixed'].includes(difficulty))fail(400,'Choose a valid difficulty.')
  if(!['mixed','conceptual','application','numerical','practical'].includes(questionType))fail(400,'Choose a valid question type.')
  const title=text(req.body.title||(source.title+' assignment').slice(0,120),'Assignment title',120)
  const fields=assignmentFields({...req.body,title,lectureId,lectureTitle:source.title,brief:teacherPrompt,difficulty,questionType,status:'Draft',source:'AI draft'})
  await validateAssignmentLinks(req,fields)
  const result=await callAI('/internal/assignments/generate',{title,teacherPrompt,count,difficulty,questionType,lecture:{title:source.title,course:source.course,transcript:transcript.slice(0,24000),notes:notes.slice(0,8000)}})
  if(!Array.isArray(result.questions)||result.questions.length!==count||result.questions.some(q=>!q||['prompt','solution','rubric'].some(k=>typeof q[k]!=='string'||!q[k].trim())))fail(502,'AI returned an incomplete assignment draft. Please retry with fewer questions.')
  const now=new Date(),doc={_id:randomUUID(),ownerId:req.user._id,...fields,questions:assignmentQuestions(result.questions,count),generatedAt:now,createdAt:now,updatedAt:now}
  await assignmentDrafts.insertOne(doc)
  res.json({...result,lectureId,lectureTitle:source.title,assignment:assignmentView(doc)})
 })
 app.post('/api/teacher/transcribe',auth,teacher,aiLimit,cleanupUploads,upload.single('video'),async(req,res)=>{
  if(!req.file)fail(400,'Choose a lecture video.')
  // Forward small extracted speech audio instead of the raw video: one big
  // upload (browser to here) instead of three, and under Groq's 25 MB cap.
  const audio=await extractAudio(req.file.path).catch(()=>null)
  try{
   if(!audio&&req.file.size>GROQ_FREE_LIMIT)fail(400,'This video is over 25 MB and audio extraction is unavailable on the server. Use a shorter or compressed clip, or paste a transcript.')
   const form=new FormData();form.append('video',await openAsBlob(audio?audio.path:req.file.path),audio?audio.name:req.file.originalname)
   res.json(await callAI('/teacher/transcribe',form))
  }finally{if(audio)await audio.cleanup()}
 })
 app.post('/api/student/general-chat',auth,aiLimit,async(req,res)=>{
  const question=text(req.body.question,'Question',2000)
  const history=chatHistory(req.body.history)
  const result=await callAI('/internal/general-chat',{question,...(history?{history}:{})})
  if(typeof result.answer!=='string'||!result.answer.trim()||result.answer.length>6000)fail(502,'AI returned an invalid answer. Please retry.')
  res.json({answer:result.answer,status:'general',scope:'general',sources:[],provider:result.provider,disclaimer:result.disclaimer||'General answer — not from this lecture or your course. Check important facts with your teacher.'})
 })
 const photoUpload=multer({dest:temp,limits:{fileSize:5*1024*1024,files:1,fields:6,fieldSize:600000}})
 for(const operation of ['chat','photo-chat','image-question']){
  app.post('/api/student/lectures/:id/'+operation,auth,aiLimit,async(req,res,next)=>{await accessible(req);next()},cleanupUploads,...(operation==='chat'?[]:[photoUpload.single('image')]),async(req,res)=>{
   const lecture=await accessible(req)
   if(String(req.body.revision)!==String(lecture.revision))fail(409,'This lecture changed. Refresh before asking again.')
   const question=text(req.body.question||'','Question',2000,operation==='chat')
   // Only server-owned published context is sent; never browser sources or quiz keys.
   const context={id:req.params.id,title:lecture.title||'',course:lecture.course||'',transcript:lecture.transcript||'',notes:lecture.notes||''}
   const history=chatHistory(req.body.history)
   // For text chat, also send other unlocked lectures in the same course so
   // a question this lecture does not cover can be answered from them,
   // cited by lecture name, instead of a dead-end refusal.
   let courseLectures=[]
   if(operation!=='image-question'){const record=await lectures.findOne({_id:req.params.id,published:{$ne:null}});if(record)courseLectures=await learning.courseLectures(req.user,record)}
   const body=operation==='chat'?{question,lecture:context,course_lectures:courseLectures,...(history?{history}:{})}:await imageForm(req.file,question,context)
   if(operation==='photo-chat')body.append('course_lectures',JSON.stringify(courseLectures))
   if(operation!=='chat'&&history)body.append('history',JSON.stringify(history))
   const result=await callAI('/internal/lecture/'+operation,body)
   const current=await accessible(req)
   if(current.revision!==lecture.revision)fail(409,'This lecture changed while answering. Refresh and ask again.')
   res.json({...result,lecture_id:req.params.id,revision:lecture.revision})
  })
 }
 app.use((req,res)=>res.status(404).json({error:'Endpoint not found.'}))
 app.use((error,req,res,next)=>{
  if(res.headersSent)return next(error)
  let status=error.status||500,message=error.message
  if(error.type==='entity.parse.failed'||(error instanceof SyntaxError&&error.status===400)){status=400;message='Malformed JSON in request body.'}
  else if(error.type==='entity.too.large'){status=413;message='Request body is too large.'}
  else if(error.code===11000){status=409;message='An account or course with those details already exists.'}
  else if(error instanceof multer.MulterError){status=400;message=error.code==='LIMIT_FILE_SIZE'?'Video must be under 100 MB.':'Invalid upload. Send one video and one notes file.'}
  // Full stack stays server-side for diagnosis; clients only ever see the
  // curated message (or the generic 5xx one).
  if(status>=500)console.error(error.stack||error)
  res.status(status).json({error:status===503?message:status>=500?'The backend could not complete the request. Please retry.':message})
 })
 return app
}

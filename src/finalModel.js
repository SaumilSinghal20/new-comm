export const FINAL_KEY = 'ap_course_final_v1'
export const COURSES = [
  ['web','Build for the web. From zero.'],['dsa','Think clearly. Solve confidently.'],['python','A little Python. Endless possibilities.'],
  ['physics','Physics, from first principles.'],['math','Make every problem solvable.'],['chem','A little chemistry. A lot of clarity.'],['bio','Discover the science of life.'],
]
export const REWARDS = [
  {id:'stickers',name:'Creator sticker pack',cost:150,kind:'Goodie',icon:'✳',description:'A little personality for your laptop. Demo redemption; no delivery.'},
  {id:'discount',name:'10% off your next course',cost:300,kind:'Course discount',icon:'↗',description:'Preview voucher, capped at ₹200. Not valid at a real checkout.'},
  {id:'notebook',name:'Next chapter notebook',cost:500,kind:'Goodie',icon:'▤',description:'Room for your next big idea. Demo redemption; no delivery.'},
]
export const initialFinalState = () => ({assignments:[],submissions:[],ledger:[],redemptions:[],referrals:[]})
export const completedCourse = (completed,id) => [0,1,2,3].every(i=>completed.includes(id+'-'+i))
export const walletBalance = (state,user,quizPoints=0) => quizPoints + state.ledger.filter(e=>e.user===user).reduce((sum,e)=>sum+e.amount,0)
export function validateAssignment(a) {
  if(!a.title.trim()||!COURSES.some(([id])=>id===a.courseId)) return 'Add a title and select a course.'
  if(!Number.isFinite(Date.parse(a.deadline))) return 'Set a valid deadline.'
  if(!Number.isInteger(a.count)||a.count<20||a.count>100||a.questions.length!==a.count) return 'Choose 20–100 questions and prepare every question.'
  if(a.questions.some(q=>!q.prompt?.trim()||!q.solution?.trim()||!q.rubric?.trim())) return 'Every question needs a prompt, written solution, and grading rubric.'
  if(!Number.isInteger(a.points)||a.points<0||a.points>1000) return 'Reward points must be a whole number from 0 to 1000.'
  if(!a.reviewed) return 'Review the assignment and solutions before releasing it.'
  return ''
}
export function submitFinal(state,{assignmentId,user,answers,completed,now,id}) {
  const assignment=state.assignments.find(a=>a.id===assignmentId&&a.status==='Released')
  if(!assignment) throw new Error('This assignment is not available.')
  if(!completedCourse(completed,assignment.courseId)) throw new Error('Complete all four lecture quizzes first.')
  if(state.submissions.some(s=>s.assignmentId===assignmentId&&s.user===user)) throw new Error('This assignment has already been submitted.')
  if(answers.length!==assignment.questions.length||answers.some(a=>typeof a!=='string'||!a.trim()||a.length>5000)) throw new Error('Answer every question before submitting (up to 5,000 characters each).')
  const onTime=Date.parse(now)<=Date.parse(assignment.deadline)
  const submission={id,assignmentId,user,answers:answers.map(a=>a.trim()),submittedAt:now,onTime,points:onTime?assignment.points:0,grading:null}
  return {...state,submissions:[...state.submissions,submission],ledger:onTime&&assignment.points?[...state.ledger,{id:'assignment:'+id,user,amount:assignment.points,label:'On-time assignment: '+assignment.title,date:now}]:state.ledger}
}
export function redeemReward(state,{user,itemId,quizPoints,now,id}) {
  const item=REWARDS.find(i=>i.id===itemId)
  if(!item) throw new Error('Reward not found.')
  if(state.redemptions.some(r=>r.user===user&&r.itemId===itemId)) throw new Error('This preview reward has already been redeemed.')
  if(walletBalance(state,user,quizPoints)<item.cost) throw new Error('You need more points for this reward.')
  const redemption={id,user,itemId,name:item.name,date:now,code:item.kind==='Course discount'?'DEMO-'+id.slice(0,8).toUpperCase():null}
  return {...state,redemptions:[...state.redemptions,redemption],ledger:[...state.ledger,{id:'redeem:'+id,user,amount:-item.cost,label:'Preview redemption: '+item.name,date:now}]}
}
export function previewReferral(state,{user,now,id}) {
  if(state.referrals.some(r=>r.user===user)) throw new Error('Your sample referral reward has already been claimed.')
  return {...state,referrals:[...state.referrals,{id,user,date:now}],ledger:[...state.ledger,{id:'referral:'+id,user,amount:50,label:'Simulated verified referral',date:now}]}
}

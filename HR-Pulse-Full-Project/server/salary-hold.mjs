// Payroll Management › Salary Hold (owner, 1 Dec 2026, from his payroll deck steps 9 and 10): the named RHR hold the
// exceptions of the saved salary sheet and pass the rest; only the named Directors release a hold (OTP on the
// CALIBER HR bot, or a tap on ✅ Release there) and approve the sheet.
//
// The sheet, the holds and the approval live in Pulse-II (caliber-mis server/routes/salary-approval.mjs), the same ones
// Salary Processing › Review and approval uses, so the bank file never pays a held salary. This server calls Pulse-II's
// /api/integrations/hr/salary-hold/* with the key both servers share (MIS_SYNC_KEY here, HR_SYNC_KEY there) and the
// signed-in Pulse login. The release OTP comes back to this server only, and goes out on the CALIBER HR bot.
//
//  GET  /api/salary-hold/sheets?month=            the saved sheets of the month, every location
//  GET  /api/salary-hold/review?site=&month=&scheme=
//  POST /api/salary-hold/hold | unhold | pass | approve | otp | otp-verify
// A timer reads Pulse-II's feed (events) every minute and tells the six people on the CALIBER HR bot.
import {queueTelegram} from './telegram.mjs';
import {designationOf} from './employee-designation.mjs';

export const SALARY_HOLD_RHR=Object.freeze(['vinodpinjarkar','viratsingh','rohitkarade']);
export const SALARY_HOLD_DIRECTORS=Object.freeze(['mohitchadda','manishchadda','rahulchadda']);
export const SALARY_HOLD_PEOPLE=Object.freeze([...SALARY_HOLD_RHR,...SALARY_HOLD_DIRECTORS]);
const MIS_ORIGIN='https://pulse-ll.cmll.in';
export const SALARY_HOLD_URL='https://hrpulse.cmll.in/?payrollMenu=Salary%20Hold#Payroll%20Management';
const lower=value=>String(value||'').trim().toLowerCase();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
/** 'RHR', 'Director' or '' for a Pulse login. */
export const salaryHoldRole=actor=>SALARY_HOLD_RHR.includes(lower(actor))?'RHR':SALARY_HOLD_DIRECTORS.includes(lower(actor))?'Director':'';
export const rupees=value=>'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const openButton={text:'Open Salary Hold',url:SALARY_HOLD_URL};
/** The buttons under one held salary: release or keep, by its Pulse-II hold id. */
export const holdButtons=holdId=>({inline_keyboard:[[{text:'✅ Release',callback_data:`sh:r:${holdId}`},{text:'⏸ Keep on hold',callback_data:`sh:k:${holdId}`}],[openButton]]});
export const openMarkup=()=>({inline_keyboard:[[openButton]]});
export function parseSalaryHoldTap(data){const m=String(data||'').match(/^sh:(r|k):(\d{1,15})$/);return m?{release:m[1]==='r',holdId:Number(m[2])}:null;}
const place=e=>`${e.site} · ${e.monthLabel||e.month}${e.scheme?' · '+e.scheme:''} · ${e.calcNo}`;

// ---- The Telegram texts (plain text, CALIBER HR bot) ----
export function savedText(save){
 return ['📋 SALARY SHEET READY FOR RHR REVIEW',place(save),`Saved by Office HR: ${save.by}`,`${save.employees} employees · To pay ${rupees(save.toPay)}`,'',
  'Open Payroll Management › Salary Hold, hold only the exceptions with a remark, then Save and pass.'].join('\n');
}
export function passedText(step){
 const d=step.details||{};
 return ['📋 SALARY SHEET PASSED BY RHR',place(step),`Reviewed by ${step.by}`,`Passing ${d.passing??'-'} · ${rupees(d.passAmount)}`,`On hold ${d.onHold??(step.holds||[]).length} · ${rupees(d.holdAmount)}`,'',
  (step.holds||[]).length?'Each held salary follows with ✅ Release / ⏸ Keep on hold. Then approve the sheet in Salary Hold.':'Nothing is on hold. Approve the sheet in Salary Hold.'].join('\n');
}
export function heldDecisionText(step,hold){
 return ['⏸ SALARY ON HOLD – DECIDE',`${hold.name} (${hold.employeeId})`,...(hold.designation?[`Designation: ${hold.designation}`]:[]),place(step),`To pay ${rupees(hold.toPay)}`,`Hold remark: ${hold.remark}`,`Held by ${hold.by} (${hold.role})`].join('\n');
}
export function otpText({delivery,otp,requestedBy}){
 return ['🔓 RELEASE A HELD SALARY',`${requestedBy} asks to release the salary of ${delivery.name} (${delivery.employeeId})`,...(delivery.designation?[`Designation: ${delivery.designation}`]:[]),place(delivery),`To pay ${rupees(delivery.toPay)}`,
  `Hold remark: ${delivery.remark}${delivery.heldBy?' (held by '+delivery.heldBy+')':''}`,'',`OTP: ${otp}`,'Valid for 10 minutes, one use. Give it only if this salary should be paid, or tap ✅ Release.'].join('\n');
}
/** The text for one step of Pulse-II's trail, and who is told; null when nobody is. */
export function stepNotice(step){
 const d=step.details||{},all=[...SALARY_HOLD_PEOPLE];
 const not=login=>list=>list.filter(x=>x!==lower(login));
 if(step.action==='held'&&step.role==='Director')return {to:[...SALARY_HOLD_RHR],text:['⏸ SALARY HELD BY A DIRECTOR',`${step.name} (${step.employeeId})`,...(step.designation?[`Designation: ${step.designation}`]:[]),place(step),`To pay ${rupees(d.toPay)}`,`Remark: ${step.remark}`,`Held by ${step.by}`].join('\n')};
 if(step.action==='released'||step.action==='ledger-released'){
  const how=d.via?`tap on ${d.via}`:step.action==='ledger-released'?'OTP, from the hold salary ledger':"Director's OTP";
  return {to:all,text:['✅ HELD SALARY RELEASED',`${step.name} (${step.employeeId})`,...(step.designation?[`Designation: ${step.designation}`]:[]),place(step),...(d.toPay?[`To pay ${rupees(d.toPay)}`]:[]),`Was held for: ${step.remark}${d.heldBy?' (by '+d.heldBy+')':''}`,
   `Released by ${step.by} · ${how}`].join('\n')};
 }
 if(step.action==='approved')return {to:all,text:['🟢 SALARY SHEET APPROVED',place(step),`Approved by ${step.by}`,`For payment ${d.passing??'-'} · ${rupees(d.passAmount)}`,`Still on hold ${d.onHold??0} · ${rupees(d.holdAmount)} (hold salary ledger)`,
  ...(d.autoHeld?[`${d.autoHeld} held by the system: no bank details`]:[])].join('\n')};
 if(step.action==='sent-back')return {to:not(step.byLogin)(all),text:['↩️ SALARY SHEET SENT BACK',place(step),`Sent back to ${d.to||'Office HR'} by ${step.by} (${step.role})`,`Remark: ${step.remark}`].join('\n')};
 if(step.action==='reopened')return {to:[...SALARY_HOLD_DIRECTORS],text:['🔓 APPROVED SALARY SHEET OPENED AGAIN',place(step),`Reason: ${step.remark}`,'It waits for the Directors\' approval again.'].join('\n')};
 return null;
}

export function createSalaryHold(pool,{request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN,queue=queueTelegram,log=console.error}={}){
 async function mis(method,path,{user=null,query=null,body=undefined,timeoutMs=20000}={}){
  const secret=key();
  if(!secret)throw fail('Salary Hold is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
  const url=new URL('/api/integrations/hr/salary-hold/'+path,origin);
  if(query)for(const [k,v] of Object.entries(query))if(v!=null&&v!=='')url.searchParams.set(k,String(v));
  const headers={'X-HR-Pulse-Key':secret,Accept:'application/json',...(user?{'X-HR-Pulse-Login':user.login,'X-HR-Pulse-Name':encodeURIComponent(user.name)}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})};
  let response;
  try{response=await request(url,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});}
  catch{throw fail('Pulse-II could not be reached. Try again in a minute.',503);}
  const result=await response.json().catch(()=>null);
  if(!response.ok){
   const status=response.status===401?503:response.status>=500?502:response.status;
   throw fail(response.status===401?'Salary Hold is not connected to Pulse-II (the shared key does not match).':result?.error||`Pulse-II answered ${response.status}.`,status);
  }
  return result;
 }
 const userOf=profile=>{
  const login=lower(profile?.actor);
  if(!salaryHoldRole(login))throw fail('Salary Hold is only for the RHR (vinodpinjarkar, viratsingh, rohitkarade) and the Directors (mohitchadda, manishchadda, rahulchadda).',403);
  return {login,name:String(profile.name||login).trim().slice(0,80)||login};
 };
 const sheetBody=input=>({site:String(input?.site||''),month:String(input?.month||''),scheme:String(input?.scheme||''),calcNo:String(input?.calcNo||'')});

 async function salaryHoldApi(profile,route,method,params,input){
  const user=userOf(profile),role=salaryHoldRole(user.login);
  if(method==='GET'&&route==='sheets')return {...await mis('GET','sheets',{user,query:{month:params.get('month')}}),role};
  if(method==='GET'&&route==='review')return {...await mis('GET','review',{user,query:{site:params.get('site'),month:params.get('month'),scheme:params.get('scheme')}}),hrRole:role};
  if(method!=='POST')throw fail('Method not allowed',405);
  if(route==='hold')return mis('POST','hold',{user,body:{...sheetBody(input),number:String(input?.number||''),remark:String(input?.remark||'').slice(0,300)}});
  if(route==='unhold')return mis('POST','unhold',{user,body:{...sheetBody(input),number:String(input?.number||'')}});
  if(route==='pass'){if(role!=='RHR')throw fail('Only the RHR saves and passes the sheet.',403);return mis('POST','pass',{user,body:sheetBody(input)});}
  if(route==='approve'){if(role!=='Director')throw fail('Only a Director approves the sheet.',403);return mis('POST','approve',{user,body:sheetBody(input)});}
  if(route==='otp'){
   if(role!=='Director')throw fail('Only a Director releases a held salary.',403);
   const answer=await mis('POST','otp',{user,body:{...sheetBody(input),number:String(input?.number||'')}});
   const directors=(answer.directors||[]).map(lower).filter(login=>SALARY_HOLD_DIRECTORS.includes(login));
   if(!answer.otp||!answer.delivery||!directors.length)throw fail('Pulse-II did not give an OTP to send. Try again.',502);
   const db=await pool.connect();
   try{answer.delivery.designation=await designationOf(db,{code:answer.delivery.employeeId});await queue(db,`salary-hold-otp:${answer.request?.id}`,directors,otpText({delivery:answer.delivery,otp:answer.otp,requestedBy:user.name}),'mt',answer.delivery.holdId?holdButtons(answer.delivery.holdId):openMarkup());}
   finally{db.release();}
   // The OTP itself never goes to the browser.
   return {request:answer.request,sentTo:directors};
  }
  // Cancel a waiting release OTP: Pulse-II stops it at once; the salary stays on hold (owner, 7 Dec 2026).
  if(route==='otp-cancel')return mis('POST','otp/cancel',{user,body:{id:String(input?.id||'')}});
  if(route==='otp-verify')return mis('POST','otp/verify',{user,body:{id:String(input?.id||''),otp:String(input?.otp||'').replace(/\D/g,'').slice(0,6)}});
  throw fail('Not found',404);
 }

 // A tap on the CALIBER HR bot under a held salary. actor: the HR login linked to that Telegram account (already checked).
 async function salaryHoldTap(actor,data,name=''){
  const tap=parseSalaryHoldTap(data);
  if(!tap)return {text:'Unknown action',done:false};
  const login=lower(actor);
  if(salaryHoldRole(login)!=='Director')return {text:'Only the Directors (mohitchadda, manishchadda, rahulchadda) can release a held salary.',done:false};
  if(!tap.release)return {text:'Kept on hold. It stays held until a Director releases it.',done:true};
  try{
   const result=await mis('POST','release',{user:{login,name:String(name||login).slice(0,80)},body:{holdId:tap.holdId}});
   return {text:`Released ✅ ${result.name} · ${rupees(result.toPay)}`,done:true};
  }catch(error){
   // Already released, approved or not passed yet: the buttons are spent either way, except when Pulse-II was not reached.
   return {text:String(error.message||'Could not release').slice(0,190),done:error.status!==503&&error.status!==502};
  }
 }

 // ---- The feed: what happened in Pulse-II since the last read, told on the CALIBER HR bot ----
 async function pollSalaryHold(){
  if(!key())return {told:0};
  // Pulse-II is read with no lock held; the cursor is then taken under a lock and must still be the one read with,
  // so two servers never tell the same steps (the outbox's event key stops a repeat too).
  let cursor,feed;
  try{
   await pool.query('INSERT INTO hr_salary_hold_feed(id) VALUES(1) ON CONFLICT DO NOTHING');
   cursor=(await pool.query('SELECT trail_after,run_after FROM hr_salary_hold_feed WHERE id=1')).rows[0]||{};
   feed=await mis('GET','events',{query:{trailAfter:cursor.trail_after||'',runAfter:cursor.run_after||''},timeoutMs:15000});
  }catch(error){if(error.status!==503)log('Salary Hold feed failed:',error?.message);return {told:0,error:error?.message};}
  const db=await pool.connect();
  try{
   /* Pulse-II sends no designation: it is read here, before the transaction. */
   for(const step of feed.steps||[])for(const person of [step,...step.holds||[]])if(person.employeeId)person.designation=await designationOf(db,{code:person.employeeId});
   await db.query('BEGIN');
   const now=(await db.query('SELECT trail_after,run_after FROM hr_salary_hold_feed WHERE id=1 FOR UPDATE')).rows[0]||{};
   if((now.trail_after||'')!==(cursor.trail_after||'')||(now.run_after||'')!==(cursor.run_after||'')){await db.query('ROLLBACK');return {told:0};}
   let told=0;
   const tell=async(eventKey,to,text,markup)=>{if(!to.length)return;await queue(db,eventKey,to,text,'mt',markup||openMarkup());told++;};
   for(const save of feed.saves||[])await tell(`salary-hold:save:${save.id}`,[...SALARY_HOLD_RHR],savedText(save));
   for(const step of feed.steps||[]){
    if(step.action==='rhr-passed'){
     await tell(`salary-hold:step:${step.id}`,[...SALARY_HOLD_DIRECTORS],passedText(step));
     for(const hold of step.holds||[])await tell(`salary-hold:decide:${step.id}:${hold.holdId}`,[...SALARY_HOLD_DIRECTORS],heldDecisionText(step,hold),holdButtons(hold.holdId));
     continue;
    }
    const notice=stepNotice(step);
    if(notice)await tell(`salary-hold:step:${step.id}`,notice.to,notice.text);
   }
   await db.query('UPDATE hr_salary_hold_feed SET trail_after=$1,run_after=$2,updated_at=now() WHERE id=1',[String(feed.trailAfter||''),String(feed.runAfter||'')]);
   await db.query('COMMIT');
   return {told};
  }catch(error){await db.query('ROLLBACK').catch(()=>{});log('Salary Hold feed failed:',error?.message);return {told:0,error:error?.message};}
  finally{db.release();}
 }
 return {salaryHoldApi,salaryHoldTap,pollSalaryHold};
}

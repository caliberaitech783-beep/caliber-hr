/* Payroll Management › Salary Processing and Other Income & Deductions (owner, 12 Dec 2026: "i want that fully fledged
   in HR only ... without changing any data and the database"). Both are HR Pulse's own pages now, not Pulse-II's pages
   in a frame. The salary is still worked out, saved, approved and paid in Pulse-II, in the same tables: this server
   passes each request of the pages on to Pulse-II's own salary routes, with the shared key (MIS_SYNC_KEY) and the
   login of the person working. Pulse-II runs it as that person's own Pulse-II sign-in, so nobody does more from here
   than there (Office HR prepares, RHR reviews, the Director approves, Finance exports; the OTPs are unchanged). */
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const BASE='/api/integrations/hr/salary-processing/api/salary';
const lower=value=>String(value||'').trim().toLowerCase();
const fail=(message,status=400,more={})=>Object.assign(new Error(message),{status,...more});
// /api/pulse-salary… here is /api/salary… there: up to three lower-case words after it, as Pulse-II's routes are.
export const PULSE_SALARY_ROUTE=/^\/api\/pulse-salary((?:\/[a-z-]+){0,3})$/;
export const PULSE_SALARY_METHODS=['GET','POST','PUT'];
// A salary sheet of a large site, or a month's re-run, takes Pulse-II a while.
const WAIT_MS=110_000;

export function createPulseSalary({request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
 async function pulseSalaryApi(profile,route,method,params,input){
  if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
  if(!PULSE_SALARY_METHODS.includes(method)||!/^(?:\/[a-z-]+){0,3}$/.test(route))throw fail('Not found',404);
  const login=lower(profile.actor);
  if(!login)throw fail('Sign in with your Caliber Pulse account to continue',401);
  const secret=key();
  if(!secret)throw fail('Salary Processing is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
  const url=new URL(BASE+route,origin);
  for(const [name,value] of params||[])if(/^[A-Za-z]{1,30}$/.test(name))url.searchParams.append(name,String(value).slice(0,200));
  const write=method!=='GET';
  let response;
  try{response=await request(url,{method,headers:{'X-HR-Pulse-Key':secret,'X-HR-Pulse-Login':login,Accept:'application/json',...(write?{'Content-Type':'application/json'}:{})},
   ...(write?{body:JSON.stringify(input||{})}:{}),redirect:'error',signal:AbortSignal.timeout(WAIT_MS)});}
  catch{throw fail(write?'Pulse-II did not answer in time. Press Refresh to see whether it was saved before trying again.':'Pulse-II did not answer in time. Wait a minute, then press Refresh.',503);}
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result){
   // 401 is the shared key: never passed on, or the browser would sign the person out of HR Pulse.
   if(response.status===401)throw fail('Salary Processing is not connected to Pulse-II (the shared key does not match).',503);
   if(response.status===404)throw fail('Pulse-II does not have this connection yet. Use the page on Pulse-II meanwhile.',503);
   throw fail(result?.error||`Pulse-II answered ${response.status}.`,response.status>=500||response.ok?502:response.status,Array.isArray(result?.problems)?{problems:result.problems}:{});
  }
  return result;
 }
 return {pulseSalaryApi};
}

/* Payroll Management › Payroll Dashboard (owner, 2 Jan 2027: "bring this payroll dashboard into HR Pulse as you have done
   for final attendence roster, salary processing"). HR Pulse's own page now, not Pulse-II's page in a frame. The figures
   are still Pulse-II's: this server passes each read of the page on to the read-only connection Pulse-II made for HR
   Analytics (caliber-mis server/routes/payroll-dashboard-hr.mjs), with the shared key (MIS_SYNC_KEY) and the login of
   the person working. Pulse-II runs it as that person's own sign-in, so each login gets only the sites it may see there.
   Reads only: nothing can be changed through this address. */
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const BASE='/api/integrations/hr/payroll-dashboard/api';
// /api/pulse-payroll/… here is /api/… there, for the reads of the dashboard and of the Salary Tracker only.
export const PULSE_PAYROLL_ROUTE=/^\/api\/pulse-payroll(\/(?:payroll-dashboard(?:\/[a-z-]+){1,2}|salary\/tracker(?:\/site)?))$/;
// Sr 4 reads a site's whole roster and its trip cards: up to a minute.
const WAIT_MS=110_000;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

export function createPulsePayroll({request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
 async function pulsePayrollApi(profile,route,params){
  if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
  if(!PULSE_PAYROLL_ROUTE.test('/api/pulse-payroll'+route))throw fail('Not found',404);
  const login=String(profile.actor||'').trim().toLowerCase();
  if(!login)throw fail('Sign in with your Caliber Pulse account to continue',401);
  const secret=key();
  if(!secret)throw fail('The Payroll Dashboard is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
  const url=new URL(BASE+route,origin);
  for(const [name,value] of params||[])if(/^[A-Za-z]{1,30}$/.test(name))url.searchParams.append(name,String(value).slice(0,200));
  let response;
  try{response=await request(url,{headers:{'X-HR-Pulse-Key':secret,'X-HR-Pulse-Login':login,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(WAIT_MS)});}
  catch{throw fail('Pulse-II did not answer in time. Wait a minute, then press Refresh.',503);}
  const result=await response.json().catch(()=>null);
  if(response.ok&&result)return result;
  // 401 is the shared key: never passed on, or the browser would sign the person out of HR Pulse.
  if(response.status===401)throw fail('The Payroll Dashboard is not connected to Pulse-II (the shared key does not match).',503);
  // "Not found." is an address Pulse-II does not have; any other 404 is its own answer about a sheet or a person.
  if(response.status===404&&(!result?.error||result.error==='Not found.'))throw fail('Pulse-II does not have this connection yet.',503);
  throw fail(result?.error||`Pulse-II answered ${response.status}.`,response.ok?502:response.status===503?503:response.status>=500?502:response.status);
 }
 return {pulsePayrollApi};
}

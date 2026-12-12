/* Payroll Management › Final Attendance Roster, view only (owner, 12 Dec 2026): HR Pulse's own page instead of
   Pulse-II's page in a frame. The roster is still worked out and kept in Pulse-II; this server asks for it with the
   shared key (MIS_SYNC_KEY) and the login of the person looking. Pulse-II gives only what that person's own Pulse-II
   sign-in may see. It only reads; changes are still made on Pulse-II's page. */
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const lower=value=>String(value||'').trim().toLowerCase();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

export function createFinalRosterView({request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
 async function finalRosterApi(profile,route,params){
  if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
  const login=lower(profile.actor);
  if(!login)throw fail('Sign in with your Caliber Pulse account to continue',401);
  const secret=key();
  if(!secret)throw fail('The roster is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
  const url=new URL('/api/integrations/hr/final-roster/'+route,origin);
  for(const name of route==='site'?['site','month']:['month']){const value=params.get(name);if(value)url.searchParams.set(name,value.slice(0,80));}
  let response;
  try{response=await request(url,{headers:{'X-HR-Pulse-Key':secret,'X-HR-Pulse-Login':login,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(60000)});}
  catch{throw fail('Pulse-II did not answer in time. Wait a minute, then press Refresh.',503);}
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result){
   // 401 is the shared key: never passed on, or the browser would sign the person out of HR Pulse.
   if(response.status===401)throw fail('The roster is not connected to Pulse-II (the shared key does not match).',503);
   if(response.status===404)throw fail('Pulse-II does not have this connection yet. Open the roster on Pulse-II meanwhile.',503);
   throw fail(result?.error||`Pulse-II answered ${response.status}.`,response.status>=500||response.ok?502:response.status);
  }
  return result;
 }
 return {finalRosterApi};
}

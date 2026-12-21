/* Payroll Management › Final Attendance Roster (owner, 12 Dec 2026): HR Pulse's own page instead of
   Pulse-II's page in a frame. The roster is still worked out and kept in Pulse-II; this server asks for it with the
   shared key (MIS_SYNC_KEY) and the login of the person looking. Pulse-II gives only what that person's own Pulse-II
   sign-in may see or do. The lock panel's steps (final, lock, unlock with a Director's OTP) are passed on as they are:
   Pulse-II decides every one of them and records it in its Audit Trail. */
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const lower=value=>String(value||'').trim().toLowerCase();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
// What each step of the lock panel carries to Pulse-II; nothing else of the request is passed on.
const CHANGES={final:['site','month','roster','final','reason'],lock:['site','month'],unlock:['site','month','reason'],'unlock/verify':['id','otp']};

export function createFinalRosterView({request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
 async function finalRosterApi(profile,route,params,method='GET',body={}){
  if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
  const login=lower(profile.actor);
  if(!login)throw fail('Sign in with your Caliber Pulse account to continue',401);
  const secret=key();
  if(!secret)throw fail('The roster is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
  const change=method==='POST';
  if(change!==Object.hasOwn(CHANGES,route))throw fail('Not found',404);
  const url=new URL('/api/integrations/hr/final-roster/'+route,origin);
  // fresh=1: the page's Refresh. Pulse-II keeps the built roster of an unlocked month a few minutes (viewRoster there).
  if(!change)for(const name of route==='site'?['site','month','fresh']:['month']){const value=params.get(name);if(value)url.searchParams.set(name,value.slice(0,80));}
  let response;
  const sent=change?{method:'POST',body:JSON.stringify(Object.fromEntries(CHANGES[route].filter(name=>body?.[name]!==undefined).map(name=>[name,body[name]])))}:{};
  try{response=await request(url,{...sent,headers:{'X-HR-Pulse-Key':secret,'X-HR-Pulse-Login':login,Accept:'application/json',...(change?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(change?90000:60000)});}
  // A change may have been saved even when no answer came back, so the person is told to look before pressing again.
  catch{throw fail(change?'Pulse-II did not answer in time. It may still have been saved: press Refresh and check before trying again.':route==='site'?'Pulse-II is still working this roster out. Wait a minute, then press the site again: it opens from where it has reached.':'Pulse-II did not answer in time. Wait a minute, then press Refresh.',503);}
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

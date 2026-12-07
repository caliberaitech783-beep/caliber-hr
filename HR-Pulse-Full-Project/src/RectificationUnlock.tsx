import {useState} from 'react';
import {KeyRound,LockOpen,RefreshCw,Send} from 'lucide-react';
import {api} from './api';
import type {RectData} from './Rectification';

/* Unlock (owner, 29 Nov 2026): a locked day of Rectification opens again only with a Director's OTP. The site's Office HR
   (Approval Master › Rectification OTP) writes why, chooses the Directors and asks; the OTP comes on CMLLHRBOT.
   Server: server/dat-rectification.mjs (…/unlock/otp, …/unlock/verify). */

const show=(day:string)=>day.split('-').reverse().join('-');
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const daysText=(days:string[])=>days.length>6?`${show(days[0])} → ${show(days.at(-1)!)} (${days.length} days)`:days.map(show).join(', ');

export default function RectificationUnlock({grant,site,from,to,data,onUnlocked}:{grant:string;site:string;from:string;to:string;data:RectData;onUnlocked:(message:string)=>Promise<void>}){
 const approval=data.approval;
 const [reason,setReason]=useState(''),[directors,setDirectors]=useState<Set<string>>(()=>new Set((approval?.directors||[]).map(d=>d.username)));
 const [pending,setPending]=useState(approval?.unlockPending||null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[problem,setProblem]=useState('');
 if(!data.locks.length)return null;
 const locked=data.locks.map(l=>l.day);
 if(!approval?.canRequest)return <p className="roster-warn rect-otp-note" role="status"><LockOpen/>Locked days ({daysText(locked)}) open again only with a Director's OTP, requested by the Office HR of {site}
  {approval?.officeHr.length?` (${approval.officeHr.join(', ')})`:''}.</p>;

 async function request(){
  setProblem('');
  if(reason.trim().length<3)return setProblem('Write why these days must be unlocked.');
  if(!directors.size)return setProblem('Choose at least one Director.');
  setBusy('request');
  try{const out=await api<{id:string;expires:string;days:string[];sentTo:string[]}>(grant,'attendance/dat/rectification/unlock/otp','POST',{site,from,to,reason:reason.trim(),directors:[...directors]},90_000);
   setPending({id:out.id,from,to,days:out.days,reason:reason.trim(),directors:out.sentTo,requestedBy:'you',expires:out.expires});setOtp('');}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 // Cancel this request: the OTP stops working at once and the box leaves (owner, 7 Dec 2026).
 async function cancel(){
  if(!pending)return;
  setBusy('cancel');setProblem('');
  try{await api(grant,'attendance/dat/rectification/cancel','POST',{site,id:pending.id});setPending(null);setOtp('');}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 async function verify(){
  setProblem('');
  if(!pending)return;
  if(!/^\d{6}$/.test(otp.trim()))return setProblem('Enter the 6-digit OTP the Director told you.');
  setBusy('verify');
  try{const out=await api<{unlocked:string[]}>(grant,'attendance/dat/rectification/unlock/verify','POST',{site,id:pending.id,otp:otp.trim()},90_000);
   setPending(null);setOtp('');setReason('');
   await onUnlocked(`Directors' OTP accepted: ${out.unlocked.length} day${out.unlocked.length===1?'':'s'} unlocked (${daysText(out.unlocked)}). Upload the manual attendance again if needed, then lock.`);}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }

 return <section className="rect-otp" aria-label="Unlock with Directors' OTP">
  <h3><LockOpen/>Unlock with Directors' OTP</h3>
  <p className="help-text">Locked: {daysText(locked)}. Nobody can upload or change these days. To open them again, write why and request the Directors' OTP; the days stay locked until you enter it.</p>
  <label className="rect-otp-common">Reason for unlocking<input aria-label="Reason for unlocking" maxLength={200} value={reason} placeholder="Manual sheet of 05-11 was wrong" onChange={e=>setReason(e.target.value)}/></label>
  <div className="rect-otp-send">
   <span>Send the OTP request to</span>
   {(approval.directors||[]).map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
   <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':pending?'Request a new unlock OTP':'Request unlock OTP'}</button>
  </div>
  {pending&&<div className="rect-otp-enter" role="group" aria-label="Enter the Directors' unlock OTP">
   <p><KeyRound/>Unlock OTP sent on CMLLHRBOT to {pending.directors.join(', ')} for <b>{daysText(pending.days)}</b>{pending.reason?` (${pending.reason})`:''}, valid till {time(pending.expires)}.</p>
   <input aria-label="Directors' unlock OTP" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
   <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Verify and unlock'}</button>
   <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
  </div>}
  {problem&&<p className="error" role="alert">{problem}</p>}
 </section>;
}

import {useState} from 'react';
import {api} from './api';

/* "Final from HR and lock for salary", as on Pulse-II's page (caliber-mis src/final-roster.jsx FinalLock). Every step is
   passed to Pulse-II, which decides who may take it, keeps the roster and records it (server/final-roster-view.mjs). */

export type UnlockRequest={id:string;sentTo?:string[];channels?:string[];expiresAt?:string;reason?:string};

export type RosterState={roster1?:{name?:string;by?:string;at?:string}|null;roster2?:{name?:string;by?:string;at?:string}|null;
 trail?:{at:string;action:string;name?:string;by?:string;reason?:string;approvedBy?:string[]}[]};
type Props={grant:string;site:string;month:string;state:RosterState;refusals?:{roster1?:string;roster2?:string;lock?:string};locked:boolean;lockedBy?:string;lockedAt?:string;
 directors?:string[];unlockRequest?:UnlockRequest|null;onChanged:(message:string)=>void};

const REASON_MIN=10;
const stamp=(value?:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const TRAIL:Record<string,string>={'roster1-final':'Roster 1 marked final','roster1-taken-back':'Roster 1 taken back','roster2-final':'Roster 2 marked final',
 'roster2-taken-back':'Roster 2 taken back',locked:'Locked for salary',unlocked:'Unlocked with a Director OTP'};

export default function RosterLockPanel({grant,site,month,state,refusals={},locked,lockedBy,lockedAt,directors,unlockRequest,onChanged}:Props){
 const [reason,setReason]=useState(''),[otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[request,setRequest]=useState(unlockRequest||null);
 const short=reason.trim().length<REASON_MIN;
 async function send<T>(what:string,path:string,body:Record<string,unknown>,done:(answer:T)=>void){
  setBusy(what);setError('');
  try{done(await api<T>(grant,'final-roster/'+path,'POST',{site,month,...body},95000));}
  catch(e){setError((e as Error).message);}
  finally{setBusy('');}
 }
 const final=(which:1|2,value:boolean)=>void send('final'+which,'final',{roster:which,final:value,reason},()=>{setReason('');onChanged(`Roster ${which} ${value?'marked final':'taken back'} for ${site}.`);});
 const line=(which:1|2)=>{
  const mark=which===1?state.roster1:state.roster2,refusal=which===1?refusals.roster1:refusals.roster2;
  return <div className="hfr-lockline">
   <strong>Roster {which} · {which===1?'drivers and operators':'other staff'}</strong>
   <span className={'hfr-state '+(mark?'locked':'open')}>{mark?`Final from HR · ${mark.name||mark.by} · ${stamp(mark.at)}`:'Not final'}</span>
   {!locked&&(mark?<button type="button" disabled={Boolean(busy)||short} title={short?'Write the reason below first':''} onClick={()=>final(which,false)}>{busy==='final'+which?'Saving…':'Take back'}</button>
    :<button type="button" disabled={Boolean(busy)||Boolean(refusal)} onClick={()=>final(which,true)}>{busy==='final'+which?'Saving…':`Mark Roster ${which} final`}</button>)}
   {!locked&&!mark&&refusal&&<small>{refusal}</small>}
  </div>;
 };
 return <div className="hfr-lock">
  <h3>Final from HR and lock for salary</h3>
  {line(1)}{line(2)}
  <div className="hfr-lockline">
   <strong>Salary roster</strong>
   <span className={'hfr-state '+(locked?'locked':'open')}>{locked?`Locked · ${lockedBy} · ${stamp(lockedAt)}`:'Not locked'}</span>
   {!locked&&<button type="button" disabled={Boolean(busy)||Boolean(refusals.lock)} onClick={()=>void send('lock','lock',{},()=>onChanged(`The roster of ${site} is locked for salary.`))}>{busy==='lock'?'Locking…':'Lock for salary'}</button>}
   {!locked&&refusals.lock&&<small>{refusals.lock}</small>}
  </div>
  {!locked&&(state.roster1||state.roster2)&&<label>Reason to take a roster back (at least {REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>}
  {locked&&<div className="hfr-unlock">
   <p>A locked roster is kept exactly as it was locked. Only a Director can open it again, with an OTP{directors?.length?` (${directors.join(', ')})`:''}. After it is opened both rosters are marked final and locked again.</p>
   {!request&&<><label>Why does this roster have to be opened again? (at least {REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
    <button type="button" disabled={Boolean(busy)||short} onClick={()=>void send<{request:UnlockRequest}>('ask','unlock',{reason},answer=>{setRequest(answer.request);setReason('');})}>{busy==='ask'?'Sending…':'Send OTP request to the Director'}</button></>}
   {request&&<><p>OTP sent to {(request.sentTo||[]).join(', ')} on {(request.channels||[]).join(' / ')||'Telegram'} for: {request.reason}. It is valid until {stamp(request.expiresAt)}.</p>
    <label>Director's OTP<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
    <div className="hfr-lockline">
     <button type="button" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','unlock/verify',{id:request.id,otp},()=>{setOtp('');setRequest(null);onChanged(`The roster of ${site} is unlocked. Mark both rosters final and lock it again after the change.`);})}>{busy==='verify'?'Checking…':'Unlock'}</button>
     <button type="button" disabled={Boolean(busy)} onClick={()=>setRequest(null)}>Ask again</button>
    </div></>}
  </div>}
  {error&&<p className="hfr-error" role="alert">{error}</p>}
  {Boolean(state.trail?.length)&&<details><summary>Trail ({state.trail!.length})</summary>
   <ul>{state.trail!.map((e,i)=><li key={i}>{stamp(e.at)} · {TRAIL[e.action]||e.action} · {e.name||e.by}{e.reason?` · ${e.reason}`:''}{e.approvedBy?.length?` · OTP of ${e.approvedBy.join(', ')}`:''}</li>)}</ul></details>}
 </div>;
}

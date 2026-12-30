/* A rejected candidate waits 3 months, then is taken again only with the Directors' or Regional HR's OTP (owner, 30 Dec 2026; the rule
   is server/candidate-block-rules.mjs). Three pieces the forms share:
     RejectKindChoice   the two choices under a Reject: Send back for correction / Reject the candidate
     CandidateGate      the Aadhaar check on a trial, joining or rejoining form: blocked till …, or the Directors' OTP
   The server refuses the save whatever this shows; the gate only says why, and asks the OTP. */
import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import './candidate-gate.css';

export type RejectKind='correction'|'candidate';
export function RejectKindChoice({value,onChange,name,many=false}:{value:RejectKind;onChange:(kind:RejectKind)=>void;name:string;many?:boolean}){
 const who=many?'These candidates are':'The candidate is';
 return <fieldset className="cg-kind"><legend>What kind of rejection?</legend>
  <label className={value==='correction'?'cg-opt on':'cg-opt'}><input type="radio" name={name} checked={value==='correction'} onChange={()=>onChange('correction')}/><span><b>Send back for correction</b>A detail or document is wrong. Site HR corrects it and sends it again. {who} not blocked.</span></label>
  <label className={value==='candidate'?'cg-opt on bad':'cg-opt'}><input type="radio" name={name} checked={value==='candidate'} onChange={()=>onChange('candidate')}/><span><b>Reject the candidate</b>Not to be taken. {who} blocked at every site and taken again only with the Directors' or Regional HR's OTP.</span></label>
 </fieldset>;
}

export type GateState='free'|'blocked'|'otp'|'open'|'unknown';
type Seen={state:GateState;otpFrom?:string;times?:number;aadhaar?:string;untilText?:string;daysLeft?:number;canAsk?:boolean;
 last?:{name:string;day:string;site:string;form:string;code:string;step:string;reason:string};
 request?:{id:string;expires:string;triesLeft:number;sentTo:string[];notOnBot?:string[];from?:string};clearance?:{openedDay:string;validTill:string;site:string;usedForm:string;from?:string}};
const clock=(iso:string)=>new Date(iso).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});

/** aadhaar: as typed; nothing is asked until it is 12 digits. site / siteId: where the form is for. onState: tells the form. */
export default function CandidateGate({grant,aadhaar,name='',site='',siteId='',formKind,onState}:{grant:string;aadhaar:string;name?:string;site?:string;siteId?:string;formKind:'trial'|'joining'|'rejoining';onState?:(state:GateState)=>void}){
 const digits=aadhaar.replace(/\D/g,''),valid=digits.length===12;
 const[seen,setSeen]=useState<Seen|null>(null),[reason,setReason]=useState(''),[otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[note,setNote]=useState('');
 const told=useRef(onState);told.current=onState;
 const turn=useRef(0);
 async function look(){
  const mine=++turn.current;
  try{const out=await api<Seen>(grant,'candidate-block','POST',{action:'check',aadhaar:digits});if(mine===turn.current){setSeen(out);told.current?.(out.state);}}
  catch{if(mine===turn.current){setSeen(null);told.current?.('unknown');}}   /* the server still checks at Save */
 }
 useEffect(()=>{setSeen(null);setReason('');setOtp('');setError('');setNote('');
  if(!valid||!grant){turn.current++;told.current?.('free');return;}
  const timer=setTimeout(()=>void look(),350);return()=>clearTimeout(timer);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[digits,grant]);
 if(!valid||!seen||seen.state==='free'||!seen.last)return null;
 const last=seen.last,times=seen.times||1;
 const facts=<><b>{name||last.name||'This candidate'}</b> · Aadhaar {seen.aadhaar}<br/>Rejected on {last.day}{last.site?` at ${last.site}`:''} · {last.form} · by {last.step}<br/>Reason: {last.reason||'–'}{times>1?` · Rejected ${times} times`:''}</>;
 async function run(label:string,work:()=>Promise<void>){setBusy(label);setError('');setNote('');try{await work();}catch(cause){setError((cause as Error).message);}finally{setBusy('');}}
 const ask=()=>run('Sending…',async()=>{
  const out=await api<{request:NonNullable<Seen['request']>}>(grant,'candidate-block','POST',{action:'request',aadhaar:digits,name,site,siteId,formKind,reason});
  setSeen(current=>current&&{...current,request:out.request});setOtp('');
  setNote(out.request.notOnBot?.length?`Not on CMLLHRBOT, so not told: ${out.request.notOnBot.join(', ')}.`:'');
 });
 const verify=()=>run('Checking…',async()=>{
  try{await api(grant,'candidate-block','POST',{action:'verify',id:seen.request?.id,otp});}
  catch(cause){setOtp('');await look();throw cause;}   /* a refused OTP never stays in the box */
  setOtp('');await look();
 });
 const cancel=()=>run('Cancelling…',async()=>{await api(grant,'candidate-block','POST',{action:'cancel',id:seen.request?.id});setOtp('');await look();});
 if(seen.state==='open'){const c=seen.clearance;return <div className="cg-box cg-ok" role="status"><b>{c?.from==='Regional HR'?"The Regional HR's OTP":"The Directors' OTP"} opened a form for this candidate{c?` on ${c.openedDay}`:''}.</b><p>{facts}</p>
  <p>{c?.usedForm?`Opened for form ${c.usedForm}.`:`One form${c?.site?` at ${c.site}`:''}, to be started by ${c?.validTill||'the date given'}.`} It goes through every approval step. A new rejection starts a new 3 months.</p></div>;}
 const request=seen.request;
 /* Inside the 3 months (red) or after them (amber): either way only the Directors' OTP opens the form (owner, 30 Dec 2026). */
 const inside=seen.state==='blocked';
 /* Inside the 3 months the Directors give the OTP; after them the Regional HR of the site (owner, 30 Dec 2026). */
 const from=(seen.request?.from||seen.otpFrom)==='Regional HR'?"Regional HR's":"Directors'";
 return <div className={inside?'cg-box cg-bad':'cg-box cg-warn'} role="alert"><b>{inside?`This candidate was rejected less than 3 months ago (${seen.daysLeft} day${seen.daysLeft===1?'':'s'} left, till ${seen.untilText}).`:`This candidate was rejected earlier. The 3 months are over (since ${seen.untilText}).`}</b><p>{facts}</p>
  <p>The form is saved only with the {from} OTP{inside?'':' (the 3 months are over, so it no longer goes to the Directors)'}.</p>
  {!request&&(seen.canAsk===false?<p>The Site HR who fills the form asks for the OTP.</p>:<>
   <label className="cg-field">Why is this person being taken again? (sent with the OTP request)<textarea rows={2} maxLength={300} value={reason} onChange={event=>setReason(event.target.value)}/></label>
   <div className="cg-row"><button type="button" className="cg-btn pri" disabled={!!busy||reason.replace(/[^A-Za-z]/g,'').length<5} onClick={()=>void ask()}>{busy||`Ask ${from} OTP`}</button></div></>)}
  {request&&<>
   <p className="cg-sent">OTP sent on CMLLHRBOT to {request.sentTo.join(', ')}. {request.from==='Regional HR'?'The Regional HR tells it to you.':'Any one Director tells it to you.'} Valid for 1 hour, till {clock(request.expires)} · {request.triesLeft} tr{request.triesLeft===1?'y':'ies'} left.</p>
   <div className="cg-row"><input className="cg-otp" inputMode="numeric" autoComplete="off" name={`candidate-otp-${request.id}`} aria-label={`${from} OTP`} maxLength={6} placeholder="······" value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
    <button type="button" className="cg-btn pri" disabled={!!busy||otp.length!==6} onClick={()=>void verify()}>{busy||'Verify and open the form'}</button>
    <button type="button" className="cg-btn" disabled={!!busy||reason.replace(/[^A-Za-z]/g,'').length<5} title="Write the reason again to ask a new OTP; the earlier one stops working" onClick={()=>void ask()}>Send again</button>
    <button type="button" className="cg-btn" disabled={!!busy} onClick={()=>void cancel()}>Cancel this request</button></div>
   <label className="cg-field cg-small">Reason, for Send again<textarea rows={1} maxLength={300} value={reason} onChange={event=>setReason(event.target.value)}/></label></>}
  {note&&<p role="status">{note}</p>}{error&&<p className="cg-err" role="alert">{error}</p>}
 </div>;
}

import {useEffect,useRef,useState} from 'react';
import {IdCard,KeyRound,RefreshCw,Send,X} from 'lucide-react';
import {api} from './api';

/* Update licence (owner, 21 Dec 2026, on the Expired list of License Compliance: "give the option of updating the new
   license number, and once that license number is updated, RHR has to verify with OTP … from everywhere, whether it is
   6 months, 4 months, expired, everywhere give this option"). Every driving-licence line of a list has Update licence;
   this box takes the new DL number and its DL Valid Upto, sends the RHR of the site an OTP on CMLLHRBOT and saves the
   Employee Master only when that OTP is entered. A first entry (no DL date on record, the DL number on record not
   changed) is saved at once, with no OTP. Server: server/licence-update.mjs. */

type Pending={id:string;dlNo:string;dlTill:string;dlTillLabel:string;sentTo:string[];requestedBy:string;expires:string;triesLeft:number};
type View={person:{id:string;code:string;name:string;site:string;designation:string;dlNo:string;dlTill:string;dlTillLabel:string};rhr:string[];pending:Pending|null;minutes:number;today:string;firstEntry?:boolean};
export type LicenceSaved={code:string;name:string;dlNo:string;dlTillLabel:string;first?:boolean};

const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();

export default function LicenceUpdate({grant,person,onClose,onSaved,onWaiting}:{grant:string;person:string;onClose:()=>void;onSaved:(saved:LicenceSaved)=>void;onWaiting?:(person:string,waiting:boolean)=>void}){
  const [view,setView]=useState<View|null>(null),[dlNo,setDlNo]=useState(''),[dlTill,setDlTill]=useState(''),[pending,setPending]=useState<Pending|null>(null);
  const [otp,setOtp]=useState(''),[busy,setBusy]=useState('load'),[problem,setProblem]=useState(''),box=useRef<HTMLElement>(null);
  useEffect(()=>{
    let live=true;setBusy('load');setProblem('');setView(null);setPending(null);setOtp('');setDlNo('');setDlTill('');
    api<View>(grant,'licence-updates?person='+encodeURIComponent(person)).then(out=>{
      if(!live)return;
      setView(out);setPending(out.pending);if(out.pending){setDlNo(out.pending.dlNo);setDlTill(out.pending.dlTill);}else if(out.firstEntry)setDlNo(out.person.dlNo||'');
    }).catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    box.current?.scrollIntoView?.({block:'nearest'});
    return()=>{live=false;};
  },[grant,person]);

  async function request(){
    setProblem('');
    if(!dlNo.trim())return setProblem('Enter the new DL number.');
    if(!dlTill)return setProblem('Enter the new DL Valid Upto date.');
    setBusy('request');
    try{const out=await api<Pending|(LicenceSaved&{saved:true})>(grant,'licence-updates','POST',{action:'request',person,dlNo:dlNo.trim(),dlTill},60_000);
      if('saved' in out){onWaiting?.(person,false);onSaved(out);return;}
      setPending(out);setDlNo(out.dlNo);setOtp('');onWaiting?.(person,true);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function verify(){
    setProblem('');
    if(!pending)return;
    if(!/^\d{6}$/.test(otp.trim()))return setProblem('Enter the 6-digit OTP the RHR told you.');
    setBusy('verify');
    try{const out=await api<LicenceSaved>(grant,'licence-updates','POST',{action:'verify',id:pending.id,otp:otp.trim()},60_000);onWaiting?.(person,false);onSaved(out);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function cancel(){
    if(!pending)return;
    setBusy('cancel');setProblem('');
    try{await api(grant,'licence-updates','POST',{action:'cancel',id:pending.id});setPending(null);setOtp('');onWaiting?.(person,false);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }

  const who=view?.person,rhr=view?.rhr.join(' / ')||'the RHR';
  /* A first entry as the server judges it: no DL date on record, and the DL number on record (if any) left as it is. */
  const squash=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,''),first=Boolean(view?.firstEntry&&!pending&&who&&(!who.dlNo||squash(who.dlNo)===squash(dlNo)));
  return <section ref={box} className="dash-lic" aria-label="Update licence">
    <h4><IdCard aria-hidden="true"/>Update licence{who?` · ${who.code} ${who.name}`:''}<button type="button" className="sq" aria-label="Close update licence" onClick={onClose}><X aria-hidden="true"/></button></h4>
    {busy==='load'&&<p role="status">Reading the licence on record…</p>}
    {who&&<>
      <p className="dash-lic-now">{[who.designation,who.site].filter(Boolean).join(' · ')}<br/>On record now: DL number <b>{who.dlNo||'not entered'}</b>, valid upto <b>{who.dlTillLabel||'not entered'}</b>.</p>
      <div className="dash-lic-form">
        <label>New DL number<input value={dlNo} maxLength={25} placeholder="e.g. MP66 20210012345" disabled={Boolean(busy)} onChange={event=>setDlNo(event.target.value.toUpperCase())}/></label>
        <label>New DL valid upto<input type="date" value={dlTill} min={view.today} disabled={Boolean(busy)} onChange={event=>setDlTill(event.target.value)}/></label>
        <button type="button" className="dash-lic-go" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin" aria-hidden="true"/>:<Send aria-hidden="true"/>}{busy==='request'?(first?'Saving…':'Sending…'):first?'Save licence':pending?'Send a new OTP to RHR':'Send OTP to RHR'}</button>
      </div>
      {first&&<p className="dash-note">First entry: no DL date is on record, so this is saved at once, without the RHR's OTP. Changing a licence already on record needs the OTP.</p>}
      {!pending&&!first&&<p className="dash-note">The OTP goes to {rhr} on CMLLHRBOT (Telegram). Nothing changes in the Employee Master until that OTP is entered here.</p>}
      {pending&&<div className="dash-lic-otp" role="group" aria-label="Enter the RHR's OTP">
        <p><KeyRound aria-hidden="true"/><span>OTP sent on CMLLHRBOT to {pending.sentTo.join(' / ')} for DL <b>{pending.dlNo}</b>, valid upto <b>{pending.dlTillLabel}</b>, asked by {pending.requestedBy}. Valid till {time(pending.expires)}.</span></p>
        <input aria-label="RHR's OTP" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} disabled={Boolean(busy)} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
        <button type="button" className="dash-lic-go" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Verify and save'}</button>
        <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
      </div>}
    </>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </section>;
}

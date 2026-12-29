import {useEffect,useRef,useState} from 'react';
import {IdCard,KeyRound,ListPlus,RefreshCw,Send,ShieldCheck,X} from 'lucide-react';
import {api} from './api';
import type {OtpBatch} from './PersonForm';
import {CheckSaid,ParivahanForm,type ParivahanDone,type ParivahanInfo} from './ParivahanCheck';

/* Update licence (owner, 21 Dec 2026, on the Expired list of License Compliance: "give the option of updating the new
   license number, and once that license number is updated, RHR has to verify with OTP … from everywhere, whether it is
   6 months, 4 months, expired, everywhere give this option"). Every driving-licence line of a list has Update licence;
   this box takes the new DL number and its DL Valid Upto, sends the RHR of the site an OTP on CMLLHRBOT and saves the
   Employee Master only when that OTP is entered. A first entry (no DL date on record, the DL number on record not
   changed) is saved at once, with no OTP.
   Keep in waiting list (owner, 21 Dec 2026, Licence-Bulk-OTP-Preview.html, "Yes, build it") keeps the change to be sent
   with others under one OTP from Licences waiting for RHR's OTP (LicenceWaiting.tsx). Server: server/licence-update.mjs. */

/* Verify with transport dept. (owner, 21 Dec 2026, docs/DL-Verification-Preview.html: "Yes, build it"), only when the
   server has a verification service set: it reads the holder's name, validity, vehicle classes and status for the
   number in the box, fills an empty New DL valid upto, and only warns. It never saves and never replaces the OTP. */
type Pending={id:string;dlNo:string;dlTill:string;dlTillLabel:string;requestedBy:string;at:string;note:string;batch:OtpBatch|null};
export type LicenceCheck={tone:'good'|'warn'|'bad'|'plain';word:string;notes?:string[];till?:string;tillLabel?:string;classes?:string;status?:string;at?:string;by?:string;dlNo?:string;reused?:boolean;charged?:boolean;noDob?:boolean;source?:string;sourceLabel?:string;shot?:string;due?:string};
export const checkedAt=(at?:string)=>at?new Date(at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
type View={verify?:{enabled:boolean;rate:number;dob:boolean;last:LicenceCheck|null};parivahan?:ParivahanInfo;person:{id:string;code:string;name:string;site:string;designation:string;dlNo:string;dlTill:string;dlTillLabel:string};rhr:string[];pending:Pending|null;minutes:number;today:string;firstEntry?:boolean};
export type LicenceSaved={code:string;name:string;dlNo:string;dlTillLabel:string};
export type LicenceDone={saved:LicenceSaved[];refused:{code:string;name:string;reason:string}[];first?:boolean};
/** Where a person's change stands, for the button of the line: its OTP is out, it is kept only, or nothing waits. */
export type LicenceState='otp'|'kept'|'';
/** Told to the waiting list under Serial No. 4 when a change was kept, sent, saved or removed in this box. */
export const LICENCE_KEPT_EVENT='hr-licence-waiting';
/* The employee form's driving licence scan (PersonScans.tsx, 29 Dec 2026): the number and validity read from the scan, for the box
   of that person when it opens next. It only fills the two boxes; the licence is saved by this box's own rules. */
export const licenceNext={person:'',dlNo:'',dlTill:''};
/** What was saved, in words. */
export const licenceWords=(done:LicenceDone)=>[`${done.first?'Saved, first entry':'RHR\'s OTP accepted'}: ${done.saved.length===1?`the licence of ${done.saved[0].code} ${done.saved[0].name} is now ${done.saved[0].dlNo}, valid upto ${done.saved[0].dlTillLabel}.`
  :done.saved.length?`${done.saved.length} licences saved: ${done.saved.map(one=>`${one.code} ${one.name}`).join(', ')}.`:'nothing was saved.'}`,...done.refused.map(one=>`Not saved: ${one.code} ${one.name}: ${one.reason}`)].join(' ');

const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();

export default function LicenceUpdate({grant,person,onClose,onSaved,onWaiting,onChecked}:{grant:string;person:string;onClose:()=>void;onSaved:(done:LicenceDone)=>void;onWaiting?:(person:string,state:LicenceState)=>void;onChecked?:(person:string,check:LicenceCheck)=>void}){
  const [view,setView]=useState<View|null>(null),[dlNo,setDlNo]=useState(''),[dlTill,setDlTill]=useState(''),[pending,setPending]=useState<Pending|null>(null);
  const [otp,setOtp]=useState(''),[check,setCheck]=useState<LicenceCheck|null>(null),[byHand,setByHand]=useState(false),[busy,setBusy]=useState('load'),[problem,setProblem]=useState(''),box=useRef<HTMLElement>(null);
  useEffect(()=>{
    let live=true;setBusy('load');setProblem('');setView(null);setPending(null);setOtp('');setDlNo('');setDlTill('');setCheck(null);setByHand(false);
    api<View>(grant,'licence-updates?person='+encodeURIComponent(person)).then(out=>{
      if(!live)return;
      setView(out);setPending(out.pending);if(out.pending){setDlNo(out.pending.dlNo);setDlTill(out.pending.dlTill);}else if(out.firstEntry)setDlNo(out.person.dlNo||'');
      if(licenceNext.person===person){if(!out.pending){if(licenceNext.dlNo)setDlNo(licenceNext.dlNo);if(licenceNext.dlTill>=out.today)setDlTill(licenceNext.dlTill);}licenceNext.person='';}
      setCheck(out.verify?.last||out.parivahan?.last||null);
    }).catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    box.current?.scrollIntoView?.({block:'nearest'});
    return()=>{live=false;};
  },[grant,person]);

  const told=(state:LicenceState)=>{onWaiting?.(person,state);window.dispatchEvent(new Event(LICENCE_KEPT_EVENT));};
  /* The two buttons: ask the OTP at once, or keep the change in the waiting list. Either way it waits in the list until the OTP. */
  async function keep(ask:boolean){
    setProblem('');
    if(!dlNo.trim())return setProblem('Enter the new DL number.');
    if(!dlTill)return setProblem('Enter the new DL Valid Upto date.');
    setBusy(ask?'request':'keep');
    try{const out=await api<(Pending&{notSent?:string})|(LicenceSaved&{saved:true})>(grant,'licence-updates','POST',{action:ask?'request':'keep',person,dlNo:dlNo.trim(),dlTill},60_000);
      if('saved' in out){told('');onSaved({saved:[out],refused:[],first:true});return;}
      setPending(out);setDlNo(out.dlNo);setDlTill(out.dlTill);setOtp('');told(out.batch?'otp':'kept');if(out.notSent)setProblem(out.notSent);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  /* The number in the box (else the one on record) is checked; an empty date is filled from a licence that is in force. */
  async function checkNow(){
    setProblem('');setBusy('check');
    try{const out=await api<LicenceCheck>(grant,'licence-updates','POST',{action:'check',person,dlNo:dlNo.trim()},60_000);
      setCheck(out);if(out.till&&view&&out.till>=view.today&&out.tone!=='bad'&&!dlTill)setDlTill(out.till);onChecked?.(person,out);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function verify(){
    setProblem('');
    if(!pending?.batch)return;
    if(!/^\d{6}$/.test(otp.trim()))return setProblem('Enter the 6-digit OTP the RHR told you.');
    setBusy('verify');
    try{const out=await api<LicenceDone>(grant,'licence-updates','POST',{action:'verify',batch:pending.batch.id,otp:otp.trim()},90_000);told('');onSaved(out);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function cancel(){
    if(!pending?.batch)return;
    setBusy('cancel');setProblem('');
    try{await api(grant,'licence-updates','POST',{action:'cancel',batch:pending.batch.id});setPending({...pending,batch:null});setOtp('');told('kept');}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function remove(){
    if(!pending)return;
    setBusy('remove');setProblem('');
    try{await api(grant,'licence-updates','POST',{action:'remove',id:pending.id});setPending(null);setOtp('');setDlNo('');setDlTill('');told('');}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }

  const batch=pending?.batch||null,edited=Boolean(pending&&(pending.dlNo!==dlNo.trim()||pending.dlTill!==dlTill));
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
        <button type="button" className="dash-lic-go" disabled={Boolean(busy)} onClick={()=>void keep(true)}>{busy==='request'?<RefreshCw className="spin" aria-hidden="true"/>:<Send aria-hidden="true"/>}{busy==='request'?(first?'Saving…':'Sending…'):first?'Save licence':batch?'Send a new OTP to RHR':'Send OTP to RHR'}</button>
        {!first&&!batch&&(!pending||edited)&&<button type="button" className="dash-lic-keep" disabled={Boolean(busy)} onClick={()=>void keep(false)}><ListPlus aria-hidden="true"/>{busy==='keep'?'Keeping…':'Keep in waiting list'}</button>}
      </div>
      {view.verify?.enabled&&<div className="dash-lic-check" role="group" aria-label="Check with the transport department">
        <button type="button" disabled={Boolean(busy)||!view.verify.dob} onClick={()=>void checkNow()}>{busy==='check'?<RefreshCw className="spin" aria-hidden="true"/>:<ShieldCheck aria-hidden="true"/>}{busy==='check'?'Checking…':'Verify with transport dept.'}</button>
        {!view.verify.dob?<span>No date of birth is on record, so this licence cannot be checked. Enter it in Employee Master › Edit.</span>
          :<span>Reads the transport department's record for the number above{view.verify.rate?`, about ₹${view.verify.rate} a check`:''}. It only warns: nothing is saved by it.</span>}
        {check&&<div className={'dash-lic-res '+check.tone} role="status"><b>{check.word}</b>{(check.notes||[]).map(note=><span key={note}>{note}</span>)}
          {check.at&&<small>Checked {checkedAt(check.at)}{check.by?` · ${check.by}`:''}{check.dlNo?` · DL ${check.dlNo}`:''}{check.reused?' · checked in the last 30 days, not charged again':''}</small>}</div>}
      </div>}
      {view.parivahan&&<div className="dash-lic-check" role="group" aria-label="Checked on Parivahan">
        <button type="button" disabled={Boolean(busy)} aria-expanded={byHand} onClick={()=>setByHand(value=>!value)}><ShieldCheck aria-hidden="true"/>{byHand?'Close the Parivahan check':check?.source==='PARIVAHAN'?'Check on Parivahan again':'Check on Parivahan'}</button>
        <span>Free: look the licence on record up on Parivahan Sarathi's DL Search and record what it shows, with a screenshot. It only warns: nothing is saved by it.</span>
        {check&&!view.verify?.enabled&&!byHand&&<CheckSaid grant={grant} check={check as ParivahanDone}/>}
        {byHand&&<ParivahanForm grant={grant} person={{id:person,code:who.code,name:who.name,site:who.site,designation:who.designation,dlNo:who.dlNo,dlTillLabel:who.dlTillLabel}} info={view.parivahan} onSaved={out=>{setCheck(out);onChecked?.(person,out);}}/>}
      </div>}
      {first&&<p className="dash-note">First entry: no DL date is on record, so this is saved at once, without the RHR's OTP. Changing a licence already on record needs the OTP.</p>}
      {!pending&&!first&&<p className="dash-note">The OTP goes to {rhr} on CMLLHRBOT (Telegram). Nothing changes in the Employee Master until that OTP is entered. Keep in waiting list sends it later with others, under one OTP.</p>}
      {pending&&!batch&&<div className="dash-lic-otp" role="group" aria-label="Kept in the waiting list">
        <p><ListPlus aria-hidden="true"/><span>Kept in the waiting list: DL <b>{pending.dlNo}</b>, valid upto <b>{pending.dlTillLabel}</b>, by {pending.requestedBy} on {pending.at}. Not saved yet. Send its OTP here, or with others from "Licences waiting for RHR's OTP" under Serial No. 4.{pending.note?` Not saved at the last OTP: ${pending.note}`:''}</span></p>
        <button type="button" disabled={Boolean(busy)} onClick={()=>void remove()}>{busy==='remove'?'Removing…':'Remove this change'}</button>
      </div>}
      {pending&&batch&&<div className="dash-lic-otp" role="group" aria-label="Enter the RHR's OTP">
        <p><KeyRound aria-hidden="true"/><span>OTP sent on CMLLHRBOT to {batch.sentTo.join(' / ')} for DL <b>{pending.dlNo}</b>, valid upto <b>{pending.dlTillLabel}</b>, asked by {batch.requestedBy}. Valid till {time(batch.expires)}.{batch.count>1?` It is one list of ${batch.count} employees: the OTP saves all of them.`:''}{batch.mine?'':` Only ${batch.requestedBy}, who asked, or the RHR can enter it.`}</span></p>
        {batch.mine&&<><input aria-label="RHR's OTP" inputMode="numeric" autoComplete="off" name={'licence-otp-'+batch.id} maxLength={6} placeholder="6-digit OTP" value={otp} disabled={Boolean(busy)} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
        <button type="button" className="dash-lic-go" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':batch.count>1?`Verify and save ${batch.count}`:'Verify and save'}</button>
        <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button></>}
      </div>}
    </>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </section>;
}

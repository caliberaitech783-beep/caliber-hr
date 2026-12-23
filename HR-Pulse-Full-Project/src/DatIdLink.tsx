import {useEffect,useState} from 'react';
import {KeyRound,Link2,RefreshCw,Send,X} from 'lucide-react';
import {api} from './api';
import './rectification.css';

/* Link to employee (owner, 6 Dec 2026): a machine user ID that is on more than one Employee Master line is listed in
   Unknown IDs with no status. The site's Office HR or an HR administrator picks the line the person really is, and a
   Director's OTP (Approval Master › Rectification OTP, on CMLLHRBOT) saves the link for the site. The punches then count
   for that line by the DAT rules; nothing is typed by hand. Server: server/dat-rectification.mjs (…/link). */

type Line={registerId:string;code:string;name:string;site:string;designation:string;department:string;workingHours:string;status:string};
type LinkView={site:string;biometricId:string;key:string;lines:Line[];link:{registerId:string;code:string;name:string;by:string;at:string}|null;
 approval:{canRequest:boolean;officeHr:string[];directors:{name:string;username:string}[];
  pending:{id:string;registerId:string;code:string;name:string;directors:string[];requestedBy:string;expires:string}|null}};

const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();

export default function DatIdLink({grant,site,biometricId,onClose,onLinked}:{grant:string;site:string;biometricId:string;onClose:()=>void;onLinked:(message:string)=>Promise<void>}){
 const [view,setView]=useState<LinkView|null>(null),[chosen,setChosen]=useState(''),[directors,setDirectors]=useState<Set<string>>(new Set());
 const [pending,setPending]=useState<LinkView['approval']['pending']>(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState('load'),[problem,setProblem]=useState('');
 useEffect(()=>{
  let live=true;setBusy('load');setProblem('');setView(null);setPending(null);setOtp('');
  api<LinkView>(grant,'attendance/dat/rectification/link?'+new URLSearchParams({site,id:biometricId})).then(out=>{
   if(!live)return;
   const selected=out.approval.pending?.registerId||out.link?.registerId;
   setView(out);setPending(out.approval.pending);setChosen(out.lines.find(l=>l.registerId===selected)?.registerId||'');
   setDirectors(new Set(out.approval.directors.map(d=>d.username)));
  }).catch(e=>{if(live)setProblem((e as Error).message);}).finally(()=>{if(live)setBusy('');});
  return ()=>{live=false;};
 },[grant,site,biometricId]);

 async function request(){
  setProblem('');
  if(!chosen)return setProblem('Choose the Employee Master line this ID belongs to.');
  if(!directors.size)return setProblem('Choose at least one Director.');
  setBusy('request');
  try{const out=await api<{id:string;expires:string;sentTo:string[];code:string;name:string}>(grant,'attendance/dat/rectification/link/otp','POST',{site,biometricId,registerId:chosen,directors:[...directors]},90_000);
   setPending({id:out.id,registerId:chosen,code:out.code,name:out.name,directors:out.sentTo,requestedBy:'you',expires:out.expires});setOtp('');}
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
  try{const out=await api<{biometricId:string;code:string;name:string}>(grant,'attendance/dat/rectification/link/verify','POST',{site,id:pending.id,otp:otp.trim()},90_000);
   await onLinked(`Directors' OTP accepted: machine ID ${out.biometricId} is now ${out.code} ${out.name} at ${site}. The attendance below is calculated again from the punches; locked days do not change.`);}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }

 const approval=view?.approval;
 return <section className="rect-otp dat-link" aria-label={`Link machine ID ${biometricId} to an employee`}>
  <h3><Link2/>Link machine ID {biometricId} to an employee<button type="button" className="link-button dat-link-close" aria-label="Close" onClick={onClose}><X/></button></h3>
  {busy==='load'&&<p className="roster-hint">Reading the Employee Master lines of {biometricId}…</p>}
  {view&&view.lines.length===0&&<p role="status" className="roster-warn">No Employee Master record matches ID {biometricId} for {site}. Check the ID in Employee Master. If the employee now uses a different ID, use Old ID → New ID.</p>}
  {view&&view.lines.length===1&&<p role="status" className="roster-hint">ID {biometricId} now matches only {view.lines[0].code} {view.lines[0].name}. No link OTP is needed. Reload attendance to see the latest result.</p>}
  {view&&view.lines.length>1&&<>
   <p className="help-text">ID {biometricId} is on {view.lines.length} Employee Master lines, so its punches have no status. Choose the person who really punches with this ID. After a Director's OTP, every punch of this ID on {site}'s machines counts for that person by the DAT rules. Locked days do not change.</p>
   {view.link&&<p className="roster-saved" role="status">Linked now to <b>{view.link.code} {view.link.name}</b> by {view.link.by}. A new OTP replaces it.</p>}
   <div className="attendance-table"><table aria-label={`Employee Master lines of ${biometricId}`}><thead><tr><th>Link</th><th>Employee ID</th><th>Name</th><th>Site</th><th>Department</th><th>Designation</th><th>Working hours</th><th>Status</th></tr></thead>
    <tbody>{view.lines.map(l=><tr key={l.registerId} className={chosen===l.registerId?'rect-otp-on':undefined}>
     <td><input type="radio" name={`dat-link-${biometricId}`} aria-label={`Link to ${l.code} ${l.name} at ${l.site}`} checked={chosen===l.registerId} disabled={!approval?.canRequest} onChange={()=>{setChosen(l.registerId);setProblem('');}}/></td>
     <td>{l.code||'—'}</td><td>{l.name||'—'}</td><td>{l.site||'—'}</td><td>{l.department||'—'}</td><td>{l.designation||'—'}</td><td>{l.workingHours||'Blank'}</td><td>{l.status||'—'}</td></tr>)}</tbody></table></div>
   {!approval?.canRequest?<p className="roster-warn rect-otp-note" role="status">Only the Office HR of {site}{approval?.officeHr.length?` (${approval.officeHr.join(', ')})`:''} or an HR administrator can link this ID.</p>:<>
    <div className="rect-otp-send">
     <span>Send the OTP request to</span>
     {approval.directors.map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
     <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':pending?'Request a new link OTP':'Request link OTP'}</button>
    </div>
    {pending&&<div className="rect-otp-enter" role="group" aria-label="Enter the Directors' link OTP">
     <p><KeyRound/>Link OTP sent on CMLLHRBOT to {pending.directors.join(', ')} for <b>{biometricId} → {pending.code} {pending.name}</b>, valid till {time(pending.expires)}.</p>
     <input aria-label="Directors' link OTP" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
     <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Verify and link'}</button>
   <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
    </div>}
   </>}
  </>}
  {problem&&<p className="error" role="alert">{problem}</p>}
 </section>;
}

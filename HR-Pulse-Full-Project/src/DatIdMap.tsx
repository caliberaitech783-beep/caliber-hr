import {useEffect,useState} from 'react';
import {FileUp,KeyRound,RefreshCw,Repeat,Send,X} from 'lucide-react';
import {api} from './api';
import {readMapExcel,type MapLine} from './datIdMapExcel';
import './rectification.css';

/* Machine ID map (owner, 16 Dec 2026, Majri OB: "A Form ID should be match with New employee id ... both in Bio-matric and
   Tripcard", and the old IDs of two rejoiners). A machine user ID that is not the person's Employee ID counts, on this
   site's machines only, as the new Employee ID. HR uploads the list (machine ID, new Employee ID); every line is checked
   and shows whom the ID is read as now; one Directors' OTP (Approval Master › Rectification OTP, on CMLLHRBOT) saves it.
   Removing a map needs the OTP too. Locked days do not change. Server: server/dat-rectification.mjs (…/map). */

type Who={code:string;name:string;site:string;status:string};
type Checked={row:number;biometricId:string;employeeId:string;key:string;registerId:string;code:string;name:string;designation:string;status:string;
 readAs:Who[];current:{code:string;name:string}|null;state:'new'|'change'|'same'|'twice'|'error';problem:string};
type SavedMap={key:string;biometricId:string;registerId:string;code:string;name:string;by:string;at:string;live:boolean};
type Pending={id:string;add:{biometricId:string;code:string;name:string}[];remove:{biometricId:string;code:string;name:string}[];directors:string[];requestedBy:string;expires:string};
type Approval={canRequest:boolean;officeHr:string[];directors:{name:string;username:string}[];pending:Pending|null};

const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const STATE:Record<Checked['state'],string>={new:'New map',change:'Changes the map',same:'Mapped already',twice:'Repeated line',error:'Cannot map'};
const readAs=(l:Checked,site:string)=>l.readAs.length?l.readAs.map(r=>`${r.code} ${r.name}${r.site&&r.site!==site?' · '+r.site:''}${r.status?' ('+r.status+')':''}`).join(' / '):'Not in Employee Master';

export default function DatIdMap({grant,site,onClose,onSaved}:{grant:string;site:string;onClose:()=>void;onSaved:(message:string)=>Promise<void>}){
 const [maps,setMaps]=useState<SavedMap[]>([]),[approval,setApproval]=useState<Approval|null>(null),[lines,setLines]=useState<Checked[]|null>(null),[file,setFile]=useState('');
 const [remove,setRemove]=useState<Set<string>>(new Set()),[directors,setDirectors]=useState<Set<string>>(new Set()),[pending,setPending]=useState<Pending|null>(null);
 const [otp,setOtp]=useState(''),[busy,setBusy]=useState('load'),[problem,setProblem]=useState('');
 useEffect(()=>{
  let live=true;setBusy('load');setProblem('');setLines(null);setRemove(new Set());setOtp('');
  api<{maps:SavedMap[];approval:Approval}>(grant,'attendance/dat/rectification/maps?'+new URLSearchParams({site})).then(out=>{
   if(!live)return;
   setMaps(out.maps);setApproval(out.approval);setPending(out.approval.pending);setDirectors(new Set(out.approval.directors.map(d=>d.username)));
  }).catch(e=>{if(live)setProblem((e as Error).message);}).finally(()=>{if(live)setBusy('');});
  return ()=>{live=false;};
 },[grant,site]);

 async function upload(chosen:File|undefined){
  if(!chosen)return;
  setProblem('');setBusy('check');setFile(chosen.name);
  try{
   const asked:MapLine[]=await readMapExcel(chosen);
   const out=await api<{lines:Checked[];maps:SavedMap[];approval:Approval}>(grant,'attendance/dat/rectification/map/check','POST',{site,lines:asked},90_000);
   setLines(out.lines);setMaps(out.maps);setApproval(out.approval);
  }catch(e){setLines(null);setProblem((e as Error).message);}finally{setBusy('');}
 }
 const saving=(lines||[]).filter(l=>l.state==='new'||l.state==='change'),bad=(lines||[]).filter(l=>l.state==='error');
 async function request(){
  setProblem('');
  if(!saving.length&&!remove.size)return setProblem('Nothing to save: upload the file, or tick a map to take away.');
  if(!directors.size)return setProblem('Choose at least one Director.');
  setBusy('request');
  try{const out=await api<{id:string;expires:string;sentTo:string[];add:Pending['add'];remove:Pending['remove']}>(grant,'attendance/dat/rectification/map/otp','POST',
    {site,lines:saving.map(l=>({row:l.row,biometricId:l.biometricId,employeeId:l.employeeId})),remove:[...remove],directors:[...directors]},90_000);
   setPending({id:out.id,add:out.add,remove:out.remove,directors:out.sentTo,requestedBy:'you',expires:out.expires});setOtp('');}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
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
  try{const out=await api<{added:number;removed:number}>(grant,'attendance/dat/rectification/map/verify','POST',{site,id:pending.id,otp:otp.trim()},90_000);
   setOtp('');
   await onSaved(`Directors' OTP accepted: ${out.added} machine ID${out.added===1?'':'s'} mapped${out.removed?`, ${out.removed} map${out.removed===1?'':'s'} taken away`:''} at ${site}. Attendance is calculated again from the punches; locked days do not change.`);}
  catch(e){setOtp('');setProblem((e as Error).message);}finally{setBusy('');}
 }

 const can=Boolean(approval?.canRequest);
 return <section className="rect-otp dat-link dat-map" aria-label={`Machine ID map of ${site}`}>
  <h3><Repeat/>Machine ID map · {site}<button type="button" className="link-button dat-link-close" aria-label="Close" onClick={onClose}><X/></button></h3>
  <p className="help-text">For a person whose machine ID is not their Employee ID (an A-Form No. on the machine, or the old ID of a rejoiner). After a Director's OTP, every punch of that machine ID on {site}'s machines counts for the new Employee ID by the DAT rules, in Other Staff, Rectification, the Final Report and Pulse-II. Other sites are not touched. Locked days do not change.</p>
  {busy==='load'&&<p className="roster-hint">Reading the maps of {site}…</p>}
  {maps.length>0&&<div className="attendance-table"><table aria-label={`Saved machine ID maps of ${site}`}><thead><tr>{can&&<th>Take away</th>}<th>Machine ID</th><th>Counts as</th><th>Name</th><th>Saved by</th><th>On</th></tr></thead>
   <tbody>{maps.map(m=><tr key={m.key} className={remove.has(m.key)?'rect-otp-on':undefined}>
    {can&&<td><input type="checkbox" aria-label={`Take away the map of ${m.biometricId}`} checked={remove.has(m.key)} onChange={e=>setRemove(old=>{const next=new Set(old);if(e.target.checked)next.add(m.key);else next.delete(m.key);return next;})}/></td>}
    <td>{m.biometricId}</td><td>{m.code}{!m.live&&<small className="register-sub dat-warn">line no longer at {site}: not used</small>}</td><td>{m.name}</td><td>{m.by}</td><td>{new Date(m.at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</td></tr>)}</tbody></table></div>}
  {!busy&&!maps.length&&<p className="roster-hint">No machine ID is mapped at {site} yet.</p>}
  {can?<>
   <label className="rect-upload"><FileUp/>{busy==='check'?'Checking…':'Upload map Excel (Machine Punching ID, NEW EMP ID)'}<input type="file" accept=".xlsx,.xls" aria-label="Upload machine ID map Excel" disabled={Boolean(busy)} onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label>
   {lines&&<>
    <p className="roster-saved" role="status">{file}: {lines.length} line{lines.length===1?'':'s'} · {saving.length} to save · {lines.filter(l=>l.state==='same').length} mapped already{bad.length?` · ${bad.length} cannot be mapped (left out)`:''}.</p>
    <div className="attendance-table"><table aria-label="Machine ID map lines"><thead><tr><th>Line</th><th>Machine ID</th><th>Read now as</th><th>New Employee ID</th><th>Name</th><th>Designation</th><th>Result</th></tr></thead>
     <tbody>{lines.map(l=><tr key={l.row} className={l.state==='error'?'rect-otp-bad':l.state==='new'||l.state==='change'?'rect-otp-on':undefined}>
      <td>{l.row}</td><td>{l.biometricId||'—'}</td><td>{readAs(l,site)}</td><td>{l.code||l.employeeId||'—'}</td><td>{l.name||'—'}</td><td>{l.designation||'—'}</td>
      <td><b>{STATE[l.state]}</b>{l.current&&l.state==='change'?<small className="register-sub">was {l.current.code} {l.current.name}</small>:null}{l.problem&&<small className="register-sub">{l.problem}</small>}</td></tr>)}</tbody></table></div>
    {lines.some(l=>l.state!=='error'&&l.readAs.some(r=>r.code&&r.code!==l.code))&&<p className="roster-warn rect-otp-note" role="status">Some machine IDs are read now as another person (Read now as). After the OTP their punches on {site}'s machines go to the new Employee ID instead. Check them before you ask for the OTP.</p>}
   </>}
   {(saving.length>0||remove.size>0)&&<div className="rect-otp-send">
    <span>Send the OTP request to</span>
    {approval!.directors.map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
    <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':`Request OTP for ${saving.length} map${saving.length===1?'':'s'}${remove.size?` and ${remove.size} to take away`:''}`}</button>
   </div>}
   {pending&&<div className="rect-otp-enter" role="group" aria-label="Enter the Directors' map OTP">
    <p><KeyRound/>Map OTP sent on CMLLHRBOT to {pending.directors.join(', ')} for {pending.add.length} map{pending.add.length===1?'':'s'}{pending.remove.length?` and ${pending.remove.length} to take away`:''} ({[...pending.add.map(a=>`${a.biometricId} → ${a.code}`),...pending.remove.map(r=>`${r.biometricId} taken away`)].slice(0,6).join(', ')}{pending.add.length+pending.remove.length>6?' …':''}), valid till {time(pending.expires)}.</p>
    <input aria-label="Directors' map OTP" name={`dat-map-otp-${pending.id}`} autoComplete="off" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
    <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Verify and save the map'}</button>
    <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
   </div>}
  </>:approval&&<p className="roster-warn rect-otp-note" role="status">Only the Office HR of {site}{approval.officeHr.length?` (${approval.officeHr.join(', ')})`:''} or an HR administrator can change the machine ID map.</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
 </section>;
}

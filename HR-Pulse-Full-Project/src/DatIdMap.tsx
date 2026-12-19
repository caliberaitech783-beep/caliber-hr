import {useEffect,useState} from 'react';
import {Download,FileUp,KeyRound,Plus,RefreshCw,Repeat,Send,Trash2,X} from 'lucide-react';
import {api} from './api';
import {downloadExcel} from './excelFiles';
import {readMapExcel,type MapLine} from './datIdMapExcel';
import './rectification.css';

/* Old ID → New ID (owner, 16 Dec 2026, Majri OB: "A Form ID should be match with New employee id", and two rejoiners on
   their old IDs; 18 Dec 2026: "it should be simple as lay person works on it ... not needed the machine ID, just need old
   ID to be merged with new IDs"). A person who still punches with an old ID (an A-Form No., a rejoiner's old number): HR
   types the old ID and the new ID, or uploads them in Excel; every line is checked; one Directors' OTP (Approval Master ›
   Rectification OTP, on CMLLHRBOT) saves them. From then on every punch of the old ID on this site's machines counts for
   the new ID. Undo needs the OTP too. Locked days do not change. Server: server/dat-rectification.mjs (…/map). */

type Who={code:string;name:string;site:string;status:string};
type Checked={row:number;biometricId:string;employeeId:string;key:string;registerId:string;code:string;name:string;designation:string;status:string;
 readAs:Who[];current:{code:string;name:string}|null;state:'new'|'change'|'same'|'twice'|'error';problem:string};
type SavedMap={key:string;biometricId:string;registerId:string;code:string;name:string;by:string;at:string;live:boolean};
type Pending={id:string;add:{biometricId:string;code:string;name:string}[];remove:{biometricId:string;code:string;name:string}[];directors:string[];requestedBy:string;expires:string};
type Approval={canRequest:boolean;officeHr:string[];directors:{name:string;username:string}[];pending:Pending|null};

const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const RESULT:Record<Checked['state'],string>={new:'Ready',change:'Ready (changes the earlier merge)',same:'Already done',twice:'Same as above',error:'Cannot do'};
const ready=(l:Checked)=>l.state==='new'||l.state==='change';
/** Whom the old ID counts as today, when that is somebody else: their punches go to the new ID after the OTP. */
const nowOther=(l:Checked,site:string)=>l.readAs.filter(r=>r.code&&r.code!==l.code).map(r=>`${r.code} ${r.name}${r.site&&r.site!==site?' · '+r.site:''}${r.status?' ('+r.status+')':''}`).join(' / ');

export default function DatIdMap({grant,site,onClose,onSaved}:{grant:string;site:string;onClose:()=>void;onSaved:(message:string)=>Promise<void>}){
 const [maps,setMaps]=useState<SavedMap[]>([]),[approval,setApproval]=useState<Approval|null>(null),[asked,setAsked]=useState<MapLine[]>([]),[lines,setLines]=useState<Checked[]|null>(null);
 const [oldId,setOldId]=useState(''),[newId,setNewId]=useState('');
 const [remove,setRemove]=useState<Set<string>>(new Set()),[directors,setDirectors]=useState<Set<string>>(new Set()),[pending,setPending]=useState<Pending|null>(null);
 const [otp,setOtp]=useState(''),[busy,setBusy]=useState('load'),[problem,setProblem]=useState('');
 useEffect(()=>{
  let live=true;setBusy('load');setProblem('');setLines(null);setAsked([]);setRemove(new Set());setOtp('');
  api<{maps:SavedMap[];approval:Approval}>(grant,'attendance/dat/rectification/maps?'+new URLSearchParams({site})).then(out=>{
   if(!live)return;
   setMaps(out.maps);setApproval(out.approval);setPending(out.approval.pending);setDirectors(new Set(out.approval.directors.map(d=>d.username)));
  }).catch(e=>{if(live)setProblem((e as Error).message);}).finally(()=>{if(live)setBusy('');});
  return ()=>{live=false;};
 },[grant,site]);

 /** Checks the whole list again (the same old ID twice is found only across the list). */
 async function check(list:MapLine[]){
  setAsked(list);setProblem('');
  if(!list.length){setLines(null);return;}
  setBusy('check');
  try{
   const out=await api<{lines:Checked[];maps:SavedMap[];approval:Approval}>(grant,'attendance/dat/rectification/map/check','POST',
    {site,lines:list.map((l,i)=>({...l,row:i+1}))},90_000);
   setLines(out.lines);setMaps(out.maps);setApproval(out.approval);
  }catch(e){setLines(null);setProblem((e as Error).message);}finally{setBusy('');}
 }
 function add(){
  const o=oldId.trim().replace(/\s+/g,''),n=newId.trim().replace(/\s+/g,'').toUpperCase();
  if(!o||!n)return setProblem('Write both: the old ID and the new ID.');
  setOldId('');setNewId('');
  void check([...asked,{row:asked.length+1,biometricId:o,employeeId:n}]);
 }
 async function upload(chosen:File|undefined){
  if(!chosen)return;
  setProblem('');
  try{const file=await readMapExcel(chosen);await check([...asked,...file]);}
  catch(e){setProblem((e as Error).message);}
 }
 const saving=(lines||[]).filter(ready),bad=(lines||[]).filter(l=>l.state==='error');
 async function request(){
  setProblem('');
  if(!saving.length&&!remove.size)return setProblem('Nothing to save: add an old ID and its new ID, or tick a merge to undo.');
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
   await onSaved(`Done: ${out.added} old ID${out.added===1?'':'s'} merged into the new ID${out.removed?`, ${out.removed} merge${out.removed===1?'':'s'} undone`:''} at ${site}. Attendance is worked out again from the punches; locked days do not change.`);}
  catch(e){setOtp('');setProblem((e as Error).message);}finally{setBusy('');}
 }

 const can=Boolean(approval?.canRequest);
 return <section className="rect-otp dat-link dat-map" aria-label={`Old ID to new ID at ${site}`}>
  <h3><Repeat/>Old ID → New ID · {site}<button type="button" className="link-button dat-link-close" aria-label="Close" onClick={onClose}><X/></button></h3>
  <p className="help-text">For a person who still punches with an old ID or A-Form No. Write the old ID and the new ID. After a Director's OTP, all punches of the old ID at {site} count for the new ID.</p>
  {busy==='load'&&<p className="roster-hint">Reading {site}…</p>}
  {maps.length>0&&<div className="attendance-table"><table aria-label={`Old IDs merged at ${site}`}><thead><tr>{can&&<th>Undo</th>}<th>Old ID</th><th>New ID</th><th>Name</th><th>Done by</th><th>On</th></tr></thead>
   <tbody>{maps.map(m=><tr key={m.key} className={remove.has(m.key)?'rect-otp-on':undefined}>
    {can&&<td><input type="checkbox" aria-label={`Undo ${m.biometricId}`} checked={remove.has(m.key)} onChange={e=>setRemove(old=>{const next=new Set(old);if(e.target.checked)next.add(m.key);else next.delete(m.key);return next;})}/></td>}
    <td>{m.biometricId}</td><td>{m.code}{!m.live&&<small className="register-sub dat-warn">no longer at {site}: not used</small>}</td><td>{m.name}</td><td>{m.by}</td><td>{new Date(m.at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</td></tr>)}</tbody></table></div>}
  {!busy&&!maps.length&&<p className="roster-hint">No old ID is merged at {site} yet.</p>}
  {can?<>
   <form className="dat-map-add" onSubmit={e=>{e.preventDefault();add();}}>
    <label>Old ID<input value={oldId} placeholder="e.g. 2329 or CMPL9832" autoComplete="off" onChange={e=>setOldId(e.target.value)}/></label>
    <span aria-hidden="true">→</span>
    <label>New ID<input value={newId} placeholder="e.g. CMLL21808" autoComplete="off" onChange={e=>setNewId(e.target.value)}/></label>
    <button type="submit" disabled={Boolean(busy)}><Plus/>Add</button>
   </form>
   <div className="dat-map-file">
    <span>Many people at once?</span>
    <label className="rect-upload"><FileUp/>Upload Excel<input type="file" accept=".xlsx,.xls" aria-label="Upload Excel of old and new IDs" disabled={Boolean(busy)} onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label>
    <button type="button" className="link-button" onClick={()=>void downloadExcel('Old-ID-to-New-ID',['Old ID','New ID','Name'],[{'Old ID':'CMPL9832','New ID':'CMLL21808','Name':'(optional)'}])}><Download/>Download sample</button>
   </div>
   {busy==='check'&&<p className="roster-hint">Checking…</p>}
   {lines&&<>
    <p className="roster-saved" role="status">{saving.length} ready to save{lines.some(l=>l.state==='same')?` · ${lines.filter(l=>l.state==='same').length} already done`:''}{bad.length?` · ${bad.length} cannot be done (left out)`:''}.</p>
    <div className="attendance-table"><table aria-label="Old IDs to merge"><thead><tr><th>#</th><th>Old ID</th><th>New ID</th><th>Name</th><th>Designation</th><th>Result</th><th>Remove</th></tr></thead>
     <tbody>{lines.map((l,i)=>{const other=nowOther(l,site);return <tr key={i} className={l.state==='error'?'rect-otp-bad':ready(l)?'rect-otp-on':undefined}>
      <td>{i+1}</td><td>{l.biometricId||'—'}</td><td>{l.code||l.employeeId||'—'}</td><td>{l.name||'—'}</td><td>{l.designation||'—'}</td>
      <td><b>{RESULT[l.state]}</b>{l.problem&&<small className="register-sub">{l.problem}</small>}{ready(l)&&other&&<small className="register-sub dat-warn">Today these punches go to {other}</small>}</td>
      <td><button type="button" className="link-button" aria-label={`Remove ${l.biometricId||'line '+(i+1)} from the list`} disabled={Boolean(busy)} onClick={()=>void check(asked.filter((_,j)=>j!==i))}><Trash2/></button></td></tr>;})}</tbody></table></div>
   </>}
   {(saving.length>0||remove.size>0)&&<div className="rect-otp-send">
    <span>Send the OTP to</span>
    {approval!.directors.map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
    <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':`Ask OTP for ${saving.length} ${saving.length===1?'person':'people'}${remove.size?` and ${remove.size} to undo`:''}`}</button>
   </div>}
   {pending&&<div className="rect-otp-enter" role="group" aria-label="Enter the Directors' OTP">
    <p><KeyRound/>OTP sent on CMLLHRBOT to {pending.directors.join(', ')} for {[...pending.add.map(a=>`${a.biometricId} → ${a.code}`),...pending.remove.map(r=>`undo ${r.biometricId}`)].slice(0,6).join(', ')}{pending.add.length+pending.remove.length>6?' …':''}. Valid till {time(pending.expires)}.</p>
    <input aria-label="Directors' OTP" name={`dat-map-otp-${pending.id}`} autoComplete="off" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
    <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Save'}</button>
    <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
   </div>}
  </>:approval&&<p className="roster-warn rect-otp-note" role="status">Only the Office HR of {site}{approval.officeHr.length?` (${approval.officeHr.join(', ')})`:''} or an HR administrator can merge old IDs.</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
 </section>;
}

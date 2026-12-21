import {useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {RefreshCw,Save} from 'lucide-react';
import {api} from './api';
import './rectification.css';
import './approvalMaster.css';

/* Approval Master › Rectification OTP (owner, 29 Nov 2026): for every site of Biometric Attendance › Rectification, the
   Office HR who may request the Directors' OTP and enter it, and the Directors who get it on CMLLHRBOT.
   A site never saved shows the Office HR of Approval Master › Hierarchy until it is saved here. Server: dat-otp-routes.mjs. */

type Director={name:string;username:string};
type Line={site:string;officeHr:string[];directors:Director[];source:'saved'|'hierarchy';updatedBy:string;updatedAt:string};
type Data={rows:Line[];directors:Director[];canWrite:boolean};
type Draft={officeHr:string;directors:Set<string>};

const draftOf=(l:Line):Draft=>({officeHr:l.officeHr.join(', '),directors:new Set(l.directors.map(d=>d.username))});
const when=(at:string)=>at?new Date(at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase():'';

export default function RectificationOtpMaster({grant}:{grant:string}){
 const [data,setData]=useState<Data|null>(null),[drafts,setDrafts]=useState<Map<string,Draft>>(new Map()),[busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[message,setMessage]=useState(''),[find,setFind]=useState('');
 async function load(){
  setBusy(b=>b||'load');
  try{const read=await api<Data>(grant,'attendance/dat/otp-routes');setData(read);setDrafts(new Map(read.rows.map(l=>[l.site,draftOf(l)])));}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 useEffect(()=>{void load();},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const edit=(site:string,change:Partial<Draft>)=>setDrafts(old=>new Map(old).set(site,{...old.get(site)!,...change}));
 async function save(line:Line){
  const d=drafts.get(line.site)!;setProblem('');setMessage('');
  if(!d.directors.size)return setProblem(`Choose at least one Director for ${line.site}.`);
  setBusy(line.site);
  try{await api(grant,'attendance/dat/otp-routes','POST',{site:line.site,officeHr:d.officeHr,directors:[...d.directors]});setMessage(`${line.site}: saved.`);await load();}
  catch(e){setProblem((e as Error).message);setBusy('');}
 }
 const ready=data?.rows.filter(l=>(drafts.get(l.site)?.officeHr||'').trim()).length||0;
 return <section className="data-card rect-otp-master" aria-label="Rectification OTP">
  <div className="am-bar"><div><h2>Rectification OTP</h2></div>{data&&<div><input type="search" className="am-search" data-smart-search aria-label="Find a site" placeholder="Find a site…" value={find} onChange={e=>setFind(e.target.value)}/></div>}</div>
  <p className="help-text">Biometric Attendance › Rectification: Edit is locked. For each site, the Office HR below may select the changes, request the Directors' OTP on CMLLHRBOT and enter it. A site not saved here uses the Office HR of the Trial Hierarchy. Only a head office login (every site) can change this.</p>
  {problem&&<p className="error" role="alert">{problem}</p>}
  {message&&<p className="attendance-success" role="status">{message}</p>}
  {!data?<p className="roster-hint">{busy?'Reading…':''}</p>:<>
   <p className="help-text" role="status">{ready} of {data.rows.length} sites have an Office HR.</p>
   <div className="am-table-wrap"><table className="am-table" aria-label="Rectification OTP route by site">
    <thead><tr><th>Site</th><th>Office HR who can request (Pulse usernames, comma separated)</th><th>Directors who get the OTP</th><th>Status</th>{data.canWrite&&<th><span className="sr-only">Save</span></th>}</tr></thead>
    <tbody>{data.rows.filter(l=>matchesSmartSearch(find,l.site)).map(l=>{const d=drafts.get(l.site)!,set=Boolean(d.officeHr.trim());return <tr key={l.site}>
     <td>{l.site}</td>
     <td>{data.canWrite?<input aria-label={`Office HR for ${l.site}`} value={d.officeHr} placeholder="sanketdeshkar, damini" onChange={e=>edit(l.site,{officeHr:e.target.value})}/>:(l.officeHr.join(', ')||'—')}</td>
     <td>{data.directors.map(x=><label key={x.username} className="rect-otp-director"><input type="checkbox" disabled={!data.canWrite} aria-label={`${x.name} for ${l.site}`} checked={d.directors.has(x.username)}
       onChange={e=>{const next=new Set(d.directors);if(e.target.checked)next.add(x.username);else next.delete(x.username);edit(l.site,{directors:next});}}/>{x.name.split(' ')[0]}</label>)}</td>
     <td><span className={set?'rect-otp-ready':'rect-otp-unset'}>{set?'Ready':'Not set'}</span>
      <small className="register-sub">{l.source==='saved'?`Saved by ${l.updatedBy} · ${when(l.updatedAt)}`:'From Trial Hierarchy, not saved here'}</small></td>
     {data.canWrite&&<td><button type="button" disabled={Boolean(busy)} onClick={()=>void save(l)} aria-label={`Save ${l.site}`}>{busy===l.site?<RefreshCw className="spin"/>:<Save/>}Save</button></td>}
    </tr>;})}</tbody>
   </table></div>
  </>}
 </section>;
}

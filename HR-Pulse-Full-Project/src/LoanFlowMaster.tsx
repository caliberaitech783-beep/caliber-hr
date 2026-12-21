import {useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api} from './api';
import './approvalMaster.css';
/* Approval Master › Loan (owner, 15 Dec 2026: "i need the Loan Hierarchy to be setup here for all locations i.e approval
   flow...office HR to RHR to Director"). One line per site; a site never saved uses the suggested line (Office HR of
   Rectification OTP, the region's RHR, the three Directors). Server: server/loan-flow.mjs. */
type Route={officeHr:string[];rhr:string[];directors:string[]};
type SiteRow={id:string;code:string;name:string;route:Route;source:'saved'|'suggested';ready:boolean;updatedBy:string;updatedAt:string|null};
type Data={canWrite:boolean;sites:SiteRow[]};
type Draft={officeHr:string;rhr:string;directors:string};
const joined=(list:string[])=>list.join(', ');
const filled=(d:Draft)=>Boolean(d.officeHr.trim()&&d.rhr.trim()&&d.directors.trim());
export default function LoanFlowMaster({grant}:{grant:string}){
 const[data,setData]=useState<Data|null>(null),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[find,setFind]=useState(''),[show,setShow]=useState('all');
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(){try{setData(await api<Data>(grant,'loan-flows'));setError('');}catch(e){setError((e as Error).message);}}
 useEffect(()=>{void load();},[grant]);
 /* A line keeps what was typed until that line is saved, so saving one site does not lose another. */
 const draftOf=(s:SiteRow):Draft=>drafts[s.code]||{officeHr:joined(s.route.officeHr),rhr:joined(s.route.rhr),directors:joined(s.route.directors)};
 const edit=(s:SiteRow,change:Partial<Draft>)=>setDrafts(old=>({...old,[s.code]:{...draftOf(s),...change}}));
 async function save(s:SiteRow){
  setBusy(true);setError('');setMessage('');
  try{await api(grant,'loan-flows','POST',{code:s.code,...draftOf(s)});setDrafts(old=>{const next={...old};delete next[s.code];return next;});await load();setMessage(`${s.name}: loan approvers saved.`);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const sites=data?.sites||[];
 const ready=sites.filter(s=>s.ready).length,saved=sites.filter(s=>s.source==='saved').length;
 const shown=sites.filter(s=>matchesSmartSearch(find,s.name)&&(show==='all'||(show==='notset'&&!s.ready)||(show==='suggested'&&s.ready&&s.source==='suggested')||(show==='saved'&&s.source==='saved')));
 return <>
  <section className="data-card" aria-label="Loan approval"><h2>Loan / Advance – Approval flow</h2>
   <ol className="am-route" aria-label="Loan approval route"><li>Office HR (of the site)</li><li>RHR</li><li>Director – final, any one</li></ol>
   <p className="help-text">Every new loan, advance or salary advance in Payroll Management › Loan and Advances goes through these steps of the employee's site. Saved by one of the site's Office HR, it goes straight to the RHR. Any one listed person completes a step; nobody approves an entry they raised. <b>Nothing is deducted from salary until the Director approves.</b> Old loans and the Excel import of old loans stay approved.</p>
   {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  </section>
  {data&&<section className="data-card" aria-label="Loan approvers by location">
   <div className="am-bar"><div><h3>Approvers at every location</h3><span className={`am-pill ${ready===sites.length?'ok':'warn'}`}>{ready} of {sites.length} ready</span> <span className="am-pill">{saved} saved</span></div>
    <div><select aria-label="Show" value={show} onChange={e=>setShow(e.target.value)}><option value="all">All sites</option><option value="notset">Not set</option><option value="suggested">Suggested (not saved)</option><option value="saved">Saved</option></select>
     {' '}<input type="search" className="am-search" data-smart-search aria-label="Find a site" placeholder="Find a site…" value={find} onChange={e=>setFind(e.target.value)}/></div></div>
   <div className="am-table-wrap"><table className="am-table" aria-label="Loan approvers by site">
    <thead><tr><th>Site</th><th>Office HR (comma separated)</th><th>RHR (comma separated)</th><th>Director – final (comma separated)</th><th>Status</th><th><span className="sr-only">Save</span></th></tr></thead>
    <tbody>{shown.map(s=>{const d=draftOf(s),changed=Boolean(drafts[s.code]);return <tr key={s.code}>
     <td><b>{s.name}</b>{s.source==='saved'&&s.updatedBy&&<><br/><small>by {s.updatedBy}</small></>}</td>
     <td><input aria-label={`Office HR for ${s.name}`} disabled={!data.canWrite} value={d.officeHr} onChange={e=>edit(s,{officeHr:e.target.value})}/></td>
     <td><input aria-label={`RHR for ${s.name}`} disabled={!data.canWrite} value={d.rhr} onChange={e=>edit(s,{rhr:e.target.value})}/></td>
     <td><input aria-label={`Director for ${s.name}`} disabled={!data.canWrite} value={d.directors} onChange={e=>edit(s,{directors:e.target.value})}/></td>
     <td><span className={`am-pill ${s.ready?'ok':'warn'}`}>{!s.ready?'Not set':s.source==='saved'?'Saved':'Suggested'}</span></td>
     <td><button type="button" aria-label={`Save ${s.name}`} disabled={busy||!data.canWrite||!filled(d)||(s.source==='saved'&&!changed)} onClick={()=>void save(s)}>Save</button></td>
    </tr>;})}</tbody>
   </table>{!shown.length&&<p className="help-text">No site matches.</p>}</div>
   <p className="help-text"><b>Suggested</b> lines are used as shown until saved: Office HR from Approval Master › Rectification OTP, RHR of the site's region, and the Directors. A site <b>Not set</b> cannot send a loan for approval: fill the empty step and Save.{!data.canWrite&&' Editing needs a head office login (every site).'}</p>
  </section>}
 </>;
}

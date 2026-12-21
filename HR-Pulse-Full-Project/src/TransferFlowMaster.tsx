import {useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api} from './api';
import './approvalMaster.css';
/* Approval Master › Employee Transfer: Site HR (from location) → PM (from location) → Office HR → Regional HR Head → Director. */
type Common={officeHr:string;regionalHrHead:string;directors:string;enabled:boolean;version:number};
type SiteRow={id:string;code:string;name:string;siteHr:string;pm:string};
type Data={canWrite:boolean;common:Common;sites:SiteRow[]};
type Draft={siteHr:string;pm:string};
export default function TransferFlowMaster({grant}:{grant:string}){
 const[data,setData]=useState<Data|null>(null),[common,setCommon]=useState<Common>({officeHr:'',regionalHrHead:'',directors:'',enabled:false,version:0}),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[find,setFind]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(){try{const result=await api<Data>(grant,'transfer-flows');setData(result);setCommon(result.common);setError('');}catch(e){setError((e as Error).message);}}
 useEffect(()=>{void load();},[grant]);
 async function action(fn:()=>Promise<void>,done:string){setBusy(true);setError('');setMessage('');try{await fn();await load();setMessage(done);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 /* A line keeps what was typed until that line is saved, so saving one site does not lose another. */
 const draftOf=(s:SiteRow):Draft=>drafts[s.code]||{siteHr:s.siteHr,pm:s.pm};
 const edit=(s:SiteRow,change:Partial<Draft>)=>setDrafts(old=>({...old,[s.code]:{...draftOf(s),...old[s.code],...change}}));
 const save=(s:SiteRow)=>action(async()=>{await api(grant,'transfer-flows','POST',{scope:'site',code:s.code,...draftOf(s)});setDrafts(old=>{const next={...old};delete next[s.code];return next;});},`${s.name}: approvers saved.`);
 const ready=data?.sites.filter(s=>s.siteHr&&s.pm).length||0;
 const shown=data?.sites.filter(s=>matchesSmartSearch(find,s.name))||[];
 return <>
  <section className="data-card" aria-label="Employee transfer approval"><h2>Employee Transfer – Approval flow</h2>
   <ol className="am-route" aria-label="Transfer approval route"><li>Site HR (from location)</li><li>PM (from location)</li><li>Office HR</li><li>Regional HR Head</li><li>Director – final, any one</li></ol>
   <p className="help-text">Site HR and PM are taken from the employee's <b>current</b> location. Any one listed approver can complete a step. On final approval the employee's posting moves to the destination site and company.</p>
   {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
   {data&&<form onSubmit={e=>{e.preventDefault();void action(async()=>{await api(grant,'transfer-flows','POST',{scope:'common',...common});},'Transfer approvers saved.');}}>
    <h3>Common approvers</h3>
    <div className="am-grid">
     <label>Office HR — comma-separated Pulse usernames<input required value={common.officeHr} onChange={e=>setCommon({...common,officeHr:e.target.value})}/></label>
     <label>Regional HR Head — comma-separated Pulse usernames<input required value={common.regionalHrHead} onChange={e=>setCommon({...common,regionalHrHead:e.target.value})}/></label>
     <label>Directors — comma-separated Pulse usernames (final – any one)<input required value={common.directors} onChange={e=>setCommon({...common,directors:e.target.value})}/></label>
     <label>Enable transfer routing<select value={String(common.enabled)} onChange={e=>setCommon({...common,enabled:e.target.value==='true'})}><option value="false">No — transfers stay as drafts</option><option value="true">Yes</option></select></label>
    </div>
    <div className="am-foot"><button className="primary" disabled={busy||!data.canWrite}>Save common approvers</button></div>
   </form>}
  </section>
  {data&&<section className="data-card" aria-label="Approvers by location">
   <div className="am-bar"><div><h3>Approvers at the “from” location</h3><span className={`am-pill ${ready?'ok':'warn'}`}>{ready} of {data.sites.length} ready</span></div><div><input type="search" className="am-search" data-smart-search aria-label="Find a site" placeholder="Find a site…" value={find} onChange={e=>setFind(e.target.value)}/></div></div>
   <div className="am-table-wrap"><table className="am-table" aria-label="Transfer approvers by site">
    <thead><tr><th>Site</th><th>Site HR (comma separated)</th><th>PM (comma separated)</th><th>Status</th><th><span className="sr-only">Save</span></th></tr></thead>
    <tbody>{shown.map(s=>{const d=draftOf(s),set=Boolean(s.siteHr&&s.pm);return <tr key={s.code}>
     <td><b>{s.name}</b></td>
     <td><input aria-label={`Site HR for ${s.name}`} disabled={!data.canWrite} value={d.siteHr} onChange={e=>edit(s,{siteHr:e.target.value})}/></td>
     <td><input aria-label={`PM for ${s.name}`} disabled={!data.canWrite} value={d.pm} onChange={e=>edit(s,{pm:e.target.value})}/></td>
     <td><span className={`am-pill ${set?'ok':'warn'}`}>{set?'Ready':'Not set'}</span></td>
     <td><button type="button" aria-label={`Save ${s.name}`} disabled={busy||!data.canWrite||!d.siteHr.trim()||!d.pm.trim()} onClick={()=>void save(s)}>Save</button></td>
    </tr>;})}</tbody>
   </table></div>
   <p className="help-text">{ready?'Transfers from a location without both Site HR and PM cannot be submitted.':'No location has Site HR and PM yet — transfers from a location without them cannot be submitted.'}{!data.canWrite&&' Editing needs unrestricted site access.'}</p>
  </section>}
 </>;
}

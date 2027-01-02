import {useEffect,useMemo,useState} from 'react';
import {api} from './api';
import {counted,inYear,overdue} from '../server/letter-rules.mjs';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {siteIdChoices} from './offeredSites';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {TYPES,about,act,siteShown,typeName,type Register,type RegisterLetter} from './letters';
import {dmy} from './MasterParts';

/* Official Correspondence › Letter register (owner, 2 Jan 2027): how many letters each employee has received, by type. */
type Line={number:string;employeeId:string;name:string;site:string;designation:string;left:boolean;letters:RegisterLetter[];total:number;last:string};
type Blank={employeeId:string;name:string;site:string;designation:string};
type Show='with'|'three'|'late'|'none'|'drafts';
export default function LetterRegister({grant,stamp,show:first,onPerson,onPrepared,onChanged}:{grant:string;stamp:number;show:Show;onPerson:(id:string,type?:string)=>void;onPrepared:(id:string)=>void;onChanged:()=>void}){
 const[data,setData]=useState<Register|null>(null),[site,setSite]=useState(''),[type,setType]=useState(''),[show,setShow]=useState<Show>(first),[find,setFind]=useState(''),[error,setError]=useState(''),[none,setNone]=useState<Blank[]|null>(null),[busy,setBusy]=useState('');
 useEffect(()=>{let live=true;setError('');api<Register>(grant,'hr-letters',undefined,undefined,60000).then(r=>{if(live)setData(r);}).catch(e=>{if(live)setError((e as Error).message);});return()=>{live=false;};},[grant,stamp]);
 useEffect(()=>setShow(first),[first]);
 useEffect(()=>{if(show!=='none'||!site){setNone(null);return;}let live=true;setNone(null);api<{people:Blank[]}>(grant,'hr-letters?view=none&site='+encodeURIComponent(site),undefined,undefined,60000).then(r=>{if(live)setNone(r.people);}).catch(e=>{if(live)setError((e as Error).message);});return()=>{live=false;};},[show,site,stamp]);
 const today=data?.today||'',choices=siteIdChoices(data?.sites||[]),siteName=choices.find(s=>s.value===site)?.label||'';
 const people=useMemo(()=>{const map=new Map<string,Line>();
  for(const l of data?.letters||[]){let line=map.get(l.number);if(!line)map.set(l.number,line={number:l.number,...l.person,site:siteShown(l.person.site),letters:[],total:0,last:''});line.letters.push(l);if(counted(l)){line.total++;if(l.date>line.last)line.last=l.date;}}
  return [...map.values()];},[data]);
 const here=people.filter(p=>(!siteName||p.site===siteName)&&matchesSmartSearch(find,p.employeeId,p.name,p.site,p.designation)),has={with:(p:Line)=>p.letters.length>0,three:(p:Line)=>p.letters.filter(l=>inYear(l,today)).length>=3,late:(p:Line)=>p.letters.some(l=>overdue(l,today))};
 const count=(p:Line,t:string)=>p.letters.filter(l=>counted(l)&&l.type===t).length;
 const lines=show==='none'||show==='drafts'?[]:here.filter(has[show]).filter(p=>!type||count(p,type)>0);
 const table=useTableSort(lines,(p:Line,key:string)=>key.length===3?count(p,key):p[key as 'name'],{key:'total',direction:'desc'});
 const drafts=(data?.drafts||[]).filter(l=>(!siteName||siteShown(l.person.site)===siteName)&&(!type||l.type===type)&&matchesSmartSearch(find,l.employeeId,l.employeeName,l.site));
 const TILES:[Show,string,number|string][]=[['with','With letters',here.filter(has.with).length],['three','3 or more in 12 months',here.filter(has.three).length],['late','Reply overdue',here.filter(has.late).length],['none','No letters',none?none.length:''],['drafts','Drafts to approve',drafts.length]];
 async function discard(l:RegisterLetter){
  if(!window.confirm(`Discard the draft ${typeName(l.type).toLowerCase()} of ${l.employeeName}?`))return;
  setBusy(l.id);setError('');try{await act(grant,{action:'discard',id:l.id});onChanged();}catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 return <section className="mp-card lt-register"><h2>Letter register</h2>
  <div className="lt-row"><select aria-label="Site" value={site} onChange={e=>setSite(e.target.value)}><option value="">All sites</option>{choices.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select>
   <select aria-label="Letter type" value={type} onChange={e=>setType(e.target.value)}><option value="">All letter types</option>{TYPES.map(([t,name])=><option key={t} value={t}>{name}</option>)}</select>
   <input type="search" data-smart-search aria-label="Search the register" placeholder="Search ID, name or designation" value={find} onChange={e=>setFind(e.target.value)}/></div>
  {error&&<p className="error" role="alert">{error}</p>}{!data&&!error&&<p className="mp-note" role="status">Reading the letters…</p>}
  {data&&<><div className="lt-tiles">{TILES.map(([k,label,n])=><button key={k} type="button" aria-pressed={show===k} onClick={()=>setShow(k)}><b>{n}</b>{label}</button>)}</div>
   {show==='none'?!site?<p className="mp-note">Choose a site to see its working employees with no letter.</p>:!none?<p className="mp-note" role="status">Reading the employees…</p>
     :<div className="table-scroll" role="region" aria-label={`Employees of ${siteName} with no letter`} tabIndex={0}><table className="mp-table" data-smart-print-list="letter-none"><thead><tr><th>Employee ID</th><th>Name</th><th>Designation</th><th>Site</th></tr></thead>
      <tbody>{none.filter(p=>matchesSmartSearch(find,p.employeeId,p.name,p.designation)).map(p=><tr key={p.employeeId}><td>{p.employeeId}</td><td>{p.name}</td><td>{p.designation}</td><td>{siteShown(p.site)}</td></tr>)}</tbody></table></div>
    :show==='drafts'?drafts.length?<div className="table-scroll" role="region" aria-label="Drafts to approve" tabIndex={0}><table className="mp-table" data-smart-print-list="letter-drafts"><thead><tr><th>Employee ID</th><th>Name</th><th>Site</th><th>Letter</th><th>Details</th><th>Batch</th><th>Prepared by</th><th>Actions</th></tr></thead>
      <tbody>{drafts.map(l=><tr key={l.id}><td>{l.employeeId}</td><td>{l.employeeName}</td><td>{siteShown(l.site)}</td><td>{typeName(l.type)}</td><td>{about(l)}</td><td>{l.batch}</td><td>{l.issuedBy}</td>
       <td><div className="lt-acts"><button type="button" className="mp-ghost mp-small" aria-label={`Approve and issue: ${l.employeeName}`} onClick={()=>onPrepared(l.id)}>Approve and issue</button><button type="button" className="mp-ghost mp-small" aria-label={`Discard draft of ${l.employeeName}`} disabled={busy===l.id} onClick={()=>void discard(l)}>Discard</button></div></td></tr>)}</tbody></table></div>:<p className="mp-note">No draft is waiting.</p>
    :table.sorted.length?<div className="table-scroll" role="region" aria-label="Letter register" tabIndex={0}><table className="mp-table lt-matrix" data-smart-print-list="letter-register"><thead><tr>
      {([['employeeId','Employee ID'],['name','Name'],['site','Site']] as const).map(([k,label])=><SortableHeader key={k} sortKey={k} label={label} sort={table.sort} onSort={table.onSort}/>)}
      <SortableHeader sortKey="total" label="Total" sort={table.sort} onSort={table.onSort}/><SortableHeader sortKey="last" label="Last letter" sort={table.sort} onSort={table.onSort}/>{TYPES.map(([t,name])=><SortableHeader key={t} sortKey={t} label={name} sort={table.sort} onSort={table.onSort}/>)}</tr></thead>
      <tbody>{table.sorted.map(p=><tr key={p.number}><td>{p.employeeId}</td><td><button type="button" className="lt-link" onClick={()=>onPerson(p.employeeId)}>{p.name}</button>{p.left&&<div className="mp-dim">has left</div>}</td><td>{p.site}</td><td className="lt-n"><b>{p.total}</b></td><td>{dmy(p.last)||'None'}</td>
       {TYPES.map(([t,name])=>{const n=count(p,t);return <td key={t} className="lt-n">{n?<button type="button" className="lt-link" title={`${name}: see them`} onClick={()=>onPerson(p.employeeId,t)}><b>{n}</b></button>:<span className="mp-dim">0</span>}</td>;})}</tr>)}</tbody></table></div>
    :<p className="mp-note">{data.letters.length?'Nobody here.':'No letter has been issued yet.'}</p>}
   {show!=='none'&&show!=='drafts'&&!!table.sorted.length&&<p className="mp-note">Press a number to see those letters. Withdrawn letters are not counted.</p>}</>}
 </section>;
}

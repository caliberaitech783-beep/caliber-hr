import {useEffect,useMemo,useState} from 'react';
import {ChevronDown,ChevronUp,ShieldCheck} from 'lucide-react';
import {api} from './api';
import type {ListSpec} from './Dashboard';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {checkedAt} from './LicenceUpdate';
import ParivahanBox,{openShot,type ParivahanDone} from './ParivahanCheck';

/* The Parivahan check list of Serial No. 4 (owner, 23 Dec 2026, docs/Parivahan-Check-Preview.html question 4: "Yes,
   build it"): every driver and operator of the login's sites, due first (never checked, checked more than 6 months ago,
   or another DL number since), heavy-vehicle drivers first, then licences expired or expiring within 6 months, then the
   rest, checked longest ago last. Check on Parivahan opens the box under the list; after a save the next due line opens.
   Closed, and nothing read, until it is clicked. Server: licence-update.mjs (parivahanList). */
type Last={word:string;tone:'good'|'warn'|'bad'|'plain';by:string;at:string;source:string;sourceLabel:string;due:string;dueLabel:string;shot:string;notes?:string[]};
type Line={id:string;code:string;name:string;site:string;designation:string;dlNo:string;dlTill:string;dlTillLabel:string;heavy:boolean;expiring:boolean;dob:boolean;due:boolean;why:string;consent?:boolean;last:Last|null};
type List={today:string;url:string;days:number;count:{all:number;toCheck:number;verified:number;differs:number;problem:number;noDob:number;noDl:number};rows:Line[]};
const SHOWS=[['due','To check'],['problem','Problem'],['differs','Differs'],['verified','Verified'],['nodob','No date of birth'],['all','All']] as const;
type Show=typeof SHOWS[number][0];
const PAGE=100;
const problem=(last:Last|null)=>Boolean(last&&(last.tone==='bad'||last.word==='No transport class'));
const fits=(row:Line,show:Show)=>show==='all'?true:show==='nodob'?!row.dob:show==='due'?row.due&&row.dob&&Boolean(row.dlNo)
  :row.due||!row.last?false:show==='problem'?problem(row.last):show==='differs'?row.last.tone==='warn'&&!problem(row.last):row.last.tone==='good';

function Mark({grant,row}:{grant:string;row:Line}){
  const [error,setError]=useState('');
  if(!row.dob)return <span className="dash-zero">No date of birth on record<small>Add it in Employee Master › Edit</small></span>;
  if(!row.dlNo)return <span className="dash-zero">No DL number on record<small>Enter it with Update licence</small></span>;
  if(!row.last)return <span className="dash-zero">Not checked</span>;
  const tone=row.last.tone==='good'?'good':row.last.tone==='bad'?'bad':'warn';
  return <span className="dash-licmark"><span className={'pv-chip '+tone}>{row.last.word}</span>
    <small>{row.last.source==='PARIVAHAN'?'Parivahan':'Transport dept. service'} · {checkedAt(row.last.at)}{row.last.by?` · ${row.last.by}`:''}</small>
    {row.due?<small>Due again: {row.last.source==='PARIVAHAN'?'checked more than 6 months ago':'not checked on Parivahan yet'}</small>:row.last.dueLabel&&<small>Due again {row.last.dueLabel}</small>}
    {row.last.shot&&<button type="button" className="pv-shotlink" onClick={()=>{setError('');openShot(grant,row.last?.shot||'').catch(problem=>setError((problem as Error).message));}}>Screenshot</button>}
    {error&&<small className="error">{error}</small>}</span>;
}

export default function ParivahanList({grant,refresh,open}:{grant:string;refresh:number;open:(spec:ListSpec)=>void}){
  const [shown,setShown]=useState(false),[data,setData]=useState<List|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [show,setShow]=useState<Show>('due'),[site,setSite]=useState(''),[find,setFind]=useState(''),[limit,setLimit]=useState(PAGE),[checking,setChecking]=useState(''),[said,setSaid]=useState('');
  useEffect(()=>{
    if(!shown)return;
    let live=true;setBusy(true);setError('');
    api<List>(grant,'licence-updates?parivahan=1','GET',undefined,60_000).then(out=>{if(live)setData(out);}).catch(problem=>{if(live)setError((problem as Error).message);}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[grant,shown,refresh]);
  useEffect(()=>{setLimit(PAGE);},[show,site,find]);
  const sites=useMemo(()=>[...new Set((data?.rows||[]).map(row=>row.site))].sort(),[data]);
  const needle=find.trim();
  const rows=useMemo(()=>(data?.rows||[]).filter(row=>(!site||row.site===site)&&fits(row,show)&&matchesSmartSearch(needle,row.code,row.name,row.designation,row.site,row.dlNo,row.why,row.last?.word||'')),[data,site,show,needle]);
  /* After a save the line shows what Parivahan said and the next line still to check opens. */
  function saved(person:string,check:ParivahanDone){
    const last:Last={word:check.word,tone:check.tone,by:check.by||'',at:check.at||new Date().toISOString(),source:'PARIVAHAN',sourceLabel:check.sourceLabel||'',due:check.due||'',dueLabel:(check.due||'').split('-').reverse().join('-'),shot:check.shot||'',notes:check.notes};
    setData(current=>current?{...current,rows:current.rows.map(row=>row.id===person?{...row,due:false,last}:row)}:current);
    const at=rows.findIndex(row=>row.id===person),next=rows.slice(at+1).find(row=>row.due&&row.dob&&row.dlNo);
    setSaid(`${rows[at]?.code||''} ${rows[at]?.name||''}: ${check.word}.${next?` Next: ${next.code} ${next.name}.`:''}`.trim());
    setChecking(next?next.id:'');
  }
  const count=data?.count;
  return <section className="pv-list" aria-label="Parivahan check list">
    <button type="button" className="pv-head" aria-expanded={shown} onClick={()=>setShown(value=>!value)}>
      <ShieldCheck aria-hidden="true"/><span><b>Parivahan check list</b><small>Check each driver's and operator's licence free on Parivahan Sarathi's DL Search, with a screenshot as proof. Heavy-vehicle drivers first.</small></span>
      {shown?<ChevronUp aria-hidden="true"/>:<ChevronDown aria-hidden="true"/>}</button>
    {shown&&<div className="pv-body">
      {busy&&!data&&<p role="status">Reading the drivers and operators…</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      {data&&count&&<>
        <div className="pv-counts" role="group" aria-label="Show">{SHOWS.map(([key,label])=>{const n=key==='due'?count.toCheck:key==='problem'?count.problem:key==='differs'?count.differs:key==='verified'?count.verified:key==='nodob'?count.noDob:count.all;
          return <button key={key} type="button" aria-pressed={show===key} onClick={()=>setShow(key)}>{label} <b>{n.toLocaleString('en-IN')}</b></button>;})}</div>
        <div className="dash-ptools">
          <select aria-label="Site" value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{sites.map(one=><option key={one}>{one}</option>)}</select>
          <input type="search" aria-label="Search the Parivahan check list" data-smart-search placeholder="Search name, code, DL number…" value={find} onChange={event=>setFind(event.target.value)}/>
          <span>{rows.length.toLocaleString('en-IN')} shown</span>
        </div>
        {said&&<p className="dash-lic-done" role="status">{said}</p>}
        {checking&&<ParivahanBox key={checking} grant={grant} person={checking} onClose={()=>setChecking('')} onSaved={saved}/>}
        {rows.length?<div className="pv-scroll"><table className="pv-table" data-smart-print="print"><thead><tr><th>Order</th><th>Employee</th><th>Site</th><th>Licence on record</th><th>Checked on Parivahan</th><th aria-label="Action"></th></tr></thead>
          <tbody>{rows.slice(0,limit).map((row,index)=><tr key={row.id} className={checking===row.id?'pv-on':''}>
            <td>{index+1}<small>{row.why}</small></td>
            <td><button type="button" className="pv-name" onClick={()=>open({k:'person',id:row.id})}>{row.name}</button><small>{row.code}{row.designation?` · ${row.designation}`:''}</small><small className={row.consent?'pv-consent on':'pv-consent'}>{row.consent?'Signed consent on record':'No signed consent: upload it in Employee Master › Statutory & Licence'}</small></td>
            <td>{row.site}</td>
            <td>{row.dlNo||'—'}<small>valid upto {row.dlTillLabel||'not entered'}</small></td>
            <td><Mark grant={grant} row={row}/></td>
            <td><button type="button" className={'pv-go'+(row.due?' main':'')} disabled={!row.dob||!row.dlNo} onClick={()=>{setSaid('');setChecking(row.id);}}>{row.last?'Check again':'Check on Parivahan'}</button></td>
          </tr>)}</tbody></table></div>:<p className="dash-empty">Nobody is in this part of the list.</p>}
        {rows.length>limit&&<button type="button" className="pv-more" onClick={()=>setLimit(value=>value+PAGE)}>Show {Math.min(PAGE,rows.length-limit)} more of {(rows.length-limit).toLocaleString('en-IN')}</button>}
        <p className="dash-note">A check is recorded by hand: HR Pulse never opens Parivahan by itself and never types its captcha. It counts {Math.round(data.days/30)} months; a licence changed on record comes back at once. Expired, suspended, not found or no transport class is told to the site's PM and the RHR on CMLLHRBOT. Nothing on record is changed by a check: a renewal is entered with Update licence (RHR's OTP).</p>
      </>}
    </div>}
  </section>;
}

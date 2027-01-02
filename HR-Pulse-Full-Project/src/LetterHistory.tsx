import {useEffect,useState,type FormEvent} from 'react';
import {api} from './api';
import {NEEDS_REPLY,REPLIES,awaiting,counted,inYear,overdue,replyDue,tally} from '../server/letter-rules.mjs';
import {LetterWindow} from './LetterPaper';
import {TYPES,about,act,numberOf,readPerson,siteShown,typeName,type GetForm,type Letter,type PersonView} from './letters';
import {dmy} from './MasterParts';

/* Official Correspondence › Employee history (owner, 2 Jan 2027: "I want to see the history of that employee, also what all notices
   and how many time the notice has been given to him"). */
const STAGES=['SCN','CHS','ENQ','SSC','TER'];
type Found={employeeId:string;name:string;site:string;designation:string};
export default function LetterHistory({grant,person,type,form,onChanged,onSingle}:{grant:string;person:string;type:string;form:GetForm;onChanged:()=>void;onSingle:(id:string)=>void}){
 const[find,setFind]=useState(person),[view,setView]=useState<PersonView|null>(null),[found,setFound]=useState<Found[]|null>(null),[only,setOnly]=useState(type);
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[open,setOpen]=useState(''),[work,setWork]=useState<{id:string;kind:'reply'|'withdraw'}|null>(null);
 const[reply,setReply]=useState(REPLIES[0]),[on,setOn]=useState(''),[reason,setReason]=useState('');
 async function load(id:string,keep=''){
  setBusy(true);setError('');setFound(null);setWork(null);
  try{const r=await readPerson(grant,id);setView(r);setOnly(keep);setOn(r.today);if(r.person)setFind(r.person.employeeId);}
  catch(e){setError((e as Error).message);setView(null);}finally{setBusy(false);}
 }
 useEffect(()=>{if(person)void load(person,type);},[person,type]);
 async function search(event:FormEvent){
  event.preventDefault();const text=find.trim();if(!text)return;
  if(numberOf(text)&&/^(c[a-z]{2,3})?[\s-]?\d+$/i.test(text)){await load(text);return;}
  setBusy(true);setError('');setView(null);
  try{const r=await api<{rows:(Found&{source?:string})[]}>(grant,`employee-master-register?${new URLSearchParams({site:'',search:text,page:'1'})}`);setFound(r.rows.filter(x=>x.source!=='trial'&&numberOf(x.employeeId)));}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function save(l:Letter){
  setBusy(true);setError('');
  try{await act(grant,work!.kind==='reply'?{action:'reply',id:l.id,replyStatus:reply,replyDate:reply===REPLIES[2]?'':on}:{action:'withdraw',id:l.id,reason});setReason('');onChanged();await load(view!.person!.employeeId,only);}
  catch(e){setError((e as Error).message);setBusy(false);}
 }
 const p=view?.person,all=view?.letters||[],today=view?.today||'',live=all.filter(counted),year=live.filter(l=>inYear(l,today)),late=live.filter(l=>overdue(l,today)),counts=tally(live),stages=new Set(live.map(l=>l.type));
 const shown=all.filter(l=>!only||l.type===only),times=(l:Letter)=>live.filter(x=>x.type===l.type&&(x.date<l.date||(x.date===l.date&&x.issuedAt<=l.issuedAt))).length;
 return <section className="mp-card lt-history"><h2>Employee history</h2>
  <form className="lt-row" aria-label="Find the employee" onSubmit={e=>void search(e)}><label>Employee ID or name <input aria-label="Employee ID or name" data-smart-search value={find} maxLength={80} placeholder="CMLL12345" onChange={e=>setFind(e.target.value)}/></label><button className="primary mp-add" disabled={busy||!find.trim()}>{busy?'Reading…':'Show history'}</button></form>
  {error&&<p className="error" role="alert">{error}</p>}
  {found&&(found.length?<ul className="lt-found" aria-label="Employees found">{found.map(x=><li key={x.employeeId+x.site}><button type="button" className="lt-link" onClick={()=>void load(x.employeeId)}><b>{x.name}</b></button> {x.employeeId} · {x.designation} · {siteShown(x.site)}</li>)}</ul>:<p className="mp-note">No employee matches.</p>)}
  {view&&!p&&<p className="mp-note">{view.problem||'Not found in Employee Master'}. No letter is kept for this Employee ID.</p>}
  {view&&p&&<>
   <h3>{p.name}</h3><p className="mp-note">{[p.employeeId,[p.designation,p.department].filter(Boolean).join(', '),siteShown(p.site),p.sourceValues.JOININGDATE&&`joined ${p.sourceValues.JOININGDATE}`,p.left&&'has left'].filter(Boolean).join(' · ')}</p>
   {view.problem&&<p className="mp-note">{view.problem}.</p>}
   <p className={`lt-sum${year.length>=3||late.length?' bad':''}`}><b>{live.length} letter{live.length===1?'':'s'} in all, {year.length} in the last 12 months.</b> {Object.entries(tally(year)).map(([t,n])=>`${n} × ${typeName(t)}`).join(', ')}{late.length?<b> · {late.length} repl{late.length===1?'y':'ies'} overdue</b>:null}</p>
   {!!all.length&&<><h3>How many times each notice was given</h3>
    <div className="lt-tiles"><button type="button" aria-pressed={!only} onClick={()=>setOnly('')}><b>{live.length}</b>All</button>{TYPES.filter(([t])=>all.some(l=>l.type===t)).map(([t,name])=><button key={t} type="button" aria-pressed={only===t} onClick={()=>setOnly(t)}><b>{counts[t]||0}</b>{name}</button>)}</div>
    <div className="lt-row lt-stage"><b>Disciplinary stage:</b>{STAGES.map(t=><span key={t} className={`mp-chip ${stages.has(t)?'ok':'grey'}`}>{stages.has(t)?'✓ ':''}{typeName(t)}</span>)}</div>
    <div className="table-scroll" role="region" aria-label={`Letters of ${p.name}`} tabIndex={0}><table className="mp-table" data-smart-print-list="letter-history"><thead><tr><th>Date</th><th>Letter</th><th>Time given</th><th>Ref. no.</th><th>Details</th><th>Employee’s reply</th><th>Issued by</th><th>Actions</th></tr></thead>
     <tbody>{shown.map(letterRow)}</tbody></table></div></>}
   {!all.length&&<p className="lt-ok">No letters have been given to this employee.</p>}
   <div className="lt-row"><button type="button" className="mp-ghost" onClick={()=>onSingle(p.employeeId)}>Give a letter to this employee</button></div></>}
  {open&&<LetterWindow grant={grant} id={open} form={form} onClose={()=>setOpen('')}/>}
 </section>;

 function letterRow(l:Letter){
  const mine=work?.id===l.id?work.kind:'',toggle=(kind:'reply'|'withdraw')=>{setReason('');setWork(mine===kind?null:{id:l.id,kind});};
  return <tr key={l.id} className={l.withdrawn?'mp-off':''}><td>{dmy(l.date)}</td><td><b>{typeName(l.type)}</b></td><td>{l.withdrawn?'Withdrawn, not counted':times(l)}</td><td>{l.ref}</td>
   <td>{about(l)}{l.withdrawn&&<div>Withdrawn on {dmy(l.withdrawnOn)}: {l.withdrawReason}</div>}{!!l.emails?.length&&<div className="mp-dim">Emailed to {l.emails[l.emails.length-1].to}</div>}</td>
   <td>{l.withdrawn||!NEEDS_REPLY.includes(l.type)?'Not needed':l.replyStatus?<>{l.replyStatus}{l.replyDate&&<div className="mp-dim">{dmy(l.replyDate)}</div>}</>:<><span className={`mp-chip ${overdue(l,today)?'warn':'amber'}`}>{overdue(l,today)?'Overdue':'Waiting'}</span>{replyDue(l)&&<div className="mp-dim">due {dmy(replyDue(l))}</div>}</>}
    {mine==='reply'&&replyBox(l)}</td>
   <td>{l.issuedBy}{l.batch&&<div className="mp-dim">{l.batch}</div>}{l.imported&&<div className="mp-dim">sent from a PC</div>}</td>
   <td><div className="lt-acts"><button type="button" className="mp-ghost mp-small" aria-label={`Open letter ${l.ref}`} onClick={()=>setOpen(l.id)}>Open letter</button>
    {counted(l)&&NEEDS_REPLY.includes(l.type)&&<button type="button" className="mp-ghost mp-small" aria-label={`Record reply to ${l.ref}`} onClick={()=>toggle('reply')}>{awaiting(l)?'Record reply':'Change reply'}</button>}
    {counted(l)&&<button type="button" className="mp-ghost mp-small" aria-label={`Withdraw ${l.ref}`} onClick={()=>toggle('withdraw')}>Withdraw</button>}</div>{mine==='withdraw'&&withdrawBox(l)}</td></tr>;
 }
 function replyBox(l:Letter){return <div className="lt-edit"><select aria-label="Reply" value={reply} onChange={e=>setReply(e.target.value)}>{REPLIES.map(x=><option key={x}>{x}</option>)}</select>
  {reply!==REPLIES[2]&&<input type="date" aria-label="Reply date" min={l.date} max={today} value={on} onChange={e=>setOn(e.target.value)}/>}<button type="button" className="primary mp-add" disabled={busy} onClick={()=>void save(l)}>Save reply</button></div>;}
 function withdrawBox(l:Letter){return <div className="lt-edit"><input aria-label="Why is it withdrawn?" placeholder="Why is it withdrawn?" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
  <button type="button" className="primary mp-add" disabled={busy||reason.trim().length<5} onClick={()=>void save(l)}>Withdraw this letter</button><small>It stays in the history with the reason and is no longer counted.</small></div>;}
}

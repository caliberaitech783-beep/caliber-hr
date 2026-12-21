import {useEffect,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Fingerprint,Plus,RefreshCw,Search} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel,dayGap,dmy} from './MasterParts';
import './shift-master.css';

/* Biometric Exception Master (owner, 28 Nov 2026): employees taken from Employee Master by Employee ID who are exempt
   from biometric punching. The attendance register marks them present by itself (server/biometric-exceptions.mjs).
   Rebuilt 12 Dec 2026 (owner: "rebuild all this 4 tabs"): status filters with counts in place of the Show removed tick
   box, a search inside the list, a full-width list with a status on every line, and Add / Remove in a side panel.
   What is sent to the server and the rules are unchanged. */
type Entry={id:string;employeeId:string;name:string;site:string;department:string;designation:string;fromDate:string;toDate:string;reason:string;
 addedBy:string;addedAt:string;removedBy:string;removedAt:string|null;removeReason:string};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string;onList:boolean;driver:boolean};
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
/* From date and To date (owner, 3 Dec 2026): an entry may end by itself on its To date; blank = until removed. */
const upTo=(entry:Entry)=>entry.removedAt&&entry.toDate&&entry.toDate<entry.fromDate?'No day (taken back)':entry.toDate?dmy(entry.toDate):'Until removed';
const inForce=(entry:Entry,today:string)=>!entry.removedAt&&(!entry.toDate||!today||entry.toDate>=today);
const SOON_DAYS=7;
type State='On the list'|'Ending soon'|'Ended'|'Removed';
export function exceptionState(entry:Entry,today:string):State{
 if(entry.removedAt)return 'Removed';
 if(!inForce(entry,today))return 'Ended';
 return entry.toDate&&today&&dayGap(today,entry.toDate)<=SOON_DAYS?'Ending soon':'On the list';
}
const TONE:Record<State,string>={'On the list':'ok','Ending soon':'amber',Ended:'grey',Removed:'warn'};
type Filter=State|'All';
/* One-click heading sorting (owner, 30 Nov 2026, sorting audit). Sr. No. and Actions stay plain; Sr. No. counts in the order shown. */
const COLUMNS=[['Employee ID','employeeId'],['Name','name'],['Site / office','site'],['Exempt from','fromDate'],['Exempt up to','toDate'],['Status','state'],['Reason','reason'],['Added by','addedBy']] as const;

export default function BiometricExceptionMaster({grant}:{grant:string}){
 const[entries,setEntries]=useState<Entry[]>([]),[today,setToday]=useState(''),[filter,setFilter]=useState<Filter>('On the list'),[query,setQuery]=useState('');
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[adding,setAdding]=useState(false),[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null),[panelError,setPanelError]=useState('');
 const[fromDate,setFromDate]=useState(''),[toDate,setToDate]=useState(''),[reason,setReason]=useState('');
 const[removing,setRemoving]=useState<Entry|null>(null),[removeReason,setRemoveReason]=useState('');
 /* Removed entries are read from the server only when they are asked for, as before. */
 const showRemoved=filter==='Removed'||filter==='All';
 async function load(removed=showRemoved){
  setLoading(true);setError('');
  try{const result=await api<{entries:Entry[];today:string}>(grant,'biometric-exceptions'+(removed?'?removed=1':''));setEntries(result.entries);setToday(result.today);setFromDate(current=>current||result.today);}
  catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load(showRemoved);},[grant,showRemoved]);
 async function search(event:FormEvent){
  event.preventDefault();
  const text=find.trim();
  if(text.length<2){setPanelError('Type an Employee ID or at least two letters of the name.');return;}
  setBusy(true);setPanelError('');setPicked(null);
  try{setPeople((await api<{employees:Person[]}>(grant,'biometric-exceptions?find='+encodeURIComponent(text))).employees);}
  catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 const closeAdd=()=>{setAdding(false);setPicked(null);setPeople(null);setFind('');setReason('');setToDate('');setPanelError('');};
 async function add(event:FormEvent){
  event.preventDefault();
  if(!picked||busy)return;
  setBusy(true);setPanelError('');setError('');setMessage('');
  try{
   const result=await api<{name:string;employeeId:string;fromDate:string;toDate?:string}>(grant,'biometric-exceptions','POST',{employeeId:picked.employeeId,fromDate,toDate,reason});
   const until=result.toDate?` to ${dmy(result.toDate)}`:'';
   setMessage(`${result.name} (${result.employeeId}) is exempt from biometric punching from ${dmy(result.fromDate)}${until}. Attendance will be marked present by the system${result.toDate?'; after that day biometric punching applies again':''}.`);
   closeAdd();
   await load();
  }catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 async function remove(){
  if(!removing||busy)return;
  setBusy(true);setPanelError('');setError('');setMessage('');
  try{
   const result=await api<{lastDay:string}>(grant,`biometric-exceptions/${removing.id}/remove`,'POST',{reason:removeReason});
   setMessage(`${removing.name} (${removing.employeeId}) is off the exception list. Exempt up to ${dmy(result.lastDay)}; from today biometric punching applies again.`);
   setRemoving(null);setRemoveReason('');
   await load();
  }catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 const state=(entry:Entry)=>exceptionState(entry,today);
 const active=entries.filter(entry=>inForce(entry,today)).length;
 const count=(key:State)=>entries.filter(entry=>key==='On the list'?inForce(entry,today):state(entry)===key).length;
 const needle=query.trim().toLowerCase();
 const shown=entries.filter(entry=>(filter==='All'||(filter==='On the list'?inForce(entry,today):state(entry)===filter))
  &&matchesSmartSearch(needle,entry.employeeId,entry.name,entry.site,entry.designation,entry.reason));
 const{sorted,sort,onSort}=useTableSort(shown,(entry:Entry,key:string)=>key==='state'?state(entry):key==='toDate'?(entry.toDate||'9999-12-31'):entry[key as keyof Entry]);
 const pills=(['On the list','Ending soon','Ended','Removed','All'] as const).map(value=>({value,label:value==='All'?'All':value==='Removed'&&!showRemoved?'Removed':`${value} · ${count(value)}`}));
 const daysLeft=(entry:Entry)=>entry.toDate&&today?dayGap(today,entry.toDate):0;
 return <section className="shift-master" aria-labelledby="biometric-exception-title">
  <div className="shift-title"><span className="shift-icon"><Fingerprint/></span><div><small>MASTER CONFIGURATION</small><h1 id="biometric-exception-title">Biometric Exception Master</h1>
   <p>Employees on this list do not have to punch. The system marks them present on every working day; holidays, approved leave and OD still show. Everyone else follows the biometric process.</p></div></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="mp-bar"><Pills label="Show" options={pills} value={filter} onChange={setFilter}/>
   <input type="search" aria-label="Search the exception list" data-smart-search placeholder="Search ID, name or site" value={query} onChange={event=>setQuery(event.target.value)}/>
   <span className="mp-chip ok">{loading?'Loading…':`${active.toLocaleString('en-IN')} employee${active===1?'':'s'} on the list`}</span>
   <span className="mp-grow"/>
   <button type="button" className="shift-refresh" style={{marginLeft:0}} aria-label="Refresh the exception list" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={18}/></button>
   <button type="button" className="primary mp-add" disabled={busy} onClick={()=>{setMessage('');setError('');setPanelError('');setAdding(true);}}><Plus size={17}/>Add employee</button></div>
  <section className="mp-card"><h2>Exception list</h2>
   <div className="table-scroll" role="region" aria-label="Biometric exception list" tabIndex={0}><table className="mp-table">
    <thead><tr><th scope="col">Sr. No.</th>{COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}<th scope="col" className="row-action-heading">Actions</th></tr></thead>
    <tbody>{sorted.map((entry,index)=>{const s=state(entry);return <tr key={entry.id} className={s==='Removed'||s==='Ended'?'mp-off':''}>
     <td>{index+1}</td><td>{entry.employeeId}</td><td className="mp-who"><strong>{entry.name}</strong><span>{entry.designation}</span></td>
     <td>{entry.site}</td><td>{dmy(entry.fromDate)}</td><td>{upTo(entry)}</td>
     <td><span className={`mp-chip ${TONE[s]}`}>{s}</span>{s==='Ending soon'&&<div className="mp-dim">{daysLeft(entry)===0?'last day today':`${daysLeft(entry)} day${daysLeft(entry)===1?'':'s'} left`}</div>}</td>
     <td>{entry.reason}{entry.removedAt&&<div className="mp-dim">Removed: {entry.removeReason}</div>}</td>
     <td>{entry.addedBy}<div className="mp-dim">{when(entry.addedAt)}</div>{entry.removedAt&&<div className="mp-dim">Removed by {entry.removedBy}, {when(entry.removedAt)}</div>}</td>
     <td>{inForce(entry,today)&&<div className="mp-acts"><button type="button" className="shift-remove" disabled={busy} aria-label={`Remove ${entry.name} from the exception list`} onClick={()=>{setRemoving(entry);setRemoveReason('');setPanelError('');setMessage('');setError('');}}>Remove</button></div>}</td>
    </tr>;})}</tbody>
   </table>{!loading&&!entries.length&&filter==='On the list'&&<p className="shift-help">No employee is on the exception list. Everyone follows the biometric process.</p>}
   {!loading&&!shown.length&&(entries.length>0||filter!=='On the list')&&<p className="mp-empty">No entry matches.</p>}</div>
   <p className="shift-footnote">A driver is not taken: a driver's attendance comes from the trip card and logbook. A biometric day that was already saved keeps its saved sheet until it is saved again.</p>
  </section>

  {adding&&<SidePanel title="Add to the exception list" busy={busy} onClose={closeAdd}>
   <ol className="mp-steps"><li className={picked?'':'on'}>1 Find employee</li><li aria-hidden="true">›</li><li className={picked?'on':''}>2 Dates and reason</li></ol>
   {!picked&&<><form onSubmit={search} aria-label="Find employee in Employee Master"><div className="shift-fields">
     <label className="mp-full">Employee ID or name<input value={find} maxLength={100} disabled={busy} autoFocus placeholder="CMLL1234 or name" onChange={event=>setFind(event.target.value)}/></label>
    </div><button className="primary shift-add" disabled={busy||find.trim().length<2}><Search size={16}/> Find in Employee Master</button></form>
    {people&&!people.length&&<p className="shift-help">No employee of Employee Master matches. Check the Employee ID.</p>}
    {people&&people.length>0&&<ul className="mp-found" aria-label="Employees found">{people.map(person=>{
     const blocked=person.onList?'Already on the list':person.driver?'Driver: attendance from trip card':person.status==='LEFT'?'Has left':'';
     return <li key={person.employeeId+person.name} className={blocked?'mp-no':''}><span><strong>{person.employeeId}</strong> {person.name} · {person.site} · {person.designation||'—'}</span>{blocked
      ?<em>({blocked})</em>
      :<button type="button" className="shift-pick" disabled={busy} aria-label={`Select ${person.name} (${person.employeeId})`} onClick={()=>{setPicked(person);setPanelError('');}}>Select</button>}</li>;
    })}</ul>}</>}
   {picked&&<form onSubmit={add} aria-label="Add to the exception list"><fieldset disabled={busy}>
    <p className="mp-picked"><span><strong>{picked.employeeId}</strong> {picked.name}<br/><span className="mp-dim">{picked.site} · {picked.department||'—'} · {picked.designation||'—'}</span></span>
     <button type="button" className="mp-ghost mp-small" disabled={busy} onClick={()=>setPicked(null)}>Choose another</button></p>
    <div className="shift-fields">
     <label>From date<input type="date" required value={fromDate} onChange={event=>{setFromDate(event.target.value);if(toDate&&event.target.value>toDate)setToDate('');}}/></label>
     <label>To date<input type="date" value={toDate} min={fromDate||undefined} onChange={event=>setToDate(event.target.value)}/></label>
     <p className="mp-calc">{toDate?`Exempt up to ${dmy(toDate)}; the biometric process applies again by itself the next day.`:'To date left blank: the employee stays on the list until removed.'}</p>
     <label className="mp-full">Reason<input required minLength={5} maxLength={500} value={reason} placeholder="Why this employee does not punch" onChange={event=>setReason(event.target.value)}/></label>
    </div>
    <div className="mp-foot"><button className="primary shift-add" disabled={busy||reason.trim().length<5||!fromDate||Boolean(toDate&&toDate<fromDate)}><Plus size={16}/> Add to exception list</button>
     <button type="button" className="mp-ghost" disabled={busy} onClick={closeAdd}>Cancel</button></div>
   </fieldset></form>}
   {panelError&&<p className="error" role="alert">{panelError}</p>}
  </SidePanel>}

  {removing&&<SidePanel title="Remove from the exception list" sub={`${removing.name} (${removing.employeeId})`} busy={busy} onClose={()=>setRemoving(null)}>
   <p className="mp-calc bad">Take {removing.name} ({removing.employeeId}) off the exception list? From today biometric punching applies again; the days already marked stay as they are.</p>
   <div className="shift-fields" style={{marginTop:14}}><label className="mp-full">Why<input value={removeReason} maxLength={500} disabled={busy} autoFocus onChange={event=>setRemoveReason(event.target.value)} placeholder="Reason for removing"/></label></div>
   {panelError&&<p className="error" role="alert">{panelError}</p>}
   <div className="mp-foot"><button type="button" className="primary shift-add mp-danger-fill" disabled={busy||removeReason.trim().length<5} onClick={()=>void remove()}>{busy?'Removing…':'Confirm removal'}</button>
    <button type="button" className="mp-ghost" disabled={busy} onClick={()=>setRemoving(null)}>Keep on the list</button></div>
  </SidePanel>}
 </section>;
}

import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {RefreshCw,Search} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './comp-off.css';
import './leaveRequestList.css';

/* C-Off (Compensatory Off), owner 2 Dec 2026: a tab of Employee Master › Leave / OD / Gatepass / VTC. A weekly off worked
   (the person's own day in Employee Master) earns a C-off; it is taken on a working day within 60 days, else it lapses.
   The employee fills the form; Site HR (OB sites) or Office HR (Head Office / Regional Office) approves it. The day taken
   is C on the roster (HC for half a day) and is paid as present. The server checks everything again (server/comp-off.mjs). */

type Credit={worked:string;days:number;expires:string;source:string;used:number;reserved:number;left:number;state:'available'|'used'|'requested'|'lapsed'};
type Form={id:string;number:string;employeeId:string;name:string;site:string;siteCode:string;designation:string;department:string;workedDay:string;offDay:string;
 part:number;workDone:string;status:'PENDING'|'APPROVED'|'REJECTED'|'CANCELLED';requestedBy:string;requestedAt:string;decidedBy:string;decidedAt:string|null;decisionNote:string;mine?:boolean};
type Person={number:string;employeeId:string;name:string;site:string;siteCode:string;designation:string;department:string;status:string;office:boolean;
 weeklyOff:string;weekday:number|null;weeklyOffDay:string;driver:boolean;approver:string};
type View={today:string;validDays:number;self:boolean;canApprove:boolean;person:Person;notice:string;credits:Credit[];forms:Form[];
 totals:{available:number;waiting:number;taken:number;lapsed:number}};
type Queue={today:string;canApprove:boolean;forms:Form[]};
type Found={employeeId:string;name:string;site:string;designation:string;weeklyOff:string};

const DAY=86_400_000;
const dmy=(date:string)=>date?date.split('-').reverse().join('-'):'—';
const nice=(date:string)=>date?new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')):'—';
const weekday=(date:string)=>new Date(date+'T00:00:00Z').getUTCDay();
const half=(n:number)=>n===0.5?'½':Number.isInteger(n)?String(n):`${Math.floor(n)}½`;
const STATE:Record<Credit['state'],[string,string]>={available:['Available','ok'],used:['Taken','used'],requested:['Requested','req'],lapsed:['Lapsed','lapsed']};
const STATUS:Record<Form['status'],string>={PENDING:'pending',APPROVED:'ok',REJECTED:'lapsed',CANCELLED:'used'};
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];

export default function CompOff({grant,notice}:{grant:string;notice?:(s:string)=>void}){
 const[view,setView]=useState<View|null>(null),[queue,setQueue]=useState<Queue|null>(null),[employee,setEmployee]=useState('');
 const[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const load=useCallback(async(who=employee)=>{
  setLoading(true);setError('');
  try{
   const result=await api<View|Queue>(grant,'comp-off'+(who?`?employee=${encodeURIComponent(who)}`:''));
   if('person' in result)setView(result);else{setQueue(result);setView(null);}
  }catch(e){setError((e as Error).message);}finally{setLoading(false);}
 },[grant,employee]);
 const loadQueue=useCallback(async()=>{try{const result=await api<View|Queue>(grant,'comp-off');if(!('person' in result))setQueue(result);}catch(e){setError((e as Error).message);}},[grant]);
 useEffect(()=>{void load('');},[grant]);// eslint-disable-line react-hooks/exhaustive-deps
 const self=view?.self??false;
 const done=(text:string)=>{setMessage(text);notice?.(text);};
 async function act(body:Record<string,unknown>,text:string){
  setBusy(true);setError('');setMessage('');
  try{const result=await api<{sentTo?:string}>(grant,'comp-off','POST',body);done(result.sentTo?`${text} ${result.sentTo}`:text);
   if(view)await load(employee);if(!self)await loadQueue();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="comp-off" aria-labelledby="comp-off-title">
  <div className="comp-off-head"><div><h2 id="comp-off-title">C-Off (Compensatory Off)</h2>
   <p>Work on your weekly off and you earn a C-off. Take it on a working day within {view?.validDays??60} days; after that it lapses. The C-off day shows as <b>C</b> on the roster and is paid as present.</p></div>
   <button type="button" className="comp-off-refresh" aria-label="Refresh C-off" disabled={loading||busy} onClick={()=>{void load(employee);if(!self&&employee)void loadQueue();}}><RefreshCw/></button></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="comp-off-done" role="status">{message}</p>}
  {loading&&!view&&!queue&&<p role="status">Loading C-off…</p>}
  {(queue||(view&&!view.self))?<FindEmployee grant={grant} disabled={busy} onPick={id=>{setEmployee(id);setMessage('');void load(id);if(!queue)void loadQueue();}} picked={view?.person}
   onClear={()=>{setEmployee('');setView(null);void load('');}}/>:null}
  {view&&<PersonView view={view} busy={busy} error={error} onApply={form=>act({action:'apply',employeeId:view.person.employeeId,...form},'C-off form saved.')}
   onCancel={form=>act({action:'cancel',id:form.id,reason:form.status==='APPROVED'?prompt('Why is the approved C-off cancelled?'):''},'C-off cancelled. The C-off is back in the balance.')}/>}
  {queue&&!self&&<QueueView queue={queue} busy={busy} onDecide={(form,action,reason)=>act({action,id:form.id,reason},action==='approve'?`Approved: ${form.name} takes C-off on ${dmy(form.offDay)}.`:action==='reject'?`Rejected. The C-off of ${dmy(form.workedDay)} is back with ${form.name}.`:'C-off cancelled.')}
   onOpen={id=>{setEmployee(id);void load(id);}}/>}
 </section>;
}
/* window.prompt is used only for the rare cancel of an approved C-off; it returns null when dismissed. */
function prompt(text:string){try{return window.prompt(text)??'';}catch{return '';}}

function FindEmployee({grant,disabled,onPick,picked,onClear}:{grant:string;disabled:boolean;onPick:(id:string)=>void;picked?:Person;onClear:()=>void}){
 const[find,setFind]=useState(''),[found,setFound]=useState<Found[]|null>(null),[error,setError]=useState('');
 async function search(event:FormEvent){event.preventDefault();setError('');
  try{setFound((await api<{employees:Found[]}>(grant,`comp-off?find=${encodeURIComponent(find.trim())}`)).employees);}catch(e){setError((e as Error).message);}}
 return <div className="comp-off-card comp-off-find">
  <form onSubmit={search} aria-label="Find employee for C-off"><label>Employee ID or name<input value={find} maxLength={100} disabled={disabled} placeholder="CMPL1234 or name" onChange={e=>setFind(e.target.value)}/></label>
   <button className="primary" disabled={disabled||find.trim().length<2}><Search/> Find</button>
   {picked&&<button type="button" className="comp-off-link" onClick={()=>{setFound(null);setFind('');onClear();}}>Back to the approval list</button>}</form>
  {error&&<p className="error" role="alert">{error}</p>}
  {found&&!found.length&&<p className="comp-off-help">No employee of your sites matches.</p>}
  {found&&found.length>0&&<ul className="comp-off-found" aria-label="Employees found">{found.map(p=><li key={p.employeeId+p.site}>
   <span><strong>{p.employeeId}</strong> {p.name} · {p.site} · {p.designation||'—'} · Weekly off: {p.weeklyOff||'not set'}</span>
   <button type="button" disabled={disabled} aria-label={`Open C-off of ${p.name}`} onClick={()=>{setFound(null);onPick(p.employeeId);}}>Open</button></li>)}</ul>}
 </div>;
}

function PersonView({view,busy,error,onApply,onCancel}:{view:View;busy:boolean;error:string;onApply:(form:{workedDay:string;offDay:string;part:number;workDone:string;noOvertime:boolean})=>Promise<void>;onCancel:(form:Form)=>void}){
 const{person,credits,forms,totals,today}=view;
 const open=credits.filter(c=>c.state==='available'&&c.left>0&&c.expires>=today);
 const[workedDay,setWorkedDay]=useState(''),[offDay,setOffDay]=useState(''),[part,setPart]=useState(1),[workDone,setWorkDone]=useState(''),[noOvertime,setNoOvertime]=useState(false),[problem,setProblem]=useState(''),[applying,setApplying]=useState(false);
 useEffect(()=>{setApplying(false);setWorkedDay(open[0]?.worked||'');setOffDay('');setPart(1);setWorkDone('');setNoOvertime(false);setProblem('');},[view]);// eslint-disable-line react-hooks/exhaustive-deps
 const credit=open.find(c=>c.worked===workedDay);
 const apply=(day?:string)=>{if(day)setWorkedDay(day);setProblem('');setApplying(true);};
 function submit(event:FormEvent){event.preventDefault();
  const why=!credit?'Choose the weekly off you worked.':workDone.trim().length<5?'Write the work done on the weekly off (5 letters at least).':!offDay?'Choose the C-off date.'
   :offDay<today?'The C-off date cannot be before today.':offDay>credit.expires?`This C-off lapses after ${dmy(credit.expires)}. Choose a date on or before it.`
   :person.weekday!=null&&weekday(offDay)===person.weekday?`${dmy(offDay)} is the weekly off. Take the C-off on a working day.`
   :part>credit.left?'Only half a day is left on this C-off.':!noOvertime?'Tick the confirmation that no overtime was claimed.':'';
  setProblem(why);if(!why)void onApply({workedDay,offDay,part,workDone:workDone.trim(),noOvertime});
 }
 const credSort=useTableSort(credits,(c,key)=>c[key as keyof Credit]);
 const formSort=useTableSort(forms,(f,key)=>f[key as keyof Form]);
 return <>
  <div className="comp-off-person"><strong>{person.name}</strong> · {person.employeeId} · {person.designation||'—'} · {person.site} · Weekly off: <b>{person.weeklyOffDay||'not set'}</b>
   {person.weeklyOff===''&&person.office&&person.weekday===0&&<small> (office: Sunday)</small>} · Approver: {person.approver}
   <button type="button" className="primary comp-off-apply" disabled={busy||!open.length} title={open.length?undefined:'No C-off available'} onClick={()=>apply()}>Apply C-Off</button></div>
  {view.notice&&<p className="comp-off-notice" role="note">{view.notice}</p>}
  <div className="comp-off-kpis">{([['Available',totals.available,'ok'],['Waiting approval',totals.waiting,'pending'],['Taken',totals.taken,''],['Lapsed (60 days)',totals.lapsed,'lapsed']] as const).map(([label,value,tone])=>
   <div key={label} className={`comp-off-kpi ${tone}`}><b>{half(value)}</b><span>{label}</span></div>)}</div>
  <div className="comp-off-card">
    <h3>C-offs earned (last 90 days)</h3>
    <div className="leave-table-wrap" role="region" aria-label="C-offs earned" tabIndex={0}><table className="leave-table">
     <thead><tr><SortableHeader scope="col" label="Weekly off worked" sortKey="worked" sort={credSort.sort} onSort={credSort.onSort}/><SortableHeader scope="col" label="Attendance" sortKey="source" sort={credSort.sort} onSort={credSort.onSort}/>
      <SortableHeader scope="col" label="Earned" sortKey="days" sort={credSort.sort} onSort={credSort.onSort}/><SortableHeader scope="col" label="Left" sortKey="left" sort={credSort.sort} onSort={credSort.onSort}/>
      <SortableHeader scope="col" label="Take by" sortKey="expires" sort={credSort.sort} onSort={credSort.onSort}/><SortableHeader scope="col" label="Status" sortKey="state" sort={credSort.sort} onSort={credSort.onSort}/><th scope="col" className="row-action-heading">Action</th></tr></thead>
     <tbody>{credSort.sorted.map(c=>{const daysLeft=Math.round((Date.parse(c.expires)-Date.parse(today))/DAY);return <tr key={c.worked}>
      <td>{nice(c.worked)}</td><td>{c.source}</td><td>{half(c.days)}</td><td>{half(c.left)}</td><td>{nice(c.expires)}</td>
      <td><span className={`comp-off-tag ${STATE[c.state][1]}`}>{c.state==='lapsed'?`Lapsed ${dmy(c.expires)}`:STATE[c.state][0]}</span>
       {c.state==='available'&&daysLeft<=7&&<span className="comp-off-tag pending">{daysLeft} day{daysLeft===1?'':'s'} left</span>}</td>
      <td><div className="leave-actions">{open.includes(c)&&<button type="button" disabled={busy} aria-label={`Apply the C-off of ${dmy(c.worked)}`} onClick={()=>apply(c.worked)}>Apply</button>}</div></td></tr>;})}</tbody>
    </table>{!credits.length&&<p className="comp-off-help">No weekly off worked in the last 90 days.</p>}</div>
  </div>
  {applying&&<div className="modal-backdrop"><section className="modal comp-off-modal" role="dialog" aria-modal="true" aria-label="Apply C-Off">
   <form className="comp-off-form" onSubmit={submit} aria-label="Apply C-Off"><fieldset disabled={busy||!open.length}>
    <h2>Apply C-Off</h2>
    <div className="comp-off-fields">
     <label>Employee name<input readOnly value={person.name}/></label>
     <label>Employee ID / Designation<input readOnly value={`${person.employeeId} · ${person.designation||'—'}`}/></label>
     <label>Site / Project<input readOnly value={person.site}/></label>
     <label>Weekly off (Employee Master)<input readOnly value={person.weeklyOffDay||'Not set'}/></label>
     <label className="wide">Date worked (weekly off)<select value={workedDay} onChange={e=>setWorkedDay(e.target.value)}>
      {open.length?open.map(c=><option key={c.worked} value={c.worked}>{nice(c.worked)} · {half(c.left)} day · take by {nice(c.expires)}</option>):<option value="">No C-off available</option>}</select></label>
     <label className="wide">Work done<textarea value={workDone} maxLength={500} placeholder="What was done on the weekly off" onChange={e=>setWorkDone(e.target.value)}/></label>
     <label>C-off date requested<input type="date" value={offDay} min={today} max={credit?.expires} onChange={e=>setOffDay(e.target.value)}/></label>
     <fieldset className="comp-off-part"><legend>Days</legend>
      <label><input type="radio" name="comp-off-part" checked={part===1} onChange={()=>setPart(1)}/> Full day</label>
      <label><input type="radio" name="comp-off-part" checked={part===0.5} onChange={()=>setPart(0.5)}/> Half day</label></fieldset>
    </div>
    <label className="comp-off-confirm"><input type="checkbox" checked={noOvertime} onChange={e=>setNoOvertime(e.target.checked)}/> I confirm I worked on the above date and have not claimed overtime for it.</label>
    {(problem||error)&&<p className="error" role="alert">{problem||error}</p>}
    <div className="form-actions"><button type="button" onClick={()=>setApplying(false)}>Cancel</button><button className="primary">{busy?'Saving…':`Submit to ${person.approver}`}</button></div>
    <p className="comp-off-help">Route: Employee → {person.approver}{person.office?'':` (${person.site})`} → approved: C on the roster, paid as present.</p>
   </fieldset></form>
  </section></div>}
  <details className="comp-off-fold"><summary>Calendar</summary><CompOffCalendar view={view}/></details>
  <div className="comp-off-card"><h3>C-off forms</h3>
   <div className="leave-table-wrap" role="region" aria-label="C-off forms" tabIndex={0}><table className="leave-table">
    <thead><tr><SortableHeader scope="col" label="C-off date" sortKey="offDay" sort={formSort.sort} onSort={formSort.onSort}/><SortableHeader scope="col" label="Days" sortKey="part" sort={formSort.sort} onSort={formSort.onSort}/>
     <SortableHeader scope="col" label="Weekly off worked" sortKey="workedDay" sort={formSort.sort} onSort={formSort.onSort}/><SortableHeader scope="col" label="Work done" sortKey="workDone" sort={formSort.sort} onSort={formSort.onSort}/>
     <SortableHeader scope="col" label="Status" sortKey="status" sort={formSort.sort} onSort={formSort.onSort}/><SortableHeader scope="col" label="Raised by" sortKey="requestedBy" sort={formSort.sort} onSort={formSort.onSort}/><th scope="col">Actions</th></tr></thead>
    <tbody>{formSort.sorted.map(f=><tr key={f.id}><td>{nice(f.offDay)}</td><td>{f.part===0.5?'Half':'Full'}</td><td>{nice(f.workedDay)}</td><td>{f.workDone}</td>
     <td><span className={`comp-off-tag ${STATUS[f.status]}`}>{f.status==='PENDING'?`Waiting for ${person.approver}`:f.status[0]+f.status.slice(1).toLowerCase()}</span>{f.decisionNote&&<><br/><small>{f.decisionNote}</small></>}</td>
     <td>{f.requestedBy}{f.decidedBy&&<><br/><small>{f.status[0]+f.status.slice(1).toLowerCase()} by {f.decidedBy}</small></>}</td>
     <td>{(f.status==='PENDING'||(f.status==='APPROVED'&&view.canApprove&&f.offDay>=today))&&<button type="button" disabled={busy} aria-label={`Cancel the C-off of ${dmy(f.offDay)}`} onClick={()=>onCancel(f)}>Cancel</button>}</td></tr>)}</tbody>
   </table>{!forms.length&&<p className="comp-off-help">No C-off form yet.</p>}</div></div>
 </>;
}

/** This month and the next: the weekly offs (WO), a weekly off worked (+C), C-off days (C, or C? waiting). */
function CompOffCalendar({view}:{view:View}){
 const{today,person,credits,forms}=view;
 const months=useMemo(()=>{const [y,m]=today.split('-').map(Number);return [[y,m-1],[m===12?y+1:y,m%12]] as const;},[today]);
 const worked=new Set(credits.map(c=>c.worked));
 const offOf=new Map(forms.filter(f=>f.status==='PENDING'||f.status==='APPROVED').map(f=>[f.offDay,f]));
 return <div className="comp-off-card"><h3>Calendar · weekly off {person.weeklyOffDay||'not set'}</h3><div className="comp-off-cals">{months.map(([y,m])=>{
  const first=new Date(Date.UTC(y,m,1)),count=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  const cells=Array.from({length:first.getUTCDay()},(_,i)=><div key={'b'+i}/>);
  for(let d=1;d<=count;d++){
   const date=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`,form=offOf.get(date);
   const wo=person.weekday!=null&&weekday(date)===person.weekday;
   const[code,cls]=form?[(form.part===0.5?'½':'')+(form.status==='APPROVED'?'C':'C?'),form.status==='APPROVED'?'c':'cp']:wo&&worked.has(date)?['P','earn']:wo?['WO','wo']:['',''];
   cells.push(<div key={date} className={`comp-off-day ${cls}${date===today?' today':''}`} title={form?`C-off ${form.status==='APPROVED'?'approved':'waiting for approval'}`:cls==='earn'?'Weekly off worked: C-off earned':''}>
    <i>{d}</i>{cls==='earn'&&<span className="badge">+C</span>}<b>{code}</b></div>);
  }
  return <div key={`${y}-${m}`}><h4>{MONTHS[m]} {y}</h4><div className="comp-off-cal">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><div key={d} className="h">{d}</div>)}{cells}</div></div>;
 })}</div>
 <p className="comp-off-help">WO: weekly off · P +C: weekly off worked, C-off earned · C: C-off taken, paid as present · C?: waiting for approval.</p></div>;
}

function QueueView({queue,busy,onDecide,onOpen}:{queue:Queue;busy:boolean;onDecide:(form:Form,action:'approve'|'reject'|'cancel',reason:string)=>void;onOpen:(id:string)=>void}){
 const[status,setStatus]=useState<'PENDING'|'ALL'>('PENDING'),[rejecting,setRejecting]=useState<Form|null>(null),[reason,setReason]=useState('');
 const shown=queue.forms.filter(f=>status==='ALL'||f.status==='PENDING');
 const{sorted,sort,onSort}=useTableSort(shown,(f,key)=>f[key as keyof Form]);
 const head=(label:string,key:string)=><SortableHeader scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <div className="comp-off-card"><div className="comp-off-queue-head"><h3>C-off forms of your sites</h3>
  <label>Show<select value={status} onChange={e=>setStatus(e.target.value as 'PENDING'|'ALL')}><option value="PENDING">Waiting for approval</option><option value="ALL">All</option></select></label></div>
  <dl className="leave-counts" aria-label="C-off forms by status">{(['PENDING','APPROVED','REJECTED','CANCELLED'] as const).map(value=><div key={value}><dt>{value==='PENDING'?'Waiting approval':value[0]+value.slice(1).toLowerCase()}</dt><dd>{queue.forms.filter(f=>f.status===value).length}</dd></div>)}</dl>
  {!queue.canApprove&&<p className="comp-off-help">Only Site HR or Office HR approves C-off forms.</p>}
  <div className="leave-table-wrap" role="region" aria-label="C-off approvals" tabIndex={0}><table className="leave-table">
   <thead><tr>{head('Employee','name')}{head('Weekly off worked','workedDay')}{head('C-off date','offDay')}{head('Days','part')}{head('Work done','workDone')}{head('Status','status')}<th scope="col">Actions</th></tr></thead>
   <tbody>{sorted.map(f=><tr key={f.id}><td><b>{f.name}</b><small>{[f.employeeId,f.site,f.designation].filter(Boolean).join(' · ')}</small></td><td>{nice(f.workedDay)}</td><td>{nice(f.offDay)}</td>
    <td>{f.part===0.5?'Half':'Full'}</td><td>{f.workDone}</td><td><span className={`comp-off-tag ${STATUS[f.status]}`}>{f.status[0]+f.status.slice(1).toLowerCase()}</span><small>Raised by {f.requestedBy}</small>{f.decisionNote&&<small>{f.decisionNote}</small>}</td>
    <td className="comp-off-actions">{f.status==='PENDING'&&queue.canApprove&&!f.mine&&<><button type="button" className="primary" disabled={busy} aria-label={`Approve the C-off of ${f.name}`} onClick={()=>onDecide(f,'approve','')}>Approve</button>
     <button type="button" disabled={busy} aria-label={`Reject the C-off of ${f.name}`} onClick={()=>{setRejecting(f);setReason('');}}>Reject</button></>}
     {f.status==='PENDING'&&f.mine&&<small>Raised by you: another HR approves</small>}
     <button type="button" className="comp-off-link" disabled={busy} onClick={()=>onOpen(f.employeeId)}>Open</button></td></tr>)}</tbody>
  </table>{!shown.length&&<p className="comp-off-help">{status==='PENDING'?'No C-off form is waiting for approval.':'No C-off form yet.'}</p>}</div>
  {rejecting&&<div className="comp-off-confirm" role="alert"><p>Reject the C-off of {rejecting.name} ({rejecting.employeeId}) on {dmy(rejecting.offDay)}? The C-off of {dmy(rejecting.workedDay)} goes back to the balance.</p>
   <label>Why<input value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Reason for rejecting"/></label>
   <button type="button" disabled={busy||reason.trim().length<5} onClick={()=>{onDecide(rejecting,'reject',reason.trim());setRejecting(null);}}>Confirm reject</button>
   <button type="button" disabled={busy} onClick={()=>setRejecting(null)}>Keep it</button></div>}
 </div>;
}

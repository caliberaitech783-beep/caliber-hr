import {useEffect,useMemo,useRef,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {CheckCheck,KeyRound,Lock,RefreshCw,Send,X} from 'lucide-react';
import {api} from './api';
import type {RectData,RectDay,RectPerson} from './Rectification';
import {nextSort,NO_SORT,SortableHeader,sortRows,type SortState} from './sorting/SortableHeader';

/* Rectification › Edit is locked (owner, 29 Nov 2026). The site's Office HR picks the changes by criteria, chooses the
   Directors, and one OTP request goes on CMLLHRBOT with every employee ID, name, date and remark. Entering the OTP applies
   the whole request together; a locked day is changed too. Server: server/dat-rectification.mjs (…/otp, …/otp/verify). */

export type Approval={canRequest:boolean;officeHr:string[];directors:{name:string;username:string}[];
 pending:{id:string;from:string;to:string;count:number;employees:number;directors:string[];requestedBy:string;expires:string}|null;
 unlockPending?:{id:string;from:string;to:string;days:string[];reason:string;directors:string[];requestedBy:string;expires:string}|null};

const show=(day:string)=>day.split('-').reverse().join('-');
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
/** Which miss punch it is (14 Dec 2026): a single punch with the other side missing, or multiple punches without a pair. */
export const punchGap=(d:Pick<RectDay,'onePunch'>)=>d.onePunch==='In'?'Single punch, Out missing':d.onePunch==='Out'?'Single punch, In missing':'Multiple punches';
/** The bio status filter: which punch is missing for MP; HD, DO, HM or A as they are (owner, 29 Nov 2026; A: 14 Dec 2026). */
const BIO_NAME:Record<string,string>={HD:'HD (half day)',DO:'DO (device outage)',HM:'HM (hours missing)',A:'A (absent)'};
export const bioGap=(d:Pick<RectDay,'onePunch'|'bio'>)=>d.bio==='MP'?'MP · '+punchGap(d):BIO_NAME[d.bio]||d.bio;
type Row={key:string;p:RectPerson;d:RectDay;to:'P'|'MP'};
type Choice={remark:string};
export type ImportedRectification={code:string;date:string;bio:string;reason:string};
/** The page's Show filter and search (owner, 29 Nov 2026): the OTP list shows and selects only those days. */
export type RectView={key:string;label:string;corrected:boolean;test:(p:RectPerson,d:RectDay)=>boolean};

export default function RectificationOtp({grant,site,data,saveAllSignal=0,imported,view,onApplied}:{grant:string;site:string;data:RectData;saveAllSignal?:number;imported?:{id:number;rows:ImportedRectification[]};view?:RectView;onApplied:(message:string)=>Promise<void>}){
 const approval=data.approval;
 const rows=useMemo<Row[]>(()=>data.people.filter(p=>p.biometricId).flatMap(p=>p.days.filter(d=>d.editable).map(d=>({key:p.key+'|'+d.date,p,d,to:d.kind==='corrected'?'MP' as const:'P' as const}))),[data]);
 const designations=useMemo(()=>[...new Set(rows.map(r=>r.p.designation).filter(Boolean))].sort(),[rows]);
 const [from,setFrom]=useState(data.from),[to,setTo]=useState(data.to),[designation,setDesignation]=useState(''),[gap,setGap]=useState(''),[change,setChange]=useState('P'),[lock,setLock]=useState('open'),[search,setSearch]=useState('');
 const [picked,setPicked]=useState<Map<string,Choice>>(new Map()),[common,setCommon]=useState(''),[directors,setDirectors]=useState<Set<string>>(()=>new Set((approval?.directors||[]).map(d=>d.username)));
 const [pending,setPending]=useState(approval?.pending||null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[prepared,setPrepared]=useState('');
 /* One-click heading sorting (owner, 30 Nov 2026, sorting audit): display only. The order is taken when a heading is
    clicked, so a line being ticked or given a remark never jumps; lines that come later go at the bottom. What is ticked
    and sent with the OTP is each line's own key, never its place in the list. */
 const [sort,setSort]=useState<SortState>(NO_SORT),[order,setOrder]=useState<string[]>([]);
 const section=useRef<HTMLElement>(null),seenSaveAll=useRef(0),seenView=useRef(view?.key);
 const viewRef=useRef(view);viewRef.current=view;
 // A new Show filter or search: the change type follows it, and a selection outside it is dropped, so what is ticked is what is shown.
 useEffect(()=>{const v=viewRef.current;if(!v||v.key===seenView.current)return;seenView.current=v.key;setChange(v.corrected?'MP':'P');
  setPicked(old=>{const next=new Map([...old].filter(([key])=>{const r=rows.find(x=>x.key===key);return r&&v.test(r.p,r.d);}));return next.size===old.size?old:next;});
 },[view?.key,rows]);
 useEffect(()=>{if(!saveAllSignal||saveAllSignal===seenSaveAll.current)return;seenSaveAll.current=saveAllSignal;
  const editable=rows.filter(r=>r.to==='P');setPicked(new Map(editable.map(r=>[r.key,{remark:''}])));setProblem('');setPrepared(editable.length?'All editable cases are selected. Add a common remark, then request and verify the Directors\' OTP.':'No editable case to save.');
  section.current?.scrollIntoView?.({behavior:'smooth',block:'start'});
 },[saveAllSignal,rows]);
 useEffect(()=>{if(!imported)return;const wanted=new Map(imported.rows.map(r=>[`${r.code.toUpperCase()}|${r.date}|${r.bio}`,r.reason]));
  const selected=rows.filter(r=>r.to==='P'&&wanted.has(`${r.p.code.toUpperCase()}|${r.d.date}|${r.d.bio}`));
  setPicked(new Map(selected.map(r=>[r.key,{remark:wanted.get(`${r.p.code.toUpperCase()}|${r.d.date}|${r.d.bio}`)||''}])));setCommon('');setProblem('');
  setPrepared(`${selected.length} valid imported case${selected.length===1?' is':'s are'} selected. Review them, choose the Directors, then request and verify the OTP.`);section.current?.scrollIntoView?.({behavior:'smooth',block:'start'});
 },[imported,rows]);
 if(!approval)return null;
 if(!approval.canRequest)return <p className="roster-warn rect-otp-note" role="status"><Lock/>Edit is locked. A change needs a Director's OTP, requested by the Office HR of {site}
  {approval.officeHr.length?` (${approval.officeHr.join(', ')})`:''}.{!approval.officeHr.length&&' Set the Office HR in Approval Master › Rectification OTP first.'}</p>;

 const needle=search.trim().toLowerCase();
 const matching=rows.filter(({p,d,to:t})=>(!view||view.test(p,d))&&d.date>=from&&d.date<=to&&(!designation||p.designation===designation)&&(!gap||bioGap(d)===gap)&&(!change||t===change)
  &&(lock===''||(lock==='locked')===d.locked)&&matchesSmartSearch(needle,p.code,p.name));
 const chosen=rows.filter(r=>picked.has(r.key)),employees=new Set(chosen.map(r=>r.p.code)).size;
 const remarkOf=(r:Row)=>(picked.get(r.key)?.remark||'').trim()||common.trim();
 const toggle=(r:Row,on:boolean)=>setPicked(old=>{const next=new Map(old);if(on)next.set(r.key,next.get(r.key)||{remark:''});else next.delete(r.key);return next;});
 const clear=()=>{setProblem('');setPrepared('');};
 const sortValue=(r:Row,key:string)=>key==='code'?r.p.code:key==='name'?r.p.name:key==='designation'?r.p.designation:key==='date'?r.d.date:key==='bio'?(r.d.kind==='corrected'?'P*':r.d.bio)
  :key==='change'?(r.to==='P'?`${r.d.bio} → P`:`P* → ${r.d.bio}`):r.to==='P'?(picked.get(r.key)?.remark??(r.d.kind==='corrected'?r.d.remark:'')):'Correction taken back';
 const onSort=(key:string)=>{const next=nextSort(sort,key);setSort(next);setOrder(next.key?sortRows(rows,next,sortValue).map(r=>r.key):[]);};
 const place=new Map(order.map((key,i)=>[key,i])),at=(r:Row)=>place.get(r.key)??order.length;
 const listed=order.length?[...matching].sort((a,b)=>at(a)-at(b)):matching;
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;

 async function request(){
  clear();
  if(!chosen.length)return setProblem('Select at least one change first.');
  if(!directors.size)return setProblem('Choose at least one Director.');
  const missing=chosen.find(r=>r.to==='P'&&remarkOf(r).length<3);
  if(missing)return setProblem(`Write a remark for ${missing.p.code} ${missing.p.name} on ${show(missing.d.date)}, or a common remark.`);
  setBusy('request');
  try{
   const dates=chosen.map(r=>r.d.date).sort();
   // Recheck with the same complete range that produced the visible MP/HD/DO/HM/A rows. Narrowing this to only the
   // selected dates can change cross-midnight punch pairing and incorrectly reject a still-editable MP as stale.
   const out=await api<{id:string;expires:string;count:number;employees:number;sentTo:string[]}>(grant,'attendance/dat/rectification/otp','POST',{site,from:data.from,to:data.to,
    directors:[...directors],changes:chosen.map(r=>({biometricId:r.p.biometricId,date:r.d.date,to:r.to,remark:r.to==='P'?remarkOf(r):''}))},90_000);
   setPending({id:out.id,from:data.from,to:data.to,count:out.count,employees:out.employees,directors:out.sentTo,requestedBy:'you',expires:out.expires});setOtp('');
  }catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 // Cancel this request: the OTP stops working at once and the box leaves (owner, 7 Dec 2026).
 async function cancel(){
  if(!pending)return;
  setBusy('cancel');setProblem('');
  try{await api(grant,'attendance/dat/rectification/cancel','POST',{site,id:pending.id});setPending(null);setOtp('');}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 async function verify(){
  clear();
  if(!pending)return;
  if(!/^\d{6}$/.test(otp.trim()))return setProblem('Enter the 6-digit OTP the Director told you.');
  setBusy('verify');
  try{
   const out=await api<{applied:number;locked:number}>(grant,'attendance/dat/rectification/otp/verify','POST',{site,id:pending.id,otp:otp.trim()},90_000);
   setPending(null);setPicked(new Map());setOtp('');
   await onApplied(`Directors' OTP accepted: ${out.applied} change${out.applied===1?'':'s'} made${out.locked?`, ${out.locked} on locked days (Final Report updated)`:''}.`);
  }catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }

 return <section ref={section} className="rect-otp" aria-label="Change with Directors' OTP">
  <h3><Lock/>Change with Directors' OTP</h3>
  <p className="help-text">Edit is locked. Select the changes, choose the Directors and request one OTP. The Directors get every employee ID, name, date and remark on CMLLHRBOT; nothing changes until you enter the OTP.</p>
  <div className="attendance-filters rect-otp-criteria">
   <label>Date from<select aria-label="Date from" value={from} onChange={e=>setFrom(e.target.value)}>{data.dates.map(d=><option key={d} value={d}>{show(d)}</option>)}</select></label>
   <label>Date to<select aria-label="Date to" value={to} onChange={e=>setTo(e.target.value)}>{data.dates.map(d=><option key={d} value={d}>{show(d)}</option>)}</select></label>
   <label>Designation<select aria-label="Designation" value={designation} onChange={e=>setDesignation(e.target.value)}><option value="">All</option>{designations.map(d=><option key={d}>{d}</option>)}</select></label>
   <label>Bio status<select aria-label="Bio status" value={gap} onChange={e=>setGap(e.target.value)}><option value="">All</option>{['MP · Single punch, Out missing','MP · Single punch, In missing','MP · Multiple punches',...Object.values(BIO_NAME)].map(g=><option key={g}>{g}</option>)}</select></label>
   <label>Change<select aria-label="Change" value={change} onChange={e=>setChange(e.target.value)}><option value="P">MP / HD / DO / HM / A → P</option><option value="MP">P* → bio status (take back)</option><option value="">All</option></select></label>
   <label>Day status<select aria-label="Day status" value={lock} onChange={e=>setLock(e.target.value)}><option value="open">Not locked</option><option value="locked">Locked days</option><option value="">All</option></select></label>
   <label>Employee ID or name<input aria-label="Employee ID or name" type="search" data-smart-search value={search} placeholder="CMLL17824 or Abhishek" onChange={e=>setSearch(e.target.value)}/></label>
  </div>
  <div className="rect-otp-bar">
   <button type="button" onClick={()=>setPicked(old=>{const next=new Map(old);for(const r of matching)if(!next.has(r.key))next.set(r.key,{remark:''});return next;})} disabled={!matching.length}><CheckCheck/>Select all matching</button>
   <button type="button" onClick={()=>setPicked(new Map())} disabled={!picked.size}><X/>Clear</button>
   {view&&<span className="help-text">Show: {view.label}</span>}
   <span role="status">{matching.length} matching · {chosen.length} selected ({employees} employee{employees===1?'':'s'})</span>
  </div>
  <label className="rect-otp-common">Common remark for selected<input aria-label="Common remark" maxLength={200} value={common} placeholder="Punch missed, present per site register" onChange={e=>setCommon(e.target.value)}/></label>
  <div className="attendance-table freeze-head"><table className="rect-table" aria-label="Changes for Directors' OTP">
   <thead><tr><th><span className="sr-only">Select</span></th>{head('Employee ID','code')}{head('Name','name')}{head('Designation','designation')}{head('Date','date')}{head('Bio','bio')}{head('Change','change')}{head('Remark','remark')}</tr></thead>
   <tbody>{matching.length?listed.slice(0,300).map(r=>{const on=picked.has(r.key);return <tr key={r.key} className={on?'rect-otp-on':undefined}>
    <td><input type="checkbox" aria-label={`Select ${r.p.name} ${show(r.d.date)}`} checked={on} onChange={e=>toggle(r,e.target.checked)}/></td>
    <td>{r.p.code}</td><td>{r.p.name}</td><td>{r.p.designation||'—'}</td>
    <td>{show(r.d.date)}{r.d.locked&&<span className="rect-locked" title="Locked day"><Lock/>Locked</span>}</td>
    <td><b className={r.d.kind!=='corrected'&&r.d.bio==='MP'?'dat-code '+(r.d.onePunch?'dat-mp-one':'dat-mp'):'rect-orange'}>{r.d.kind==='corrected'?'P*':r.d.bio}</b><small className="register-sub">{bioGap(r.d)}{r.d.punches.length?' · '+r.d.punches.join(', '):''}</small></td>
    <td>{r.to==='P'?`${r.d.bio} → P`:`P* → ${r.d.bio}`}</td>
    <td>{r.to==='P'?(on?<input aria-label={`Remark for ${r.p.name} ${show(r.d.date)}`} maxLength={200} value={picked.get(r.key)!.remark} placeholder={common||'Remark'}
      onChange={e=>{const remark=e.target.value;setPicked(old=>new Map(old).set(r.key,{remark}));}}/>:<span className="help-text">{r.d.kind==='corrected'?r.d.remark:'—'}</span>):'Correction taken back'}</td></tr>;})
    :<tr><td colSpan={8} className="attendance-empty">{rows.length?'No change matches these criteria.':'Nothing to change in these dates.'}</td></tr>}</tbody>
  </table></div>
  {matching.length>300&&<p className="help-text">The first 300 of {matching.length} matching lines are shown; "Select all matching" selects all {matching.length}.</p>}
  <div className="rect-otp-send">
   <span>Send the OTP request to</span>
   {approval.directors.map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
   <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':pending?'Request a new OTP':'Request one OTP'}</button>
  </div>
  {pending&&<div className="rect-otp-enter" role="group" aria-label="Enter the Directors' OTP">
   <p><KeyRound/>OTP sent on CMLLHRBOT to {pending.directors.join(', ')} for <b>{pending.count} change{pending.count===1?'':'s'}</b> ({pending.employees} employee{pending.employees===1?'':'s'}), valid till {time(pending.expires)}.
    The OTP makes exactly these changes; a selection changed after this needs a new OTP.</p>
   <input aria-label="Directors' OTP" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
   <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Checking…':'Verify and apply'}</button>
   <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
  </div>}
  {prepared&&<p className="attendance-success" role="status">{prepared}</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
 </section>;
}

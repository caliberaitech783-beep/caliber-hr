import {useCallback,useEffect,useState} from 'react';
import {KeyRound,RefreshCw,Search,Send,Shuffle} from 'lucide-react';
import {api,type Lookup} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './rectification.css';

/* Working at another site (owner, 8 Dec 2026): an employee of one site (his home site) who works and punches at another
   site's machines for some dates. HR enters the Employee ID, the site where he works, the machine user ID he punches with
   there, the dates and a reason; a Director's OTP saves it. On those dates his punches there count at his home site
   (Other Staff, Rectification, Final Report, Pulse-II), and the other site leaves them out. Ending early also needs the OTP.
   Server: server/dat-deputation.mjs. */

type Entry={id:string;code:string;name:string;homeSite:string;workSite:string;machineId:string;from:string;to:string;reason:string;status:string;addedBy:string;endedBy:string;endReason:string};
type Pending={id:string;kind:'add'|'end';code:string;name:string;workSite:string;machineId:string;from:string;to:string;endDate?:string;directors:string[];requestedBy:string;expires:string;others?:{code:string;name:string}[]};
type View={site:string;today:string;entries:Entry[];machineSites:string[];approval:{canRequest:boolean;officeHr:string[];directors:{name:string;username:string}[];pending:Pending[]}};
type Line={registerId:string;code:string;name:string;designation:string;department:string};
type Check={workSite:string;machineId:string;lines:{code:string;name:string;site:string}[];punches:number};

const dmy=(d:string)=>d?d.split('-').reverse().join('-'):'—';
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const statusOf=(e:Entry,today:string)=>e.status==='CANCELLED'?'Cancelled':e.to<today?'Ended':e.from>today?'Starts later':'In force';
const sortValue=(e:Entry,key:string)=>key==='code'?e.code:key==='name'?e.name:key==='home'?e.homeSite:key==='work'?e.workSite:key==='machine'?e.machineId:key==='from'?e.from:key==='to'?e.to:key==='status'?e.status:key==='reason'?e.reason:e.addedBy;

export default function DatDeputation({grant}:{grant:string}){
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(''),[view,setView]=useState<View|null>(null);
 const [busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[done,setDone]=useState('');
 const [employeeId,setEmployeeId]=useState(''),[line,setLine]=useState<Line|null>(null),[workSite,setWorkSite]=useState(''),[machineId,setMachineId]=useState('');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[reason,setReason]=useState(''),[check,setCheck]=useState<Check|null>(null),[directors,setDirectors]=useState<Set<string>>(new Set());
 const [otps,setOtps]=useState<Record<string,string>>({}),[ending,setEnding]=useState<{id:string;endDate:string;reason:string}|null>(null);

 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setProblem((e as Error).message);}});return()=>{live=false;};},[grant]);
 const load=useCallback(async(name:string)=>{
  if(!name){setView(null);return;}
  setBusy('load');setProblem('');
  try{const out=await api<View>(grant,'attendance/dat/deputation?'+new URLSearchParams({site:name}));setView(out);setDirectors(new Set(out.approval.directors.map(d=>d.username)));}
  catch(e){setView(null);setProblem((e as Error).message);}finally{setBusy('');}
 },[grant]);
 useEffect(()=>{setLine(null);setEmployeeId('');setCheck(null);setEnding(null);setDone('');void load(site);},[site,load]);

 const run=async(name:string,fn:()=>Promise<void>)=>{setBusy(name);setProblem('');setDone('');try{await fn();}catch(e){setProblem((e as Error).message);}finally{setBusy('');}};
 const findEmployee=()=>run('find',async()=>{setLine(null);setLine(await api<Line>(grant,'attendance/dat/deputation/employee?'+new URLSearchParams({site,id:employeeId.trim()})));});
 const checkId=()=>run('check',async()=>{
  if(!workSite||!machineId.trim()||!from||!to)throw new Error('Choose the site, the machine user ID and the dates first.');
  setCheck(await api<Check>(grant,'attendance/dat/deputation/check?'+new URLSearchParams({site,workSite,machineId:machineId.trim(),from,to})));
 });
 const request=()=>run('request',async()=>{
  if(!line)throw new Error('Find the employee first.');
  if(!directors.size)throw new Error('Choose at least one Director.');
  await api(grant,'attendance/dat/deputation/otp','POST',{site,employeeId:line.code,workSite,machineId:machineId.trim(),from,to,reason,directors:[...directors]},90_000);
  await load(site);setDone(`OTP sent to the Directors for ${line.code} ${line.name}. Enter it below.`);
 });
 const requestEnd=()=>run('end',async()=>{
  if(!ending)return;
  if(!directors.size)throw new Error('Choose at least one Director.');
  await api(grant,'attendance/dat/deputation/end/otp','POST',{site,id:ending.id,endDate:ending.endDate,reason:ending.reason,directors:[...directors]},90_000);
  setEnding(null);await load(site);setDone('OTP sent to the Directors to end the entry. Enter it below.');
 });
 const verify=(p:Pending)=>run('verify:'+p.id,async()=>{
  const otp=(otps[p.id]||'').trim();
  if(!/^\d{6}$/.test(otp))throw new Error(`Enter the 6-digit OTP the Director told you for ${p.code} ${p.name}.`);
  try{
   const out=await api<{kind:string;code:string;name:string;workSite:string;from?:string;to?:string;endDate?:string;cancelled?:boolean}>(grant,'attendance/dat/deputation/verify','POST',{site,id:p.id,otp},90_000);
   setOtps(o=>({...o,[p.id]:''}));await load(site);
   if(out.kind==='add'){setLine(null);setEmployeeId('');setMachineId('');setReason('');setCheck(null);}
   setDone(out.kind==='add'?`Saved: ${out.code} ${out.name} works at ${out.workSite} from ${dmy(out.from||'')} to ${dmy(out.to||'')}. His punches there count at ${site} on those dates. Days already locked: press Final Report › Refresh leave / OD / punches on locked days at ${site} and at ${out.workSite}.`
    :out.cancelled?`Cancelled: ${out.code} ${out.name} no longer works at ${out.workSite} on any date.`:`Ended: ${out.code} ${out.name} works at ${out.workSite} up to ${dmy(out.endDate||'')}.`);
  }catch(e){setOtps(o=>({...o,[p.id]:''}));throw e;}
 });
 const cancel=(p:Pending)=>run('cancel:'+p.id,async()=>{await api(grant,'attendance/dat/deputation/cancel','POST',{site,id:p.id});setOtps(o=>({...o,[p.id]:''}));await load(site);});

 const entries=view?.entries||[],{sorted,sort,onSort}=useTableSort(entries,sortValue),approval=view?.approval,today=view?.today||'';
 const head=(key:string,label:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <section className="data-card manual-biometric rectification" aria-label="Working at another site">
  <h2><Shuffle/>Working at another site</h2>
  <p className="help-text">For an employee who works and punches at another site's machines for some days. On the dates saved here, his punches there count at his own site (Other Staff, Rectification, Final Report, salary and Pulse-II), and the other site leaves them out. Saved and ended only with a Director's OTP. Days already locked change only when Final Report › Refresh leave / OD / punches on locked days is pressed at both sites.</p>
  <div className="roster-filters"><label>His own site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select site'}</option>{(sites||[]).map(s=><option key={s} value={s}>{s}</option>)}</select></label>
   {site&&<button type="button" disabled={Boolean(busy)} onClick={()=>void load(site)}><RefreshCw className={busy==='load'?'spin':undefined}/>Show again</button>}</div>
  {!site&&<p className="roster-hint">Select the employee's own site first.</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
  {done&&<p className="roster-saved" role="status">{done}</p>}
  {view&&approval&&<>
   {!approval.canRequest?<p className="roster-warn rect-otp-note" role="status">Only the Office HR of {view.site}{approval.officeHr.length?` (${approval.officeHr.join(', ')})`:''} or an HR administrator can add or end an entry.</p>:
   <div className="rect-otp" role="group" aria-label="Add working at another site">
    <h3>Add</h3>
    <div className="roster-filters">
     <label>Employee ID<input value={employeeId} placeholder="CMLL12345" onChange={e=>{setEmployeeId(e.target.value);setLine(null);}}/></label>
     <button type="button" disabled={Boolean(busy)||!employeeId.trim()} onClick={()=>void findEmployee()}><Search/>{busy==='find'?'Finding…':'Find'}</button>
     {line&&<span className="roster-saved" aria-label="Employee found">{line.code} {line.name}{line.designation?` · ${line.designation}`:''}</span>}
    </div>
    <div className="roster-filters">
     <label>Working at<select value={workSite} onChange={e=>{setWorkSite(e.target.value);setCheck(null);}}><option value="">Select site</option>{view.machineSites.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
     <label>Machine user ID there<input value={machineId} placeholder="ID on that site's machine" onChange={e=>{setMachineId(e.target.value);setCheck(null);}}/></label>
     <label>From date<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setCheck(null);}}/></label>
     <label>To date<input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setCheck(null);}}/></label>
     <button type="button" disabled={Boolean(busy)} onClick={()=>void checkId()}>{busy==='check'?'Checking…':'Check machine ID'}</button>
    </div>
    <p className="roster-hint">Machine user ID: at Jayant and Dudhichua the A-Form No. he is enrolled with on that site's machine; at the other sites his Employee ID number.</p>
    {check&&<p className={check.lines.length?'roster-warn':'roster-hint'} role="status" aria-label="Machine ID check">At {check.workSite}, ID {check.machineId} has {check.punches} punch{check.punches===1?'':'es'} in these dates. {check.lines.length?`In Employee Master there it is ${check.lines.map(l=>`${l.code} ${l.name} (${l.site})`).join(', ')}: on these dates those punches will count for ${line?`${line.code} ${line.name}`:'this employee'}.`:'It is no Employee Master line there.'}</p>}
    <label className="rect-otp-remark">Reason<input value={reason} maxLength={200} placeholder="For example: sent to Jayant for drilling work" onChange={e=>setReason(e.target.value)}/></label>
    <div className="rect-otp-send">
     <span>Send the OTP request to</span>
     {approval.directors.map(d=><label key={d.username}><input type="checkbox" checked={directors.has(d.username)} onChange={e=>setDirectors(old=>{const next=new Set(old);if(e.target.checked)next.add(d.username);else next.delete(d.username);return next;})}/>{d.name}</label>)}
     <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':'Request OTP'}</button>
    </div>
   </div>}
   {approval.pending.map(p=><div key={p.id} className="rect-otp-enter" role="group" aria-label={`Enter the Directors' OTP for ${p.code}`}>
    <p><KeyRound/>{p.kind==='end'?'End':'Add'}: <b>{p.code} {p.name}</b> at {p.workSite} (machine ID {p.machineId}), {p.kind==='end'?`up to ${dmy(p.endDate||'')}`:`${dmy(p.from)} to ${dmy(p.to)}`}. OTP sent on CMLLHRBOT to {p.directors.join(', ')} by {p.requestedBy}, valid till {time(p.expires)}.</p>
    {approval.canRequest&&<><input aria-label={`Directors' OTP for ${p.code}`} name={`depute-otp-${p.id}`} autoComplete="off" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otps[p.id]||''} onChange={e=>setOtps(o=>({...o,[p.id]:e.target.value.replace(/\D/g,'')}))}/>
     <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void verify(p)}>{busy==='verify:'+p.id?'Checking…':'Verify and save'}</button>
     <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel(p)}>{busy==='cancel:'+p.id?'Cancelling…':'Cancel this request'}</button></>}
   </div>)}
   {ending&&approval.canRequest&&<div className="rect-otp" role="group" aria-label="End early">
    <h3>End early</h3>
    <div className="roster-filters"><label>Last date at the other site<input type="date" value={ending.endDate} onChange={e=>setEnding({...ending,endDate:e.target.value})}/></label>
     <label className="rect-otp-remark">Reason<input value={ending.reason} maxLength={200} onChange={e=>setEnding({...ending,reason:e.target.value})}/></label>
     <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void requestEnd()}><Send/>{busy==='end'?'Sending…':'Request OTP to end'}</button>
     <button type="button" onClick={()=>setEnding(null)}>Close</button></div>
    <p className="roster-hint">A date before the From date cancels the entry.</p>
   </div>}
   <div className="attendance-table"><table aria-label={`Working at another site · ${view.site}`}><thead><tr>
    {head('code','Employee ID')}{head('name','Name')}{head('home','Own site')}{head('work','Working at')}{head('machine','Machine ID there')}{head('from','From')}{head('to','To')}{head('status','Status')}{head('reason','Reason')}{head('by','Added by')}<th>Action</th></tr></thead>
    <tbody>{sorted.length?sorted.map(e=><tr key={e.id}><td>{e.code}</td><td>{e.name}</td><td>{e.homeSite}</td><td>{e.workSite}</td><td>{e.machineId}</td><td>{dmy(e.from)}</td><td>{dmy(e.to)}</td>
     <td>{statusOf(e,today)}{e.endedBy?` (${e.endReason})`:''}</td><td>{e.reason}</td><td>{e.addedBy}</td>
     <td>{approval.canRequest&&e.status==='ACTIVE'&&e.homeSite===view.site&&e.to>=today?<button type="button" className="link-button" onClick={()=>setEnding({id:e.id,endDate:today<e.from?e.from:today,reason:''})}>End early</button>:''}</td></tr>)
     :<tr><td colSpan={11}>No one of {view.site} works at another site, and no one of another site works here.</td></tr>}</tbody></table></div>
  </>}
 </section>;
}

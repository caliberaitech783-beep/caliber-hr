import {useCallback,useEffect,useRef,useState} from 'react';
import {KeyRound,RefreshCw,Search,Send,Shuffle} from 'lucide-react';
import {api,type Lookup} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './rectification.css';
import {siteNameChoices} from './offeredSites';

/* Working at another site (owner, 8 Dec 2026): an employee of one site (his home site) who works and punches at another
   site's machines for some dates. HR enters the Employee ID, the site where he works, the machine user ID he punches with
   there, the dates and a reason; the OTP of his own site's PM saves it (owner, 14 Dec 2026; a Director's before). On those dates his punches there count at his home site
   (Other Staff, Rectification, Final Report, Pulse-II), and the other site leaves them out. Ending early also needs the OTP.
   A driver or operator (attendance on trip cards) may leave the machine user ID blank (owner, 17 Dec 2026): the entry then
   moves only his trip card duties, no machine punch.
   Server: server/dat-deputation.mjs. */

type Entry={id:string;code:string;name:string;homeSite:string;workSite:string;machineId:string;from:string;to:string;reason:string;status:string;addedBy:string;endedBy:string;endReason:string};
type Pending={id:string;kind:'add'|'end'|'bulk';lines?:{code:string;name:string;workSite:string;machineId:string;from:string;to:string}[];code:string;name:string;workSite:string;machineId:string;from:string;to:string;endDate?:string;sentTo?:string[];requestedBy:string;expires:string;others?:{code:string;name:string}[]};
type View={site:string;today:string;entries:Entry[];machineSites:string[];approval:{canRequest:boolean;officeHr:string[];pms?:{username:string;connected:boolean}[];pending:Pending[]}};
type Line={registerId:string;code:string;name:string;designation:string;department:string;tripCard?:boolean};
type Check={workSite:string;machineId:string;lines:{code:string;name:string;site:string}[];punches:number};

const dmy=(d:string)=>d?d.split('-').reverse().join('-'):'—';
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const statusOf=(e:Entry,today:string)=>e.status==='CANCELLED'?'Cancelled':e.to<today?'Ended':e.from>today?'Starts later':'In force';
const machineText=(id:string)=>id||'None (trip cards only)';
const sortValue=(e:Entry,key:string)=>key==='code'?e.code:key==='name'?e.name:key==='home'?e.homeSite:key==='work'?e.workSite:key==='machine'?e.machineId:key==='from'?e.from:key==='to'?e.to:key==='status'?e.status:key==='reason'?e.reason:e.addedBy;

/* Opened from a line of Trip card and logbook › At another site (owner, 14 Dec 2026: "Haan, laga do"): the form comes
   filled for that person. Nothing is saved without the PM's OTP, and HR can change every box first. */
export type DeputationStart={site:string;code:string;workSite:string;machineId:string;from:string;to:string;reason:string};

export default function DatDeputation({grant,start,onSaved}:{grant:string;start?:DeputationStart;onSaved?:()=>void}){
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(start?.site||''),[view,setView]=useState<View|null>(null);
 const [busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[done,setDone]=useState('');
 const [employeeId,setEmployeeId]=useState(''),[line,setLine]=useState<Line|null>(null),[workSite,setWorkSite]=useState(start?.workSite||''),[machineId,setMachineId]=useState(start?.machineId||'');
 const [from,setFrom]=useState(start?.from||''),[to,setTo]=useState(start?.to||''),[reason,setReason]=useState(start?.reason||''),[check,setCheck]=useState<Check|null>(null);
 const [otps,setOtps]=useState<Record<string,string>>({}),[ending,setEnding]=useState<{id:string;endDate:string;reason:string}|null>(null);
 const [saved,setSaved]=useState(false),begun=useRef(false),startCode=start?.code||'';

 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setProblem((e as Error).message);}});return()=>{live=false;};},[grant]);
 const load=useCallback(async(name:string)=>{
  if(!name){setView(null);return;}
  setBusy('load');setProblem('');
  try{const out=await api<View>(grant,'attendance/dat/deputation?'+new URLSearchParams({site:name}));setView(out);}
  catch(e){setView(null);setProblem((e as Error).message);}finally{setBusy('');}
 },[grant]);
 useEffect(()=>{setLine(null);setEmployeeId(startCode);setCheck(null);setEnding(null);setDone('');void load(site);},[site,load,startCode]);

 const run=async(name:string,fn:()=>Promise<void>)=>{setBusy(name);setProblem('');setDone('');try{await fn();}catch(e){setProblem((e as Error).message);}finally{setBusy('');}};
 const findEmployee=()=>run('find',async()=>{setLine(null);setLine(await api<Line>(grant,'attendance/dat/deputation/employee?'+new URLSearchParams({site,id:employeeId.trim()})));});
 const checkId=()=>run('check',async()=>{
  if(!machineId.trim()&&line?.tripCard)throw new Error('No machine user ID: nothing to check. Only his trip card duties move.');
  if(!workSite||!machineId.trim()||!from||!to)throw new Error('Choose the site, the machine user ID and the dates first.');
  setCheck(await api<Check>(grant,'attendance/dat/deputation/check?'+new URLSearchParams({site,workSite,machineId:machineId.trim(),from,to})));
 });
 // Opened from the report: find the person and check the machine ID at once, so HR sees whose punches they are.
 useEffect(()=>{
  if(!start||!view||begun.current)return;
  begun.current=true;
  if(!view.machineSites.includes(start.workSite))setWorkSite('');
  if(!view.approval.canRequest)return;
  void run('find',async()=>{
   setLine(await api<Line>(grant,'attendance/dat/deputation/employee?'+new URLSearchParams({site,id:start.code})));
   if(start.machineId&&view.machineSites.includes(start.workSite))setCheck(await api<Check>(grant,'attendance/dat/deputation/check?'+new URLSearchParams({site,workSite:start.workSite,machineId:start.machineId,from:start.from,to:start.to})));
  });
 },[start,view,grant,site]);
 const request=()=>run('request',async()=>{
  if(!line)throw new Error('Find the employee first.');
  await api(grant,'attendance/dat/deputation/otp','POST',{site,employeeId:line.code,workSite,machineId:machineId.trim(),from,to,reason},90_000);
  await load(site);setDone(`OTP sent to the PM of ${site} for ${line.code} ${line.name}. Enter it below.`);
 });
 const requestEnd=()=>run('end',async()=>{
  if(!ending)return;
  await api(grant,'attendance/dat/deputation/end/otp','POST',{site,id:ending.id,endDate:ending.endDate,reason:ending.reason},90_000);
  setEnding(null);await load(site);setDone(`OTP sent to the PM of ${site} to end the entry. Enter it below.`);
 });
 const verify=(p:Pending)=>run('verify:'+p.id,async()=>{
  const otp=(otps[p.id]||'').trim();
  if(!/^\d{6}$/.test(otp))throw new Error(`Enter the 6-digit OTP the PM told you for ${p.code} ${p.name}.`);
  try{
   const out=await api<{kind:string;code:string;name:string;workSite:string;machineId?:string;from?:string;to?:string;endDate?:string;cancelled?:boolean;saved?:{code:string;name:string;workSite:string}[];refused?:{code:string;name:string;reason:string}[]}>(grant,'attendance/dat/deputation/verify','POST',{site,id:p.id,otp},90_000);
   setOtps(o=>({...o,[p.id]:''}));await load(site);
   if(out.kind==='bulk'){onSaved?.();setDone(`Saved ${out.saved?.length||0} of the list by the PM's OTP: ${(out.saved||[]).map(s=>`${s.code} ${s.name} at ${s.workSite}`).join(', ')||'none'}.${out.refused?.length?` Not saved: ${out.refused.map(r=>`${r.code} ${r.name}: ${r.reason}`).join('; ')}.`:''}`);return;}
   if(out.kind==='add'){setLine(null);setEmployeeId('');setMachineId('');setReason('');setCheck(null);}
   if(out.kind==='add'){setSaved(true);onSaved?.();}
   setDone(out.kind==='add'?(out.machineId?`Saved: ${out.code} ${out.name} works at ${out.workSite} from ${dmy(out.from||'')} to ${dmy(out.to||'')}. His punches there count at ${site} on those dates. Days already locked: press Final Report › Refresh leave / OD / punches on locked days at ${site} and at ${out.workSite}.`
    :`Saved: ${out.code} ${out.name} works at ${out.workSite} from ${dmy(out.from||'')} to ${dmy(out.to||'')}. His trip card duties there count at ${site} on those dates (Pulse-II takes it within a minute). No machine punch is moved.`)
    :out.cancelled?`Cancelled: ${out.code} ${out.name} no longer works at ${out.workSite} on any date.`:`Ended: ${out.code} ${out.name} works at ${out.workSite} up to ${dmy(out.endDate||'')}.`);
  }catch(e){setOtps(o=>({...o,[p.id]:''}));throw e;}
 });
 const cancel=(p:Pending)=>run('cancel:'+p.id,async()=>{await api(grant,'attendance/dat/deputation/cancel','POST',{site,id:p.id});setOtps(o=>({...o,[p.id]:''}));await load(site);});

 const entries=view?.entries||[],{sorted,sort,onSort}=useTableSort(entries,sortValue),approval=view?.approval,pms=approval?.pms||[],today=view?.today||'';
 // From the report only this person's waiting OTP shows, and the form leaves while it waits and once it is saved.
 const sameNumber=(a:string,b:string)=>a.replace(/^\D+/,'').replace(/^0+/,'')===b.replace(/^\D+/,'').replace(/^0+/,'');
 const waiting=(approval?.pending||[]).filter(p=>!start||(p.kind==='bulk'?(p.lines||[]).some(l=>sameNumber(l.code,start.code)):sameNumber(p.code,start.code))),formOpen=!start||(!saved&&!waiting.length);
 const head=(key:string,label:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <section className="data-card manual-biometric rectification" aria-label="Working at another site">
  {!start&&<><h2><Shuffle/>Working at another site</h2>
  <p className="help-text">For an employee who works and punches at another site's machines for some days. On the dates saved here, his punches there count at his own site (Other Staff, Rectification, Final Report, salary and Pulse-II), and the other site leaves them out. Saved and ended only with the OTP of his own site's PM. Days already locked change only when Final Report › Refresh leave / OD / punches on locked days is pressed at both sites.</p>
  <div className="roster-filters"><label>His own site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select site'}</option>{siteNameChoices(sites||[],site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   {site&&<button type="button" disabled={Boolean(busy)} onClick={()=>void load(site)}><RefreshCw className={busy==='load'?'spin':undefined}/>Show again</button>}</div></>}
  {start&&!view&&!problem&&<p className="roster-hint">Loading…</p>}
  {!site&&<p className="roster-hint">Select the employee's own site first.</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
  {done&&<p className="roster-saved" role="status">{done}</p>}
  {view&&approval&&<>
   {!approval.canRequest?<p className="roster-warn rect-otp-note" role="status">Only the Office HR of {view.site}{approval.officeHr.length?` (${approval.officeHr.join(', ')})`:''} or an HR administrator can add or end an entry.</p>:formOpen&&
   <div className="rect-otp" role="group" aria-label="Add working at another site">
    {!start&&<h3>Add</h3>}
    <div className="roster-filters">
     <label>Employee ID<input value={employeeId} placeholder="CMLL12345" onChange={e=>{setEmployeeId(e.target.value);setLine(null);}}/></label>
     <button type="button" disabled={Boolean(busy)||!employeeId.trim()} onClick={()=>void findEmployee()}><Search/>{busy==='find'?'Finding…':'Find'}</button>
     {line&&<span className="roster-saved" aria-label="Employee found">{line.code} {line.name}{line.designation?` · ${line.designation}`:''}</span>}
    </div>
    <div className="roster-filters">
     <label>Working at<select value={workSite} onChange={e=>{setWorkSite(e.target.value);setCheck(null);}}><option value="">Select site</option>{siteNameChoices(view.machineSites,workSite).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
     <label>{line?.tripCard?'Machine user ID there (optional)':'Machine user ID there'}<input value={machineId} placeholder={line?.tripCard?'Blank: trip cards only':"ID on that site's machine"} onChange={e=>{setMachineId(e.target.value);setCheck(null);}}/></label>
     <label>From date<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setCheck(null);}}/></label>
     <label>To date<input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setCheck(null);}}/></label>
     <button type="button" disabled={Boolean(busy)} onClick={()=>void checkId()}>{busy==='check'?'Checking…':'Check machine ID'}</button>
    </div>
    <p className="roster-hint">Machine user ID: at Jayant and Dudhichua the A-Form No. he is enrolled with on that site's machine; at the other sites his Employee ID number.{line?.tripCard?` ${line.code} is a driver / operator: leave it blank when he works there on trip cards only. Then only his trip card duties count at ${view.site}; type it only if he also punches on that site's machine.`:''}</p>
    {check&&<p className={check.lines.length?'roster-warn':'roster-hint'} role="status" aria-label="Machine ID check">At {check.workSite}, ID {check.machineId} has {check.punches} punch{check.punches===1?'':'es'} in these dates. {check.lines.length?`In Employee Master there it is ${check.lines.map(l=>`${l.code} ${l.name} (${l.site})`).join(', ')}: on these dates those punches will count for ${line?`${line.code} ${line.name}`:'this employee'}.`:'It is no Employee Master line there.'}</p>}
    <label className="rect-otp-remark">Reason<input value={reason} maxLength={200} placeholder="For example: sent to Jayant for drilling work" onChange={e=>setReason(e.target.value)}/></label>
    <div className="rect-otp-send">
     <span>OTP goes to the PM of {view.site}: {pms.length?pms.map(p=>`${p.username}${p.connected?'':' (not on CMLLHRBOT)'}`).join(', '):<b>not set. Set the Project Manager in Approval Master › Hierarchy</b>}</span>
     <button type="button" className="rect-lock" disabled={Boolean(busy)||!pms.some(p=>p.connected)} onClick={()=>void request()}>{busy==='request'?<RefreshCw className="spin"/>:<Send/>}{busy==='request'?'Sending…':'Request OTP'}</button>
    </div>
   </div>}
   {waiting.map(p=><div key={p.id} className="rect-otp-enter" role="group" aria-label={`Enter the PM's OTP for ${p.code}`}>
    <p><KeyRound/>{p.kind==='bulk'?<>Add a list of {(p.lines||[]).length}: {(p.lines||[]).map(l=>`${l.code} ${l.name} at ${l.workSite}, ${dmy(l.from)} to ${dmy(l.to)}`).join('; ')}</>
     :<>{p.kind==='end'?'End':'Add'}: <b>{p.code} {p.name}</b> at {p.workSite} ({p.machineId?`machine ID ${p.machineId}`:'trip cards only, no machine ID'}), {p.kind==='end'?`up to ${dmy(p.endDate||'')}`:`${dmy(p.from)} to ${dmy(p.to)}`}</>}. OTP sent on CMLLHRBOT to {(p.sentTo||[]).join(', ')} (PM) by {p.requestedBy}, valid till {time(p.expires)}.</p>
    {approval.canRequest&&<><input aria-label={p.kind==='bulk'?`PM's OTP for the list of ${(p.lines||[]).length}`:`PM's OTP for ${p.code}`} name={`depute-otp-${p.id}`} autoComplete="off" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otps[p.id]||''} onChange={e=>setOtps(o=>({...o,[p.id]:e.target.value.replace(/\D/g,'')}))}/>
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
   {!start&&<div className="attendance-table"><table aria-label={`Working at another site · ${view.site}`}><thead><tr>
    {head('code','Employee ID')}{head('name','Name')}{head('home','Own site')}{head('work','Working at')}{head('machine','Machine ID there')}{head('from','From')}{head('to','To')}{head('status','Status')}{head('reason','Reason')}{head('by','Added by')}<th>Action</th></tr></thead>
    <tbody>{sorted.length?sorted.map(e=><tr key={e.id}><td>{e.code}</td><td>{e.name}</td><td>{e.homeSite}</td><td>{e.workSite}</td><td>{machineText(e.machineId)}</td><td>{dmy(e.from)}</td><td>{dmy(e.to)}</td>
     <td>{statusOf(e,today)}{e.endedBy?` (${e.endReason})`:''}</td><td>{e.reason}</td><td>{e.addedBy}</td>
     <td>{approval.canRequest&&e.status==='ACTIVE'&&e.homeSite===view.site&&e.to>=today?<button type="button" className="link-button" onClick={()=>setEnding({id:e.id,endDate:today<e.from?e.from:today,reason:''})}>End early</button>:''}</td></tr>)
     :<tr><td colSpan={11}>No one of {view.site} works at another site, and no one of another site works here.</td></tr>}</tbody></table></div>}
  </>}
 </section>;
}

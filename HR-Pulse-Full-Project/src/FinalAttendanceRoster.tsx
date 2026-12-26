import {useEffect,useMemo,useState} from 'react';
import {Download,Lock,RefreshCw,Search,TriangleAlert} from 'lucide-react';
import {api,type Lookup} from './api';
import {downloadExcel} from './excelFiles';
import {CATEGORY_LABEL,mergeFinalRoster,monthName,rosterMonths,staffRange,type Category,type Line,type MisRoster1,type StaffReport,type Totals} from './finalRosterModel';
import './manual-biometric.css';
import './rectification.css';

/* Attendance Management › Biometric Attendance › Final Attendance Roster (owner, 29 Nov 2026, "Option A (sirf view)").
   Drivers and operators from Pulse-II's Roster 1, other staff from HR Pulse's Final Report, one line per employee. Read only:
   marking final and the salary lock stay in Pulse-II (Masters › Final Attendance Roster). Rules: finalRosterModel.ts. */

const india=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,10);
const show=(day:string)=>day.split('-').reverse().join('-');
const n=(value:number)=>value.toLocaleString('en-IN');
const when=(at:string|null)=>{const t=Date.parse(at||'');return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase():'';};
const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
const TONE:Record<string,string>={P:'plain','P*':'fixed','PH-W':'fixed',HD:'orange',MP:'orange',A:'red',LWP:'red',L:'orange',CO:'orange',OD:'fixed',PH:'p',WO:'plain',VTC:'grey',DO:'grey',HM:'grey','?':'grey'};
const markClass=(mark:string)=>'rect-final rect-'+(TONE[mark]||'plain');
const KEY:[string,string][]=[['P','Present'],['P*','Missing punch corrected'],['PH-W','Public holiday worked'],['HD','Half day'],['MP','Missing punch, not corrected'],['A','Absent'],['L','Leave'],['CO','Comp off'],
 ['OD','On duty'],['PH','Public holiday'],['WO','Weekly off'],['VTC','VTC training (not paid)'],['?','Day not locked by the Directors (Pulse-II)'],['DO','Device outage'],['HM','Working hours missing']];
const TOTALS:[string,keyof Totals][]=[['Present','present'],['Leave','leave'],['OD','od'],['PH / WO','ph'],['VTC','vtc'],['Absent','absent'],['Open','open']];
const SHOW:[string,string][]=[['all','All'],['driver','Drivers / operators'],['staff','Other staff']];

type Part<T>={data:T|null;error:string};

export default function FinalAttendanceRoster({grant}:{grant:string}){
 const today=india(),months=rosterMonths(today);
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(''),[month,setMonth]=useState(months[months.length-1]||'2026-11'),[error,setError]=useState('');
 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setError((e as Error).message);}});return()=>{live=false;};},[grant]);
 return <section className="data-card manual-biometric rectification final-attendance-roster" aria-label="Final Attendance Roster">
  <div className="attendance-filters">
   <label>Site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select site'}</option>{(sites||[]).map(s=><option key={s} value={s}>{s}</option>)}</select></label>
   <label>Month<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></label>
  </div>
  {error&&<p className="error" role="alert">Sites could not be loaded: {error}</p>}
  {!site?<p className="roster-hint">Select a site first. Drivers and operators come from Pulse-II&apos;s Final Attendance Roster (trip cards of the days the Directors locked); other staff from the Final Report here.</p>
   :<Roster key={site+'|'+month} grant={grant} site={site} month={month} today={today}/>}
 </section>;
}

function Roster({grant,site,month,today}:{grant:string;site:string;month:string;today:string}){
 const [mis,setMis]=useState<Part<MisRoster1>|null>(null),[staff,setStaff]=useState<Part<StaffReport>|null>(null),[run,setRun]=useState(0);
 const [filter,setFilter]=useState<'all'|Category>('all'),[search,setSearch]=useState('');
 const range=staffRange(month,today);
 useEffect(()=>{let live=true;setMis(null);setStaff(null);
  const part=<T,>(read:Promise<T>,set:(p:Part<T>)=>void)=>read.then(data=>{if(live)set({data,error:''});},e=>{if(live)set({data:null,error:(e as Error).message});});
  void part(api<MisRoster1>(grant,'attendance/mis/final-roster?'+new URLSearchParams({site,month}),'GET',undefined,90_000),setMis);
  if(range)void part(api<StaffReport>(grant,'attendance/dat/final?'+new URLSearchParams({site,from:range.from,to:range.to}),'GET',undefined,90_000),setStaff);
  else setStaff({data:null,error:''});
  return()=>{live=false;};},[run]); // eslint-disable-line react-hooks/exhaustive-deps
 const reading=!mis||!staff;
 const merged=useMemo(()=>mis&&staff?mergeFinalRoster(month,mis.data,staff.data):null,[mis,staff,month]);
 const needle=search.trim().toLowerCase();
 const lines=(merged?.lines||[]).filter(l=>(filter==='all'||l.category===filter)&&(!needle||[l.code,l.name,l.designation].some(v=>v?.toLowerCase().includes(needle))));
 const holidays=new Map((mis?.data?.holidays||[]).map(h=>[h.date,h.name]));
 async function exportExcel(){
  if(!merged)return;
  const head=(d:string)=>show(d);
  await downloadExcel(`final-attendance-roster-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${month}.xlsx`,
   ['Sr. No.','Employee ID','Name','Designation','Category',...merged.dates.map(head),...TOTALS.map(t=>t[0]),'Payable days (Pulse-II)','OT days (Pulse-II)'],
   merged.lines.map((l,i)=>({'Sr. No.':i+1,'Employee ID':l.code,Name:l.name,Designation:l.designation,Category:CATEGORY_LABEL[l.category],
    ...Object.fromEntries(merged.dates.map(d=>[head(d),l.days[d].mark])),...Object.fromEntries(TOTALS.map(([label,k])=>[label,l.totals[k]])),
    'Payable days (Pulse-II)':l.payableDays??'','OT days (Pulse-II)':l.otDays??''})));
 }
 const r1=mis?.data;
 return <>
  <div className="attendance-filters">
   <label>Show<select aria-label="Show" value={filter} onChange={e=>setFilter(e.target.value as 'all'|Category)}>{SHOW.map(([id,label])=><option key={id} value={id}>{label}{merged?` (${n(id==='all'?merged.lines.length:id==='driver'?merged.drivers:merged.staff)})`:''}</option>)}</select></label>
   <label className="dat-search"><Search/><input type="search" aria-label="Search employee" placeholder="Employee ID, name, designation…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <button type="button" disabled={reading} onClick={()=>setRun(x=>x+1)}><RefreshCw className={reading?'spin':undefined}/>{reading?'Reading…':'Show again'}</button>
   <button type="button" disabled={!merged?.lines.length} onClick={()=>void exportExcel()}><Download/>Download Excel</button>
  </div>
  <div className="final-roster-status" aria-label="Roster status">
   <div><h4>Drivers / operators · Pulse-II</h4>
    {!mis?<p className="help-text">Reading Pulse-II…</p>:mis.error?<p className="error" role="alert">{mis.error}</p>:r1&&<>
     <p>{r1.pendingDates.length?<span className="rect-orange"><TriangleAlert/>{n(r1.pendingDates.length)} day{r1.pendingDates.length===1?' is':'s are'} not locked by the Directors yet (shown ?)</span>:<span className="rect-p">Every day up to today is locked by the Directors</span>}</p>
     <p>Roster 1: <b>{r1.state.roster1?'Final':'Not final'}</b> · Salary roster: {r1.locked?<b className="rect-locked"><Lock/>Locked{r1.state.lockedBy?` by ${r1.state.lockedBy}`:''}{r1.state.lockedAt?` · ${when(r1.state.lockedAt)}`:''}</b>:<b>Not locked</b>}</p>
     <p className="help-text">{n(r1.summary.drivers)} people · {n(r1.summary.payableDays)} payable days · {n(r1.summary.otDays)} OT days. Marked final and locked in Pulse-II › Masters › Final Attendance Roster.</p></>}
   </div>
   <div><h4>Other staff · HR Pulse Final Report</h4>
    {!staff?<p className="help-text">Reading the Final Report…</p>:staff.error?<p className="error" role="alert">{staff.error}</p>:!range?<p className="help-text">This month has not started.</p>:merged&&<>
     <p>{merged.staffLocked===merged.staffDays?<span className="rect-p"><Lock/>Locked in Rectification: {show(range.from)} → {show(range.to)}</span>
      :<span className="rect-orange"><TriangleAlert/>{n(merged.staffDays-merged.staffLocked)} of {n(merged.staffDays)} days not locked in Rectification: shown as they stand now</span>}</p>
     <p className="help-text">{n(merged.staff)} people, up to {show(range.to)}.{merged.onTripCard>0&&` ${n(merged.onTripCard)} on a trip card of this site are shown with the drivers, as Pulse-II counts them.`}</p></>}
   </div>
  </div>
  {merged&&<>
   <div className="attendance-table"><table className="register-grid dat-grid rect-final-grid" aria-label="Final Attendance Roster">
    <thead><tr><th className="dat-fixed">Employee</th><th>Category</th>{merged.dates.map(d=><th key={d} title={holidays.get(d)||undefined}>{Number(d.slice(8))}<small className="register-sub">{WEEKDAY[new Date(d+'T00:00:00Z').getUTCDay()]}{holidays.has(d)?' · PH':''}</small></th>)}
     {TOTALS.map(([label])=><th key={label}>{label}</th>)}<th>Payable days</th><th>OT days</th></tr></thead>
    <tbody>{lines.length?lines.map(l=><Row key={l.key} line={l} dates={merged.dates}/>)
     :<tr><td colSpan={merged.dates.length+11} className="attendance-empty">{merged.lines.length?'No employee matches this choice.':`No attendance for ${site} in ${monthName(month)}.`}</td></tr>}</tbody>
   </table></div>
   <div className="dat-key rect-key" aria-label="Final Attendance Roster key">{KEY.map(([code,label])=><span key={code}><b className={markClass(code)}>{code}</b>{label}</span>)}</div>
   <p className="help-text">Payable days and OT days are Pulse-II&apos;s, for drivers and operators. Salary is paid from the roster Pulse-II locks.</p>
  </>}
 </>;
}

function Row({line,dates}:{line:Line;dates:string[]}){
 return <tr><td className="dat-fixed dat-name"><strong>{line.name}</strong><small className="register-sub">{[line.code,line.designation].filter(Boolean).join(' · ')}</small></td>
  <td>{CATEGORY_LABEL[line.category]}</td>
  {dates.map(d=>{const day=line.days[d];return <td key={d}>{day.mark?<b className={markClass(day.mark)} title={day.note||undefined}>{day.mark}</b>:'—'}</td>;})}
  {TOTALS.map(([label,k])=><td key={label} className={'roster-total'+(k==='absent'&&line.totals.absent?' rect-red':'')}>{line.totals[k]}</td>)}
  <td className="roster-total">{line.payableDays??'—'}</td><td className="roster-total">{line.otDays??'—'}</td></tr>;
}

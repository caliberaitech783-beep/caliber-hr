import {downloadExcel} from './excelFiles';
import {useEffect,useMemo,useState} from 'react';
import {Download} from 'lucide-react';
import {api} from './api';
import AttendanceRoster from './AttendanceRoster';
import type {AttendancePolicy} from '../server/attendance-policy.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';

/* Registers built from the server day calculation (GET attendance/register),
   which applies Settings › HR policy · attendance to biometric punches. */
export type RegisterDay={date:string;status:string;calendar?:string;shift?:string;note:string;in:string;out:string;workedMinutes:number|null;late:boolean;early:boolean;missPunch:boolean;gatePassMinutes:number;gatePassDeduction:number;exempt:boolean;punches?:string[]};
export type RegisterSummary={full:number;half:number;absent:number;missPunch:number;late:number;early:number;lateEarly:number;halfDutyCuts:number;duties:number;gatePassDeduction:number;H:number;PL?:number;L:number;CO?:number;OD:number;WO:number;IN:number};
export type RegisterRow={id:string;code:string;name:string;siteId:string;site:string;siteType:string;department?:string;shift:string;designation:string;exempt:boolean;shiftStart:string;shiftEnd:string;days:RegisterDay[];summary:RegisterSummary;
 /** Site roster only: false for a machine ID not linked to an employee; the machines and IDs the person punched on. */
 linked?:boolean;machinesUsed?:string[]};
export type Register={from:string;to:string;policy:AttendancePolicy;rows:RegisterRow[]};
export type RegisterMode='month'|'week-day'|'site'|'miss'|'gate';

export const STATUS:Record<string,string>={P:'Full duty',HD:'Half duty',A:'Absent',MP:'Miss punch',PL:'Paid leave (approved)',L:'Leave not approved / unpaid type (not paid)',CO:'Comp off',C:'C-off taken (paid as present)',HC:'Half day C-off',OD:'On duty',H:'Holiday',WO:'Weekly off',IN:'In (no Out yet)'};
const india=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,10);
const addDays=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*86_400_000).toISOString().slice(0,10);
export const monthRange=(month:string)=>{const[y,m]=month.split('-').map(Number);return {from:`${month}-01`,to:`${month}-${String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0')}`};};
export const weekStart=(date:string)=>addDays(date,-((new Date(date+'T00:00:00Z').getUTCDay()+6)%7));
export const hoursText=(minutes:number|null)=>minutes==null?'—':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
const money=(n:number)=>n?'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2}):'—';
const show=(date:string)=>date.split('-').reverse().join('-');
const datesBetween=(from:string,to:string)=>{const out:string[]=[];for(let d=from;d<=to;d=addDays(d,1))out.push(d);return out;};

/** Counts per site for one or more days. */
export function siteTotals(rows:RegisterRow[]){
 const sites=new Map<string,{site:string;employees:number;P:number;HD:number;A:number;MP:number;leave:number;off:number;late:number;early:number}>();
 for(const row of rows){
  const s=sites.get(row.site||'No site')||{site:row.site||'No site',employees:0,P:0,HD:0,A:0,MP:0,leave:0,off:0,late:0,early:0};
  s.employees++;
  for(const d of row.days){if(d.status==='P'||d.status==='IN')s.P++;else if(d.status==='HD')s.HD++;else if(d.status==='A')s.A++;else if(d.status==='MP')s.MP++;else if(d.status==='PL'||d.status==='L'||d.status==='OD')s.leave++;else s.off++;if(d.late)s.late++;if(d.early)s.early++;}
  sites.set(s.site,s);
 }
 return [...sites.values()].sort((a,b)=>a.site.localeCompare(b.site));
}

/* One-click heading sorting (owner, 30 Nov 2026, sorting audit): each column sorts by the value it shows. */
type DayLine={r:RegisterRow;d:RegisterDay};
const DAY_COLUMNS:Record<string,string>={Date:'date',Employee:'employee','Site / shift':'site',In:'in',Out:'out',Worked:'worked',Status:'status','Gate pass':'gate',Deduction:'deduction',Late:'late',Early:'early',Note:'note'};
/** "06:05" → minutes after midnight; "06:05 (+1)" (next morning) → after every time of the day itself; blank → null. */
const clockMinutes=(time:string)=>{const m=/^(\d{1,2}):(\d{2})/.exec(time||'');return m?Number(m[1])*60+Number(m[2])+(time.includes('+1')?1440:0):null;};
const daySortValue=({r,d}:DayLine,key:string)=>key==='date'?d.date:key==='employee'?r.name:key==='site'?[r.site,r.shift].filter(Boolean).join(' '):key==='in'?clockMinutes(d.in):key==='out'?clockMinutes(d.out):key==='worked'?d.workedMinutes:
 key==='status'?STATUS[d.status]||d.status:key==='gate'?d.gatePassMinutes||null:key==='deduction'?d.gatePassDeduction||0:key==='late'?(d.late?'Late':''):key==='early'?(d.early?'Early':''):d.note;
type SiteLine=ReturnType<typeof siteTotals>[number];
const SITE_COLUMNS:[keyof SiteLine,string][]=[['site','Site'],['employees','Employees'],['P','Full duty'],['HD','Half duty'],['A','Absent'],['MP','Miss punch'],['leave','Leave / OD'],['off','Holiday / off'],['late','Late'],['early','Early going']];
const siteSortValue=(line:SiteLine,key:string)=>line[key as keyof SiteLine];

export default function AttendanceRegister({grant,mode}:{grant:string;mode:RegisterMode}){
 const today=india();
 const[month,setMonth]=useState(today.slice(0,7));
 const[day,setDay]=useState(today),[weekly,setWeekly]=useState(false);
 const[from,setFrom]=useState(mode==='miss'?today.slice(0,8)+'01':today),[to,setTo]=useState(today);
 const[site,setSite]=useState(''),[department,setDepartment]=useState(''),[search,setSearch]=useState('');
 const[data,setData]=useState<Register>(),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const range=mode==='month'||mode==='gate'?monthRange(month):mode==='week-day'?(weekly?{from:weekStart(day),to:addDays(weekStart(day),6)}:{from:day,to:day}):{from,to};
 useEffect(()=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(range.from)||!/^\d{4}-\d{2}-\d{2}$/.test(range.to)||range.to<range.from)return;
  let live=true;setLoading(true);setError('');
  api<Register>(grant,`attendance/register?from=${range.from}&to=${range.to}`).then(value=>{if(live)setData({...value,rows:Array.isArray(value?.rows)?value.rows:[]});}).catch(e=>{if(live)setError((e as Error).message);}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[grant,range.from,range.to]);
 const current=data&&data.from===range.from&&data.to===range.to?data:undefined;
 const sites=useMemo(()=>[...new Set((current?.rows||[]).map(r=>r.site).filter(Boolean))].sort(),[current]);
 const roster=mode==='month'||mode==='week-day'&&weekly;
 const departments=useMemo(()=>[...new Set((current?.rows||[]).filter(r=>!site||r.site===site).map(r=>r.department||'').filter(Boolean))].sort(),[current,site]);
 const needle=search.trim().toLowerCase();
 const rows=(current?.rows||[]).filter(r=>(!site||r.site===site)&&(!needle||[r.name,r.code,r.designation].some(v=>v?.toLowerCase().includes(needle))));
 const dates=useMemo(()=>datesBetween(range.from,range.to),[range.from,range.to]);
 const title={month:'Monthly attendance register','week-day':weekly?'Weekly attendance register':'Daily attendance register',site:'Site-wise attendance',miss:'Miss punch',gate:'Gate pass deductions'}[mode];
 const dayTable=mode==='week-day'&&!weekly||mode==='miss'||mode==='gate';
 const dayLines:DayLine[]=dayTable?rows.flatMap(r=>r.days.filter(d=>mode==='miss'?d.missPunch:mode==='gate'?d.gatePassMinutes>0:true).map(d=>({r,d}))):[];
 const daySort=useTableSort(dayLines,daySortValue);
 const siteSort=useTableSort(mode==='site'?siteTotals(rows):[],siteSortValue);

 function exportExcel(){
  {
   const cols=['Date','Employee code','Employee name','Site','Shift','In','Out','Worked','Status','Late','Early','Gate pass','Deduction','Note'];
   downloadExcel(`attendance-${mode}-${range.from}-to-${range.to}.xlsx`,cols,rows.flatMap(r=>r.days.filter(d=>mode!=='miss'||d.missPunch).filter(d=>mode!=='gate'||d.gatePassMinutes>0).map(d=>({Date:show(d.date),'Employee code':r.code,'Employee name':r.name,Site:r.site,Shift:r.shift,In:d.in,Out:d.out,Worked:hoursText(d.workedMinutes),Status:STATUS[d.status]||d.status,Late:d.late?'Yes':'',Early:d.early?'Yes':'',['Gate pass']:hoursText(d.gatePassMinutes||null),Deduction:d.gatePassDeduction||'',Note:d.note}))));
  }
 }

 const empty=<tr><td colSpan={40} className="attendance-empty">{loading?'Loading attendance…':error?'Attendance is unavailable.':'No attendance for this selection. Only employees whose machine ID is linked in Biometric integration appear here.'}</td></tr>;
 return <section className="data-card attendance-register" aria-label={title}>
  <h2>{title}</h2>
  {mode==='miss'&&<p className="help-text">Days with only one biometric punch. Ask the employee to raise an OD, leave or gate pass for the day, or correct the punch on the machine; the day is rated again when the next punch arrives.</p>}
  {mode==='gate'&&current&&<p className="help-text">Up to {current.policy.gatePassFreeMinutes} min of gate pass in a day is free. Above that the full time is deducted at daily wage ÷ 8 per hour. Times come from security's gate out and back in entries; the daily wage comes from the employee record or the salary structure ÷ days in the month.</p>}
  <div className="attendance-filters">
   {(mode==='month'||mode==='gate')&&<label>Month<input type="month" value={month} max={today.slice(0,7)} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>}
   {mode==='week-day'&&<><div className="module-tabs" aria-label="Register period"><button type="button" aria-pressed={!weekly} className={!weekly?'selected':''} onClick={()=>setWeekly(false)}>Daily</button><button type="button" aria-pressed={weekly} className={weekly?'selected':''} onClick={()=>setWeekly(true)}>Weekly</button></div>
    <label>{weekly?'Week of':'Date'}<input type="date" value={day} max={today} onChange={e=>e.target.value&&setDay(e.target.value)}/></label></>}
   {(mode==='site'||mode==='miss')&&<><label>From<input type="date" value={from} max={to} onChange={e=>e.target.value&&setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} max={today} onChange={e=>e.target.value&&setTo(e.target.value)}/></label></>}
   {mode!=='site'&&<label>Site<select value={site} onChange={e=>{setSite(e.target.value);setDepartment('');}}><option value="">All sites</option>{sites.map(s=><option key={s}>{s}</option>)}</select></label>}
   {roster&&<label>Department<select value={department} onChange={e=>setDepartment(e.target.value)}><option value="">All departments</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>}
   {mode!=='site'&&<label>Employee<input type="search" value={search} placeholder={roster?'Name, ID, department or designation':'Name, code or designation'} onChange={e=>setSearch(e.target.value)}/></label>}
   {!roster&&<span>{loading?'Loading…':current?`${rows.length} employee${rows.length===1?'':'s'}`:''}</span>}
   {mode!=='site'&&!roster&&<button type="button" disabled={!rows.length} onClick={exportExcel}><Download/>Export Excel</button>}
  </div>
  {error&&<p className="error" role="alert">{error}</p>}
  {roster&&<AttendanceRoster grant={grant} rows={current?.rows||[]} dates={dates} today={today} policy={current?.policy} monthly={mode==='month'} site={site} department={department} search={search} loading={loading} error={error}/>}
  {dayTable&&<div className="attendance-table"><table>
   <thead><tr>{['Date','Employee','Site / shift','In','Out','Worked','Status',...(mode==='gate'?['Gate pass','Deduction']:['Late','Early']),'Note'].map(h=><SortableHeader key={h} label={h} sortKey={DAY_COLUMNS[h]} sort={daySort.sort} onSort={daySort.onSort}/>)}</tr></thead>
   <tbody>{(()=>{const list=daySort.sorted;return list.length?list.map(({r,d})=><tr key={r.id+d.date}>
    <td>{show(d.date)}</td><td><strong>{r.name}</strong><small> · {r.code}</small></td><td>{r.site}<small className="register-sub">{r.shift}{r.shiftStart?` ${r.shiftStart}–${r.shiftEnd}`:''}</small></td>
    <td>{d.in||'—'}</td><td>{d.out||'—'}</td><td>{hoursText(d.workedMinutes)}</td><td><span className={'register-cell code-'+d.status}>{STATUS[d.status]||d.status}</span></td>
    {mode==='gate'?<><td>{hoursText(d.gatePassMinutes)}</td><td>{d.gatePassDeduction?money(d.gatePassDeduction):'Free'}</td></>:<><td>{d.late?'Late':''}</td><td>{d.early?'Early':''}</td></>}
    <td>{d.note}</td>
   </tr>):empty;})()}</tbody>
  </table></div>}
  {mode==='site'&&<div className="attendance-table"><table>
   <thead><tr>{SITE_COLUMNS.map(([key,h])=><SortableHeader key={h} label={h} sortKey={key} sort={siteSort.sort} onSort={siteSort.onSort}/>)}</tr></thead>
   <tbody>{siteSort.sorted.length?siteSort.sorted.map(s=><tr key={s.site}><td><strong>{s.site}</strong></td><td>{s.employees}</td><td>{s.P}</td><td>{s.HD}</td><td>{s.A}</td><td>{s.MP}</td><td>{s.leave}</td><td>{s.off}</td><td>{s.late}</td><td>{s.early}</td></tr>):empty}</tbody>
  </table></div>}
 </section>;
}

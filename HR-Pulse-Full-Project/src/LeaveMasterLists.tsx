import type {ReactNode} from 'react';
import type {RecordRow} from './api';
import type {RecordListView} from './Modules';
import {SortableHeader} from './sorting/SortableHeader';
import {dayGap,dmy} from './MasterParts';

/* How Holiday & Leave Master draws each tab's lines (rebuilt 12 Dec 2026, owner: "rebuild all this 4 tabs"). The shared
   Records page keeps its toolbar, filters, Excel import / export, editor, delete and pages; only the lines are drawn here. */
const today=()=>new Date().toLocaleDateString('en-CA');
const text=(value:unknown)=>value==null||value===''?'—':String(value);
const STATUS:Record<string,[string,string]>={ACTIVE:['Active','ok'],APPROVED:['Approved','ok'],PENDING:['Awaiting approval','amber'],DRAFT:['Draft','grey'],INACTIVE:['Disabled','grey'],REJECTED:['Rejected','warn'],CANCELLED:['Cancelled','grey']};
export function StatusChip({row,inactive='Disabled'}:{row:RecordRow;inactive?:string}){
 const[label,tone]=STATUS[row.status]||[row.status,'grey'];
 return <><span className={`mp-chip ${tone}`}>{row.status==='INACTIVE'?inactive:label}</span>{row.data.__importDraft==='true'&&<div className="mp-dim">Needs review: {String(row.data.__importIssue||'')}</div>}</>;
}
const Acts=({children}:{children:ReactNode})=><div className="mp-acts row-actions">{children}</div>;

export function LeaveTypeCards({rows,actions}:RecordListView){
 return <div className="mp-tiles hl-types" role="list" aria-label="Leave types">{rows.map(row=>{const paid=String(row.data.isPaid||'')==='Yes';return <div role="listitem" key={row.id} className={`mp-tile${row.status==='INACTIVE'?' mp-tile-off':''}`}>
  <div className="mp-tile-top"><p className="mp-big">{row.code}</p><span className={`mp-chip ${paid?'ok':'warn'}`}>{paid?'Paid':'Not paid'}</span></div>
  <strong>{row.name}</strong>
  {row.data.description&&<span className="mp-dim">{String(row.data.description)}</span>}
  <span className="mp-dim">Max {text(row.data.maxDaysPerPeriod)} days a period · carry forward {text(row.data.carryForwardMax)} · {String(row.data.encashable||'')==='Yes'?'encashable':'not encashable'}</span>
  <div><StatusChip row={row}/></div>
  <Acts>{actions(row)}</Acts></div>;})}</div>;
}

function span(from:unknown,to:unknown,now:string):[string,string]{
 const a=String(from||''),b=String(to||'');
 if(!/^\d{4}-\d{2}-\d{2}/.test(a)||!/^\d{4}-\d{2}-\d{2}/.test(b))return ['',''];
 if(b<now)return ['Over','grey'];
 if(a>now){const days=dayGap(now,a);return [`Starts in ${days} day${days===1?'':'s'}`,'amber'];}
 return ['Current','ok'];
}
export function LeavePeriodList({rows,actions}:RecordListView){
 const now=today();
 return <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th scope="col">Period</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Now</th><th scope="col">Status</th><th scope="col" className="row-action-heading">Actions</th></tr></thead>
  <tbody>{rows.map(row=>{const[label,tone]=row.status==='INACTIVE'?['Closed','grey']:span(row.data.fromDate,row.data.toDate,now);return <tr key={row.id} className={row.status==='INACTIVE'?'mp-off':''}><td><strong>{row.name}</strong><div className="mp-dim">{row.code}</div></td><td>{dmy(row.data.fromDate)||text(row.data.fromDate)}</td><td>{dmy(row.data.toDate)||text(row.data.toDate)}</td><td>{label&&<span className={`mp-chip ${tone}`}>{label}</span>}</td><td><StatusChip row={row} inactive="Closed"/></td><td><Acts>{actions(row)}</Acts></td></tr>;})}</tbody></table></div>;
}

export function LeaveBlockList({rows,byId,actions}:RecordListView){
 const now=today();
 return <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th scope="col">Name</th><th scope="col">Dates</th><th scope="col">Location</th><th scope="col">Department</th><th scope="col">Reason</th><th scope="col">Status</th><th scope="col" className="row-action-heading">Actions</th></tr></thead>
  <tbody>{rows.map(row=>{const[label,tone]=span(row.data.fromDate,row.data.toDate,now);return <tr key={row.id} className={row.status==='INACTIVE'?'mp-off':''}><td><strong>{row.name}</strong></td><td>{dmy(row.data.fromDate)} → {dmy(row.data.toDate)}{label&&<div><span className={`mp-chip ${tone}`}>{label==='Current'?'Blocked now':label}</span></div>}</td><td>{byId.get(String(row.data.siteId))?.name||'All'}</td><td>{byId.get(String(row.data.departmentId))?.name||'All'}</td><td>{text(row.data.reason)}</td><td><StatusChip row={row}/></td><td><Acts>{actions(row)}</Acts></td></tr>;})}</tbody></table></div>;
}

/* Employee ID and the name are two columns (owner, 24 Dec 2026): in one cell the Excel's filter could not find an ID. */
const ALLOCATION_COLUMNS=[['Employee ID','employeeId'],['Employee','name'],['Leave type','leaveTypeId'],['Period','periodId'],['Allocated','allocated'],['Used','used'],['Pending','reserved'],['Balance','balance']] as const;
export function LeaveAllocationTable({rows,byId,actions,sort,onSort}:RecordListView){
 const num=(row:RecordRow,key:string)=>Number(row.data[key]||0);
 return <div className="table-scroll"><table className="mp-table"><thead><tr>{ALLOCATION_COLUMNS.map(([label,key],index)=><SortableHeader key={key} className={index>3?'mp-num':undefined} label={label} sortKey={key} sort={sort} onSort={onSort}/>)}<th scope="col">Used so far</th><SortableHeader label="Status" sortKey="__status" sort={sort} onSort={onSort}/><th scope="col" className="row-action-heading">Actions</th></tr></thead>
  <tbody>{rows.map(row=>{const employee=byId.get(String(row.data.employeeId)),allocated=num(row,'allocated'),balance=num(row,'balance'),draft=row.data.__importDraft==='true';
   const share=(key:string)=>allocated>0?Math.min(100,Math.max(0,num(row,key)/allocated*100)):0;
   return <tr key={row.id}><td>{employee?.code||String(row.data.employeeId||'—')}</td><td><strong>{employee?.name||String(row.data.name||'—')}</strong></td>
    <td>{byId.get(String(row.data.leaveTypeId))?.name??text(row.data.leaveTypeId)}</td><td>{byId.get(String(row.data.periodId))?.name??text(row.data.periodId)}</td>
    <td className="mp-num">{text(row.data.allocated)}</td><td className="mp-num">{text(row.data.used)}</td><td className="mp-num">{text(row.data.reserved)}</td>
    <td className="mp-num"><strong className={draft?'':balance>0?'hl-good':'hl-bad'}>{text(row.data.balance)}</strong></td>
    <td>{!draft&&<div className="mp-meter" role="img" aria-label={`${num(row,'used')} used and ${num(row,'reserved')} pending of ${allocated}`}><i className="used" style={{width:`${share('used')}%`}}/><i className="pend" style={{width:`${share('reserved')}%`}}/></div>}</td>
    <td>{draft?<><span className="mp-chip warn">Needs review</span><div className="mp-dim">{String(row.data.__importIssue||'')}</div></>:<StatusChip row={row}/>}<div className="mp-dim">{new Date(row.updated_at).toLocaleString('en-IN')}</div></td>
    <td><Acts>{actions(row)}</Acts></td></tr>;})}</tbody></table></div>;
}

/** Holidays of the page by month, a day tile per holiday, past ones faded. */
export function HolidayCalendar({rows,byId,actions}:RecordListView){
 const now=today(),list=[...rows].sort((a,b)=>String(a.data.date||'').localeCompare(String(b.data.date||'')));
 let month='';
 return <div className="hl-calendar" role="list" aria-label="Holidays">{list.map(row=>{
  const iso=String(row.data.date||''),date=new Date(iso+'T00:00:00Z'),ok=/^\d{4}-\d{2}-\d{2}/.test(iso)&&!Number.isNaN(date.getTime());
  const name=ok?date.toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}):'No date',head=name!==month;month=name;
  const site=byId.get(String(row.data.siteId));
  return <div key={row.id} role="listitem">{head&&<h3 className="hl-month">{name}</h3>}
   <div className={`hl-holiday${ok&&iso<now?' hl-past':''}`}>
    <div className="hl-date" aria-hidden="true">{ok?<><b>{iso.slice(8,10)}</b><small>{date.toLocaleDateString('en-IN',{month:'short',timeZone:'UTC'})}</small></>:'—'}</div>
    <div className="mp-who hl-grow"><strong>{row.name}</strong><span>{ok?`${date.toLocaleDateString('en-IN',{weekday:'long',timeZone:'UTC'})} · ${dmy(iso)}`:''}{site?` · ${site.code||site.name}`:row.data.siteId?` · ${String(row.data.siteId)}`:' · All sites'}</span></div>
    {row.data.holidayType&&<span className="mp-chip">{String(row.data.holidayType)}</span>}
    <div><StatusChip row={row}/></div>
    <Acts>{actions(row)}</Acts></div></div>;})}</div>;
}

import {useEffect,useState,type ReactNode} from 'react';
import {CalendarDays} from 'lucide-react';
import {api,type Module,type RecordRow} from './api';
import {Records,Approvals,type RecordListView} from './Modules';
import VtcModule from './VtcModule';
import CompOff from './CompOff';
import LeaveTabs from './LeaveTabs';
import {Pills,dmy} from './MasterParts';
import {HolidayCalendar,LeaveAllocationTable,LeaveBlockList,LeavePeriodList,LeaveTypeCards} from './LeaveMasterLists';
import './shift-master.css';
import './leave-master.css';
const tabs=[['dashboard','Overview'],['leaveTypes','Leave Types'],['leavePeriods','Leave Periods'],['leaveAllocations','Leave Allocation'],['leaveBlocks','Block List'],['holidays','Holidays']];
const cols:Record<string,string[][]>={
 leaveTypes:[['name','Name'],['description','Description'],['code','Code'],['isPaid','Paid'],['maxDaysPerPeriod','Max days'],['carryForwardMax','Carry forward'],['encashable','Encashable']],
 leavePolicies:[['name','Policy'],['leaveTypeId','Leave type'],['accrual','Accrual'],['companyId','Company'],['departmentId','Department'],['category','Group'],['effectiveFrom','Effective from']],
 leavePeriods:[['name','Period'],['fromDate','From'],['toDate','To']],
 leaveAllocations:[['employeeId','Employee'],['name','Name'],['leaveTypeId','Leave type'],['allocated','Allocated'],['used','Used'],['reserved','Pending'],['balance','Balance'],['periodId','Period']],
 leaveRequests:[['fromDate','Date (from)'],['toDate','Date (to)'],['employeeId','Employee ID'],['employeeName','Name'],['companyId','Company'],['name','Reason (write-up)'],['chargeHandedOverTo','Charge handed over to'],['reasonAudio','Reason (audio)'],['days','No. of Days'],['approver','Reporting to'],['attachment','Attachment']],
 leaveEncashments:[['employeeId','Employee'],['leaveTypeId','Type'],['days','Days'],['amount','Amount']],
 leaveBlocks:[['name','Name'],['fromDate','From'],['toDate','To'],['siteId','Location'],['departmentId','Department'],['reason','Reason']],
 holidays:[['name','Name'],['day','DAY'],['date','date'],['siteId','siteId'],['holidayType','holidayType']],
};
const filters:Record<string,{key:string;label:string;reference?:string;type?:string}[]>={
 leaveAllocations:[{key:'siteId',label:'Site / Office',reference:'sites'},{key:'departmentId',label:'Department',reference:'departments'},{key:'leaveTypeId',label:'Leave type',reference:'leaveTypes'},{key:'periodId',label:'Period',reference:'leavePeriods'}],
 leaveRequests:[{key:'siteId',label:'Site / Office',reference:'sites'},{key:'leaveTypeId',label:'Leave type',reference:'leaveTypes'},{key:'fromDate',label:'From',type:'date'},{key:'toDate',label:'To',type:'date'}],
 outDutyRequests:[{key:'siteId',label:'Site / Office',reference:'sites'}],
 holidays:[{key:'year',label:'Year',type:'number'}],
};
/* Rebuilt 12 Dec 2026 (owner: "rebuild all this 4 tabs", as in docs/Master-Configuration-Tabs-Preview.html): an Overview
   with the request counts, one balance bar, the next holidays and a flag for allocation drafts; leave types as cards,
   holidays by month, periods and blocked dates with what is current, allocations with a balance bar. Every tab keeps the
   shared Records page (toolbar, filters, Excel import / export, form, delete, pages); only the lines are drawn anew. */
const lists:Record<string,(view:RecordListView)=>ReactNode>={leaveTypes:LeaveTypeCards,leavePeriods:LeavePeriodList,leaveAllocations:LeaveAllocationTable,leaveBlocks:LeaveBlockList,holidays:HolidayCalendar};
const actionLabels:Record<string,string>={leaveTypes:'Add leave type',leavePeriods:'Add period',leaveAllocations:'Allocate',leaveBlocks:'Block dates',holidays:'Add holiday',leaveRequests:'Apply leave',leaveEncashments:'Request encashment',leavePolicies:'Add / assign policy'};
type OverviewData={requests:RecordRow[];allocations:RecordRow[];holidays:RecordRow[]};
export default function LeaveMaster({grant,config,actor,canApprove,notice}:{grant:string;config:Record<string,Module>;actor:string;canApprove:boolean;notice:(s:string)=>void}){
 const[tab,setTab]=useState('dashboard'),[review,setReview]=useState(false);
 const[data,setData]=useState<OverviewData|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;Promise.all([all(grant,'leaveRequests'),all(grant,'leaveAllocations'),all(grant,'holidays')]).then(([requests,allocations,holidays])=>{if(live)setData({requests,allocations,holidays});}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[grant]);
 const drafts=data?data.allocations.filter(r=>r.data.__importDraft==='true').length:0;
 const open=(key:string)=>{setTab(key);setReview(false);};
 return <div className="leave-management shift-master hl-master"><div className="shift-title"><span className="shift-icon"><CalendarDays/></span><div><small>MASTER CONFIGURATION</small><h1>Holiday &amp; Leave Master</h1><p>Holidays of each site, leave types, leave periods, balances and blocked dates.</p></div></div>
 <div className="hl-tabs"><Pills label="Leave management tabs" value={tab} onChange={open} options={tabs.map(([key,label])=>({value:key,label:<>{label}{key==='leaveAllocations'&&drafts>0&&<span className="hl-badge" aria-hidden="true" title={`${drafts} drafts need review`}>{drafts}</span>}</>}))}/></div>
 {tab==='dashboard'?<LeaveDashboard data={data} error={error} drafts={drafts} openAllocations={()=>open('leaveAllocations')}/>:config[tab]?<>
 {tab==='leavePolicies'&&<p className="help-text">Assign policies by company, department and employment group. Accrual rules are recorded here; balances are allocated in Leave Allocation.</p>}
 {tab==='leaveRequests'&&<p className="help-text">Days are calculated from the date range, including weekends and holidays. Half-day requests count as 0.5 day. Save a draft, then submit it for approval.</p>}
 {tab==='leaveEncashments'&&<p className="help-text">Request unused days for encashment. Approval reserves the days for payroll; payment amounts await configured payroll rules.</p>}
 {tab==='leaveAllocations'&&drafts>0&&<p className="hl-drafts" role="status"><span className="mp-chip warn">{drafts} draft{drafts===1?' needs':'s need'} review</span>Lines of an Excel upload that could not be matched. A draft is not a balance until it is opened and saved.</p>}
 {['leaveRequests','leaveEncashments'].includes(tab)&&canApprove&&<div className="module-tabs"><button className={!review?'selected':''} onClick={()=>setReview(false)}>Requests</button><button className={review?'selected':''} onClick={()=>setReview(true)}>Approve / reject</button></div>}
 {review?<Approvals grant={grant} actor={actor} notice={notice} kind="leaveRequests"/>:<Records key={tab} grant={grant} kind={tab} module={config[tab]} notice={notice} columns={cols[tab]?.map(([key,label])=>({key,label}))} filters={filters[tab]} actionLabel={actionLabels[tab]} renderList={lists[tab]}/>}
 </>:<p role="status">This tab is unavailable for your account, or its configuration is still loading.</p>}</div>;
}
export function ODApprovalHierarchy(){return <div className="help-text"><p><b>Office:</b> Employee initiates → HOD (concerned) → Regional HR. <b>Site:</b> HR Manager (site) initiates → HOD (concerned) → Regional HR. Approvers are set per site in Approval Master › OD; until a site is configured, the original route applies (HOD APURVAKOPULWAR → Regional HR MAYURIUMATE).</p></div>;}
/** focus shows only the OD or gate pass tabs (used by Attendance Management › Attendance regularization). */
/* vtc (owner, 30 Nov 2026): Employee Master › Leave / OD / Gatepass / VTC also holds the VTC Module, for logins with Employee Master. */
export function LeaveRequests({grant,module,odModule,gateModule,actor,canApprove,notice,focus,vtc=false}:{grant:string;module?:Module;odModule?:Module;gateModule?:Module;actor:string;canApprove:boolean;notice:(s:string)=>void;focus?:'od'|'gate';vtc?:boolean}){
 const[tab,setTab]=useState<string>(focus||'leave'),[myFlow,setMyFlow]=useState<{type:'office'|'site'|null;siteName?:string;hrManager?:string;canInitiate?:boolean;odType?:'office'|'site'|null;odHrManager?:string;odCanInitiate?:boolean}|null>(null);
 useEffect(()=>{api<{type:'office'|'site'|null;siteName?:string;hrManager?:string;canInitiate?:boolean;odType?:'office'|'site'|null;odHrManager?:string;odCanInitiate?:boolean}>(grant,'telegram/my-flow').then(setMyFlow).catch(()=>setMyFlow(null));},[grant]);
 return <div className="leave-management"><LeaveTabs tab={tab} select={setTab} canApprove={canApprove} focus={focus} vtc={vtc}/>
 {tab==='coff'&&!focus?<CompOff grant={grant} notice={notice}/>:tab==='vtc'&&vtc?<VtcModule onApply={odModule?()=>setTab('od'):undefined}/>:tab==='gate-review'?<Approvals grant={grant} actor={actor} notice={notice} kind="gatePasses"/>:tab==='gate'?(gateModule?<><p className="help-text">Route: HOD (concerned) approves, then gate security records the out time and the return time. Gate security usernames are set per site in Approval Master › OD; until then Regional HR records the times.</p><Records key="gate" grant={grant} kind="gatePasses" module={gateModule} notice={notice} actionLabel="Apply gate pass"/></>:<p role="status">Gate Pass is unavailable for your account, or its configuration is still loading.</p>):tab==='od-review'?<Approvals grant={grant} actor={actor} notice={notice} kind="outDutyRequests"/>:tab==='review'?<Approvals grant={grant} actor={actor} notice={notice} kind="leaveRequests"/>:tab==='od'?<><ODApprovalHierarchy/>{myFlow?.odType==='site'&&myFlow.odCanInitiate===false&&<p className="leave-site-note" role="status">OD requests at {myFlow.siteName||'your site'} are raised by your HR Manager{myFlow.odHrManager?` (${myFlow.odHrManager})`:''} — contact them to submit one. You can still see the status of your requests below.</p>}{odModule?<Records key="od" grant={grant} kind="outDutyRequests" module={odModule} notice={notice} columns={[{key:'code',label:'OD reference'},{key:'name',label:'Employee name'},{key:'outDutyDate',label:'From date'},{key:'toDate',label:'To date'},{key:'visitLocation',label:'Place to visit'}]} actionLabel="Add OD form"/>:<p role="status">OD Form is unavailable for your account, or its configuration is still loading.</p>}</>:module?<>{myFlow?.type==='site'&&myFlow.canInitiate===false&&<p className="leave-site-note" role="status">Leave at {myFlow.siteName||'your site'} is raised by your HR Manager{myFlow.hrManager?` (${myFlow.hrManager})`:''} — contact them to submit a request. You can still see the status of your requests below.</p>}{myFlow?.type==='site'&&myFlow.canInitiate&&<p className="help-text">Site flow: you raise leave requests on behalf of employees at {myFlow.siteName||'your site'}. Route: HOD (concerned) → PM Sir → Regional HR → Directors.</p>}{myFlow?.type==='office'&&<p className="help-text">Office flow: HOD (concerned) → Directors → Regional HR.</p>}<Records key="leave" grant={grant} kind="leaveRequests" module={module} notice={notice} columns={cols.leaveRequests.map(([key,label])=>({key,label}))} filters={filters.leaveRequests} actionLabel="Apply leave"/></>:<p role="status">Leave Requests is unavailable for your account.</p>}</div>;
}

async function all(grant:string,kind:string){const rows:RecordRow[]=[];for(let page=1;page<=200;page++){const result=await api<{rows:RecordRow[];total:number}>(grant,`records/${kind}?page=${page}`);rows.push(...result.rows);if(rows.length>=result.total)return rows;}throw new Error('Dashboard exceeds 10,000 records. Use filtered lists.');}
function LeaveDashboard({data,error,drafts,openAllocations}:{data:OverviewData|null;error:string;drafts:number;openAllocations:()=>void}){
 if(error)return <p className="error" role="alert">{error}</p>;if(!data)return <p role="status">Loading leave overview…</p>;
 const today=new Date().toLocaleDateString('en-CA');const upcoming=data.holidays.filter(r=>r.status==='ACTIVE'&&String(r.data.date)>=today).sort((a,b)=>String(a.data.date).localeCompare(String(b.data.date))).slice(0,6);
 const active=data.allocations.filter(r=>r.status==='ACTIVE'&&r.data.__importDraft!=='true');
 const sum=(key:string)=>Math.round(active.reduce((total,r)=>total+Number(r.data[key]||0),0)*100)/100;
 const allocated=sum('allocated'),used=sum('used'),pending=sum('reserved'),share=(value:number)=>allocated>0?Math.min(100,Math.max(0,value/allocated*100)):0;
 const count=(status:string)=>data.requests.filter(r=>r.status===status).length;
 return <><div className="mp-kpis">{([['Total requests',data.requests.length,''],['Pending',count('PENDING'),'amber'],['Approved',count('APPROVED'),'ok'],['Rejected',count('REJECTED'),'warn']] as const).map(([label,value,tone])=><article key={label} className={`mp-kpi ${tone}`}><span>{label}</span><strong>{value}</strong></article>)}</div>
 <div className="hl-grid"><section className="mp-card"><h2>Leave balance</h2><p className="mp-sub">Saved allocations of every employee you can see. Drafts are left out.</p>
  <div className="mp-meter hl-balance" role="img" aria-label={`${used} days used and ${pending} pending of ${allocated} allocated`}><i className="used" style={{width:`${share(used)}%`}}/><i className="pend" style={{width:`${share(pending)}%`}}/></div>
  <p className="hl-key"><span><i style={{background:'#6a3fa0'}}/>Used</span><span><i style={{background:'#e0a100'}}/>Pending</span><span><i style={{background:'#eee7f3'}}/>Available</span></p>
  <dl className="hl-figures">{[['Allocated','allocated'],['Used','used'],['Pending','reserved'],['Available','balance']].map(([label,key])=><div key={key}><dt>{label}</dt><dd>{sum(key)} days</dd></div>)}</dl>
  {drafts>0&&<p className="hl-drafts"><span className="mp-chip warn">{drafts} allocation draft{drafts===1?' needs':'s need'} review</span><button type="button" className="mp-ghost mp-small" onClick={openAllocations}>Open Leave Allocation</button></p>}</section>
 <section className="mp-card"><h2>Upcoming holidays</h2><p className="mp-sub">The next approved holidays.</p>{upcoming.length?<div role="list" aria-label="Upcoming holidays">{upcoming.map(r=>{const iso=String(r.data.date),date=new Date(iso+'T00:00:00Z');return <div role="listitem" className="hl-holiday" key={r.id}><div className="hl-date" aria-hidden="true"><b>{iso.slice(8,10)}</b><small>{date.toLocaleDateString('en-IN',{month:'short',timeZone:'UTC'})}</small></div><div className="mp-who hl-grow"><strong>{r.name}</strong><span>{date.toLocaleDateString('en-IN',{weekday:'long',timeZone:'UTC'})} · {dmy(iso)}</span></div>{r.data.holidayType&&<span className="mp-chip">{String(r.data.holidayType)}</span>}</div>;})}</div>:<p>No upcoming holidays configured.</p>}</section></div>
 <p className="help-text">Attendance and working-on-holiday requests are not connected yet. This overview shows saved leave records.</p></>;
}

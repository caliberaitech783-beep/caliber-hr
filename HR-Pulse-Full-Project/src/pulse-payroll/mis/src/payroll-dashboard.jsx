// Payroll Dashboard (owner, 2 Dec 2026): a page of its own, Sr No wise, opened from HR Pulse's Payroll Management menu
// (?page=payroll-dashboard; payroll pages have no Pulse-II sidebar entry). Only the Sr No on screen reads; a Sr No
// opened earlier stays on the page, hidden, with its figures and the step reached in it.
// Sr 1 · Salary status, site-wise: the table of his photo read live, one line per site (shared/payroll-dashboard.mjs;
// routes: server/routes/payroll-dashboard.mjs). Pressing a line opens Step 2 under it: the days of the site, the
// people not on the salary master, or the people without bank details. A date of Step 2 · Days opens to the end under
// it: its approvals, the people on duty and one person's cards (src/payroll-day-steps.jsx).
// Sr 3 · Exceptions, site-wise (src/payroll-exceptions.jsx). It reads only; nothing is decided here.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PAYROLL_PANELS,monthChoices,defaultMonth} from '../shared/payroll-dashboard.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';
import SalaryTracker from './salary-tracker.jsx';
import DaySteps from './payroll-day-steps.jsx';
import ExceptionsPanel from './payroll-exceptions.jsx';
import OtRosterDifference from './ot-roster-difference.jsx';
import MoreSteps,{PersonDays,MORE_LISTS} from './payroll-more-steps.jsx';
import './caliber-recheck.css';
import './attendance-masters.css';
import './payroll-dashboard.css';

// Sr 1 is read again by itself this often, only while it is on screen and the page is in front.
export const PAYROLL_REFRESH_MS=5*60_000;
const istToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const count=value=>Number(value||0).toLocaleString('en-IN');
const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const weekday=date=>new Date(date+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'short',timeZone:'UTC'});
const LIST_NAME={days:'days',roster:'roster',sheets:'salary sheets',people:'people','with-scheme':'people with a scheme','not-on-master':'people not on the salary master','no-bank':'people without bank details'};
// "Counted in attendance" of a date: green when the register holds it, red when it is left out, grey for no work.
const COUNTED_LOOK={yes:'pd-done','no-work':'pd-day-none','no-open':'pd-day-sent_back','no-shifts':'pd-day-sent_back'};

// Sr 1 as it is drawn: Step 1 the sites, Step 2 under it for the line and figure pressed (pick = {site,siteKey,list}).
// dayPick: the date of Step 2 · Days that is open; daySteps: its steps (Step 3 to 5), drawn under Step 2.
// more: the steps of the roster, the salary sheets or the people of the site (src/payroll-more-steps.jsx);
// personPick / personSteps: the person of a "Not on master" or "No bank details" list that is open, day by day.
export function SalaryStatusView({ReportSection,month,data,busy=false,error='',pick=null,detail=null,detailError='',reading=false,dayPick='',daySteps=null,more=null,personPick='',personSteps=null,onOpen,onOpenDay=()=>{},onOpenPerson=()=>{},onRefresh}){
 const monthName=monthLabel(month).split(' ')[0],range=data?.window,picked=(line,list)=>pick?.siteKey===line.siteKey&&pick.list===list;
 const opener=(line,list,text)=>line.total?text:<button type="button" className="pd-open" aria-pressed={picked(line,list)} aria-label={`Open the ${LIST_NAME[list]} of ${line.site}`} onClick={()=>onOpen(line,list)}>{text}</button>;
 const columns=[{key:'site',label:'Site',value:r=>r.site},
  {key:'daysLocked',label:`Days locked (of ${range?.daysInWindow??''})`,value:r=>r.total?`${r.daysLocked} of ${r.daysWindow}`:r.daysLocked},
  {key:'daysWaiting',label:'Days waiting',value:r=>r.daysWaiting,render:r=>opener(r,'days',r.daysWaiting)},
  // Owner, 3 Dec 2026 ("drill down option till the end"): the roster, the salary and the people open too.
  {key:'roster',label:`${monthName} roster`,value:r=>r.roster,render:r=>r.total?r.roster:opener(r,'roster',<span className={'pd-state '+(r.rosterLocked?'pd-done':'pd-wait')}>{r.roster}</span>)},
  {key:'salary',label:`${monthName} salary`,value:r=>r.salary,render:r=>r.total?r.salary:opener(r,'sheets',<span className={'pd-state '+(r.sheets?'pd-done':'pd-wait')}>{r.salary}</span>)},
  {key:'people',label:'People',value:r=>r.people,render:r=>r.people?opener(r,'people',count(r.people)):0},{key:'withScheme',label:'With scheme',value:r=>r.withScheme,render:r=>r.withScheme?opener(r,'with-scheme',count(r.withScheme)):0},
  {key:'notOnMaster',label:'Not on master',value:r=>r.notOnMaster,render:r=>r.notOnMaster?opener(r,'not-on-master',count(r.notOnMaster)):0},
  {key:'noBank',label:'No bank details',value:r=>r.noBank,render:r=>r.noBank?opener(r,'no-bank',count(r.noBank)):0},
  // The Salary Tracker's own words for the site (Sr 2 · Step 1 "Waiting with"); nothing is worked out on this page.
  {key:'waitingWith',label:'Waiting with',value:r=>r.waitingWith||''}];
 const rows=data?[...data.sites,...(data.total?[{...data.total,siteKey:'*',total:true}]:[])]:[];

 const holders=detail?.holders||[],names=level=>(holders.find(one=>one.level===level)?.names||[]).join(', ');
 // Step 2's heading: the days at each level with who can approve them, then the days reopened by OTP, which are at no
 // level (owner, 2 Dec 2026: "Yes, show apart").
 const reopened=(detail?.boxes||[]).filter(one=>one.state==='reopened').length;
 const held=[...holders.map(one=>`${one.days} at ${one.label}${one.names.length?' ('+one.names.join(', ')+')':''}`),...(reopened?[`${reopened} reopened by OTP, for a correction at the site`]:[])];
 const dayColumns=[{key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'weekday',label:'Day',value:r=>weekday(r.date)},
  {key:'label',label:'Stands at',value:r=>r.label,render:r=><span className={'pd-state pd-day-'+r.state}>{r.label}</span>},
  {key:'approvers',label:'Who can approve',value:r=>r.state==='waiting'?names(r.level):''},
  // Owner, 3 Dec 2026: a date no longer reads only "Locked". What the day holds, and whether the register counts it.
  {key:'batches',label:'Batches',value:r=>r.batches?`${r.batches} · ${(r.shifts||[]).join(', ')}`:''},
  {key:'lockedAt',label:'Locked on',value:r=>r.lockedAt?istTime(r.lockedAt):''},{key:'lockedBy',label:'Locked by',value:r=>r.lockedBy||''},
  {key:'counted',label:'Counted in attendance',value:r=>r.countedLabel||'',render:r=>r.countedLabel?<span className={'pd-state '+COUNTED_LOOK[r.counted]}>{r.countedLabel}</span>:''},
  {key:'different',label:'Done differently',value:r=>r.different||'',wrap:true}];
 const personColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Employee',value:r=>r.name},{key:'designation',label:'Designation',value:r=>r.designation||''},{key:'department',label:'Department',value:r=>r.department||''}];
 const stepTitle=pick?.list==='days'?`Step 2 · Days of ${pick.site} · ${monthLabel(month)}`:pick?.list==='not-on-master'?`Step 2 · Not on the salary master · ${pick.site}`:pick?`Step 2 · No bank details · ${pick.site}`:'';

 return <>
  <div className="pd-bar">
   <p className="pd-asof" role="status">{data?`As of ${istTime(data.asOf)} · read again by itself every 5 minutes while this page is on screen`:busy?'Reading the salary status…':''}</p>
   <button type="button" disabled={busy||reading} onClick={onRefresh}>{busy||reading?'Reading…':'Refresh'}</button>
  </div>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {range&&range.daysInWindow<range.daysInMonth&&<p className="am-note" role="note">Days are counted for {shortDate(range.from)} to {shortDate(range.until)} only: the attendance approval open at present ({range.daysInWindow} of the month's {range.daysInMonth} dates). The dates after it are in no count on this page.</p>}
  {data?.hrWarning&&<p className="am-note" role="note">{data.hrWarning}</p>}
  {data?.waitingWarning&&<p className="am-note" role="note">{data.waitingWarning}</p>}
  <ReportSection key="pd-sites" reportKey="Payroll Dashboard salary status" title={`Step 1 · Sites · salary status · ${monthLabel(month)}`} category="payroll-dashboard-sites" dataReady={Boolean(data)} recordDateFilter={false}
   description="One line per site: the days the Directors locked and where the others wait, the roster, the salary sheets, the salary master's counts, and who the site waits with now (the Salary Tracker's words, Sr 2). Press a line for its days; press the roster, the salary or a figure of people for what is behind it, step by step to the end."
   rows={rows} columns={columns} rowKey={r=>r.siteKey} rowClassName={r=>r.total?'tt-total':pick?.siteKey===r.siteKey?'report-row-picked':''} isTotalRow={r=>Boolean(r.total)}
   onRowClick={r=>{if(!r.total)onOpen(r,'days');}} emptyMessage={data?'No site\'s salary is given to your login.':'Reading…'}/>
  {pick&&detailError&&<p className="cr-error" role="alert">{detailError}</p>}
  {pick&&!detail&&!detailError&&<p className="cr-progress" role="status">Reading the {LIST_NAME[pick.list]} of {pick.site}…</p>}
  {pick&&detail&&pick.list==='days'&&<ReportSection key={'pd-days-'+pick.siteKey} reportKey="Payroll Dashboard days" title={stepTitle} category="payroll-dashboard-days" dataReady={!reading} recordDateFilter={false}
   description={(held.length?'Waiting: '+held.join('; ')+'.':'No day of this site waits at an approval level.')+' Press a date for its approvals, the people on duty and their cards.'+(detail.registerRead===false?' "Counted in attendance" could not be read just now.':'')}
   rows={detail.boxes||[]} columns={dayColumns} rowKey={r=>r.date} rowClassName={r=>r.date===dayPick?'report-row-picked':''} onRowClick={r=>onOpenDay(r.date)} emptyMessage="No date in this month."/>}
  {pick&&detail&&pick.list==='days'&&dayPick&&daySteps}
  {pick&&detail&&pick.list==='not-on-master'&&<ReportSection key={'pd-master-'+pick.siteKey} reportKey="Payroll Dashboard not on master" title={stepTitle} category="payroll-dashboard-master" dataReady={!reading} recordDateFilter={false}
   description="No salary can be worked out for these people yet: they have no salary master line, or the line lacks what is named. The salary master is filled from HR Pulse."
   rows={detail.people||[]} columns={[...personColumns,{key:'missing',label:'What is missing',value:r=>r.missing||''}]} rowKey={r=>r.employeeId} rowClassName={r=>r.number&&r.number===personPick?'report-row-picked':''} onRowClick={r=>{if(r.number)onOpenPerson(r.number);}} emptyMessage="Everybody at this site is on the salary master."/>}
  {pick&&detail&&pick.list==='no-bank'&&<ReportSection key={'pd-bank-'+pick.siteKey} reportKey="Payroll Dashboard no bank details" title={stepTitle} category="payroll-dashboard-bank" dataReady={!reading} recordDateFilter={false}
   description="Their salary master line has no bank account number or IFSC, so the bank file cannot carry them."
   rows={detail.people||[]} columns={personColumns} rowKey={r=>r.employeeId} rowClassName={r=>r.number&&r.number===personPick?'report-row-picked':''} onRowClick={r=>{if(r.number)onOpenPerson(r.number);}} emptyMessage="Everybody on the salary master of this site has bank details."/>}
  {pick&&detail&&(pick.list==='not-on-master'||pick.list==='no-bank')&&personPick&&personSteps}
  {pick&&detail&&MORE_LISTS.includes(pick.list)&&more}
 </>;
}

// Sr 1 with its reads. Nothing is read while another Sr No is on screen or the page is behind another window.
function SalaryStatus({session,fetcher,ReportSection,month,active}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [pick,setPick]=useState(null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState(''),[reading,setReading]=useState(false);
 // The date of Step 2 · Days that is open, and how many times Refresh was pressed (the date's steps read again on it).
 const [dayPick,setDayPick]=useState(''),[refreshed,setRefreshed]=useState(0),[personPick,setPersonPick]=useState('');
 const run=useRef(0),detailRun=useRef(0),readAt=useRef(0),again=useRef(null);
 const ask=async url=>{
  const response=await fetcher(url,{cache:'no-store',headers:{Authorization:'Bearer '+session.token}}),answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||'The Payroll Dashboard is unavailable.');
  return answer;
 };
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/payroll-dashboard/status?month='+month);if(run.current===mine){setData(answer);readAt.current=Date.now();}}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadDetail=async chosen=>{
  const mine=++detailRun.current;setReading(true);setDetailError('');
  try{const answer=await ask(`/api/payroll-dashboard/site?site=${encodeURIComponent(chosen.site)}&month=${month}&list=${chosen.list}`);if(detailRun.current===mine)setDetail(answer);}
  catch(e){if(detailRun.current===mine){setDetailError(e.message);setDetail(null);}}
  finally{if(detailRun.current===mine)setReading(false);}
 };
 const reread=()=>{void load();if(pick)void loadDetail(pick);};
 // The Refresh button reads the open date's steps again too. The 5-minute reading does not: People on duty is the
 // attendance register's own read, and it is not asked again by itself.
 const refresh=()=>{reread();setRefreshed(value=>value+1);};
 again.current=reread;
 useEffect(()=>{setData(null);setPick(null);setDetail(null);setDetailError('');setDayPick('');setPersonPick('');void load();return()=>{run.current++;detailRun.current++;};},[month]);
 useEffect(()=>{
  if(!active)return undefined;
  const tick=()=>{if(document.visibilityState==='visible'&&readAt.current&&Date.now()-readAt.current>=PAYROLL_REFRESH_MS)again.current?.();};
  const timer=setInterval(tick,30_000);
  document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
 },[active]);
 const open=(line,list)=>{const chosen={site:line.site,siteKey:line.siteKey,list};setPick(chosen);setDetail(null);setDayPick('');setPersonPick('');void loadDetail(chosen);};
 const more=pick&&MORE_LISTS.includes(pick.list)&&detail?<MoreSteps key={pick.siteKey+pick.list+month} session={session} fetcher={fetcher} ReportSection={ReportSection} pick={pick} month={month} detail={detail} reading={reading} refresh={refreshed}/>:null;
 const personSteps=pick&&personPick?<PersonDays key={pick.siteKey+month+personPick} session={session} fetcher={fetcher} ReportSection={ReportSection} site={pick.site} month={month} number={personPick} first={3} refresh={refreshed}/>:null;
 const daySteps=pick?.list==='days'&&dayPick?<DaySteps key={pick.siteKey+dayPick} session={session} fetcher={fetcher} ReportSection={ReportSection} site={pick.site} date={dayPick} first={3} refresh={refreshed}/>:null;
 return <SalaryStatusView ReportSection={ReportSection} month={month} data={data} busy={busy} error={error} pick={pick} detail={detail} detailError={detailError} reading={reading}
  dayPick={dayPick} daySteps={daySteps} more={more} personPick={personPick} personSteps={personSteps} onOpen={open} onOpenDay={setDayPick} onOpenPerson={setPersonPick} onRefresh={refresh}/>;
}

// The screen of each Sr No. A new Sr No is named in PAYROLL_PANELS (shared/payroll-dashboard.mjs) and drawn here.
// Sr 2 is the Salary Tracker (src/salary-tracker.jsx): drawn here without a heading or month picker of its own, on the
// page's month and through the page's reader. It reads when it is opened, when the month changes while it is on screen
// and on its Refresh button; never by itself, and nothing while another Sr No is on screen.
// Sr 3 is the exceptions of the month, site-wise (src/payroll-exceptions.jsx): read as Sr 2 is, never by itself.
const TrackerPanel=({session,fetcher,ReportSection,month,active})=><SalaryTracker session={session} fetcher={fetcher} ReportSection={ReportSection} month={month} active={active} embedded/>;
// Sr 4 (owner, 9 Dec 2026): Trip Card OT vs Final Roster, the same screen as Reports › Manpower & OT, on the page's month
// and the sites whose salary the login may see (/api/payroll-dashboard/ot-difference). It reads only when Check is pressed.
const OtDifferencePanel=({session,ReportSection,month})=><OtRosterDifference session={session} ReportSection={ReportSection} month={month} api="/api/payroll-dashboard/ot-difference"/>;
const PANEL_VIEWS={1:SalaryStatus,2:TrackerPanel,3:ExceptionsPanel,4:OtDifferencePanel};

export default function PayrollDashboard({session,fetcher=fetch,ReportSection,initialSr=PAYROLL_PANELS[0].sr,today=istToday()}){
 const months=useMemo(()=>monthChoices(today),[today]);
 const [month,setMonth]=useState(()=>defaultMonth(today));
 // The Sr No on screen, and the Sr Nos opened so far.
 const [sr,setSr]=useState(initialSr),[opened,setOpened]=useState([initialSr]);
 const chooseSr=next=>{setSr(next);setOpened(list=>list.includes(next)?list:[...list,next]);};
 return <section className="caliber-recheck attendance-masters payroll-dashboard">
  <header className="cr-head">
   <div><h1>Payroll Dashboard</h1>
    <p>Where the month's salary stands, Sr No wise. Each Sr No is one report; only the one on screen is read. It shows what the payroll screens hold at this moment and decides nothing.</p></div>
   <div className="am-head-tools">
    <label>Month<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(one=><option key={one} value={one}>{monthLabel(one)}</option>)}</select></label>
   </div>
  </header>
  <div className="pd-sr-tabs" role="tablist" aria-label="Payroll Dashboard by Sr No">
   {PAYROLL_PANELS.map(panel=><button key={panel.sr} type="button" role="tab" id={'pd-sr-tab-'+panel.sr} aria-selected={sr===panel.sr} aria-controls={'pd-sr-'+panel.sr} onClick={()=>chooseSr(panel.sr)}><b>Sr {panel.sr}</b><span>{panel.name}</span></button>)}
  </div>
  {PAYROLL_PANELS.filter(panel=>opened.includes(panel.sr)&&PANEL_VIEWS[panel.sr]).map(panel=>{
   const View=PANEL_VIEWS[panel.sr];
   return <div key={panel.sr} className="pd-sr" role="tabpanel" id={'pd-sr-'+panel.sr} aria-labelledby={'pd-sr-tab-'+panel.sr} hidden={sr!==panel.sr}><View session={session} fetcher={fetcher} ReportSection={ReportSection} month={month} active={sr===panel.sr}/></div>;
  })}
 </section>;
}

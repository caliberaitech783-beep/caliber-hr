// Payroll Dashboard · Sr 1, the second part of the drill-down (owner, 3 Dec 2026: "give me drill down option till the
// end and give me all the details step wise"). Under Step 1 · Sites:
//   the roster of a site: its history → the people of the locked roster → one person day by day → the cards of a day;
//   the salary sheets of a site: one line per sheet → the sheet's history (the end);
//   the people of a site: the list → one person day by day → the cards of a day.
// Words and counting: shared/payroll-steps.mjs. Reads: server/routes/payroll-dashboard.mjs. It reads only; no amount
// and no bank detail is ever on these steps.
import {idLabel} from '../shared/trial-id.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {monthLabel} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';
import {MARK_LEGEND} from '../shared/payroll-steps.mjs';
import {payrollReader,PersonCards} from './payroll-day-steps.jsx';

const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const figure=value=>value===null||value===undefined||value===''?'':Number(value).toLocaleString('en-IN');
const when=value=>value?istTime(value):'';
export const MORE_LISTS=['roster','sheets','people','with-scheme'];

// ---- One person of the locked roster, day by day (Step `first`), and the cards of a day under it ----
export function PersonDaysView({ReportSection,first,site,month,number,person=null,error='',dayPick='',cards=null,onOpenDay}){
 const label=monthLabel(month);
 if(error)return <p className="cr-error" role="alert">{error}</p>;
 if(!person)return <p className="cr-progress" role="status">Reading the days of CMPL{number} · {label}…</p>;
 if(!person.locked)return <p className="am-note" role="note">The days open once the roster of {site} is locked for salary.</p>;
 if(!person.found)return <p className="am-note" role="note">{person.employeeId} is not on the locked roster of {site} for {label}.</p>;
 const who=[person.employeeId,person.name].filter(Boolean).join(' ');
 const columns=[{key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'weekday',label:'Day',value:r=>r.weekday},{key:'mark',label:'Mark',value:r=>r.mark||''},
  {key:'markLabel',label:'What the mark means',value:r=>r.markLabel||''},{key:'note',label:'What the roster wrote on the day',value:r=>r.note||'',wrap:true}];
 return <>
  <ReportSection key={'pd-person-'+site+month+number} reportKey="Payroll Dashboard person days" title={`Step ${first} · ${who} · ${label}, day by day`} category="payroll-dashboard-person" dataReady recordDateFilter={false}
   description={`${[person.designation,person.category].filter(Boolean).join(' · ')} · payable days ${figure(person.payableDays)}, from the roster as it was locked. ${person.category==='Driver / operator'?'Press a day worked from a card for its cards. ':''}Marks: ${MARK_LEGEND}.`}
   rows={person.days||[]} columns={columns} rowKey={r=>r.date} rowClassName={r=>r.date===dayPick?'report-row-picked':''} onRowClick={r=>{if(r.opens)onOpenDay(r.date);}} emptyMessage="The roster holds no day for this person."/>
  {dayPick&&cards}
 </>;
}
export function PersonDays({session,fetcher,ReportSection,site,month,number,first,refresh=0}){
 const [person,setPerson]=useState(null),[error,setError]=useState(''),[dayPick,setDayPick]=useState('');
 const run=useRef(0),ask=payrollReader(fetcher,session);
 useEffect(()=>{
  const mine=++run.current;setError('');
  ask(`/api/payroll-dashboard/person?site=${encodeURIComponent(site)}&month=${month}&employee=${encodeURIComponent(number)}`)
   .then(answer=>{if(run.current===mine)setPerson(answer);}).catch(e=>{if(run.current===mine){setError(e.message);setPerson(null);}});
  return()=>{run.current++;};
 },[site,month,number,refresh]);
 const who=person?[person.employeeId,person.name].filter(Boolean).join(' '):idLabel('CMPL',number);
 const cards=dayPick?<PersonCards key={site+dayPick+number} session={session} fetcher={fetcher} ReportSection={ReportSection} site={site} date={dayPick} employee={'n:'+number} who={who}
  title={`Step ${first+1} · ${who} · ${shortDate(dayPick)} · Cards`} refresh={refresh}/>:null;
 return <PersonDaysView ReportSection={ReportSection} first={first} site={site} month={month} number={number} person={person} error={error} dayPick={dayPick} cards={cards} onOpenDay={setDayPick}/>;
}

// ---- The roster ----
export function RosterView({ReportSection,pick,month,detail,reading=false,people=null,peopleError='',peopleOpen=false,personPick='',personSteps=null,onOpenPeople,onOpenPerson}){
 const label=monthLabel(month),history=detail?.history||[];
 const columns=[{key:'what',label:'What',value:r=>r.what},{key:'by',label:'By',value:r=>r.by||''},{key:'at',label:'When',value:r=>when(r.at)},{key:'reason',label:'Reason',value:r=>r.reason||'',wrap:true},{key:'moment',label:'At that moment',value:r=>r.moment||''}];
 const day=key=>({key,value:r=>figure(r[key])});
 const peopleColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId||''},{key:'name',label:'Employee',value:r=>r.name},{key:'designation',label:'Designation',value:r=>r.designation||''},{key:'category',label:'Driver / operator or Other staff',value:r=>r.category||''},
  {...day('present'),label:'Present'},{...day('phWorked'),label:'Public holiday worked'},{...day('od'),label:'OD'},{...day('vtc'),label:'VTC'},{...day('paidLeave'),label:'Paid leave'},{...day('unpaidLeave'),label:'Unpaid leave'},
  {...day('halfDays'),label:'Half days'},{...day('holidays'),label:'Public holidays'},{...day('absent'),label:'Absent'},{...day('gatePassCut'),label:'Gate pass cut (days)'},
  ...(people?.lines?.some(line=>'otDays' in line)?[{...day('otDays'),label:'OT days'}]:[]),{...day('payableDays'),label:'Payable days'}];
 const rows=people?[...people.lines,...(people.total?[people.total]:[])]:[];
 return <>
  <ReportSection key={'pd-roster-'+pick.siteKey} reportKey="Payroll Dashboard roster" title={`Step 2 · Roster of ${pick.site} · ${label}`} category="payroll-dashboard-roster" dataReady={!reading} recordDateFilter={false}
   description={'The roster\'s history as the Final Attendance Roster kept it, oldest first. '+(detail?.locked?'Press the "Locked the roster for salary" line that stands now for the people of the locked roster.':'The people open once the roster is locked for salary.')}
   rows={history} columns={columns} rowKey={r=>r.n} rowClassName={r=>r.live&&peopleOpen?'report-row-picked':''} onRowClick={r=>{if(r.live)onOpenPeople();}} emptyMessage="Nothing is saved for this roster yet: no final mark, no lock."/>
  {peopleOpen&&peopleError&&<p className="cr-error" role="alert">{peopleError}</p>}
  {peopleOpen&&!people&&!peopleError&&<p className="cr-progress" role="status">Reading the people of the locked roster of {pick.site}…</p>}
  {peopleOpen&&people&&!people.locked&&<p className="am-note" role="note">The people open once the roster is locked for salary.</p>}
  {peopleOpen&&people?.locked&&<ReportSection key={'pd-roster-people-'+pick.siteKey} reportKey="Payroll Dashboard roster people" title={`Step 3 · ${pick.site} · People of the locked roster`} category="payroll-dashboard-roster-people" dataReady recordDateFilter={false}
   description={`One line per person from the roster as it was locked${people.lockedAt?' on '+when(people.lockedAt):''}${people.lockedBy?' by '+people.lockedBy:''}. Payable days are after the gate pass cut. Press a person for the month day by day.`}
   rows={rows} columns={peopleColumns} rowKey={r=>r.number} rowClassName={r=>r.total?'tt-total':r.number===personPick?'report-row-picked':''} isTotalRow={r=>Boolean(r.total)} onRowClick={r=>{if(!r.total)onOpenPerson(r.number);}} emptyMessage="The locked roster holds nobody."/>}
  {peopleOpen&&people?.locked&&personPick&&personSteps}
 </>;
}

// ---- The salary sheets ----
export function SheetsView({ReportSection,pick,month,detail,reading=false,sheetPick='',history=null,historyError='',onOpenSheet}){
 const label=monthLabel(month);
 const columns=[{key:'calcNo',label:'SC number',value:r=>r.calcNo},{key:'scheme',label:'Scheme',value:r=>r.scheme||''},{key:'stage',label:'Stage',value:r=>r.stage||'',render:r=><span className={'pd-state '+(r.stale?'pd-day-sent_back':'pd-wait')}>{r.stage}</span>},
  {key:'employees',label:'Employees',value:r=>figure(r.employees)},{key:'savedBy',label:'Saved by',value:r=>r.savedBy||''},{key:'savedAt',label:'Saved on',value:r=>when(r.savedAt)},
  {key:'passedBy',label:'Passed by RHR',value:r=>r.passedBy||''},{key:'passedAt',label:'Passed on',value:r=>when(r.passedAt)},{key:'approvedBy',label:'Approved by Director',value:r=>r.approvedBy||''},{key:'approvedAt',label:'Approved on',value:r=>when(r.approvedAt)},
  {key:'onHold',label:'On hold now',value:r=>figure(r.onHold)},{key:'bankFile',label:'Bank file',value:r=>r.bankFile||''},{key:'bankAt',label:'Exported on',value:r=>when(r.bankAt)}];
 const historyColumns=[{key:'what',label:'What',value:r=>r.what},{key:'by',label:'By',value:r=>r.by||''},{key:'role',label:'Role',value:r=>r.role||''},{key:'at',label:'When',value:r=>when(r.at)},{key:'employee',label:'Employee',value:r=>r.employee||''},{key:'remark',label:'Remark',value:r=>r.remark||'',wrap:true}];
 return <>
  <ReportSection key={'pd-sheets-'+pick.siteKey} reportKey="Payroll Dashboard salary sheets" title={`Step 2 · Salary sheets of ${pick.site} · ${label}`} category="payroll-dashboard-sheets" dataReady={!reading} recordDateFilter={false}
   description="One line per salary sheet that stands now. No amount is shown here. Press a sheet for every step kept for it."
   rows={detail?.sheets||[]} columns={columns} rowKey={r=>r.calcNo} rowClassName={r=>r.calcNo===sheetPick?'report-row-picked':''} onRowClick={r=>onOpenSheet(r.calcNo)} emptyMessage={`No salary sheet is saved for ${pick.site} in ${label}.`}/>
  {sheetPick&&historyError&&<p className="cr-error" role="alert">{historyError}</p>}
  {sheetPick&&!history&&!historyError&&<p className="cr-progress" role="status">Reading the history of {sheetPick}…</p>}
  {sheetPick&&history&&<ReportSection key={'pd-sheet-'+sheetPick} reportKey="Payroll Dashboard sheet history" title={`Step 3 · ${sheetPick} · History`} category="payroll-dashboard-sheet-history" dataReady recordDateFilter={false}
   description={`Every step the salary screens kept for ${sheetPick} (${history.scheme||''}), oldest first, with who and when. No amount is shown. This is the last step.`}
   rows={history.history||[]} columns={historyColumns} rowKey={r=>r.n} emptyMessage="No step is kept for this sheet yet."/>}
 </>;
}

// ---- The people ----
export function PeopleView({ReportSection,pick,detail,reading=false,personPick='',personSteps=null,onOpenPerson}){
 const columns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Employee',value:r=>r.name},{key:'designation',label:'Designation',value:r=>r.designation||''},{key:'department',label:'Department',value:r=>r.department||''},
  {key:'scheme',label:'Scheme',value:r=>r.scheme||''},{key:'onMaster',label:'On the salary master',value:r=>r.onMaster||'',wrap:true},{key:'bank',label:'Bank details',value:r=>r.bank||''}];
 return <>
  <ReportSection key={'pd-people-'+pick.siteKey+pick.list} reportKey="Payroll Dashboard people" title={`Step 2 · ${detail?.listLabel||'People'} · ${pick.site}`} category="payroll-dashboard-people-list" dataReady={!reading} recordDateFilter={false}
   description={'The people of the site as the salary master holds them now: the scheme, whether a salary can be worked out, and whether bank details are there (yes or no only). '+(detail?.rosterLocked?'Press a person for the month day by day.':'The days of a person open once the roster is locked for salary.')}
   rows={detail?.people||[]} columns={columns} rowKey={r=>r.number||r.employeeId} rowClassName={r=>r.number&&r.number===personPick?'report-row-picked':''} onRowClick={r=>{if(r.number)onOpenPerson(r.number);}} emptyMessage="Nobody is in this list."/>
  {personPick&&personSteps}
 </>;
}

// The steps under Step 1 for the roster, the salary sheets and the people of the site pressed, with their reads.
// refresh: a number the Refresh button raises; every step on screen is read again on it.
export default function MoreSteps({session,fetcher,ReportSection,pick,month,detail,reading=false,refresh=0}){
 const [peopleOpen,setPeopleOpen]=useState(false),[people,setPeople]=useState(null),[peopleError,setPeopleError]=useState('');
 const [personPick,setPersonPick]=useState(''),[sheetPick,setSheetPick]=useState(''),[history,setHistory]=useState(null),[historyError,setHistoryError]=useState('');
 const run=useRef(0),ask=payrollReader(fetcher,session),where=`site=${encodeURIComponent(pick.site)}&month=${month}`;
 useEffect(()=>{
  if(!peopleOpen)return undefined;
  const mine=++run.current;setPeopleError('');
  ask('/api/payroll-dashboard/roster-people?'+where).then(answer=>{if(run.current===mine)setPeople(answer);}).catch(e=>{if(run.current===mine){setPeopleError(e.message);setPeople(null);}});
  return()=>{run.current++;};
 },[peopleOpen,pick.siteKey,month,refresh]);
 useEffect(()=>{
  if(!sheetPick)return undefined;
  const mine=++run.current;setHistoryError('');
  ask(`/api/payroll-dashboard/sheet?${where}&calc=${encodeURIComponent(sheetPick)}`).then(answer=>{if(run.current===mine)setHistory(answer);}).catch(e=>{if(run.current===mine){setHistoryError(e.message);setHistory(null);}});
  return()=>{run.current++;};
 },[sheetPick,pick.siteKey,month,refresh]);
 const person=first=>personPick?<PersonDays key={pick.siteKey+month+personPick} session={session} fetcher={fetcher} ReportSection={ReportSection} site={pick.site} month={month} number={personPick} first={first} refresh={refresh}/>:null;
 if(pick.list==='roster')return <RosterView ReportSection={ReportSection} pick={pick} month={month} detail={detail} reading={reading} people={people} peopleError={peopleError} peopleOpen={peopleOpen} personPick={personPick} personSteps={person(4)}
  onOpenPeople={()=>{setPeopleOpen(true);setPersonPick('');}} onOpenPerson={setPersonPick}/>;
 if(pick.list==='sheets')return <SheetsView ReportSection={ReportSection} pick={pick} month={month} detail={detail} reading={reading} sheetPick={sheetPick} history={history} historyError={historyError}
  onOpenSheet={calcNo=>{setHistory(null);setSheetPick(calcNo);}}/>;
 return <PeopleView ReportSection={ReportSection} pick={pick} detail={detail} reading={reading} personPick={personPick} personSteps={person(3)} onOpenPerson={setPersonPick}/>;
}

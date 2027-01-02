// Payroll Dashboard · Sr 3 · Exceptions, site-wise (owner, 3 Dec 2026: "give me a note serial no wise where are we
// making some exceptions"; asked which, he chose both: this live list and the written note).
// Step 1: one line per site, how many times something was done differently in the month, by kind. Step 2: the lines of
// the site, numbered, each with its payroll Sr, who, when and why. A line that names a date opens that date to the end
// (src/payroll-day-steps.jsx). Every line repeats what a payroll screen already kept; nothing is judged or changed here.
// It reads when it is opened, when the month changes while it is on screen, and on Refresh; never by itself.
import React,{useEffect,useRef,useState} from 'react';
import {monthLabel} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';
import DaySteps,{payrollReader} from './payroll-day-steps.jsx';

const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const count=value=>Number(value||0).toLocaleString('en-IN');

// Sr 3 as it is drawn. pick = {site,siteKey,group} (group '' = every kind); dayLine = the line of Step 2 whose date is open.
// A line has no number of its own in the saved rows: it is known by what it says (lineId), so it stays marked when the
// list is read again and another line comes in before it.
export const lineId=line=>[line.kind,line.date||'',line.at||'',line.employee||'',line.what||''].join('|');
export function ExceptionsView({ReportSection,month,data,busy=false,error='',pick=null,detail=null,detailError='',reading=false,dayLine=null,daySteps=null,onOpen,onOpenDay,onRefresh}){
 const groups=data?.groups||[],label=monthLabel(month),picked=(line,group)=>pick?.siteKey===line.siteKey&&pick.group===group;
 const groupLabel=key=>groups.find(one=>one.key===key)?.label||'';
 const opener=(line,group,figure)=>!figure||line.total?count(figure):<button type="button" className="pd-open" aria-pressed={picked(line,group)}
  aria-label={`Open ${group?'"'+groupLabel(group)+'"':'every exception'} of ${line.site}`} onClick={()=>onOpen(line,group)}>{count(figure)}</button>;
 const columns=[{key:'site',label:'Site',value:r=>r.site},
  ...groups.map(group=>({key:group.key,label:group.label,value:r=>r.counts[group.key]||0,render:r=>opener(r,group.key,r.counts[group.key])})),
  {key:'all',label:'All',value:r=>r.counts.all||0,render:r=>opener(r,'',r.counts.all)}];
 const rows=data?[...data.sites,...(data.total?[data.total]:[])]:[];
 const lines=(detail?.lines||[]).map((line,index)=>({...line,n:index+1,id:lineId(line)}));
 const lineColumns=[{key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'payrollSr',label:'Payroll Sr',value:r=>r.payrollSr||''},{key:'what',label:'What was done differently',value:r=>r.what,wrap:true},
  {key:'employee',label:'Employee',value:r=>r.employee||''},{key:'by',label:'By',value:r=>r.by||''},{key:'at',label:'When',value:r=>r.at?istTime(r.at):''},{key:'reason',label:'Reason',value:r=>r.reason||'',wrap:true}];
 const opens=line=>Boolean(line.opensDay&&line.date);
 const stepTitle=pick?`Step 2 · Exceptions of ${pick.site}${pick.group?' · '+groupLabel(pick.group):''} · ${label}`:'';

 return <>
  <div className="pd-bar">
   <p className="pd-asof" role="status">{data?`As of ${istTime(data.asOf)} · read when opened and on Refresh`:busy?'Reading the exceptions…':''}</p>
   <button type="button" disabled={busy||reading} onClick={onRefresh}>{busy||reading?'Reading…':'Refresh'}</button>
  </div>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {(data?.standing||[]).map(note=><p key={note} className="am-note" role="note">{note}</p>)}
  <ReportSection key="pd-exc-sites" reportKey="Payroll Dashboard exceptions" title={`Step 1 · Sites · exceptions · ${label}`} category="payroll-dashboard-exceptions" dataReady={Boolean(data)} recordDateFilter={false}
   description="One line per site: how many times something was done differently in the month, by kind. Each is something a payroll screen allowed and kept, with who, when and why; a straight approval is never counted. Press a line for every exception of the site, or a figure for that kind."
   rows={rows} columns={columns} rowKey={r=>r.siteKey} rowClassName={r=>r.total?'tt-total':pick?.siteKey===r.siteKey?'report-row-picked':''} isTotalRow={r=>Boolean(r.total)}
   onRowClick={r=>{if(!r.total)onOpen(r,'');}} emptyMessage={data?'No site\'s salary is given to your login.':'Reading…'}/>
  {pick&&detailError&&<p className="cr-error" role="alert">{detailError}</p>}
  {pick&&!detail&&!detailError&&<p className="cr-progress" role="status">Reading the exceptions of {pick.site}…</p>}
  {pick&&detail&&<ReportSection key={'pd-exc-lines-'+pick.siteKey+pick.group} reportKey="Payroll Dashboard exception lines" title={stepTitle} category="payroll-dashboard-exception-lines" dataReady={!reading} recordDateFilter={false}
   description={lines.length?'Oldest first, numbered. "Payroll Sr" is the step of the Salary Tracker (Sr 1 to 13) the line belongs to. Press a line that names a date of a day to open that date: its approvals, the people on duty and their cards.':'Nothing was done differently.'}
   rows={lines} columns={lineColumns} rowKey={r=>r.n} rowClassName={r=>dayLine?.id===r.id?'report-row-picked':''} onRowClick={r=>{if(opens(r))onOpenDay(r);}}
   emptyMessage={pick.group?`No exception of this kind at ${pick.site} in ${label}.`:`Nothing was done differently at ${pick.site} in ${label}.`}/>}
  {pick&&detail&&dayLine&&daySteps}
 </>;
}

export default function ExceptionsPanel({session,fetcher,ReportSection,month,active}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [pick,setPick]=useState(null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState(''),[reading,setReading]=useState(false);
 const [dayLine,setDayLine]=useState(null),[refreshed,setRefreshed]=useState(0);
 const run=useRef(0),detailRun=useRef(0),readMonth=useRef('');
 const ask=payrollReader(fetcher,session);
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/payroll-dashboard/exceptions?month='+month);if(run.current===mine)setData(answer);}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadDetail=async chosen=>{
  const mine=++detailRun.current;setReading(true);setDetailError('');
  try{const answer=await ask(`/api/payroll-dashboard/exceptions/site?site=${encodeURIComponent(chosen.site)}&month=${month}&group=${chosen.group}`);if(detailRun.current===mine)setDetail(answer);}
  catch(e){if(detailRun.current===mine){setDetailError(e.message);setDetail(null);}}
  finally{if(detailRun.current===mine)setReading(false);}
 };
 // Read when it comes on screen for a month it has not read; a month changed behind another Sr No waits until then.
 useEffect(()=>{
  if(!active||readMonth.current===month)return;
  readMonth.current=month;setData(null);setPick(null);setDetail(null);setDetailError('');setDayLine(null);void load();
 },[month,active]);
 useEffect(()=>()=>{run.current++;detailRun.current++;},[]);
 const open=(line,group)=>{const chosen={site:line.site,siteKey:line.siteKey,group};setPick(chosen);setDetail(null);setDayLine(null);void loadDetail(chosen);};
 // Refresh reads every step on screen again; each keeps what it shows until its new answer is here.
 const refresh=()=>{void load();if(pick)void loadDetail(pick);setRefreshed(value=>value+1);};
 const daySteps=dayLine&&pick?<DaySteps key={pick.siteKey+dayLine.date} session={session} fetcher={fetcher} ReportSection={ReportSection} site={pick.site} date={dayLine.date} first={3} refresh={refreshed}/>:null;
 return <ExceptionsView ReportSection={ReportSection} month={month} data={data} busy={busy} error={error} pick={pick} detail={detail} detailError={detailError} reading={reading}
  dayLine={dayLine} daySteps={daySteps} onOpen={open} onOpenDay={setDayLine} onRefresh={refresh}/>;
}

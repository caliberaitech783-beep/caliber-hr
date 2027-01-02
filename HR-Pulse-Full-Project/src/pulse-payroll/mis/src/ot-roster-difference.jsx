// Trip Card OT vs Final Roster (owner, 9 Dec 2026): Reports > Manpower & OT. For a month and a site (or every site of the
// login, one after the other), the OT days the trip cards give (every duty of a date after the first: P1+2 = 1) against
// the OT days the Final Attendance Roster gives (as locked for salary, else live). Only the dates that differ are listed,
// each with its reason. Step 1 sites, Step 2 people, Step 3 the person's dates, Step 4 the duties of the date.
// It reads only: GET /api/reports/manpower/ot-roster-difference (shared/ot-roster-difference.mjs holds the rule).
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Scale} from 'lucide-react';
import {OT_DIFF_REASONS,OT_DIFF_LABEL} from '../shared/ot-roster-difference.mjs';
import {sheetApi,todayIst,sheetMonthChoices} from './attendance-sheet-run.mjs';
import './attendance-sheet-check.css';
import './site-sheet-trip-card.css';
import './ot-roster-difference.css';

const ALL='__all__';
const dmy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const stamp=at=>{const d=new Date(at);return Number.isNaN(d.getTime())?'':d.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
const monthName=month=>new Date(month+'-01T00:00:00Z').toLocaleString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
// The month that ended last (the salary month), else this month.
export const defaultMonth=today=>{const list=sheetMonthChoices(today);return list[1]||list[0];};
const col=(key,label,extra={})=>({key,label,value:r=>r[key]===''||r[key]===undefined||r[key]===null?'—':r[key],...extra});
const REASON_CODES=OT_DIFF_REASONS.map(([code])=>code);

// One line of Step 1 for a site read.
export function siteLine(result){
 const s=result.summary;
 return {id:result.site,site:result.site,roster:result.locked?'Locked for salary '+stamp(result.lockedAt):'Live (not locked)',
  twoOrMore:s.twoOrMore,cardOt:s.cardOt,givenOt:s.givenOt,difference:s.difference,dates:s.dates,people:s.people,...Object.fromEntries(REASON_CODES.map(c=>[c,s.byReason[c]||0]))};
}
export function totalLine(lines){
 const sum=key=>lines.reduce((t,l)=>t+(Number(l[key])||0),0);
 return {id:'total',site:'All sites',roster:'',twoOrMore:sum('twoOrMore'),cardOt:sum('cardOt'),givenOt:sum('givenOt'),difference:sum('difference'),dates:sum('dates'),people:sum('people'),...Object.fromEntries(REASON_CODES.map(c=>[c,sum(c)]))};
}

// month: the Payroll Dashboard's month (its own month box is then hidden); api: where the sites and the answer are read.
export default function OtRosterDifference({session,ReportSection,month:pageMonth='',api='/api/reports/manpower/ot-roster-difference'}){
 const today=todayIst();
 const [sites,setSites]=useState({list:null,error:''});
 const [site,setSite]=useState(''),[ownMonth,setMonth]=useState(()=>defaultMonth(today)),month=pageMonth||ownMonth;
 // results: site → answer; order: the sites asked, in order; busy: the site being read now.
 const [run,setRun]=useState({results:{},errors:{},order:[],busy:'',done:0});
 const [pick,setPick]=useState({site:'',reason:'',person:'',date:''});
 // Another month: what was read is of the month before, so it leaves the screen until Check is pressed again.
 const turn=useRef(0);
 useEffect(()=>{turn.current++;setRun({results:{},errors:{},order:[],busy:'',done:0});setPick({site:'',reason:'',person:'',date:''});},[month]);
 useEffect(()=>{
  let live=true;
  sheetApi(api==='/api/reports/manpower/ot-roster-difference'?'/api/reports/manpower/attendance-sheet/sites':api+'/sites',session).then(p=>{if(!live)return;setSites({list:p.sites||[],error:''});if(p.sites?.length===1)setSite(p.sites[0]);},e=>live&&setSites({list:[],error:e.message}));
  return()=>{live=false;};
 },[session.token,api]);
 const check=async()=>{
  const list=site===ALL?sites.list||[]:[site];
  setPick({site:list.length===1?list[0]:'',reason:'',person:'',date:''});
  const mine=++turn.current,state={results:{},errors:{},order:list,busy:'',done:0};setRun(state);
  // One site after the other: a site's roster read can take a minute, and the server is not asked for all at once.
  for(const name of list){
   if(turn.current!==mine)return;
   setRun(r=>({...r,busy:name}));
   try{const answer=await sheetApi(api+'?'+new URLSearchParams({site:name,month}),session);if(turn.current===mine)setRun(r=>({...r,results:{...r.results,[name]:answer},done:r.done+1}));}
   catch(error){if(turn.current===mine)setRun(r=>({...r,errors:{...r.errors,[name]:error.message},done:r.done+1}));}
  }
  if(turn.current===mine)setRun(r=>({...r,busy:''}));
 };
 const read=run.order.filter(name=>run.results[name]);
 const step1=read.map(name=>siteLine(run.results[name]));
 const open=pick.site&&run.results[pick.site];
 const people=useMemo(()=>{
  if(!open)return [];
  const lines=pick.reason?open.lines.filter(l=>l.reasons.some(r=>r.code===pick.reason)):open.lines;
  const map=new Map();
  for(const l of lines){const p=map.get(l.number)||map.set(l.number,{id:l.number,number:l.number,employeeId:l.employeeId,name:l.name,designation:l.designation,dates:0,cardOt:0,givenOt:0,difference:0,why:{}}).get(l.number);
   p.dates++;p.cardOt+=l.cardOt;p.givenOt+=l.givenOt;p.difference+=l.difference;for(const r of l.reasons)p.why[r.code]=(p.why[r.code]||0)+r.days;}
  return [...map.values()].map(p=>({...p,reason:Object.entries(p.why).map(([c,v])=>OT_DIFF_LABEL[c]+' ('+v+')').join('; ')})).sort((a,b)=>b.difference-a.difference||a.name.localeCompare(b.name));
 },[open,pick.reason]);
 const person=open&&pick.person?people.find(p=>p.number===pick.person):null;
 const dates=open&&person?open.lines.filter(l=>l.number===person.number&&(!pick.reason||l.reasons.some(r=>r.code===pick.reason))).map(l=>({...l,dateLabel:dmy(l.date),detail:l.reasons.map(r=>r.label+' ('+r.days+')'+(r.detail?': '+r.detail:'')).join(' · ')})):[];
 const date=pick.date?dates.find(l=>l.date===pick.date):null;
 const total=step1.length>1?[...step1,totalLine(step1)]:step1;
 const figure=(r,key,reason='')=>r.id==='total'||!r[key]?r[key]:<button type="button" className="asc-again" onClick={e=>{e.stopPropagation();setPick({site:r.site,reason,person:'',date:''});}}>{r[key]}</button>;
 const step1Columns=[col('site','Site'),col('roster','Roster'),col('twoOrMore','Dates with 2 or more duties'),col('cardOt','OT days by trip cards'),col('givenOt','OT days in Final Roster'),
  {key:'difference',label:'Difference (OT not given)',value:r=>r.difference,render:r=>figure(r,'difference')},col('people','People'),
  ...OT_DIFF_REASONS.map(([code,label])=>({key:code,label,value:r=>r[code],render:r=>figure(r,code,code)}))];
 const step2Columns=[col('employeeId','EMP. ID'),col('name','Name'),col('designation','Designation'),col('dates','Dates'),col('cardOt','OT by trip cards'),col('givenOt','OT in Final Roster'),col('difference','Difference'),col('reason','Reason (OT days)')];
 const step3Columns=[col('dateLabel','Date'),col('code','Trip cards (register code)'),col('mark','Final Roster mark'),col('cardOt','OT by trip cards'),col('givenOt','OT in Final Roster'),col('difference','Difference'),col('detail','Reason')];
 const step4Columns=[col('shiftName','Shift'),col('logBook','Log book'),col('doors','Door'),col('books','Card no.'),col('batches','Batch'),col('trips','Trips'),col('hours','Hours'),
  {key:'works',label:'Shows work (VLB trips, ELB / LMV hours)',value:r=>r.works?'Yes':'No · '+r.why}];
 const errors=Object.entries(run.errors);
 return <div className="asc-page ssc-page">
  <p className="asc-intro">For each driver and operator, the OT days the trip cards give (every duty of a date after the first: P1+2 is 1 OT day, P1+2+3 is 2) against the OT days the Final Attendance Roster gives (the roster as locked for salary, else as it stands now). Only the dates where the two differ are listed, each with the reason the roster gave less. Nothing is changed.</p>
  <div className="otd-filters">
   {!pageMonth&&<label>Month<select value={month} disabled={Boolean(run.busy)} onChange={e=>setMonth(e.target.value)}>{sheetMonthChoices(today).map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></label>}
   <label>Site<select value={site} disabled={Boolean(run.busy)||!sites.list} onChange={e=>setSite(e.target.value)}>
    <option value="">{sites.list?'Select the site':'Reading your sites…'}</option>
    {(sites.list||[]).length>1&&<option value={ALL}>All my sites ({sites.list.length})</option>}
    {(sites.list||[]).map(name=><option key={name} value={name}>{name}</option>)}
   </select></label>
   <button type="button" className="asc-run tcv-check" disabled={!site||Boolean(run.busy)} onClick={check}><Scale size={16}/>{run.busy?'Reading…':read.length?'Check again':'Check'}</button>
  </div>
  {sites.error&&<p className="asc-error" role="alert">{sites.error}</p>}
  {run.busy&&<p className="asc-note" role="status">Reading the Final Attendance Roster and the trip cards of {run.busy} ({run.done+1} of {run.order.length}). A site can take up to a minute.</p>}
  {errors.map(([name,message])=><p key={name} className="asc-error" role="alert">{name}: {message}</p>)}
  {step1.length>0&&<ReportSection key={'otd-1-'+month+run.order.join('|')} title={'Step 1 · Sites · '+monthName(month)} category="ot-roster-difference-sites"
   description="Press a site for its people; press a reason's figure for the people of that reason only. The reasons of a site add up to its difference."
   rows={total} columns={step1Columns} rowKey={r=>r.id} isTotalRow={r=>r.id==='total'} showSearch={false} recordDateFilter={false}
   rowClassName={r=>r.id!=='total'&&pick.site===r.site?'report-row-picked':''} onRowClick={r=>r.id!=='total'&&setPick({site:r.site,reason:'',person:'',date:''})}/>}
  {open&&<ReportSection key={'otd-2-'+pick.site+pick.reason} title={'Step 2 · '+pick.site+' · '+(pick.reason?OT_DIFF_LABEL[pick.reason]:'every reason')+' · '+people.length+' people'} category="ot-roster-difference-people"
   description={'OT days the trip cards give and the Final Roster did not, person by person. '+(open.locked?'The roster is the one locked for salary on '+stamp(open.lockedAt)+(open.lockedBy?' by '+open.lockedBy:'')+'.':'The roster is not locked: it is read as it stands now.')+' Read '+stamp(open.readAt)+'. Press a person for the dates.'}
   rows={people} columns={step2Columns} rowKey={r=>r.id} recordDateFilter={false} emptyMessage="No difference at this site for this month."
   rowClassName={r=>pick.person===r.number?'report-row-picked':''} onRowClick={r=>setPick(p=>({...p,person:r.number,date:''}))}/>}
  {person&&<ReportSection key={'otd-3-'+pick.site+pick.reason+person.number} title={'Step 3 · '+person.employeeId+' '+person.name+' · '+dates.length+' dates'} category="ot-roster-difference-dates"
   description="Each date where the trip cards give more OT than the Final Roster, with the reason. Press a date for its duties."
   rows={dates} columns={step3Columns} rowKey={r=>r.id} recordDateFilter={false}
   rowClassName={r=>pick.date===r.date?'report-row-picked':''} onRowClick={r=>setPick(p=>({...p,date:r.date}))}/>}
  {date&&<ReportSection key={'otd-4-'+date.id} title={'Step 4 · '+person.name+' · '+dmy(date.date)+' · '+date.code} category="ot-roster-difference-duties"
   description={'The trip card duties of the date. The roster gives OT only for a duty that shows work (VLB: trips; ELB / LMV: hours) and is not the same work as another.'}
   rows={date.duties.map((d,i)=>({...d,id:i}))} columns={step4Columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false} emptyMessage="No trip card of this date now: the roster's OT came from cards that changed after it was locked."/>}
 </div>;
}

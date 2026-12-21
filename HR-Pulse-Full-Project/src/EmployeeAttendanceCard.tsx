import {useEffect,useState} from 'react';
import {RefreshCw,X} from 'lucide-react';
import {api} from './api';

/* Employee attendance card (owner, 1 Dec 2026): Attendance Management › Biometric Attendance, a click on an employee's name.
   Every month since the software started (1 Nov 2026): duties, full days, hours short, half days, absent, miss punch, and a
   rating out of 100 (Attendance 60 + Hours 25 + Punch discipline 15, out of 26 duties a month). Calculated on the server
   (server/attendance-rating.mjs, route attendance/dat/person); a locked Final Report day counts as locked. */

export type CardDay={date:string;status:string;tone:string;minutes:number;in:string;out:string;final:string;wrongKey?:string;onePunch?:'In'|'Out';exception?:boolean};
export type CardMonth={month:string;label:string;from:string;to:string;monthDays:number;duties:number;full:number;short:number;half:number;absent:number;miss:number;
 outage:number;off:number;lapses:number;notFinal:number;minutes:number;credit:number;base:number;marks:{attendance:number;hours:number|null;punch:number}|null;score:number|null;days:CardDay[]};
export type EmployeeCard={site:string;person:{biometricId:string;code:string;name:string;designation:string;department:string;workingHours:number|null};
 start:string;today:string;rules:{dutiesAMonth:number;marks:{attendance:number;hours:number;punch:number};punchMarksOff:number};months:CardMonth[];score:number|null};

const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
const show=(day:string)=>day?day.split('-').reverse().join('-'):'—';
const hm=(minutes:number)=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
const tone=(score:number|null)=>score===null?'emp-score-none':score>=85?'emp-score-good':score>=70?'emp-score-mid':'emp-score-low';
const statusClass=(d:Pick<CardDay,'status'|'tone'|'onePunch'>)=>'dat-code dat-'+(d.status==='MP'&&d.onePunch?'mp-one':d.status==='P'?(d.tone==='orange'?'p-orange':d.tone==='violet'?'p-violet':d.tone==='roster'?'p-roster':'p'):d.status.toLowerCase());
const statusText=(d:CardDay)=>d.status==='P'&&d.tone==='orange'?'P · hours short':d.status==='P'&&d.tone==='violet'?'P · over 16 h':d.status==='P'&&d.tone==='roster'?'P · roster change':d.status==='HM'?'Hours missing':d.status==='DO'?'Device outage':d.status==='MP'?'Miss punch':d.status==='A'?'Absent':d.status==='HD'?'Half day':'Full day';
const mark=(value:number|null|undefined,of:number)=>value===null||value===undefined?'—':`${value} / ${of}`;

/** The months added up: the counts, and the overall rating as the server gave it. */
export function allMonths(months:CardMonth[]){
 const sum=(key:'duties'|'full'|'short'|'half'|'absent'|'miss'|'outage'|'lapses'|'notFinal'|'minutes')=>months.reduce((total,m)=>total+(m[key]||0),0);
 return {duties:sum('duties'),full:sum('full'),short:sum('short'),half:sum('half'),absent:sum('absent'),miss:sum('miss'),outage:sum('outage'),lapses:sum('lapses'),notFinal:sum('notFinal'),minutes:sum('minutes')};
}

export default function EmployeeAttendanceCard({grant,site,biometricId,name,onClose}:{grant:string;site:string;biometricId:string;name:string;onClose:()=>void}){
 const [card,setCard]=useState<EmployeeCard|null>(null),[problem,setProblem]=useState(''),[month,setMonth]=useState('');
 useEffect(()=>{
  let live=true;setCard(null);setProblem('');
  api<EmployeeCard>(grant,'attendance/dat/person?'+new URLSearchParams({site,id:biometricId}),'GET',undefined,90_000)
   .then(result=>{if(live){setCard(result);setMonth(result.months.at(-1)?.month||'');}})
   .catch(e=>{if(live)setProblem((e as Error).message);});
  return ()=>{live=false;};
 },[grant,site,biometricId]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[onClose]);
 const picked=card?.months.find(m=>m.month===month),total=card?allMonths(card.months):null,rules=card?.rules;
 return <div className="modal-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
  <section className="modal emp-card" data-smart-print="on" role="dialog" aria-modal="true" aria-labelledby="emp-card-title">
   <div className="emp-card-head">
    <div><h2 id="emp-card-title">{card?.person.name||name}</h2>
     {card&&<p>{card.person.code} · {[card.person.designation,card.person.department].filter(Boolean).join(' · ')} · {card.site} · WH {card.person.workingHours??'blank'} · machine user ID {card.person.biometricId}</p>}</div>
    {card&&<div className={'emp-score '+tone(card.score)} aria-label={`Attendance rating ${card.score??'not rated'} out of 100`}><b>{card.score??'—'}</b><small>/ 100</small><span>Attendance rating</span></div>}
    <button type="button" className="emp-card-close" aria-label="Close" autoFocus onClick={onClose}><X/></button>
   </div>
   {problem&&<p className="error" role="alert">{problem}</p>}
   {!card&&!problem&&<p className="roster-hint"><RefreshCw className="spin"/> Reading {name}'s attendance since 01-11-2026…</p>}
   {card&&rules&&total&&<>
    <p className="help-text emp-card-rule">Rating out of 100 = Attendance {rules.marks.attendance} (full day 1, hours short ¾, half day ½, absent or miss punch 0, out of {rules.dutiesAMonth} duties a month)
     + Hours {rules.marks.hours} (hours worked against WH on the days with a duty) + Punch discipline {rules.marks.punch} ({rules.punchMarksOff} marks off for each miss punch or wrong-key day).
     Device outage days are not counted. Locked Final Report days count after HR's corrections; other days count as biometric shows them. From {show(card.start)} to {show(card.today)}.</p>
    <div className="attendance-table"><table className="emp-card-months" aria-label="Month-wise attendance">
     <thead><tr><th>Month</th><th>Duties</th><th>Full</th><th>Hours short</th><th>Half day</th><th>Absent</th><th>Miss punch</th><th>Device outage</th><th>Hours worked</th>
      <th>Attendance</th><th>Hours</th><th>Punch</th><th>Rating</th><th>Not final</th></tr></thead>
     <tbody>{card.months.map(m=><tr key={m.month} className={m.month===month?'selected':undefined}>
      <td><button type="button" className="link-button" aria-pressed={m.month===month} onClick={()=>setMonth(m.month)}>{m.label}</button><small className="register-sub">{show(m.from)} → {show(m.to)}</small></td>
      <td><strong>{m.duties}</strong></td><td>{m.full}</td><td>{m.short}</td><td>{m.half}</td><td>{m.absent}</td><td>{m.miss}</td><td>{m.outage}</td><td>{hm(m.minutes)}</td>
      <td>{mark(m.marks?.attendance,rules.marks.attendance)}</td><td>{mark(m.marks?.hours,rules.marks.hours)}</td><td>{mark(m.marks?.punch,rules.marks.punch)}</td>
      <td><b className={'emp-score-chip '+tone(m.score)}>{m.score??'—'}</b></td><td>{m.notFinal?`${m.notFinal} day${m.notFinal===1?'':'s'}`:'All final'}</td></tr>)}</tbody>
     <tfoot><tr><th>All months</th><th>{total.duties}</th><th>{total.full}</th><th>{total.short}</th><th>{total.half}</th><th>{total.absent}</th><th>{total.miss}</th><th>{total.outage}</th><th>{hm(total.minutes)}</th>
      <th colSpan={3}>{total.lapses} miss punch / wrong-key day{total.lapses===1?'':'s'}</th><th><b className={'emp-score-chip '+tone(card.score)}>{card.score??'—'}</b></th><th>{total.notFinal?`${total.notFinal} days`:'All final'}</th></tr></tfoot>
    </table></div>
    {picked&&<div className="emp-card-days"><h3>{picked.label} · day by day</h3>
     <div className="attendance-table"><table aria-label={`${picked.label} day by day`}><thead><tr><th>Date</th><th>Status</th><th>Final Report</th><th>In</th><th>Out</th><th>Hours</th></tr></thead>
      <tbody>{picked.days.map(d=><tr key={d.date}><td>{show(d.date)}<small className="register-sub">{WEEKDAY[new Date(d.date+'T00:00:00Z').getUTCDay()]}</small></td>
       <td><b className={statusClass(d)}>{d.status}</b> <small>{statusText(d)}{d.wrongKey?' · wrong key':''}{d.exception?' · exception list':''}</small></td>
       <td>{d.final?<b>{d.final} <small>locked</small></b>:<span className="help-text">Not final</span>}</td><td>{d.in||'—'}</td><td>{d.out||'—'}</td><td>{d.minutes?hm(d.minutes):'—'}</td></tr>)}</tbody></table></div></div>}
   </>}
  </section>
 </div>;
}

// Payroll Dashboard · Sr 1, the second part of the drill-down (owner, 3 Dec 2026: "give me drill down option till the
// end and give me all the details step wise"): the roster, the salary sheets and the people of a site, each to its end.
// Pure: the saved rows in, the lines out. Nothing is decided here and no amount is ever in a line: a sheet line is
// built from named columns only (never the sheet's lines, totals or a trail entry's details).
import {idLabel} from './trial-id.mjs';
import {MARKS,markInfo,DRIVER,monthDays} from './final-roster.mjs';
import {trailWords} from './salary-tracker.mjs';
import {STAGE} from './salary-approval.mjs';
import {OT_PAID} from './ot-switch.mjs';
import {SCHEME_SHORT,sheetStale} from './payroll-dashboard.mjs';

const text=value=>String(value??'').trim();
const number=value=>Number(value)||0;
const round2=value=>Math.round(number(value)*100)/100;
const plural=(count,one,many=one+'s')=>`${count} ${count===1?one:many}`;
const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const weekdayOf=date=>WEEKDAYS[new Date(date+'T00:00:00Z').getUTCDay()]||'';

// ---- The roster ----
// roster: {lockedAt,trail} of mis_final_roster_months. One line per step of its history, oldest first. live: the
// "Locked for salary" line that stands now (its people can be opened).
export function rosterHistory(roster){
 const trail=Array.isArray(roster?.trail)?roster.trail.filter(entry=>entry&&entry.action):[];
 let liveAt=-1;
 if(roster?.lockedAt)trail.forEach((entry,index)=>{if(entry.action==='locked')liveAt=index;});
 return trail.map((entry,index)=>({n:index+1,action:text(entry.action),what:trailWords(entry.action,'roster'),by:text(entry.name)||text(entry.by),at:entry.at||null,reason:text(entry.reason),
  moment:entry.action==='locked'&&entry.people!=null?`${plural(number(entry.people),'person','people')} · ${round2(entry.payableDays).toLocaleString('en-IN')} payable days`
   :entry.action==='unlocked'?[text(entry.source),text(entry.approvedBy)&&'OTP sent to '+text(entry.approvedBy)].filter(Boolean).join(' · '):'',
  live:index===liveAt}));
}
// salary: the stored roster's salary lines (salaryLines of shared/final-roster.mjs: days only, no amount).
const DAY_FIELDS=['present','phWorked','od','vtc','paidLeave','unpaidLeave','halfDays','holidays','absent','gatePassCut','payableDays'];
export function rosterPeople(salary){
 const lines=(Array.isArray(salary)?salary:[]).map(line=>({number:text(line.number),employeeId:text(line.employeeId),name:text(line.name),designation:text(line.designation),
  category:line.category===DRIVER?'Driver / operator':'Other staff',...Object.fromEntries(DAY_FIELDS.map(field=>[field,round2(line[field])])),...(OT_PAID?{otDays:round2(line.otDays)}:{})}));
 const total=lines.length>1?{total:true,number:'*',employeeId:'',name:`All ${lines.length} people`,designation:'',category:'',
  ...Object.fromEntries([...DAY_FIELDS,...(OT_PAID?['otDays']:[])].map(field=>[field,round2(lines.reduce((sum,line)=>sum+line[field],0))]))}:null;
 return {lines,total};
}
// person: one person of the stored roster ({number,employeeId,name,designation,category,days:{date:{mark,note}},payableDays}).
// One line per date of the month. opens: a driver's or operator's day worked from a card, whose cards can be opened.
const CARD_MARKS=new Set(['P','PH-W']);
export function personDays(person,month){
 const driver=person?.category===DRIVER,days=person?.days||{};
 return monthDays(month).map(date=>{
  const day=days[date]||{},mark=text(day.mark),info=markInfo(mark);
  return {date,weekday:weekdayOf(date),mark:mark?info?.show||mark:'',markLabel:info?.label||'',note:text(day.note),opens:driver&&CARD_MARKS.has(mark)&&!day.onDuty};
 });
}
export const personHead=person=>({number:text(person?.number),employeeId:text(person?.employeeId),name:text(person?.name),designation:text(person?.designation),
 category:person?.category===DRIVER?'Driver / operator':'Other staff',payableDays:round2(person?.payableDays)});
export const MARK_LEGEND=MARKS.filter(mark=>mark.mark!=='?').map(mark=>`${mark.show||mark.mark} = ${mark.label}`).join(' · ');

// ---- The salary sheets ----
// The steps that undo an RHR pass or a Director's approval: what was passed before them does not stand any more.
const RESETS=new Set(['sent-back','reopened','re-run-reopened']);
const who=row=>text(row?.by);
// runs: the live sheets of the site (salary.monthRuns); saved: {calcNo,savedBy,savedAt,employees} of mis_salary_runs;
// trail: {calcNo,action,by,at} of mis_salary_trail; holds: {calcNo} of the holds that stand; files: {calcNo,fileNo,
// exportedAt,exportedBy} of mis_salary_bank_files (the main file). liveLock: the roster's lock that stands now.
export function sheetLines({site,month,liveLock=null,runs=[],saved=[],trail=[],holds=[],files=[]}){
 const savedOf=new Map(saved.map(row=>[text(row.calcNo),row]));
 return runs.map(run=>{
  const calcNo=text(run.calcNo),mine=trail.filter(row=>text(row.calcNo)===calcNo).sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  let passed=null,approved=null;
  for(const row of mine){if(RESETS.has(row.action)){passed=null;approved=null;}else if(row.action==='rhr-passed')passed=row;else if(row.action==='approved')approved=row;}
  const kept=savedOf.get(calcNo)||{},file=files.filter(row=>text(row.calcNo)===calcNo).sort((a,b)=>String(a.exportedAt).localeCompare(String(b.exportedAt))).at(-1)||null;
  const stale=sheetStale(run,{site,month,liveLock});
  return {calcNo,scheme:SCHEME_SHORT[run.scheme]||text(run.scheme),stage:stale?'out of date, to be saved again':text(run.stage)||STAGE[run.status]||text(run.status),stale,
   employees:kept.employees==null?null:number(kept.employees),savedBy:text(kept.savedBy),savedAt:kept.savedAt||run.savedAt||null,
   passedBy:who(passed),passedAt:passed?.at||null,approvedBy:who(approved),approvedAt:approved?.at||null,
   onHold:holds.filter(row=>text(row.calcNo)===calcNo).length,bankFile:text(file?.fileNo),bankAt:file?.exportedAt||null,bankBy:text(file?.exportedBy)};
 });
}
// The history of one sheet: its trail in the payroll screens' own words, oldest first. run: the sheet's saved line,
// said first when the trail has no "saved" step of its own.
export function sheetHistory({run=null,trail=[]}){
 const rows=[...trail].sort((a,b)=>String(a.at).localeCompare(String(b.at)));
 const lines=rows.map(row=>({what:trailWords(row.action),by:who(row),role:text(row.role),at:row.at||null,employee:[text(row.employeeNumber)&&idLabel('CMPL',text(row.employeeNumber)),text(row.employeeName)].filter(Boolean).join(' '),remark:text(row.remark)}));
 if(run&&!rows.some(row=>row.action==='saved'))lines.unshift({what:trailWords('saved'),by:text(run.savedBy),role:'Office HR',at:run.savedAt||null,employee:'',remark:''});
 return lines.map((line,index)=>({n:index+1,...line}));
}

// ---- The people ----
export const PEOPLE_LISTS=Object.freeze({people:'People',"with-scheme":'With scheme','not-on-master':'Not on the salary master','no-bank':'No bank details'});
const SCHEME_NAME={HPC:'HPC',FIX:'Non-HPC',FIXED:'Non-HPC',SITE:'Site Staff',NONE:'Not set'};
// lines: the salary master's glance of the site (salary.masterGlance: no bank detail, only whether it is there).
export function peopleLines(lines,list){
 const wanted=list==='with-scheme'?line=>!line.problem:list==='not-on-master'?line=>Boolean(line.problem):list==='no-bank'?line=>!line.problem&&Boolean(line.bankProblem):()=>true;
 return (Array.isArray(lines)?lines:[]).filter(wanted).map(line=>({number:text(line.number),employeeId:text(line.employeeId),name:text(line.name),designation:text(line.designation),department:text(line.department),
  scheme:SCHEME_NAME[text(line.scheme).toUpperCase()]||text(line.scheme),onMaster:line.problem?text(line.problem):'Yes',bank:line.problem?'':line.bankProblem?'No':'Yes',
  ...(list==='not-on-master'?{missing:text(line.problem)}:{})}));
}

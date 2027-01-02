// Payroll Dashboard · Sr 1 · Salary status, site-wise (owner, 2 Dec 2026: "a dashboard serial number wise ... in serial
// number one, I need a report like photo number one, wherein we get the live status of what is the salary status for
// the month of November"). One line per site in the columns of his photo: days locked and waiting (Attendance
// Approval), roster (Final Attendance Roster), salary sheets (Salary Processing) and the salary master's counts.
// Pure: the saved facts in, the lines out. It reports only; no rule of payroll is decided here.
// "Waiting with" (owner, 2 Dec 2026: "add waiting with column in Sr 1") is NOT worked out here: that rule is the Salary
// Tracker's (Sr 2, shared/salary-tracker.mjs siteLine). A line only carries the tracker's own words for the site, as
// they were given, so the two Sr Nos cannot differ.
import {APPROVAL_LEVELS,LOCKED_LEVEL,levelInfo,istTime} from './attendance-approval.mjs';
import {staleRefusal} from './salary-approval.mjs';
import {doneDifferently,lockedBy,countedWords} from './payroll-exceptions.mjs';

export const PAYROLL_FIRST_MONTH='2026-11';
// The Sr Nos of the dashboard. A panel is added here when it is built; only the chosen Sr No reads.
export const PAYROLL_PANELS=[{sr:1,name:'Salary status, site-wise'},{sr:2,name:'Salary Tracker'},{sr:3,name:'Exceptions, site-wise'},{sr:4,name:'Trip card OT vs Final Roster'}];
export const PAYROLL_LISTS=['days','roster','sheets','people','with-scheme','not-on-master','no-bank'];
const two=value=>String(value).padStart(2,'0');
const plural=(count,one,many=one+'s')=>`${count} ${count===1?one:many}`;
export const SCHEME_SHORT={HPC:'HPC',FIX:'Non-HPC',SITE:'Site Staff',ALL:'HPC + Non-HPC'};

export function monthDates(month){
 const [year,index]=String(month).split('-').map(Number),last=new Date(Date.UTC(year,index,0)).getUTCDate();
 return Array.from({length:last},(_,day)=>`${month}-${two(day+1)}`);
}
// The months offered, newest first, and the one the page opens on: salary is made for the month that ended.
export function monthChoices(today){
 const months=[];let [year,index]=String(today).slice(0,7).split('-').map(Number);
 for(;;){const month=`${year}-${two(index)}`;if(month<PAYROLL_FIRST_MONTH)break;months.push(month);index--;if(!index){index=12;year--;}}
 return months.length?months:[PAYROLL_FIRST_MONTH];
}
export const defaultMonth=today=>monthChoices(today)[1]||PAYROLL_FIRST_MONTH;

const isLocked=day=>day.status==='locked'||Number(day.level)>=LOCKED_LEVEL;
// A day reopened with an OTP for a correction (status "unlocked"). It is at no approval level: Site HR cannot approve
// it until its batch has been reopened and closed again at the site (shared/attendance-approval.mjs).
const isReopened=day=>day.status==='unlocked';
// The days of one site and month: a day is locked, sent back, reopened by OTP, not ready (a batch still open), or
// waits at its level. Dates with no batch and no "No work at site" mark are counted apart; a marked date is a day like
// any other. Until 2 Dec 2026 a reopened day was counted at Site HR, as the Attendance Approval screen's site line
// counts it, so "Days waiting" said "20 at Site HR" where "Waiting with" said "Site 15 days · Site HR 5 days". Asked
// whether to show the reopened days apart so the two columns agree, the owner said: "Yes, show apart". It is the
// Salary Tracker's order of counting (shared/salary-tracker.mjs daysFacts).
export function dayTally({month,from,until,days=[],noBatch=[]}){
 const dates=monthDates(month),tally={monthDays:dates.length,windowDays:dates.filter(date=>date>=from&&date<=until).length,locked:0,sentBack:0,reopened:0,notReady:0,
  levels:Object.fromEntries(APPROVAL_LEVELS.map(one=>[one.level,0])),noBatch:noBatch.filter(one=>String(one.date).startsWith(month)).length};
 for(const day of days){
  if(!String(day.date).startsWith(month))continue;
  if(isLocked(day))tally.locked++;else if(day.status==='sent_back')tally.sentBack++;else if(isReopened(day))tally.reopened++;else if(day.status==='not_ready')tally.notReady++;else tally.levels[levelInfo(day.level)?.level||1]++;
 }
 tally.waiting=tally.sentBack+tally.reopened+tally.notReady+Object.values(tally.levels).reduce((total,count)=>total+count,0);
 return tally;
}
export function waitingWords(tally){
 if(!tally.windowDays)return 'no date of this month is in the approval window';
 const parts=APPROVAL_LEVELS.filter(one=>tally.levels[one.level]).map(one=>`${tally.levels[one.level]} at ${one.label}`);
 if(tally.reopened)parts.push(`${tally.reopened} reopened by OTP`);
 if(tally.sentBack)parts.push(`${tally.sentBack} sent back`);
 if(tally.notReady)parts.push(`${plural(tally.notReady,'day')} with a batch not closed`);
 if(tally.noBatch)parts.push(`${plural(tally.noBatch,'date')} with no batch, not marked "No work at site"`);
 return parts.join(', ')||'none';
}
// roster: {roster1,roster2,lockedAt,lockedBy,trail} of mis_final_roster_months, or nothing saved yet.
export function rosterWords(roster){
 if(roster?.lockedAt)return `locked for salary ${istTime(roster.lockedAt)}${roster.lockedBy?' · '+roster.lockedBy:''}`;
 const finals=roster?.roster1&&roster?.roster2?'Roster 1 + 2 final':roster?.roster1?'Roster 1 final':roster?.roster2?'Roster 2 final':'';
 const last=[...(roster?.trail||[])].reverse().find(entry=>entry?.action==='locked'||entry?.action==='unlocked');
 if(last?.action==='unlocked')return `unlocked ${istTime(last.at)}${finals?' · '+finals:''}`;
 return finals||'not final';
}
// A sheet saved from a roster that was unlocked since is out of date (shared/salary-approval.mjs): it is not "done".
export const sheetStale=(run,{site,month,liveLock})=>Boolean(staleRefusal({calcNo:run.calcNo,site,month,savedLock:run.rosterLockedAt,liveLock}));
export function salaryWords(runs,at){
 if(!runs?.length)return 'not saved';
 return runs.map(run=>`${run.calcNo} ${SCHEME_SHORT[run.scheme]||run.scheme} · ${sheetStale(run,at)?'out of date, to be saved again':run.stage}`).join('; ');
}
// master: {lines,missing,noBank} of salary.masterGlance for the site. "Not on master" is the Salary master screen's
// "missing": no line, or a line that cannot be used yet; "With scheme" is everybody else.
// tracker: the Salary Tracker's line of the site ({waitingWith}), or nothing when it was not read: the cell stays empty.
export function siteLine({site,siteKey,month,from,until,days=[],noBatch=[],roster=null,runs=[],master=null,tracker=null}){
 const tally=dayTally({month,from,until,days,noBatch}),people=master?.lines?.length||0,notOnMaster=master?.missing||0;
 return {site,siteKey,days:tally,daysLocked:tally.locked,daysWindow:tally.windowDays,daysWaiting:waitingWords(tally),
  roster:rosterWords(roster),rosterLocked:Boolean(roster?.lockedAt),salary:salaryWords(runs,{site,month,liveLock:roster?.lockedAt||null}),sheets:runs.length,
  people,withScheme:people-notOnMaster,notOnMaster,noBank:master?.noBank||0,waitingWith:String(tracker?.waitingWith||'')};
}
export function totalLine(lines){
 const sum=pick=>lines.reduce((total,line)=>total+pick(line),0),waiting=sum(line=>line.days.waiting),noBatch=sum(line=>line.days.noBatch),sheets=sum(line=>line.sheets),withSheets=lines.filter(line=>line.sheets).length;
 return {site:`All ${plural(lines.length,'site')}`,daysLocked:sum(line=>line.daysLocked),daysWindow:sum(line=>line.daysWindow),
  daysWaiting:[waiting?`${waiting} waiting`:'',noBatch?`${plural(noBatch,'date')} with no batch`:''].filter(Boolean).join(', ')||'none',
  roster:`${sum(line=>line.rosterLocked?1:0)} locked`,salary:sheets?`${plural(sheets,'sheet')}, ${plural(withSheets,'site')}`:'not saved',
  people:sum(line=>line.people),withScheme:sum(line=>line.withScheme),notOnMaster:sum(line=>line.notOnMaster),noBank:sum(line=>line.noBank),waitingWith:''};
}
// Step 2 · Days of a site: one box per date of the month.
// Owner, 3 Dec 2026 ("give me drill down option till the end and give me all the details step wise"): a date no longer
// reads only "Locked". Each box also says how many batches it has and their shifts, when and by whom it was locked,
// whether the attendance register counts it (registerDays: the "siteKey|date" keys the register holds, or null when
// not read) and what was done differently on it (shared/payroll-exceptions.mjs). opens: the date has a history to open.
export function dayBoxes({month,from,until,days=[],noBatch=[],registerDays=null}){
 const byDate=new Map(days.map(day=>[day.date,day])),missing=new Set(noBatch.map(one=>one.date));
 const bare={batches:0,shifts:[],lockedAt:null,lockedBy:'',counted:'',countedLabel:'',different:'',opens:false};
 return monthDates(month).map(date=>{
  const day=byDate.get(date),noWork=day?.noWork?' · No work at site':'';
  if(date<from||date>until)return {date,state:'outside',label:'Outside the approval window',...bare};
  if(!day)return missing.has(date)?{date,state:'no_batch',label:'No batch, not marked "No work at site"',...bare}:{date,state:'none',label:'Not due yet',...bare};
  const {counted,label:countedLabel}=countedWords({noWork:Boolean(day.noWork),open:Number(day.open)||0,batches:Number(day.batches)||0,inRegister:registerDays?registerDays.has(day.siteKey+'|'+date):null});
  const more={batches:Number(day.batches)||0,shifts:[...(day.shifts||[])].filter(Boolean).sort(),lockedAt:isLocked(day)?day.lockedAt||null:null,lockedBy:isLocked(day)?lockedBy(day.trail):'',counted,countedLabel,different:doneDifferently(day.trail),opens:true};
  if(isLocked(day))return {date,state:'locked',label:'Locked'+noWork,...more};
  if(day.status==='sent_back')return {date,state:'sent_back',label:'Sent back'+noWork,...more};
  // Reopened by OTP: at no level, so the line names no level and nobody who can approve it.
  if(isReopened(day))return {date,state:'reopened',label:'Reopened by OTP · for a correction at the site'+noWork,...more};
  if(day.status==='not_ready')return {date,state:'not_ready',label:day.open?`${plural(day.open,'batch','batches')} open`:'Batch reopened',...more};
  const level=levelInfo(day.level)||APPROVAL_LEVELS[0];
  return {date,state:'waiting',level:level.level,label:`With ${level.label}${noWork}`,...more};
 });
}
// The levels that hold days of the site, each with its approvers' logins (names are put in by the server). A day
// reopened by OTP is held by no level.
export function dayHolders({month,days=[]}){
 return APPROVAL_LEVELS.map(one=>{
  const held=days.filter(day=>String(day.date).startsWith(month)&&!isLocked(day)&&!isReopened(day)&&!['sent_back','not_ready'].includes(day.status)&&(levelInfo(day.level)?.level||1)===one.level);
  return {level:one.level,label:one.label,days:held.length,logins:[...new Set(held.flatMap(day=>day.approvers?.[one.level]||[]))]};
 }).filter(one=>one.days);
}

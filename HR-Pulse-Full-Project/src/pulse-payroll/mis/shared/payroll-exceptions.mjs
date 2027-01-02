// Payroll Dashboard: the history of a day in words, and Sr 3 · Exceptions, site-wise (owner, 3 Dec 2026: "give me
// drill down option till the end and give me all the details step wise and also give me a note serial no wise where
// are we making some exceptions"; asked which exceptions, he chose both: the live list and the written note).
// Pure: the saved trails and rows in, the lines out. Nothing of payroll is decided here: every line repeats what
// another screen already kept (who, when, why). No amount and no bank detail is ever read into a line.
import {LOCKED_LEVEL,levelInfo,istTime} from './attendance-approval.mjs';
import {TRAIL} from './salary-approval.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {OT_PAID} from './ot-switch.mjs';

// The kinds of exception, each with the payroll Sr it belongs to (the Salary Tracker's Sr 1 to 13).
export const EXCEPTION_KINDS=Object.freeze({1:{payrollSr:'1'},2:{payrollSr:'1'},3:{payrollSr:'1'},4:{payrollSr:'1'},5:{payrollSr:'1'},6:{payrollSr:'2'},7:{payrollSr:'2'},
 8:{payrollSr:'3'},9:{payrollSr:'3'},10:{payrollSr:'7'},11:{payrollSr:'4, 9, 10'},12:{payrollSr:'4'},13:{payrollSr:'9, 10'},14:{payrollSr:'9, 10, 12'},15:{payrollSr:'1'}});
// The columns of Sr 3 · Step 1, in order. Every kind is in exactly one, so the columns add up to "All".
export const EXCEPTION_GROUPS=Object.freeze([
 {key:'noWork',label:'No work at site',kinds:[1]},
 {key:'reopened',label:'Reopened by OTP',kinds:[2]},
 {key:'sentBack',label:'Sent back or taken back',kinds:[3]},
 {key:'batches',label:'Batches changed after approval',kinds:[4]},
 {key:'notCounted',label:'Locked, not counted',kinds:[15]},
 {key:'hrPulse',label:'Changed from HR Pulse',kinds:[5]},
 {key:'punchOt',label:'Punch and OT decided by HR',kinds:[6,7]},
 {key:'roster',label:'Roster taken back or unlocked',kinds:[8,9]},
 {key:'sheets',label:'Sheets saved again, sent back, reopened',kinds:[10,11,12]},
 {key:'holds',label:'Holds put and taken off',kinds:[13,14]},
]);
export const groupOfKind=kind=>EXCEPTION_GROUPS.find(group=>group.kinds.includes(Number(kind)))?.key||'';

const text=value=>String(value??'').replace(/\s+/g,' ').trim();
const times=(count,once)=>count===1?once+' once':`${once} ${count} times`;
// A batch reopened or changed keeps no name in the day's trail (shared/attendance-approval.mjs reconcileDay).
export const NAME_NOT_KEPT='at the site (name not kept)';
const DAY_WHAT=Object.freeze({approved:'Approved',sent_back:'Sent back',taken_back:'Taken back as it is',unlocked:'Reopened with an OTP',
 batch_reopened:'Batch reopened or added at the site',batches_changed:'Batches changed: the day starts again at Site HR',no_work_marked:'Marked "No work at site"'});
const SITE_ACTIONS=new Set(['batch_reopened','batches_changed']);
const levelLabel=level=>Number(level)>=LOCKED_LEVEL?'Locked day':levelInfo(level)?.label||'';

// Step 3 · Approvals: one line per thing done to the day, oldest first, as the trail keeps it.
export function dayTrailLines(trail){
 return (Array.isArray(trail)?trail:[]).filter(entry=>entry&&entry.action).map(entry=>({level:levelLabel(entry.level),what:DAY_WHAT[entry.action]||text(entry.action),
  by:SITE_ACTIONS.has(entry.action)?NAME_NOT_KEPT:text(entry.name||entry.by),at:entry.at||null,from:text(entry.source),reason:text(entry.reason)}));
}
// The name on the day's last Directors approval.
export function lockedBy(trail){
 const last=[...(Array.isArray(trail)?trail:[])].reverse().find(entry=>entry?.action==='approved'&&Number(entry.level)===4);
 return text(last?.name||last?.by);
}

// The exceptions a day's own trail holds.
//  - "No work at site", a reopening with an OTP, a send-back and a taking back are one line each.
//  - The site's correction after a reopening or a send-back (the trail keeps it as batch_reopened and batches_changed
//    until the next approval) is part of that line, not a line of its own: one reopened date is one exception.
//  - A batch change with no reopening and no send-back before it counts only when the day had already been approved by
//    somebody (kind 4). Before Site HR's approval it is the site's ordinary work: a site closes Shift A, then makes
//    Shift B, and the trail records that too. It stays in the day's history (dayTrailLines), never in the exceptions.
export function dayExceptions({siteKey='',date='',trail=[]}){
 const lines=[];let open=null,own=null;
 const line=(kind,entry,what,more={})=>{const made={siteKey,kind,date,payrollSr:EXCEPTION_KINDS[kind].payrollSr,what,employee:'',by:text(entry.name||entry.by),at:entry.at||null,reason:text(entry.reason),opensDay:true,...more};lines.push(made);return made;};
 for(const entry of Array.isArray(trail)?trail:[]){
  if(!entry)continue;
  if(entry.action==='no_work_marked'){line(1,entry,'Locked as "No work at site" (no batch)');open=own=null;}
  else if(entry.action==='unlocked'){open=line(2,entry,`Day reopened with an ${text(entry.source)||'OTP'}`);own=null;}
  else if(entry.action==='sent_back'){open=line(3,entry,`Day sent back by ${levelLabel(entry.level)||'Site HR'}`);own=null;}
  else if(entry.action==='taken_back'){line(3,entry,'Day taken back as it is');open=own=null;}
  else if(entry.action==='approved'){open=own=null;}
  else if(entry.action==='batch_reopened'){
   if(open){open.reopenedAt??=entry.at||null;}
   else if(Number(entry.level)>1)own=line(4,entry,'',{by:NAME_NOT_KEPT,reopenedAt:entry.at||null});
  }else if(entry.action==='batches_changed'){
   if(open)open.closedAt=entry.at||null;
   else if(own){own.closedAt=entry.at||null;own=null;}
   else if(Number(entry.level)>1)line(4,entry,'',{by:NAME_NOT_KEPT,closedAt:entry.at||null});
  }
 }
 return lines.map(({reopenedAt,closedAt,...made})=>{
  const then=reopenedAt&&closedAt?`the batch was reopened ${istTime(reopenedAt)} and closed again ${istTime(closedAt)}`:reopenedAt?`the batch was reopened ${istTime(reopenedAt)}, not closed again yet`:closedAt?`the batches were changed ${istTime(closedAt)}`:'';
  if(made.kind===4)return {...made,what:'Batches changed after approval, with no OTP and no send-back: '+(then||'the batches were changed')};
  return then?{...made,what:`${made.what} · then ${then}`}:made;
 });
}
// Step 2 · Days, "Done differently": what the day's trail holds besides straight approvals; empty when it went straight.
export function doneDifferently(trail){
 const kinds=dayExceptions({trail}),count=(kind,pick=()=>true)=>kinds.filter(one=>one.kind===kind&&pick(one)).length,parts=[];
 if(count(1))parts.push('No work at site');
 if(count(2))parts.push(times(count(2),'Reopened by OTP'));
 const back=count(3,one=>one.what.startsWith('Day sent back')),taken=count(3,one=>one.what.startsWith('Day taken back'));
 if(back)parts.push(times(back,'Sent back'));
 if(taken)parts.push('Taken back as it is');
 if(count(4))parts.push('Batches changed after approval');
 return parts.join(' · ');
}
// Step 2 · Days, "Counted in attendance". inRegister: whether the attendance register holds the site's date (its own
// rule, lockedSiteDays in server/rules/manpower-report.mjs: every batch closed and the closed shifts make the whole
// day); null when that was not read. The approval levels ask only that every batch is closed, so a locked date can
// still be left out of the register.
export function countedWords({noWork=false,open=0,batches=0,inRegister=null}){
 if(noWork)return {counted:'no-work',label:'No work at site'};
 if(!batches||inRegister===null)return {counted:'',label:''};
 if(inRegister)return {counted:'yes',label:'Yes'};
 return open?{counted:'no-open',label:'No: a batch is open'}:{counted:'no-shifts',label:'No: its shifts do not make the whole day'};
}

const HR_MARK=Object.freeze({present:'Marked present from HR Pulse with OTP (no card)',absent:'Marked absent from HR Pulse with OTP (the card stays)',card:'Set back to what the card says, from HR Pulse with OTP',
 times:'Duty times corrected from HR Pulse with OTP','card-times':'Duty times set back to the card\'s, from HR Pulse with OTP'});
// A change made on Site Sheet vs Trip Card with the OTP of Mohit Chadda / Manish Chadda (owner, 6 Dec 2026) is kept in the
// same table; its reason starts with the screen's name (shared/site-sheet-otp-change.mjs SHEET_CHANGE_SOURCE).
const SHEET_SOURCE='Site Sheet vs Trip Card: ';
const SHEET_MARK=Object.freeze({present:'Made present on Site Sheet vs Trip Card with the Director OTP (no card)',absent:'Made absent on Site Sheet vs Trip Card with the Director OTP (the card stays)',card:'Set back to what the card says, on Site Sheet vs Trip Card with the Director OTP'});
const hrMarkWords=row=>(text(row.reason).startsWith(SHEET_SOURCE)?SHEET_MARK[row.mark]:'')||HR_MARK[row.mark]||'Attendance changed from HR Pulse with OTP';
const PUNCH_DECISION=Object.freeze({P:'Present',HD:'Half day',A:'Absent'});
const SALARY_KIND=Object.freeze({'sent-back':11,reopened:12,'re-run-reopened':12,held:13,'auto-held':13,'hold-removed':14,released:14,'ledger-released':14});
export const SALARY_EXCEPTION_ACTIONS=Object.freeze(Object.keys(SALARY_KIND));
const person=(id,name)=>[text(id),text(name)].filter(Boolean).join(' ');
const isLocked=day=>day.status==='locked'||Number(day.level)>=LOCKED_LEVEL;
const ms=value=>{const at=value?new Date(value).getTime():NaN;return Number.isFinite(at)?at:Infinity;};

// Every exception of one month at every site, oldest first. The rows are the saved ones, by their column names in
// camel case (server/routes/payroll-dashboard.mjs reads them); a row of another month is the caller's to leave out.
//  days: [{siteKey,date,level,status,trail,lockedAt}] of mis_attendance_days;  noWorkLive: Set "siteKey|date" of live marks;
//  registerDays: Set "siteKey|date" the attendance register holds, or null when not read (then no kind 15);
//  hrChanges: [{siteKey,date,shift,employeeId,employeeName,mark,reason,by,at,start,end}] the OTP made (status used);
//  punches: [{siteKey,date,employeeNumber,employeeName,decision,reason,by,at}];  staffOt: [{siteKey,employeeNumber,employeeName,otDays,reason,by,at}];
//  rosters: [{siteKey,trail}];  replacedRuns: [{siteKey,calcNo,schemeLabel,replacedAt,replacedBy}];
//  salaryTrail: [{siteKey,calcNo,action,by,at,employeeNumber,employeeName,remark}].
export function monthExceptions({days=[],noWorkLive=new Set(),registerDays=null,hrChanges=[],punches=[],staffOt=[],rosters=[],replacedRuns=[],salaryTrail=[]}={}){
 const lines=[],add=(kind,row,what,more={})=>lines.push({siteKey:row.siteKey,kind,date:row.date||null,payrollSr:EXCEPTION_KINDS[kind].payrollSr,what,employee:'',by:text(row.by),at:row.at||null,reason:text(row.reason),opensDay:false,...more});
 for(const day of days){
  lines.push(...dayExceptions({siteKey:day.siteKey,date:day.date,trail:day.trail}));
  if(registerDays&&isLocked(day)&&!noWorkLive.has(day.siteKey+'|'+day.date)&&!registerDays.has(day.siteKey+'|'+day.date))
   add(15,{siteKey:day.siteKey,date:day.date,by:lockedBy(day.trail),at:day.lockedAt||null},'Locked by the Directors but not counted in attendance: its shifts do not make the whole day',{opensDay:true});
 }
 for(const row of hrChanges)add(5,row,hrMarkWords(row)+(row.shift?' · '+text(row.shift):'')+(row.mark==='times'&&(row.start||row.end)?` · ${text(row.start)} to ${text(row.end)}`:''),{employee:person(row.employeeId,row.employeeName),opensDay:true});
 for(const row of punches)add(6,row,'Single punch decided by HR: '+(PUNCH_DECISION[row.decision]||text(row.decision)),{employee:person(row.employeeNumber,row.employeeName)});
 for(const row of staffOt)add(7,row,`OT days of other staff entered by HR: ${Number(row.otDays)||0}`,{employee:person(row.employeeNumber,row.employeeName)});
 for(const roster of rosters)for(const entry of Array.isArray(roster.trail)?roster.trail:[]){
  const taken=/^roster([12])-taken-back$/.exec(entry?.action||''),row={siteKey:roster.siteKey,by:entry?.name||entry?.by,at:entry?.at,reason:entry?.reason};
  if(taken)add(8,row,taken[1]==='1'?'Roster 1 (drivers and operators): final mark taken back':'Roster 2 (other staff): final mark taken back');
  else if(entry?.action==='unlocked')add(9,row,'Roster unlocked with a Director\'s OTP');
 }
 for(const row of replacedRuns){
  const deleted=/^deleted by\s*/i.test(text(row.replacedBy)),sheet=`Salary sheet ${text(row.calcNo)}${row.schemeLabel?' ('+text(row.schemeLabel)+')':''}`;
  add(10,{siteKey:row.siteKey,by:text(row.replacedBy).replace(/^deleted by\s*/i,''),at:row.replacedAt},sheet+(deleted?' deleted':' saved again'));
 }
 for(const row of salaryTrail){
  const kind=SALARY_KIND[row.action];
  if(kind)add(kind,{siteKey:row.siteKey,by:row.by,at:row.at,reason:row.remark},`${TRAIL[row.action]||text(row.action)} · ${text(row.calcNo)}`,{employee:person(row.employeeNumber,row.employeeName)});
 }
 return lines.sort((a,b)=>ms(a.at)-ms(b.at)||a.kind-b.kind||String(a.date||'').localeCompare(String(b.date||'')));
}
// The figures of one site's line: the number of lines Sr 3 · Step 2 opens for each column, and for all.
export function exceptionCounts(lines){
 const counts=Object.fromEntries(EXCEPTION_GROUPS.map(group=>[group.key,0]));
 for(const one of lines||[]){const key=groupOfKind(one.kind);if(key)counts[key]++;}
 return {...counts,all:Object.values(counts).reduce((total,count)=>total+count,0)};
}
export function exceptionTotal(siteLines){
 const sum=key=>(siteLines||[]).reduce((total,line)=>total+(Number(line.counts?.[key])||0),0);
 return {site:`All ${siteLines.length} ${siteLines.length===1?'site':'sites'}`,siteKey:'*',total:true,counts:Object.fromEntries([...EXCEPTION_GROUPS.map(group=>group.key),'all'].map(key=>[key,sum(key)]))};
}

const shortDate=date=>date?String(date).slice(8,10)+'-'+String(date).slice(5,7)+'-'+String(date).slice(2,4):'';
// Step 3 · Approvals, above the table: what the day holds, in words. batches: [{shift,closed,closedAt,createdBy}];
// summary: the Attendance approval screen's count of the day (daySummary), or none; marks: every "No work at site" mark
// the date ever had, [{reason,by,at,removedAt,removedBy,removedReason}]; stands: where the date stands (Step 2's words).
export function dayWords({stands='',batches=[],summary=null,marks=[]}={}){
 const words=[];
 if(batches.length)words.push('Batches: '+batches.map(batch=>`${text(batch.shift)||'Shift not named'} (${batch.closed?'closed'+(batch.closedAt?' '+istTime(batch.closedAt):''):'open'}${batch.createdBy?', made by '+text(batch.createdBy):''})`).join('; ')+'.');
 // A date with no batch has no card: its count is not said (a "No work at site" date would read "Cards: 0").
 if(summary&&batches.length)words.push(`Cards: ${Number(summary.cards)||0} (VLB ${Number(summary.vlb)||0}, ELB ${Number(summary.elb)||0}, LMV ${Number(summary.lmv)||0}) · duties present ${Number(summary.present)||0} · people ${Number(summary.people)||0} · VTC Training ${Number(summary.training)||0} · On Duty (OD) ${Number(summary.od)||0}.`);
 for(const mark of marks)words.push(`Marked "No work at site" by ${text(mark.by)||'Site HR'} ${istTime(mark.at)}: "${text(mark.reason)}".`+(mark.removedAt?` The mark was taken off ${istTime(mark.removedAt)}${mark.removedBy?' ('+text(mark.removedBy)+')':''}${mark.removedReason?': "'+text(mark.removedReason)+'"':''}.`:''));
 if(!words.length)words.push(stands?`${stands}: nothing is kept for this date yet.`:'Nothing is kept for this date.');
 return words;
}

const ENTERED=Object.freeze({scanned:'Scanned',manual:'Manual','scanned+manual':'Scanned + manual','zero-trip':'No card'});
const cardNumbers=value=>text(value).split(';').map(text).filter(Boolean);
// Step 4 · People on duty: the attendance register's own answer for one site and date, one line per duty.
//  - a duty line (otDuties) and a presence line the duties do not hold (attendanceEquipment: a zero-trip entry, VTC
//    Training, On Duty, the second operator of a card) are counted, as the register counts them;
//  - a card the register left out, or counted only by the biometric punch, is listed after them with the register's own
//    reason (its review lines, "exceptions"), not counted.
// Nothing is judged here. open: what Step 5 asks for (the person, or the card when no person was counted for it).
export function dutyLines(answer,{siteKey,date}){
 const here=row=>row&&row.date===date&&(row.siteKey||canonicalSiteName(row.site))===siteKey,lines=[],held=new Set(),onCard=new Set();
 const person=row=>text(row.employeeKey||row.employeeId||row.caliberCode)+'|'+text(row.shift);
 for(const duty of (answer?.otDuties||[]).filter(here)){
  const books=cardNumbers(duty.books);books.forEach(book=>held.add(book));onCard.add(person(duty));
  lines.push({key:'d|'+duty.id,open:text(duty.employeeKey||duty.employeeId),employeeKey:text(duty.employeeKey),employeeId:text(duty.employeeId||duty.caliberCode),employeeName:text(duty.employeeName),shift:text(duty.shift),
   cameFrom:(text(duty.logBook)||'Trip')+' card',machine:[text(duty.doors),text(duty.makeModel)].filter(Boolean).join(' · '),trips:duty.trips??null,hours:duty.hours??null,entered:ENTERED[duty.source]||text(duty.source),batch:text(duty.batches),
   note:duty.flag&&duty.flag!=='normal'?text(duty.flagLabel):'',counted:true,books});
 }
 // The register's presence lines hold every counted duty, the card duties too (one line per machine). A person and
 // shift already listed from the card is not listed again: only presence without a duty line is added (0 trips,
 // VTC Training, On Duty), as the Final Attendance Roster reads the two lists (driverDay in shared/final-roster.mjs).
 for(const row of (answer?.attendanceEquipment||[]).filter(here)){
  if(onCard.has(person(row)))continue;
  const label=text(row.flagLabel).replace(/^[A-Z]+ — /,''),bookCodes=(Array.isArray(row.logBooks)?row.logBooks:[]).map(text).filter(Boolean),card=bookCodes.length>0;
  const what=label==='Present with 0 trips'?'Present — 0 trips':label&&label!=='Normal duty'?label:text(row.status)||'Present';
  lines.push({key:['p',row.id||lines.length,row.employeeKey,row.shift,row.doors].join('|'),open:text(row.employeeKey||row.employeeId),employeeKey:text(row.employeeKey),employeeId:text(row.employeeId||row.caliberCode),employeeName:text(row.employeeName),shift:text(row.shift),
   cameFrom:card?bookCodes.join(' + ')+' card'+(what==='Present — 0 trips'?' · 0 trips':''):what,machine:[text(row.doors),text(row.makeModel)].filter(Boolean).join(' · '),trips:row.trips??null,hours:null,
   entered:card?ENTERED[row.source]||text(row.source):'Manual',batch:text(row.batches),note:card&&row.trips==null?'On the card of this machine with another operator':'',counted:true,books:[],
   onCard:card,doors:text(row.doors).split(';').map(text).filter(Boolean)});
 }
 const left=new Map(),punched=new Map();
 for(const row of (answer?.exceptions||[]).filter(here)){
  const book=text(row.book),reason=text(row.reason);
  if(!book||!reason)continue;
  if(held.has(book)){
   if(/^Counted by bio-punch/.test(reason))punched.set(book,[...new Set([...(punched.get(book)||[]),reason])]);
   if(!/^Attendance not counted/.test(reason))continue;
  }
  const made=left.get(book)||{key:'x|'+book,open:'card:'+book,employeeKey:'',employeeId:text(row.employeeId),employeeName:text(row.employeeName),shift:text(row.shift),cameFrom:'Card '+book,machine:text(row.door),trips:null,hours:null,entered:'',
   batch:text(row.batches),reasons:[],counted:false,books:[book]};
  if(!made.reasons.includes(reason))made.reasons.push(reason);
  left.set(book,made);
 }
 for(const line of lines){const said=[...new Set(line.books.flatMap(book=>punched.get(book)||[]))];if(said.length)line.note=[line.note,...said].filter(Boolean).join(' · ');}
 for(const {reasons,...made} of left.values())lines.push({...made,note:'Not counted: '+reasons.join(' · ')});
 return lines;
}
// The register's review lines of one date and site, by card number.
export function cardReviews(answer,{siteKey,date}){
 const of=new Map();
 for(const row of answer?.exceptions||[]){
  if(!row||row.date!==date||(row.siteKey||canonicalSiteName(row.site))!==siteKey)continue;
  const book=text(row.book),reason=text(row.reason);
  if(book&&reason)of.set(book,[...new Set([...(of.get(book)||[]),reason])]);
 }
 return of;
}
const BOOK=Object.freeze({vehicle:'VLB',equipment:'ELB',lmv:'LMV',dlb:'DLB'});
const figure=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
// Step 5 · Cards of one person on one date: each saved card behind the duties (lines of dutyLines), as it is saved, and
// the duties that have no card (a zero-trip entry, VTC Training, On Duty). saved: the rows of mis_log_books
// ({book_no,book_type,data,created_by,created_at,updated_at,revision}); reviews: cardReviews.
export function cardLines({duties=[],saved=[],reviews=new Map()}={}){
 const numbers=[...new Set(duties.flatMap(line=>line.books||[]))],byNumber=new Map(saved.map(row=>[text(row.book_no),row])),batchOf=new Map(duties.flatMap(line=>(line.books||[]).map(book=>[book,line.batch])));
 const cards=numbers.map(number=>{
  const row=byNumber.get(number),data=row?.data||{},review=(reviews.get(number)||[]).join(' · ');
  if(!row)return {cardNo:number,book:'',shift:'',machine:'',openingHmr:null,closingHmr:null,openingKmr:null,closingKmr:null,trips:null,entered:'',savedBy:'',savedAt:null,changedAt:null,revision:null,batch:text(batchOf.get(number)),review:review||'This card is not among the saved cards of this date any more.'};
  return {cardNo:number,book:BOOK[row.book_type]||text(row.book_type),shift:text(data.manualShift||data.shift||data.shiftPeriod),machine:text(data.door||data.rigNo),openingHmr:figure(data.openingHmr??data.machineOpening),closingHmr:figure(data.closingHmr??data.machineClosing),
   openingKmr:figure(data.openingKmr),closingKmr:figure(data.closingKmr),trips:figure(data.completedTrips??data.totalTrips),entered:data.scanCardId?'Scanned':'Manual',savedBy:text(row.created_by),savedAt:row.created_at||null,
   changedAt:Number(row.revision)>1?row.updated_at||null:null,revision:Number(row.revision)||1,batch:text(batchOf.get(number)),review};
 });
 const entries=duties.filter(line=>!(line.books||[]).length).map(line=>({what:line.cameFrom,shift:line.shift,machine:line.machine,note:line.note||''}));
 return {cards,entries};
}

// The standing exceptions that are not events, said above Sr 3 · Step 1. The full list, payroll Sr 1 to 13 wise, is the
// written note given to the owner on 3 Dec 2026 ("Payroll: where the rules run differently").
export function standingExceptions({month,from,until}){
 const [year,index]=String(month).split('-').map(Number),last=new Date(Date.UTC(year,index,0)).getUTCDate(),first=`${month}-01`,end=`${month}-${String(last).padStart(2,'0')}`,notes=[];
 const open=from<=end&&until>=first;
 if(!open)notes.push('No date of this month is in the attendance approval open at present.');
 else if(from>first||until<end)notes.push(`Days are approved for ${shortDate(from>first?from:first)} to ${shortDate(until<end?until:end)} only. The other dates of the month are in no count, and salary still divides by the month's ${last} days.`);
 if(!OT_PAID)notes.push('OT is not calculated at present: everybody has 0 OT days.');
 return notes;
}


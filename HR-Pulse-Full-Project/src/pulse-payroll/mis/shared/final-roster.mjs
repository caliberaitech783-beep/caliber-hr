// Final Attendance Roster, for salary (owner, 28 Nov 2026, from his "Final Attendance Roster" note and the payroll steps
// 1 to 3): "we have 2 categories to go for roaster finalisation, 1 no is trip card attendance and 2nd is non trip card
// which is through biometric". One line per employee, one mark per day, for a site and a month:
//   Roster 1 · drivers and operators: trip cards (VLB, ELB, LMV) of the days the Directors locked (attendance approval).
//   Roster 2 · other staff: the biometric punches, which are final for them.
//   Common: the Public Holiday calendar and the OD Master.
// His rulings of 28 Nov 2026, each kept here as a rule:
//   - "present days only": payable days = P + PH-W + PH-P + OD + half of HD (PH-P from 3 Dec 2026, creditHolidays). Nothing else is paid, except the paid leave of
//     other staff he added the same day (Leave Master, shared/leave-master.mjs): a paid leave day (L) is a payable day.
//   - "Weekly off is not applicable in our organization": there is no weekly-off mark; every day is a working day.
//   - "vtc not to be counted": a VTC day showed as VTC and was not paid. Replaced on 1 Dec 2026 (owner: "put the VTC user
//     to OD", Roster: VTC days as OD, paid): a VTC training day is OD, paid like any day on duty. VTC stays in MARKS only
//     for rosters saved before.
//   - a single punch "can edited from absent to present, but maintain a user wise report who has sanctioned": it is MP
//     (not paid) until HR decides it, and every decision is kept with who, when and why.
//   - "not ot hrs, it is ot days", and "no OT shall be provided if the trip card trips are 0 for the VLB. For ELB, if
//     there are no hours, then it should not allow OT working. That is very mandate."
//   - a locked roster is unlocked only by a Director, with an OTP.
// The hours of a full day for staff are a sample HR may change (STAFF_RULES).
// From HR Pulse after its final approval (owner, 1 Dec 2026, caliber-hr server/mis-leave-od.mjs), besides leave and OD:
//   - VTC: an OD request of duty type VTC training. The day is OD (paid), for drivers and other staff alike; a day
//     worked stays P.
//   - Gate pass: only a Personal pass is cut (owner, 1 Dec 2026: "only cut personal gate passes"); Official duty and
//     Medical passes are written on the day, never cut. HR Pulse's Attendance Policy rule: up to gatePassRule.freeMinutes
//     of Personal pass in a day is free; above it the FULL time out is cut at a day ÷ hoursPerDay per hour, from the payable share of a worked day (P, HD, PH-W). The cut is
//     written on the day and taken from the person's payable days (gatePassCut).
// This file holds the pure rules; server/routes/final-roster.mjs holds the tables and routes; src/final-roster.jsx the screen.
import {idLabel} from './trial-id.mjs';
import {employeeNumber} from './hr-employee-master.mjs';
import {retiredEmployeeId} from './dummy-employee-ids.mjs';
import {isDriverOrOperator} from './trip-biometric-check.mjs';
import {scopeCovers,ALL_SITES} from './attendance-approval.mjs';
import {monthRange,daysBetween} from './attendance-masters.mjs';
import {TRAINING_FLAG,OD_FLAG} from './vtc-training.mjs';
import {REGION_DATA} from './region-scope.mjs';
import {leaveAccount,plBalanceAccount} from './leave-master.mjs';
import {separateDuties} from './duty-overlap.mjs';
import {OT_PAID,STAFF_OT_PAID} from './ot-switch.mjs';
import {correctedDay} from './roster-correction.mjs';
import {editedOtDay} from './roster-ot-edit.mjs';
import {decidedDay,decisionStands} from './roster-sheet-decision.mjs';
import {joiningOf,latestJoinings,earlierJoined,JOINED_FROM} from './joining-date.mjs';
export {OT_PAID,STAFF_OT_PAID};

export const ROSTER_FIRST_MONTH='2026-11';
// A full punch (In and Out) of this many hours or more is a present day; a shorter one is a half day.
export const STAFF_RULES=Object.freeze({fullDayHours:8});
export const REASON_MIN=10;
export const SANCTION_DECISIONS=Object.freeze(['P','HD','A']);
export const STAFF_OT_MAX_DAYS=31;
export const DRIVER='driver',STAFF='staff';
export const CATEGORY_LABEL={[DRIVER]:'Driver / Operator',[STAFF]:'Other staff'};

// Every mark of the roster, in the order the columns are drawn. paid: the share of a day that is paid. show: the code
// shown on the screen and in the exports when it is not the mark itself (owner, 1 Dec 2026: "if PL means paid, if L not
// paid"): paid leave shows PL, leave without pay shows L. The marks themselves (L, LWP) are unchanged in saved rosters
// and salary lines.
export const MARKS=Object.freeze([
 {mark:'P',label:'Present',paid:1},
 {mark:'PH-W',label:'Public Holiday worked',paid:1},
 {mark:'PH-P',label:'Public Holiday paid: present the day before or after',paid:1},
 {mark:'OD',label:'On Duty (OD, approved in HR Pulse)',paid:1},
 {mark:'L',show:'PL',label:'PL: paid leave (approved in HR Pulse)',paid:1},
 {mark:'HD',label:'Half day',paid:0.5},
 {mark:'PH',label:'Public Holiday, not worked',paid:0},
 {mark:'VTC',label:'VTC Training (rosters saved before 1 Dec 2026, not paid)',paid:0},
 {mark:'LWP',show:'L',label:'L: leave not paid (waiting for approval, an unpaid type, or beyond the Leave Master rule)',paid:0},
 {mark:'A',label:'Absent',paid:0},
 {mark:'MP',label:'Miss punch (HR to decide)',paid:0,open:true},
 {mark:'?',label:'Day not locked by the Directors yet',paid:0,open:true},
]);
const MARK=new Map(MARKS.map(m=>[m.mark,m]));
export const markInfo=mark=>MARK.get(mark)||null;
/** The code shown for a mark: PL for paid leave (L), L for leave without pay (LWP), else the mark. */
export const showMark=mark=>MARK.get(mark)?.show||mark||'';
export const paidShare=mark=>MARK.get(mark)?.paid||0;
export const isOpenMark=mark=>Boolean(MARK.get(mark)?.open);

const text=value=>String(value??'').trim();
const round2=n=>Math.round(n*100)/100;
export const validMonth=month=>Boolean(monthRange(month))&&String(month)>=ROSTER_FIRST_MONTH;
// Testing (30 Nov 2026, asked for Majri OC: "we need the month closer to 20th of this month and active it for lock the
// salary roaster"): trip cards were approved only for 1 to 20 Nov 2026 (the attendance approval window), so the roster of
// November 2026 closes on 20 Nov: it holds 1 to 20 Nov, its month has ended from 21 Nov, and Roster 1, Roster 2 and Lock
// for salary open on those 20 days. Salary keeps the calendar month's days (shared/salary-calc.mjs).
// Ended 3 Dec 2026 (owner: the November muster is the whole month, 1 to 30 Nov): no month closes early by default.
// The Azure setting FINAL_ROSTER_CLOSE_ON=YYYY-MM-DD closes that date's month on that date; =off gives every month whole.
export const ROSTER_CLOSE_DEFAULT='';
export function rosterCloseDay(env=process.env){
 const value=String(env?.FINAL_ROSTER_CLOSE_ON??'').trim();
 if(value.toLowerCase()==='off')return '';
 return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:ROSTER_CLOSE_DEFAULT;
}
// The days a month's roster holds: the calendar month, or up to the close day when it falls inside the month.
export function rosterRange(month,env=process.env){
 const range=monthRange(month);if(!range)return null;
 const close=rosterCloseDay(env);
 return close&&range.from<=close&&close<range.to?{...range,to:close,closesOn:close}:range;
}
export const monthDays=(month,env=process.env)=>{const range=rosterRange(month,env);return range?daysBetween(range.from,range.to):[];};
export const monthLabel=month=>{const range=monthRange(month);return range?new Date(range.from+'T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}):text(month);};
// The month has ended once today (India) is after its last day (the close day, when the roster closes early).
export const monthEnded=(month,today,env=process.env)=>{const range=rosterRange(month,env);return Boolean(range&&today>range.to);};
export const lineNumber=line=>employeeNumber(line?.caliberCode)||employeeNumber(line?.employeeId)||employeeNumber(line?.number);
export const employeeIdOf=number=>idLabel('CMPL',number);

// ---- Public Holiday calendar: a date and a name for one site, a region (WCL / NCL) or all sites ----
export function checkHoliday(body={}){
 const date=text(body.date),name=text(body.name).replace(/\s+/g,' ').slice(0,120),raw=text(body.scope);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)return {error:'Select the date of the holiday.'};
 if(date.slice(0,7)<ROSTER_FIRST_MONTH)return {error:'Holidays are kept from November 2026.'};
 if(name.length<3)return {error:'Write the name of the holiday.'};
 const region=REGION_DATA.find(r=>r.code.toLowerCase()===raw.toLowerCase());
 const site=REGION_DATA.flatMap(r=>r.sites).find(s=>scopeCovers(s,raw));
 const scope=raw===ALL_SITES?ALL_SITES:region?region.code:site||'';
 if(!scope)return {error:'Choose All sites, a region or a site for the holiday.'};
 return {date,name,scope,wide:scope===ALL_SITES||Boolean(region)};
}
// holidays: [{date,name,scope}] → the holiday of this site on this date, or null. A site's own entry is read first.
export function holidayOn(holidays,site,date){
 const list=(holidays||[]).filter(h=>h.date===date&&scopeCovers(h.scope,site));
 return list.find(h=>h.scope!==ALL_SITES&&!REGION_DATA.some(r=>r.code===h.scope))||list.find(h=>h.scope!==ALL_SITES)||list[0]||null;
}

// ---- Roster 1 · driver / operator ----
// A duty line of the attendance read (one person, site, date and shift): does it show work?
// "no OT shall be provided if the trip card trips are 0 for the VLB. For ELB, if there are no hours, then it should not
// allow OT working." A duty with a VLB card needs trips; a duty of ELB or LMV cards only needs working hours.
export function dutyShowsWork(duty){
 const books=Array.isArray(duty?.logBooks)?duty.logBooks:text(duty?.logBook).split('+').map(text).filter(Boolean);
 if(books.includes('VLB'))return Number(duty?.trips)>0;
 return Number(duty?.hours)>0;
}
// A 12-hour Day / Night card (or a 12 Hrs card under Shift A / B / C, `twelve`) over a Shift A / B / C card of the same
// date is the same work (owner, 2 Dec 2026, Majri OC CMLL1721): no OT for it. The rule is shared/duty-overlap.mjs, also
// used by the attendance register's double-duty days.
export {separateDuties};
// OT days of one date: every separate duty of the day after the first that shows work. The day itself is present once.
export const otDaysOf=duties=>Math.max(0,separateDuties((duties||[]).filter(dutyShowsWork)).length-1);
// How many working duties of the day are a Day / Night card over a Shift A / B / C card (no OT for them).
const repeatsOf=duties=>{const work=(duties||[]).filter(dutyShowsWork);return work.length-separateDuties(work).length;};

// A roster presence is valid without a duty line only when it is still tied to a saved card (for example a second
// operator) or HR Pulse made it with the Director/RHR OTP flow. A standalone "Present — 0 trips" entry is not a job,
// trip or vehicle-logbook card and must not turn a no-card day into P.
const cardBackedPresence=line=>Array.isArray(line?.logBooks)&&line.logBooks.length>0||Boolean(text(line?.books));
const hrPresentEntry=line=>text(line?.reason)==='Marked present in HR Pulse';
const validWorkPresence=line=>cardBackedPresence(line)||hrPresentEntry(line);
// Whether a presence line makes its person a driver or operator (Roster 1). A standalone "Present — 0 trips" does not
// (owner, 7 Dec 2026: CMPL6219, a Parking Helper of Jayant OC, stayed Driver / Operator with A on all of November because
// of one such entry on 21 Nov, which the day itself already ignores). VTC Training, OD, a card-backed presence and HR's
// OTP present still do. A person who is not in the Employee Master is still judged by his lines, as before.
export const presenceMakesDriver=line=>line?.flag===TRAINING_FLAG||line?.flag===OD_FLAG||validWorkPresence(line);
const employeeRef=line=>text(line?.caliberCode||line?.employeeId||line?.employeeKey);
const sourceOf=line=>{
 const book=text(line?.logBook)||(Array.isArray(line?.logBooks)?line.logBooks.map(text).filter(Boolean).join(' + '):'')||text(line?.source)||'Card';
 return [book+(text(line?.shift)?' '+text(line.shift):''),text(line?.books)&&'Book '+text(line.books),text(line?.batches)&&'Batch '+text(line.batches),employeeRef(line)&&'Employee '+employeeRef(line)].filter(Boolean).join(' · ');
};

// state: 'locked' (the Directors locked the site's day), 'pending' (not yet) or 'future'.
// duties: the person's duty lines of the date at the site; presence: his presence lines there (Present — 0 trips,
// VTC Training, OD, a second operator, a Present marked by HR Pulse with an OTP).
// hrOd: the day is in an OD approved in HR Pulse (owner, 1 Dec 2026: "i need the od master working for Driver/ Operator
// category also ... it should fetch the details in final attendence roaster"). A day worked on a trip card stays P.
// hrVtc: the day is in a VTC training approved in HR Pulse (an OD request of duty type VTC training).
const PROVISIONAL_MARKS=new Set(['P','PH-W','OD']);
export function driverDay({state,duties=[],presence=[],holiday=null,hrOd=false,hrVtc=false,cardsIn=false}){
 if(state==='future')return {mark:'',ot:0};
 if(state!=='locked'){
  // Owner, 14 Dec 2026 ("the attendance of trip card are present then why it is not showing"): a day not locked yet still
  // says what its trip cards give, as `provisional`, for the screen only. The mark stays '?': nothing is counted or paid,
  // and Roster 1 is still final only when every day is locked.
  // Owner, 14 Dec 2026 (later: "change question mark to dotted A as you have done for P then if there is the change before
  // locking then reflect it"): an absent is shown early too, but only on a day whose trip cards have come (cardsIn: the
  // site has a duty line on the date). A day with no card at the site at all stays a bare '?': its batches are not closed.
  const would=driverDay({state:'locked',duties,presence,holiday,hrOd,hrVtc}),absent=cardsIn&&would.mark==='A',seen=absent||PROVISIONAL_MARKS.has(would.mark);
  return {mark:'?',ot:0,note:'The Directors have not locked this day yet.'+(absent?` No trip card of this person on the day: A if it is locked as it is · ${would.note}`:seen&&would.mark!=='OD'&&!would.onDuty?` The trip cards give ${showMark(would.mark)}, not counted until the day is locked · ${would.note}`:'')+(hrOd?' On Duty (OD) approved in HR Pulse.':hrVtc?' VTC training approved in HR Pulse.':''),
   ...(seen?{provisional:{mark:would.mark,...(would.shifts?.length?{shifts:would.shifts}:{})}}:{})};
 }
 const ordinary=presence.filter(p=>p.flag!==TRAINING_FLAG&&p.flag!==OD_FLAG),work=ordinary.filter(validWorkPresence),ignored=ordinary.filter(p=>!validWorkPresence(p)),worked=duties.length>0||work.length>0;
 const od=hrOd||presence.some(p=>p.flag===OD_FLAG),vtc=hrVtc||presence.some(p=>p.flag===TRAINING_FLAG);
 // OT of a second shift is paid, a hard rule (owner, 5 Dec 2026; shared/ot-switch.mjs): A + B, B + C, A + C each give 1 OT day.
 const ot=worked&&OT_PAID?otDaysOf(duties):0;
 const shifts=[...new Set(duties.map(d=>text(d.shift)).filter(Boolean))].sort();
 const from=duties.length?duties.map(sourceOf).join(', '):work.map(p=>hrPresentEntry(p)?['HR attendance correction (OTP)',employeeRef(p)&&'Employee '+employeeRef(p),text(p.remarks)].filter(Boolean).join(' · '):sourceOf(p)).join(', ');
 const repeats=repeatsOf(duties),idle=duties.length-1-ot-repeats;
 const extra=duties.length>1&&!OT_PAID?` · ${duties.length} shifts (OT is not calculated for now)`:duties.length>1?` · ${duties.length} shifts, ${ot} OT day${ot===1?'':'s'}`+(idle>0?' (a shift with 0 trips or 0 hours gives no OT)':'')+(repeats>0?' (a 12-hour Day / Night card over a Shift A / B / C card is the same work: no OT)':''):'';
 if(holiday){
  if(worked)return {mark:'PH-W',ot,shifts,note:`${holiday.name}: worked · ${from}${extra}`};
  // OD or VTC on a PH (owner, 4 Dec 2026: "If any employee's OD or VTC is mentioned on PH day, it should consider od as
  // 1 present"; asked, he chose like PH worked): a working day and the PH day, as PH-W.
  if(od||vtc)return {mark:'PH-W',ot:0,onDuty:true,...(od?{}:{vtc:true}),note:`${holiday.name}: worked · On Duty (OD)${od?'':': VTC training'} on the PH`};
  return {mark:'PH',ot:0,note:holiday.name+': not worked'};
 }
 if(worked)return {mark:'P',ot,shifts,note:from+extra};
 if(od)return {mark:'OD',ot:0,note:'On Duty (OD)'};
 if(vtc)return {mark:'OD',ot:0,vtc:true,note:'On Duty (OD): VTC training'};
 return {mark:'A',ot:0,note:ignored.length?'No saved VLB, ELB or LMV card · standalone Present — 0 trips ignored'+(employeeRef(ignored[0])?' · Employee '+employeeRef(ignored[0]):'')+(text(ignored[0].recordedBy)?' · entered by '+text(ignored[0].recordedBy):''):'No saved VLB, ELB or LMV card'};
}

// ---- Roster 2 · other staff ----
const CLOCK=/^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes=value=>{const m=CLOCK.exec(text(value));return m?Number(m[1])*60+Number(m[2]):null;};
// Hours between In and Out; an Out not after the In is the next day.
export function punchHours(punch){
 const a=minutes(punch?.inTime),b=minutes(punch?.outTime);
 if(a===null||b===null)return null;
 return round2(((b>a?b:b+1440)-a)/60);
}
// Owner, 3 Dec 2026: an unmatched OUT is P at every site. From OUT_ONLY_MP_FROM it is MP like an unmatched IN, as in HR
// Pulse (14 Dec 2026, server/dat-rules.mjs there): not paid until HR corrects it. Earlier dates keep P.
export const OUT_ONLY_MP_FROM='2026-12-01';
export const outOnlyPunch=punch=>minutes(punch?.inTime)===null&&minutes(punch?.outTime)!==null;
const outOnlyPresent=(punch,date)=>outOnlyPunch(punch)&&text(date)<OUT_ONLY_MP_FROM;
// What the punch alone says: P, HD, MP, or '' with no punch.
export function punchMark(punch,rules=STAFF_RULES,date=''){
 if(!punch)return '';
 const hours=punchHours(punch);
 if(hours!==null)return hours>=rules.fullDayHours?'P':'HD';
 // HR Pulse marked the day present with no times (Manual Biometric): present by HR's word.
 if(punch.presentByHr)return 'P';
 if(outOnlyPresent(punch,date))return 'P';
 return minutes(punch.inTime)!==null||minutes(punch.outTime)!==null?'MP':'';
}
const punchText=punch=>{
 const hours=punchHours(punch),times=[punch.inTime&&'In '+punch.inTime,punch.outTime&&'Out '+punch.outTime].filter(Boolean).join(', ');
 return (times||'Marked present in HR Pulse')+(hours!==null?` (${hours} h)`:'')+(punch.site?` · ${punch.site}`:'')+(punch.corrected?' · corrected in HR Pulse':'');
};
// punch: the person's biometric day ({inTime,outTime,site,presentByHr,corrected}) or null.
// sanction: HR's decision on a single punch of that day ({decision:'P'|'HD'|'A',by,name,at,reason}) or null.
// od: the day is in an OD Master record of the person; vtc: in a VTC training approved in HR Pulse.
export function staffDay({date,today,punch=null,holiday=null,od=false,vtc=false,sanction=null,rules=STAFF_RULES}){
 if(today&&date>today)return {mark:''};
 const raw=punchMark(punch,rules,date),single=raw==='MP',outOnly=outOnlyPresent(punch,date);
 const decided=single&&sanction&&SANCTION_DECISIONS.includes(sanction.decision)?sanction.decision:'';
 const base=decided||raw,worked=base==='P'||base==='HD';
 const note=punch?punchText(punch)+(outOnly?' · unmatched OUT punch counted present at every site':''):'No punch';
 const by=decided?` · single punch decided ${decided} by ${text(sanction.name)||text(sanction.by)}`:'';
 const out={punchMark:raw,single,...(outOnly?{outOnly:true}:{}),...(punch?{inTime:text(punch.inTime),outTime:text(punch.outTime)}:{}),...(decided?{sanctioned:true,sanction}:{})};
 if(worked&&holiday)return {...out,mark:'PH-W',note:`${holiday.name}: worked · ${note}${by}`};
 if(worked)return {...out,mark:base,note:note+by};
 // OD or VTC on a PH counts as the PH worked (owner, 4 Dec 2026, see driverDay).
 if(holiday&&(od||vtc))return {...out,mark:'PH-W',onDuty:true,...(od?{}:{vtc:true}),note:`${holiday.name}: worked · On Duty (OD)${od?'':': VTC training'} on the PH`+(punch?' · '+note:'')};
 if(od)return {...out,mark:'OD',note:'On Duty (OD)'+(punch?' · '+note:'')};
 if(vtc)return {...out,mark:'OD',vtc:true,note:'On Duty (OD): VTC training approved in HR Pulse'+(punch?' · '+note:'')};
 if(base==='MP')return {...out,mark:'MP',note:note+' · only one punch: HR decides Present, Half day or Absent'};
 if(holiday)return {...out,mark:'PH',note:holiday.name+': not worked'+by};
 return {...out,mark:'A',note:note+by};
}

// A locked day from HR Pulse's Final Attendance is already judged there. Only marks the MIS roster already supports
// are accepted here; calendar marks retain their existing MIS rules until HR has locked them under a supported mark.
// On a public holiday of the site a day HR Pulse locked as worked or on duty (P, P*, HD, OD, VTC) is PH-W: the working day
// and the PH day are shown apart (owner, 4 Dec 2026).
const FINAL_WORKED=new Set(['P','HD','OD']);
// The marks HR Pulse locks a paid leave day under: "PL" today, "L" on days it locked before it had the PL mark.
const LOCKED_LEAVE=new Set(['PL','L']);
export function finalStaffDay({date,today,attendance=null,holiday=null}){
 if(today&&date>today)return {mark:''};
 const source=text(attendance?.status).toUpperCase().replace(/\*$/,''),mark=['P','HD','A','OD','PH','L','LWP'].includes(source)?source:source==='CO'||source==='PL'?'L':source==='VTC'?'OD':'';
 if(mark&&holiday&&FINAL_WORKED.has(mark))return {mark:'PH-W',final:true,hrMark:source,note:`${holiday.name}: worked · Final Attendance from HR Pulse: ${source}`};
 return mark?{mark,final:true,hrMark:source,note:`Final Attendance from HR Pulse: ${source}`} : null;
}

// What a leave day with no punch becomes. A Leave Master entry, and a leave approved in HR Pulse of a paid (or not
// configured) leave type, goes through the site's leave rule: L while it can be paid, else LWP. A leave of a type HR
// Pulse marks unpaid (Leave Types › Paid: No) is LWP. A comp off is a paid day earned by working, so L without using the
// leave balance, and so is a leave HR Pulse sends as paid as working (asWorking). A half-day leave from HR Pulse is not a whole paid day: the day keeps its own mark (A) and says so.
export function leaveDecision(leave,account){
 if(leave?.source==='hr'){
  if(leave.halfDay)return null;
  // Waiting for approval in HR Pulse (owner, 1 Dec 2026: leave not approved is L, not paid): never paid, never from the balance.
  if(leave.pending)return {mark:'LWP',why:'leave waiting for approval in HR Pulse: not paid'};
  if(leave.compOff)return {mark:'L',why:'comp off approved in HR Pulse, not from the leave balance'};
  // Paid as working (owner, 1 Dec 2026, Majri OB's approved leave of Nov-26: "make the leave as working", "this are paid
  // leave"): HR Pulse imported it as approved paid leave; every day is paid, without using the leave balance.
  // Every approved leave of a paid type is paid (owner, 1 Dec 2026: "jo bhi leave approve hota hai, wo days as PL"):
  // HR Pulse sends it asWorking, so it is paid without using the leave balance.
  if(leave.asWorking)return account?.plBalance?account.decide(leave.id)
   :{mark:'L',why:'approved leave paid as working in HR Pulse, not from the leave balance'};
  if(leave.paid==='No')return {mark:'LWP',why:'a leave type HR Pulse marks unpaid'};
 }
 return account.decide(leave.id);
}

// Approved leave wins over a locked A (hard rule, owner, 5 Dec 2026, "plz put a hard rule", on Gauri Pauni OC's November
// roster: CMLL18726's leave of 1–10 Nov was approved in HR Pulse, yet HR Pulse's Final Attendance had locked the ten days
// as A, because two Employee Master lines shared his number and HR Pulse then read no leave for him). A day HR Pulse locked
// as A, inside a whole-day leave HR Pulse approved of a paid kind (paid as working, a paid type or a comp off), is decided
// by the leave like any unlocked A. It is what Final Report › Refresh does in HR Pulse, without anyone pressing it. Leave
// waiting for approval, a half day and an unpaid type leave the locked A; a Leave Master entry made in Pulse-II does not
// touch a locked day. The 10 PL days of the month and the PL balance apply to these days as to every other leave day.
export const leaveBeatsLockedA=leave=>Boolean(leave)&&leave.source==='hr'&&!leave.pending&&!leave.halfDay&&leave.paid!=='No';

// A public holiday inside paid leave is PL (hard rule, owner, 5 Dec 2026, on PL 1 to 10 with the PH on the 8th: "in this
// scenario it should not be in PH in any case ... the PH day should be calculated in user PL day ... all 10 days should be
// calculated in PL of user, no PH should be consider in this case"; caliber-hr attendance-register.mjs does the same).
// A staff day marked PH (a holiday not worked: from the calendar, or locked so by HR Pulse before the rule) inside a
// paid leave becomes L, a PL day of the leave like every other: owner, 5 Dec 2026, evening (replacing that afternoon's
// "not counted in the 10"): "agar koi employee 10 din PL me hai aur 8th day is PH to 8 tarik bhi us ke PL me aana chahiye
// ... 1-10 tak ka tha to 11 din add nahi hona chahiye", then "Haan, kar do". So the holiday counts in the 10 PL days of
// the month (buildRoster caps it as any L) and, on the PL balance or the Leave Master, is paid from the balance; "if the
// user doesn't have the PL balance, then the Ph should be considered as absent": no balance left makes it A. Returns
// {mark,why,beyond?}, or null when the PH stays: leave waiting for approval, of an unpaid type, a half day or a comp off.
export function holidayInLeave(leave,account){
 if(!leave||!account)return null;
 if(leave.source==='hr'&&(leave.halfDay||leave.pending||leave.compOff||leave.paid==='No'))return null;
 const decided=leaveDecision(leave,account);
 if(!decided)return null;
 return decided.mark==='L'
  ?{mark:'L',why:`a PL day of the leave, counted in the 10 PL days of the month and the balance · ${decided.why}`}
  :{mark:'A',beyond:true,why:`no PL balance left for the holiday: A, not paid · ${decided.why}`};
}

// ---- Gate pass (HR Pulse's Attendance Policy rule) ----
const CUT_MARKS=new Set(['P','HD','PH-W']);
// A pass is cut when HR Pulse says so (cut), else when its type is Personal.
export const personalPass=pass=>typeof pass?.cut==='boolean'?pass.cut:text(pass?.type).toLowerCase()==='personal';
// minutes: the person's gate pass minutes of the day; rule: {freeMinutes,hoursPerDay}. Returns the share of a day cut, at
// most the day's own payable share; 0 up to the free minutes, on a day not worked, or without a rule.
export function gatePassCut(mark,minutes,rule){
 const free=Number(rule?.freeMinutes),hours=Number(rule?.hoursPerDay);
 if(!CUT_MARKS.has(mark)||!(minutes>0)||!Number.isFinite(free)||!(hours>0)||!(minutes>free))return 0;
 return Math.min(paidShare(mark),round2(minutes/(hours*60)));
}

// ---- November 2026: miss punch, half day and OD count as present ----
// Owner, 3 Dec 2026: "ye sabhi mispunch, halfday and od ko present mark karna hai ... par ye sirf November month ke
// liye ... december month me ye lagu nahi hoga". In the months named here an MP, HD or OD day, of anyone, is P, a whole
// payable day. Then, same day: "make mp as full day attendence, single punch as full day attendence, for all sites till
// nov 2026": every single punch (only In or only Out) is P too, also one HR decided Half day or Absent. It applies to
// every month up to and including the month of the Azure setting FINAL_ROSTER_PRESENT_UNTIL=YYYY-MM (default 2026-11;
// the roster starts in November 2026), =off ends it. Every later month keeps the rules above.
export const PRESENT_UNTIL_DEFAULT='2026-11';
const AS_PRESENT=new Set(['MP','HD','OD']);
export function presentUntil(env=process.env){
 const raw=text(env?.FINAL_ROSTER_PRESENT_UNTIL??PRESENT_UNTIL_DEFAULT).toLowerCase();
 return /^\d{4}-\d{2}$/.test(raw)?raw:'';
}
// Paid leave is at most 10 days a month (owner, 3 Dec 2026: "PL ... should be 10 days max. If any user has PL more than
// 10 days, it should consider it A from 11th day"; asked, he chose per month and from November 2026). In each person's
// month the paid leave days (L, shown PL) are counted in date order; the 11th and every later one is A, not paid, and its
// note says so. The Azure setting FINAL_ROSTER_PL_MONTH_MAX=<days> moves the limit, =off removes it.
export const PL_MONTH_MAX_DEFAULT=10;
export function plMonthMax(env=process.env){
 const raw=text(env?.FINAL_ROSTER_PL_MONTH_MAX??PL_MONTH_MAX_DEFAULT).toLowerCase();
 if(raw==='off')return 0;
 const n=Number(raw);
 return raw!==''&&Number.isInteger(n)&&n>0?n:PL_MONTH_MAX_DEFAULT;
}
// PL balance instead of the 10 PL days a month (owner, 5 Dec 2026; shared/leave-master.mjs plBalanceAccount). On from
// November 2026 (owner, 5 Dec 2026, night: "We had removed the 10 days PL monthly lock so the maximum PL balance available
// can be utilized"; asked whether the rule should start from November instead of December: "Yes, from November"): other
// staff are paid leave up to their PL balance in HR Pulse Leave Allocation (no 10-day limit, no "at one time" limit, A
// beyond it), and other staff with no balance there get A for every paid leave day, in November too (asked, with the
// warning that HR Pulse held no usable balance that night: "YES NO BALANCE= ABSENT ... MAKE IT VERY SIMPLE IF A PERSON HAS
// 15 LEAVE BALANCE AND HE USES 12 THEN NO ABSENT TO HIM AND POST 12 BEING USED, 3 WILL BE BALANCE"). Months before keep
// the 10-day limit and the Leave Master. The Azure setting FINAL_ROSTER_PL_BALANCE_FROM=<YYYY-MM> moves the month, =off
// switches it off.
export const PL_BALANCE_FROM_DEFAULT='2026-11';
export function plBalanceFrom(env=process.env){
 const raw=text(env?.FINAL_ROSTER_PL_BALANCE_FROM??PL_BALANCE_FROM_DEFAULT).toLowerCase();
 return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)?raw:'';
}
export function capPaidLeave(day,taken,max){
 if(!max||day?.mark!=='L'||taken<max)return day;
 return {...day,mark:'A',plCapped:true,note:`${text(day.note)} · beyond ${max} days of PL in the month: A, not paid`};
}
const PRESENT_LABEL={MP:'miss punch',HD:'half day',OD:'On Duty (OD)'};
export function asPresent(day,date,until){
 const month=String(date).slice(0,7);
 if(!day||!until||month>until)return day;
 const single=day.single&&(day.mark==='A'||day.mark==='HD'||day.mark==='MP');
 if(!single&&!AS_PRESENT.has(day.mark))return day;
 const what=single?`single punch${day.mark==='MP'?'':` (HR had decided ${day.mark})`}`:PRESENT_LABEL[day.mark];
 return {...day,mark:'P',asPresent:day.mark,note:`${text(day.note)} · ${what} counted present, up to ${monthLabel(until)}`};
}
// HR Pulse's locked Final Attendance normally wins over raw punches. The owner's later unmatched-OUT rule is the
// exception: an A / MP whose raw day is OUT-only is P on dates before OUT_ONLY_MP_FROM, while the HR result stays in asPresent for audit.
export function outOnlyAsPresent(day,punch,date){
 if(!day||!outOnlyPresent(punch,date)||!['A','MP'].includes(day.mark))return day;
 return {...day,mark:'P',asPresent:day.asPresent||day.mark,outOnly:true,
  note:`${text(day.note)} · unmatched OUT punch counted present at every site`};
}
// Half day is present, every month (owner, 3 Dec 2026: "MAKE HD TO P FOR EVERY USER ATTENDENCE WHERE U SEE THIS";
// asked, he chose "P + full day paid"): an HD day of anyone (a short punch, HR's decision on a single punch, or HR
// Pulse's locked Final Attendance) is P, a whole payable day, in every month. The day keeps HD in asPresent and its
// note says so. The Azure setting FINAL_ROSTER_HD_PRESENT=off gives HD its half day back.
export function halfDayPresentOn(env=process.env){
 return text(env?.FINAL_ROSTER_HD_PRESENT).toLowerCase()!=='off';
}
export function halfDayAsPresent(day,on=true){
 if(!on||day?.mark!=='HD')return day;
 return {...day,mark:'P',asPresent:'HD',note:`${text(day.note)} · half day counted present (full day)`};
}
// Over one hour worked is present for OB staff (owner, 3 Dec 2026, Majri OC, 13247: HR Pulse's locked Final Attendance
// showed A on days his punch was shorter than half his shift: "if any user had worked less than half day also, more than
// 1 hrs -- it should mark present ... in biomatric attendence for OB staff only"). For other staff (Roster 2) at a site
// whose work type is OB, a day that comes out A while the biometric has both In and Out more than the hours set
// here apart is P, a whole payable day; HR Pulse's mark is kept in asPresent. One hour or less, a single punch, drivers /
// operators and Coal sites are not touched. The Azure setting FINAL_ROSTER_SHORT_PUNCH_HOURS=<hours> moves the limit,
// =off ends it.
export const SHORT_PUNCH_HOURS_DEFAULT=1;
export function shortPunchHours(env=process.env){
 const raw=text(env?.FINAL_ROSTER_SHORT_PUNCH_HOURS??SHORT_PUNCH_HOURS_DEFAULT).toLowerCase();
 if(raw==='off')return 0;
 const n=Number(raw);
 return raw!==''&&Number.isFinite(n)&&n>0?n:SHORT_PUNCH_HOURS_DEFAULT;
}
export function shortPunchPresent(day,punch,limit){
 if(!limit||day?.mark!=='A')return day;
 const hours=punchHours(punch);
 if(hours===null||!(hours>limit))return day;
 return {...day,mark:'P',asPresent:day.asPresent||day.mark,shortPunch:hours,note:`${text(day.note)} · worked ${hours} h (In ${text(punch.inTime)}, Out ${text(punch.outTime)}): more than ${limit} h, counted present (OB staff)`};
}

// ---- Public Holiday credit from the days around it ----
// Owner, 3 Dec 2026, from his slide "PH attendance depends on the days around the holiday" (Day 25, Day 26 PH, Day 27):
//   Rule 1: worked on the PH → PH-W (a paid day, and the holiday worked goes to ex-gratia: 2 days in all).
//   Rule 2: absent on the PH, present on the day before OR the day after → PH-P, the holiday is paid (1 day; "Haan, 1 din").
//   Rule 3: absent on the PH and on both days around it → PH stays, not paid.
// Holidays next to each other are passed over to the nearest day that is not a holiday. Present for this rule = P, L (paid
// leave, owner 3 Dec 2026: "Paid leave ko bhi present gino"),
// PH-W, OD or HD (LWP, A, MP and a day not locked are not).
// The month before (owner, 3 Dec 2026: "Pichhle mahine ka din bhi dekho"): a PH at the start of the month looks back into
// the month before, through `before` ({date,day}: the person's last day there that is not a holiday not worked, from
// lastDayBefore). The month after is not read: it is not locked when this month's salary is made.
// Hard rule, before Rule 2 (owner, 4 Dec 2026: "IF A PERSON JOINS ON 9TH NOV THEN ALSO THE SYSTEM IS CONSIDERING PH, WHICH
// IT SHOULD NOT, SINCE HIS FIRST DAY OF WORKING IS 9TH NOT 8TH. PLZ MAKE A HARD RULE FOR THIS"): a holiday before the
// person's first working day is never paid, whatever days are around it. See firstWorkingDay.
const AROUND_PRESENT=new Set(['P','PH-W','OD','HD','L']);
const DAY=/^\d{4}-\d{2}-\d{2}$/;
// The first working day: the joining date (joinedOn, YYYY-MM-DD; HR Pulse's, else 1 Nov 2026 assumed,
// shared/joining-date.mjs), or an earlier day the person worked
// (a working day of `days`, or `before` of the month before), so a late or wrong joining date never takes away a holiday
// the person earned by working before it. No joining date known: '' (no stop, Rule 2 as before).
export function firstWorkingDay(marks,days,before=null,joinedOn=''){
 const joined=DAY.test(text(joinedOn))?text(joinedOn):'';
 if(!joined)return '';
 if(before?.date&&before.date<joined&&AROUND_PRESENT.has(before.day?.mark))return before.date;
 return days.find(date=>date<joined&&AROUND_PRESENT.has(marks[date]?.mark))||joined;
}
// joinedFrom: where the joining date comes from, written in the note (shared/joining-date.mjs JOINED_FROM).
export function creditHolidays(marks,days,before=null,joinedOn='',joinedFrom=JOINED_FROM.hr){
 const out={...marks},start=firstWorkingDay(marks,days,before,joinedOn);
 const neighbour=(index,step)=>{for(let i=index+step;i>=0&&i<days.length;i+=step){const day=marks[days[i]];if(day?.mark!=='PH')return {date:days[i],day};}return step<0&&before?.day?before:null;};
 days.forEach((date,index)=>{
  const day=marks[date];if(day?.mark!=='PH')return;
  if(start&&date<start){out[date]={...day,beforeJoining:true,unpaidHoliday:true,note:`${text(day.note)} · before the first working day ${start} (joined ${text(joinedOn)}, ${text(joinedFrom)}): not paid`};return;}
  const sides=[neighbour(index,-1),neighbour(index,1)],found=sides.find(n=>n&&AROUND_PRESENT.has(n.day?.mark));
  if(found){out[date]={...day,mark:'PH-P',note:`${text(day.note)} · paid: present on ${found.date} (${found.day.mark})`};return;}
  // Rule 3 is decided only when neither day around it can still turn present: a day not locked yet ('?'), a miss punch
  // (MP) or a day still to come keeps the PH open. No day around it in the roster (the month before not read, the month
  // after never read) is decided, as Rule 3 already treats it.
  const open=n=>Boolean(n)&&(!n.day?.mark||isOpenMark(n.day.mark));
  if(!sides.some(open))out[date]={...day,unpaidHoliday:true};
 });
 return out;
}
// The No-PH list on the roster (owner, 6 Dec 2026, on 20 people of Sasti OB: "I need this users PH not to be calculate.
// if any of this user does not comes, it should treat as absent and if user works on ph day it should treat as present
// single day wage", then "make the roster show A instead of PH for them"). Salary already paid them so (salaryLine noPh);
// the roster now shows it: a holiday worked (PH-W) is P, one day, no PH day.
// Changed by the owner, 8 Dec 2026, on CMPL12587 of Dudhichua East OC (on the list, P on 8 and 10 Nov, A on the PH of
// 9 Nov): "in staff category ph is already defined in salary", "only if user is absent on [before and after the] ph day it
// should consider absent ... if user is absent on 8th and 10th than ph day will be A"; asked, he chose the No-PH list only
// and the PH paid as a normal salary day. So a holiday not worked that creditHolidays pays (PH-P: present the day before or
// after) stays PH-P and is one day of the salary (in the working days, gross and PF; never ex-gratia: salaryLine noPh); a
// holiday absent on both sides is A as for everyone (unpaidHolidayAsAbsent). A PH still open (a day around it not decided)
// stays PH until it is decided. A holiday inside paid leave stays PL (holidayInLeave, hard rule of 5 Dec 2026).
// Applied after creditHolidays.
// Physically present around the PH (owner, 8 Dec 2026, No-PH list only: "it should be A bec' he not present physically",
// asked, he kept OD as present): for a person on the No-PH list a PH not worked is paid (PH-P, a salary day) only when the
// day before or after is P, HD, PH worked or OD. Paid leave on one side and anything else on the other (A, LWP, …) is A.
// Paid leave on both sides ("it should count PL if his PL balance is there or else A") is a PL day taken from the balance,
// as a PH inside one leave is (holidayInLeave); with no balance it is A. A side not decided yet keeps the PH open (PH).
// Everyone not on the list keeps creditHolidays as it is (paid leave counts as present, 3 Dec 2026).
// leaveFor(date,aroundDate) → {mark:'L'|'A',why,beyond?} or null (A): decides the PH from the leave of the day before.
const PHYSICAL=new Set(['P','HD','PH-W','OD']);
export function noPhPresence(marks,days,before=null,leaveFor=()=>null){
 const out={...marks};
 const neighbour=(index,step)=>{for(let i=index+step;i>=0&&i<days.length;i+=step){const day=marks[days[i]];if(!holidayNotWorked(day))return {date:days[i],day};}return step<0&&before?.day?before:null;};
 days.forEach((date,index)=>{
  const day=marks[date];if(day?.mark!=='PH-P')return;
  const sides=[neighbour(index,-1),neighbour(index,1)],markOf=n=>n?.day?.mark;
  if(sides.some(n=>PHYSICAL.has(markOf(n))))return;
  const open=n=>Boolean(n)&&(!markOf(n)||isOpenMark(markOf(n)));
  if(sides.some(open)){out[date]={...day,mark:'PH',note:`${text(day.note)} · No-PH list: paid only when present on a day around it; a day around it is not decided yet`};return;}
  if(sides.every(n=>markOf(n)==='L')){
   const decided=leaveFor(date,sides[0].date);
   if(decided?.mark==='L'){out[date]={...day,mark:'L',holidayInLeave:true,phMark:'PH',note:`${text(day.note)} · No-PH list: paid leave on both sides, the holiday is a PL day · ${decided.why}`};return;}
   out[date]={...day,mark:'A',phMark:'PH',...(decided?.beyond?{plBeyond:true}:{}),note:`${text(day.note)} · No-PH list: paid leave on both sides but ${decided?decided.why:'the leave is not paid PL'}: A`};return;
  }
  out[date]={...day,mark:'A',phMark:'PH',note:`${text(day.note)} · No-PH list: not physically present on the day before or after (paid leave is not presence for the holiday): A`};
 });
 return out;
}
const NO_PH_MARK=Object.freeze({'PH-W':'P'});
export function noPhDays(marks){
 const out={};
 for(const [date,day] of Object.entries(marks||{})){
  const mark=NO_PH_MARK[day?.mark];
  out[date]=mark?{...day,mark,noPh:true,phMark:day.mark,note:`${text(day.note)} · on the site's No-PH list: holiday worked is P, one day`}
   :day?.mark==='PH-P'?{...day,noPh:true,note:`${text(day.note)} · on the site's No-PH list: paid as a normal salary day, no ex-gratia`}:day;
 }
 return out;
}
// A holiday not paid shows A, not PH (owner, 6 Dec 2026, on CMPL17456 at Dhoptala OC (2nd), A on 8 and 10 Nov and PH on
// 9 Nov: "don't show PH if not paid, show A"). Only a PH that creditHolidays decided is not paid (Rule 3, or before the
// first working day) becomes A: the day keeps phMark 'PH' and the holiday's name in its note. A PH whose days around it are
// still open stays PH until they are decided. Pay is unchanged: PH and A are both paid 0.
export function unpaidHolidayAsAbsent(marks){
 const out={...marks};
 for(const [date,day] of Object.entries(marks))if(day?.mark==='PH'&&day.unpaidHoliday)
  out[date]={...day,mark:'A',phMark:'PH',note:`${text(day.note)} · public holiday not paid (absent on the days around it${day.beforeJoining?', or before the first working day':''}): A`};
 return out;
}
const NOT_WORKED_HOLIDAY=new Set(['PH','PH-P']);
const holidayNotWorked=day=>NOT_WORKED_HOLIDAY.has(day?.mark)||NOT_WORKED_HOLIDAY.has(day?.phMark);
// The month before's roster (a locked snapshot or the live one) → Map number → {date,day}: each person's last day of it
// that is not a holiday not worked. Only a roster whose last day is the day before `firstDay` is read.
export function lastDayBefore(roster,firstDay){
 const out=new Map(),days=roster?.days||[];
 if(!days.length||!firstDay)return out;
 const last=days[days.length-1],next=new Date(last+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
 if(next.toISOString().slice(0,10)!==firstDay)return out;
 for(const person of roster.people||[]){
  for(let i=days.length-1;i>=0;i--){const day=person.days?.[days[i]];if(!holidayNotWorked(day)){if(day?.mark)out.set(text(person.number),{date:days[i],day});break;}}
 }
 return out;
}

// ---- The roster of one site and month ----
const countMarks=days=>{const counts={};for(const day of Object.values(days))if(day.mark)counts[day.mark]=(counts[day.mark]||0)+1;return counts;};
export const payableDays=counts=>round2(MARKS.reduce((sum,m)=>sum+(counts[m.mark]||0)*m.paid,0));
// The roster's day columns (owner, 4 Dec 2026: "PH ... should be seen in seperate coloum as ph day ... and it should not
// count in normal attendence ... working days 26 and PH day 1 .. total working is 27"): working days are the payable days
// (a PH worked, PH-W, is one working day in them, paid by the wage); PH days are the holidays worked (PH-W), paid again as
// ex-gratia by Salary Processing; total days = working days + PH days. Salary is unchanged by these columns.
// Final PH rule (owner, 5 Dec 2026, his verdict after the Majri OC November sheet was read as 1 + 1 + 1): "if ... one of the
// employee comes on 8th for duty, he will be paid normal duty one salary, and since it is a public holiday, he will be paid
// another 1 day extra ... if a person is absent on the PH day ... he will not be paid for the normal duty, but he has to be
// paid for the PH". So: worked on the PH = 1 working day + 1 PH day (2, never 3); a PH not worked but paid (PH-P) = 0
// working days + 1 PH day. phPaid = the PH-P days: they leave the working days and are counted in the PH day column.
// The total (payable days + PH worked) and what salary pays are the same as before.
export const dayTotals=(payable,phWorked,phPaid=0)=>({workingDays:Math.max(0,round2(payable-(phPaid||0))),phDays:round2((phWorked||0)+(phPaid||0)),totalDays:round2(payable+(phWorked||0))});
const openIssues=counts=>MARKS.filter(m=>m.open).reduce((sum,m)=>sum+(counts[m.mark]||0),0);

// people:   Employee Master's people of the site: [{number,name,designation}]
// duties:   duty lines of the attendance read at the site (otDuties); presence: its presence lines (attendanceEquipment)
// locked:   Set of the dates of the month the Directors locked at the site
// punches:  biometric days of the month: [{caliberCode,date,inTime,outTime,site,presentByHr,corrected}]
// holidays: the Public Holiday calendar; odStaff: OD Master records of staff, and the OD approved in HR Pulse of
//           anyone, drivers and operators too: [{number,from,to}]
// corrections: the live Present ↔ Absent corrections: [{number,date,to,reason,remark,by,name,at}] (shared/roster-correction.mjs)
// sanctions: the live single-punch decisions: [{number,date,decision,by,name,at,reason}]
// staffOt:  OT days HR entered for staff: [{number,days,by,name,reason}]
// leaves:   Leave Master entries of other staff: [{id,number,from,to,reason}]; leaveRule: {perYear,maxAtOnce} or null (no
//           paid leave for the site's work type); leaveOpening: Map number → what the earlier months of the leave year
//           left ({earnedDays,paidTaken,spellPaid}). A leave day with no punch is L while it can be paid, else LWP;
//           a day worked, on OD, a holiday or an undecided single punch keeps its own mark.
//           Leave approved in HR Pulse comes in the same list (source 'hr', owner, 1 Dec 2026): see leaveDecision.
// A person on a trip card of the site in the month is a driver / operator whatever the designation says; everyone else
// of the site is other staff. A person of another site who drove here is listed for the days driven here.
// vtcDays:  VTC training approved in HR Pulse: [{number,from,to,centre}]
// gatePasses: gate passes approved (back in) in HR Pulse: [{number,date,minutes,out,back,type,cut}]; gatePassRule: {freeMinutes,hoursPerDay}
// joinings: joining dates HR Pulse holds: [{number,date}] (and {number,date,earlier:true}: HR Pulse's date is on or before
//           that date); the latest of a number is read (a rejoin). A holiday before the
//           first working day is not paid (creditHolidays). With no HR Pulse date, 1 Nov 2026 is assumed (owner,
//           4 Dec 2026: joining date only from HR Pulse; shared/joining-date.mjs). Every line says its date and source.
// sheetDecisions: the days decided on Site Sheet vs Trip Card with the Director OTP, for this roster only (owner, 15 Dec
//           2026; shared/roster-sheet-decision.mjs): [{number,date,decision,…,at}].
export function buildRoster({site,month,today,people=[],duties=[],presence=[],locked=new Set(),punches=[],finalAttendance=[],holidays=[],driverHolidays=[],odStaff=[],sanctions=[],corrections=[],otEdits=[],sheetDecisions=[],staffOt=[],leaves=[],leaveRule=null,leaveOpening=new Map(),plBalances=new Map(),plBalancesRead=true,
 vtcDays=[],gatePasses=[],gatePassRule=null,monthBefore=new Map(),workType='OB',lockedPunches=[],joinings=[],noPh=new Set(),rules=STAFF_RULES,env=process.env}){
 const presentUpTo=presentUntil(env),plMax=plMonthMax(env),hdPresent=halfDayPresentOn(env);
 const balanceFrom=plBalanceFrom(env),onBalance=Boolean(balanceFrom)&&month>=balanceFrom;
 const shortLimit=text(workType||'OB').toUpperCase()==='OB'?shortPunchHours(env):0;
 const days=monthDays(month),lockedSet=locked instanceof Set?locked:new Set(locked||[]);
 const group=(lines,key)=>{const map=new Map();for(const line of lines){const k=key(line);if(!k)continue;(map.get(k)||map.set(k,[]).get(k)).push(line);}return map;};
 const inMonth=line=>days.includes(line.date);
 const dutyOf=group(duties.filter(inMonth),d=>{const n=lineNumber(d);return n&&n+'|'+d.date;});
 const presenceOf=group(presence.filter(inMonth),p=>{const n=lineNumber(p);return n&&n+'|'+p.date;});
 const onCard=new Map();
 for(const line of [...duties,...presence].filter(inMonth)){const n=lineNumber(line);if(n&&!onCard.has(n))onCard.set(n,line);}
 const drives=new Set([...duties,...presence.filter(presenceMakesDriver)].filter(inMonth).map(lineNumber).filter(Boolean));
 // The dates the site's trip cards have come for (driverDay's cardsIn).
 const cardDates=new Set(duties.filter(inMonth).map(d=>d.date));
 const punchOf=new Map(punches.map(p=>[lineNumber(p)+'|'+p.date,p]));
 // In and Out of a day HR Pulse locked as A (machineDays' lockedWorked): read only by the OB staff rule below.
 const lockedPunchOf=new Map(lockedPunches.map(p=>[lineNumber(p)+'|'+p.date,p]));
 const finalOf=new Map(finalAttendance.map(p=>[lineNumber(p)+'|'+p.date,p]));
 const correctionOf=new Map(corrections.map(c=>[text(c.number)+'|'+c.date,c]));
 const otEditOf=new Map(otEdits.map(e=>[text(e.number)+'|'+e.date,e]));
 const sheetDecisionOf=new Map(sheetDecisions.map(d=>[text(d.number)+'|'+d.date,d]));
 const sanctionOf=new Map(sanctions.map(s=>[text(s.number)+'|'+s.date,s]));
 const otOf=new Map(staffOt.map(o=>[text(o.number),o]));
 const odOf=(number,date)=>odStaff.some(o=>text(o.number)===number&&o.from<=date&&date<=o.to);
 const vtcOf=(number,date)=>vtcDays.some(v=>text(v.number)===number&&v.from<=date&&date<=v.to);
 const gateOf=group(gatePasses.filter(inMonth),g=>{const n=text(g.number);return n&&n+'|'+g.date;});
 const leaveOf=(number,date)=>leaves.find(l=>text(l.number)===number&&l.from<=date&&date<=l.to)||null;
 const joinedOf=latestJoinings(joinings,lineNumber),earlierOf=earlierJoined(joinings,lineNumber);
 const master=new Map(people.map(p=>[text(p.number),p]));
 // A retired shared ID (shared/dummy-employee-ids.mjs: CMLL15602 "TEASTING", owner 5 Dec 2026) is not a person: it has
 // no line on the roster, so it is never paid. Its saved cards stay as they are, in the Caliber re-check list, until the
 // site names the real driver or operator; that person's day then comes onto the roster from the card.
 const everyone=[...new Set([...master.keys(),...onCard.keys()])].filter(number=>!retiredEmployeeId({employeeId:idLabel('CMPL',number)}));
 const rows=everyone.map(number=>{
  const person=master.get(number),line=onCard.get(number);
  const category=drives.has(number)||isDriverOrOperator(person?.designation)||!person&&line?DRIVER:STAFF;
  const marks={};let otDays=0,gateMinutes=0,gateCut=0,plTaken=0;
  // Other staff, in a month the PL balance rule is on: plBalanceAccount with their PL balance in HR Pulse, or with 0 when
  // they have none (every paid leave day A). When HR Pulse's feed could not be read (plBalancesRead false) nobody's balance
  // is known, so nobody is made A for it: the Leave Master and the 10-day limit apply, as in months before the rule.
  const balanceLine=category===STAFF&&onBalance?plBalances.get(number):null;
  const account=category!==STAFF?null
   :balanceLine?plBalanceAccount(balanceLine.allocated,leaveOpening.get(number))
   :onBalance&&plBalancesRead?plBalanceAccount(0,leaveOpening.get(number),{noBalance:true})
   :leaveAccount(leaveRule,leaveOpening.get(number));
  for(const date of days){
   // HR Holiday Master applies to both Driver / Operator and Other Staff. Each roster keeps its existing
   // public-holiday worked and paid calculation.
   const holiday=holidayOn([...driverHolidays,...holidays],site,date);
   const punch=punchOf.get(number+'|'+date)||null;
   let day=category===DRIVER
    ?driverDay({state:today&&date>today?'future':lockedSet.has(date)?'locked':'pending',duties:dutyOf.get(number+'|'+date)||[],presence:presenceOf.get(number+'|'+date)||[],holiday,hrOd:odOf(number,date),hrVtc:vtcOf(number,date),cardsIn:cardDates.has(date)})
    :finalStaffDay({date,today,attendance:finalOf.get(number+'|'+date)||null,holiday})||staffDay({date,today,punch,holiday,od:odOf(number,date),vtc:vtcOf(number,date),sanction:sanctionOf.get(number+'|'+date)||null,rules});
   // Owner, 3 Dec 2026 ("Haan, P karo"): a day HR Pulse locked as A over a single punch is a single punch too, so in the
   // months of the rule above it is P like every other single punch. Only the punch is looked at; HR Pulse's mark is kept in asPresent.
   if(day.final&&!day.single&&presentUpTo&&date.slice(0,7)<=presentUpTo&&punchMark(punch,rules,date)==='MP')day={...day,single:true};
   if(category===STAFF)day=outOnlyAsPresent(day,punch,date);
   day=asPresent(day,date,presentUpTo);
   day=halfDayAsPresent(day,hdPresent);
   if(category===STAFF)day=shortPunchPresent(day,punchOf.get(number+'|'+date)||(day.final?lockedPunchOf.get(number+'|'+date):null)||null,shortLimit);
   // A live Present ↔ Absent correction (owner, 4 Dec 2026; shared/roster-correction.mjs), before leave and the counts.
   day=correctedDay(day,correctionOf.get(number+'|'+date));
   // HR's OT edit of a driver's day (owner, 6 Dec 2026; shared/roster-ot-edit.mjs): only lowers the trip cards' OT.
   if(category===DRIVER)day=editedOtDay(day,otEditOf.get(number+'|'+date));
   // A day decided on Site Sheet vs Trip Card with the Director OTP (owner, 15 Dec 2026): P, P + OT, A or OT removed, on this
   // roster only. A correction or an OT edit made on the roster after it wins.
   const decision=sheetDecisionOf.get(number+'|'+date);
   if(decisionStands(decision,correctionOf.get(number+'|'+date),otEditOf.get(number+'|'+date)))day=decidedDay(day,decision);
   if(account){
    const lockedA=Boolean(day.final)&&day.hrMark==='A'&&day.mark==='A',found=day.mark==='A'&&(!day.final||lockedA)?leaveOf(number,date):null,leave=lockedA&&!leaveBeatsLockedA(found)?null:found;
    if(leave){const decided=leaveDecision(leave,account);day=decided?{...day,mark:decided.mark,leaveId:String(leave.id),...(decided.beyond?{plBeyond:true}:{}),...(lockedA?{leaveOverLockedA:true}:{}),note:lockedA?`${text(day.note)} · leave approved in HR Pulse (${text(leave.reason)}) wins over the locked A · ${decided.why}`:`Leave: ${text(leave.reason)} · ${decided.why}`}
     :{...day,leaveId:String(leave.id),note:`${text(day.note)} · half-day leave approved in HR Pulse (${text(leave.reason)}): not a whole paid day, the day stays ${day.mark}`};}
    // A public holiday not worked inside paid leave is PL, never PH (hard rule, owner, 5 Dec 2026): holidayInLeave.
    else if(day.mark==='PH'){
     const around=leaveOf(number,date),decided=holidayInLeave(around,account);
     if(decided)day={...day,mark:decided.mark,leaveId:String(around.id),holidayInLeave:true,...(decided.beyond&&account.plBalance?{plBeyond:true}:{}),
      note:`${text(day.note)} · public holiday inside paid leave (${text(around.reason)}): ${decided.mark==='L'?'counted as PL':'A'} · ${decided.why}`};
    }
    // HR Pulse locks the holiday inside paid leave as PL itself (caliber-hr, the same rule): a PL day like the others.
    else if(day.final&&day.hrMark==='PL'&&holiday)day={...day,holidayInLeave:true,
     note:`${text(day.note)} · ${text(holiday.name)||'public holiday'} inside paid leave: counted as PL, in the 10 PL days of the month`};
    // On the PL balance, a leave day HR Pulse locked (its holiday too) is paid from the balance (A beyond it, A with no
    // balance). HR Pulse locked approved leave as "L" before it had the "PL" mark, so both are leave days here: on
    // 6 Dec 2026 Gauri Pauni OC (236 days) and Dudhichua East OC (152 days) still paid every day locked as "L" with no
    // balance and no limit, while the other sites showed A. A comp off (CO) is not leave from the balance.
    if(account.plBalance&&day.final&&LOCKED_LEAVE.has(day.hrMark)&&day.mark==='L'){
     const decided=account.decide('hr:final');day=decided.mark==='L'?{...day,note:`${text(day.note)} · ${decided.why}`}:{...day,mark:'A',plBeyond:true,note:`${text(day.note)} · ${decided.why}`};
    }
   }
   // At most 10 PL days a month, the holiday inside the leave included (owner, 5 Dec 2026, evening).
   // On the PL balance there is no 10-day limit (the balance is the limit).
   if(!account?.plBalance){
    day=capPaidLeave(day,plTaken,plMax);
    if(day.plCapped&&account&&day.leaveId)account.unpay(day.leaveId);
    if(day.mark==='L')plTaken++;
   }
   if(account)account.present(day.mark);
   const passes=gateOf.get(number+'|'+date)||[];
   if(passes.length){
    const minutes=passes.filter(personalPass).reduce((sum,g)=>sum+(Number(g.minutes)||0),0),cut=gatePassCut(day.mark,minutes,gatePassRule);
    const times=passes.map(g=>`${text(g.out)}–${text(g.back)}${personalPass(g)?'':` ${text(g.type)||'official'}, not cut`}`).join(', ');
    day={...day,gatePass:{minutes,cut},note:`${text(day.note)} · Gate pass ${times} (${minutes} min Personal)${cut?`: ${cut} day cut`:': not cut'}`};
    gateMinutes+=minutes;gateCut=round2(gateCut+cut);
   }
   marks[date]=day;otDays+=day.ot||0;
  }
  const joining=joiningOf({hr:joinedOf.get(number),earlier:earlierOf.has(number)});
  Object.assign(marks,unpaidHolidayAsAbsent(creditHolidays(marks,days,monthBefore.get(number)||null,joining.date,joining.label)));
  // noPh: the employee numbers on the site's No-PH list (noPhDays).
  const onNoPh=noPh instanceof Set&&noPh.has(number);
  if(onNoPh){
   Object.assign(marks,noPhPresence(marks,days,monthBefore.get(number)||null,(date,around)=>{
    const leave=leaveOf(number,around);
    if(leave)return holidayInLeave(leave,account);
    if(!account)return null;
    const decided=account.decide('hr:final');
    return decided.mark==='L'?{mark:'L',why:decided.why}:{mark:'A',beyond:true,why:`no PL balance left for the holiday: A, not paid · ${decided.why}`};
   }));
   Object.assign(marks,noPhDays(marks));
  }
  const counts=countMarks(marks),entered=category===STAFF&&STAFF_OT_PAID?otOf.get(number):null;
  if(entered)otDays=Number(entered.days)||0;
  return {number,employeeId:employeeIdOf(number),name:text(person?.name)||text(line?.employeeName),designation:text(person?.designation)||text(line?.category),category,
   listed:Boolean(person),days:marks,counts,payableDays:Math.max(0,round2(payableDays(counts)-gateCut)),gatePassMinutes:gateMinutes,gatePassCut:gateCut,otDays,phWorkedDays:counts['PH-W']||0,openIssues:openIssues(counts),
   // On the No-PH list a PH-P is a normal salary day: it stays in the working days, not in the PH day column.
   ...dayTotals(Math.max(0,round2(payableDays(counts)-gateCut)),counts['PH-W']||0,onNoPh?0:counts['PH-P']||0),
   ...(account?{leave:account.closing()}:{}),
   joinedOn:joining.date,joinedFrom:joining.from,
   ...(onNoPh?{noPh:true}:{}),
   ...(entered?{otEntry:{by:text(entered.name)||text(entered.by),reason:text(entered.reason),at:entered.at||null}}:{})};
 }).sort((a,b)=>(a.category===b.category?0:a.category===DRIVER?-1:1)||a.name.localeCompare(b.name)||a.number.localeCompare(b.number,undefined,{numeric:true}));
 const pendingDates=days.filter(date=>(!today||date<=today)&&!lockedSet.has(date));
 return {site,month,days,people:rows,pendingDates,summary:rosterSummary(rows,{pendingDates,month,today}),
  holidays:days.map(date=>{const h=holidayOn(holidays,site,date);return h&&{date,name:h.name,scope:h.scope};}).filter(Boolean)};
}

// Step 1's line of a site: both rosters, what is open, and the payable total.
export function rosterSummary(rows,{pendingDates=[],month,today}={}){
 const of=category=>rows.filter(r=>r.category===category),sum=(list,pick)=>round2(list.reduce((total,r)=>total+(pick(r)||0),0));
 const drivers=of(DRIVER),staff=of(STAFF),count=(list,mark)=>sum(list,r=>r.counts[mark]);
 return {drivers:drivers.length,staff:staff.length,people:rows.length,
  present:count(rows,'P'),phWorked:count(rows,'PH-W'),phPaid:count(rows,'PH-P'),od:count(rows,'OD'),paidLeave:count(rows,'L'),unpaidLeave:count(rows,'LWP'),halfDays:count(rows,'HD'),holidays:count(rows,'PH'),vtc:count(rows,'VTC'),absent:count(rows,'A'),
  missPunch:count(staff,'MP'),pendingDays:pendingDates.length,
  payableDays:sum(rows,r=>r.payableDays),...dayTotals(sum(rows,r=>r.payableDays),count(rows,'PH-W'),sum(rows,r=>r.noPh?0:r.counts['PH-P'])),gatePassCut:sum(rows,r=>r.gatePassCut),otDays:sum(rows,r=>r.otDays),
  // What stops each roster from being marked final.
  roster1Open:pendingDates.length,roster2Open:count(staff,'MP'),monthEnded:month&&today?monthEnded(month,today):false};
}

// ---- Final from HR, lock for salary, Director unlock ----
// state: the saved line of the site and month ({roster1,roster2,lockedAt}), summary: rosterSummary of the live roster.
// Returns why a step is refused, or '' when it may be done.
export function finalRefusal(roster,state,summary){
 if(state?.lockedAt)return 'This roster is locked for salary. A Director unlocks it with an OTP.';
 if(roster!==1&&roster!==2)return 'Choose Roster 1 or Roster 2.';
 if(!summary.monthEnded)return 'The month has not ended yet. A roster is marked final after its last day.';
 if(roster===1&&summary.roster1Open)return `${summary.roster1Open} day${summary.roster1Open===1?' is':'s are'} not locked by the Directors yet on Attendance Approval (Trip Cards). Roster 1 is final only when every day of the month is locked.`;
 if(roster===2&&summary.roster2Open)return `${summary.roster2Open} miss punch${summary.roster2Open===1?' is':'es are'} still to be decided. Roster 2 is final only when none is left.`;
 return '';
}
// The miss punches that stop Roster 2 (owner, 30 Nov 2026: pressing "15 miss punches" shows who they are): every day of
// other staff still MP, one line each, by name then date. The same days roster2Open counts.
export function openMissPunches(people=[]){
 return people.filter(person=>person.category===STAFF).flatMap(person=>Object.entries(person.days||{}).filter(([,day])=>day?.mark==='MP')
  .map(([date,day])=>({number:person.number,employeeId:person.employeeId,name:person.name,designation:person.designation,date,
   inTime:text(day.inTime),outTime:text(day.outTime),note:text(day.note)})))
  .sort((a,b)=>a.name.localeCompare(b.name)||a.number.localeCompare(b.number,undefined,{numeric:true})||a.date.localeCompare(b.date));
}

export function lockRefusal(state,summary){
 if(state?.lockedAt)return 'This roster is already locked for salary.';
 if(!summary.monthEnded)return 'The month has not ended yet.';
 if(!state?.roster1)return 'Roster 1 (drivers and operators) is not marked final from HR yet.';
 if(!state?.roster2)return 'Roster 2 (other staff) is not marked final from HR yet.';
 if(summary.roster1Open||summary.roster2Open)return 'An open issue came back after the rosters were marked final (a day unlocked, or a new single punch). Clear it, then lock.';
 return '';
}

// What goes to payroll once the roster is locked: one line per employee.
export const salaryLines=roster=>roster.people.map(p=>({employeeId:p.employeeId,number:p.number,name:p.name,designation:p.designation,category:p.category,
 present:p.counts.P||0,phWorked:p.phWorkedDays,phPaid:p.counts['PH-P']||0,od:p.counts.OD||0,paidLeave:p.counts.L||0,unpaidLeave:p.counts.LWP||0,halfDays:p.counts.HD||0,holidays:p.counts.PH||0,vtc:p.counts.VTC||0,absent:p.counts.A||0,
 payableDays:p.payableDays,gatePassMinutes:p.gatePassMinutes||0,gatePassCut:p.gatePassCut||0,otDays:p.otDays,phWorkedDays:p.phWorkedDays}));

// The user-wise report of single-punch decisions, for audit: who sanctioned how many, and every decision under it.
// rows: every decision ever made (a later decision on the same day replaces an earlier one; both are listed).
export function sanctionReport(rows=[]){
 const users=new Map();
 for(const row of rows){
  const key=text(row.by).toLowerCase();
  const user=users.get(key)||users.set(key,{login:key,name:text(row.name)||key,decisions:0,present:0,halfDay:0,absent:0,replaced:0,lines:[]}).get(key);
  user.decisions++;user[row.decision==='P'?'present':row.decision==='HD'?'halfDay':'absent']++;if(row.replaced)user.replaced++;
  user.lines.push(row);
 }
 return [...users.values()].sort((a,b)=>b.decisions-a.decisions||a.name.localeCompare(b.name));
}

export function unlockOtpText({site,month,requestedBy,reason,otp,minutes}){
 return ['🔓 PULSE-II · SALARY ROSTER UNLOCK',
  `${requestedBy} asks to unlock the Final Attendance Roster of ${site} · ${monthLabel(month)}, which is locked for salary.`,
  `Reason: ${reason}`,'',
  `OTP: ${otp}`,
  `Valid for ${minutes} minutes, one use. Give it only if this roster should be opened again; after a change both rosters are marked final and locked again.`].join('\n');
}

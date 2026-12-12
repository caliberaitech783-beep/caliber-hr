// Leave Master, for other staff (owner, 28 Nov 2026): "for OB staff apart from driver / operater staff on a pro data basis
// ... it will be 50 in total as 365/50 and for 12 months will be the logic as per the attendence. and the user can take at
// a time 12 leave, more than 12 will be consider as leave", then "yes only for OB, It can be any category" and "create the
// master for it in OB/coal and build it".
//   - Who: other staff (not drivers or operators) of a site, in any category. A driver or operator is judged by the trip card.
//   - The rule is kept per work type, OB and Coal, and every site is one of the two (all sites are OB until an administrator
//     says otherwise). OB starts at 50 leaves a year, 12 at one time; Coal has no paid leave until its rule is entered.
//   - Earning is on attendance: every day present earns per-year ÷ 365 of a leave (50 ÷ 365: one leave for 7.3 days present).
//     Present for earning = P, PH-W and OD a day each, HD half a day. A leave day itself earns nothing.
//   - Using: a leave day with no punch is paid (mark L) while a whole leave is in the balance and fewer than "at one time"
//     days of that leave are already paid; every other day of it is unpaid (mark LWP).
//   - The leave year is the calendar year, January to December (owner, 28 Nov 2026: "leave will be for calender year wise");
//     the first one starts with the roster, 1 November 2026, at zero, and each new year starts at zero.
//   - A person moved to another site takes the balance along: "his balance leave should be transfered to that site".
//   - The rule and a site's work type change only with a Director's OTP: "make this changes with director OTP only".
// The Final Attendance Roster applies this day by day (shared/final-roster.mjs); this file holds the pure rules,
// server/routes/leave-master.mjs the tables and routes, src/leave-master.jsx the screen.
import {daysBetween,daySpan,addDays,realDate} from './attendance-masters.mjs';

export const WORK_TYPES=Object.freeze(['OB','Coal']);
export const DEFAULT_WORK_TYPE='OB';
export const DEFAULT_RULES=Object.freeze({OB:Object.freeze({perYear:50,maxAtOnce:12}),Coal:null});
export const YEAR_DAYS=365;
export const LEAVE_START='2026-11-01';
export const LEAVE_MAX_DAYS=92;
export const LEAVE_AHEAD_DAYS=60;
export const LEAVE_REASON_MIN=5;
export const RULE_REASON_MIN=10;
const text=value=>String(value??'').trim();
const round2=n=>Math.round(n*100)/100;

export const workTypeOf=value=>WORK_TYPES.find(type=>type.toLowerCase()===text(value).toLowerCase())||'';
// A rule as entered: {error} or {workType, perYear, maxAtOnce}. perYear 0 = no paid leave for that work type.
export function checkRule(body={}){
 const workType=workTypeOf(body.workType),perYear=Number(body.perYear),maxAtOnce=Number(body.maxAtOnce);
 if(!workType)return {error:'Choose OB or Coal.'};
 if(!Number.isInteger(perYear)||perYear<0||perYear>YEAR_DAYS)return {error:`Leaves a year is a whole number from 0 to ${YEAR_DAYS}.`};
 if(perYear>0&&(!Number.isInteger(maxAtOnce)||maxAtOnce<1||maxAtOnce>perYear))return {error:'Leaves at one time is a whole number from 1 up to the leaves a year.'};
 return {workType,perYear,maxAtOnce:perYear>0?maxAtOnce:0};
}
// The rule in force: the saved one, else the default; null = no paid leave.
export function ruleFor(workType,saved={}){
 const rule=Object.hasOwn(saved,workType)?saved[workType]:DEFAULT_RULES[workType];
 return rule&&Number(rule.perYear)>0?{perYear:Number(rule.perYear),maxAtOnce:Number(rule.maxAtOnce)}:null;
}
export const ruleText=rule=>rule?`${rule.perYear} a year · ${rule.maxAtOnce} at one time · 1 leave for ${round2(YEAR_DAYS/rule.perYear)} days present`:'No paid leave';

// The leave year of a month (YYYY-MM): the calendar year, never before the roster's first month.
export function leaveYear(month){
 const year=Number(text(month).slice(0,4)),from=`${year}-01`,first=LEAVE_START.slice(0,7);
 return {from:from<first?first:from,to:`${year}-12`,label:`January to December ${year}`};
}
export const previousMonth=month=>{const m=Number(month.slice(5,7)),y=Number(month.slice(0,4));return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`;};
// The month before, when it is in the same leave year; '' when this month opens the leave year.
export const carryFrom=month=>{const prior=previousMonth(month);return prior>=leaveYear(month).from?prior:'';};

// What a mark earns towards leave, in days present.
const EARNS={P:1,'PH-W':1,OD:1,HD:0.5};
export const earnShare=mark=>EARNS[mark]||0;
export const earnedLeave=(daysPresent,rule)=>rule?daysPresent*rule.perYear/YEAR_DAYS:0;

// A leave as entered: {error} or {from,to,days,reason}.
export function checkLeaveEntry(body={},{today}={}){
 const from=text(body.fromDate),to=text(body.toDate),reason=text(body.reason).replace(/\s+/g,' ').slice(0,500);
 if(!realDate(from)||!realDate(to))return {error:'Select the From and To dates.'};
 if(to<from)return {error:'To date cannot be before From date.'};
 if(from<LEAVE_START)return {error:'Leave is kept from 1 November 2026.'};
 if(today&&to>addDays(today,LEAVE_AHEAD_DAYS))return {error:`Leave can be entered up to ${LEAVE_AHEAD_DAYS} days ahead.`};
 if(daySpan(from,to)>LEAVE_MAX_DAYS)return {error:`One leave can cover up to ${LEAVE_MAX_DAYS} days.`};
 if(reason.length<LEAVE_REASON_MIN)return {error:'Write the reason for the leave.'};
 return {from,to,days:daySpan(from,to),reason};
}
export const leaveMonths=record=>[...new Set(daysBetween(record.from,record.to).map(day=>day.slice(0,7)))];

// The running leave account of one person through a month. opening: what the months before of the leave year left
// ({earnedDays, paidTaken, spellPaid:{<leave id>: days already paid}}), or nothing.
// decide(leaveId) → 'L' (paid) or 'LWP' (unpaid, with why); present(mark) adds what a day earns AFTER the day is judged,
// so a leave is paid only from what was earned before it.
export function leaveAccount(rule,opening=null){
 let earnedDays=Number(opening?.earnedDays)||0,paidTaken=Number(opening?.paidTaken)||0,monthPaid=0,monthUnpaid=0;
 const spellPaid={...(opening?.spellPaid||{})};
 const balance=()=>earnedLeave(earnedDays,rule)-paidTaken;
 return {
  decide(leaveId){
   const id=String(leaveId),already=spellPaid[id]||0,whole=Math.floor(balance()+1e-9);
   if(!rule){monthUnpaid++;return {mark:'LWP',why:'no paid leave is set for this site\'s work type'};}
   if(already>=rule.maxAtOnce){monthUnpaid++;return {mark:'LWP',why:`${rule.maxAtOnce} days of this leave are already paid, the most at one time`};}
   if(whole<1){monthUnpaid++;return {mark:'LWP',why:`no whole leave in the balance (${round2(balance())})`};}
   spellPaid[id]=already+1;paidTaken++;monthPaid++;
   return {mark:'L',why:`paid leave ${already+1} of this leave; balance after it ${round2(balance())}`};
  },
  // Whether decide() would pay a day of this leave now, without deciding it (a public holiday inside the leave,
  // shared/final-roster.mjs holidayInLeave: an unpaid leave day never takes the place of the holiday).
  wouldPay(leaveId){return Boolean(rule)&&(spellPaid[String(leaveId)]||0)<rule.maxAtOnce&&Math.floor(balance()+1e-9)>=1;},
  // A day decide() paid that the roster then turned to A (10 PL days a month, shared/final-roster.mjs): not paid after all.
  unpay(leaveId){const id=String(leaveId);if(spellPaid[id]>0){spellPaid[id]--;paidTaken--;monthPaid--;monthUnpaid++;}},
  present(mark){earnedDays+=earnShare(mark);},
  closing(){return {earnedDays:round2(earnedDays),earned:round2(earnedLeave(earnedDays,rule)),paidTaken,balance:round2(balance()),monthPaid,monthUnpaid,spellPaid};},
 };
}

// PL balance from HR Pulse (owner, 5 Dec 2026: "If a person is having, for example, 15 paid leaves available ... I want
// to remove that rule [10 PL a month]. Now the rule is, if he has 15 paid leaves, he is allowed to take complete 15. And if
// he goes to 17 leaves, then his payment will go for 2 absent"; asked, he chose the balance HR keeps in HR Pulse Leave
// Allocation, the 10-day limit kept until HR has loaded the balances, the holiday inside the leave free of the balance,
// and no "at one time" limit). The account of one person through a month: `allocated` is the PL balance HR Pulse holds
// for the leave year (the balance on the first day of the first month the rule is on); opening is what the earlier
// months of the leave year left under this rule ({plBalance:true, paidTaken}); anything else starts the count at zero.
// decide() pays a leave day from the balance (L) while a whole day is left, else A (beyond the balance).
// Owner, 5 Dec 2026 ("it should check user balance leave ... if leave is not balance than it should consider as A";
// asked, he chose "from December", for everyone): a person with no balance line in HR Pulse gets this account with 0
// (noBalance), so every paid leave day is A, note "no PL balance in HR Pulse Leave Allocation".
export function plBalanceAccount(allocated,opening=null,{noBalance=false}={}){
 const start=round2(Math.max(0,Number(allocated)||0));
 let paidTaken=opening?.plBalance?Number(opening.paidTaken)||0:0,monthPaid=0,monthUnpaid=0;
 const balance=()=>start-paidTaken,whole=()=>Math.floor(balance()+1e-9)>=1;
 return {
  plBalance:true,
  decide(){
   if(!whole()){monthUnpaid++;return {mark:'A',beyond:true,why:noBalance?'no PL balance in HR Pulse Leave Allocation: A, not paid'
    :`beyond the PL balance (${start} in HR Pulse Leave Allocation): A, not paid`};}
   paidTaken++;monthPaid++;
   return {mark:'L',why:`paid from the PL balance; ${round2(balance())} left`};
  },
  wouldPay(){return whole();},
  unpay(){},
  present(){},
  closing(){return {plBalance:true,allocated:start,paidTaken,balance:round2(balance()),monthPaid,monthUnpaid};},
 };
}

// The message a Director gets with the OTP for a change of the rule or of a site's work type.
export function changeText(change){
 return change.what==='rule'?`leave rule of ${change.workType}: ${ruleText(change.from)} → ${ruleText(Number(change.perYear)>0?{perYear:change.perYear,maxAtOnce:change.maxAtOnce}:null)}`
  :`work type of ${change.site}: ${change.from} → ${change.workType}`;
}
export function changeOtpText({change,requestedBy,reason,otp,minutes}){
 return ['🔐 PULSE-II · LEAVE MASTER CHANGE',
  `${requestedBy} asks to change the ${changeText(change)}.`,
  `Reason: ${reason}`,'',
  `OTP: ${otp}`,
  `Valid for ${minutes} minutes, one use. Give it only if this change should be made; it applies to every month not locked for salary yet.`].join('\n');
}

// How one leave would split if it started now with this balance: for the form's hint. Days with a punch are not known
// ahead, so every day of it is taken as a leave day.
export function previewSplit({days,balance,rule}){
 if(!rule)return {paid:0,unpaid:days};
 const paid=Math.max(0,Math.min(days,rule.maxAtOnce,Math.floor(Number(balance)+1e-9)));
 return {paid,unpaid:days-paid};
}

// Present ↔ Absent corrections on the Final Attendance Roster (owner, 4 Dec 2026).
// "One of my employee punches in and goes to duty at mines and punches out, but his boss tells to put him absent ... the
// site HR head can put any present into absent, and specify the reason with remark. And if that absent has to be revoked,
// it has to be only revoked by Mohit Chadda's OTP." Later the same day: "Allow present to be made absent for the month of
// Nov, unlock first and then change to be allowed. From P to A is allowed without OTP and A to P only with Mohit Chadda OTP",
// with the two reason lists below, "yes for them also" (drivers and operators) and "make the OTP last for 60 min".
//   P → A: saved at once, no OTP. A reason of the list and a remark are kept.
//   A → P: an OTP goes to Mohit Chadda and, since 5 Dec 2026, Manish Chadda (logins mohitchadda, manishchadda; owner: "add
//          Manish Chadda along with my no for all the critical OTPs ... but OTP to Mohit and Manish only"): one OTP to both,
//          either may give it. Six digits, 60 minutes, single use, five wrong attempts.
//          This is also the only way a P → A correction is taken back.
// On a month locked for salary the correction is saved and waits for the re-run of the month's salary (owner, 5 Dec 2026);
// only a month whose bank file went to the bank is closed to it (server/routes/final-roster.mjs).
// The correction sits on the roster's day (drivers, operators and other staff alike); the trip card, its trips and hours
// and the machine punches stay as they are. One live correction per person and day; every earlier one is kept for audit.
// The critical OTPs (this one, PH Master, the No-PH and Mess exemption lists, HR Pulse's Absent → Present) all read these two.
export const CORRECTION_OTP_LOGINS=Object.freeze(['mohitchadda','manishchadda']);
export const CORRECTION_OTP_NAME='Mohit Chadda / Manish Chadda';
const OTP_PEOPLE=Object.freeze({mohitchadda:'Mohit Chadda',manishchadda:'Manish Chadda'});
// The people an OTP really went to, by name (a request sent before 5 Dec 2026 went to Mohit Chadda alone): 'Mohit Chadda / Manish Chadda'.
export const otpPeopleNames=(logins=[])=>[...new Set((logins||[]).map(login=>String(login||'').trim().toLowerCase()).filter(login=>OTP_PEOPLE[login]))].map(login=>OTP_PEOPLE[login]).join(' / ');
export const CORRECTION_OTP_MINUTES=60;
export const CORRECTION_REMARK_MIN=10;
export const CORRECTION_REASONS=Object.freeze({
 A:Object.freeze([
  'The employee was incorrectly marked Present but did not report for duty, as verified by the Shift In-charge.',
  'The employee left the workplace without permission before the end of the shift or before the scheduled OUT time. In such cases, the HOD must verify and approve the correction before proceeding.',
  'The employee reported for duty but left the workplace without permission and did not complete the scheduled working hours.',
  'The employee\'s attendance was recorded against the wrong shift or date.',
  'The employee had approved leave, but was incorrectly marked Present in the system.',
  'The employee did not report for duty, but was incorrectly marked Present due to a technical or manual error.']),
 P:Object.freeze([
  'The employee was present on duty but missed the biometric punch. Attendance must be verified by the Shift In-charge.',
  'The employee was assigned official duties outside the site (training or office work), supported by an approved duty order.',
  'The employee\'s biometric punch was not recorded due to a technical issue with the biometric machine or server.',
  'The employee\'s shift or duty roster was changed, but the changes were not updated in the system.',
  'The employee punched in using the wrong biometric machine, resulting in the attendance record not being updated.',
  'The biometric punch record is unavailable, but the Shift In-charge has verified the employee\'s presence.'])});
// The marks a correction starts from: Present or Half day → A; Absent → P.
export const CORRECTION_FROM=Object.freeze({A:Object.freeze(['P','HD']),P:Object.freeze(['A'])});
export const correctionTarget=mark=>CORRECTION_FROM.A.includes(mark)?'A':CORRECTION_FROM.P.includes(mark)?'P':'';
// The mark a correction starts from: a public holiday not paid is shown A (final-roster.mjs unpaidHolidayAsAbsent) but is
// still a holiday (phMark 'PH'), so it is never offered or taken as an Absent to make Present.
export const correctionMark=day=>String(day?.phMark||day?.mark||'');
export const correctionNeedsOtp=to=>to==='P';
export const correctionExpiresAt=(now=Date.now())=>new Date(now+CORRECTION_OTP_MINUTES*60000).toISOString();

const text=value=>String(value??'').trim();
// What stops a correction of a day whose mark is `mark` to `to`, or ''.
export function correctionRefusal({mark,to,reason,remark}){
 if(to!=='A'&&to!=='P')return 'Choose Present to Absent or Absent to Present.';
 if(!CORRECTION_FROM[to].includes(mark))return to==='A'?`Only a Present (P) or Half day (HD) day is made Absent here. This day is ${mark||'not marked'}.`:`Only an Absent (A) day is made Present here. This day is ${mark||'not marked'}.`;
 if(!CORRECTION_REASONS[to].includes(text(reason)))return 'Choose the reason from the list.';
 if(text(remark).length<CORRECTION_REMARK_MIN)return `Write the remark (at least ${CORRECTION_REMARK_MIN} letters). It is kept for audit.`;
 return '';
}
// The roster's day with its live correction: {to,reason,remark,by,name,at,approvedBy?}. A correction whose starting mark
// is no longer the day's mark (the card or the punch changed since) changes nothing.
export function correctedDay(day,fix){
 if(!day||!fix||!CORRECTION_FROM[fix.to]?.includes(day.mark))return day;
 const who=text(fix.name)||text(fix.by),otp=fix.to==='P'?` with the OTP of ${CORRECTION_OTP_NAME}`:'';
 return {...day,mark:fix.to,...(fix.to==='A'?{ot:0}:{}),corrected:{from:day.mark,to:fix.to,reason:text(fix.reason),remark:text(fix.remark),by:who,at:fix.at||null},
  note:`${text(day.note)} · ${day.mark} made ${fix.to} by ${who}${otp}: ${text(fix.reason)} Remark: ${text(fix.remark)}`.replace(/^ · /,'')};
}
// One OTP for many Absent to Present days of a site: every day is named (the first CORRECTION_OTP_LINES; the rest counted).
export const CORRECTION_BATCH_MAX=100;
export const CORRECTION_OTP_LINES=25;
const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
// money: correctionLoss(...) of the days (the tentative loss is told to the Directors with the OTP); each day may carry its
// scheme, written in brackets after the name; pdf: the full list goes with the message as a PDF; again: an OTP sent again.
export function correctionBatchOtpText({site,requestedBy,otp,present=[],absent=0,money=null,pdf=false,again=false}){
 const shown=present.slice(0,CORRECTION_OTP_LINES),more=present.length-shown.length,reasons=[...new Set(present.map(p=>text(p.reason)))],remarks=[...new Set(present.map(p=>text(p.remark)))];
 return ['Pulse-II Final Attendance Roster',`Absent → Present · ${present.length} day${present.length===1?'':'s'} · ${site}`,`Asked by: ${requestedBy}`,...(again?['OTP SENT AGAIN: the earlier OTP of this request no longer works.']:[]),'',
  ...shown.map((p,i)=>`${i+1}. ${dmy(p.date)} · ${p.employee}${p.scheme?` (${p.scheme})`:''}`),...(more>0?[`… and ${more} more`]:[]),'',
  ...reasons.map(r=>`Reason: ${r}`),...remarks.map(r=>`Remark: ${r}`),...(absent?[`(${absent} Present → Absent day${absent===1?' was':'s were'} saved with this request, without an OTP.)`]:[]),
  ...(money?.days?['',correctionLossWords(money),CORRECTION_LOSS_NOTE]:[]),...(pdf?['The full list, person by person with the scheme and the loss, is in the PDF sent with this message.']:[]),'',
  `OTP: ${otp}`,`Valid ${CORRECTION_OTP_MINUTES} minutes, single use. This ONE OTP makes all ${present.length} day${present.length===1?'':'s'} Present. Give it only if every day above should be Present.`].join('\n');
}
export const correctionOtpText=({site,date,employee,requestedBy,reason,remark,otp,scheme='',money=null,again=false})=>
 `Pulse-II Final Attendance Roster\nAbsent → Present\n${site} · ${date}\n${employee}${scheme?` (${scheme})`:''}\nAsked by: ${requestedBy}${again?'\nOTP SENT AGAIN: the earlier OTP of this request no longer works.':''}\nReason: ${reason}\nRemark: ${remark}${money?.days?`\n${correctionLossWords(money)}\n${CORRECTION_LOSS_NOTE}`:''}\n\nOTP: ${otp}\nValid ${CORRECTION_OTP_MINUTES} minutes, single use. Give it only if this day should be Present.`;

// ---- Scheme, tentative loss, resend and cancel (owner, 7 Dec 2026) ----
//   "in the bracket of the name ... it should show the category it is, whether it is a HPC payment, non-HPC payment, and
//    what is the loss to the organization if we are passing this ... you have not given the option to resend the OTP ...
//    also attach a pdf with this to read."
// The scheme is the salary master's (HPC, Non-HPC, Site Staff). The loss of an Absent day made Present is one day at the
// person's own per-day rate of that month (HPC: the wage rate of the skill; Non-HPC and Site Staff: fixed salary ÷ the
// month's days), as Site Sheet vs Trip Card counts it. Tentative: PF, OT, ex-gratia, mess and deductions are not counted.
// pay: {employee number: {scheme:'HPC'|'FIX'|'SITE', rate: rupees a day}}; a person with no usable salary line has no rate.
// The amount goes to Mohit / Manish Chadda with the OTP; on the screen only to a login that may see the site's salary.
export const CORRECTION_SCHEME_LABEL=Object.freeze({HPC:'HPC',FIX:'Non-HPC',SITE:'Site Staff'});
export const NO_SCHEME='Scheme not set';
export const correctionScheme=code=>CORRECTION_SCHEME_LABEL[code]||NO_SCHEME;
export const correctionRupees=amount=>'₹'+Math.round(Number(amount)||0).toLocaleString('en-IN');
// {days,loss,unknown,schemes:[{label,days,loss}]} of the Absent to Present days in items ([{number}]).
export function correctionLoss(items,pay={}){
 const by=new Map();let loss=0,unknown=0;
 for(const item of items||[]){
  const line=pay?.[item.number]||{},label=correctionScheme(line.scheme),rate=Number(line.rate)>0?Number(line.rate):0;
  const sum=by.get(label)||{label,days:0,loss:0};
  sum.days++;sum.loss+=rate;by.set(label,sum);loss+=rate;if(!rate)unknown++;
 }
 const order=[...Object.values(CORRECTION_SCHEME_LABEL),NO_SCHEME];
 return {days:(items||[]).length,loss:Math.round(loss),unknown,schemes:[...by.values()].map(s=>({...s,loss:Math.round(s.loss)})).sort((a,b)=>order.indexOf(a.label)-order.indexOf(b.label))};
}
export const correctionLossWords=money=>!money?.days?'':[`Tentative loss to the company if passed: ${correctionRupees(money.loss)} for ${money.days} day${money.days===1?'':'s'}`,
 money.schemes.length?`(${money.schemes.map(s=>`${s.label} ${s.days} day${s.days===1?'':'s'} ${correctionRupees(s.loss)}`).join(', ')})`:'',
 money.unknown?`· ${money.unknown} day${money.unknown===1?'':'s'} with no salary line, not counted`:''].filter(Boolean).join(' ');
export const CORRECTION_LOSS_NOTE='One day at the person\'s own per-day rate. PF, OT, ex-gratia, mess and deductions are not counted.';

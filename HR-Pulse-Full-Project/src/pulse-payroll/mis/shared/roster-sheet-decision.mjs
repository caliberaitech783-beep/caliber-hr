// Site Sheet vs Trip Card: a mismatch line is decided for the Final Attendance Roster only (owner, 15 Dec 2026).
//   "here i dont need the punches i only need present absent and OT means double duty and give power here whether to make
//    that A to P or give double duty to that OT ... that attendence should only be seen in final attendence roster in HR",
// then, to the three points put to him (more OT than the trip cards only with the Director OTP and only here; a change sits on
// the roster day only; Remove OT offered too): "Yes, as recommended".
//
// The person deciding picks, line by line, what the day becomes:
//   P     A → P          one day, no OT
//   POT   → P + OT       double duty: one day and one OT day (paid at the person's own day rate, as every OT day)
//   A     → A            not paid
//   NOOT  P + OT → P     the OT of the day is taken off, the day stays present
// One OTP of Mohit Chadda / Manish Chadda (CORRECTION_OTP_LOGINS) makes every ticked line count.
//
// Where it counts: ONLY the Final Attendance Roster (buildRoster, decidedDay below), and so Salary Processing, which reads the
// roster. The trip card, its trips and hours, the batch, the register, the Trip card and logbook pages, the reports and the HR
// feed keep what the trip cards say. Site Sheet vs Trip Card reads the decisions and shows a decided day as agreed.
// A decision before 15 Dec 2026 (a Present entry, mis_hr_attendance_changes) stays as it was and is taken back as before.
//
// A decision is one person, one site, one date (mis_roster_sheet_decisions; one live line, every earlier one kept). It never
// gives OT above one day and never touches a day of leave, OD or one not locked: it only "makes sure" of what was decided.
import {CORRECTION_OTP_NAME} from './roster-correction.mjs';

// The table, made by both servers that use it (server/routes/hr-attendance-change.mjs writes it, server/routes/final-roster.mjs
// reads it), so either may start first.
export const SHEET_DECISIONS_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_roster_sheet_decisions(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,sheet_site_key TEXT NOT NULL,book_date DATE NOT NULL,
  employee_number TEXT NOT NULL,employee_id TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',decision TEXT NOT NULL CHECK(decision IN ('P','POT','A','NOOT')),
  kind TEXT NOT NULL,where_is TEXT NOT NULL DEFAULT 'here',sheet_says TEXT NOT NULL DEFAULT '',remark TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,batch_id UUID NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',sent_to TEXT[] NOT NULL DEFAULT '{}',decided_by TEXT NOT NULL,decided_at TIMESTAMPTZ NOT NULL,
  replaced_at TIMESTAMPTZ,replaced_by UUID);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_roster_sheet_decisions_live ON mis_roster_sheet_decisions(site_key,book_date,employee_number) WHERE replaced_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_roster_sheet_decisions_day ON mis_roster_sheet_decisions(site_key,book_date);
 CREATE INDEX IF NOT EXISTS mis_roster_sheet_decisions_sheet ON mis_roster_sheet_decisions(sheet_site_key,book_date);`;

const text=value=>String(value??'').trim();
export const SHEET_DECISIONS=Object.freeze({
 P:{label:'A → P',becomes:'P',days:1,ot:0},
 POT:{label:'→ P + OT (double duty)',becomes:'P + OT',days:1,ot:1},
 A:{label:'→ A',becomes:'A',days:0,ot:0},
 NOOT:{label:'P + OT → P (remove OT)',becomes:'P',days:1,ot:0},
});
export const isSheetDecision=value=>Object.hasOwn(SHEET_DECISIONS,text(value));
export const decisionLabel=value=>SHEET_DECISIONS[text(value)]?.label||text(value);
export const decisionBecomes=value=>SHEET_DECISIONS[text(value)]?.becomes||text(value);
// The kinds of Step 3 that are decided (shared/site-sheet-days.mjs DAY_KINDS). Brown (VTC) is put right where VTC Training is
// saved, never here.
//   noCard / uncounted  trip card A, sheet P (or double duty)           → P or P + OT
//   away                trip card at another site, sheet P              → P or P + OT here, and A at that site
//   card                trip card worked, sheet not P                   → A
//   moreOt              sheet double duty, trip card one duty           → P + OT
//   lessOt              sheet one duty, trip card double duty           → remove OT
export const DECISION_CHOICES=Object.freeze({noCard:['P','POT'],uncounted:['P','POT'],away:['P','POT'],card:['A'],moreOt:['POT'],lessOt:['NOOT']});
export const decisionChoices=kind=>DECISION_CHOICES[kind]||[];
// What a line is set to before anybody chooses: what the sheet says.
export function decisionDefault(line){
 const choices=decisionChoices(line?.kind);
 if(!choices.length)return '';
 if(line.double&&choices.includes('POT'))return 'POT';
 return choices[0];
}
// What the trip cards gave the day, as days and OT, by the line's kind (before the decision).
export const cardDaysOf=kind=>kind==='card'?{days:1,ot:0}:kind==='moreOt'?{days:1,ot:0}:kind==='lessOt'?{days:1,ot:1}:{days:0,ot:0};
// Days paid more (+) or less (−) by a decision of a line of that kind: (days + OT) after, less (days + OT) before. A purple line
// made present here is paid once (A at the other site): nil, unless double duty adds one.
export function decisionDayChange(kind,decision){
 const after=SHEET_DECISIONS[decision];if(!after)return 0;
 const before=kind==='away'?{days:1,ot:0}:cardDaysOf(kind);
 return after.days+after.ot-before.days-before.ot;
}
// The ops of a line: the day here, and for a purple line the day at the other site made A (so the day is paid once).
export function decisionOps(line,decision){
 if(!decisionChoices(line?.kind).includes(decision))return {error:line?.kind==='vtc'?'A VTC day is not decided here: save the VTC Training entry, or correct the sheet.':`${decisionLabel(decision)||'This'} cannot be chosen for "${text(line?.kind)}".`};
 const ops=[{where:'here',decision}];
 if(line.kind==='away'){
  const place=text(line.site);
  if(!place||/[;|]/.test(place))return {error:'The duty is at more than one other site, or its site is not known. Correct it on the trip card.'};
  ops.push({where:'away',decision:'A',site:place});
 }
 return {ops};
}

// ---- On the Final Attendance Roster ----
// The day with its live decision. It only makes sure: P / P + OT on a day not worked (A, or a holiday not worked: PH-W), the OT
// of P + OT on a day worked with none, A on a day worked (a holiday worked: PH), no OT for remove OT. Every other mark (leave,
// OD, VTC, a day not locked) is left as it is.
const WORKED=new Set(['P','PH-W','HD']),NOT_WORKED=new Set(['A','PH']);
export function decidedDay(day,decision){
 if(!day||!decision||!isSheetDecision(decision.decision))return day;
 const mark=text(day.mark),to=SHEET_DECISIONS[decision.decision],ot=Number(day.ot)||0;
 if(!WORKED.has(mark)&&!NOT_WORKED.has(mark))return day;
 let next;
 if(decision.decision==='A')next=WORKED.has(mark)?{mark:mark==='PH-W'?'PH':'A',ot:0}:null;
 else if(decision.decision==='NOOT')next=WORKED.has(mark)&&ot>0?{mark,ot:0}:null;
 else{
  const worked=WORKED.has(mark)?mark:mark==='PH'?'PH-W':'P',wantOt=to.ot;
  next=NOT_WORKED.has(mark)||mark==='HD'||(wantOt&&ot<wantOt)?{mark:worked==='HD'?'P':worked,ot:Math.max(wantOt,WORKED.has(mark)?ot:0)}:null;
 }
 if(!next)return day;
 const who=text(decision.name)||text(decision.by),otp=decision.otpFrom||CORRECTION_OTP_NAME;
 const was=mark+(ot?' + '+ot+' OT':''),now=next.mark+(next.ot?' + '+next.ot+' OT':'');
 return {...day,mark:next.mark,ot:next.ot,...(next.ot!==ot?{cardOt:ot}:{}),
  sheetDecided:{decision:decision.decision,from:was,to:now,sheetSays:text(decision.sheetSays),remark:text(decision.remark),reason:text(decision.reason),by:who,otpFrom:otp,at:decision.at||null},
  note:`${text(day.note)} · Site Sheet vs Trip Card: ${was} made ${now} by ${who} with the OTP of ${otp}${text(decision.remark)?': '+text(decision.remark):''}`.replace(/^ · /,'')};
}
// The later of a decision and a correction made on the roster itself wins: a decision older than the day's live Present ↔
// Absent correction or OT edit is not applied.
export function decisionStands(decision,...others){
 if(!decision)return false;
 const at=new Date(decision.at||0).getTime();
 return others.every(other=>!other||!other.at||new Date(other.at).getTime()<=at);
}

// ---- Words ----
const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
export const DECISION_OTP_LINES=25;
// One OTP for every line. lines: [{date,employee,kind,decision,sheetSays,site?,days}] (a purple line is said once, with the
// other site where it is made A). money: {loss,profit,unknown} of the decisions, or null.
export function decisionOtpText({site,requestedBy,reason,otp,lines=[],back=0,money=null,minutes=60,again=false}){
 const shown=lines.slice(0,DECISION_OTP_LINES),more=lines.length-shown.length,n=lines.length+back;
 const count=decision=>lines.filter(l=>l.decision===decision).length;
 const parts=Object.keys(SHEET_DECISIONS).filter(count).map(decision=>`${count(decision)} ${decisionLabel(decision)}`);
 if(back)parts.push(`${back} taken back`);
 return ['Pulse-II Site Sheet vs Trip Card → Final Attendance Roster',`${n} line${n===1?'':'s'} · ${site}`,parts.join(' · '),`Asked by: ${requestedBy}`,...(again?['OTP SENT AGAIN: the earlier OTP of this request no longer works.']:[]),'',
  ...shown.map((l,i)=>`${i+1}. ${dmy(l.date)} · ${l.employee} · sheet ${text(l.sheetSays)||'—'} → ${decisionLabel(l.decision)}${l.site?' · made A at '+l.site:''}`),...(more>0?[`… and ${more} more`]:[]),'',
  `Reason: ${reason}`,...(money&&(money.loss||money.profit)?[`Tentative loss ₹${Math.round(money.loss||0).toLocaleString('en-IN')} · tentative saving ₹${Math.round(money.profit||0).toLocaleString('en-IN')} (P = 1 day, P + OT = 2 days at each person's rate; PF and deductions not counted)`]:[]),
  'Only the Final Attendance Roster changes. The trip cards stay as they are.','',`OTP: ${otp}`,
  `Valid ${minutes} minutes, single use. This ONE OTP makes all ${n} line${n===1?'':'s'} count. Give it only if every line above is right.`].join('\n');
}

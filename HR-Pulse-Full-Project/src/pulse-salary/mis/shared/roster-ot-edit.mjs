// OT days edited by HR on the Final Attendance Roster (owner, 6 Dec 2026: "OT kam karna hai ... mujhe edit karne ka option
// dijeye"; asked, he chose the Final Roster date-wise and "HR seedha bina otp lakin ise mahine ke liye").
//   - A driver's or operator's OT of one date (the trip cards' own count, otDaysOf in shared/final-roster.mjs) is lowered
//     by HR on the roster: 1 → 0, 2 → 1 or 0. Never above what the trip cards give; the card, its trips and hours stay.
//   - Saved at once, no OTP. The reason (at least OT_EDIT_REASON_MIN letters), who and when are kept; every earlier edit of
//     the day too. Setting the day back to the cards' OT takes the edit back.
//   - Only in one month: OT_EDIT_MONTH_DEFAULT (November 2026, the month whose salary is being made). The Azure setting
//     FINAL_ROSTER_OT_EDIT_MONTH=<YYYY-MM> moves it, =off closes it.
//   - A month locked for salary takes it and it waits for the re-run, like the other fixes; a month whose bank file went
//     to the bank does not (server/routes/final-roster.mjs).
//   - If the cards later give less OT than the edit, the cards' figure stands (an edit only ever lowers).
export const OT_EDIT_MONTH_DEFAULT='2026-11';
export const OT_EDIT_REASON_MIN=10;
const text=value=>String(value??'').trim();

export function otEditMonth(env=process.env){
 const raw=text(env?.FINAL_ROSTER_OT_EDIT_MONTH??OT_EDIT_MONTH_DEFAULT).toLowerCase();
 return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)?raw:'';
}
const monthName=month=>{const d=new Date(`${month}-01T00:00:00Z`);return d.toLocaleString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});};

// The OT the trip cards give for the day, before any edit.
export const cardOtOf=day=>Number(day?.cardOt??day?.ot)||0;

// What stops an edit of a day's OT to `ot`, or ''. category: 'driver' or 'staff'.
export function otEditRefusal({date,editMonth,category,day,ot,reason}){
 if(!editMonth)return 'OT days cannot be edited now.';
 if(text(date).slice(0,7)!==editMonth)return `OT days can be edited only for ${monthName(editMonth)}.`;
 if(category!=='driver')return 'Only a driver\'s or operator\'s OT days come from the trip cards and are edited here.';
 const card=cardOtOf(day);
 if(!(card>0))return 'This day has no OT from the trip cards.';
 const n=Number(ot);
 if(!Number.isInteger(n)||n<0)return 'Choose the OT days for the day.';
 if(n>card)return `The trip cards give ${card} OT day${card===1?'':'s'} on this date. OT can only be lowered.`;
 if(text(reason).length<OT_EDIT_REASON_MIN)return `Write the reason (at least ${OT_EDIT_REASON_MIN} letters). It is kept for audit.`;
 return '';
}

// The roster's day with its live OT edit: {ot,reason,by,name,at}. Only lowers; the cards' own figure is kept as cardOt.
export function editedOtDay(day,edit){
 if(!day||!edit)return day;
 const card=Number(day.ot)||0,to=Math.max(0,Math.floor(Number(edit.ot)));
 if(!(card>0)||!Number.isFinite(to)||to>=card)return day;
 const who=text(edit.name)||text(edit.by);
 return {...day,ot:to,cardOt:card,otEdited:{from:card,to,reason:text(edit.reason),by:who,at:edit.at||null},
  note:`${text(day.note)} · OT ${card} made ${to} by ${who}: ${text(edit.reason)}`.replace(/^ · /,'')};
}

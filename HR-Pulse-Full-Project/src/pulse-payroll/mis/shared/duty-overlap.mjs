// A 12-hour Day / Night duty (any code but Shift A / B / C) whose hours fall on a Shift A / B / C duty of the same person
// and date is the same work written on two cards (owner, 2 Dec 2026, Majri OC CMLL1721: a water tanker entry of 12 hours
// beside his normal 8-hour duty showed PD+1, PN+3). The OT & Multiple Duties check holds such a day for review, the MIS-HR
// OT report and the Final Attendance Roster pay no OT for it, and the attendance register does not count it as a
// double-duty day. `sched` is the Shift Master [start, end] in ms (the duty lines of the attendance read; a Day / Night
// card at a site without Day / Night in the Shift Master takes the start and hours saved on it); without it, a 12-hour and
// an 8-hour duty of one date are taken as overlapping.
const text=value=>String(value??'').trim();
const EIGHT_HOUR=/^S[123]$/;
// twelve (owner, 2 Dec 2026; shared/duty-shift.mjs): a 12 Hrs card under Shift A / B / C, duty date from 1 Dec 2026, is
// a 12-hour duty too. It is read as a Day / Night duty is; with times, its 12 hours run from the shift's start.
const eightHour=d=>EIGHT_HOUR.test(text(d?.shift))&&d?.twelve!==true;
const span=d=>d.twelve===true?[d.sched[0],d.sched[0]+12*3600000]:d.sched;
const overlaps=(a,b)=>{
 if(Array.isArray(a?.sched)&&Array.isArray(b?.sched)&&a.sched.every(Number.isFinite)&&b.sched.every(Number.isFinite)){const x=span(a),y=span(b);return x[0]<y[1]&&y[0]<x[1];}
 return eightHour(a)!==eightHour(b);
};
// The duties of a day that are separate work: Shift A / B / C first, then a Day / Night duty only when it meets none of them.
export function separateDuties(duties){
 const kept=[];
 for(const d of [...(duties||[])].sort((a,b)=>Number(!eightHour(a))-Number(!eightHour(b))))
  if(!kept.some(k=>overlaps(k,d)))kept.push(d);
 return kept;
}

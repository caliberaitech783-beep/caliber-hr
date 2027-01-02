// Trip card OT vs Final Roster OT (owner, 9 Dec 2026: "i need the report -- in differance between final attendence roaster
// and trip card OT which is not given and marked as differance"; asked how the trip card side counts: "Yes, every duty").
//
// Trip card OT of a person's date = every duty of that date at the site after the first (P1+2 = 1, P1+2+3 = 2), whatever
// the duty shows. Roster OT = the OT day of that date as the Final Attendance Roster gives it (the snapshot of a roster
// locked for salary, else the live roster). Only the dates where the two differ are lines of the report, each with the
// reasons the roster gave less (or more), and the OT days of the difference shared out among them, so the reasons of a
// date always add up to its difference. It only reads: nothing here changes a card, the roster or pay.
import {idLabel} from './trial-id.mjs';
import {dutyShowsWork,separateDuties,lineNumber,DRIVER,STAFF} from './final-roster.mjs';

const text=value=>String(value??'').trim();

// The reasons, in the order a date is judged. The first five take the whole difference of a date; the rest share it.
export const OT_DIFF_REASONS=Object.freeze([
 ['not-on-roster','Not on this site\'s roster'],
 ['staff','Other staff on the roster (no trip card OT)'],
 ['not-locked','Day not locked by the Directors'],
 ['absent','Made Absent with the OTP'],
 ['no-work','A duty with 0 trips (VLB) or 0 hours (ELB / LMV)'],
 ['same-work','12-hour Day / Night card over a Shift A / B / C card'],
 ['hr-edit','OT lowered by HR on the roster'],
 ['changed','Cards changed after the roster was locked'],
]);
export const OT_DIFF_LABEL=Object.fromEntries(OT_DIFF_REASONS);

const SHIFT_CODE={S1:'1',S2:'2',S3:'3',D:'D',N:'N'};
const SHIFT_NAME={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const ORDER=['D','S1','S2','S3','N'];
export const shiftLabel=shift=>SHIFT_NAME[text(shift)]||text(shift);
const sortShifts=list=>[...list].sort((a,b)=>{const x=ORDER.indexOf(text(a.shift)),y=ORDER.indexOf(text(b.shift));return (x<0?9:x)-(y<0?9:y)||text(a.shift).localeCompare(text(b.shift));});
// The attendance register's code of the day: P1+2, PD+1 …
export const dutyCode=duties=>duties.length?'P'+sortShifts(duties).map(d=>SHIFT_CODE[text(d.shift)]||text(d.shift)).join('+'):'';

const dutyLine=d=>{
 const books=Array.isArray(d.logBooks)&&d.logBooks.length?d.logBooks.join(' + '):text(d.logBook);
 const work=dutyShowsWork(d);
 return {shift:text(d.shift),shiftName:shiftLabel(d.shift),logBook:books,doors:text(d.doors),books:text(d.books),batches:text(d.batches),
  trips:Number(d.trips)||0,hours:Number(d.hours)||0,works:work,
  why:work?'':books.split(' + ').includes('VLB')?'0 trips':'0 hours'};
};

// One date of one person: what the cards give, what the roster gives, and why they differ.
// duties: the person's duty lines of the date at the site; person: the roster line (or null); day: person.days[date];
// locked: the roster is the snapshot of a roster locked for salary.
export function judgeDay({duties=[],person=null,day=null,locked=false}){
 const cardOt=Math.max(0,duties.length-1);
 const given=Number(day?.ot)||0;
 const difference=cardOt-given;
 const reasons=[];
 const add=(code,days,detail='')=>{if(days)reasons.push({code,label:OT_DIFF_LABEL[code],days,detail});};
 if(!difference)return {cardOt,given,difference,reasons};
 if(!person){add('not-on-roster',difference,'The person has no line on this site\'s Final Attendance Roster for the month.');return {cardOt,given,difference,reasons};}
 if(person.category===STAFF){add('staff',difference,'On the roster as other staff ('+(text(person.designation)||'designation not set')+'): OT of other staff is not taken from trip cards.');return {cardOt,given,difference,reasons};}
 const mark=text(day?.mark);
 if(!day||mark===''||mark==='?'){add('not-locked',difference,mark==='?'?'The Directors have not locked this day yet: the roster counts nothing for it.':'The day is not on the roster yet.');return {cardOt,given,difference,reasons};}
 if(day.corrected&&mark==='A'){const c=day.corrected;add('absent',difference,['Made Absent',text(c.by)&&'by '+text(c.by),text(c.reason)].filter(Boolean).join(' · '));return {cardOt,given,difference,reasons};}
 const work=duties.filter(dutyShowsWork),kept=separateDuties(work).length;
 // What the cards give by the roster's own rule today (the first duty that shows work is the day itself).
 const computed=Math.max(0,kept-1);
 const idle=duties.filter(d=>!dutyShowsWork(d));
 add('no-work',work.length?idle.length:Math.max(0,idle.length-1),idle.map(d=>{const l=dutyLine(d);return l.shiftName+' '+l.logBook+': '+l.why;}).join(', '));
 add('same-work',work.length-kept,'The 12-hour card and the 8-hour card are the same work (rule of 2 Dec 2026).');
 let rest=computed-given;
 if(day.otEdited&&rest>0){const e=day.otEdited,cut=Math.min(rest,Math.max(0,(Number(e.from)||0)-(Number(e.to)||0))||rest);
  add('hr-edit',cut,['OT '+e.from+' made '+e.to,text(e.by)&&'by '+text(e.by),text(e.reason)].filter(Boolean).join(' · '));rest-=cut;}
 if(rest)add('changed',rest,locked?'The roster was locked for salary with the cards as they were then; the cards now give '+(rest>0?'more':'less')+' OT. A re-run of the month brings it in.':'The roster and the cards were read at different moments: read again.');
 return {cardOt,given,difference,reasons};
}

// roster: the site's roster (people with days), duties: the duty lines of the month at the site (the roster's own read).
export function otRosterDifference({roster,duties=[],locked=false}){
 const people=new Map((roster?.people||[]).map(p=>[text(p.number),p]));
 const days=new Set(roster?.days||[]);
 const byDay=new Map();
 for(const d of duties){const n=lineNumber(d);if(!n||days.size&&!days.has(d.date))continue;const k=n+'|'+d.date;(byDay.get(k)||byDay.set(k,[]).get(k)).push(d);}
 // A roster day with OT whose cards now hold fewer than two duties is a difference too.
 for(const p of people.values())for(const [date,day] of Object.entries(p.days||{}))if((Number(day?.ot)||0)>0&&!byDay.has(p.number+'|'+date))byDay.set(p.number+'|'+date,[]);
 const lines=[];let twoOrMore=0,cardTotal=0,givenTotal=0;
 for(const [key,list] of byDay){
  const [number,date]=key.split('|'),person=people.get(number)||null,day=person?.days?.[date]||null;
  const judged=judgeDay({duties:list,person,day,locked});
  if(list.length>1)twoOrMore++;
  cardTotal+=judged.cardOt;givenTotal+=judged.given;
  if(!judged.difference)continue;
  const first=list[0]||{};
  lines.push({id:key,number,employeeId:text(first.caliberCode)||text(first.employeeId)||text(person?.employeeId)||idLabel('CMPL',number),name:text(person?.name)||text(first.employeeName),
   designation:text(person?.designation)||text(first.category),category:person?.category||DRIVER,date,code:dutyCode(list),mark:text(day?.mark),
   cardOt:judged.cardOt,givenOt:judged.given,difference:judged.difference,reasons:judged.reasons,
   reason:judged.reasons.map(r=>r.label+(judged.reasons.length>1?' ('+r.days+')':'')).join('; '),
   duties:sortShifts(list).map(dutyLine)});
 }
 lines.sort((a,b)=>a.name.localeCompare(b.name)||a.number.localeCompare(b.number,undefined,{numeric:true})||a.date.localeCompare(b.date));
 const byReason=Object.fromEntries(OT_DIFF_REASONS.map(([code])=>[code,0]));
 for(const l of lines)for(const r of l.reasons)byReason[r.code]+=r.days;
 const persons=new Map();
 for(const l of lines){const p=persons.get(l.number)||persons.set(l.number,{number:l.number,employeeId:l.employeeId,name:l.name,designation:l.designation,days:0,cardOt:0,givenOt:0,difference:0,byReason:{}}).get(l.number);
  p.days++;p.cardOt+=l.cardOt;p.givenOt+=l.givenOt;p.difference+=l.difference;for(const r of l.reasons)p.byReason[r.code]=(p.byReason[r.code]||0)+r.days;}
 const peopleList=[...persons.values()].map(p=>({...p,reason:Object.entries(p.byReason).filter(([,v])=>v).map(([c,v])=>OT_DIFF_LABEL[c]+' ('+v+')').join('; ')}))
  .sort((a,b)=>b.difference-a.difference||a.name.localeCompare(b.name));
 return {lines,people:peopleList,summary:{twoOrMore,cardOt:cardTotal,givenOt:givenTotal,difference:lines.reduce((s,l)=>s+l.difference,0),dates:lines.length,people:peopleList.length,byReason}};
}

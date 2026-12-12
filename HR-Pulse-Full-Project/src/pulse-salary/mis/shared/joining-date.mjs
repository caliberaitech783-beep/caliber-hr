// The date a person joined, for the public holiday rule (owner, 4 Dec 2026: a holiday before the first working day is
// never paid; creditHolidays in shared/final-roster.mjs).
// Owner, 4 Dec 2026: "we have to assume that people who have been imported from Excel, show their joining date as 1st Nov,
// if there is no joining date in the Excel imported from the ERP software". The joining date, in this order:
//   1. hr:       HR Pulse: the joining form, else Employee Master there (an Edit, the Joining Date of Update from Excel,
//                or the site workbooks' date). Owner, 4 Dec 2026: "since the employee master is in HR, we will upload there
//                and then MIS will autofetch it from HR". The leave-od feed's `joinings` holds the dates after the first
//                date asked. Its `joinedEarlierDates` holds the dates on or before it, each with its real date
//                (owner, 5 Dec 2026, hard rule: "Joining date will only be taken from HR Pulse"; a screen or an Excel
//                must show the date HR Pulse holds, never 1 Nov in its place). `joinedEarlier` (numbers only) is the
//                older form of the same answer: only for a number it names without a date does the first date asked
//                stand in (source `earlier`);
//   2. assumed:  1 Nov 2026 (ASSUMED_JOINING), when HR Pulse holds no date. November 2026 is the first month of the Final
//                Attendance Roster and of the holiday lists, so the assumed date takes no holiday away.
// Owner, 4 Dec 2026 (after HR Pulse's Employee Master was matched with the ERP's Excel): "Pulse-II uses all employee
// master data including joining date only from HR Pulse". Pulse-II's own Employee Master lines still carry the old ERP
// Date Of Joining; it is never read for this.
export const ASSUMED_JOINING='2026-11-01';
export const JOINED_FROM=Object.freeze({hr:'HR Pulse',earlier:'HR Pulse: joined on or before this date',assumed:'assumed: no joining date in HR Pulse'});

const MONTHS={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const pad=n=>String(n).padStart(2,'0');
const isoOf=(y,m,d)=>{
 if(y<1950||y>2100)return '';
 const at=new Date(Date.UTC(y,m-1,d));
 return at.getUTCFullYear()===y&&at.getUTCMonth()===m-1&&at.getUTCDate()===d?`${y}-${pad(m)}-${pad(d)}`:'';
};
// A joining date as Employee Master may hold it: 2026-11-09, 09-11-2026, 09/11/2026, 09.11.2026, 9-Nov-2026, an Excel
// day number (46335) or a Date. Anything else, or a year outside 1950-2100, is no date ('').
export function readJoiningDate(value){
 if(value instanceof Date)return Number.isNaN(value.getTime())?'':isoOf(value.getUTCFullYear(),value.getUTCMonth()+1,value.getUTCDate());
 const s=String(value??'').trim();let m;
 if(/^\d{5}(\.0+)?$/.test(s)){const at=new Date(Date.UTC(1899,11,30)+Math.trunc(Number(s))*86400000);return isoOf(at.getUTCFullYear(),at.getUTCMonth()+1,at.getUTCDate());}
 if((m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/)))return isoOf(+m[1],+m[2],+m[3]);
 if((m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)))return isoOf(+m[3],+m[2],+m[1]);
 if((m=s.match(/^(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s,]+(\d{4})$/i))&&MONTHS[m[2].toLowerCase()])return isoOf(+m[3],MONTHS[m[2].toLowerCase()],+m[1]);
 return '';
}

// The latest joining date of each number in [{number,date}] (a rejoin is the later date); numberOf reads the number.
export function latestJoinings(list=[],numberOf=line=>String(line?.number??'').trim()){
 const out=new Map();
 for(const line of list){const number=numberOf(line),date=readJoiningDate(line?.date);if(number&&date&&!(out.get(number)>=date))out.set(number,date);}
 return out;
}

// The feed's joining dates on or before the first date asked, as joinings lines.
// dated (`joinedEarlierDates`, [{number,date}]): {number, date: HR Pulse's real date, exact: true}.
// numbers (`joinedEarlier`) that carry no such date: {number, date: the first date asked, earlier: true}.
export function earlierJoinings(numbers,from,numberOf=value=>String(value??'').trim(),dated=[]){
 const first=readJoiningDate(from);
 if(!first)return [];
 const exact=[...latestJoinings((Array.isArray(dated)?dated:[]).filter(line=>readJoiningDate(line?.date)&&readJoiningDate(line.date)<=first),line=>numberOf(line?.number))]
  .map(([number,date])=>({number,date,exact:true}));
 const known=new Set(exact.map(line=>line.number));
 return [...exact,...[...new Set((Array.isArray(numbers)?numbers:[]).map(numberOf).filter(Boolean))].filter(number=>!known.has(number)).map(number=>({number,date:first,earlier:true}))];
}
// The numbers of the `earlier` lines in a joinings list.
export const earlierJoined=(list=[],numberOf=line=>String(line?.number??'').trim())=>new Set(list.filter(line=>line?.earlier===true).map(numberOf).filter(Boolean));

// One person's joining date and where it came from: {date, from: 'hr'|'earlier'|'assumed', label}.
// earlier: HR Pulse holds a date on or before `hr` (the first date asked); see the order above.
export function joiningOf({hr='',earlier=false}={}){
 const fromHr=readJoiningDate(hr);
 const from=fromHr?(earlier?'earlier':'hr'):'assumed';
 return {date:fromHr||ASSUMED_JOINING,from,label:JOINED_FROM[from]};
}

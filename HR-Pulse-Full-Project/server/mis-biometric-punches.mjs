// Biometric attendance for Pulse-II (owner, 29 Nov 2026: "HR Pulse sends it"). HR imports a machine's .DAT file once, in
// HR Pulse (Attendance Management › Biometric Attendance, dat-import.mjs); Pulse-II reads the result here for its Final
// Attendance Roster (Roster 2, other staff), its Attendance Sheet Mismatch and its Caliber Punch Re-check. Read only.
// Pulse-II signs in with the same key as the Employee Master copy (MIS_SYNC_KEY in the X-MIS-Sync-Key header).
//
// GET /api/integrations/mis/biometric-punches?from=YYYY-MM-DD&to=YYYY-MM-DD   (up to 31 days)
//   {from,to,sites:[name…],punches:[[employee code or '', machine user ID, 'YYYY-MM-DD HH:MM', site index, '0' In / '1' Out]…],
//    corrections:[[site index, 'YYYY-MM-DD', employee code or machine ID, code ('' or P), In 'HH:MM', Out 'HH:MM', reason, by]…]}
// The shape is the one Pulse-II read until 28 Nov 2026 (caliber-mis shared/trip-biometric-check.mjs, machineDays), so
// Pulse-II needs no change. What is in it is new: the days of HR Pulse's own DAT attendance sheet, not raw machine lines.
//
//  - A duty is sent as two punches: the In and the Out the DAT rules took (dat-rules.mjs, Rule 2: first In, last Out;
//    a key pressed twice or a wrong key does not change it). A night duty goes whole with the date of its In, so the
//    Out of the last date's night is the morning after; the Out of a night that began the day before the first date is
//    sent too, as it was with the machine lines (Pulse-II asks from the day before). The punches in between are not sent.
//  - A date with punches and no duty (miss punch) is sent as one punch: the first that Pulse-II will read on its own.
//  - A date HR corrected to P in Rectification (hr_dat_corrections) goes in corrections as P with HR's remark.
//  - A date on the Biometric Exception Master goes in corrections as P and its punches are not sent: present, no punch
//    asked. Not on a date HR Pulse's calendar holds as a holiday, leave or comp off, and never on a date still to come.
//  - A locked day (Rectification › Lock attendance, hr_dat_final) whose final status is MP or A goes in corrections as A
//    and its punches are not sent (owner, 30 Nov 2026); a locked A that has a duty carries that duty's In and Out
//    (owner, 3 Dec 2026), which Pulse-II reads only for its OB staff 1-hour rule: HR Pulse locked it as not worked (a single punch with a manual A
//    or no manual mark), so Pulse-II does not ask HR to decide that single punch again and Roster 2 can be made final.
//  - Pulse-II pairs punches up to 16 hours apart. A duty it would read otherwise (longer than 16 hours, or one it would
//    join to a miss punch just before it) is sent in corrections as its In and Out, by "HR Pulse" with the rule as reason.
//  - The employee code is the Employee Master ID of the machine user ID. NCL machines (Jayant, Dudhichua) hold the A-Form
//    No.: an ID that Employee Master cannot name there is left out (leftOut), because Pulse-II would read the number as
//    an Employee ID. Elsewhere the machine user ID is the employee number, and is sent with code '' when not found.
//  - A mine is named as the Employee Master copy names it for Pulse-II, by its Site Master code ("Gauri Pauni OB 2nd"):
//    Site Master's own name of it ("Gauri Pauni OC") is not one Pulse-II knows. Any other site keeps Site Master's name.
import {keyMatches} from './attendance.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';
import {pairPunches,isIn,isOut,MAX_DUTY_MINUTES} from './dat-rules.mjs';
import {matchIds,applyIdMaps,usesAForm,canonicalDatBiometricId,DAT_PUNCHES} from './dat-import.mjs';
import {readDeputations,deputationOn} from './dat-deputation.mjs';
import {employeeNumber} from './employee-number.mjs';
import {workingHoursNumber} from './working-hours.mjs';
import {loadHrCalendar} from './attendance-register.mjs';
import {integrationRead} from './integration-read.mjs';

export const MIS_PUNCH_MAX_DAYS=31;
export const MIS_PUNCH_MAX_ROWS=1_000_000;
// The punches are read this many days at a time. Live, 29 Nov 2026: one statement for a month of every site ran past the
// pool's 5 seconds (index.mjs, statement_timeout) and the roster of Pulse-II got 500; a few days of every site take well under it.
export const MIS_PUNCH_READ_DAYS=5;
// Pulse-II asks the same dates once per site roster: they share one read for this long.
export const MIS_PUNCH_KEEP_MS=60_000;
const KEPT_READS=8;
// Pulse-II leaves out a duty that begins by this long after the Out of a corrected night (CORRECTED_OUT_GRACE_MINUTES there).
const AFTER_OUT_MINUTES=180;
export const RULE_BY='HR Pulse';
export const LONG_DUTY_REASON='HR Pulse rule: an In to Out of more than 16 hours is one duty';
export const OWN_DUTY_REASON='HR Pulse rule: this duty stands by itself, the punch before it is not part of it';
export const LOCKED_ABSENT_REASON='Locked in HR Pulse as not worked';
export const EXCEPTION_REASON='Biometric Exception Master: present, no punch needed';
// HR Pulse's calendar marks on which an exempt employee is not marked present: holiday, leave, comp off.
const NOT_AT_WORK=new Set(['H','PL','L','CO','VTC']);

/**
 * A locked Final Report status as Pulse-II reads it (final-attendance feed). Pulse-II's own marks: L is paid leave, LWP
 * is leave without pay. HR Pulse's PL (approved leave, paid) goes as L and its L (leave not approved or of an unpaid
 * type; owner, 1 Dec 2026) as LWP, so a Pulse-II that reads only L pays only the approved leave.
 */
export const misFinalStatus=value=>{
 const status=text(value);
 return status==='P*'?'P':['MP','DO','HM'].includes(status)?'A':status==='PL'?'L':status==='L'?'LWP':status;
};
const DAY=86_400_000;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>value===null||value===undefined?'':String(value).trim();
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString().slice(0,10)===value;
const dayAfter=day=>new Date(Date.parse(day+'T00:00:00Z')+DAY).toISOString().slice(0,10);
const dayShift=(day,days)=>new Date(Date.parse(day+'T00:00:00Z')+days*DAY).toISOString().slice(0,10);
const dayBefore=day=>dayShift(day,-1);
const indiaDay=()=>new Date(Date.now()+5.5*3_600_000).toISOString().slice(0,10);
// The name Pulse-II is given for a site: the Employee Master copy's for a mine, else Site Master's.
const siteLabel=row=>SITE_NAMES[text(row?.site_code)]||text(row?.site);

// The machines with the site they stand at, then their punches of the dates, with two days either side (EDGE_DAYS). One
// day would pair the night duties on the edges; the second makes the two parts in which Pulse-II reads 31 dates (the day
// before apart) pair that day before alike, though each part holds other punches. Asked by machine, which the punch index
// starts with, and MIS_PUNCH_READ_DAYS days in a statement ($2 to $3, both read).
export const MIS_DAT_MACHINES_SQL=`SELECT m.machine_key,m.site_id::text AS site_id,coalesce(s.name,'') AS site,coalesce(s.code,'') AS site_code
 FROM hr_dat_machines m LEFT JOIN hr_records s ON s.id=m.site_id AND s.kind='sites'`;
export const MIS_DAT_PUNCHES_SQL=`SELECT device_serial,biometric_id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,punch_type
 FROM ${DAT_PUNCHES} WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date+1
 LIMIT ${MIS_PUNCH_MAX_ROWS+1}`;
const EDGE_DAYS=2;
export const MIS_DAT_CORRECTIONS_SQL=`SELECT c.site_id::text AS site_id,coalesce(s.name,'') AS site,coalesce(s.code,'') AS site_code,c.biometric_id,to_char(c.day,'YYYY-MM-DD') AS day,c.remark,c.edited_by
 FROM hr_dat_corrections c LEFT JOIN hr_records s ON s.id=c.site_id AND s.kind='sites'
 WHERE c.day BETWEEN $1::date AND $2::date ORDER BY c.day,c.biometric_id`;
export const MIS_DAT_EXCEPTIONS_SQL=`SELECT x.employee_number AS number,x.employee_id,coalesce(nullif(s.name,''),x.site,'') AS site,coalesce(s.code,'') AS site_code,
  to_char(x.from_date,'YYYY-MM-DD') AS from_date,coalesce(to_char(x.to_date,'YYYY-MM-DD'),'') AS to_date,x.added_by
 FROM hr_biometric_exceptions x LEFT JOIN hr_records s ON s.id=x.site_id AND s.kind='sites'
 WHERE x.from_date<=$2::date AND (x.to_date IS NULL OR x.to_date>=$1::date) ORDER BY x.employee_number,x.from_date`;
export const MIS_FINAL_ATTENDANCE_SQL=`SELECT f.employee_code,to_char(f.day,'YYYY-MM-DD') AS day,f.status,
 coalesce(s.name,'') AS site,coalesce(s.code,'') AS site_code
 FROM hr_dat_final f LEFT JOIN hr_records s ON s.id=f.site_id AND s.kind='sites'
 WHERE f.day BETWEEN $1::date AND $2::date ORDER BY f.day,f.employee_code`;

// The locked days HR Pulse holds as not worked: a single punch (MP) or absent (A) in the kept final status.
export const MIS_DAT_LOCKED_ABSENT_SQL=`SELECT f.site_id::text AS site_id,f.person_key,to_char(f.day,'YYYY-MM-DD') AS day,f.status,f.manual_mark,l.locked_by
 FROM hr_dat_final f JOIN hr_dat_locks l ON l.site_id=f.site_id AND l.day=f.day
 WHERE f.day BETWEEN $1::date AND $2::date AND f.status IN ('MP','A') ORDER BY f.day,f.person_key`;
const lockedReason=row=>`${LOCKED_ABSENT_REASON}: ${text(row.status)==='MP'?'single punch':'absent'}${text(row.manual_mark)?', manual '+text(row.manual_mark):''}`;

export function readPunchRange({from,to}={}){
 if(!validDay(from)||!validDay(to)||to<from)fail('Give a valid from and to date (YYYY-MM-DD).');
 if((Date.parse(to)-Date.parse(from))/DAY>=MIS_PUNCH_MAX_DAYS)fail(`Ask for up to ${MIS_PUNCH_MAX_DAYS} days.`);
 return {from,to};
}

// Pulse-II reads a punch to the minute.
const stamp=at=>at.slice(0,16),clock=at=>at.slice(11,16),dateOf=at=>at.slice(0,10);
const minuteOf=at=>Date.parse(at.slice(0,10)+'T'+at.slice(11,16)+':00Z')/60_000;

/**
 * One person's punches at a site ([{at:'YYYY-MM-DD HH:MM:SS',key}], read two days either side of the dates) as Pulse-II gets
 * them for from … to: punches [{at:'YYYY-MM-DD HH:MM',type:'0'|'1'}] and pins [{date,inTime,outTime,reason}], the
 * duties sent as their In and Out in corrections. wh: Employee Master working hours (null when blank), for the pairing.
 * exempt(date): on the Biometric Exception Master, nothing of the date is sent here. corrected(date): HR made it P.
 *
 * The day before `from` is worked out as well and not sent, but for the Out of its night duty: Pulse-II asks from the
 * day before the dates it wants, and for 31 dates asks that day apart, keeping of it only what is stamped before `from`
 * (caliber-mis server/services/hr-machine-punches.mjs). So that Out is sent with `from`, as it was when the machine
 * lines were sent, and what follows it is sent knowing what that day leaves Pulse-II holding.
 */
export function personFeed({punches,wh=null,from,to,exempt=()=>false,corrected=()=>false}){
 const {duties,alone}=pairPunches(punches,Number.isFinite(wh)&&wh>0?wh:null);
 const eve=dayBefore(from);
 const asked=date=>date>=eve&&date<=to&&!exempt(date);
 const dutiesOf=new Map(),loneOf=new Map();
 for(const duty of duties)if(asked(duty.date))(dutiesOf.get(duty.date)||dutiesOf.set(duty.date,[]).get(duty.date)).push(duty);
 for(const {date,punch} of [...alone].sort((a,b)=>a.punch.at.localeCompare(b.punch.at)))
  if(asked(date)&&!dutiesOf.has(date)&&(isIn(punch.key)||isOut(punch.key)))(loneOf.get(date)||loneOf.set(date,[]).get(date)).push(punch);
 const sent=[],pins=[];
 const send=(at,type)=>{if(dateOf(at)>=from)sent.push({at:stamp(at),type});};
 // What Pulse-II holds while it reads the punches sent so far: the duty still open (the minute of its first punch,
 // and whether it has an Out), and the corrected night that makes it leave out a duty of the next date beginning by `until`.
 let open=null,night=null;
 // Pulse-II would put a punch into the open duty: within 16 hours of its first punch, unless it is an In after an Out.
 const joins=(minute,isAnIn)=>Boolean(open)&&minute-open.first<=MAX_DUTY_MINUTES&&!(isAnIn&&open.hasOut);
 // Pulse-II would take a punch for the end of the corrected night before, and not read it.
 const afterNight=(date,minute)=>Boolean(night)&&night.date===date&&minute<=night.until;
 for(const date of [...new Set([...dutiesOf.keys(),...loneOf.keys()])].sort()){
  const list=dutiesOf.get(date);
  if(!list){
   // A miss punch: the first punch of the date that Pulse-II will read on its own. When it would join every one of them
   // to the punch before, none is sent, so the date before stays as HR has it.
   const punch=loneOf.get(date).find(one=>!joins(minuteOf(one.at),isIn(one.key))&&!afterNight(date,minuteOf(one.at)));
   if(punch){send(punch.at,isIn(punch.key)?'0':'1');open={first:minuteOf(punch.at),hasOut:!isIn(punch.key)};}
   continue;
  }
  // HR made the date P: its duty is not sent, so that Pulse-II does not rate the hours of it instead.
  if(corrected(date))continue;
  const begins=minuteOf(list[0].in.at);
  const long=list.some(duty=>duty.long||minuteOf(duty.out.at)-minuteOf(duty.in.at)>MAX_DUTY_MINUTES);
  if(long||afterNight(date,begins)||joins(begins,true)){
   const duty=list.reduce((most,next)=>next.minutes>most.minutes?next:most);
   if(date>=from)pins.push({date,inTime:clock(duty.in.at),outTime:clock(duty.out.at),reason:long?LONG_DUTY_REASON:OWN_DUTY_REASON});
   night=dateOf(duty.out.at)>date?{date:dateOf(duty.out.at),until:minuteOf(duty.out.at)+AFTER_OUT_MINUTES}:null;
  }else{
   for(const duty of list){send(duty.in.at,'0');send(duty.out.at,'1');}
   open={first:minuteOf(list.at(-1).in.at),hasOut:true};night=null;
  }
 }
 return {punches:sent,pins};
}

/** A site's mapped machine ID and the person's own number are one person (owner, 16 Dec 2026): the punches join the line
    of the person's own number, and its corrections and locked days go with it when that line has none of its own. */
export function joinMappedPeople(site){
 const byPerson=new Map();
 for(const person of [...site.people.values()]){
  const m=site.who.get(person.matchId);
  if(!m||m.matches!==1||!m.employeeId)continue;
  const held=byPerson.get(m.employeeId);
  if(!held){byPerson.set(m.employeeId,person);continue;}
  const [keep,drop]=site.who.get(held.matchId)?.mapped&&!m.mapped?[person,held]:[held,person];
  const have=new Set(keep.list.map(one=>one.at+'|'+one.key));
  for(const one of drop.list)if(!have.has(one.at+'|'+one.key)){have.add(one.at+'|'+one.key);keep.list.push(one);}
  keep.list.sort((a,b)=>a.at.localeCompare(b.at));keep.inDates+=drop.inDates;
  for(const bag of [site.edits,site.off])if(bag.has(drop.matchId)&&!bag.has(keep.matchId)){bag.set(keep.matchId,bag.get(drop.matchId));bag.delete(drop.matchId);}
  site.people.delete(drop.matchId);byPerson.set(m.employeeId,keep);
 }
}
export function createMisBiometricPunches(pool,{syncKey=process.env.MIS_SYNC_KEY,today=indiaDay,calendar=loadHrCalendar,now=Date.now,keepMs=MIS_PUNCH_KEEP_MS,maxRows=MIS_PUNCH_MAX_ROWS}={}){
 // A database started before one of the two lists existed sends none of it.
 const optional=(db,sql,params)=>db.query(sql,params).then(result=>result.rows,error=>{if(error?.code==='42P01')return [];throw error;});

 /** Who is present without a punch on which date: Map(employee number → Map(date → {site,code,by})). */
 async function exemptDays(db,listed,from,to){
  const day=today(),last=to<day?to:day,out=new Map();
  if(!listed.length||last<from)return out;
  const marks=await calendar(db,[...new Set(listed.map(entry=>text(entry.employee_id)).filter(Boolean))],from,to,day);
  const away=new Set();
  for(const person of marks?.rows||[])for(const mark of person.days||[])if(NOT_AT_WORK.has(mark.calendar))away.add(employeeNumber(person.code)+'|'+mark.date);
  for(const entry of listed){
   const number=text(entry.number)||employeeNumber(entry.employee_id),until=entry.to_date&&entry.to_date<last?entry.to_date:last;
   if(!number)continue;
   for(let date=entry.from_date>from?entry.from_date:from;date<=until;date=dayAfter(date)){
    if(away.has(number+'|'+date))continue;
    const days=out.get(number)||out.set(number,new Map()).get(number);
    if(!days.has(date))days.set(date,{site:siteLabel(entry),code:text(entry.employee_id)||'CMLL'+number,by:text(entry.added_by)});
   }
  }
  return out;
 }

 /** The punches of the machines, EDGE_DAYS either side of the dates, a few days in a statement and one statement at a
     time: each stays well inside the pool's time limit and takes one of its five connections. Returns the pieces. */
 async function readPunches(db,keys,from,to){
  const pieces=[],last=dayShift(to,EDGE_DAYS);
  let count=0;
  for(let start=dayShift(from,-EDGE_DAYS);start<=last;start=dayShift(start,MIS_PUNCH_READ_DAYS)){
   const end=dayShift(start,MIS_PUNCH_READ_DAYS-1);
   let rows;
   try{rows=(await db.query(MIS_DAT_PUNCHES_SQL,[keys,start,end<last?end:last])).rows;}
   catch(error){
    // PostgreSQL ended the statement (57014), or the answer did not arrive in the pool's time: say so, as "try again".
    if(error?.code==='57014'||/timeout/i.test(String(error?.message)))fail('HR Pulse is busy reading the punches. Try again in a moment.',503);
    throw error;
   }
   count+=rows.length;
   if(count>maxRows)fail('Too many punches in these dates. Ask for fewer days.',413);
   pieces.push(rows);
  }
  return pieces;
 }

 async function read(db,from,to){
  // The two lists are read from the day before as well: personFeed works that day out, and nothing of it is sent.
  const eve=dayBefore(from);
  const [machines,edits,listed,lockedRows]=await Promise.all([db.query(MIS_DAT_MACHINES_SQL).then(result=>result.rows),optional(db,MIS_DAT_CORRECTIONS_SQL,[eve,to]),optional(db,MIS_DAT_EXCEPTIONS_SQL,[eve,to]),optional(db,MIS_DAT_LOCKED_ABSENT_SQL,[from,to])]);
  const exempt=await exemptDays(db,listed,eve,to);
  const pieces=machines.length?await readPunches(db,machines.map(machine=>machine.machine_key),from,to):[];

  // The punches by site and person. One person can have two machine user IDs at a site and use two machines there
  // (canonicalDatBiometricId, as on the DAT attendance sheet); the same punch under two of them is one punch.
  const sitesById=new Map();
  const siteOf=(id,name)=>sitesById.get(id)||sitesById.set(id,{id,name:text(name),aForm:usesAForm(name),people:new Map(),edits:new Map(),off:new Map()}).get(id);
  const machineOf=new Map(machines.map(machine=>[machine.machine_key,machine]));
  // Working at another site (owner, 8 Dec 2026, dat-deputation.mjs): a punch of a deputed machine ID on the work site's
  // machines, on a date of the entry, is sent under the home site, as the person of the home site. No entry: as before.
  const deputations=pieces.length?await readDeputations(db,dayShift(from,-EDGE_DAYS),dayShift(to,EDGE_DAYS)):[];
  const deputedKeys=new Map();
  for(const rows of pieces)for(const row of rows){
   const machine=machineOf.get(row.device_serial);
   if(!machine)continue;
   let site=siteOf(machine.site_id,siteLabel(machine)),matchId=canonicalDatBiometricId(row.biometric_id,site.aForm),biometricId=text(row.biometric_id);
   const away=deputations.length?deputationOn(deputations.filter(d=>d.workSiteId===text(machine.site_id)),matchId,dateOf(row.at)):null;
   if(away){
    site=siteOf(away.homeSiteId,siteLabel({site:away.homeSite,site_code:away.homeCode}));
    matchId=canonicalDatBiometricId(away.code,site.aForm)||'DEP:'+away.registerId;biometricId=away.code;
    (deputedKeys.get(site.id)||deputedKeys.set(site.id,new Map()).get(site.id)).set(matchId,away);
   }
   const person=site.people.get(matchId)||site.people.set(matchId,{matchId,biometricId,list:[],seen:new Set(),inDates:0}).get(matchId);
   const same=row.device_serial+'|'+row.at+'|'+row.punch_type;
   if(person.seen.has(same))continue;
   person.seen.add(same);person.list.push({at:row.at,key:text(row.punch_type)});
   if(dateOf(row.at)>=from&&dateOf(row.at)<=to)person.inDates++;
  }
  // The days HR made P in Rectification, by site and machine user ID.
  for(const edit of edits){
   const site=siteOf(edit.site_id,siteLabel(edit)),matchId=canonicalDatBiometricId(edit.biometric_id,site.aForm);
   (site.edits.get(matchId)||site.edits.set(matchId,[]).get(matchId)).push(edit);
  }
  // The locked days held as not worked, by site and machine user ID. Only a site with a machine has punches to hold back.
  for(const row of lockedRows){
   const site=sitesById.get(row.site_id);
   if(!site)continue;
   const matchId=canonicalDatBiometricId(row.person_key,site.aForm);
   (site.off.get(matchId)||site.off.set(matchId,new Map()).get(matchId)).set(row.day,row);
  }
  // Who each machine user ID is: an NCL site among its own lines (A-Form No.), every other site together (Employee ID).
  const sites=[...sitesById.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  const wanted=site=>[...new Set([...[...site.people.values()].filter(person=>person.inDates).map(person=>person.matchId),...site.edits.keys()])];
  const plainIds=[...new Set(sites.filter(site=>!site.aForm).flatMap(wanted))];
  const plain=plainIds.length?await matchIds(db,{id:'',name:''},plainIds):new Map();
  for(const site of sites)site.who=!site.aForm?plain:wanted(site).length?await matchIds(db,{id:site.id,name:site.name},wanted(site)):new Map();
  // Machine ID map (owner, 16 Dec 2026): an ID mapped at a site is the person the map names there (plain is shared, so
  // each site gets its own copy when it has a map), and a mapped ID and the person's own number are one person.
  for(const site of sites){
   if(!site.aForm&&wanted(site).length)site.who=await applyIdMaps(db,site,plain);
   joinMappedPeople(site);
  }
  // The deputed person is the Employee Master line the entry names (its own copy of the map: plain is shared by sites).
  for(const site of sites)if(deputedKeys.has(site.id)){
   site.who=new Map(site.who);
   for(const [key,d] of deputedKeys.get(site.id))site.who.set(key,{biometricId:d.code,employeeId:d.registerId,employeeCode:d.code,name:d.name,workingHours:d.workingHours,matches:1});
  }

  const names=[],at=new Map();
  const siteIndex=name=>{if(!at.has(name)){at.set(name,names.length);names.push(name);}return at.get(name);};
  const punches=[],fixes=new Map(),leftOut=[];
  const fix=(key,row)=>{if(!fixes.has(key))fixes.set(key,row);};
  // 0. A locked day held as not worked, with a punch of its date: A, before all else (a day locked before the employee
  //    was put on the exception list keeps what was locked).
  for(const site of sites)for(const [matchId,days] of site.off){
   const person=site.people.get(matchId);
   if(!person?.inDates)continue;
   const found=site.who.get(matchId),known=found?.matches===1&&employeeNumber(found.employeeCode)?found:null;
   const code=known?text(known.employeeCode):'',number=known?employeeNumber(known.employeeCode):site.aForm?'':employeeNumber(matchId);
   if(site.aForm&&!number)continue;
   // A day locked A that still has a duty (In and Out) carries its In and Out (owner, 3 Dec 2026: OB staff who worked more
   // than 1 hour are present in Pulse-II's Final Attendance Roster). Pulse-II keeps it a day not worked everywhere else.
   const duties=[...days.values()].some(row=>text(row.status)==='A')?pairPunches(person.list,known?workingHoursNumber(known.workingHours):null).duties:[];
   for(const [date,row] of days)if(person.list.some(one=>dateOf(one.at)===date)){
    const duty=text(row.status)==='A'?duties.filter(one=>one.date===date).reduce((most,next)=>!most||next.minutes>most.minutes?next:most,null):null;
    fix((number||person.biometricId)+'|'+date,[site.name,date,code||person.biometricId,'A',duty?clock(duty.in.at):'',duty?clock(duty.out.at):'',lockedReason(row),text(row.locked_by)]);
   }
  }
  // 1. The Biometric Exception Master: present, whatever else the date holds.
  for(const [number,days] of exempt)for(const [date,entry] of days)if(date>=from)fix(number+'|'+date,[entry.site,date,entry.code,'P','','',EXCEPTION_REASON,entry.by]);
  for(const site of sites){
   // The employee of a machine user ID: one Employee Master line with an Employee ID, else nobody.
   const named=matchId=>{
    const found=site.who.get(matchId),known=found?.matches===1&&employeeNumber(found.employeeCode)?found:null;
    return {code:known?text(known.employeeCode):'',number:known?employeeNumber(known.employeeCode):site.aForm?'':employeeNumber(matchId),wh:known?workingHoursNumber(known.workingHours):null};
   };
   const missed={ids:0,punches:0};
   for(const person of [...site.people.values()].filter(person=>person.inDates).sort((a,b)=>a.matchId.localeCompare(b.matchId,undefined,{numeric:true}))){
    const {code,number,wh}=named(person.matchId);
    if(site.aForm&&!number){missed.ids++;missed.punches+=person.inDates;continue;}
    const exemptOn=exempt.get(number),off=site.off.get(person.matchId),edited=new Set((site.edits.get(person.matchId)||[]).map(edit=>edit.day));
    const made=personFeed({punches:person.list,wh,from,to,exempt:date=>Boolean(exemptOn?.has(date)||off?.has(date)),corrected:date=>edited.has(date)});
    for(const punch of made.punches)punches.push([code,person.biometricId,punch.at,site.name,punch.type]);
    person.pins=made.pins.map(pin=>[(number||person.biometricId)+'|'+pin.date,[site.name,pin.date,code||person.biometricId,'',pin.inTime,pin.outTime,pin.reason,RULE_BY]]);
   }
   // 2. HR's own corrections, then 3. the duties sent as their In and Out.
   for(const [matchId,list] of site.edits){
    const {code,number}=named(matchId);
    if(site.aForm&&!number)continue;
    for(const edit of list)if(edit.day>=from)fix((number||text(edit.biometric_id))+'|'+edit.day,[site.name,edit.day,code||text(edit.biometric_id),'P','','',text(edit.remark),text(edit.edited_by)]);
   }
   for(const person of site.people.values())for(const [key,row] of person.pins||[])fix(key,row);
   if(missed.ids)leftOut.push({site:site.name,...missed});
  }
  punches.sort((a,b)=>a[2].localeCompare(b[2]));
  const corrections=[...fixes.values()].sort((a,b)=>a[1].localeCompare(b[1])||a[2].localeCompare(b[2]));
  return {generatedAt:new Date().toISOString(),from,to,source:'dat',
   sites:names,punches:punches.map(([code,id,time,site,type])=>[code,id,time,siteIndex(site),type]),
   corrections:corrections.map(([site,...rest])=>[siteIndex(site),...rest]),leftOut};
 }

 const kept=new Map();
 return {
  async misBiometricPunches(key,query){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const {from,to}=readPunchRange(query),id=from+'|'+to,held=kept.get(id);
   if(held&&held.until>now())return held.run;
   const run=integrationRead(pool,db=>read(db,from,to));
   kept.set(id,{run,until:now()+keepMs});
   run.catch(()=>{if(kept.get(id)?.run===run)kept.delete(id);});
   for(const [other,entry] of kept)if(other!==id&&(entry.until<=now()||kept.size>KEPT_READS))kept.delete(other);
   return run;
  },
  async misFinalAttendance(key,query){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const {from,to}=readPunchRange(query);
   const rows=await optional(pool,MIS_FINAL_ATTENDANCE_SQL,[from,to]);
   return {generatedAt:new Date().toISOString(),from,to,attendance:rows.map(row=>({
    employeeCode:text(row.employee_code),date:row.day,status:misFinalStatus(row.status),site:siteLabel(row)
   }))};
  }
 };
}

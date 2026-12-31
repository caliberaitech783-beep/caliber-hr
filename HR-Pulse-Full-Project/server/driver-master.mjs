/* Serial No. 1 of HR Analytics, "Driver Master Details" (owner, 21 Dec 2026). Two reports, opened by a click:
   A  Employees and where their data came from: every active person of the Employee Master, counted once. A person with a
      joining form of HR Pulse is "Joined from software" (also when an Excel line holds the same number); everybody else
      is "Imported from Excel", or "Updated in software" once somebody changed the line on a screen. Each person is in
      one of the three, so software + updated + Excel = total, at every site and category.
   B  Employees left and added, one month against the month before, from the saved salary sheets of Pulse-II.
      Paid = on the month's saved sheet with paid days or an amount to pay. Paid before and not now:
        left    the Employee Master says so
        leave   approved leave touches the month
        check   neither is recorded (HR has to say which; it is never guessed)
      Paid now and not before: added. On another site's sheet now: moved, never left.
      before − left − leave − check − moved out + added + moved in = after.
      Until a site has saved every sheet of the month that it had saved for the month before, it is "waiting": left and
      added are then the leaving and joining dates of the Employee Master, and after, leave and check are not shown.
   "Updated in software" (owner, 21 Dec 2026, shown Updated-In-Software-Preview.html with seven questions, "Yes, build
   it"; then, seeing it counted inside Imported from Excel, "the imported excel data should be removed from excel
   imported and that should be shown in updated in software", shown Updated-In-Software-Split-Preview.html, "Yes, build
   it"): an Excel person whose Employee Master line
   was saved by somebody on a screen of HR Pulse: the form on the person card, Employee Master › Edit, or Update
   licence with the RHR's OTP. A new Excel upload is not such a save.
   Then, seeing 1,070 (818 at Jayant OB) for any old Edit: "first keep all the count 0 in updated in software … all that
   you should keep in imported from excel and after filling all the details it should be showing in updated in
   software"; shown Updated-In-Software-Complete-Preview.html with seven points, "Yes, build it". So a person is
   "Updated in software" only when (1) every box of the person form is on record (REQUIRED; VTC only for drivers,
   operators and helpers) and (2) the line was saved on a screen from UPDATED_FROM on. Everybody else imported from
   Excel stays "Imported from Excel", whose list says what is still missing. A detail removed later sends the person
   back; a date that has expired is still on record.
   The driving licence (owner, 21 Dec 2026, "in imported from excel there is no DL update option … i want this link";
   shown Licence-Link-Preview.html with seven points, "Button on the list"): DL number and DL valid upto are required of
   drivers and operators, and every such line of the three lists carries licence:1, which draws Update licence.
   The salary sheets are read only for a login with Payroll Management; no amount ever leaves this file.
   Both answers are small counted lines (site × category); the page adds them up and draws them (src/DriverMaster.tsx).

   22–23 Dec 2026, the owner on the mockup "Employees and where their data came from" (all of it MIS HR, nothing in
   MIS-2): "MIS HR enrolled + Excel import in HR + Excel to MIS HR updated = Total employees"; the Drivers / Not drivers
   split is removed (a click on a figure shows its categories); "If Excel import from Excel is getting updated, then it
   should move to Excel to AI [MIS HR] … we have put a RHR OTP"; "on 21st of December, my team has made one form … from
   22nd … don't delete that data … don't put them in pending". So an Excel person moves to "Excel to MIS HR updated"
   only when the employee form (or Update licence) is saved with the RHR's OTP, from 22-12-2026 (MOVED_FROM, India
   time), and stays there: a box left blank does not send them back. Edits before that, and Employee Master › Edit, are
   kept as they are and not counted. The names of the three are the owner's (were Joined from software, Imported from
   Excel, Updated in software); the keys software / excel / updated are unchanged.
   Serial No. 2 (excel-moved): the same moves, day by day from 22-12-2026, by site and by category, down to the employee
   and what the form changed (PERSON_FORM_SAVED of the Audit Trail: before and after; a bank, UAN or PAN number is never
   in the Audit Trail, so only its name is shown). */
import {employeeNumber,groupOf,isoDate,monthOf,monthsBack,needsLicence,nextMonth} from './dashboard-data.mjs';
import {siteDisplayName} from './site-names.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';
import {PERSON_FORM_FIELDS,EXPIRED_WORDS,APPROVED_SOURCES,APPROVED_FROM} from './person-form.mjs';
import {MANDATORY_FIELDS,MASTER_FIELDS,hasReferenceType} from './person-form-fields.mjs';
import {statusWords} from './employee-status.mjs';

export const DRIVER_REPORTS=['driver-master','left-added','update-progress','excel-moved'];
export const SOURCE_NAMES={software:'MIS HR enrolled',excel:'Excel import in HR',updated:'Excel to MIS HR updated'};
const FIRST_MONTH='2026-12',SCHEMES=['HPC','FIX'],SHEET_KEEP_MS=5*60_000,AT_ONCE=4;

const WHAT={before:'Paid',after:'Paid',left:'Employees left',leave:'On leave, not paid',check:'Not paid, to be checked',added:'Employees added',movedIn:'Came from another site',movedOut:'Went to another site'};
const WORDS={OB:'OB',IT:'IT',HR:'HR',EHS:'EHS'};

/* Updated in software: the audit lines an Edit on a screen writes for an Employee Master line. Employee Master › Edit
   writes no source; the person form and Update licence name theirs; an Excel upload and a salary increment name another. */
/* The count starts at nought: a save before this moment (21 Dec 2026, 16:00 India time, the release) does not count. */
export const UPDATED_FROM='2026-12-21T10:30:00Z';
export const SCREEN_SOURCES=['','HR Analytics person form','HR Analytics person form (RHR OTP)','Update licence (RHR OTP)','Update licence (first entry)'];
/* What moves an Excel person to Excel to MIS HR updated: a save with the RHR's OTP, from 22-12-2026 00:00 India time. */
export const MOVE_SOURCES=APPROVED_SOURCES;
export const MOVED_FROM=APPROVED_FROM;
export const UPDATED_SQL=`SELECT record_id::text AS id,max(created_at) AS at,min(created_at) AS first,(array_agg(actor ORDER BY created_at DESC))[1] AS "by",(array_agg(actor ORDER BY created_at))[1] AS "firstBy",jsonb_agg(COALESCE(detail->'fields','[]'::jsonb)) AS fields
  FROM hr_audit WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id IS NOT NULL AND COALESCE(detail->>'source','')=ANY($1) AND created_at>=$2::timestamptz GROUP BY record_id`;
const LINE_LABELS={name:'Name',department:'Department',designation:'Designation',category:'Category',reportingTo:'Reporting to',contact:'Contact',email:'Email',status:'Status',workingHours:'Working hours',
  bankName:'Bank name',ifscCode:'IFSC code',branch:'Branch',accountNo:'Account no.',siteCode:'Site',employeeId:'Employee ID',leavingDate:'Leaving date',joiningDate:'Joining date',weeklyOff:'Weekly off',
  salaryScheme:'Salary scheme',skill:'Skill',monthlyGrossSalary:'Monthly gross salary',fixedSalary:'Fixed salary',accommodation:'Camp / Non-Camp',messPlan:'Mess plan',aFormNo:'A-Form No.'};
const SOURCE_LABELS={DLNUMBER:'DL number',DLNO:'DL number',DLVALIDUPTO:'DL valid upto',JOININGDATE:'Joining date',
  ...Object.fromEntries(Object.values(PERSON_FORM_FIELDS).flatMap(spec=>(spec.source||[]).map(key=>[key,spec.label])))};
/** The name of a changed box as the list shows it: never its value. */
export const updatedLabel=field=>{const name=String(field||'');
  if(name.startsWith('source:')){const key=name.slice(7).toUpperCase().replace(/[^A-Z0-9]/g,'');return SOURCE_LABELS[key]||key;}
  return LINE_LABELS[name]||name.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,letter=>letter.toUpperCase());};
/** line id → {at, by, first, firstBy: the move, fields: the boxes changed, each once}; null when the Audit Trail could not be read. */
export async function loadUpdated(read,from=MOVED_FROM){
  const rows=await read('excel to mis hr updated',UPDATED_SQL,[MOVE_SOURCES,from]);
  if(!rows)return null;
  return new Map(rows.map(row=>[row.id,{at:row.at,by:String(row.by||''),first:row.first||row.at,firstBy:String(row.firstBy||row.by||''),fields:[...new Set((Array.isArray(row.fields)?row.fields:[]).flat().map(updatedLabel).filter(Boolean))]}]));
}
/* Update progress (owner, 21 Dec 2026, shown Updated-In-Software-Progress-Preview.html with eight points, "build it"):
   the same audit lines, one line for each Employee Master line, login and India day, so the report can say who saved
   what and when. Never a value of a box. */
export const SAVES_SQL=`SELECT record_id::text AS id,actor AS "by",to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,count(*)::int AS n,max(created_at) AS at,jsonb_agg(COALESCE(detail->'fields','[]'::jsonb)) AS fields
  FROM hr_audit WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id IS NOT NULL AND COALESCE(detail->>'source','')=ANY($1) AND created_at>=$2::timestamptz GROUP BY record_id,actor,3`;
/** line id → its saves, oldest first: {by, day, n, at, fields: box names}; null when the Audit Trail could not be read. */
export async function loadSaves(read,from=UPDATED_FROM){
  const rows=await read('update progress',SAVES_SQL,[SCREEN_SOURCES,from]);
  if(!rows)return null;
  const out=new Map();
  for(const row of rows){
    const one={by:String(row.by||''),day:String(row.day||''),n:Number(row.n)||1,at:new Date(row.at).toISOString(),fields:[...new Set((Array.isArray(row.fields)?row.fields:[]).flat().map(updatedLabel).filter(Boolean))]};
    if(!out.has(row.id))out.set(row.id,[]);out.get(row.id).push(one);
  }
  for(const list of out.values())list.sort((a,b)=>a.at.localeCompare(b.at));
  return out;
}
export const WORKING_NOW_MS=15*60_000;
/* Every box of the person form (person-form.mjs PERSON_FORM_FIELDS), as loadPeople reads it. VTC is asked only of the people who work in the mine. */
/* 26 Dec 2026 ("Employee Master Data: Column Status", "Yes, build it"): the mandatory boxes are those of the file, in its order
   (person-form-fields.mjs MANDATORY_FIELDS, by the same labels), and the driving licence of a driver or operator. PAN and VTC remain optional. */
const HELD={fatherName:p=>p.father,designation:p=>p.designation,joiningDate:p=>p.joined,dob:p=>p.dob,mobile:p=>p.mobile,emergency:p=>p.emergency,marital:p=>p.marital,address:p=>p.address,
  district:p=>p.district,state:p=>p.state,pin:p=>p.pin,aadhaar:p=>p.aadhaar,uan:p=>p.uan,bankName:p=>p.bankName,accountNo:p=>p.bank,ifscCode:p=>p.ifsc,branch:p=>p.branch,nomineeName:p=>p.nominee,
  nomineeRelation:p=>p.nomineeRel,identMark:p=>p.identMark,refType:p=>hasReferenceType(p.refType),refName:p=>p.ref,accommodation:p=>p.accommodation,local:p=>p.local,workingHours:p=>p.hours,category:p=>p.skill,caste:p=>p.caste,department:p=>p.department};
const REQUIRED=[...MANDATORY_FIELDS.map(field=>[PERSON_FORM_FIELDS[field].label,HELD[field]]),
  ['DL number',person=>!needsLicence(person)||person.dlNo],['DL valid upto',person=>!needsLicence(person)||person.dlTill]];
/** The mandatory boxes of the file this person holds nothing for, by their keys (the Excel import's "Mandatory missing"); the licence is not one of them. */
export const missingKeysOf=person=>MASTER_FIELDS.filter(field=>!HELD[field](person));
/** The boxes of the form that hold nothing for this person. */
export const missingOf=person=>REQUIRED.filter(([,held])=>!held(person)).map(([label])=>label);
/* 29 Dec 2026 (owner, with Serial No. 1 and Update progress on the screen: "the 100% completed form should appear in
   different columns, and the another who are only partially filled but got approved … in different column"; shown
   Serial-1-Complete-Split-Preview.html with ten points, "Yes, build it"). An approved person (moved by the RHR's OTP) is
   "100% complete" when nothing mandatory is missing on record today: the mandatory boxes, the licence of a driver or
   operator, and the scans of the form (ctx.scans: person id → the scans missing; person-scans.mjs). Else "partly filled,
   approved". Judged on the record as it stands, so a person moves between the two by itself; nobody goes back to Excel.
   The scans not read: null, and the page says "not read", never a guess. A context with no scans reading asks none. */
const scanGaps=async ctx=>{if(!ctx.scans)return new Map();try{return await ctx.scans();}catch{return null;}};
/* 31 Dec 2026, point 6: a driver's or operator's licence that is over is not 100% complete until it is renewed (today still counts). */
const expiredOf=(person,today)=>needsLicence(person)&&person.dlTill&&today&&person.dlTill<today?[EXPIRED_WORDS]:[];
/** What this person still lacks: the scans first, as the form lists them, then the boxes, then a licence that has expired. */
export const gapsOf=(person,scans,today)=>[...(scans?.get(String(person.id))||[]),...missingOf(person),...expiredOf(person,today)];
export const FILL_NAMES={complete:'Updated · 100% complete',partly:'Updated · partly filled (approved by OTP)'};

/* The automatic Employee Status in the lists (26 Dec 2026: "add employee status column in Serial No. 1 lists also"): the Dashboard's one
   reading of everybody (ctx.status, employee-status.mjs). Shown only. Not read: the column says so, never a guess. */
const STATUS_COLUMN=['status','Employee status'];
async function statusReader(ctx){
  const all=ctx.status?await ctx.status():null;
  return person=>all?statusWords(all.get(person.id)):'Not read';
}
/* The count on the table (26 Dec 2026: "add Leave / Inactive count on the Serial No. 1 table"): the same reading, so a figure and its list agree. */
const STATUS_COUNTS={Leave:'leave',Inactive:'inactive'};
export const STATUS_LISTS={Leave:'On leave: absent 31 days or more',Inactive:'Inactive: absent 90 days or more'};
const sourceOf=person=>person.joinedId||person.source==='joining'?'software':'excel';
/* Moved by the form and the RHR's OTP: for good, whatever is still blank (the list of Excel import says what is missing). */
const isUpdated=(person,updated)=>Boolean(updated?.has(person.id));
/** The Audit Trail's saves on a screen, as the page keeps them; null when it could not be read. */
export const updatedOf=async ctx=>ctx.updated?await ctx.updated():new Map();
const keyOf=(person,updated)=>sourceOf(person)==='software'?'software':isUpdated(person,updated)?'updated':'excel';
/** "Data came from" of a person: MIS HR enrolled, Excel to MIS HR updated or Excel import in HR. */
export const cameFrom=(person,updated)=>SOURCE_NAMES[keyOf(person,updated)];
const licenceMark=person=>needsLicence(person)?{licence:1}:{};

/** One designation written in several ways is one category: TIPPER DRIVER = Tipper Driver = DRIVER (TIPPER). */
export function categoryOf(person){
  let words=String(person.designation||person.category||'').toUpperCase().replace(/[._\-/]+/g,' ').replace(/\s+/g,' ').trim();
  if(!words)return 'Not set';
  const turned=words.match(/^(DRIVER|OPERATOR|HELPER)\s*\(\s*(.+?)\s*\)$/)||words.match(/^(DRIVER|OPERATOR|HELPER) ([A-Z0-9 ]+)$/);
  if(turned)words=turned[2]+' '+turned[1];
  return words.replace(/[A-Z0-9]+/g,word=>WORDS[word]||(word.length<=3&&!/[AEIOUY]/.test(word)?word:word[0]+word.slice(1).toLowerCase())).slice(0,100);
}
const paid=line=>Number(line?.payableDays)>0||Number(line?.toPay??line?.net)>0;
const placeOf=site=>siteDisplayName(site?.name||'Unassigned',site?.code||'');

export function createDriverMaster({now=()=>Date.now(),salarySheet,fail,answer,showDay,showTime=String,monthWords,log=console.error}){
  const places=ctx=>{const names=new Map(ctx.base.sites.map(site=>[site.id,placeOf(site)]));return person=>names.get(person.siteId)||person.site||'Unassigned';};
  async function master(ctx){
    const place=places(ctx),cells=new Map(),updated=await updatedOf(ctx),status=ctx.status?await ctx.status():null,scans=updated?await scanGaps(ctx):null;
    for(const person of ctx.active){
      const site=place(person),category=categoryOf(person),key=site+'|'+person.group+'|'+category,from=sourceOf(person);
      if(!cells.has(key))cells.set(key,{site,group:person.group,category,software:0,excel:0,updated:0,complete:0,partly:0,leave:0,inactive:0});
      const moved=from==='excel'&&isUpdated(person,updated);
      cells.get(key)[moved?'updated':from]++;
      // The approved, in two: nothing mandatory missing, or still missing some. Both are inside "updated".
      if(moved&&scans)cells.get(key)[gapsOf(person,scans,ctx.today).length?'partly':'complete']++;
      const away=STATUS_COUNTS[status?.get(person.id)?.status];
      if(away)cells.get(key)[away]++;
    }
    // When the Audit Trail could not be read nobody can be told apart: the page says so, and Excel then holds them all.
    // The Employee Status not read: the page says "not read" in its two columns, never noughts.
    return {cells:[...cells.values()],updatedRead:updated!==null,completeRead:Boolean(updated&&scans),statusRead:Boolean(status)};
  }

  /** The people paid at a site for a month: number → {name, designation}; which sheets are saved; null when not read. */
  const kept=new Map();
  // Kept five minutes for everybody, and never shown older: a sheet saved a moment ago is what this report is opened for.
  const sheetsOf=(site,month)=>{
    const key=site+'|'+month,have=kept.get(key);
    if(have&&now()-have.at<SHEET_KEEP_MS)return have.value;
    const value=readSheets(site,month);kept.set(key,{at:now(),value});
    value.catch(()=>{if(kept.get(key)?.value===value)kept.delete(key);});
    return value;
  };
  async function readSheets(site,month){
    const people=new Map(),saved=[];
    for(const scheme of SCHEMES){
      const sheet=await salarySheet(site,month,scheme);
      if(!sheet?.run)continue;
      saved.push(scheme);
      for(const line of Array.isArray(sheet.lines)?sheet.lines:[]){
        const code=String(line.employeeId||line.number||'').trim(),number=employeeNumber(line.number||line.employeeId)||code;
        if(number&&paid(line))people.set(number,{code,name:String(line.name||'').trim(),designation:String(line.designation||'').trim()});
      }
    }
    return {people,saved};
  }

  /** Every person who counts in report B, each with the site, the category and what happened. */
  async function movements(ctx,month){
    const before=monthsBack(month,2)[0],place=places(ctx),mines=Object.values(SITE_NAMES);
    const own=[...new Set(ctx.sites.map(placeOf))],payroll=(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management');
    // Every mine is read, not only the login's own: a person now paid at another site has moved, and is not "left".
    const read=new Map(),jobs=payroll?mines.flatMap(site=>[[site,before],[site,month]]):[];
    await Promise.all(Array.from({length:AT_ONCE},async()=>{for(let job=jobs.shift();job;job=jobs.shift()){
      const [site,one]=job;
      try{read.set(site+'|'+one,await sheetsOf(site,one));}catch(error){read.set(site+'|'+one,null);log('Driver Master salary sheet not read: '+site+' '+one+': '+(error?.message||error));}
    }}));
    const byNumber=new Map();
    for(const person of ctx.base.people){const key=person.number||person.code;if(key&&(!byNumber.has(key)||(byNumber.get(key).gone&&!person.gone)))byNumber.set(key,person);}
    const paidAt=one=>{const map=new Map();for(const site of mines)for(const number of read.get(site+'|'+one)?.people.keys()||[])map.set(number,[...(map.get(number)||[]),site]);return map;};
    const was=paidAt(before),paidNow=paidAt(month);
    const sites=own.map(site=>{
      const old=read.get(site+'|'+before),fresh=read.get(site+'|'+month),mine=mines.includes(site);
      const unread=payroll&&mine&&(old===null||fresh===null),compared=Boolean(old?.saved.length&&fresh&&old.saved.every(scheme=>fresh.saved.includes(scheme)));
      return {site,state:!payroll?'noAccess':unread?'unread':!mine?'none':compared?'ready':'waiting',before:Boolean(old?.saved.length)};
    });
    const state=new Map(sites.map(one=>[one.site,one.state])),out=[];
    const put=(what,site,number,line,person,detail='')=>{const who=person||{designation:line?.designation||'',category:''};
      out.push({what,site,code:person?.code||line?.code||number,name:person?.name||line?.name||'',designation:person?.designation||line?.designation||'',group:person?.group||groupOf(who),category:categoryOf(who),id:person?.id||'',detail});};
    // Approved leave that touches the month, by person.
    const requests=await ctx.requests(),from=month+'-01',until=nextMonth(month)+'-01',onLeave=new Map();
    for(const row of requests.leave||[]){
      const start=isoDate(row.fromDate),end=isoDate(row.toDate)||start,person=ctx.base.byId.get(String(row.employeeId||''));
      if(row.status==='APPROVED'&&person&&start&&start<until&&end>=from)onLeave.set(person,`Leave ${showDay(start)} to ${showDay(end)}`);
    }
    for(const site of own){
      const ready=state.get(site)==='ready',old=read.get(site+'|'+before),fresh=read.get(site+'|'+month);
      for(const [number,line] of old?.people||[]){
        const person=byNumber.get(number);put('before',site,number,line,person);
        if(!ready||fresh.people.has(number))continue;
        const elsewhere=(paidNow.get(number)||[]).filter(one=>one!==site),current=person&&place(person);
        if(elsewhere.length)put('movedOut',site,number,line,person,'Paid at '+elsewhere.join(', '));
        else if(person?.gone)put('left',site,number,line,person,person.left?'Left '+showDay(person.left):'Marked Left, no leaving date');
        else if(person&&onLeave.has(person))put('leave',site,number,line,person,onLeave.get(person));
        else put('check',site,number,line,person,!person?'Not on the Employee Master':current!==site?`Employee Master shows ${current}`:'No leave and no leaving is recorded');
      }
      if(ready)for(const [number,line] of fresh.people){
        const person=byNumber.get(number);put('after',site,number,line,person);
        if(old.people.has(number))continue;
        const elsewhere=(was.get(number)||[]).filter(one=>one!==site);
        if(elsewhere.length)put('movedIn',site,number,line,person,'Was paid at '+elsewhere.join(', '));
        else put('added',site,number,line,person,person?.joined?'Joined '+showDay(person.joined):'No joining date');
      }
    }
    for(const person of ctx.people){
      const site=place(person);if(state.get(site)==='ready')continue;
      if(monthOf(person.joined)===month)put('added',site,person.number,null,person,'Joined '+showDay(person.joined));
      if(person.gone&&monthOf(person.left)===month)put('left',site,person.number,null,person,'Left '+showDay(person.left));
    }
    return {before,sites,people:out,payroll};
  }

  const monthAsked=(ctx,value)=>{const current=monthOf(ctx.today),last=current<FIRST_MONTH?FIRST_MONTH:current;return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value||''))&&value>=FIRST_MONTH&&value<=last?value:last;};
  async function change(ctx,asked){
    const month=monthAsked(ctx,asked),got=await movements(ctx,month),cells=new Map();
    for(const one of got.people){
      const key=one.site+'|'+one.group+'|'+one.category;
      if(!cells.has(key))cells.set(key,{site:one.site,group:one.group,category:one.category,...Object.fromEntries(Object.keys(WHAT).map(what=>[what,0]))});
      cells.get(key)[one.what]++;
    }
    const months=[];for(let one=FIRST_MONTH;one<=monthAsked(ctx,'');one=nextMonth(one))months.unshift({key:one,label:`${monthWords(monthsBack(one,2)[0])} to ${monthWords(one)}`});
    return {month,months,beforeLabel:monthWords(got.before),afterLabel:monthWords(month),payroll:got.payroll,sites:got.sites,cells:[...cells.values()]};
  }

  /* Update progress: Step 1 every site, Step 2 the logins of the site asked (place), Step 3 the employees of the login
     asked (by; '*' = everybody of the site still under Imported from Excel). An employee is completed, or partly filled,
     under one login: the one whose save last changed a box of the form (else the last to save), so the logins add up to
     the site. The boxes a login changed are counted for that login whoever completed the employee. */
  const agoWords=at=>{const minutes=Math.max(0,Math.floor((now()-Date.parse(at))/60_000));return minutes<1?'just now':minutes<60?minutes+' min ago':minutes<1440?Math.floor(minutes/60)+' h ago':Math.floor(minutes/1440)+' d ago';};
  const BOXES=new Set(REQUIRED.map(([label])=>label));
  async function progress(ctx,params){
    const ask=key=>String(params.get(key)||'').slice(0,120),drivers=ask('drivers'),group=ask('group'),category=ask('category'),placeAsked=ask('place'),by=ask('by'),today=ask('day')==='today',cat=ask('cat'),show=['done','all','complete','partly'].includes(ask('show'))?ask('show'):'balance';
    const updated=await updatedOf(ctx),saves=ctx.saves?await ctx.saves():new Map();
    // Step 4 (the employees) carries the automatic Employee Status; the steps of figures do not ask for it.
    const statusOf=by?await statusReader(ctx):()=>'';
    const scans=updated&&saves?await scanGaps(ctx):null;
    if(!updated||!saves||!scans)return {read:false,sites:[],users:[],people:[],categories:[]};
    const place=places(ctx),since=now()-WORKING_NOW_MS,sites=new Map(),users=new Map(),people=[],cats=new Map();
    const inDay=save=>!today||save.day===ctx.today;
    for(const person of ctx.active){
      if(sourceOf(person)!=='excel'||(group&&person.group!==group)||(drivers&&(drivers==='yes')!==(person.group==='Drivers'))||(category&&categoryOf(person)!==category))continue;
      const site=place(person),mine=saves.get(person.id)||[],done=isUpdated(person,updated),missing=gapsOf(person,scans,ctx.today),full=done&&!missing.length;
      // The save that counts for the employee: the last that changed a box of the form, else the last of all.
      const last=mine[mine.length-1],credit=[...mine].reverse().find(save=>save.fields.some(field=>BOXES.has(field)))||last||(done?{by:updated.get(person.id).by,at:new Date(updated.get(person.id).at).toISOString(),day:'',fields:[],n:0}:null);
      if(!sites.has(site))sites.set(site,{site,todo:0,done:0,complete:0,partly:0,now:new Set(),last:null});
      const line=sites.get(site);line.todo++;if(done)line.done++;else if(last)line.partly++;if(full)line.complete++;
      for(const save of mine){if(Date.parse(save.at)>=since)line.now.add(save.by);if(!line.last||save.at>line.last.at)line.last={at:save.at,by:save.by,code:person.code,name:person.name};}
      if(site!==placeAsked)continue;
      // Step 3 (owner, 23 Dec 2026: "step no 3 should be category wise total, done and balance"): the site's categories.
      const kind=categoryOf(person);
      if(!cats.has(kind))cats.set(kind,{category:kind,group:person.group,todo:0,done:0,complete:0,partly:0});
      const cell=cats.get(kind);cell.todo++;if(done)cell.done++;else if(last)cell.partly++;if(full)cell.complete++;
      const status=full?'100% complete':done?'Approved, partly filled':last?'Partly':'Not started';
      for(const save of mine.filter(inDay)){
        if(!users.has(save.by))users.set(save.by,{by:save.by,completed:0,full:0,partly:0,boxes:new Map(),saves:0,at:'',people:new Set()});
        const user=users.get(save.by);user.saves+=save.n;if(save.at>user.at)user.at=save.at;user.people.add(person.id);
        for(const field of save.fields)user.boxes.set(field+'|'+person.id,field);
      }
      if(credit&&last&&inDay(credit)&&users.has(credit.by)){users.get(credit.by)[done?'completed':'partly']++;if(full)users.get(credit.by).full++;}
      const row=changed=>({empStatus:statusOf(person),code:person.code,name:person.name,designation:person.designation,changed,missing,at:last?showTime(last.at):'',by:credit?.by||'',status,open:{k:'person',id:person.id}});
      if(by==='*'){if((!cat||kind===cat)&&(show==='all'||(show==='complete'?full:show==='partly'?done&&!full:(show==='done')===done)))people.push(row([...new Set(mine.flatMap(save=>save.fields))]));}
      else if(by){const own=mine.filter(save=>save.by===by&&inDay(save));if(own.length)people.push({...row([...new Set(own.flatMap(save=>save.fields))]),at:showTime(own[own.length-1].at)});}
    }
    // Done % is the 100% complete (owner, 29 Dec 2026): approved with details missing is not done. approvedPct is the Done % of before.
    const share=line=>line.todo?Math.round(line.complete*100/line.todo):0,approved=line=>line.todo?Math.round(line.done*100/line.todo):0;
    const top=boxes=>{const count=new Map();for(const field of boxes.values())count.set(field,(count.get(field)||0)+1);return [...count].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,3).map(([field])=>field);};
    return {read:true,place:sites.has(placeAsked)?placeAsked:'',by:by==='*'||users.has(by)?by:'',cat:by==='*'&&cats.has(cat)?cat:'',show:by==='*'?show:'',
      categories:[...cats.values()].map(cell=>({...cell,approvedPartly:cell.done-cell.complete,balance:cell.todo-cell.done,pct:share(cell),approvedPct:approved(cell)})).sort((a,b)=>b.todo-a.todo||a.category.localeCompare(b.category)),
      sites:[...sites.values()].map(line=>({site:line.site,todo:line.todo,done:line.done,complete:line.complete,approvedPartly:line.done-line.complete,balance:line.todo-line.done,partly:line.partly,pct:share(line),approvedPct:approved(line),now:[...line.now].sort(),
        last:line.last?agoWords(line.last.at):'',lastAt:line.last?.at||'',lastBy:line.last?.by||'',lastCode:line.last?.code||'',lastName:line.last?.name||''})).sort((a,b)=>b.pct-a.pct||b.complete-a.complete||b.done-a.done||a.site.localeCompare(b.site)),
      users:[...users.values()].map(user=>({by:user.by,completed:user.completed,full:user.full,approvedPartly:user.completed-user.full,partly:user.partly,boxes:user.boxes.size,saves:user.saves,employees:user.people.size,last:agoWords(user.at),lastAt:user.at,now:Date.parse(user.at)>=since,top:top(user.boxes)}))
        .sort((a,b)=>b.full-a.full||b.completed-a.completed||b.boxes-a.boxes||a.by.localeCompare(b.by)),
      people:people.sort((a,b)=>a.name.localeCompare(b.name)||a.code.localeCompare(b.code))};
  }

  /* Serial No. 2, Excel to MIS HR day-wise: each Excel person moved, on the India day of the first save with the RHR's
     OTP, counted by site and category. The page draws day × site and, for one site, day × category. */
  const indiaDay=at=>new Date(new Date(at).getTime()+19_800_000).toISOString().slice(0,10);
  const FIRST_DAY=indiaDay(MOVED_FROM);
  async function moved(ctx){
    const updated=await updatedOf(ctx);
    if(!updated)return {read:false,from:FIRST_DAY,today:ctx.today,cells:[],totals:[],sites:[]};
    const place=places(ctx),cells=new Map(),sites=new Set(),totals=new Map();
    for(const person of ctx.active){
      if(sourceOf(person)!=='excel')continue;
      const site=place(person),category=categoryOf(person),total=site+'|'+category;sites.add(site);
      // Everybody who came from Excel, moved or not, by site and category: what a percentage is of.
      if(!totals.has(total))totals.set(total,{site,category,n:0});
      totals.get(total).n++;
      const got=updated.get(person.id);if(!got)continue;
      const day=indiaDay(got.first),key=day+'|'+site+'|'+category;
      if(!cells.has(key))cells.set(key,{day,site,group:person.group,category,n:0});
      cells.get(key).n++;
    }
    return {read:true,from:FIRST_DAY,today:ctx.today,cells:[...cells.values()],totals:[...totals.values()],sites:[...sites].sort(),excel:ctx.active.filter(person=>sourceOf(person)==='excel').length};
  }

  const report=(ctx,tab,params)=>tab==='driver-master'?master(ctx):tab==='update-progress'?progress(ctx,params):tab==='excel-moved'?moved(ctx):change(ctx,params.get('month'));

  /* The employees moved (Serial No. 2), and what the form changed for one of them, from the Audit Trail. */
  const FORM_SQL=`SELECT created_at AS at,actor AS "by",detail FROM hr_audit WHERE kind='personForm' AND action='PERSON_FORM_SAVED' AND record_id=$1 AND created_at>=$2::timestamptz ORDER BY created_at`;
  async function movedList(ctx,spec){
    const place=places(ctx),updated=await updatedOf(ctx);
    if(!updated)fail('The Audit Trail could not be read just now. Press Refresh in a minute.');
    if(spec.k==='formChanges'){
      const person=ctx.active.find(one=>one.id===spec.id);
      if(!person)fail('This employee is not on the Employee Master any more.',404);
      const saves=await ctx.read('form changes',FORM_SQL,[person.id,MOVED_FROM]);
      if(!saves)fail('The Audit Trail could not be read just now. Press Refresh in a minute.');
      const rows=[];
      for(const save of saves){
        const detail=save.detail||{},plain=detail.changes&&typeof detail.changes==='object'?detail.changes:{};
        for(const label of Array.isArray(detail.fields)?detail.fields:[]){
          const field=Object.keys(PERSON_FORM_FIELDS).find(key=>PERSON_FORM_FIELDS[key].label===label),change=field&&plain[field];
          rows.push({at:showTime(save.at),by:String(detail.requestedBy||save.by||''),approved:Array.isArray(detail.rhr)?detail.rhr.join(', '):'',field:label,
            before:change?String(change.from||'(blank)'):'(not kept: bank, UAN and PAN numbers are never in the Audit Trail)',after:change?String(change.to||''):'changed'});
        }
      }
      return answer(`${person.code} ${person.name} · what the form changed`,[['at','Saved on'],['by','Filled by'],['approved','RHR'],['field','Box'],['before','Before'],['after','After']],rows,
        rows.length?'':'No change of the form with the RHR\'s OTP is in the Audit Trail for this employee.');
    }
    const rows=ctx.active.filter(person=>sourceOf(person)==='excel'&&updated.has(person.id)).map(person=>{const got=updated.get(person.id);
      return {code:person.code,name:person.name,site:place(person),designation:person.designation,category:categoryOf(person),day:indiaDay(got.first),on:showTime(got.first),by:got.firstBy,fields:got.fields.join(', '),
        open:{k:'formChanges',id:person.id},...licenceMark(person)};})
      .filter(row=>(!spec.day||row.day===spec.day)&&(!spec.place||row.site===spec.place)&&(!spec.category||row.category===spec.category))
      .sort((a,b)=>a.day.localeCompare(b.day)||a.site.localeCompare(b.site)||a.name.localeCompare(b.name));
    const named=[spec.day&&showDay(spec.day),spec.place,spec.category].filter(Boolean).map(part=>' · '+part).join('');
    return answer(SOURCE_NAMES.updated+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['on','Moved on'],['by','Saved by'],['fields','Boxes changed']],
      rows.map(({day:_d,category:_c,...row})=>row),rows.length?'Press a name for what the form changed: before and after.':'Nobody has moved here yet. An employee appears here once the form is saved with the RHR\'s OTP; press the name then for what the form changed.');
  }

  /** The names behind one figure: {k:'driverMaster',from} or {k:'leftAdded',what,of}, with place, category, group, drivers. */
  async function list(ctx,spec){
    if(spec.k==='excelMoved'||spec.k==='formChanges')return movedList(ctx,spec);
    if(spec.k!=='driverMaster'&&spec.k!=='leftAdded')return null;
    const fits=one=>(!spec.place||one.site===spec.place)&&(!spec.category||one.category===spec.category)&&(!spec.group||one.group===spec.group)&&(!spec.drivers||(spec.drivers==='yes')===(one.group==='Drivers'));
    const named=[spec.place,spec.category||spec.group||(spec.drivers==='yes'?'Drivers':spec.drivers==='no'?'Not drivers':'')].filter(Boolean).map(part=>' · '+part).join('');
    const order=(a,b)=>a.site.localeCompare(b.site)||a.name.localeCompare(b.name);
    if(spec.k==='driverMaster'){
      const place=places(ctx);
      // A Leave or Inactive figure of the table: the people of that status, whatever their data came from.
      let only=()=>true;
      if(spec.status){
        if(!STATUS_LISTS[spec.status])fail('This list is not known.');
        const all=ctx.status?await ctx.status():null;
        if(!all)fail('The Employee Status could not be read just now. Press Refresh in a minute.');
        only=person=>all.get(person.id)?.status===spec.status;
      }
      if(spec.from==='updated'){
        const statusOf=await statusReader(ctx);
        const updated=await updatedOf(ctx);
        if(!updated)fail('The Audit Trail could not be read just now. Press Refresh in a minute.');
        // fill: 'complete' (nothing mandatory missing) or 'partly' (approved, details still missing); none = both.
        const fill=FILL_NAMES[spec.fill]?spec.fill:'',scans=await scanGaps(ctx);
        if(!scans)fail('The scans of the form could not be read just now. Press Refresh in a minute.');
        const rows=ctx.active.filter(person=>sourceOf(person)==='excel'&&isUpdated(person,updated)).map(person=>({person,gaps:gapsOf(person,scans,ctx.today)}))
          .filter(({gaps})=>!fill||(fill==='complete')===!gaps.length).map(({person,gaps})=>{const got=updated.get(person.id);
          return {code:person.code,name:person.name,site:place(person),designation:person.designation,missing:gaps.join(', ')||'Nothing missing',
            at:[showTime(got.at),got.by].filter(Boolean).join(' · '),status:statusOf(person),group:person.group,category:categoryOf(person),open:{k:'person',id:person.id},...licenceMark(person)};}).filter(fits).sort(order);
        return answer((fill?FILL_NAMES[fill]:SOURCE_NAMES.updated)+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['missing','Still missing'],['at','Last updated'],STATUS_COLUMN],rows.map(({group:_g,category:_c,...row})=>row),
          fill==='partly'&&rows.length?'Approved by the RHR\'s OTP with mandatory details still missing. Press a name to open the form and finish it; the employee then moves to 100% complete by itself.':'');
      }
      // "Imported from Excel" is the people not updated since; the Audit Trail not read leaves them all there, as the count does.
      const changed=await updatedOf(ctx),statusOf=await statusReader(ctx),scans=spec.from==='excel'?await scanGaps(ctx):null;
      const rows=ctx.active.filter(only).map(person=>({status:statusOf(person),code:person.code,name:person.name,site:place(person),designation:person.designation,joined:showDay(person.joined),key:keyOf(person,changed),from:cameFrom(person,changed),missing:gapsOf(person,scans,ctx.today).join(', ')||'Nothing missing: save the form once',group:person.group,category:categoryOf(person),open:{k:'person',id:person.id},...licenceMark(person)}))
        .filter(row=>fits(row)&&(!spec.from||row.key===spec.from)).sort(order);
      // Imported from Excel says what each person still needs to move to Updated in software.
      const excel=spec.from==='excel';
      return answer((spec.status?STATUS_LISTS[spec.status]:spec.from==='software'?SOURCE_NAMES.software:excel?SOURCE_NAMES.excel:'Active employees')+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['joined','Joined'],excel?['missing','Still missing']:['from','Data came from'],STATUS_COLUMN],
        rows.map(({group:_g,category:_c,key:_k,missing,from,...row})=>excel?{...row,missing}:{...row,from}));
    }
    if(!WHAT[spec.what])fail('This list is not known.');
    const month=monthAsked(ctx,spec.of),got=await movements(ctx,month),label=spec.what==='before'?`Paid, ${monthWords(got.before)}`:spec.what==='after'?`Paid, ${monthWords(month)}`:`${WHAT[spec.what]}, ${monthWords(month)}`;
    return answer(label+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['detail','Detail']],
      got.people.filter(one=>one.what===spec.what&&fits(one)).sort(order).map(({code,name,site,designation,detail,id})=>({code,name,site,designation,detail,...(id?{open:{k:'person',id}}:{})})));
  }
  return {report,list};
}


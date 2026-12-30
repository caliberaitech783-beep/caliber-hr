/* Payroll Management › Salary Headcount Reconciliation (owner, 30 Dec 2026).
   His words: "last month salary was for 1000 person ... this month salary is made for 1100 persons ... differance of salary
   in 200 persons ... i need the differance should be fill out before making new salary ... the mistake made from hr person
   (with name and ID) ... clear the differance (with new, with seperation, not done seperation, on leave) ... than only
   should process for new salary." Shown docs/Salary-Headcount-Reconciliation-Preview.html with eight points and a
   suggested answer each: "Make it site wise for every user ... admin and directors should have view for all sites ...
   build it now".

   What is compared, for one site and month: the people paid on last month's saved salary sheets of Pulse-II against the
   people with a payable day on this month's Final Attendance Roster (what the new salary is made from). Every person on
   one side only is a difference. The records fill the reason where they prove it (joining date, LEFT status, another
   site, approved leave); the rest are "to be checked" and the Site HR chooses. The Site HR sends the site to the RHR of
   the region, who passes it or sends it back. Pulse-II asks misSalaryReconciliation before it works a salary out.
   Nothing here changes an employee, attendance or pay. */
import {keyMatches} from './attendance.mjs';
import {siteIds,isAllSiteAdmin} from './scope.mjs';
import {SITE_NAMES,hrSiteCode} from './mis-site-move.mjs';
import {siteDisplayName} from './site-names.mjs';
import {separationMarks,FNF_SOURCE} from './separation-marks.mjs';
import {SITE_STAFF_DIRECTORS,siteStaffRegionalHr} from './site-staff-routing.mjs';
import {PERSON_FORM_SITE_HR,personFormSiteHr} from './person-form-approvers.mjs';
import {employeeNumber,groupOf,istDay,monthOf,monthsBack,nextMonth} from './dashboard-data.mjs';

export const RECON_FIRST_MONTH='2026-12';
/* A separation is late when it was entered more than this many days after the leaving date (the build's guess). */
export const LATE_DAYS=7;
const SCHEMES=['HPC','FIX'],SHEET_KEEP_MS=5*60_000,AT_ONCE=4,FRESH_MS=30*60_000;
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>String(value??'').trim();
const lower=value=>text(value).toLowerCase();
const day=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}-${iso.slice(0,4)}`:'';
/** The month the page opens on: last month, never before the first month. */
export const defaultReconMonth=ms=>{const last=monthsBack(monthOf(istDay(ms)),2)[0];return last<RECON_FIRST_MONTH?RECON_FIRST_MONTH:last;};
export const monthWords=month=>`${MONTHS[Number(month.slice(5,7))-1]} ${month.slice(0,4)}`;
const validMonth=value=>/^\d{4}-(0[1-9]|1[0-2])$/.test(text(value));
/* Two Site Master lines of one mine are one site here. */
const canon=code=>({'WCL-GAURI-PAUNI':'WCL-GAURI','NCL-JAYANT-W':'NCL-JAYANT'})[text(code).toUpperCase()]||text(code).toUpperCase();

/* What the Site HR may choose for a line the records do not explain. mistake: counted against an HR person. */
export const RECON_CHOICES=Object.freeze({
  Added:[{key:'rejoined',label:'Rejoined'},{key:'leaveLast',label:'Was on leave / absent the whole of last month'},{key:'holdLast',label:'Salary was on hold last month'},
    {key:'noForm',label:'Joining form not approved yet',mistake:'On salary list, joining form not approved'},{key:'other',label:'Other (write a remark)'}],
  Dropped:[{key:'notDone',label:'Left: separation not done',mistake:'Separation not done'},{key:'absent',label:'Absent the whole month, still working (no leave applied)'},
    {key:'noTransfer',label:'Moved to another site, transfer not entered',mistake:'Transfer not entered'},{key:'hold',label:'Salary on hold this month'},{key:'other',label:'Other (write a remark)'}],
});
export const MISTAKE_KINDS=['Separation not done','Separation entered late','On salary list, joining form not approved','Transfer not entered'];
const paid=line=>Number(line?.payableDays)>0||Number(line?.toPay??line?.net)>0;
const kindOf=group=>group==='Drivers'||group==='Operators'?'Driver / Operator':'Staff';

/** The HR person a mistake of the site is counted against: the Site HR of the site, with the Caliber ID. */
export function siteHrOf(code){
  const hr=personFormSiteHr(code);
  return hr?{name:hr.name,id:hr.employeeId,why:'Site HR of the site'}:{name:'Site HR not set for this site',id:'',why:'No Site HR is on the list'};
}
const loginOf=by=>{const hr=PERSON_FORM_SITE_HR.find(one=>lower(one.username)===lower(by));return hr?{name:hr.name,id:hr.employeeId}:{name:text(by),id:''};};

/**
 * The differences of one site: every person on one side only, with the reason the records prove, or none.
 * before: Map number → {code,name,designation,days} (paid here last month); roster: the people of this month's roster;
 * elsewhere: Map number → [sites paid at last month, other than this]; people: everybody on the Employee Master;
 * placeOf: person → canonical site code; siteName: code → name; leave: Map person id → words; entries: Map person id → {at,by}.
 */
export function reconcile({code,month,before,roster,elsewhere=new Map(),people=[],placeOf=()=>'',siteName=c=>c,leave=new Map(),entries=new Map(),separated=new Map()}){
  const prev=monthsBack(month,2)[0],byNumber=new Map();
  // One person a number: a line at this site first, then one that has not left.
  const rank=person=>(placeOf(person)===code?2:0)+(person.gone?0:1);
  for(const person of people){const key=person.number||employeeNumber(person.code);if(key&&(!byNumber.has(key)||rank(person)>rank(byNumber.get(key))))byNumber.set(key,person);}
  const now=new Map();
  for(const one of roster||[]){
    const number=employeeNumber(one.number||one.employeeId)||text(one.number||one.employeeId),days=Number(one.payableDays??one.workingDays)||0;
    if(number&&days>0)now.set(number,{code:text(one.employeeId)||number,name:text(one.name),designation:text(one.designation),days});
  }
  const lines=[];
  const put=(side,number,line,other,auto='',proof='',mistake='',who=null)=>{
    const person=byNumber.get(number),designation=person?.designation||line.designation||'';
    lines.push({key:side[0]+number,number,code:person?.code||line.code||number,name:person?.name||line.name||'',designation,kind:kindOf(person?.group||groupOf({designation,category:''})),side,
      before:side==='Dropped'?line.days||0:0,now:side==='Added'?line.days||0:other?.days||0,auto,proof,mistake,who,personId:person?.id||''});
  };
  for(const [number,line] of now){
    if(before.has(number))continue;
    const person=byNumber.get(number),was=elsewhere.get(number)||[];
    if(was.length)put('Added',number,line,null,'Transferred in',`Paid at ${was.join(', ')} in ${monthWords(prev)}`);
    else if(!person)put('Added',number,line,null,'','Not on the Employee Master: no approved joining form is on record for this number.');
    else if(person.joined&&person.joined>=prev+'-01')put('Added',number,line,null,'New joining',`Joined ${day(person.joined)}`);
    else put('Added',number,line,null,'',`${person.joined?'Joined '+day(person.joined):'No joining date on record'}, but not paid here in ${monthWords(prev)}. No reason is on record.`);
  }
  for(const [number,line] of before){
    if(now.has(number))continue;
    const person=byNumber.get(number),zero=(roster||[]).some(one=>(employeeNumber(one.number||one.employeeId)||text(one.number))===number);
    if(!person){put('Dropped',number,line,null,'','Not on the Employee Master any more.');continue;}
    // Employee Separation approved, F&F not done yet (30 Dec 2026): the Status is still Active, but the person has left.
    if(!person.gone&&separated.has(number)){const sep=separated.get(number);put('Dropped',number,line,null,'Left (separation done)',`${sep.no} approved, exit date ${day(sep.exitDate)}. F&F pending`);continue;}
    if(person.gone){
      const entry=entries.get(person.id),entered=entry?.at?istDay(Date.parse(entry.at)):'';
      const gap=person.left&&entered?Math.round((Date.parse(entered)-Date.parse(person.left))/86_400_000):0;
      if(gap>LATE_DAYS){const login=loginOf(entry.by);
        put('Dropped',number,line,null,'Left (separation entered late)',`Status LEFT, leaving date ${day(person.left)}, entered on ${day(entered)}: ${gap} days late`,'Separation entered late',
          entry.by?{...login,why:'Made the late entry (Audit Trail)'}:siteHrOf(code));}
      else put('Dropped',number,line,null,'Left (separation done)',person.left?`Status LEFT, leaving date ${day(person.left)}${entered?', entered on '+day(entered):''}`:'Status LEFT, no leaving date');
    }
    else if(placeOf(person)&&placeOf(person)!==code)put('Dropped',number,line,null,'Transferred out',`Employee Master shows ${siteName(placeOf(person))}`);
    else if(leave.has(person.id))put('Dropped',number,line,null,'On leave',leave.get(person.id));
    else put('Dropped',number,line,null,'',`${zero?'On the roster with no payable day':'Not on the roster'} in ${monthWords(month)}. Still Active in Employee Master. No leave, no transfer.`);
  }
  const order={Added:0,Dropped:1};
  return {lines:lines.sort((a,b)=>Number(Boolean(a.auto))-Number(Boolean(b.auto))||order[a.side]-order[b.side]||a.name.localeCompare(b.name)),last:before.size,now:now.size};
}

/** The lines with the Site HR's answers on them: reason, cleared, the mistake and who it is counted against. */
export function withAnswers(code,lines,answers={}){
  return (lines||[]).map(line=>{
    if(line.auto)return {...line,reason:line.auto,choice:'',remark:'',cleared:true,by:'',at:''};
    const got=answers[line.key],choice=got&&RECON_CHOICES[line.side].find(one=>one.key===got.choice);
    if(!choice)return {...line,reason:'',choice:'',remark:'',cleared:false,by:'',at:''};
    return {...line,reason:choice.label,choice:choice.key,remark:text(got.remark),cleared:true,by:text(got.by),at:text(got.at),mistake:choice.mistake||'',who:choice.mistake?siteHrOf(code):null};
  });
}
/** The figures of a site, and its mistakes, from its lines. */
export function summaryOf(base,lines){
  const added=lines.filter(line=>line.side==='Added').length;
  return {last:base.last,now:base.now,added,dropped:lines.length-added,auto:lines.filter(line=>line.auto).length,check:lines.filter(line=>!line.cleared).length,
    mistakes:lines.filter(line=>line.mistake&&line.cleared).map(line=>({code:line.code,name:line.name,what:line.mistake,who:line.who}))};
}
/** The mistake register: one line an HR person and site, counted by kind, most first. */
export function registerOf(rows){
  const out=new Map();
  for(const row of rows)for(const one of row.summary?.mistakes||[]){
    const who=one.who||{name:'Not known',id:'',why:''},key=row.code+'|'+who.name+'|'+who.id;
    if(!out.has(key))out.set(key,{name:who.name,id:who.id,site:row.name,why:who.why,counts:Object.fromEntries(MISTAKE_KINDS.map(kind=>[kind,0])),total:0});
    const line=out.get(key);line.counts[one.what]=(line.counts[one.what]||0)+1;line.total++;
  }
  return [...out.values()].sort((a,b)=>b.total-a.total||a.site.localeCompare(b.site)||a.name.localeCompare(b.name));
}

export const SALARY_RECON_SCHEMA=`CREATE TABLE IF NOT EXISTS hr_salary_recon(
  site_code text NOT NULL, month text NOT NULL, status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SENT','PASSED')),
  lines jsonb NOT NULL DEFAULT '[]', base jsonb NOT NULL DEFAULT '{}', answers jsonb NOT NULL DEFAULT '{}', summary jsonb, snapshot jsonb, computed_at timestamptz,
  sent_by text, sent_at timestamptz, passed_by text, passed_at timestamptz, back_by text, back_at timestamptz, back_reason text,
  PRIMARY KEY(site_code,month))`;

/** Which roster of a site and month is still not final: '' when both are (or the month is locked for salary). */
/* When each roster was marked final, and when the month was locked (Pulse-II keeps {by,name,at} on a final mark): kept with
   the figures when a site is worked out, and compared at Send and at Pass. A roster opened, changed and marked final again
   reads "final" both times; only its time tells (owner, 30 Dec 2026: "close the gap between Send and Pass"). */
const moment=value=>{const at=Date.parse(value||'');return Number.isFinite(at)?new Date(at).toISOString():'';};
export const rosterMark=state=>[moment(state?.roster1?.at),moment(state?.roster2?.at),moment(state?.lockedAt)];
/* A lock made after the site was worked out is no change of the roster; a lock that differs from the one seen is. Figures
   kept before the marks were kept (no mark) are not judged, and neither is a time Pulse-II did not give when the site was worked out:
   a missing time must never stop a Send. */
export const rosterMoved=(kept,now)=>Array.isArray(kept)&&Array.isArray(now)&&[0,1,2].some(i=>Boolean(kept[i])&&kept[i]!==now[i]);
export const rosterWaits=got=>got?.locked?'':[!got?.state?.roster1&&'Roster 1 (drivers / operators)',!got?.state?.roster2&&'Roster 2 (other staff)'].filter(Boolean).join(' and ');
export function createSalaryReconciliation(pool,{now=()=>Date.now(),people,sheet,roster,rosterStates,leave=async()=>[],syncKey=process.env.MIS_SYNC_KEY,log=console.error}={}){
  const kept=new Map();
  /* Who was paid at a mine for a month: number → line. Kept five minutes for everybody. */
  const paidAt=(site,month)=>{
    const key=site+'|'+month,have=kept.get(key);
    if(have&&now()-have.at<SHEET_KEEP_MS)return have.value;
    const value=(async()=>{const out=new Map();let saved=0;
      for(const scheme of SCHEMES){const got=await sheet(site,month,scheme);if(!got?.run)continue;saved++;
        for(const line of Array.isArray(got.lines)?got.lines:[]){const number=employeeNumber(line.number||line.employeeId)||text(line.employeeId||line.number);
          if(number&&paid(line))out.set(number,{code:text(line.employeeId)||number,name:text(line.name),designation:text(line.designation),days:Number(line.payableDays)||0});}}
      return {people:out,saved};})();
    kept.set(key,{at:now(),value});value.catch(()=>{if(kept.get(key)?.value===value)kept.delete(key);});
    return value;
  };

  const payroll=profile=>(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management');
  const seesAll=profile=>isAllSiteAdmin(profile)||SITE_STAFF_DIRECTORS.some(one=>lower(one.username)===lower(profile?.actor));
  const isRhr=(profile,code)=>Boolean(lower(profile?.actor))&&lower(siteStaffRegionalHr(code)?.username)===lower(profile.actor);
  /** The mines of the login: every one for an admin or a Director, else those of its own sites. */
  async function scope(profile){
    if(!payroll(profile))fail('Payroll Management is not assigned to your account.',403);
    const all=Object.keys(SITE_NAMES);
    if(seesAll(profile))return {codes:all,all:true};
    const ids=await siteIds(pool,profile);
    if(ids===null)return {codes:all,all:true};
    if(!ids.length)return {codes:[],all:false};
    const mine=new Set((await pool.query("SELECT code FROM hr_records WHERE kind='sites' AND id=ANY($1)",[ids])).rows.map(row=>canon(row.code)));
    return {codes:all.filter(code=>mine.has(code)),all:false};
  }
  const monthOfAsk=value=>{
    const current=monthOf(istDay(now())),usual=defaultReconMonth(now()),top=current<RECON_FIRST_MONTH?RECON_FIRST_MONTH:current;
    return validMonth(value)&&value>=RECON_FIRST_MONTH&&value<=top?value:usual;
  };
  const monthList=()=>{const current=monthOf(istDay(now())),top=current<RECON_FIRST_MONTH?RECON_FIRST_MONTH:current,out=[];
    for(let one=RECON_FIRST_MONTH;one<=top;one=nextMonth(one))out.unshift({key:one,label:`${monthWords(monthsBack(one,2)[0])} → ${monthWords(one)}`});return out;};
  const rowOf=async(code,month)=>(await pool.query('SELECT * FROM hr_salary_recon WHERE site_code=$1 AND month=$2',[code,month])).rows[0]||null;
  const audit=(actor,action,detail)=>pool.query("INSERT INTO hr_audit (actor,action,kind,detail) VALUES ($1,$2,'salaryReconciliation',$3)",[text(actor),action,detail]);
  const stamp=value=>value?new Date(value).toISOString():'';

  function view(profile,code,month,row,lines){
    const status=row?.status||'OPEN',open=status==='OPEN',check=lines.filter(line=>!line.cleared).length;
    return {code,site:SITE_NAMES[code],month,monthLabel:monthWords(month),beforeLabel:monthWords(monthsBack(month,2)[0]),status,lines,summary:summaryOf(row?.base||{},lines),choices:RECON_CHOICES,
      computedAt:stamp(row?.computed_at),sentBy:row?.sent_by||'',sentAt:stamp(row?.sent_at),passedBy:row?.passed_by||'',passedAt:stamp(row?.passed_at),backBy:row?.back_by||'',backAt:stamp(row?.back_at),backReason:row?.back_reason||'',
      rhr:siteStaffRegionalHr(code)?.name||'',siteHr:siteHrOf(code),
      can:{answer:open,send:open&&!check,pass:status==='SENT'&&isRhr(profile,code),back:status!=='OPEN'&&isRhr(profile,code)}};
  }

  /* A roster that is not final: the figures kept for an OPEN site are dropped, and the request is refused. */
  const notFinal=async(code,month,waits)=>{
    if(!waits)return;
    await pool.query("UPDATE hr_salary_recon SET lines='[]'::jsonb,summary=NULL,computed_at=NULL WHERE site_code=$1 AND month=$2 AND status='OPEN'",[code,month]);
    fail(`The Final Attendance Roster of ${SITE_NAMES[code]} for ${monthWords(month)} is not final yet: ${waits} is not marked final. The differences are worked out only after both rosters are marked final (Payroll Management › Final Attendance Roster).`,409);
  };
  /* What Pulse-II's light list says of the site's rosters: '' both final (or locked), the rosters awaited, or null when the
     list does not hold the site (or is not connected). It throws when the list cannot be read. */
  const listed=async(profile,code,month)=>{
    if(!rosterStates)return null;
    const one=((await rosterStates(profile,month))?.sites||[]).find(site=>siteDisplayName(text(site?.site))===SITE_NAMES[code]);
    return one?{waits:rosterWaits({locked:Boolean(one.lockedAt),state:{roster1:one.roster1,roster2:one.roster2}}),mark:rosterMark(one)}:null;
  };
  /* The rosters at the moment of a Send or a Pass: Pulse-II's light list, else the roster itself. Not checked = refused (503),
     never guessed; a login Pulse-II does not let read the roster gets Pulse-II's own words. */
  const checked=async(profile,code,month,then)=>{
    try{const one=await listed(profile,code,month);if(one)return one;
      const got=await roster(profile,SITE_NAMES[code],month);return {waits:rosterWaits(got),mark:rosterMark(got?.state)};}
    catch(error){if([401,403].includes(error?.status))throw error;
      fail('The rosters of this site could not be checked with Pulse-II just now, so '+then,503);}
  };
  /** Works the differences of a site out afresh and keeps them. No database connection is held while Pulse-II is asked. */
  async function compute(profile,code,month,fresh){
    const prev=monthsBack(month,2)[0],name=SITE_NAMES[code],mines=Object.entries(SITE_NAMES),read=new Map(),unread=[];
    /* Asked first, from Pulse-II's light list of sites (one small read): a site whose rosters are not final is refused in a
       second or two, and a login not signed in to Pulse-II is told so at once. Before, the sheets of seven mines and the whole
       roster were read first (37 s on live, 30 Dec 2026) only to refuse. Pulse-II names a mine its own way ("Dhoptala OC
       (2nd)"): siteDisplayName gives the final name. A list that cannot be read, or does not hold the site, decides nothing:
       the roster itself is asked below, as before. */
    let early=null;
    try{early=(await listed(profile,code,month))?.waits??null;}
    catch(error){if([401,403].includes(error?.status))throw error;log('Salary reconciliation: roster list not read: '+(error?.message||error));}
    await notFinal(code,month,early);
    const jobs=mines.map(([key,site])=>[key,site]);
    await Promise.all(Array.from({length:AT_ONCE},async()=>{for(let job=jobs.shift();job;job=jobs.shift()){
      try{read.set(job[0],await paidAt(job[1],prev));}
      catch(error){if(job[0]===code)throw error;read.set(job[0],null);unread.push(job[1]);log('Salary reconciliation: sheet not read: '+job[1]+' '+prev+': '+(error?.message||error));}
    }}));
    const own=read.get(code);
    if(!own?.saved)fail(`No salary sheet of ${name} is saved in Pulse-II for ${monthWords(prev)}: there is nothing to compare ${monthWords(month)} with.`,409);
    const got=await roster(profile,name,month,fresh);
    if(!Array.isArray(got?.people))fail('Pulse-II did not give the Final Attendance Roster of this site and month.',502);
    /* Both rosters must be marked final (owner, 30 Dec 2026, after Dhoptala's first live read listed all 232 staff as dropped:
       the staff attendance of the month was not on the roster yet). Figures kept from before are dropped, never shown as differences. */
    await notFinal(code,month,rosterWaits(got));
    const elsewhere=new Map();
    for(const [key,site] of mines)if(key!==code)for(const number of read.get(key)?.people.keys()||[])elsewhere.set(number,[...(elsewhere.get(number)||[]),site]);
    const base=await people(),codes=new Map(base.sites.map(site=>[site.id,canon(site.code)])),placeOf=person=>codes.get(person.siteId)||'';
    const onLeave=new Map(),from=month+'-01',until=nextMonth(month)+'-01';
    for(const row of await leave(from)||[]){
      const start=text(row.fromDate).slice(0,10),end=text(row.toDate).slice(0,10)||start,person=base.byId.get(String(row.employeeId||''));
      if(row.status==='APPROVED'&&person&&/^\d{4}-\d{2}-\d{2}$/.test(start)&&start<until&&end>=from)onLeave.set(person.id,`Approved leave ${day(start)} to ${day(end)}`);
    }
    // When the LEFT status or the leaving date was entered, and by which login (the Audit Trail of the Employee Master line).
    const here=own.people,gone=base.people.filter(person=>person.gone&&here.has(person.number)&&/^[0-9a-f-]{36}$/i.test(String(person.id))).map(person=>person.id),entries=new Map();
    if(gone.length)try{
      for(const row of (await pool.query(`SELECT record_id::text AS id,max(created_at) AS at,(array_agg(actor ORDER BY created_at DESC))[1] AS "by" FROM hr_audit
        WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id=ANY($1::uuid[]) AND detail->>'source' IS DISTINCT FROM '${FNF_SOURCE}' AND (detail->'fields' ? 'status' OR detail->'fields' ? 'leavingDate') GROUP BY record_id`,[gone])).rows)entries.set(row.id,{at:row.at,by:row.by});
    }catch(error){log('Salary reconciliation: Audit Trail not read: '+(error?.message||error));}
    // People whose Employee Separation is approved with an exit date before the month ends.
    let separated=new Map();
    try{separated=new Map([...await separationMarks(pool,[...own.people.keys()])].filter(([,one])=>one.status==='APPROVED'&&one.exitDate<until));}
    catch(error){log('Salary reconciliation: separations not read: '+(error?.message||error));}
    const made=reconcile({separated,code,month,before:own.people,roster:got.people,elsewhere,people:base.people,placeOf,siteName:key=>SITE_NAMES[key]||key,leave:onLeave,entries});
    const info={last:made.last,now:made.now,unread,rosterAt:text(got.builtAt),rosterMark:rosterMark(got.state)};
    const row=(await pool.query(`INSERT INTO hr_salary_recon(site_code,month,lines,base,computed_at) VALUES($1,$2,$3,$4,now())
      ON CONFLICT(site_code,month) DO UPDATE SET lines=EXCLUDED.lines,base=EXCLUDED.base,computed_at=now() WHERE hr_salary_recon.status='OPEN' RETURNING *`,[code,month,JSON.stringify(made.lines),JSON.stringify(info)])).rows[0]||await rowOf(code,month);
    return row;
  }
  const keepSummary=async(code,month,row)=>{const lines=withAnswers(code,row.lines,row.answers);
    await pool.query('UPDATE hr_salary_recon SET summary=$3 WHERE site_code=$1 AND month=$2',[code,month,JSON.stringify(summaryOf(row.base||{},lines))]);return lines;};

  /**
   * GET /api/salary-reconciliation?month= : the login's sites and the mistake register.
   * GET ...&site=<code>[&fresh=1] : the differences of one site (worked out when asked, else as last kept).
   */
  async function salaryReconciliation(profile,params){
    const {codes,all}=await scope(profile),month=monthOfAsk(params.get('month')),asked=canon(params.get('site'));
    if(asked){
      if(!codes.includes(asked))fail('This site is not assigned to your login.',403);
      let row=await rowOf(asked,month);
      if(row&&row.status!=='OPEN'&&Array.isArray(row.snapshot))return view(profile,asked,month,row,row.snapshot);
      if(!row||!row.computed_at||params.get('fresh')==='1'||now()-Date.parse(row.computed_at)>FRESH_MS)row=await compute(profile,asked,month,params.get('fresh')==='1');
      return view(profile,asked,month,row,await keepSummary(asked,month,row));
    }
    const rows=codes.length?(await pool.query('SELECT site_code,status,summary,computed_at,sent_by,passed_by,passed_at FROM hr_salary_recon WHERE month=$1 AND site_code=ANY($2)',[month,codes])).rows:[];
    const by=new Map(rows.map(row=>[row.site_code,row]));
    const sites=codes.map(code=>{const row=by.get(code);return {code,name:SITE_NAMES[code],status:row?.status||'OPEN',summary:row?.summary||null,computedAt:stamp(row?.computed_at),passedBy:row?.passed_by||'',passedAt:stamp(row?.passed_at),
      rhr:siteStaffRegionalHr(code)?.name||''};});
    return {month,months:monthList(),monthLabel:monthWords(month),beforeLabel:monthWords(monthsBack(month,2)[0]),all,sites,mistakeKinds:MISTAKE_KINDS,
      register:registerOf(sites.map(site=>({code:site.code,name:site.name,summary:site.summary})))};
  }

  /** POST /api/salary-reconciliation {action: answer | send | pass | back, site, month, ...}. */
  async function salaryReconciliationAction(profile,body){
    const {codes}=await scope(profile),month=text(body?.month),code=canon(body?.site),action=text(body?.action),actor=text(profile.actor);
    if(!validMonth(month)||month!==monthOfAsk(month))fail('Choose the month.');
    if(!codes.includes(code))fail('This site is not assigned to your login.',403);
    const row=await rowOf(code,month);
    if(!row)fail('Open the site first: its differences are not worked out yet.',409);
    if(action==='answer'){
      if(row.status!=='OPEN')fail(row.status==='PASSED'?'This site is passed by the RHR: the reasons are locked.':'This site is with the RHR. It can be changed only after the RHR sends it back.',409);
      const line=(row.lines||[]).find(one=>one.key===text(body.key));
      if(!line)fail('This employee is no longer a difference. Press Refresh.',409);
      if(line.auto)fail('The reason of this line comes from the records and cannot be changed here.',409);
      const choice=text(body.choice),remark=text(body.remark).replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,300),answers={...(row.answers||{})};
      if(!choice)delete answers[line.key];
      else{
        if(!RECON_CHOICES[line.side].some(one=>one.key===choice))fail('Choose a reason from the list.');
        if(choice==='other'&&remark.length<5)fail('Write a remark of 5 letters or more for "Other".');
        answers[line.key]={choice,remark,by:actor,at:new Date(now()).toISOString()};
      }
      const saved=(await pool.query("UPDATE hr_salary_recon SET answers=$3 WHERE site_code=$1 AND month=$2 AND status='OPEN' RETURNING *",[code,month,JSON.stringify(answers)])).rows[0];
      if(!saved)fail('This site was sent to the RHR meanwhile. Press Refresh.',409);
      await audit(actor,'ANSWER',{site:code,month,employee:line.code,name:line.name,side:line.side,choice:choice||'(cleared)',remark});
      return view(profile,code,month,saved,await keepSummary(code,month,saved));
    }
    if(action==='send'){
      if(row.status!=='OPEN')fail('This site is already sent.',409);
      if(!row.computed_at||now()-Date.parse(row.computed_at)>FRESH_MS)fail('The differences were worked out more than 30 minutes ago. Press Refresh, check them, then send.',409);
      const lines=withAnswers(code,row.lines,row.answers),left=lines.filter(line=>!line.cleared).length;
      if(left)fail(`${left} difference${left===1?' is':'s are'} still to be checked. Choose a reason for each first.`,409);
      /* Both rosters must still be final at the moment of sending (owner, 30 Dec 2026: "make Send to RHR check the rosters
         are final too"): a roster opened again after the site was worked out changes who is to be paid. Asked from Pulse-II's
         light list, else from the roster itself. Not checked = not sent, never guessed. */
      const seen=await checked(profile,code,month,'nothing was sent. Wait a minute and press Send to RHR again.');
      await notFinal(code,month,seen.waits);
      if(rosterMoved(row.base?.rosterMark,seen.mark)){
        await pool.query("UPDATE hr_salary_recon SET lines='[]'::jsonb,summary=NULL,computed_at=NULL WHERE site_code=$1 AND month=$2 AND status='OPEN'",[code,month]);
        fail(`The Final Attendance Roster of ${SITE_NAMES[code]} for ${monthWords(month)} was opened and marked final again after these differences were worked out, so they may no longer be right. Nothing was sent. Press the site to work it out again: the reasons already chosen are kept.`,409);
      }
      const saved=(await pool.query(`UPDATE hr_salary_recon SET status='SENT',snapshot=$3,summary=$4,sent_by=$5,sent_at=now(),back_by=NULL,back_at=NULL,back_reason=NULL
        WHERE site_code=$1 AND month=$2 AND status='OPEN' RETURNING *`,[code,month,JSON.stringify(lines),JSON.stringify(summaryOf(row.base||{},lines)),actor])).rows[0];
      if(!saved)fail('This site was changed meanwhile. Press Refresh.',409);
      await audit(actor,'SEND',{site:code,month,differences:lines.length,mistakes:lines.filter(line=>line.mistake).length});
      return view(profile,code,month,saved,lines);
    }
    if(action==='pass'||action==='back'){
      if(!isRhr(profile,code))fail(`Only the RHR of this site (${siteStaffRegionalHr(code)?.name||'not set'}) passes it or sends it back.`,403);
      if(action==='pass'){
        if(row.status!=='SENT')fail('This site is not waiting for the RHR. Press Refresh.',409);
        /* Both rosters must still be final when the RHR passes (owner, 30 Dec 2026: "Make the RHR's Pass check the rosters
           too"): the pass opens Salary Processing for the site. The site stays with the RHR as sent: the RHR sends it back
           to be worked out again, or passes it once the rosters are final again. */
        const seen=await checked(profile,code,month,'the site was not passed. Wait a minute and press Pass again.'),waits=seen.waits;
        if(waits)fail(`The Final Attendance Roster of ${SITE_NAMES[code]} for ${monthWords(month)} is no longer final: ${waits} is not marked final. The site is not passed. Send it back so that it is worked out again once the rosters are final, or pass it after they are marked final again.`,409);
        if(rosterMoved(row.base?.rosterMark,seen.mark))fail(`The Final Attendance Roster of ${SITE_NAMES[code]} for ${monthWords(month)} was opened and marked final again after this site was worked out, so the differences sent may no longer be right. The site is not passed. Send it back so that it is worked out again.`,409);
        const saved=(await pool.query("UPDATE hr_salary_recon SET status='PASSED',passed_by=$3,passed_at=now() WHERE site_code=$1 AND month=$2 AND status='SENT' RETURNING *",[code,month,actor])).rows[0];
        if(!saved)fail('This site is not waiting for the RHR. Press Refresh.',409);
        await audit(actor,'PASS',{site:code,month});
        return view(profile,code,month,saved,saved.snapshot||[]);
      }
      const reason=text(body.reason).replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,300);
      if(reason.length<5)fail('Write why it is sent back (5 letters or more).');
      const saved=(await pool.query(`UPDATE hr_salary_recon SET status='OPEN',snapshot=NULL,passed_by=NULL,passed_at=NULL,back_by=$3,back_at=now(),back_reason=$4
        WHERE site_code=$1 AND month=$2 AND status IN ('SENT','PASSED') RETURNING *`,[code,month,actor,reason])).rows[0];
      if(!saved)fail('This site is not with the RHR. Press Refresh.',409);
      await audit(actor,'SEND_BACK',{site:code,month,was:row.status,reason});
      return view(profile,code,month,saved,await keepSummary(code,month,saved));
    }
    fail('Not found',404);
  }

  /** GET /api/integrations/mis/salary-reconciliation?month=[&site=] (Pulse-II's key): which sites are passed, so Salary Processing can stop the rest. */
  async function misSalaryReconciliation(key,params){
    if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
    if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
    const month=text(params.get('month'));
    if(!validMonth(month))fail('Choose the month.');
    const want=text(params.get('site')),code=want?(SITE_NAMES[canon(want)]?canon(want):hrSiteCode(want)):'';
    if(want&&!SITE_NAMES[code])fail('This site is not one HR Pulse reconciles.',404);
    const rows=new Map((await pool.query('SELECT site_code,status,passed_by,passed_at FROM hr_salary_recon WHERE month=$1',[month])).rows.map(row=>[row.site_code,row]));
    // A month before the module began is never stopped.
    const sites=Object.keys(SITE_NAMES).filter(one=>!code||one===code).map(one=>{const row=rows.get(one),needed=month>=RECON_FIRST_MONTH;
      return {code:one,site:SITE_NAMES[one],status:row?.status||'OPEN',needed,passed:!needed||row?.status==='PASSED',passedBy:row?.passed_by||'',passedAt:stamp(row?.passed_at)};});
    return {month,sites};
  }
  /** The Dashboard's figure for the Directors (owner, 30 Dec 2026: "add the HR mistakes figure on the Dashboard for the Directors"):
      every HR mistake of the month in progress, from the sites worked out so far. null for any other login, and when it
      cannot be read: the Dashboard then shows no line, never a nought. */
  async function headcountMistakes(profile){
    if(!seesAll(profile))return null;
    const month=monthOfAsk('');
    let rows;
    try{rows=(await pool.query('SELECT site_code,status,summary FROM hr_salary_recon WHERE month=$1',[month])).rows;}
    catch(error){log('Salary reconciliation: mistakes not read: '+(error?.message||error));return null;}
    const worked=rows.filter(row=>row.summary&&SITE_NAMES[row.site_code]);
    return {month,monthLabel:monthWords(month),sites:Object.keys(SITE_NAMES).length,worked:worked.length,passed:worked.filter(row=>row.status==='PASSED').length,
      lines:worked.flatMap(row=>(row.summary.mistakes||[]).map(one=>({site:SITE_NAMES[row.site_code],code:text(one.code),name:text(one.name),what:text(one.what),who:text(one.who?.name)||'Not known',id:text(one.who?.id),why:text(one.who?.why)})))};
  }
  return {salaryReconciliation,salaryReconciliationAction,misSalaryReconciliation,headcountMistakes};
}

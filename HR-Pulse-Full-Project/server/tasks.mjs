// Task Management (owner, 15 Dec 2026: "Yes, build it", after the clickable preview docs/Task-Management-Preview.html).
// Work given to a person, and that person's status: what is open, late, waiting on someone, sent for checking, done.
// Decided while building (the preview's open questions were not answered; these are the defaults it proposed):
//   - Tasks are given to HR logins only (anyone isHrStaff notes here when they use HR Pulse, plus the fixed
//     Directors and Regional HR). Site staff without a login are not in the list.
//   - Who may give to whom: a Director or an all-site login → anyone; a login of several sites (Regional HR: the
//     sites of the region) → people whose sites are all inside its own; a one-site login → itself only.
//   - The person who gave the task closes it ("Sent for checking" first), unless they gave it to themselves or
//     ticked off "I check it before it closes". A send-back, a new date, a move to someone else and a cancel need a
//     reason. The first date is kept: "on time" means sent for checking (or closed) by the first date.
//   - Proof (PDF, JPEG or PNG, up to 3 MB) can be asked for; then the task cannot be sent on without a file.
//   - Location-wise (owner, 17 Dec 2026: "add location option in which there will be only location wise task
//     assigning"): a new task is for one location (a site of the giver), and goes only to people who work there (a
//     login of every site works at all). A move to someone else keeps the location. Tasks made before stay as they are.
//   - Statutory filings (PF, ESIC, PT, LWF, TDS…) stay on Compliance & Statutory, which has its own steps and reminders.
//   - HOD teams (owner, 17 Dec 2026, "Yes, build it" after docs/Task-Management-HOD-Teams-Preview.html, with the seven
//     recommendations; task-directory.mjs reads Pulse C-Directory):
//     1. an HOD (anyone whose name a Reports to holds) gives tasks to the whole chain below them;
//     2. a team member without a login can be given tasks (assignee 'emp:<number>'): the giver, or anyone above, writes
//        the updates for them; once they sign in, the tasks are theirs;
//     3. Task Management is open to every login found in C-Directory (a PM, an employee), not only HR logins: an HOD
//        sees the team, the others their own tasks;
//     4. HR's site-wise giving above stays for HR logins, beside the HOD rule;
//     5. 3 days late goes to the giver's own Reports to (escalate, kept on the task), else the Regional HR as before;
//     6. a team member is given tasks at any location (the page shows those at the location first);
//     7. a login is found in C-Directory by its email, then its exact name.
//   - Location-wise people (owner, 18 Dec 2026, "Yes, build it" after docs/Task-Management-Final-Preview.html, with its
//     six recommendations; before it "still i am unable to get the proper task assigned and location wise user unable
//     to see"):
//     1. Give to lists every active person of the location in Employee Master (task-people.mjs), joined employees too,
//        not only the logins that signed in to HR Pulse; a person with no login is 'emp:<number>' (rule 2 above);
//     2. a login of one location (Site HR, Office HR, PM) gives tasks to anyone at its own location (before: only
//        itself), Regional HR at the locations of its region, a Director anywhere ("lead" below);
//     3. such a login sees every task of its locations, and may act on them as the giver's senior;
//     4. an HOD's team: C-Directory's Reports to first, Employee Master's Reporting To for everyone C-Directory has
//        no line for (buildOrg's extra);
//     5. one person found in C-Directory and Employee Master is one person, by Employee ID (CMPL = CMLL);
//     6. a lead login that is also an HOD gets both: everyone at its locations and its team anywhere.
// Telegram (CALIBER HR bot, 'mt'): the person the step is for, never the sender. Reminders every 15 minutes, each once
// (hr_task_reminders): the day's list from 9:00 India time, 1 day late to the person and the giver, 3 days late to
// the giver's Reports to (or the Regional HR of the site), 7 days late to the Directors, and 3 days with no update to
// the person (to the giver for a person without a login).
import {randomUUID} from 'node:crypto';
import {buildOrg,createDirectoryReader,emptyOrg,lineOf,nameKey} from './task-directory.mjs';
import {createTaskPeopleReader} from './task-people.mjs';
import {isProjectManager} from './pm-access.mjs';
import {assignedSites} from './scope.mjs';
import {isHrStaff} from './hr-staff-access.mjs';
import {queueTelegram} from './telegram.mjs';
import {SITE_STAFF_DIRECTORS,SITE_STAFF_REGIONAL_HR,siteStaffRegionalHr} from './site-staff-routing.mjs';
import {hrSiteCode} from './mis-site-move.mjs';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const text=value=>value===null||value===undefined?'':String(value).trim();
const clean=(value,max)=>text(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g,' ').slice(0,max);
const lower=value=>text(value).toLowerCase();
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const indiaDay=(at=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
export const indiaHour=(at=new Date())=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hour12:false}).format(at))%24;

export const MENU='Task Management';
export const HR_URL='https://hrpulse.cmll.in/#Task%20Management';
export const CATEGORIES=['Joining & documents','Attendance','Payroll support','Compliance & licences','Training','Exit & settlement','Employee relations','Audit & queries','Other'];
export const PRIORITIES=['High','Medium','Low'];
export const STATUS={TODO:'Not started',DOING:'In progress',WAITING:'Waiting on someone',REVIEW:'Sent for checking',DONE:'Done',CANCELLED:'Cancelled'};
export const REPEATS={'':'Only once',MONTH:'Every month',QUARTER:'Every quarter',YEAR:'Every year'};
export const OPEN=['TODO','DOING','WAITING','REVIEW'];
export const FILE_MAX=3*1024*1024, FILES_PER_TASK=10, STEPS_MAX=20, EMPLOYEES_MAX=500, UPDATES_KEPT=300, ASSIGNEES_MAX=200;
export const DIRECTORS=SITE_STAFF_DIRECTORS.map(d=>d.username);
export const DONE_DAYS_SHOWN=120;
const NOTE_EVERY_MS=60_000;

/* ---------- people and who may give to whom ---------- */
/** One spelling for a site however Pulse or HR Pulse writes it ("NCL-DUDW", "Dudhichua OB West"). */
export const siteKey=value=>hrSiteCode(value)||text(value).toUpperCase();
const regionOf=actor=>SITE_STAFF_REGIONAL_HR.find(r=>r.username===actor)||null;

/** Where a login works: every site, several, one, or none, and the role shown next to the name. */
export function personOf(profile){
 const actor=lower(clean(profile?.actor,80));
 let scope='none',sites=[];
 try{
  const assigned=assignedSites(profile||{});
  if(assigned===null)scope='all';
  else{sites=[...new Set(assigned.map(siteKey).filter(Boolean))].slice(0,40);scope=sites.length>1?'several':sites.length?'site':'none';}
 }catch{scope='none';}
 const region=regionOf(actor);
 if(region&&scope!=='all'){sites=[...new Set([...sites,...region.sites])];scope='several';}
 if(DIRECTORS.includes(actor)){scope='all';sites=[];}
 const trialRole=(profile?.permissions?.hrTrialAssignments||[]).map(a=>text(a?.role)).find(Boolean);
 const role=DIRECTORS.includes(actor)?'Director':region?'Regional HR':clean(profile?.assignedRole,40)||trialRole||'HR';
 return {actor,name:clean(profile?.name,80)||actor,role,scope,sites};
}
/** Every spelling a Site Master line is known by (code, name, id), as a person's sites are written. */
export const siteKeysOf=site=>[...new Set([site?.code,site?.name,site?.id].map(v=>text(v)?siteKey(v):'').filter(Boolean))];
/** Does this person work at this location? A login of every site works at all of them. */
export function worksAt(person,site){
 if(!person)return false;
 if(person.scope==='all')return true;
 const keys=siteKeysOf(site);
 return keys.length>0&&(person.sites||[]).some(s=>keys.includes(s));
}
/** May this person give a task to that person? A login of one location gives to the people of that location (owner,
 * 18 Dec 2026, question 2; before: itself only), of several to the people whose sites are all inside its own. */
export function canGive(giver,target){
 if(!giver?.actor||!target?.actor)return false;
 if(giver.actor===target.actor)return true;
 if(giver.scope==='all')return true;
 if(target.scope==='all'||target.scope==='none'||!['several','site'].includes(giver.scope))return false;
 return target.sites.length>0&&target.sites.every(site=>giver.sites.includes(site));
}
/** The people always in the list, before they first open HR Pulse: the Directors and the Regional HR. */
export const FIXED_PEOPLE=[
 ...SITE_STAFF_DIRECTORS.map(d=>({actor:d.username,name:d.name,role:'Director',scope:'all',sites:[]})),
 ...SITE_STAFF_REGIONAL_HR.map(r=>({actor:r.username,name:r.name,role:'Regional HR',scope:'several',sites:r.sites}))];

/* ---------- checking a form ---------- */
const words=(input,key,label,max,min=0)=>{
 const value=clean(input?.[key],max+1);
 if(value.length<min)throw fail(min>1?`${label}: write at least ${min} letters.`:`${label} is required.`);
 if(value.length>max)throw fail(`${label}: at most ${max} letters.`);
 return value;
};
const dateOf=(value,label)=>{const day=text(value);if(!isDate(day))throw fail(`Choose the ${label}.`);return day;};
export function checkSteps(value){
 const list=(Array.isArray(value)?value:[]).map(step=>clean(typeof step==='string'?step:step?.text,200)).filter(Boolean);
 if(list.length>STEPS_MAX)throw fail(`At most ${STEPS_MAX} steps.`);
 return list.map(t=>({text:t,done:false}));
}
export function checkEmployees(value){
 const list=[...new Set((Array.isArray(value)?value:String(value||'').split(/[\s,;]+/)).map(v=>clean(v,40).toUpperCase()).filter(Boolean))];
 if(list.length>EMPLOYEES_MAX)throw fail(`At most ${EMPLOYEES_MAX} employee codes.`);
 if(list.some(code=>!/^[A-Z0-9/_-]{2,40}$/.test(code)))throw fail('Employee codes: letters, digits, / - _ only, separated by commas.');
 return list;
}
/** The checked new task, or an error naming the first thing to correct. */
export function checkTask(input,today){
 const title=words(input,'title','What needs to be done',160,4);
 const category=text(input?.category);
 if(!CATEGORIES.includes(category))throw fail('Choose the type of work.');
 const priority=text(input?.priority)||'Medium';
 if(!PRIORITIES.includes(priority))throw fail('Choose the priority.');
 const due=dateOf(input?.due,'finish date');
 if(due<today)throw fail('The finish date cannot be in the past.');
 const repeat=text(input?.repeat);
 if(!Object.hasOwn(REPEATS,repeat))throw fail('Choose how often it repeats.');
 const assignees=[...new Set((Array.isArray(input?.assignees)?input.assignees:[]).map(lower).filter(Boolean))];
 if(!assignees.length)throw fail('Pick at least one person.');
 if(assignees.length>ASSIGNEES_MAX)throw fail(`At most ${ASSIGNEES_MAX} people at once.`);
 return {title,details:words(input,'details','Details',2000),category,priority,due,repeat,assignees,
  steps:checkSteps(input?.steps),employees:checkEmployees(input?.employees),
  proofNeeded:input?.proofNeeded===true,checkNeeded:input?.checkNeeded!==false};
}
const reasonOf=(input,label='Reason')=>words(input,'reason',label,500,3);

/** A date some months later, kept inside the month (31 Jan + 1 month = 28 Feb). */
export function addMonths(day,months){
 const [y,m,d]=day.split('-').map(Number),total=y*12+(m-1)+months,year=Math.floor(total/12),month=total%12;
 const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 return `${year}-${String(month+1).padStart(2,'0')}-${String(Math.min(d,last)).padStart(2,'0')}`;
}
export const nextDue=(day,repeat)=>addMonths(day,repeat==='MONTH'?1:repeat==='QUARTER'?3:12);
export const daysBetween=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/864e5);
/** Finished by the first date: sent for checking (or closed) on or before it. */
export const onTime=task=>!!task.doneOn&&(task.submittedOn||task.doneOn)<=task.firstDue;

/** What the file is, from its first bytes; never from the name the browser gave. */
export function fileType(bytes){
 if(bytes.length>4&&bytes.subarray(0,4).toString('latin1')==='%PDF')return 'application/pdf';
 if(bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
 if(bytes.length>8&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
 return '';
}

/* ---------- Telegram ---------- */
const openOnly={inline_keyboard:[[{text:'Open Caliber HR',url:HR_URL}]]};
const dmy=day=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const head=task=>`${task.number} · ${task.title}`;

const columns=`t.id,t.number,t.title,t.details,t.category,t.site_id AS "siteId",t.site,t.site_code AS "siteCode",t.assignee,t.given_by AS "givenBy",
 to_char(t.due,'YYYY-MM-DD') AS due,to_char(t.first_due,'YYYY-MM-DD') AS "firstDue",t.priority,t.status,t.waiting_on AS "waitingOn",t.steps,t.employees,
 t.proof_needed AS "proofNeeded",t.check_needed AS "checkNeeded",t.repeat,t.series,t.source,to_char(t.submitted_on,'YYYY-MM-DD') AS "submittedOn",
 to_char(t.done_on,'YYYY-MM-DD') AS "doneOn",t.done_by AS "doneBy",t.updates,t.last_update_at AS "lastUpdateAt",t.created_at AS "createdAt",t.version,t.assignee_name AS "assigneeName",t.escalate,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'type',f.type,'size',f.size,'by',f.added_by,'at',f.added_at) ORDER BY f.added_at),'[]'::jsonb)
  FROM hr_task_files f WHERE f.task_id=t.id) AS files`;

export function createTasks(pool,{today=()=>indiaDay(),hour=()=>indiaHour(),queue=queueTelegram,now=Date.now,log=console.error,directory=createDirectoryReader(),peopleReader=null}={}){
 const noted=new Map();
 const readPeople=peopleReader||createTaskPeopleReader(pool,{now,log});
 /** C-Directory's tree with Employee Master's people under it (question 4), made once per pair of reads. */
 const merged=new WeakMap(),NO_DIRECTORY=emptyOrg();
 function teamOrg(dirOrg,em){
  const known=merged.get(dirOrg);
  if(known&&known.em===em)return known.org;
  const org=em.people.length?buildOrg(dirOrg.rows||[],em.people):dirOrg;
  merged.set(dirOrg,{em,org});
  return org;
 }
 /** A login's own Employee Master line: by its email, else the one person of its exact name at its own sites. */
 function emLineOf(em,me,email){
  const one=list=>list.length===1?list[0]:null;
  const mail=lower(email);
  if(mail){const found=one(em.people.filter(p=>p.email===mail));if(found)return found;}
  const key=nameKey(me.name);
  return key?one(em.people.filter(p=>nameKey(p.name)===key&&(me.scope==='all'||worksAt(me,{id:p.siteId,code:p.siteCode,name:p.site})))):null;
 }
 /** Called for every signed-in request, never waited for: the login joins the list of people tasks can go to (hr marks
  * an HR login or a Director; any other login is noted only so its C-Directory line can be found by its email).
  * The promise it gives never fails; only a test waits for it. */
 function noteTaskPerson(profile){
  try{
   const actor=lower(profile?.actor);
   if(!actor||(now()-(noted.get(actor)??-Infinity))<NOTE_EVERY_MS)return;
   if(profile?.permissions?.application!=='HR')return;
   if(noted.size>5000)noted.clear();
   noted.set(actor,now());
   const p=personOf(profile),hr=isHrStaff(profile)||DIRECTORS.includes(actor);
   return pool.query(`INSERT INTO hr_task_people(actor,name,role,scope,sites,email,hr,seen_at) VALUES($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT(actor) DO UPDATE SET name=EXCLUDED.name,role=EXCLUDED.role,scope=EXCLUDED.scope,sites=EXCLUDED.sites,email=EXCLUDED.email,hr=EXCLUDED.hr,seen_at=now()`,
    [p.actor,p.name,p.role,p.scope,p.sites,lower(clean(profile?.email,120)),hr]).then(()=>{},()=>{noted.delete(actor);});
  }catch{/* a note never fails a request */}
 }
 /** Who is asking: an HR login, a Director, or anyone whose line Pulse C-Directory holds (question 3). keys: every
  * name a task given to this person may carry (the login, and 'emp:<number>' of its C-Directory line). */
 async function who(profile,grant){
  const base=personOf(profile);
  if(!base.actor)throw fail('Sign in again.',401);
  const hr=isHrStaff(profile)||DIRECTORS.includes(base.actor);
  const pm=!hr&&isProjectManager(profile);
  let read={org:emptyOrg(),error:''};
  try{read=await directory(grant);}catch(error){read={org:emptyOrg(),error:`C-Directory could not be read (${error?.message||error}).`};}
  if(!read.org.people.length)read={...read,org:NO_DIRECTORY};
  const em=await readPeople();
  const org=teamOrg(read.org,em);
  // C-Directory's line first (as before), else the login's own Employee Master line.
  const found=lineOf(read.org,{email:profile?.email,name:profile?.name})||emLineOf(em,base,profile?.email);
  const line=found?org.byKey.get(found.key)||null:null;
  // A lead gives tasks at its own locations (question 2): an HR login, a Director or a PM with a site.
  const lead=hr?base.scope==='all'||base.sites.length>0:pm&&base.scope!=='all'&&base.sites.length>0;
  if(!hr&&!lead&&!line)throw fail(read.error||'Task Management is for HR logins, PMs and the people of Pulse C-Directory or Employee Master.',read.error?503:403);
  const me={...base,email:lower(profile?.email),hr,pm,lead,dirKey:line?.key||'',keys:[base.actor,...(line?[line.key]:[])],org,dirOrg:read.org,em};
  return {me,org,dirError:read.error};
 }
 /** The HR Pulse login of an Employee Master person: by email, else the one login of the exact name that works at
  * the person's site. Never guessed: two logins of the name, or one of another site, is no login. */
 function emLoginFinder(people){
  const byMail=new Map(),byName=new Map();
  for(const p of people){if(p.email)byMail.set(p.email,[...(byMail.get(p.email)||[]),p]);const k=nameKey(p.name);if(k)byName.set(k,[...(byName.get(k)||[]),p]);}
  return person=>{
   const mail=byMail.get(person.email)||[];if(person.email&&mail.length===1)return mail[0];
   const site={id:person.siteId,code:person.siteCode,name:person.site};
   const named=(byName.get(nameKey(person.name))||[]).filter(p=>p.scope!=='all'&&worksAt(p,site));
   return named.length===1?named[0]:null;
  };
 }
 /** Everyone of Employee Master at a location this login leads, as a person tasks go to (question 1). */
 function crowdOf(me,site,everyone){
  if(!me.lead||!site||!worksAt(me,site))return [];
  const loginOf=emLoginFinder(everyone),sites=siteKeysOf(site);
  return (me.em.bySite.get(site.id)||[]).filter(p=>!me.keys.includes(p.key)).map(p=>{
   const login=loginOf(p);
   if(login&&login.actor===me.actor)return null;
   return {actor:login?.actor||p.key,keys:login?[login.actor,p.key]:[p.key],name:p.name,role:p.designation||'Employee',scope:'site',sites,seenAt:login?.seenAt||null,
    employeeId:p.employeeId,designation:p.designation,department:p.department,category:p.category,place:site.name,reportsTo:p.reportingTo,login:!!login,atSite:true};
  }).filter(Boolean);
 }
 async function peopleList(db){
  const rows=(await db.query('SELECT actor,name,role,scope,sites,email,hr,seen_at AS "seenAt" FROM hr_task_people ORDER BY name')).rows;
  const seen=new Set(rows.map(r=>r.actor));
  return [...rows,...FIXED_PEOPLE.filter(p=>!seen.has(p.actor)).map(p=>({...p,email:'',hr:true,seenAt:null}))];
 }
 /** The login of a C-Directory line among the people who opened HR Pulse: by email, then the one login of the name. */
 function loginFinder(people){
  const one=(list,test)=>{const found=list.filter(test);return found.length===1?found[0]:null;};
  return line=>line?(line.email&&one(people,p=>p.email&&p.email===line.email))||one(people,p=>nameKey(p.name)===line.nameKey):null;
 }
 const seesAll=me=>me.scope==='all'&&me.hr;
 /** The people this login may give tasks to (itself first), and the ones whose tasks it may see: HR's site-wise
  * people (HR logins only, question 4), and the C-Directory chain below the login's own line (a Director: everyone). */
 async function teamOf(db,me,org=me.org||emptyOrg()){
  const people=await peopleList(db);
  const selfRow=people.find(p=>p.actor===me.actor)||{actor:me.actor,name:me.name,role:me.role,scope:me.scope,sites:me.sites,email:me.email||'',hr:me.hr,seenAt:null};
  const self={...selfRow,role:me.role,scope:me.scope,sites:me.sites,keys:me.keys||[me.actor],dirKey:me.dirKey||''};
  const team=new Map();
  if(me.hr||me.pm)for(const p of people)if(p.hr!==false&&p.actor!==me.actor&&canGive(me,p))team.set(p.actor,{...p,keys:[p.actor]});
  // A Director: every line of C-Directory (Employee Master's people come by location). Anyone else: the chain below.
  const dirOrg=me.dirOrg||org;
  const chain=DIRECTORS.includes(me.actor)?dirOrg.people.filter(p=>p.key!==me.dirKey).map(p=>({key:p.key,depth:0})):me.dirKey?org.below(me.dirKey):[];
  if(chain.length){
   const loginOf=loginFinder(people),emLogin=emLoginFinder(people);
   for(const {key,depth} of chain){
    const line=org.byKey.get(key);
    // An Employee Master line is matched to a login as the location list matches it (never by a name alone).
    const login=line?.from==='em'?emLogin({email:line.email,name:line.name,siteId:'',siteCode:line.siteKey,site:line.site}):loginOf(line);
    if(!line||login?.actor===me.actor||(me.keys||[]).includes(key))continue;
    const extra={dirKey:key,fromDir:true,depth,designation:line.designation,department:line.department,category:line.category,place:line.site,
     employeeId:line.employeeId,reportsTo:line.reportsTo,fromMaster:line.from==='em',
     managers:line.managers,managerNames:line.managers.map(k=>org.byKey.get(k)?.name).filter(Boolean)};
    if(login){const prev=team.get(login.actor)||{...login,keys:[login.actor]};
     team.set(login.actor,{...prev,...extra,login:true,keys:[...new Set([...prev.keys,key])]});}
    else team.set(key,{actor:key,name:line.name,role:line.designation||'Team member',scope:line.siteKey?'site':'none',sites:line.siteKey?[line.siteKey]:[],
     email:'',hr:false,seenAt:null,keys:[key],login:false,...extra});
   }
  }
  return {self,team:[...team.values()],everyone:people};
 }
 const keysOf=p=>p?.keys||[p?.actor].filter(Boolean);
 /** The logins of the giver's own Reports to (question 5): told when a task they gave is 3 days late. */
 async function managerLogins(db,me){
  const mine=me.dirKey?me.org?.byKey.get(me.dirKey):null;
  if(!mine?.managers.length)return [];
  const loginOf=loginFinder(await peopleList(db));
  return [...new Set(mine.managers.map(k=>loginOf(me.org.byKey.get(k))?.actor).filter(a=>a&&a!==me.actor))];
 }
 const audit=(db,actor,action,id,detail)=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'tasks',$3,$4)",[actor,action,id,detail]);
 /** A person without a login ('emp:…') has no Telegram here: the giver writes the updates for them. */
 const tell=(db,key,actors,lines,sender)=>{
  const to=[...new Set(actors.map(lower))].filter(a=>a&&a!==sender&&!a.startsWith('emp:'));
  return to.length?queue(db,key,to,[...lines,'',`Open Caliber HR: ${HR_URL}`].join('\n'),'mt',openOnly):null;
 };
 async function transaction(work){
  const db=await pool.connect();
  try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');return result;}
  catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
  finally{db.release();}
 }
 async function nextNumber(db){
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['task-number']);
  const n=(await db.query("SELECT coalesce(max(substring(number from '[0-9]+$')::int),0)+1 AS n FROM hr_tasks")).rows[0].n;
  return `T-${String(n).padStart(4,'0')}`;
 }
 const nameOf=(people,actor,fallback='')=>people.find(p=>p.actor===actor)?.name||fallback||actor;

 /* ---------- reading ---------- */
 async function tasks(profile,params,grant){
  const {me,org,dirError}=await who(profile,grant);
  const fileId=text(params?.get?.('file'));
  if(fileId){
   const row=(await pool.query(`SELECT f.name,f.type,f.data,t.assignee,t.given_by,t.site_id::text AS site_id,t.site_code,t.site FROM hr_task_files f JOIN hr_tasks t ON t.id=f.task_id WHERE f.id::text=$1`,[fileId])).rows[0];
   if(!row)throw fail('This file is not in HR Pulse.',404);
   const {team}=await teamOf(pool,me,org);
   const leads=me.lead&&row.site_id&&worksAt(me,{id:row.site_id,code:row.site_code,name:row.site});
   if(!seesAll(me)&&!leads&&!me.keys.includes(row.assignee)&&row.given_by!==me.actor&&!team.some(p=>keysOf(p).includes(row.assignee)))throw fail('This file is not open to your login.',403);
   return {name:row.name,type:row.type,data:Buffer.from(row.data).toString('base64')};
  }
  const {self,team,everyone}=await teamOf(pool,me,org);
  const allSites=(await pool.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND status<>'INACTIVE' ORDER BY name")).rows;
  // The people of one location (question 1), asked by the page when a location is chosen.
  const peopleAt=text(params?.get?.('people'));
  if(peopleAt){
   const site=allSites.find(s=>s.id===peopleAt);
   if(!site)throw fail('Choose a location from the list.');
   if(!me.lead||!worksAt(me,site))throw fail('This location is not one of yours.',403);
   return {site:{...site,keys:siteKeysOf(site)},people:crowdOf(me,site,everyone),error:me.em.error};
  }
  // A lead sees every task of the locations it leads (question 3).
  const ledSites=me.lead?allSites.filter(s=>worksAt(me,s)).map(s=>s.id):[];
  const rows=(await pool.query(`SELECT ${columns} FROM hr_tasks t WHERE ($1 OR t.assignee=ANY($2::text[]) OR t.given_by=$3 OR t.site_id::text=ANY($5::text[]))
    AND (t.status NOT IN ('DONE','CANCELLED') OR t.updated_at>now()-make_interval(days=>$4)) ORDER BY t.due,t.number LIMIT 5000`,
   [seesAll(me),[...me.keys,...team.flatMap(keysOf)],me.actor,DONE_DAYS_SHOWN,ledSites])).rows;
  // The locations: the login's own, and those where its C-Directory team works (an HOD gives there too).
  const dirTeam=team.filter(p=>p.fromDir);
  const sites=(me.scope==='all'?allSites:allSites.filter(s=>worksAt(me,s)||dirTeam.some(p=>worksAt(p,s)))).map(s=>({...s,keys:siteKeysOf(s)}));
  const names=Object.fromEntries(everyone.map(p=>[p.actor,p.name]));
  for(const p of team){names[p.actor]=p.name;for(const k of keysOf(p))names[k]??=p.name;}
  for(const row of rows){names[row.assignee]??=row.assigneeName||row.assignee;names[row.givenBy]??=row.givenBy;}
  const myLine=me.dirKey?org.byKey.get(me.dirKey):null;
  // C-Dir check (HR logins and Directors): Reports to that matches nobody, and HR logins with no C-Directory line.
  // C-Directory's own lines only: Employee Master's Reporting To is not Pulse's to correct.
  const dirOrg=me.dirOrg,canCheck=me.hr,loginOf=loginFinder(everyone);
  const matched=new Set(dirOrg.people.map(p=>loginOf(p)?.actor).filter(Boolean));
  const directoryInfo={ok:!dirError,error:dirError,count:dirOrg.people.length,canCheck,
   unmatched:canCheck?dirOrg.unmatched.slice(0,1000).map(p=>({key:p.key,name:p.name,employeeId:p.employeeId,designation:p.designation,department:p.department,site:p.site,reportsTo:p.reportsTo,reason:p.reason})):[],
   unlinked:canCheck&&dirOrg.people.length?everyone.filter(p=>p.hr!==false&&p.seenAt&&!matched.has(p.actor)&&!lineOf(dirOrg,{email:p.email,name:p.name})).slice(0,500).map(p=>({actor:p.actor,name:p.name,role:p.role})):[]};
  return {me:{...self,canGiveOthers:team.length>0||me.lead,lead:me.lead,hr:me.hr,hod:!!me.dirKey&&org.below(me.dirKey,{deep:false}).length>0,
    line:myLine?{designation:myLine.designation,department:myLine.department,category:myLine.category,site:myLine.site,managerNames:myLine.managers.map(k=>org.byKey.get(k)?.name).filter(Boolean)}:null},
   team,tasks:rows,names,sites,today:today(),directory:directoryInfo,
   employeeMaster:{ok:!me.em.error,error:me.em.error,count:me.em.people.length},
   categories:CATEGORIES,priorities:PRIORITIES,status:STATUS,repeats:REPEATS,fileMax:FILE_MAX};
 }

 /* ---------- acting ---------- */
 async function lockTask(db,me,input,{version=true}={}){
  const id=text(input?.id);
  const row=(await db.query(`SELECT ${columns} FROM hr_tasks t WHERE t.id::text=$1 FOR UPDATE`,[id])).rows[0];
  if(!row)throw fail('This task is not in HR Pulse.',404);
  const {team,everyone}=await teamOf(db,me);
  const own=me.keys.includes(row.assignee);
  const atLed=me.lead&&!!row.siteId&&worksAt(me,{id:row.siteId,code:row.siteCode,name:row.site});
  // A person of a location this login leads (question 3): found among the location's people when not in the team.
  const member=team.find(p=>keysOf(p).includes(row.assignee))||(atLed?crowdOf(me,{id:row.siteId,code:row.siteCode,name:row.site},everyone).find(p=>keysOf(p).includes(row.assignee)):undefined);
  const manager=seesAll(me)||row.givenBy===me.actor||!!member||atLed;
  if(!own&&!manager)throw fail('This task is not open to your login.',404);
  if(version&&input?.version!==undefined&&Number(input.version)!==row.version)throw fail('Someone changed this task a moment ago. It is shown again; check it and try once more.',409);
  const giver=row.givenBy===me.actor||(seesAll(me)&&row.givenBy!==row.assignee);
  // A team member without a login (question 2): the giver, or anyone above them, does the steps for them.
  const proxy=!own&&row.assignee.startsWith('emp:')&&!member?.login&&(giver||manager);
  return {task:row,own,doer:own||proxy,proxy,giver,manager,team,everyone,member};
 }
 const line=(me,kind,words)=>({at:new Date(now()).toISOString(),by:me.actor,kind,text:words});
 async function save(db,task,fields,entry,{byDoer=false}={}){
  const keys=Object.keys(fields);
  await db.query(`UPDATE hr_tasks SET ${keys.map((k,i)=>`${k}=$${i+3}`).join(',')}${keys.length?',':''}
    updates=(jsonb_build_array($2::jsonb)||updates)-${UPDATES_KEPT},updated_at=now(),version=version+1${byDoer?',last_update_at=now()':''} WHERE id=$1`,
   [task.id,JSON.stringify(entry),...Object.values(fields).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v)]);
 }
 const mustBeOpen=task=>{if(!OPEN.includes(task.status))throw fail(`This task is ${STATUS[task.status].toLowerCase()}.`,409);};
 const mustBeDoer=ctx=>{if(!ctx.doer)throw fail(`Only ${nameOf(ctx.everyone,ctx.task.assignee,ctx.member?.name||ctx.task.assigneeName)} can do this; you can write an update.`,403);};
 const mustBeGiver=ctx=>{if(!ctx.giver&&!ctx.manager)throw fail('Only the person who gave the task (or their senior) can do this.',403);};
 const proofCheck=async(db,task)=>{if(task.proofNeeded&&!(await db.query('SELECT 1 FROM hr_task_files WHERE task_id=$1 LIMIT 1',[task.id])).rows.length)throw fail('Attach the proof (photo or PDF) first.');};
 const selfChecked=task=>!task.checkNeeded||task.givenBy===task.assignee;

 async function finish(db,me,ctx,entryText){
  const {task}=ctx,day=today();
  await save(db,task,{status:'DONE',done_on:day,done_by:me.actor,submitted_on:task.submittedOn||day,waiting_on:''},line(me,'status',entryText),{byDoer:ctx.doer});
  let next=null;
  if(task.repeat&&!(await db.query('SELECT next_made FROM hr_tasks WHERE id=$1',[task.id])).rows[0].next_made){
   let due=nextDue(task.firstDue,task.repeat);while(due<day)due=nextDue(due,task.repeat);
   next={id:randomUUID(),number:await nextNumber(db),due};
   await db.query(`INSERT INTO hr_tasks(id,number,title,details,category,site_id,site,site_code,assignee,given_by,due,first_due,priority,status,steps,employees,
     proof_needed,check_needed,repeat,series,source,updates,assignee_name,escalate) SELECT $1,$2,title,details,category,site_id,site,site_code,assignee,given_by,$3,$3,priority,'TODO',
     (SELECT coalesce(jsonb_agg(jsonb_build_object('text',s->>'text','done',false)),'[]'::jsonb) FROM jsonb_array_elements(steps) s),employees,
     proof_needed,check_needed,repeat,coalesce(series,id),'repeat',$4,assignee_name,escalate FROM hr_tasks WHERE id=$5`,
    [next.id,next.number,due,JSON.stringify([line(me,'made',`Made by itself after ${task.number} was closed (${REPEATS[task.repeat].toLowerCase()}).`)]),task.id]);
   await db.query('UPDATE hr_tasks SET next_made=true WHERE id=$1',[task.id]);
   await audit(db,me.actor,'REPEAT',next.id,{number:next.number,from:task.number,due});
  }
  return next;
 }

 const actions={
  async create(db,me,input){
   const form=checkTask(input,today());
   const {team,self,everyone}=await teamOf(db,me);
   // Location-wise (owner, 17 Dec 2026): every new task is for one location, and goes only to people who work there.
   let site=null;
   if(text(input?.siteId)){
    site=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1",[text(input.siteId)])).rows[0];
    if(!site)throw fail('Choose a location from the list.');
    // One of the giver's locations, or one where the giver's C-Directory team works.
    if(!worksAt(me,site)&&!team.some(p=>p.fromDir&&worksAt(p,site)))throw fail('This location is not one of yours.',403);
   }else if(me.scope!=='all'&&me.sites.length===1){
    site=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites'")).rows.find(s=>worksAt(me,s))||null;
   }
   if(!site)throw fail('Choose the location of the task.');
   // The giver, their team, and every person of Employee Master at a location they lead (questions 1, 2 and 6).
   const allowed=new Map([[self.actor,self],...team.map(p=>[p.actor,p])]);
   for(const p of crowdOf(me,site,everyone))if(!allowed.has(p.actor))allowed.set(p.actor,p);
   const unknown=form.assignees.filter(a=>!allowed.has(a));
   if(unknown.length)throw fail(`You cannot give tasks to: ${unknown.join(', ')}.`,403);
   // HR's site-wise people work at the location; a C-Directory team member is given it wherever they are (question 6).
   const away=form.assignees.filter(a=>a!==me.actor&&!allowed.get(a).fromDir&&!worksAt(allowed.get(a),site));
   if(away.length)throw fail(`Not at ${site.name}: ${away.map(a=>allowed.get(a).name).join(', ')}. Give the task to people of this location.`,403);
   const escalate=managerLogins(db,me);
   const made=[];
   for(const assignee of form.assignees){
    const id=randomUUID(),number=await nextNumber(db);
    await db.query(`INSERT INTO hr_tasks(id,number,title,details,category,site_id,site,site_code,assignee,given_by,due,first_due,priority,status,steps,employees,
      proof_needed,check_needed,repeat,source,updates,assignee_name,escalate) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,'TODO',$13,$14,$15,$16,$17,'manual',$18,$19,$20)`,
     [id,number,form.title,form.details,form.category,site.id,site.name,site.code,assignee,me.actor,form.due,form.priority,JSON.stringify(form.steps),
      JSON.stringify(form.employees),form.proofNeeded,form.checkNeeded,form.repeat,JSON.stringify([line(me,'made',`Given to ${allowed.get(assignee).name}${allowed.get(assignee).login===false?' (no login: the giver writes the updates)':''}.`)]),
      allowed.get(assignee).name,(await escalate).filter(a=>a!==assignee)]);
    await audit(db,me.actor,'CREATE',id,{number,title:form.title,assignee,due:form.due,site:site.name});
    await tell(db,`task:${id}:new`,[assignee],[`📋 New task for you · ${number}`,form.title,`Location: ${site.name} · Finish by ${dmy(form.due)} · ${form.priority} priority`,`Given by: ${me.name}`],me.actor);
    made.push({id,number,assignee});
   }
   return {made};
  },
  async start(db,me,input){const ctx=await lockTask(db,me,input);mustBeDoer(ctx);if(!['TODO','WAITING'].includes(ctx.task.status))throw fail('Only a task not started or waiting can be started.',409);
   await save(db,ctx.task,{status:'DOING',waiting_on:''},line(me,'status',ctx.task.status==='WAITING'?'Back to in progress.':'Started work.'),{byDoer:true});return {status:'DOING'};},
  async wait(db,me,input){const ctx=await lockTask(db,me,input);mustBeDoer(ctx);if(!['TODO','DOING'].includes(ctx.task.status))throw fail('Only a task in hand can wait on someone.',409);
   const on=words(input,'waitingOn','Waiting on whom or what',200,3);await save(db,ctx.task,{status:'WAITING',waiting_on:on},line(me,'status',`Waiting on: ${on}`),{byDoer:true});return {status:'WAITING'};},
  async step(db,me,input){const ctx=await lockTask(db,me,input,{version:false});mustBeDoer(ctx);mustBeOpen(ctx.task);
   const index=Number(input?.index),steps=ctx.task.steps;if(!Number.isInteger(index)||!steps[index])throw fail('This step is not on the task.');
   const done=input?.done===true;steps[index]={...steps[index],done};
   await save(db,ctx.task,{steps,...(ctx.task.status==='TODO'&&done?{status:'DOING'}:{})},line(me,'step',`${done?'Done':'Not done'}: ${steps[index].text}`),{byDoer:true});return {steps};},
  async comment(db,me,input){const ctx=await lockTask(db,me,input,{version:false});const words_=words(input,'text','Update',1000,2);
   await save(db,ctx.task,{},line(me,'comment',words_),{byDoer:ctx.doer});
   if(!ctx.doer)await tell(db,`task:${ctx.task.id}:note:${ctx.task.version}`,[ctx.task.assignee],[`💬 Update on your task · ${head(ctx.task)}`,`${me.name}: ${words_}`],me.actor);
   return {ok:true};},
  async attach(db,me,input){const ctx=await lockTask(db,me,input,{version:false});if(!ctx.doer&&!ctx.giver)mustBeDoer(ctx);mustBeOpen(ctx.task);
   const data=Buffer.from(text(input?.data).replace(/^data:[^,]*,/,''),'base64');
   if(!data.length)throw fail('Choose a file.');if(data.length>FILE_MAX)throw fail('The file is larger than 3 MB.',413);
   const type=fileType(data);if(!type)throw fail('Only PDF, JPEG or PNG files.');
   if(ctx.task.files.length>=FILES_PER_TASK)throw fail(`At most ${FILES_PER_TASK} files on a task.`);
   const name=clean(input?.name,120).replace(/[\\/:*?"<>|]+/g,'_')||'proof';
   await db.query('INSERT INTO hr_task_files(id,task_id,name,type,size,data,added_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),ctx.task.id,name,type,data.length,data,me.actor]);
   await save(db,ctx.task,{},line(me,'file',`Attached ${name}.`),{byDoer:ctx.doer});await audit(db,me.actor,'ATTACH',ctx.task.id,{number:ctx.task.number,name,size:data.length});return {ok:true};},
  async submit(db,me,input){const ctx=await lockTask(db,me,input);mustBeDoer(ctx);if(!['TODO','DOING','WAITING'].includes(ctx.task.status))throw fail('This task is not in hand.',409);
   await proofCheck(db,ctx.task);
   if(selfChecked(ctx.task)||(ctx.proxy&&ctx.giver)){const next=await finish(db,me,ctx,ctx.proxy?`Finished and closed by ${me.name} for ${ctx.member?.name||ctx.task.assigneeName}.`:'Finished and closed.');await audit(db,me.actor,'CLOSE',ctx.task.id,{number:ctx.task.number});
    if(ctx.task.givenBy!==me.actor)await tell(db,`task:${ctx.task.id}:done`,[ctx.task.givenBy],[`✅ Finished · ${head(ctx.task)}`,`By ${me.name}.`],me.actor);
    return {status:'DONE',next};}
   await save(db,ctx.task,{status:'REVIEW',submitted_on:today(),waiting_on:''},line(me,'status',ctx.proxy?`Sent for checking by ${me.name} for ${ctx.member?.name||ctx.task.assigneeName}.`:'Sent for checking.'),{byDoer:true});
   await audit(db,me.actor,'SUBMIT',ctx.task.id,{number:ctx.task.number});
   await tell(db,`task:${ctx.task.id}:review:${ctx.task.version}`,[ctx.task.givenBy],[`🔎 Please check · ${head(ctx.task)}`,`${me.name} has finished it and sent it for your check.`],me.actor);
   return {status:'REVIEW'};},
  async close(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);if(ctx.own&&ctx.task.givenBy!==me.actor)throw fail('The person who gave the task closes it.',403);
   if(ctx.task.status!=='REVIEW'&&!(ctx.task.givenBy===me.actor&&OPEN.includes(ctx.task.status)))throw fail('Only a task sent for checking can be closed.',409);
   await proofCheck(db,ctx.task);
   const next=await finish(db,me,ctx,'Checked and closed.');await audit(db,me.actor,'CLOSE',ctx.task.id,{number:ctx.task.number});
   await tell(db,`task:${ctx.task.id}:closed`,[ctx.task.assignee],[`✅ Closed · ${head(ctx.task)}`,`${me.name} checked and closed it.`],me.actor);
   return {status:'DONE',next};},
  async sendBack(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);if(ctx.task.status!=='REVIEW')throw fail('Only a task sent for checking can be sent back.',409);
   const reason=reasonOf(input,'What is still missing');
   await save(db,ctx.task,{status:'DOING',submitted_on:null},line(me,'status',`Sent back: ${reason}`));await audit(db,me.actor,'SEND_BACK',ctx.task.id,{number:ctx.task.number,reason});
   await tell(db,`task:${ctx.task.id}:back:${ctx.task.version}`,[ctx.task.assignee],[`↩ Sent back · ${head(ctx.task)}`,`${me.name}: ${reason}`],me.actor);return {status:'DOING'};},
  async reassign(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);mustBeOpen(ctx.task);
   const to=lower(input?.to),reason=reasonOf(input);const {team,self,everyone}=await teamOf(db,me);
   const taskSite=ctx.task.siteId?{id:ctx.task.siteId,code:ctx.task.siteCode,name:ctx.task.site}:null;
   const target=[self,...team].find(p=>p.actor===to)||crowdOf(me,taskSite,everyone).find(p=>p.actor===to);
   if(!target)throw fail('You cannot give tasks to this person.',403);if(to===ctx.task.assignee)throw fail('The task is already with this person.');
   if(ctx.task.siteId&&to!==me.actor&&!target.fromDir&&!worksAt(target,{id:ctx.task.siteId,code:ctx.task.siteCode,name:ctx.task.site}))throw fail(`${target.name} does not work at ${ctx.task.site}.`,403);
   const from=nameOf(ctx.everyone,ctx.task.assignee,ctx.member?.name||ctx.task.assigneeName);
   await save(db,ctx.task,{assignee:to,assignee_name:target.name,status:ctx.task.status==='REVIEW'?'DOING':ctx.task.status,submitted_on:null},line(me,'moved',`Moved from ${from} to ${target.name}: ${reason}`));
   await audit(db,me.actor,'REASSIGN',ctx.task.id,{number:ctx.task.number,from:ctx.task.assignee,to,reason});
   await tell(db,`task:${ctx.task.id}:to:${to}:${ctx.task.version}`,[to],[`📋 Task given to you · ${head(ctx.task)}`,`Finish by ${dmy(ctx.task.due)} · from ${me.name} (${reason})`],me.actor);
   await tell(db,`task:${ctx.task.id}:off:${ctx.task.version}`,[ctx.task.assignee],[`Task moved to ${target.name} · ${head(ctx.task)}`,reason],me.actor);
   return {assignee:to};},
  async redate(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);mustBeOpen(ctx.task);
   const due=dateOf(input?.due,'new finish date'),reason=reasonOf(input);if(due<today())throw fail('The new date cannot be in the past.');if(due===ctx.task.due)throw fail('This is the same date.');
   await save(db,ctx.task,{due},line(me,'date',`Date moved from ${dmy(ctx.task.due)} to ${dmy(due)}: ${reason}`));
   await audit(db,me.actor,'REDATE',ctx.task.id,{number:ctx.task.number,from:ctx.task.due,to:due,reason});
   await tell(db,`task:${ctx.task.id}:date:${ctx.task.version}`,[ctx.task.assignee],[`📅 New finish date · ${head(ctx.task)}`,`${dmy(due)} (was ${dmy(ctx.task.due)}): ${reason}`],me.actor);return {due};},
  async askTime(db,me,input){const ctx=await lockTask(db,me,input,{version:false});mustBeDoer(ctx);mustBeOpen(ctx.task);
   const due=dateOf(input?.due,'date you need'),reason=reasonOf(input);if(due<=ctx.task.due)throw fail('Ask for a date after the present one.');
   await save(db,ctx.task,{},line(me,'ask',`Asked for more time till ${dmy(due)}: ${reason}`),{byDoer:true});
   await tell(db,`task:${ctx.task.id}:ask:${ctx.task.version}`,[ctx.task.givenBy],[`⏳ More time asked · ${head(ctx.task)}`,`${me.name} asks for ${dmy(due)} (now ${dmy(ctx.task.due)}): ${reason}`,'Change the date on the task if you agree.'],me.actor);
   return {ok:true};},
  async cancel(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);mustBeOpen(ctx.task);if(ctx.own&&ctx.task.givenBy!==me.actor)throw fail('The person who gave the task cancels it.',403);
   const reason=reasonOf(input);await save(db,ctx.task,{status:'CANCELLED'},line(me,'status',`Cancelled: ${reason}`));
   await audit(db,me.actor,'CANCEL',ctx.task.id,{number:ctx.task.number,reason});
   await tell(db,`task:${ctx.task.id}:cancel`,[ctx.task.assignee],[`✖ Cancelled · ${head(ctx.task)}`,`${me.name}: ${reason}`],me.actor);return {status:'CANCELLED'};},
  async reopen(db,me,input){const ctx=await lockTask(db,me,input);mustBeGiver(ctx);if(!['DONE','CANCELLED'].includes(ctx.task.status))throw fail('Only a closed task can be opened again.',409);
   const reason=reasonOf(input);await save(db,ctx.task,{status:'DOING',done_on:null,done_by:'',submitted_on:null},line(me,'status',`Opened again: ${reason}`));
   await audit(db,me.actor,'REOPEN',ctx.task.id,{number:ctx.task.number,reason});
   await tell(db,`task:${ctx.task.id}:reopen:${ctx.task.version}`,[ctx.task.assignee],[`🔁 Opened again · ${head(ctx.task)}`,`${me.name}: ${reason}`],me.actor);return {status:'DOING'};},
 };
 async function taskAction(profile,input,grant){
  const action=text(input?.action);
  if(!Object.hasOwn(actions,action))throw fail('Unknown task action.');
  const {me,org}=await who(profile,grant);
  return transaction(db=>actions[action](db,{...me,org},input));
 }

 /* ---------- reminders ---------- */
 /** Every 15 minutes. Each message is sent once (hr_task_reminders); a new date starts the late steps again. */
 async function taskReminders(){
  const day=today(),rows=(await pool.query(`SELECT ${columns} FROM hr_tasks t WHERE t.status IN ('TODO','DOING','WAITING','REVIEW')`)).rows;
  if(!rows.length)return {sent:0};
  const people=await peopleList(pool),name=(a,t)=>nameOf(people,a,t&&a===t.assignee?t.assigneeName:'');
  const noLogin=a=>String(a).startsWith('emp:');
  let sent=0;
  const once=async(key,to,lines)=>{
   const list=[...new Set(to.map(lower))].filter(a=>a&&!noLogin(a));
   if(!list.length)return;
   const fresh=(await pool.query('INSERT INTO hr_task_reminders(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',[key])).rows[0];
   if(!fresh)return;
   await queue(pool,key,list,[...lines,'',`Open Caliber HR: ${HR_URL}`].join('\n'),'mt',openOnly).then(()=>sent++).catch(error=>log('Task reminder could not be queued: '+(error?.message||error)));
  };
  for(const t of rows){
   const late=daysBetween(t.due,day);
   if(t.status!=='REVIEW'){
    if(late>=1)await once(`task:late1:${t.id}:${t.due}`,[t.assignee,t.givenBy],[`⚠ Late · ${head(t)}`,`With ${name(t.assignee,t)}, was due ${dmy(t.due)}.`]);
    // 3 days late: the giver's own Reports to in C-Directory (kept on the task), else the Regional HR of the site.
    if(late>=3){const up=(t.escalate||[]).filter(a=>a!==t.assignee);
     const rhr=up.length?up:[...new Set([t.siteCode,...(people.find(p=>p.actor===t.assignee)?.sites||[])].map(c=>siteStaffRegionalHr(siteKey(c))?.username).filter(Boolean))].filter(a=>a!==t.assignee);
     if(rhr.length)await once(`task:late3:${t.id}:${t.due}`,rhr,[`⚠ 3 days late · ${head(t)}`,`With ${name(t.assignee,t)} (${t.site}), was due ${dmy(t.due)}. Given by ${name(t.givenBy)}.`]);}
    if(late>=7)await once(`task:late7:${t.id}:${t.due}`,DIRECTORS.filter(a=>a!==t.assignee),[`🚨 ${late} days late · ${head(t)}`,`With ${name(t.assignee,t)} (${t.site}), was due ${dmy(t.due)}. Given by ${name(t.givenBy)}.`]);
    const quiet=daysBetween(indiaDay(new Date(t.lastUpdateAt)),day);
    // A person without a login: the giver writes the updates, so the giver is asked.
    if(t.status!=='WAITING'&&quiet>=3)await once(`task:quiet:${t.id}:${indiaDay(new Date(t.lastUpdateAt))}`,[noLogin(t.assignee)?t.givenBy:t.assignee],
     [`✍ No update for ${quiet} days · ${head(t)}`,noLogin(t.assignee)?`${name(t.assignee,t)} has no login: write a line on the task for them.`:'Write a line on the task: what is done and what is left.']);
   }
  }
  if(hour()>=9){
   const byPerson=new Map();
   const add=(actor,kind,t)=>{if(!byPerson.has(actor))byPerson.set(actor,{late:[],today:[],tomorrow:[],check:[]});byPerson.get(actor)[kind].push(t);};
   for(const t of rows){
    const left=daysBetween(day,t.due);
    if(t.status==='REVIEW'){if(t.givenBy!==t.assignee)add(t.givenBy,'check',t);continue;}
    const holder=noLogin(t.assignee)?t.givenBy:t.assignee;
    if(left<0)add(holder,'late',t);else if(left===0)add(holder,'today',t);else if(left===1)add(holder,'tomorrow',t);
   }
   for(const [actor,list] of byPerson){
    const part=(title,items,more)=>items.length?[``,`${title} (${items.length})`,...items.slice(0,15).map(t=>`• ${t.number} ${t.title}${noLogin(t.assignee)?` · for ${name(t.assignee,t)}`:''}${more?more(t):''}`)]:[];
    await once(`task:digest:${actor}:${day}`,[actor],[`📋 Your tasks today · ${dmy(day)}`,
     ...part('Late',list.late,t=>` · due ${dmy(t.due)}`),...part('Due today',list.today),...part('Due tomorrow',list.tomorrow),
     ...part('Waiting for your check',list.check,t=>` · from ${name(t.assignee,t)}`)]);
   }
  }
  return {sent};
 }
 return {tasks,taskAction,taskReminders,noteTaskPerson};
}

/** The fixed people, once, so tasks can go to them before they open HR Pulse. */
export async function seedTaskPeople(db){
 for(const p of FIXED_PEOPLE)await db.query(`INSERT INTO hr_task_people(actor,name,role,scope,sites,seen_at) VALUES($1,$2,$3,$4,$5,'epoch') ON CONFLICT DO NOTHING`,[p.actor,p.name,p.role,p.scope,p.sites]);
}

/* Compliance & Statutory (owner, 15 Dec 2026: "build me the compliance for my HR with details step by step"; shown the
   clickable preview docs/Compliance-Preview.html and the Word note docs/Compliance-and-Statutory-Guide.docx:
   "Yes, build it").
   GET  /api/compliance?view=overview|filing|checks|people|labour|registrations|proof|tasks|register
   POST /api/compliance {action: checkPeople|makeFile|record|approve|reject|addRegistration|endRegistration|saveTask|inspection}
   A filing is a task (Compliance Master) × the registration it is filed under (PF code, ESIC code, PT, LWF, TAN,
   contractor licence; none for a company-wide task) × a period. Six steps for a task that makes a file (salary locked,
   people checked, file made, uploaded and paid outside HR Pulse, recorded with the challan, checked by Regional HR);
   four for one that does not. Nothing here pays, files or signs in to a government website: HR does that on the
   portals and records what the portal gave back. Amounts are read from the locked salary (compliance-salary.mjs). */
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {queueTelegram} from './telegram.mjs';
import {SALARY_HOLD_RHR} from './salary-hold.mjs';
import {SITE_STAFF_REGIONAL_HR,siteStaffRegionalHr} from './site-staff-routing.mjs';
import {loadPeople,keeper} from './dashboard-data.mjs';
import {nominatedNumbers} from './gratuity.mjs';
import {employeeNumber} from './employee-number.mjs';
import {zipFiles} from './zip.mjs';
import {reportTop,xlsxFile} from './xlsx-file.mjs';
import {trialSite} from './trial-access.mjs';
import {createComplianceSalary} from './compliance-salary.mjs';
import {registerRows,REGISTERS} from './compliance-registers.mjs';
import {STARTING_TASKS,FREQUENCIES,REGISTRATION_KINDS,MAKES,periodOf,periodRange,previousPeriod,periodLabel,dueDate,filingStatus,stepsDone,
  lateInterest,buildFile,ecrText,lwfFigures,proofFile,isMonth,isDay,isMonthDay,daysBetween,addDays} from './compliance-rules.mjs';

export const COMPLIANCE_MENU='Compliance & Statutory';
/** No reminder for a due date before the page went live: those were filed before HR Pulse tracked them. */
export const REMINDERS_FROM='2026-12-15';
export const COMPLIANCE_URL='https://hrpulse.cmll.in/#Compliance%20%26%20Statutory';
const openButton={inline_keyboard:[[{text:'Open Compliance',url:COMPLIANCE_URL}]]};
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const text=value=>value===null||value===undefined?'':String(value).trim();
const plain=(value,max)=>!value.includes('\0')&&value.length<=max;
const indiaDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const lastMonth=today=>{const [y,m]=today.split('-').map(Number);return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`;};
const monthEnd=month=>periodRange(month).to;
const NONE_ID='';
const isCoal=site=>/^(NCL|WCL)-/i.test(String(site?.code||''));
const dmy=day=>isDay(day)?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const rupees=n=>'₹'+Math.round(Number(n)||0).toLocaleString('en-IN');
const isRhr=actor=>SALARY_HOLD_RHR.includes(String(actor||'').toLowerCase());

/** Who may do what: the menu, the login's sites, head office (every site) for the master and licences, Payroll
    Management for anything that shows salary, the three Regional HR logins for step 6. */
async function access(db,profile){
  const menus=grantedMenus(profile);
  if(!menus.has(COMPLIANCE_MENU))throw fail('Compliance & Statutory is not assigned to your account.',403);
  const scope=await siteIds(db,profile);
  return {scope:scope===null?null:scope.map(String),headOffice:scope===null,payroll:menus.has('Payroll Management'),rhr:isRhr(profile.actor),actor:String(profile.actor||'')};
}
const inScope=(scope,ids)=>scope===null||!ids?.length||ids.some(id=>scope.includes(String(id)));

const TASK_COLUMNS=`code,name,law,frequency,due_day AS "dueDay",march_due AS "marchDue",dues,registration,makes,rate_note AS "rateNote",rates,confirm,
  prepares,checks,applies_to AS "appliesTo",active,sort,updated_by AS "updatedBy",updated_at AS "updatedAt",version`;
const REG_COLUMNS=`id::text AS id,kind,number,title,site_ids::text[] AS "siteIds",issued_by AS "issuedBy",principal,to_char(valid_from,'YYYY-MM-DD') AS "validFrom",
  to_char(valid_to,'YYYY-MM-DD') AS "validTo",workers,file_name AS "fileName",(file_data IS NOT NULL) AS "hasFile",remarks,replaces::text AS replaces,added_by AS "addedBy",
  added_at AS "addedAt",ended_by AS "endedBy",ended_at AS "endedAt",end_reason AS "endReason",version`;
const FILING_COLUMNS=`id::text AS id,task_code AS "taskCode",COALESCE(registration_id::text,'') AS "registrationId",period,to_char(due_date,'YYYY-MM-DD') AS due,status,
  salary_ready AS "salaryReady",people_checked_by AS "peopleCheckedBy",people_checked_at AS "peopleCheckedAt",left_out AS "leftOut",file_made_by AS "fileMadeBy",
  file_made_at AS "fileMadeAt",figures,reference,to_char(paid_on,'YYYY-MM-DD') AS "paidOn",amount::float8 AS amount,difference_reason AS "differenceReason",
  interest::float8 AS interest,file_name AS "fileName",(file_data IS NOT NULL) AS "hasFile",recorded_by AS "recordedBy",recorded_at AS "recordedAt",
  checked_by AS "checkedBy",checked_at AS "checkedAt",reject_reason AS "rejectReason",history,version`;

/** Writes the starting tasks once; a task HR has changed is never put back. */
export async function seedCompliance(db){
  for(const t of STARTING_TASKS){
    await db.query(`INSERT INTO hr_compliance_tasks(code,name,law,frequency,due_day,march_due,dues,registration,makes,rate_note,confirm,prepares,checks,applies_to,sort)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (code) DO NOTHING`,
    [t.code,t.name,t.law,t.frequency,t.dueDay,t.marchDue,t.dues,t.registration,t.makes,t.rateNote,t.confirm,t.prepares,t.checks,t.appliesTo,t.sort]);
  }
  // Owner, 15 Dec 2026: "Office HR files in-house". The contractor return was seeded as Site HR's; moved once, only
  // where HR has not changed the task (updated_by is still HR Pulse's own). Repeating it changes nothing.
  await db.query("UPDATE hr_compliance_tasks SET prepares='Office HR' WHERE code='CLRA_HY' AND prepares='Site HR' AND updated_by='HR Pulse'");
}

/** The filings a wage month asks for: each active task's period (monthly: the month; others: the latest period that
    has ended by the end of the month), under every registration of its kind; the month before too when it is not
    done. A task whose kind of registration has none saved gives one line asking for it. */
export function filingLines({tasks,registrations,filings,month,today,scope}){
  const byKey=new Map(filings.map(f=>[`${f.taskCode}|${f.registrationId}|${f.period}`,f]));
  const lines=[];
  for(const task of tasks.filter(t=>t.active)){
    let period=periodOf(task.frequency,month);
    if(task.frequency!=='monthly'&&periodRange(period).to>monthEnd(month))period=previousPeriod(task.frequency,period);
    const periods=task.frequency==='monthly'?[previousPeriod('monthly',month),month]:[period];
    const regs=task.registration==='NONE'?[null]:registrations.filter(r=>r.kind===task.registration&&!r.endedAt&&inScope(scope,r.siteIds));
    if(!regs.length){lines.push({key:`${task.code}|setup`,setup:true,task:taskSummary(task),period:month,periodLabel:periodLabel(month),status:'setup',
      note:`Add the ${REGISTRATION_KINDS[task.registration]||task.registration} under Licences first.`});continue;}
    for(const p of periods)for(const reg of regs){
      const filing=byKey.get(`${task.code}|${reg?.id||NONE_ID}|${p}`)||null,due=dueDate(task,p),status=filingStatus(filing,due,today);
      if(p!==periods[periods.length-1]&&status==='done')continue;
      lines.push({key:`${task.code}|${reg?.id||NONE_ID}|${p}`,task:taskSummary(task),registration:reg?regSummary(reg):null,period:p,periodLabel:periodLabel(p),due,status,
        steps:stepsDone(filing,task.makes),of:task.makes==='NONE'?4:6,daysLate:status==='over'?daysBetween(due,today):0,filing:filing?filingSummary(filing):null});
    }
  }
  return lines.sort((a,b)=>(a.due||'9')<(b.due||'9')?-1:(a.due||'9')>(b.due||'9')?1:a.task.sort-b.task.sort);
}
const taskSummary=t=>({code:t.code,name:t.name,law:t.law,frequency:t.frequency,makes:t.makes,registration:t.registration,confirm:t.confirm,prepares:t.prepares,checks:t.checks,sort:t.sort});
const regSummary=r=>({id:r.id,kind:r.kind,number:r.number,title:r.title,siteIds:r.siteIds});
const filingSummary=f=>({id:f.id,status:f.status,amount:f.amount,expected:f.figures?.amount??null,people:f.figures?.people??null,reference:f.reference,paidOn:f.paidOn,
  recordedBy:f.recordedBy,checkedBy:f.checkedBy,rejectReason:f.rejectReason,version:f.version});

/** Employee checks: details that make a filing fail or a register incomplete. Coal sites only for VTC and medical. */
export const CHECKS=Object.freeze([
  {key:'uan',label:'UAN missing',why:'Cannot go in the PF ECR',test:p=>!/^\d{12}$/.test(String(p.uan||'').replace(/\D/g,''))},
  {key:'esic',label:'ESIC IP number missing',why:'Cannot go in the ESIC sheet when the gross is ₹21,000 or less',test:p=>String(p.esic||'').replace(/\D/g,'').length!==10},
  {key:'aadhaar',label:'Aadhaar missing',why:'UAN and ESIC cannot be made',test:p=>String(p.aadhaar||'').replace(/\D/g,'').length!==12},
  {key:'bank',label:'Bank account missing',why:'Wages must be paid to the bank',test:p=>!p.bank},
  {key:'nominee',label:'Nominee not recorded',why:'Needed for PF claims and the gratuity nomination',test:p=>!text(p.nominee)},
  {key:'pan',label:'PAN missing',why:'TDS at the higher rate for people with tax',test:p=>!/^[A-Z]{5}\d{4}[A-Z]$/.test(String(p.pan||'').toUpperCase())},
  {key:'dob',label:'Date of birth missing',why:'Age (18 or more; 58 for the pension scheme) cannot be checked',test:p=>!p.dob},
  {key:'vtc',label:'VTC missing, ended or ending in 60 days',why:'Worker should not be deployed at the mine',coal:true,test:(p,today)=>!p.vtcTill||p.vtcTill<addDays(today,60)},
  {key:'medical',label:'Medical (IME / PME) missing, ended or ending in 60 days',why:'Worker should not be deployed at the mine',coal:true,test:(p,today)=>!p.medTill||p.medTill<addDays(today,60)},
  // Gratuity (owner, 23 Dec 2026): Form F of Payroll Management › Gratuity. Judged only when the nominations could be read.
  {key:'formF',label:'Gratuity nomination (Form F) not filled',why:'On death the gratuity is paid to the nominee of Form F',test:p=>p.formF===false},
]);
const dueWord=(till,today)=>!till?'Not recorded':till<today?`Ended ${dmy(till)}`:`Ends ${dmy(till)}`;

export function createCompliance(pool,{today=indiaDay,now=Date.now,request=fetch,key=()=>process.env.MIS_SYNC_KEY,queue=queueTelegram,log=console.error,salary=null,readPeople=null}={}){
  const keep=keeper(now);
  salary=salary||createComplianceSalary(pool,{request,key,now});
  const people=()=>keep('compliance-people',5*60_000,async()=>{
    const read=await (readPeople||loadPeople)(pool),done=await nominatedNumbers(pool);
    return done?{...read,people:read.people.map(p=>({...p,formF:done.has(employeeNumber(p.code))}))}:read;
  });
  const one=async fn=>{const db=await pool.connect();try{return await fn(db);}finally{db.release();}};
  const sitesOf=async db=>(await db.query("SELECT id::text AS id,code,name,COALESCE(data->>'siteType','') AS type FROM hr_records WHERE kind='sites' ORDER BY name")).rows;
  const tasksOf=async db=>(await db.query(`SELECT ${TASK_COLUMNS} FROM hr_compliance_tasks ORDER BY sort,code`)).rows;
  const regsOf=async db=>(await db.query(`SELECT ${REG_COLUMNS} FROM hr_compliance_registrations ORDER BY kind,ended_at NULLS FIRST,number`)).rows;

  /** The people of these sites, active (not LEFT), by employee number. */
  const peopleMap=list=>{const map=new Map();for(const p of list)if(p.number&&!map.has(p.number))map.set(p.number,p);return map;};

  async function loadFilingContext(db,input){
    const taskCode=text(input.task),registrationId=text(input.registration),period=text(input.period);
    const task=(await db.query(`SELECT ${TASK_COLUMNS} FROM hr_compliance_tasks WHERE code=$1`,[taskCode])).rows[0];
    if(!task)throw fail('This compliance task is not in the Compliance Master.',404);
    if(!periodRange(period)||periodOf(task.frequency,periodRange(period).from.slice(0,7))!==period)throw fail('Choose the period of the filing.');
    let registration=null;
    if(task.registration!=='NONE'){
      registration=(await db.query(`SELECT ${REG_COLUMNS} FROM hr_compliance_registrations WHERE id::text=$1 AND kind=$2`,[registrationId,task.registration])).rows[0];
      if(!registration)throw fail(`Choose the ${REGISTRATION_KINDS[task.registration]} this is filed under.`,404);
    }else if(registrationId)throw fail('This task is filed once for the company.');
    const filing=(await db.query(`SELECT ${FILING_COLUMNS} FROM hr_compliance_filings WHERE task_code=$1 AND COALESCE(registration_id::text,'')=$2 AND period=$3`,[taskCode,registration?.id||'',period])).rows[0]||null;
    return {task,registration,period,filing,due:dueDate(task,period)};
  }
  /** The sites a registration covers (none listed = every site the login has, for a company-wide task). */
  async function coveredSites(db,registration,scope){
    const sites=await sitesOf(db);
    const ids=registration?.siteIds?.length?registration.siteIds:sites.map(s=>s.id);
    return sites.filter(s=>ids.includes(s.id)&&(scope===null||scope.includes(s.id)));
  }
  /** What a file is made of: the salary lines of the covered sites and who of them cannot go in. */
  async function fileFor(context,scope){
    const {task,registration,period}=context;
    const sites=await one(db=>coveredSites(db,registration,scope));
    if(task.makes==='LWF'){
      const {to}=periodRange(period),list=(await people()).people.filter(p=>sites.some(s=>s.id===p.siteId)&&!p.gone&&(!p.joined||p.joined<=to)&&(!p.left||p.left>=to));
      return {sites,sources:[],twice:[],built:{makes:'LWF',rows:list.map(p=>({number:p.number,code:p.code,name:p.name,site:p.site})),leftOut:[],...lwfFigures(list,task.rates||{})}};
    }
    if(task.frequency!=='monthly'||task.makes==='NONE')return {sites,sources:[],twice:[],built:null};
    const read=await salary.salaryOf(sites,period),map=peopleMap((await people()).people);
    return {sites,sources:read.sources,twice:read.twice.map(l=>({number:l.number,code:l.code,name:l.name,site:l.site})),built:buildFile(task.makes,read.lines,map,period)};
  }
  const salaryReady=sources=>({sites:sources.length,ready:sources.every(s=>(s.sheets.some(x=>x.lines>0)||s.slips>0)),
    approved:sources.every(s=>s.sheets.filter(x=>x.lines>0).every(x=>x.approved)),locked:sources.every(s=>s.lockedDays>=s.monthDays)});

  async function write(db,context,changes,history,actor){
    const {task,registration,period,filing,due}=context;
    const entry={at:new Date(now()).toISOString(),by:actor,...history};
    if(!filing){
      const id=randomUUID();
      await db.query(`INSERT INTO hr_compliance_filings(id,task_code,registration_id,period,due_date,history) VALUES($1,$2,$3,$4,$5,'[]'::jsonb)`,[id,task.code,registration?.id||null,period,due||null]);
      context.filing={id,version:1,status:'OPEN',history:[]};
    }
    const sets=Object.keys(changes).map((k,i)=>`${k}=$${i+3}`);
    const {rows}=await db.query(`UPDATE hr_compliance_filings SET ${[...sets,`history=history||$${sets.length+3}::jsonb`,'version=version+1'].join(',')}
      WHERE id=$1 AND version=$2 RETURNING ${FILING_COLUMNS}`,[context.filing.id,context.filing.version,...Object.values(changes),JSON.stringify([entry])]);
    if(!rows[0])throw fail('Someone else changed this filing meanwhile. Open it again.',409);
    await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'compliance',$3,$4)",
      [actor,history.action,context.filing.id,{task:task.code,registration:registration?.number||'',period,...history}]);
    return rows[0];
  }
  /** Regional HR of the sites a registration covers (both regions for a company-wide one). */
  async function rhrOf(db,registration){
    const sites=await sitesOf(db),ids=registration?.siteIds||[];
    const names=sites.filter(s=>ids.includes(s.id)).map(s=>siteStaffRegionalHr(s.code)?.username).filter(Boolean);
    return [...new Set(names.length?names:SITE_STAFF_REGIONAL_HR.map(r=>r.username))];
  }
  async function tell(db,eventKey,to,message){
    try{await db.query('SAVEPOINT compliance_notice');await queue(db,eventKey,[...new Set(to)].filter(Boolean),message,'mt',openButton);await db.query('RELEASE SAVEPOINT compliance_notice');}
    catch(error){await db.query('ROLLBACK TO SAVEPOINT compliance_notice').catch(()=>{});log('Compliance Telegram could not be queued: '+(error?.message||error));}
  }
  const filingTitle=c=>`${c.task.name}${c.registration?` · ${c.registration.number}`:''} · ${periodLabel(c.period)}`;

  async function transaction(fn){
    const db=await pool.connect();
    try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}
    catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
    finally{db.release();}
  }

  const views={
    async overview(profile,params){
      const month=isMonth(params.get('month'))?params.get('month'):lastMonth(today());
      const {scope,headOffice,payroll,rhr}=await one(db=>access(db,profile));
      const {tasks,registrations,filings,sites}=await one(async db=>({tasks:await tasksOf(db),registrations:await regsOf(db),sites:await sitesOf(db),
        filings:(await db.query(`SELECT ${FILING_COLUMNS} FROM hr_compliance_filings WHERE period=ANY($1::text[])`,[[...new Set(FREQUENCIES.flatMap(f=>{const p=periodOf(f,month);return [p,previousPeriod(f,p)];}))]])).rows}));
      const day=today(),lines=filingLines({tasks,registrations,filings,month,today:day,scope});
      const mine=sites.filter(s=>scope===null||scope.includes(s.id));
      const live=registrations.filter(r=>!r.endedAt&&inScope(scope,r.siteIds));
      const ending=live.filter(r=>r.validTo&&r.validTo<=addDays(day,60));
      const {people:everyone}=await people();
      const active=everyone.filter(p=>!p.gone&&mine.some(s=>s.id===p.siteId));
      const gaps=active.filter(p=>CHECKS.some(c=>(!c.coal||isCoal(mine.find(s=>s.id===p.siteId)))&&c.test(p,day))).length;
      const over=mine.filter(isCoal).filter(site=>{const lic=live.find(r=>r.kind==='CLRA'&&r.siteIds.includes(site.id));return lic?.workers>0&&active.filter(p=>p.siteId===site.id).length>lic.workers;}).length;
      // Gratuity: who completes 5 years of service in the month (by the date of joining on Employee Master).
      const gratuity=active.filter(p=>isDay(p.joined)&&`${+p.joined.slice(0,4)+5}${p.joined.slice(4,7)}`===month).map(p=>({code:p.code,name:p.name,site:p.site,joined:p.joined})).slice(0,500);
      const count=s=>lines.filter(l=>l.status===s).length;
      return {month,today:day,headOffice,payroll,rhr,sites:mine.map(s=>({id:s.id,name:s.name,code:s.code,coal:isCoal(s)})),lines,
        tiles:{over:count('over'),due:count('due'),done:count('done'),wait:count('wait'),setup:count('setup'),ending:ending.length,gaps,overLicence:over},
        kinds:REGISTRATION_KINDS,gratuity};
    },
    async filing(profile,params){
      const {scope,payroll}=await one(db=>access(db,profile));
      const context=await one(db=>loadFilingContext(db,{task:params.get('task'),registration:params.get('registration'),period:params.get('period')}));
      if(context.registration&&!inScope(scope,context.registration.siteIds))throw fail('This registration is not of your sites.',403);
      const base={task:context.task,registration:context.registration,period:context.period,periodLabel:periodLabel(context.period),due:context.due,
        filing:context.filing,status:filingStatus(context.filing,context.due,today()),today:today(),payroll};
      if(params.get('live')!=='1'||context.task.makes==='NONE')return base;
      if(!payroll&&context.task.makes!=='LWF')return {...base,live:{error:'Payroll Management is needed to see the salary of a filing.'}};
      const made=await fileFor(context,scope);
      return {...base,live:{sites:made.sites.map(s=>s.name),sources:made.sources,ready:made.sources.length?salaryReady(made.sources):null,twice:made.twice,
        people:made.built?.people??0,employee:made.built?.employee??0,employer:made.built?.employer??0,amount:made.built?.amount??0,leftOut:made.built?.leftOut||[],ratesSet:made.built?.ratesSet}};
    },
    async checks(profile){
      const {scope}=await one(db=>access(db,profile));
      const sites=(await one(sitesOf)).filter(s=>scope===null||scope.includes(s.id)),day=today();
      const {people:everyone}=await people();
      const rows=CHECKS.map(c=>{const by={};let total=0;for(const site of sites){if(c.coal&&!isCoal(site)){by[site.id]=null;continue;}
        const n=everyone.filter(p=>!p.gone&&p.siteId===site.id&&c.test(p,day)).length;by[site.id]=n;total+=n;}
        return {key:c.key,label:c.label,why:c.why,coal:Boolean(c.coal),by,total};});
      return {sites:sites.map(s=>({id:s.id,name:s.name,coal:isCoal(s)})),rows,today:day};
    },
    async people(profile,params){
      const {scope}=await one(db=>access(db,profile));
      const check=CHECKS.find(c=>c.key===params.get('check'));if(!check)throw fail('Choose a check.');
      const site=text(params.get('site')),sites=(await one(sitesOf)).filter(s=>(scope===null||scope.includes(s.id))&&(!site||s.id===site)&&(!check.coal||isCoal(s)));
      const day=today(),{people:everyone}=await people();
      const list=everyone.filter(p=>!p.gone&&sites.some(s=>s.id===p.siteId)&&check.test(p,day)).slice(0,3000);
      return {check:{key:check.key,label:check.label,why:check.why},people:list.map(p=>({code:p.code,name:p.name,site:p.site,designation:p.designation,
        detail:check.key==='vtc'?dueWord(p.vtcTill,day):check.key==='medical'?dueWord(p.medTill,day):''}))};
    },
    async labour(profile){
      const {scope}=await one(db=>access(db,profile));
      const {sites,registrations,filings,tasks}=await one(async db=>({sites:(await sitesOf(db)).filter(s=>isCoal(s)&&(scope===null||scope.includes(s.id))),registrations:await regsOf(db),tasks:await tasksOf(db),
        filings:(await db.query(`SELECT ${FILING_COLUMNS} FROM hr_compliance_filings WHERE task_code='CLRA_HY'`)).rows}));
      const day=today(),{people:everyone}=await people(),task=tasks.find(t=>t.code==='CLRA_HY');
      let half=periodOf('half-yearly',day.slice(0,7));if(periodRange(half).to>=day)half=previousPeriod('half-yearly',half);
      return {today:day,halfYear:half,halfYearLabel:periodLabel(half),rows:sites.map(site=>{
        const licence=registrations.find(r=>r.kind==='CLRA'&&!r.endedAt&&r.siteIds.includes(site.id))||null;
        const active=everyone.filter(p=>!p.gone&&p.siteId===site.id);
        const filing=licence?filings.find(f=>f.registrationId===licence.id&&f.period===half)||null:null;
        return {siteId:site.id,site:site.name,region:site.code.slice(0,3).toUpperCase(),licence:licence&&{id:licence.id,number:licence.number,principal:licence.principal,validTo:licence.validTo,workers:licence.workers},
          active:active.length,vtcDue:active.filter(p=>CHECKS[7].test(p,day)).length,medicalDue:active.filter(p=>CHECKS[8].test(p,day)).length,
          over:Boolean(licence?.workers>0&&active.length>licence.workers),ending:Boolean(licence?.validTo&&licence.validTo<=addDays(day,60)),
          returnStatus:licence&&task?filingStatus(filing,dueDate(task,half),day):'setup'};
      })};
    },
    async registrations(profile){
      const {scope,headOffice}=await one(db=>access(db,profile));
      const [regs,sites]=await one(async db=>[await regsOf(db),await sitesOf(db)]);
      return {headOffice,today:today(),kinds:REGISTRATION_KINDS,sites:sites.filter(s=>scope===null||scope.includes(s.id)).map(s=>({id:s.id,name:s.name})),
        registrations:regs.filter(r=>inScope(scope,r.siteIds)).map(r=>({...r,sites:sites.filter(s=>r.siteIds.includes(s.id)).map(s=>s.name)}))};
    },
    async proof(profile,params){
      const {scope}=await one(db=>access(db,profile));
      const id=text(params.get('id')),of=params.get('of')==='registration'?'registration':'filing';
      return one(async db=>{
        if(of==='registration'){
          const r=(await db.query('SELECT site_ids::text[] AS ids,file_name,file_type,file_data FROM hr_compliance_registrations WHERE id::text=$1 AND file_data IS NOT NULL',[id])).rows[0];
          if(!r||!inScope(scope,r.ids))throw fail('No copy is saved.',404);
          return {name:r.file_name,type:r.file_type,data:r.file_data.toString('base64')};
        }
        const f=(await db.query(`SELECT f.file_name,f.file_type,f.file_data,r.site_ids::text[] AS ids FROM hr_compliance_filings f LEFT JOIN hr_compliance_registrations r ON r.id=f.registration_id
          WHERE f.id::text=$1 AND f.file_data IS NOT NULL`,[id])).rows[0];
        if(!f||!inScope(scope,f.ids))throw fail('No challan is saved.',404);
        return {name:f.file_name,type:f.file_type,data:f.file_data.toString('base64')};
      });
    },
    async tasks(profile){
      const {headOffice}=await one(db=>access(db,profile));
      return {headOffice,tasks:await one(tasksOf),kinds:REGISTRATION_KINDS,frequencies:FREQUENCIES,makes:MAKES};
    },
    async register(profile,params){
      const {scope,payroll}=await one(db=>access(db,profile));
      const kind=text(params.get('kind')),month=text(params.get('month')),siteId=text(params.get('site'));
      const register=REGISTERS.find(r=>r.key===kind);if(!register)throw fail('Choose a register.');
      if(!isMonth(month))throw fail('Choose the month.');
      const site=(await one(sitesOf)).find(s=>s.id===siteId&&(scope===null||scope.includes(s.id)));if(!site)throw fail('Choose a site of your login.',403);
      if(register.salary&&!payroll)throw fail('Payroll Management is needed for registers that show wages.',403);
      const read=register.salary?await salary.salaryOf([site],month):null;
      return {register:{key:register.key,label:register.label,from:register.from},site:site.name,month,...await one(db=>registerRows(db,register.key,{site,month,people:people,lines:read?.lines||[]})),
        sources:read?.sources||null};
    },
  };

  const actions={
    async checkPeople(profile,input){
      const {scope,payroll,actor}=await one(db=>access(db,profile));
      const context=await one(db=>loadFilingContext(db,input));
      guardEdit(context,scope);
      if(context.task.makes==='NONE')throw fail('This task makes no file: record it when it is filed.');
      if(!payroll&&context.task.makes!=='LWF')throw fail('Payroll Management is needed to check the people of a salary.',403);
      const made=await fileFor(context,scope);
      if(context.task.makes!=='LWF'&&!made.sources.some(s=>s.sheets.some(x=>x.lines>0)||s.slips>0))throw fail(`No salary of ${periodLabel(context.period)} is saved for these sites yet.`,409);
      return transaction(async db=>{
        const fresh=await loadFilingContext(db,input);guardEdit(fresh,scope);
        const filing=await write(db,fresh,{salary_ready:JSON.stringify(made.sources.length?salaryReady(made.sources):{ready:true}),people_checked_by:actor,people_checked_at:new Date(now()),left_out:made.built.leftOut.filter(l=>!l.kept).length},
          {action:'PEOPLE_CHECKED',note:`${made.built.people} in the file, ${made.built.leftOut.length} named`},actor);
        return {filing};
      });
    },
    async makeFile(profile,input){
      const {scope,payroll,actor}=await one(db=>access(db,profile));
      const context=await one(db=>loadFilingContext(db,input));
      guardEdit(context,scope);
      if(context.task.makes==='NONE')throw fail('This task makes no file.');
      if(!payroll&&context.task.makes!=='LWF')throw fail('Payroll Management is needed to make a salary file.',403);
      if(!context.filing?.peopleCheckedAt)throw fail('Check the people first (step 2).',409);
      const made=await fileFor(context,scope),b=made.built;
      if(!b.people)throw fail('Nobody of this salary goes in the file.',409);
      const figures={people:b.people,employee:b.employee,employer:b.employer,amount:b.amount,leftOut:b.leftOut.slice(0,500),twice:made.twice.length,sites:made.sites.map(s=>s.name),
        sources:made.sources.map(s=>({site:s.site,sheets:s.sheets.map(x=>`${x.scheme} ${x.calcNo||''} ${x.stage||''}`.trim()),slips:s.slips}))};
      const filing=await transaction(async db=>{
        const fresh=await loadFilingContext(db,input);guardEdit(fresh,scope);
        return write(db,fresh,{file_made_by:actor,file_made_at:new Date(now()),figures:JSON.stringify(figures)},{action:'FILE_MADE',note:`${b.people} people, ${rupees(b.amount)}`},actor);
      });
      const label=`${context.task.code}-${context.registration?.number||'company'}-${context.period}`.replace(/[^A-Za-z0-9-]+/g,'_');
      return {filing,file:b.makes==='ECR'?{name:`ECR-${label}.txt`,kind:'text',text:ecrText(b.rows)}:{name:`${b.makes}-${label}.xlsx`,kind:'rows',makes:b.makes,rows:b.rows},figures};
    },
    async record(profile,input){
      const {scope,actor}=await one(db=>access(db,profile));
      const reference=text(input.reference),paidOn=text(input.paidOn),amount=Number(input.amount),reason=text(input.reason);
      const proof=proofFile(input.file);
      return transaction(async db=>{
        const context=await loadFilingContext(db,input);guardEdit(context,scope);
        const {task,filing,due,period}=context,makes=task.makes;
        if(makes!=='NONE'&&!filing?.fileMadeAt)throw fail('Make the file first (step 3).',409);
        if(reference.length<3||!plain(reference,60))throw fail(makes==='ECR'?'Enter the TRRN the EPFO portal gave (3 to 60 letters).':'Enter the challan / acknowledgement number (3 to 60 letters).');
        if(!isDay(paidOn)||paidOn>today()||paidOn<periodRange(period).from)throw fail('Enter the date it was paid or filed (not before the period, not after today).');
        if(!Number.isFinite(amount)||amount<0||amount>1e10||Math.round(amount*100)!==amount*100)throw fail('Enter the amount paid in rupees (0 when nothing is paid).');
        if(makes!=='NONE'&&!(amount>0))throw fail('Enter the amount paid.');
        if(!proof&&!filing?.hasFile)throw fail('Upload the challan or acknowledgement (PDF, JPEG or PNG).');
        const expected=Number(filing?.figures?.amount)||0;
        const differs=makes!=='NONE'&&expected>0&&(makes==='ECR'?amount<expected||amount>expected*1.02+500:Math.abs(amount-expected)>=1);
        if(differs&&(reason.length<5||!plain(reason,500)))throw fail(`The amount differs from the file (${rupees(expected)}). Write why (5 to 500 letters).`);
        const interest=['ECR','ESIC'].includes(makes)?lateInterest(expected||amount,due,paidOn):0;
        const changes={status:'WITH_RHR',reference,paid_on:paidOn,amount,difference_reason:differs?reason:null,interest,recorded_by:actor,recorded_at:new Date(now()),reject_reason:null};
        if(proof)Object.assign(changes,{file_name:proof.name,file_type:proof.type,file_data:proof.bytes});
        const saved=await write(db,context,changes,{action:'RECORDED',note:`${reference}, ${rupees(amount)} on ${dmy(paidOn)}${interest?`, late: interest about ${rupees(interest)}`:''}`},actor);
        await tell(db,`compliance:${saved.id}:recorded:${saved.version}`,(await rhrOf(db,context.registration)).filter(x=>x!==actor.toLowerCase()),
          ['🧾 COMPLIANCE – PLEASE CHECK',filingTitle(context),`Paid / filed: ${dmy(paidOn)} · ${rupees(amount)}`,`Reference: ${reference}`,...(expected?[`From the salary: ${rupees(expected)}`]:[]),
            ...(differs?[`Difference: ${reason}`]:[]),...(due&&paidOn>due?[`Late by ${daysBetween(due,paidOn)} days`]:[]),`Recorded by: ${actor}`].join('\n'));
        return {filing:saved};
      });
    },
    async approve(profile,input){
      const {scope,rhr,actor}=await one(db=>access(db,profile));
      if(!rhr)throw fail('Only Regional HR checks a filing.',403);
      return transaction(async db=>{
        const context=await loadFilingContext(db,input);guardScope(context,scope);
        if(context.filing?.status!=='WITH_RHR')throw fail('This filing is not waiting for Regional HR.',409);
        if(context.filing.recordedBy?.toLowerCase()===actor.toLowerCase())throw fail('You recorded this filing; another Regional HR checks it.',409);
        checkVersion(context,input);
        const saved=await write(db,context,{status:'DONE',checked_by:actor,checked_at:new Date(now())},{action:'CHECKED'},actor);
        await tell(db,`compliance:${saved.id}:done`,[context.filing.recordedBy],`✅ COMPLIANCE CHECKED\n${filingTitle(context)}\nChecked by ${actor}.`);
        return {filing:saved};
      });
    },
    async reject(profile,input){
      const {scope,rhr,actor}=await one(db=>access(db,profile));
      if(!rhr)throw fail('Only Regional HR checks a filing.',403);
      const reason=text(input.reason);
      if(reason.length<5||!plain(reason,500))throw fail('Write why it is sent back (5 to 500 letters).');
      return transaction(async db=>{
        const context=await loadFilingContext(db,input);guardScope(context,scope);
        if(context.filing?.status!=='WITH_RHR')throw fail('This filing is not waiting for Regional HR.',409);
        checkVersion(context,input);
        const saved=await write(db,context,{status:'OPEN',reject_reason:reason,recorded_at:null},{action:'SENT_BACK',note:reason},actor);
        await tell(db,`compliance:${saved.id}:back:${saved.version}`,[context.filing.recordedBy],`↩️ COMPLIANCE SENT BACK\n${filingTitle(context)}\nBy ${actor}: ${reason}`);
        return {filing:saved};
      });
    },
    async addRegistration(profile,input){
      const {headOffice,actor}=await one(db=>access(db,profile));
      if(!headOffice)throw fail('Only a head office login (every site) adds licences and registrations.',403);
      const kind=text(input.kind),number=text(input.number),title=text(input.title),issuedBy=text(input.issuedBy),principal=text(input.principal),remarks=text(input.remarks);
      const validFrom=text(input.validFrom),validTo=text(input.validTo),workers=input.workers===''||input.workers==null?null:Number(input.workers),replaces=text(input.replaces);
      if(!REGISTRATION_KINDS[kind])throw fail('Choose what it is.');
      if(number.length<2||!plain(number,60))throw fail('Enter its number (2 to 60 letters).');
      for(const [v,max,label] of [[title,120,'Name'],[issuedBy,120,'Issued by'],[principal,120,'Principal employer'],[remarks,500,'Remarks']])if(!plain(v,max))throw fail(`${label}: at most ${max} letters.`);
      if(validFrom&&!isDay(validFrom))throw fail('Valid from: choose a date.');
      if(validTo&&!isDay(validTo))throw fail('Valid to: choose a date.');
      if(validFrom&&validTo&&validTo<validFrom)throw fail('Valid to cannot be before valid from.');
      if(workers!==null&&(!Number.isInteger(workers)||workers<1||workers>100000))throw fail('Workers allowed: a whole number from 1.');
      if(kind==='CLRA'&&!validTo)throw fail('A contractor licence needs its valid-to date.');
      const proof=proofFile(input.file);
      return transaction(async db=>{
        const sites=await sitesOf(db),siteIdsIn=[...new Set((Array.isArray(input.siteIds)?input.siteIds:[]).map(String))];
        if(siteIdsIn.some(id=>!sites.some(s=>s.id===id)))throw fail('Choose the sites from the list.');
        if(kind==='CLRA'&&siteIdsIn.length!==1)throw fail('A contractor licence is for one site.');
        const clash=(await db.query('SELECT number FROM hr_compliance_registrations WHERE kind=$1 AND lower(number)=lower($2) AND ended_at IS NULL AND id::text<>$3',[kind,number,replaces])).rows[0];
        if(clash)throw fail(`${number} is already saved. Renew it from its line instead.`,409);
        if(replaces){
          const old=(await db.query('UPDATE hr_compliance_registrations SET ended_by=$2,ended_at=now(),end_reason=$3,version=version+1 WHERE id::text=$1 AND ended_at IS NULL RETURNING id',[replaces,actor,'Renewed'])).rows[0];
          if(!old)throw fail('The line being renewed has ended already.',409);
        }
        const id=randomUUID();
        await db.query(`INSERT INTO hr_compliance_registrations(id,kind,number,title,site_ids,issued_by,principal,valid_from,valid_to,workers,file_name,file_type,file_data,remarks,replaces,added_by)
          VALUES($1,$2,$3,$4,$5::uuid[],$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,[id,kind,number,title,siteIdsIn,issuedBy,principal,validFrom||null,validTo||null,workers,
          proof?.name||null,proof?.type||null,proof?.bytes||null,remarks,replaces||null,actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'complianceRegistrations',$3,$4)",
          [actor,replaces?'RENEW':'ADD',id,{kind,number,sites:sites.filter(s=>siteIdsIn.includes(s.id)).map(s=>s.name),validFrom,validTo,workers,replaces:replaces||null}]);
        return {added:true,id};
      });
    },
    async endRegistration(profile,input){
      const {headOffice,actor}=await one(db=>access(db,profile));
      if(!headOffice)throw fail('Only a head office login (every site) ends a licence or registration.',403);
      const reason=text(input.reason);
      if(reason.length<5||!plain(reason,500))throw fail('Write why it ends (5 to 500 letters).');
      return transaction(async db=>{
        const row=(await db.query('UPDATE hr_compliance_registrations SET ended_by=$2,ended_at=now(),end_reason=$3,version=version+1 WHERE id::text=$1 AND ended_at IS NULL RETURNING kind,number',[text(input.id),actor,reason])).rows[0];
        if(!row)throw fail('This line has ended already.',409);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'END','complianceRegistrations',$2,$3)",[actor,text(input.id),{...row,reason}]);
        return {ended:true};
      });
    },
    async saveTask(profile,input){
      const {headOffice,actor}=await one(db=>access(db,profile));
      if(!headOffice)throw fail('Only a head office login (every site) changes the Compliance Master.',403);
      return transaction(async db=>{
        const task=(await db.query(`SELECT ${TASK_COLUMNS} FROM hr_compliance_tasks WHERE code=$1 FOR UPDATE`,[text(input.code)])).rows[0];
        if(!task)throw fail('This task is not in the Compliance Master.',404);
        if(Number(input.version)!==task.version)throw fail('Someone else changed this task meanwhile. Open it again.',409);
        const next=checkTask(input,task);
        await db.query(`UPDATE hr_compliance_tasks SET name=$2,law=$3,due_day=$4,march_due=$5,dues=$6,rate_note=$7,rates=$8,confirm=$9,prepares=$10,checks=$11,applies_to=$12,active=$13,
          updated_by=$14,updated_at=now(),version=version+1 WHERE code=$1`,[task.code,next.name,next.law,next.dueDay,next.marchDue,next.dues,next.rateNote,JSON.stringify(next.rates),next.confirm,next.prepares,next.checks,next.appliesTo,next.active,actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'SET_TASK','complianceTasks',NULL,$2)",[actor,{code:task.code,before:task,after:next}]);
        return {saved:true};
      });
    },
    async inspection(profile,input){
      const {scope,payroll,actor}=await one(db=>access(db,profile));
      const siteId=text(input.site),from=text(input.from),to=text(input.to);
      if(!isMonth(from)||!isMonth(to)||to<from)throw fail('Choose the months.');
      const months=[];for(let m=from;m<=to&&months.length<13;m=periodOf('monthly',addDays(periodRange(m).to,1).slice(0,7)))months.push(m);
      if(months.length>12)throw fail('Choose at most 12 months.');
      const site=(await one(sitesOf)).find(s=>s.id===siteId&&(scope===null||scope.includes(s.id)));if(!site)throw fail('Choose a site of your login.',403);
      const files=[],cover=[['Month','Paper','In the file','Note']];let size=0;
      const add=(name,data,month,paper,note='')=>{const bytes=Buffer.isBuffer(data)?data:Buffer.from(data,'utf8');size+=bytes.length;
        if(size>40*1024*1024)throw fail('The file would pass 40 MB. Choose fewer months.',413);files.push({name,data:bytes});cover.push([month,paper,'Yes',note]);};
      // Every register is an Excel file (owner, 21 Dec 2026: "in Excel format only, not CSV").
      const excelOf=async(title,lines,columns,rows)=>Buffer.from(await xlsxFile({title,sheets:[{name:title,columns,rows,report:true,top:reportTop(title,lines)}]}));
      const inc=input.include||{};
      const {regs,filings}=await one(async db=>({regs:(await db.query(`SELECT id::text AS id,kind,number,site_ids::text[] AS ids,file_name,file_data FROM hr_compliance_registrations WHERE (site_ids='{}' OR $1::uuid=ANY(site_ids))`,[site.id])).rows,
        filings:(await db.query(`SELECT f.task_code,f.period,f.status,f.reference,to_char(f.paid_on,'YYYY-MM-DD') AS paid_on,f.amount::float8 AS amount,f.file_name,f.file_data,to_char(f.due_date,'YYYY-MM-DD') AS due,r.number
          FROM hr_compliance_filings f LEFT JOIN hr_compliance_registrations r ON r.id=f.registration_id WHERE (r.id IS NULL OR r.site_ids='{}' OR $1::uuid=ANY(r.site_ids)) AND f.period=ANY($2::text[])`,[site.id,months])).rows}));
      if(inc.licences!==false)for(const r of regs)if(r.file_data)add(`Licences/${r.kind}-${r.number}-${r.file_name}`.replace(/[^\w./ ()-]/g,'_'),r.file_data,'',`${REGISTRATION_KINDS[r.kind]} ${r.number}`);
      for(const month of months){
        if(inc.challans!==false)for(const f of filings.filter(x=>x.period===month)){
          if(f.file_data)add(`${month}/Challan-${f.task_code}-${f.number||'company'}-${f.file_name}`.replace(/[^\w./ ()-]/g,'_'),f.file_data,month,`${f.task_code} ${f.reference||''}`,f.status==='DONE'?'':'Not checked by Regional HR yet');
          else cover.push([month,`${f.task_code} ${f.number||''}`,'No','No challan uploaded']);
        }
        if(inc.registers!==false)for(const reg of REGISTERS.filter(r=>r.inFile)){
          if(reg.salary&&!payroll){cover.push([month,reg.label,'No','Needs Payroll Management']);continue;}
          try{
            const read=reg.salary?await salary.salaryOf([site],month):null;
            const out=await one(db=>registerRows(db,reg.key,{site,month,people,lines:read?.lines||[]}));
            if(!out.rows.length){cover.push([month,reg.label,'No',out.note||'Nothing held for this month']);continue;}
            add(`${month}/${reg.label.replace(/[^A-Za-z ]/g,'')}.xlsx`,await excelOf(reg.label,[`${site.name} · ${periodLabel(month)}`],out.columns.map(c=>c.label),out.rows.map(r=>out.columns.map(c=>r[c.key]))),month,reg.label);
          }catch(error){cover.push([month,reg.label,'No',error?.message||'Could not be read']);}
        }
      }
      files.unshift({name:'Cover sheet.xlsx',data:await excelOf('Inspection file',[`${site.name} · ${periodLabel(from)} to ${periodLabel(to)}`,`Made by ${actor} on ${dmy(today())}`],cover[0],cover.slice(1))});
      await one(db=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'INSPECTION_FILE','compliance',NULL,$2)",[actor,{site:site.name,from,to,files:files.length}]));
      return {name:`Inspection-${site.name.replace(/[^A-Za-z0-9]+/g,'-')}-${from}-to-${to}.zip`,data:zipFiles(files).toString('base64'),count:files.length};
    },
  };
  function guardScope(context,scope){if(context.registration&&!inScope(scope,context.registration.siteIds))throw fail('This registration is not of your sites.',403);}
  function guardEdit(context,scope){guardScope(context,scope);if(['WITH_RHR','DONE'].includes(context.filing?.status))throw fail(context.filing.status==='DONE'?'This filing is checked and closed.':'This filing is with Regional HR.',409);}
  function checkVersion(context,input){if(input.version!=null&&Number(input.version)!==context.filing.version)throw fail('Someone else changed this filing meanwhile. Open it again.',409);}

  /** The CALIBER HR bot: due in 5 days, 2 days and on the day, to whoever recorded the task last time and Regional HR;
      late, to Regional HR; a licence ending in 60, 30 and 7 days, to Regional HR and whoever added it. Each once. */
  async function complianceReminders(){
    const day=today(),month=lastMonth(day);
    await one(async db=>{
      const [tasks,registrations,sites]=[await tasksOf(db),await regsOf(db),await sitesOf(db)];
      const filings=(await db.query(`SELECT ${FILING_COLUMNS} FROM hr_compliance_filings WHERE period=ANY($1::text[])`,[[...new Set(FREQUENCIES.flatMap(f=>{const p=periodOf(f,month);return [p,previousPeriod(f,p)];}))]])).rows;
      const send=async(key,to,message)=>{
        const fresh=(await db.query('INSERT INTO hr_compliance_reminders(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',[key])).rows[0];
        if(fresh&&to.length)await queue(db,key,[...new Set(to)],message,'mt',openButton).catch(error=>log('Compliance reminder could not be queued: '+(error?.message||error)));
      };
      const regionOf=reg=>{const names=sites.filter(s=>reg?.siteIds?.includes(s.id)).map(s=>siteStaffRegionalHr(s.code)?.username).filter(Boolean);return names.length?names:SITE_STAFF_REGIONAL_HR.map(r=>r.username);};
      for(const line of filingLines({tasks,registrations,filings,month,today:day,scope:null})){
        if(line.setup||!line.due||line.due<REMINDERS_FROM||['done','wait'].includes(line.status))continue;
        const left=daysBetween(day,line.due),reg=registrations.find(r=>r.id===line.registration?.id);
        const last=(await db.query(`SELECT recorded_by FROM hr_compliance_filings WHERE task_code=$1 AND COALESCE(registration_id::text,'')=$2 AND recorded_by IS NOT NULL ORDER BY recorded_at DESC NULLS LAST LIMIT 1`,
          [line.task.code,line.registration?.id||''])).rows[0]?.recorded_by;
        const title=`${line.task.name}${line.registration?` · ${line.registration.number}`:''} · ${line.periodLabel}`;
        if([5,2,0].includes(left))await send(`compliance-due:${line.key}:${left}`,[...(last?[last]:[]),...regionOf(reg)],`⏰ COMPLIANCE DUE ${left?`IN ${left} DAYS`:'TODAY'}\n${title}\nDue: ${dmy(line.due)}`);
        if(left<0)await send(`compliance-late:${line.key}`,regionOf(reg),`⚠️ COMPLIANCE LATE\n${title}\nWas due ${dmy(line.due)}; not recorded yet.`);
      }
      for(const reg of registrations.filter(r=>!r.endedAt&&r.validTo)){
        const left=daysBetween(day,reg.validTo);
        if([60,30,7].includes(left))await send(`licence-ending:${reg.id}:${left}`,[reg.addedBy,...regionOf(reg)],`📄 LICENCE ENDING IN ${left} DAYS\n${REGISTRATION_KINDS[reg.kind]}: ${reg.number}${reg.title?` (${reg.title})`:''}\nValid to ${dmy(reg.validTo)}`);
      }
    });
  }

  /** The joining form's warning (owner, 15 Dec 2026: "warn only, don't stop the joining"): the site's contractor licence
      against its active people on Employee Master. Read only; it never refuses a joining and never errors the form:
      a site it cannot place, or one outside the login's sites, gets no warning. */
  async function complianceLicence(profile,params){
    const menus=grantedMenus(profile);
    if(!menus.has('Employee Master')&&!menus.has(COMPLIANCE_MENU))throw fail('Employee Master is not assigned to your account.',403);
    const name=text(params.get('site')).slice(0,120);if(!name)return {known:false};
    const code=trialSite(name)?.code||'';
    const {site,licence,scope}=await one(async db=>{
      const site=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND (($1<>'' AND code=$1) OR lower(name)=lower($2)) ORDER BY (code=$1) DESC LIMIT 1",[code,name])).rows[0]||null;
      const scope=await siteIds(db,profile);
      const licence=site?(await db.query(`SELECT number,principal,workers,to_char(valid_to,'YYYY-MM-DD') AS "validTo" FROM hr_compliance_registrations
        WHERE kind='CLRA' AND ended_at IS NULL AND $1::uuid=ANY(site_ids) ORDER BY valid_to DESC NULLS LAST LIMIT 1`,[site.id])).rows[0]||null:null;
      return {site,licence,scope};
    });
    if(!site||(scope!==null&&!scope.map(String).includes(site.id)))return {known:false};
    if(!licence)return {known:true,site:site.name,licence:null};
    const day=today(),active=(await people()).people.filter(p=>!p.gone&&p.siteId===site.id).length;
    return {known:true,site:site.name,today:day,active,licence,ended:Boolean(licence.validTo&&licence.validTo<day),
      over:Boolean(licence.workers>0&&active+1>licence.workers)};
  }

  return {
    complianceLicence,
    async compliance(profile,params){const view=views[params.get('view')||'overview'];if(!view)throw fail('Not found',404);return view(profile,params);},
    async complianceAction(profile,input){const action=actions[text(input?.action)];if(!action)throw fail('Choose what to do.');return action(profile,input);},
    complianceReminders,
  };
}

/** A task as the Compliance Master may change it. */
export function checkTask(input,task){
  const name=text(input.name??task.name),law=text(input.law??task.law),rateNote=text(input.rateNote??task.rateNote),prepares=text(input.prepares??task.prepares),
    checks=text(input.checks??task.checks),appliesTo=text(input.appliesTo??task.appliesTo),marchDue=text(input.marchDue??task.marchDue);
  if(name.length<3||!plain(name,120))throw fail('Name: 3 to 120 letters.');
  for(const [v,label] of [[law,'Law'],[rateNote,'Rate / limit'],[prepares,'Prepares'],[checks,'Checks'],[appliesTo,'Applies to']])if(!plain(v,200))throw fail(`${label}: at most 200 letters.`);
  let dueDay=task.dueDay,dues=task.dues;
  if(task.frequency==='monthly'){
    dueDay=Number(input.dueDay??task.dueDay);
    if(!Number.isInteger(dueDay)||dueDay<1||dueDay>31)throw fail('Due day: 1 to 31 (31 = the last day of the month).');
    if(marchDue&&!isMonthDay(marchDue))throw fail('March due: MM-DD, or blank.');
  }else{
    dues=(Array.isArray(input.dues)?input.dues:String(input.dues??task.dues.join(',')).split(',')).map(text).filter(Boolean);
    if(!dues.length||dues.some(d=>!isMonthDay(d)))throw fail('Due dates: MM-DD, separated by commas (for example 07-15, 01-15).');
  }
  const rates={};
  for(const k of ['employee','employer']){const v=input.rates?.[k];if(v===''||v==null)continue;const n=Number(v);
    if(!Number.isFinite(n)||n<0||n>100000)throw fail('Rates: rupees from 0.');rates[k]=n;}
  return {name,law,dueDay:task.frequency==='monthly'?dueDay:null,marchDue:task.frequency==='monthly'?marchDue:'',dues:task.frequency==='monthly'?[]:dues,rateNote,rates,
    confirm:Boolean(input.confirm??task.confirm),prepares,checks,appliesTo,active:Boolean(input.active??task.active)};
}

/* Dashboard (owner, 14 Dec 2026: "i want to devlope where i can bee able to see very much detailed information";
   shown a ten-tab preview he said "Build as shown"). This file only READS what HR Pulse already keeps and hands it to
   dashboard.mjs as small plain lines; nothing here decides a rule of attendance, leave or payroll, and nothing writes.
   Every read is one short statement (the API ends a statement at 5 seconds): the Employee Master register is read one
   site at a time, and a part that cannot be read is left out and said so on the page, never the whole page.
   What is read is kept for a few minutes for everybody (keeper below) and each login is then shown only its sites. */
import {numberSql,joinedData,joinedFrom,BANK_ACCOUNT_KEYS,SALARY_SCHEME_KEYS,JOINING_DATE_KEYS,registerJoiningDate} from './employee-master-register.mjs';
import {PERSON_FORM_FIELDS,skillOf,accommodationOf,localOf} from './person-form-fields.mjs';

export const istDay=ms=>new Date(ms+5.5*3600_000).toISOString().slice(0,10);
export const addDays=(day,count)=>new Date(Date.parse(day+'T00:00:00Z')+count*86_400_000).toISOString().slice(0,10);
export const monthOf=day=>String(day).slice(0,7);
export function nextMonth(month){const [year,index]=month.split('-').map(Number);return index===12?`${year+1}-01`:`${year}-${String(index+1).padStart(2,'0')}`;}
export function monthsBack(month,count){
  const months=[];let [year,index]=month.split('-').map(Number);
  for(let i=0;i<count;i++){months.unshift(`${year}-${String(index).padStart(2,'0')}`);index--;if(!index){index=12;year--;}}
  return months;
}
const MONTH_NAMES={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const two=value=>String(value).padStart(2,'0');
const realDay=(year,month,day)=>year>1900&&year<2100&&month>=1&&month<=12&&day>=1&&day<=31?`${year}-${two(month)}-${two(day)}`:'';
/** A date as the register and the joining form hold it (2026-12-14, 14-12-2026, 14/12/26, 14-Dec-2026, an Excel day
    number), as YYYY-MM-DD; '' when it cannot be read as a date. */
export function isoDate(value){
  const text=String(value??'').trim();if(!text)return '';
  let m=text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);if(m)return realDay(+m[1],+m[2],+m[3]);
  m=text.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if(m)return realDay(m[3].length===2?2000+Number(m[3])-(Number(m[3])>60?100:0):+m[3],+m[2],+m[1]);
  m=text.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2}|\d{4})$/);
  if(m&&MONTH_NAMES[m[2].toLowerCase()])return realDay(m[3].length===2?2000+Number(m[3])-(Number(m[3])>60?100:0):+m[3],MONTH_NAMES[m[2].toLowerCase()],+m[1]);
  if(/^\d{5}$/.test(text)&&+text>20000&&+text<80000)return new Date(Date.UTC(1899,11,30)+Number(text)*86_400_000).toISOString().slice(0,10);
  return '';
}
/** CMPL123 = CMLL123 = 0123 = 123, as the Employee Master reads a number. */
export const employeeNumber=value=>{
  const text=String(value??'').toUpperCase().replace(/[\s/-]/g,'');
  return /^(CMPL|CMLL)?[0-9]{1,9}$/.test(text)?text.replace(/^(CMPL|CMLL)/,'').replace(/^0+/,''):'';
};
const GONE=new Set(['LEFT','INACTIVE','RESIGNED','TERMINATED','RETIRED','DELETED']);
/** Drivers, Operators, Helpers or Other staff, from the words of the designation and category (there is no stored list). */
export function groupOf(person){
  const words=`${person.designation} ${person.category}`;
  return /driver/i.test(words)?'Drivers':/operator/i.test(words)?'Operators':/khalasi|cleaner|helper/i.test(words)?'Helpers':'Other staff';
}
/** A driving licence is asked of the people who drive or work a machine (License Compliance counts the same people). */
export const needsLicence=person=>person?.group==='Drivers'||person?.group==='Operators';
// The details of the employee form kept for "Still missing" (driver-master.mjs): [the person's detail, the form's box].
const FORM_DETAILS=[['father','fatherName'],['emergency','emergency'],['marital','marital'],['address','address'],['district','district'],['state','state'],['pin','pin'],
  ['nomineeRel','nomineeRelation'],['identMark','identMark'],['caste','caste'],['accommodation','accommodation'],['local','local']];
// The raw workbook columns of an imported line that hold these details, named as the Employee Master names them:
// upper case with spaces and punctuation taken out. A joining form holds the same details under its own labels.
const SOURCE_KEYS={uan:['UANNO','UAN','UANNUMBER'],esic:['ESICNO','ESICACCOUNTNO','ESINO','ESICNUMBER'],aadhaar:['AADHARNO','AADHAARNO','AADHARNUMBER','AADHAARNUMBER','AADHARCARDNO'],
  pan:['PANCARDNUMBER','PANNO','PAN','PANNUMBER','PANCARDNO','PANCRD'],dlNo:['DLNUMBER','DLNO','DRIVINGLICENCENO','LICENCENUMBER'],dlTill:['DLVALIDUPTO','LICENCEVALIDITY','DLVALIDITY'],
  vtcNo:['VTCNO','VTCERTIFICATENO','VTCNUMBER'],vtcTill:['VTCDATETO','VTCEXPREDDATE','VTCEXPIREDDATE','VTCVALIDUPTO'],medTill:['IMEEXPIREDDATE','IMEEXPREDDATE','MEDICALFITNESSVALIDUPTO'],
  dob:['DATEOFBIRTH','DOB'],nominee:['NOMINEENAME','NOMINEE'],ref:['REFERENCENAME','REFERENCEBY','REFERREDBY','REFERENCE'],refType:['REFERENCETYPE'],
  // Why the person left, for the Talent Pool's "Director needed" warning (talent-pool.mjs).
  exit:['REASONFORLEAVING','REASONOFLEAVING','REASONFOREXIT','EXITREASON','LEAVINGREASON'],
  // The mandatory boxes of the employee form (26 Dec 2026, person-form-fields.mjs), read where that form reads them.
  ...Object.fromEntries(FORM_DETAILS.map(([name,field])=>[name,PERSON_FORM_FIELDS[field].source])),
  residentRaw:['RESIDENT','RESIDENTTYPE','RESIDENTCATEGORY','CAMPLOCAL'],skillRaw:[],mobileRaw:PERSON_FORM_FIELDS.mobile.source};
const OFFICE_KEYS={uan:['UAN','UAN No.'],esic:['ESIC Account No'],aadhaar:['Aadhaar No. *'],pan:['PAN No.'],dlNo:['Driving Licence No.'],dlTill:['DL Valid Upto'],
  vtcNo:['VT Certificate No.'],vtcTill:['VTC Valid Upto'],medTill:['Medical Fitness Valid Upto'],dob:['Date of Birth'],nominee:['Family Member Name'],ref:['Reference Name'],refType:['Reference Type'],
  exit:['Reason for Exit','Exit Reason','Reason of Leaving'],
  ...Object.fromEntries(FORM_DETAILS.map(([name,field])=>[name,[...PERSON_FORM_FIELDS[field].office,...(PERSON_FORM_FIELDS[field].officeFirst?[PERSON_FORM_FIELDS[field].officeFirst]:[])]])),
  residentRaw:['Resident','Accommodation Category'],skillRaw:['Skill Level','Skill Category'],mobileRaw:[]};
OFFICE_KEYS.nominee=['Nominee Name','Family Member Name'];
/* Bank account, salary scheme and date of joining are read as the Employee Master reads them: from the line itself,
   and where it holds none, from the columns of the workbook it was imported with (owner, 14 Dec 2026: the Dashboard
   listed Gauri Pauni OB people as having no bank account while their Bank Details showed one). */
/* Bank name, IFSC and branch, as Bank Details reads them (employee-master-register.mjs bankField): only whether each is on
   record is kept, for Driver Master Details › Updated in software. */
const BANK_NAME_KEYS=['BANKNAME','NAMEOFBANK'],IFSC_KEYS=['IFSC','IFSCCODE'],BRANCH_KEYS=['BRANCH','BRANCHNAME','BANKBRANCH'];
const ALL_SOURCE_KEYS=[...new Set([...Object.values(SOURCE_KEYS).flat(),...BANK_NAME_KEYS,...IFSC_KEYS,...BRANCH_KEYS,...BANK_ACCOUNT_KEYS,...SALARY_SCHEME_KEYS,...JOINING_DATE_KEYS])];
const sourceKey=label=>String(label).toUpperCase().replace(/[^A-Z0-9]/g,'');
const text=value=>value===null||value===undefined?'':String(value).trim();
const first=(holder,keys)=>{for(const key of keys){const value=text(holder?.[key]);if(value)return value;}return '';};

/** Keeps one reading for everybody for a while. A reading that has gone old is still given at once while a new one
    is fetched behind it, so only the very first visitor waits. A failed reading is not kept. */
export function keeper(now){
  const kept=new Map();
  const keep=(key,ms,read)=>{
    const have=kept.get(key),fresh=have&&have.value!==undefined&&now()-have.at<ms;
    if(fresh)return Promise.resolve(have.value);
    if(have?.pending)return have.value!==undefined?Promise.resolve(have.value):have.pending;
    const pending=Promise.resolve().then(read).then(
      value=>{kept.set(key,{value,at:now()});return value;},
      error=>{kept.set(key,{value:have?.value,at:have?.at||0});throw error;});
    kept.set(key,{value:have?.value,at:have?.at||0,pending});
    if(have?.value!==undefined){pending.catch(()=>{});return Promise.resolve(have.value);}
    return pending;
  };
  /** Drops a kept reading, so the next one is read afresh (after the Employee Master was changed here). */
  keep.forget=key=>{kept.delete(key);};
  return keep;
}

const REGISTER_SQL=`SELECT r.id::text AS id,r.name,x.*,r.data->'sourceOverrides' AS overrides,
  (SELECT jsonb_object_agg(q.k,q.v) FROM (
     SELECT upper(translate(f->>0,' ./-_*()#:','')) AS k,max(f->>1) AS v
     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.data->'sources')='array' THEN r.data->'sources' ELSE '[]'::jsonb END) s,
          jsonb_array_elements(CASE WHEN jsonb_typeof(s->'fields')='array' THEN s->'fields' ELSE '[]'::jsonb END) f
     WHERE jsonb_typeof(f)='array' AND COALESCE(f->>1,'')<>'' GROUP BY 1) q WHERE q.k=ANY($2::text[])) AS src
  FROM hr_employee_master_register r,
   LATERAL jsonb_to_record(r.data) AS x("employeeId" text,status text,department text,designation text,category text,"joiningDate" text,
     "leavingDate" text,"workingHours" text,"salaryScheme" text,"salaryType" text,"accountNo" text,"reportingTo" text,contact text,"bankName" text,"ifscCode" text,branch text,accommodation text,"aFormNo" text)
  WHERE r.site_id=$1 AND hr_employee_register_visible(r.site_code,r.name,r.data)`;
const JOINED_SQL=`SELECT e.id::text AS id,s.id::text AS site_id,e.name,${numberSql('e.code')} AS number,${joinedData()} AS data ${joinedFrom}`;

/** Everybody on the Employee Master, one line a person, as that page lists them: the imported lines, and each
    employee who joined through HR Pulse (merged into the imported line that holds the same number at the same site;
    left out when another site's line already holds the number). */
export async function loadPeople(pool){
  const sites=(await pool.query("SELECT id::text AS id,code,name,COALESCE(data->>'siteType','') AS type,status FROM hr_records WHERE kind='sites' ORDER BY name")).rows;
  const joined=(await pool.query(JOINED_SQL)).rows;
  const people=[],numbers=new Set(),bySiteNumber=new Map();
  const details=(person,src,office,overrides)=>{
    for(const [field,keys] of Object.entries(SOURCE_KEYS)){
      const over=overrides&&typeof overrides==='object'?first(Object.fromEntries(Object.entries(overrides).map(([key,value])=>[sourceKey(key),value])),keys):'';
      person[field]=first(office,OFFICE_KEYS[field])||over||first(src,keys)||person[field]||'';
    }
    person.nominee=person.nominee.split('|')[0].trim();person.nomineeRel=person.nomineeRel.split('|')[0].trim();
    // A workbook writes its dates day first (09-12-2026); every date is kept one way so that days can be compared.
    for(const field of ['dlTill','vtcTill','medTill','dob'])person[field]=isoDate(person[field]);
  };
  for(const site of sites){
    const {rows}=await pool.query(REGISTER_SQL,[site.id,ALL_SOURCE_KEYS]);
    for(const row of rows){
      const number=employeeNumber(row.employeeId),src=row.src||{};
      const joining=registerJoiningDate({uploaded:text(row.joiningDate),overrides:row.overrides,written:JOINING_DATE_KEYS.map(key=>text(src[key])).filter(Boolean)}).date||isoDate(row.joiningDate);
      const person={id:row.id,joinedId:'',siteId:site.id,site:site.name,source:'register',code:text(row.employeeId),number,name:text(row.name),
        gone:GONE.has(text(row.status).toUpperCase()),department:text(row.department),designation:text(row.designation),category:text(row.category),
        joined:joining,left:isoDate(row.leavingDate),hours:text(row.workingHours),scheme:text(row.salaryScheme)||text(row.salaryType)||first(src,SALARY_SCHEME_KEYS),bank:Boolean(text(row.accountNo)||first(src,BANK_ACCOUNT_KEYS)),accountNo:text(row.accountNo)||first(src,BANK_ACCOUNT_KEYS),
        bankName:Boolean(text(row.bankName)||first(src,BANK_NAME_KEYS)),ifsc:Boolean(text(row.ifscCode)||first(src,IFSC_KEYS)),branch:Boolean(text(row.branch)||first(src,BRANCH_KEYS)),
        manager:text(row.reportingTo),mobile:text(row.contact),lineCategory:text(row.category),lineStay:text(row.accommodation),aForm:text(row.aFormNo)};
      details(person,row.src||{},null,row.overrides);
      people.push(person);
      if(number){numbers.add(number);if(!bySiteNumber.has(site.id+'|'+number))bySiteNumber.set(site.id+'|'+number,person);}
    }
  }
  const seen=new Set();
  for(const row of joined.sort((a,b)=>a.id<b.id?-1:1)){
    const number=text(row.number);if(!number)continue;
    const key=(row.site_id||'')+'|'+number;if(seen.has(key))continue;seen.add(key);
    const data=row.data||{},office=data.officeData&&typeof data.officeData==='object'?data.officeData:{};
    const line=bySiteNumber.get(key);
    if(!line&&numbers.has(number))continue;
    const site=sites.find(one=>one.id===row.site_id);
    const person=line||{id:row.id,siteId:row.site_id||'',site:site?.name||'Unassigned',source:'joining',number,bank:false};
    Object.assign(person,{joinedId:row.id,code:text(data.employeeId)||person.code,name:text(data.name)||text(row.name)||person.name,gone:text(data.status)==='LEFT',
      department:text(data.department),designation:text(data.designation),category:text(data.category),joined:isoDate(data.joiningDate)||person.joined||'',left:isoDate(data.leavingDate),
      // A joining form with no bank account or scheme of its own keeps what the imported line it is merged into holds.
      hours:text(data.workingHours),scheme:text(data.salaryScheme)||person.scheme||'',bank:Boolean(text(data.accountNo))||Boolean(person.bank),accountNo:text(data.accountNo)||person.accountNo||'',manager:text(data.reportingTo),mobile:text(data.contact),aForm:text(data.aFormNo)||person.aForm||''});
    details(person,{},office,null);
    if(!line)people.push(person);
  }
  for(const person of people){
    person.group=groupOf(person);
    // As the employee form reads them: the skill of the four (an Excel line's Category, a joining form's Skill Level or HPC rate),
    // where the person stays and whether local (their own columns, else the Resident column), the mobile of the workbook.
    person.skill=skillOf(person.skillRaw)||skillOf(person.lineCategory);
    person.accommodation=accommodationOf(person.accommodation)||person.accommodation||accommodationOf(person.residentRaw)||accommodationOf(person.lineStay);
    person.local=localOf(person.local)||person.local||localOf(person.residentRaw);
    person.mobile=person.mobile||person.mobileRaw;
  }
  return {sites,people,byId:new Map(people.flatMap(person=>[[person.id,person],...(person.joinedId?[[person.joinedId,person]]:[])]))};
}

/** One person's licence from the records themselves, by the same order as loadPeople (the joining form, an Edit of the
    line, the workbook): {dlNo, dlTill, gone}. Update licence asks it afresh, because loadPeople's answer is kept minutes. */
export function licenceOnRecord(line,form){
  const data=line?.data||{},office=form?.data?.officeData&&typeof form.data.officeData==='object'?form.data.officeData:{},src={};
  for(const sheet of Array.isArray(data.sources)?data.sources:[])for(const pair of Array.isArray(sheet?.fields)?sheet.fields:[]){
    if(!Array.isArray(pair))continue;
    const key=sourceKey(pair[0]),value=text(pair[1]);if(value&&!(src[key]>=value))src[key]=value;
  }
  const over=data.sourceOverrides&&typeof data.sourceOverrides==='object'?Object.fromEntries(Object.entries(data.sourceOverrides).map(([key,value])=>[sourceKey(key),value])):{};
  const read=field=>first(office,OFFICE_KEYS[field])||first(over,SOURCE_KEYS[field])||first(src,SOURCE_KEYS[field]);
  return {dlNo:read('dlNo'),dlTill:isoDate(read('dlTill')),gone:form?form.status==='INACTIVE':GONE.has(text(data.status).toUpperCase())};
}

/* The reads below each stand alone: one that fails (a table not made yet, a slow statement) gives null for its own
   part and the reason is logged; the page says that part could not be read. */
export function reader(pool,log=console.error){
  // One statement at a time: the API has five database connections for everybody, and the dashboard must not take them all.
  let turn=Promise.resolve();
  return (name,sql,params=[])=>{
    const mine=turn.then(async()=>{
      try{return (await pool.query(sql,params)).rows;}
      catch(error){log('Dashboard read failed: '+name+': '+(error?.message||error));return null;}
    });
    turn=mine;
    return mine;
  };
}

const requestSql=(columns,dated)=>`SELECT r.id::text AS id,r.code,r.status,r.created_at,r.updated_at,x.* FROM hr_records r,
  LATERAL jsonb_to_record(r.data) AS x(${columns},"__importDraft" text)
  WHERE r.kind=$1 AND r.status<>'DRAFT' AND COALESCE(x."__importDraft",'')<>'true' AND (r.status='PENDING' OR ${dated}>=$2)`;

/** Leave, out duty and gate pass requests that are waiting or touch a date from `from` on; the leave types; every
    approval that is waiting, with its step and its approvers; and the approvals decided from `from` on. */
export async function loadRequests(pool,from,log){
  const read=reader(pool,log);
  const [leave,od,gate,types,waiting,decided,compOff]=await Promise.all([
    read('leave',requestSql('"employeeId" text,"employeeName" text,"siteId" text,"fromDate" text,"toDate" text,days text,"leaveTypeId" text',`COALESCE(NULLIF(x."toDate",''),x."fromDate",'')`),['leaveRequests',from]),
    read('out duty',requestSql('"employeeId" text,"employeeName" text,"empCode" text,"siteId" text,"outDutyDate" text,"toDate" text,"dutyType" text',`COALESCE(NULLIF(x."toDate",''),x."outDutyDate",'')`),['outDutyRequests',from]),
    read('gate pass',requestSql('"employeeId" text,"employeeName" text,"siteId" text,"passDate" text,"passType" text,"outTime" text,"returnTime" text',`COALESCE(x."passDate",'')`),['gatePasses',from]),
    read('leave types',"SELECT id::text AS id,code,name,COALESCE(data->>'isPaid','') AS paid FROM hr_records WHERE kind='leaveTypes'"),
    read('approvals waiting',`SELECT a.id::text AS id,r.id::text AS record_id,r.kind,r.code,r.name,r.data->>'employeeId' AS employee_id,r.data->>'siteId' AS site_id,
       r.data->>'employeeName' AS employee_name,a.stage,a.approval_steps->a.stage->>'label' AS step,a.approval_steps->a.stage->'approvers' AS approvers,
       a.requested_by,a.created_at FROM hr_approvals a JOIN hr_records r ON r.id=a.record_id WHERE a.state='PENDING'`),
    read('approvals decided',`SELECT r.id::text AS record_id,r.code,r.name,r.data->>'employeeName' AS employee_name,r.kind,a.state,r.data->>'employeeId' AS employee_id,r.data->>'siteId' AS site_id,a.created_at,a.updated_at
       FROM hr_approvals a JOIN hr_records r ON r.id=a.record_id WHERE a.state IN ('APPROVED','REJECTED') AND a.updated_at>=$1::date`,[from]),
    read('comp off',`SELECT id::text AS id,site_id::text AS site_id,site,employee_code,name,status,to_char(worked_day,'YYYY-MM-DD') AS worked,
       to_char(off_day,'YYYY-MM-DD') AS off,part::float AS part,requested_at FROM hr_comp_offs WHERE status='PENDING' OR requested_at>=$1::date OR off_day>=$1::date`,[from]),
  ]);
  return {leave,od,gate,types,waiting,decided,compOff};
}

/* HR Analytics' Kind of work filter (owner, 15 Dec 2026): a locked biometric day names the designation only, so a
   person there is a driver or operator when it says so, as hr-analytics.mjs has counted them since it was made. */
export const KIND_SQL=`CASE WHEN designation ~* '(driver|operator)' THEN 'driving' ELSE 'others' END`;

/** Biometric attendance as HR Pulse holds it: the machines and their last imported file, the days locked and their
    final marks for the month, how many people punched on each of the last 14 days, and the rectification work. */
export async function loadAttendance(pool,{month,today},log){
  const read=reader(pool,log),from=month+'-01',until=nextMonth(month)+'-01',since=addDays(today,-13);
  const [machines,locks,finals,finalDays,punched,edits,editWaiting,corrections,exceptions,deputations,tripDays]=await Promise.all([
    read('machines',`SELECT d.machine_key,d.site_id::text AS site_id,d.machine_no,d.name,d.location,d.active,i.file_name,i.imported_by,i.imported_at
       FROM hr_dat_machines d LEFT JOIN LATERAL (SELECT file_name,imported_by,imported_at FROM hr_dat_imports WHERE machine_key=d.machine_key ORDER BY imported_at DESC LIMIT 1) i ON true
       WHERE d.deleted_at IS NULL ORDER BY d.machine_no`),
    read('days locked',`SELECT site_id::text AS site_id,count(*)::int AS n,to_char(max(day),'YYYY-MM-DD') AS last FROM hr_dat_locks WHERE day>=$1::date AND day<$2::date GROUP BY 1`,[from,until]),
    read('final marks',`SELECT site_id::text AS site_id,status,${KIND_SQL} AS kind,count(*)::int AS n FROM hr_dat_final WHERE day>=$1::date AND day<$2::date GROUP BY 1,2,3`,[from,until]),
    read('final marks by day',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM-DD') AS day,${KIND_SQL} AS kind,count(*) FILTER (WHERE status IN ('P','P*'))::int AS present,count(*)::int AS n
       FROM hr_dat_final WHERE day>=$1::date AND day<$2::date GROUP BY 1,2,3`,[from,until]),
    read('punches',`SELECT m.site_id::text AS site_id,to_char(p.punched_at,'YYYY-MM-DD') AS day,count(DISTINCT p.biometric_id)::int AS n
       FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial WHERE p.punched_at>=$1::date GROUP BY 1,2`,[since]),
    read('rectification',`SELECT site_id::text AS site_id,status,action,count(*)::int AS n FROM hr_dat_edit_requests WHERE requested_at>=$1::date AND requested_at<$2::date GROUP BY 1,2,3`,[from,until]),
    read('rectification waiting',`SELECT id::text AS id,site_id::text AS site_id,action,requested_name,requested_at,to_char(from_day,'YYYY-MM-DD') AS from_day,to_char(to_day,'YYYY-MM-DD') AS to_day
       FROM hr_dat_edit_requests WHERE status='PENDING' ORDER BY requested_at LIMIT 200`),
    read('corrections',`SELECT site_id::text AS site_id,count(*)::int AS n FROM hr_dat_corrections WHERE day>=$1::date AND day<$2::date GROUP BY 1`,[from,until]),
    read('exceptions',`SELECT site_id::text AS site_id,count(*)::int AS n FROM hr_biometric_exceptions WHERE removed_at IS NULL AND (to_date IS NULL OR to_date>=$1::date) GROUP BY 1`,[today]),
    read('deputations',`SELECT id::text AS id,employee_code,name,home_site_id::text AS home_site_id,work_site_id::text AS work_site_id,to_char(from_date,'YYYY-MM-DD') AS from_date,
       to_char(to_date,'YYYY-MM-DD') AS to_date,reason FROM hr_dat_deputations WHERE status='ACTIVE' AND (to_date IS NULL OR to_date>=$1::date) ORDER BY from_date DESC LIMIT 300`,[today]),
    read('trip card days',`SELECT site,count(*)::int AS n,max(saved_at) AS saved_at FROM hr_trip_card_days WHERE day>=$1::date AND day<$2::date GROUP BY 1`,[from,until]),
  ]);
  return {machines,locks,finals,finalDays,punched,edits,editWaiting,corrections,exceptions,deputations,tripDays,since};
}

/** Biometric status (biometric-status.mjs, owner 21 Dec 2026): the month's .DAT files, manual sheets, P* changes, changes
    waiting for an OTP and locks, as site and day lines. The punches themselves are never read for it. */
export async function loadBiometricStatus(pool,{month},log){
  const read=reader(pool,log),from=month+'-01',until=nextMonth(month)+'-01';
  const [files,manual,changed,waiting,locks]=await Promise.all([
    read('dat files of the month',`SELECT machine_key,site_id::text AS site_id,file_name,file_lines,added,to_char(from_day,'YYYY-MM-DD') AS from_day,to_char(to_day,'YYYY-MM-DD') AS to_day,imported_by,imported_at
       FROM hr_dat_imports WHERE from_day<$2::date AND to_day>=$1::date ORDER BY imported_at LIMIT 20000`,[from,until]),
    read('manual sheets of the month',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM-DD') AS day,count(*)::int AS n,max(uploaded_by) AS by,max(uploaded_at) AS at,max(file_name) AS file
       FROM hr_dat_manual WHERE day>=$1::date AND day<$2::date GROUP BY 1,2`,[from,until]),
    read('p* changes of the month',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM-DD') AS day,count(*)::int AS n,max(edited_by) AS by,max(edited_at) AS at
       FROM hr_dat_corrections WHERE day>=$1::date AND day<$2::date GROUP BY 1,2`,[from,until]),
    read('changes waiting for an otp',`SELECT r.site_id::text AS site_id,c->>'date' AS day,count(*)::int AS n,max(COALESCE(NULLIF(r.requested_name,''),r.requested_by)) AS by
       FROM hr_dat_edit_requests r,jsonb_array_elements(CASE WHEN jsonb_typeof(r.changes)='array' THEN r.changes ELSE '[]'::jsonb END) c
       WHERE r.status='PENDING' AND r.action='CHANGES' AND r.expires_at>now() AND r.to_day>=$1::date AND r.from_day<$2::date GROUP BY 1,2`,[from,until]),
    read('locks of the month',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM-DD') AS day,locked_by,locked_at FROM hr_dat_locks WHERE day>=$1::date AND day<$2::date`,[from,until]),
  ]);
  return {files,manual,changed,waiting,locks};
}

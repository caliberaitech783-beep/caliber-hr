// What Pulse-II (pulse-ll.cmll.in) copies from HR (owner, 23 Nov 2026): the Employee Master, what changed in it,
// and the approved employee transfers. Read only. Pulse-II is not a Pulse user, so it signs in with its own key
// (MIS_SYNC_KEY, the same value as Pulse-II's HR_SYNC_KEY, at least 32 characters) in the X-MIS-Sync-Key header.
//
// Employee Master is the all-sites register (the "ALL SITES MASTER" workbook HR imported) together with the
// employees who joined through HR. One line per employee number (CMPL123 = CMLL123 = 123): where both hold the
// number and it is the same person, the joined employee wins, because a transfer approved in HR moves that record
// (employee-transfer-flow.mjs). A joining form that holds another person's number is sent beside the register line:
// Pulse-II then sees the number on two lines and changes nobody until HR corrects it.
//
// HR Pulse is the final authority for Employee Master, and Pulse-II copies every change within a minute:
// /employee-changes?after=N gives the numbers that changed after N (employee-changes-schema.sql writes the list)
// with every line each of those people has now. No line left for a number means the person was removed.
import {trialSite} from './trial-access.mjs';
import {keyMatches} from './attendance.mjs';
import {isEmployeeEntry} from './employee-master-register.mjs';
import {employeeNumber,samePerson} from './employee-number.mjs';
import {workingHoursNumber} from './working-hours.mjs';
import {SITE_NAMES,hrSiteCode} from './mis-site-move.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>value===null||value===undefined?'':String(value).trim();
export {employeeNumber};
// A trial form number as a number Pulse-II can count by: TF/2026-27/014 is 926000014. Nine digits, so it is never an
// employee number (those have five). Pulse-II and hr_trial_key (employee-changes-schema.sql) read it the same way.
export const trialKey=value=>{const m=/^TF\/\d\d(\d\d)-\d\d\/(\d{1,6})$/i.exec(text(value));return m?'9'+m[1]+String(Number(m[2])).padStart(6,'0'):'';};
const feedNumber=value=>employeeNumber(value)||trialKey(value);

const REGISTER_COLUMNS=`data->>'employeeId' AS "employeeId",name,site_name AS site,split_part(site_code,'-',1) AS region,
 data->>'department' AS department,data->>'designation' AS designation,data->>'category' AS category,data->>'status' AS status,
 data->>'reportingTo' AS "reportingTo",data->>'contact' AS contact,data->>'leavingDate' AS "leavingDate",data->>'workingHours' AS "workingHours"`;
// A transfer sets designationTitle, so it comes before the designation picked at joining.
const JOINED_COLUMNS=`e.code AS "employeeId",e.name,s.name AS site,
 CASE WHEN COALESCE(e.data->>'siteId','')='' AND COALESCE(e.data->>'lastTransferId','')=''
   AND COALESCE(e.data->>'lastTransferDate','')='' AND NOT (e.data ? 'transferredFromSiteId')
   THEN COALESCE(NULLIF(e.data->'officeData'->>'Site *',''),e.data->'officeData'->>'Site') END AS "joiningSite",
 COALESCE(s.code,'') AS "siteCode",split_part(COALESCE(s.code,''),'-',1) AS region,
 COALESCE(dep.name,e.data->'officeData'->>'Department *',e.data->'officeData'->>'Department','') AS department,
 COALESCE(NULLIF(e.data->>'designationTitle',''),des.name,e.data->'officeData'->>'Designation *','') AS designation,
 COALESCE(NULLIF(e.data->'officeData'->>'Employee Category',''),e.data->>'category','') AS category,
 CASE WHEN e.status='INACTIVE' THEN 'LEFT' ELSE '' END AS status,
 COALESCE(NULLIF(e.data->>'reportingManagerName',''),e.data->'officeData'->>'Reporting To','') AS "reportingTo",
 COALESCE(e.data->'officeData'->>'Mobile *',e.data->'officeData'->>'Mobile','') AS contact,
 COALESCE(e.data->>'leavingDate','') AS "leavingDate",
 COALESCE(e.data->'officeData'->>'Working Hours *','') AS "workingHours",
 -- The trial form number this person was on cards with, so Pulse-II can move that work to the Employee ID.
 (SELECT j.name FROM hr_records j JOIN hr_records t ON t.kind='trialForms' AND t.code=j.name
   WHERE j.kind='trialJoinings' AND j.data->>'employeeId'=e.id::text AND COALESCE(t.data->>'employeeCode','')='' LIMIT 1) AS "trialId"`;
const JOINED_FROM=`FROM hr_records e
 LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
 LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=e.data->>'departmentId'
 LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
 WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')`;
export const REGISTER_SQL=`SELECT ${REGISTER_COLUMNS} FROM hr_employee_master_register WHERE ${isEmployeeEntry} ORDER BY site_code,lower(name),id`;
export const JOINED_SQL=`SELECT ${JOINED_COLUMNS} ${JOINED_FROM} ORDER BY e.code`;
// The same two reads for some people only. hr_employee_number is the database's reading of a number (employee-changes-schema.sql).
export const REGISTER_FOR_SQL=`SELECT ${REGISTER_COLUMNS} FROM hr_employee_master_register WHERE ${isEmployeeEntry} AND hr_employee_number(data->>'employeeId')=ANY($1::text[]) ORDER BY site_code,lower(name),id`;
export const JOINED_FOR_SQL=`SELECT ${JOINED_COLUMNS} ${JOINED_FROM} AND hr_employee_number(e.code)=ANY($1::text[]) ORDER BY e.code`;
// A candidate the Driver Trainer passed (owner, 12 Dec 2026): sent under the trial form number (a form given an
// Employee ID before that keeps it) with status TRIAL, so Pulse-II can put them on a card with a TRIAL mark and hold
// their salary. After the Directors approve (stage CLEARED) the status is blank; rejected, they are no longer sent.
// Once Site HR saves the joining form the person is sent as an employee, with trialId naming the form number. Only a
// Pulse-II that asks (trials=tf) gets trial lines: an older one could not read a form number.
const TRIAL_COLUMNS=`COALESCE(NULLIF(t.data->>'employeeCode',''),t.code) AS "employeeId",t.name,COALESCE(s.name,'') AS site,t.data->>'site' AS "trialSiteName",t.data->>'siteCode' AS "siteCode",
 COALESCE(NULLIF(t.data->'fields'->>'If PASS – recommended for',''),NULLIF(t.data->'fields'->>'Post applied for',''),t.data->>'department','') AS post,
 COALESCE(t.data->>'stage','') AS stage,COALESCE(t.data->'fields'->>'Mobile no.','') AS contact`;
const TRIAL_FROM=`FROM hr_records t LEFT JOIN hr_records s ON s.kind='sites' AND s.code=t.data->>'siteCode'
 WHERE t.kind='trialForms' AND t.status='ACTIVE' AND t.data->'fields'->>'Result'='PASS' AND NOT EXISTS(SELECT 1 FROM hr_records j WHERE j.kind='trialJoinings' AND j.name=t.code)`;
export const TRIAL_SQL=`SELECT ${TRIAL_COLUMNS} ${TRIAL_FROM} ORDER BY t.updated_at DESC`;
export const TRIAL_FOR_SQL=`SELECT ${TRIAL_COLUMNS} ${TRIAL_FROM} AND COALESCE(NULLIF(hr_employee_number(t.data->>'employeeCode'),''),hr_trial_key(t.code))=ANY($1::text[]) ORDER BY t.updated_at DESC`;
// Legacy passed forms predate siteCode. Use only names recognized by the trial workflow.
const trialLine=row=>{const code=text(row.siteCode)||trialSite(row.trialSiteName)?.code||'';
 return line({...row,region:code.split('-')[0],site:SITE_NAMES[code]||text(row.site),department:row.post,designation:row.post,category:'',status:row.stage==='CLEARED'?'':'TRIAL'},'HR trial');};
export const CHANGE_BATCH=5000;
export const CHANGES_SQL=`SELECT seq::text AS seq,old_number,new_number FROM hr_employee_changes WHERE seq>$1::bigint ORDER BY seq LIMIT ${CHANGE_BATCH}`;
// A change made in a transaction that is still open is not visible yet although later numbers already are. So the
// people changed in the last ten minutes are given again, whatever N says. Pulse-II reads a person's lines as they
// are now, so reading one twice changes nothing. After a large import (more people than RECENT_LIMIT) this second
// look is left out; the nightly match of both lists covers it.
export const CHANGE_AGAIN_MINUTES=10;
export const RECENT_LIMIT=2000;
export const RECENT_SQL=`SELECT DISTINCT number FROM (
  SELECT old_number AS number FROM hr_employee_changes WHERE seq<=$1::bigint AND at>now()-interval '${CHANGE_AGAIN_MINUTES} minutes'
  UNION ALL SELECT new_number FROM hr_employee_changes WHERE seq<=$1::bigint AND at>now()-interval '${CHANGE_AGAIN_MINUTES} minutes'
 ) recent WHERE number<>'' LIMIT ${RECENT_LIMIT+1}`;
export const TRANSFERS_SQL=`SELECT t.id,t.code,t.data->>'transferDate' AS "transferDate",COALESCE(e.code,t.data->>'empCode') AS "employeeId",COALESCE(e.name,t.data->>'employeeName') AS name,
 fs.name AS "fromSite",ts.name AS "toSite",t.data->>'fromDesignation' AS "fromDesignation",t.data->>'toDesignation' AS "toDesignation",
 t.updated_at AS "approvedAt"
 FROM hr_records t
 LEFT JOIN hr_records e ON e.kind='employees' AND e.id::text=t.data->>'employeeId'
 LEFT JOIN hr_records fs ON fs.kind='sites' AND fs.id::text=t.data->>'fromSiteId'
 LEFT JOIN hr_records ts ON ts.kind='sites' AND ts.id::text=t.data->>'toSiteId'
 WHERE t.kind='employeeTransfers' AND t.status='APPROVED' ORDER BY t.updated_at,t.code`;

const line=(row,source)=>({employeeId:text(row.employeeId),name:text(row.name),region:text(row.region),site:text(row.site),
 department:text(row.department),designation:text(row.designation),category:text(row.category),status:text(row.status).toUpperCase(),
 reportingTo:text(row.reportingTo),contact:text(row.contact),leavingDate:text(row.leavingDate).slice(0,10),
 // Working Hours of Job & Posting Details (owner, 28 Nov 2026): 8, 9, 10 or 12, null while HR has not set it.
 workingHours:workingHoursNumber(row.workingHours),source,...(text(row.trialId)?{trialId:text(row.trialId)}:{})});

// The register's lines, with the line of every number that the same person also holds as a joined employee replaced
// by that employee. A joining form on somebody else's number stays beside the register line (two lines, one number).
// A trial line is added only for a number neither of the two holds: the register or the joining form always wins.
/* A joined employee's mine under the name every Employee Master line of it carries (owner, 18 Dec 2026, CMLL22675 on an
   ELB card of Gauri Pauni OB 2nd: "This is Shubham Kumar … Gauri Pauni OC. This number is not at gauri pauni ob 2nd").
   The joining form was sent with Site Master's own name ("Gauri Pauni OC"), which Pulse-II reads as another site than
   the "Gauri Pauni OB 2nd" of the Excel lines and the trial lines. An office or any other site keeps its own name. */
export function joinedSite(row){
 const code=text(row.siteCode).toUpperCase(),mine=SITE_NAMES[code]?code:hrSiteCode(row.site)||hrSiteCode(code);
 if(!code&&!text(row.site))return SITE_NAMES[trialSite(row.joiningSite)?.code]||'';
 return mine?SITE_NAMES[mine]:text(row.site);
}
export function mergeEmployees(register,joined,trials=[]){
 const live=new Map();
 for(const row of joined){const number=employeeNumber(row.employeeId);if(number&&!live.has(number))live.set(number,line({...row,site:joinedSite(row)},'HR joining'));}
 const used=new Set(),clashing=new Set(),employees=[];let replaced=0;
 for(const row of register){
  const number=employeeNumber(row.employeeId),form=number&&live.get(number);
  if(form&&samePerson(form.name,row.name)){if(!used.has(number)){used.add(number);employees.push(form);}replaced++;continue;}
  if(form)clashing.add(number);
  employees.push(line(row,'HR register'));
 }
 for(const [number,row] of live)if(!used.has(number))employees.push(row);
 const held=new Set(employees.map(row=>employeeNumber(row.employeeId)));
 for(const row of trials){const number=feedNumber(row.employeeId);if(number&&!held.has(number)){held.add(number);employees.push(trialLine(row));}}
 return {employees,counts:{register:register.length,joined:joined.length,replaced,clashes:clashing.size,lines:employees.length}};
}

// Who changed after `after`: the numbers, the highest change number read, and every line those people have now.
export async function employeeChanges(pool,after,{trials=false}={}){
 const from=/^\d{1,18}$/.test(text(after))?text(after):'0';
 let rows;
 try{rows=(await pool.query(CHANGES_SQL,[from])).rows;}
 // The change list is made at start-up; until it exists Pulse-II is told so and reads the whole list instead.
 catch(error){if(error?.code==='42P01'||error?.code==='42883')return {ready:false,after:from,latest:from,more:false,numbers:[],employees:[]};throw error;}
 const more=rows.length===CHANGE_BATCH;
 const latest=rows.reduce((highest,row)=>BigInt(row.seq)>BigInt(highest)?String(row.seq):highest,from);
 const changed=new Set(rows.flatMap(row=>[text(row.old_number),text(row.new_number)]).filter(Boolean));
 if(!more){
  const recent=(await pool.query(RECENT_SQL,[from])).rows.map(row=>text(row.number)).filter(Boolean);
  if(recent.length<=RECENT_LIMIT)for(const number of recent)changed.add(number);
 }
 const numbers=[...changed];
 if(!numbers.length)return {ready:true,after:from,latest,more,numbers,employees:[]};
 const [register,joined,trial]=await Promise.all([pool.query(REGISTER_FOR_SQL,[numbers]),pool.query(JOINED_FOR_SQL,[numbers]),
  trials?pool.query(TRIAL_FOR_SQL,[numbers]):{rows:[]}]);
 return {ready:true,after:from,latest,more,numbers,...mergeEmployees(register.rows,joined.rows,trial.rows)};
}

export function createMisEmployeeSync(pool,{syncKey=process.env.MIS_SYNC_KEY}={}){
 return {
  async misEmployeeSync(key,what,{after,trials}={}){
   const withTrials=trials==='tf';
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const at=new Date().toISOString();
   if(what==='employees'){
    const [register,joined,trial]=await Promise.all([pool.query(REGISTER_SQL),pool.query(JOINED_SQL),withTrials?pool.query(TRIAL_SQL):{rows:[]}]);
    return {generatedAt:at,...mergeEmployees(register.rows,joined.rows,trial.rows)};
   }
   if(what==='employee-changes')return {generatedAt:at,...await employeeChanges(pool,after,{trials:withTrials})};
   if(what==='transfers'){
    const {rows}=await pool.query(TRANSFERS_SQL);
    return {generatedAt:at,transfers:rows.map(row=>({id:String(row.id),code:text(row.code),transferDate:text(row.transferDate).slice(0,10),employeeId:text(row.employeeId),name:text(row.name),
     fromSite:text(row.fromSite),toSite:text(row.toSite),fromDesignation:text(row.fromDesignation),toDesignation:text(row.toDesignation),
     approvedAt:row.approvedAt instanceof Date?row.approvedAt.toISOString():text(row.approvedAt)}))};
   }
   fail('Not found',404);
  }
 };
}

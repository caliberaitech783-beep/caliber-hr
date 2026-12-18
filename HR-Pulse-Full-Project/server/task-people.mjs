// Task Management › the people of each location (owner, 18 Dec 2026, "Yes, build it" after
// docs/Task-Management-Final-Preview.html: "still i am unable to get the proper task assigned and location wise user
// unable to see"). Give to listed only the logins that had signed in to HR Pulse; now it lists every active person of
// the location in Employee Master (question 1), read here, never copied:
//   - the imported Employee Master lines of each site (hr_employee_register_visible, as the Employee Master page);
//   - each employee who joined through HR Pulse (Active, Approved or Inactive): over the imported line of the same
//     number at the same site, else on its own when no other site's line holds the number (as the Dashboard's
//     loadPeople does);
//   - a person who has left (LEFT, Exited, Terminated, Absconded, Inactive, Resigned) is not read.
// Each person is 'emp:<number>' (CMPL123 = CMLL123 = 123), the key C-Directory's lines carry too, so one person found
// in both is one person (question 5). Their Reporting To gives an HOD team where C-Directory has nobody (question 4,
// task-directory.mjs buildOrg). Kept 5 minutes for everybody; one site is read at a time (the pool has 5 connections);
// a failed read keeps the last good one up to 30 minutes, else no person of Employee Master is offered and the page
// says why. Contact numbers, Aadhaar, bank and salary are never read here.
import {employeeNumber} from './employee-number.mjs';
import {joinedData,joinedFrom,numberSql} from './employee-master-register.mjs';
import {nameKey} from './task-directory.mjs';

export const PEOPLE_KEEP_MS=5*60_000;
const STALE_MS=30*60_000;
const text=value=>value===null||value===undefined?'':String(value).trim();
export const LEFT_STATUS=/^(LEFT|EXITED|TERMINATED|ABSCONDED|INACTIVE|RESIGNED)\b/i;

const SITES_SQL="SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' ORDER BY name";
const REGISTER_SQL=`SELECT r.name,r.data->>'employeeId' AS "employeeId",r.data->>'designation' AS designation,r.data->>'department' AS department,
  r.data->>'category' AS category,r.data->>'reportingTo' AS "reportingTo",r.data->>'email' AS email,r.data->>'status' AS status
 FROM hr_employee_master_register r WHERE r.site_id=$1 AND hr_employee_register_visible(r.site_code,r.name,r.data)`;
const JOINED_SQL=`SELECT e.id::text AS id,s.id::text AS site_id,${numberSql('e.code')} AS number,
  (${joinedData()})-'officeData' AS data ${joinedFrom} ORDER BY e.id`;

/** One person of Employee Master as Task Management shows them. */
export function personLine(row,site){
 const employeeId=text(row.employeeId),name=text(row.name),number=employeeNumber(employeeId);
 if(!name||LEFT_STATUS.test(text(row.status)))return null;
 return {key:'emp:'+(number||nameKey(name).toLowerCase().replace(/ /g,'_')),number,employeeId,name,
  designation:text(row.designation),department:text(row.department),category:text(row.category),reportingTo:text(row.reportingTo),
  email:text(row.email).toLowerCase(),siteId:site.id,site:site.name,siteCode:text(site.code).toUpperCase()};
}
/** The imported lines and the joined employees as one list, one line a person (see the top). */
export function mergePeople(sites,registerBySite,joined){
 const people=[],bySiteNumber=new Map(),numbers=new Set();
 for(const site of sites)for(const row of registerBySite.get(site.id)||[]){
  const number=employeeNumber(row.employeeId);
  if(number){numbers.add(number);if(bySiteNumber.has(site.id+'|'+number))continue;}
  const person=personLine(row,site);
  if(number)bySiteNumber.set(site.id+'|'+number,person||'left');
  if(person)people.push(person);
 }
 const seen=new Set();
 for(const row of joined){
  const number=text(row.number);if(!number)continue;
  const at=(row.site_id||'')+'|'+number;if(seen.has(at))continue;seen.add(at);
  const site=sites.find(s=>s.id===row.site_id);if(!site)continue;
  const line=bySiteNumber.get(at);
  if(!line&&numbers.has(number))continue;
  const data=row.data||{};
  const fresh=personLine({...data,employeeId:text(data.employeeId)||number},site);
  if(line&&line!=='left'){
   const index=people.indexOf(line);
   // The joining form's filled details over the imported line (a blank never hides a value), as Employee Master lists it.
   if(!fresh){people.splice(index,1);continue;}
   for(const field of ['name','designation','department','category','reportingTo','email'])if(fresh[field])line[field]=fresh[field];
   line.employeeId=fresh.employeeId||line.employeeId;
  }else if(fresh)people.push(fresh);
 }
 return people;
}

/** read(): {people, bySite: Map(siteId → people), byKey, at, error}. Never fails. */
export function createTaskPeopleReader(pool,{now=Date.now,log=console.error}={}){
 let kept=null,asking=null;
 async function fresh(){
  const sites=(await pool.query(SITES_SQL)).rows,register=new Map();
  for(const site of sites)register.set(site.id,(await pool.query(REGISTER_SQL,[site.id])).rows);
  const joined=(await pool.query(JOINED_SQL)).rows;
  const people=mergePeople(sites,register,joined),bySite=new Map(),byKey=new Map();
  for(const p of people){bySite.set(p.siteId,[...(bySite.get(p.siteId)||[]),p]);if(!byKey.has(p.key))byKey.set(p.key,p);}
  for(const list of bySite.values())list.sort((a,b)=>a.department.localeCompare(b.department)||a.name.localeCompare(b.name));
  return {people,bySite,byKey,at:now(),error:''};
 }
 return async function read(){
  if(kept&&now()-kept.at<PEOPLE_KEEP_MS)return kept;
  if(!asking)asking=fresh().finally(()=>{asking=null;});
  try{kept=await asking;return kept;}
  catch(error){
   log('Task Management could not read Employee Master: '+(error?.message||error));
   if(kept&&now()-kept.at<STALE_MS)return kept;
   return {people:[],bySite:new Map(),byKey:new Map(),at:0,error:`Employee Master could not be read (${error?.message||error}). Only HR Pulse logins are offered.`};
  }
 };
}

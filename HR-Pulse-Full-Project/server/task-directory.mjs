// Task Management › HOD teams (owner, 17 Dec 2026: "the task should be assigned by the HOD's to there respective team
// members ... take the reference from c-dir from pulse.cmll.in"; shown docs/Task-Management-HOD-Teams-Preview.html,
// "Yes, build it" with the seven recommendations).
//   1. A person's team is everyone whose Reports to (Pulse C-Directory) names them, and everyone below those, down the
//      whole chain. Reports to is changed only in Pulse (Users & Employees Masters).
//   6. A Pulse login is matched to its C-Directory line by email first, then by the exact name (one line only).
// Reports to is free text: "MOHIT CHADDA", "Rahul Chadda I Mohit Chadda" (two managers), "DIRECTORS" (the three
// Directors), "—" (nobody). Capitals, dots and spaces do not matter. A name that matches nobody, or two people, gives
// that person no manager here: it is listed in C-Dir check for HR to correct in Pulse. Nothing is guessed.
import {createHash} from 'node:crypto';
import {employeeNumber} from './employee-number.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {hrSiteCode} from './mis-site-move.mjs';

export const PULSE_DIRECTORY='https://pulse.cmll.in/api/integrations/hr/directory';
export const DIRECTORY_KEEP_MS=5*60_000;
const STALE_MS=30*60_000;
const text=value=>value===null||value===undefined?'':String(value).trim();
/** One spelling of a name: capitals, letters and single spaces only ("Md. Sabir" = "MD SABIR"). */
export const nameKey=value=>text(value).toUpperCase().replace(/[^A-Z]+/g,' ').replace(/\s+/g,' ').trim();
/** A C-Directory site as HR Pulse's Site Master code ("Corporate Office, Nagpur" → CMLL-CO). */
export function siteKeyOf(value){
 const code=hrSiteCode(value);if(code)return code;
 const v=text(value);
 if(/corporate/i.test(v)||/\bnagpur\b/i.test(v))return 'CMLL-CO';
 if(/head\s*office|\bHO\b|chandrapur/i.test(v))return 'CMLL-HO';
 if(/lalpeth/i.test(v))return 'WCL-LALPETH';
 return v.toUpperCase();
}
const LEFT=/^(LEFT|EXITED|TERMINATED|ABSCONDED|INACTIVE|RESIGNED)\b/i;
const DIRECTOR_NAMES=new Set(SITE_STAFF_DIRECTORS.map(d=>nameKey(d.name)));

/** Reports to as written → the names it holds, or "the Directors", or nobody. */
export function splitReportsTo(value){
 const raw=text(value);
 if(!raw||/^[\s\-–—_.]*$/.test(raw)||/^(NA|N\/A|NIL|NONE)$/i.test(raw))return {blank:true,directors:false,names:[]};
 if(/^(THE\s+)?DIRECTORS?$/i.test(raw.replace(/[^A-Za-z ]+/g,' ').trim()))return {blank:false,directors:true,names:[]};
 const names=raw.split(/\s+I\s+|\s*[|,\/&;+]\s*|\s+AND\s+/i).map(nameKey).filter(Boolean);
 return {blank:!names.length,directors:false,names:[...new Set(names)]};
}

/** Employee numbers written in a Reporting To ("CMLL1234", "CMPL 0567 / Rahul Kumar"). */
const numbersIn=value=>[...new Set((text(value).match(/\b(?:CMPL|CMLL)\s*-?\s*\d{1,9}\b/gi)||[]).map(employeeNumber).filter(Boolean))];

/** The C-Directory lines as a team tree. rows: Pulse's directory rows (employeeId, name, email, reportingTo…).
 * extra (owner, 18 Dec 2026, question 4 of docs/Task-Management-Final-Preview.html): Employee Master's people
 * (task-people.mjs) for everyone C-Directory has no line for, with their Reporting To. A C-Directory line keeps its
 * own reading (names matched among C-Directory's lines only, as before). An Employee Master line's Reporting To is
 * read as an employee number first ("CMLL1234"), then a name of C-Directory, then a name of Employee Master: each
 * only when it is one person. C-Dir check lists C-Directory's own lines only. */
export function buildOrg(rows,extra=[]){
 const people=[],byKey=new Map();
 const all=[...(Array.isArray(rows)?rows:[]).map(row=>({row,from:'dir'})),...(Array.isArray(extra)?extra:[]).map(row=>({row,from:'em'}))];
 for(const {row,from} of all){
  const name=text(row?.name);if(!name)continue;
  if(LEFT.test(text(row?.status)))continue;
  const number=employeeNumber(row?.employeeId);
  const key='emp:'+(number||nameKey(name).toLowerCase().replace(/ /g,'_'));
  if(byKey.has(key))continue;
  const person={key,employeeId:text(row?.employeeId),name,nameKey:nameKey(name),email:text(row?.email).toLowerCase(),
   designation:text(row?.designation),department:text(row?.department),category:text(row?.category),site:text(row?.site),
   siteKey:text(row?.siteCode)||siteKeyOf(row?.site),reportsTo:text(row?.reportingTo),managers:[],director:DIRECTOR_NAMES.has(nameKey(name)),from};
  people.push(person);byKey.set(key,person);
 }
 const byName=new Map(),dirByName=new Map();
 for(const p of people){byName.set(p.nameKey,[...(byName.get(p.nameKey)||[]),p]);if(p.from==='dir')dirByName.set(p.nameKey,[...(dirByName.get(p.nameKey)||[]),p]);}
 const directors=people.filter(p=>p.director);
 const unmatched=[];
 for(const p of people){
  const read=splitReportsTo(p.reportsTo),dir=p.from==='dir';
  if(read.directors){p.managers=directors.filter(d=>d.key!==p.key).map(d=>d.key);if(dir&&!p.managers.length&&!p.director)unmatched.push({...p,reason:'No Director in C-Directory'});continue;}
  if(!dir)for(const n of numbersIn(p.reportsTo)){const k='emp:'+n;if(byKey.has(k)&&k!==p.key)p.managers.push(k);}
  const missing=[],twice=[];
  if(dir||!p.managers.length)for(const n of read.names){
   let found=dirByName.get(n)||[];
   if(!dir&&!found.length)found=byName.get(n)||[];
   if(found.length===1&&found[0].key!==p.key)p.managers.push(found[0].key);
   else if(found.length>1)twice.push(n);
   else if(!found.length)missing.push(n);
  }
  p.managers=[...new Set(p.managers)];
  if(p.director||p.managers.length||!dir)continue;
  unmatched.push({...p,reason:read.blank?'Reports to is blank':twice.length?`Two people are named ${twice[0]}`:`Nobody is named ${missing[0]||p.reportsTo}`});
 }
 const children=new Map();
 for(const p of people)for(const m of p.managers)children.set(m,[...(children.get(m)||[]),p.key]);
 /** Everyone below a line: the people who report to it, then theirs (a loop in Reports to is stopped). */
 function below(key,{deep=true}={}){
  const out=[],seen=new Set([key]);let level=[key],depth=0;
  while(level.length){
   depth++;const next=[];
   for(const k of level)for(const c of children.get(k)||[]){if(seen.has(c))continue;seen.add(c);out.push({key:c,depth});next.push(c);}
   if(!deep)break;level=next;
  }
  return out;
 }
 /** The managers above a line, nearest first, up to the top. */
 function above(key){
  const out=[],seen=new Set([key]);let level=byKey.get(key)?.managers||[];
  while(level.length){const next=[];for(const k of level){if(seen.has(k))continue;seen.add(k);out.push(k);next.push(...(byKey.get(k)?.managers||[]));}level=next;}
  return out;
 }
 return {people,byKey,below,above,children,unmatched,rows:Array.isArray(rows)?rows:[]};
}
export const emptyOrg=()=>buildOrg([]);

/** The C-Directory line of a login (or of a known person: actor, name, email): email first, then the one line of
 * the exact name. null when neither finds exactly one line. */
export function lineOf(org,{email,name}={}){
 const mail=text(email).toLowerCase();
 if(mail){const found=org.people.filter(p=>p.email===mail);if(found.length===1)return found[0];}
 const key=nameKey(name);
 if(key){const found=org.people.filter(p=>p.nameKey===key);if(found.length===1)return found[0];}
 return null;
}

/** Reads Pulse's C-Directory with the login's own grant, kept DIRECTORY_KEEP_MS for that grant (requests at the same
 * moment share one read). When Pulse cannot be read, the last good read of that grant (up to 30 minutes) is used;
 * else no team is read from C-Directory and the page says why. Never fails a request. */
export function createDirectoryReader({fetch:ask=globalThis.fetch,now=Date.now}={}){
 const kept=new Map(),asking=new Map();
 async function fresh(grant){
  const response=await ask(PULSE_DIRECTORY,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant}),redirect:'error',signal:AbortSignal.timeout(12000)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result?.error||`Pulse answered ${response.status}`);
  if(!Array.isArray(result?.rows))throw new Error('Pulse sent no C-Directory lines');
  return buildOrg(result.rows);
 }
 return async function read(grant){
  if(!grant)return {org:emptyOrg(),error:'C-Directory is read with your Pulse sign-in; sign in again.'};
  const key=createHash('sha256').update(String(grant)).digest('hex');
  const known=kept.get(key);
  if(known&&now()-known.at<DIRECTORY_KEEP_MS)return {org:known.org,error:''};
  let pending=asking.get(key);
  if(!pending){pending=fresh(grant).finally(()=>asking.delete(key));asking.set(key,pending);}
  try{
   const org=await pending;
   kept.delete(key);kept.set(key,{at:now(),org});
   while(kept.size>500)kept.delete(kept.keys().next().value);
   return {org,error:''};
  }catch(error){
   if(known&&now()-known.at<STALE_MS)return {org:known.org,error:''};
   return {org:emptyOrg(),error:`C-Directory could not be read from Pulse (${error?.message||error}). Teams from Reports to are not shown.`};
  }
 };
}

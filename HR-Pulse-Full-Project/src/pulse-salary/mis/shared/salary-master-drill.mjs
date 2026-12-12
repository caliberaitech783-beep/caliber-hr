// Salary master drill-down (owner, 1 Dec 2026: "if I want to see category wise, also it should show, and give the
// maximum drill down option"): big tiles for the location's people, a table grouped by designation, skill A–D, scheme
// or where the line came from, and every figure narrows the people list below it. Pure: src/salary-processing.jsx
// draws it from the people of GET /api/salary/master; test/salary-master-drill.test.mjs checks it.
import {SCHEME_LABEL,ORIGIN_LABEL} from './salary-calc.mjs';

export const MASTER_GROUPS=Object.freeze([['designation','Designation'],['skill','Skill A–D'],['scheme','Scheme'],['origin','Built from']]);
// What the people list can be narrowed to. Scheme / Skill / Fixed salary are the pieces a "missing" line lacks.
export const MASTER_STATES=Object.freeze({
 missing:'Missing salary details',noBank:'Without bank details',complete:'Complete',
 noScheme:'Missing scheme',noSkill:'Missing skill',noFixed:'Missing fixed salary'});
const PIECE={noScheme:'Scheme',noSkill:'Skill',noFixed:'Fixed Salary'};

// person: a line of GET /api/salary/master ({designation, master, problem, bankProblem}).
export const masterState=person=>person?.problem?'missing':person?.bankProblem?'noBank':'complete';
const lacks=(person,piece)=>String(person?.problem||'').replace(/^Missing:\s*/,'').split(',').some(part=>part.trim().startsWith(piece));
export function inMasterState(person,state){
 if(!state)return true;
 if(PIECE[state])return lacks(person,PIECE[state]);
 return masterState(person)===state;
}

// The group a person falls in for one grouping; a person with nothing there gets a "No …" group, never a blank.
export function masterGroupValue(person,by){
 const master=person?.master||null;
 // Non-HPC has no Skill category (PR 664): its own line, not "No skill", which means a missing detail.
 if(by==='skill')return master?.skill?'Skill '+master.skill:master?.scheme==='FIX'?'Non-HPC (no skill)':master?.scheme==='SITE'?'Site Staff (no skill)':'No skill';
 if(by==='scheme')return SCHEME_LABEL[master?.scheme]||'No scheme';
 if(by==='origin')return master?ORIGIN_LABEL[master.origin||'manual']||'Entered by HR':'Not built';
 return String(person?.designation||'').replace(/\s+/g,' ').trim()||'No designation';
}

const COUNTS=['people','complete','missing','noBank','noScheme','noSkill','noFixed'];
const emptyCounts=()=>Object.fromEntries(COUNTS.map(key=>[key,0]));
function add(counts,person){
 counts.people++;counts[masterState(person)]++;
 for(const state of Object.keys(PIECE))if(lacks(person,PIECE[state]))counts[state]++;
}
// The tiles: everyone of the location (or of one group), and how many are complete, missing details or without bank.
export function masterTiles(people=[]){const counts=emptyCounts();for(const person of people)add(counts,person);return counts;}

// One row per group, most people first; the Skill and Scheme groupings keep their own order (A, B, C, D, then none).
export function masterGroups(people=[],by='designation'){
 const groups=new Map();
 for(const person of people){
  const value=masterGroupValue(person,by);
  if(!groups.has(value))groups.set(value,{value,...emptyCounts()});
  add(groups.get(value),person);
 }
 const rows=[...groups.values()],none=row=>/^(No |Not built)/.test(row.value)?2:/^(Non-HPC|Site Staff) \(no skill\)/.test(row.value)?1:0;
 if(by==='skill'||by==='scheme')return rows.sort((a,b)=>none(a)-none(b)||a.value.localeCompare(b.value));
 return rows.sort((a,b)=>none(a)-none(b)||b.people-a.people||a.value.localeCompare(b.value));
}
export function masterGroupTotal(rows=[]){
 const total={total:true,value:`Total · ${rows.length} group${rows.length===1?'':'s'}`,...emptyCounts()};
 for(const row of rows)for(const key of COUNTS)total[key]+=row[key];
 return total;
}

// drill: {by, group, state}. group null = every group; state '' = every person.
export function filterMaster(people=[],{by='designation',group=null,state=''}={}){
 return people.filter(person=>(group===null||masterGroupValue(person,by)===group)&&inMasterState(person,state));
}

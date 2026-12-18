import {siteDisplayName} from './siteNames';
import {shownMessSites,type MessPlan,type MessRule,type MessSite,type SavedMessMaster} from './salaryCalc';

/* Mess Master › Import Excel (owner, 1 Dec 2026: "add import Excel to Mess Master", then "add import with filter to
   Mess Master"). Reads the layout Download Excel writes (messMasterExcel.ts): sheet "Mess Master" (Site, Company,
   Category, Duty / rate type, Deduction (₹), Per, Food, Remark) and, when present, sheet "Mess Plans" (Plan code,
   Rate (₹), Per). Columns are found by heading. "Applies to salary type", paid days and "Deduction for the paid days"
   are worked out, never read.

   The unit of the import is a site (and a mess plan), never one rule line: the lines of a site in the file become that
   site's rules, in file order, so a line can never be left out on its own (that would silently drop a rule). The
   import-with-filter preview lists one unit per site and plan; a unit left unticked keeps the master exactly as it is.
   A site or plan the file does not name is kept, never removed; a new site (with its company) or plan code is added.
   A line that cannot be read holds its whole site (or plan) back, listed with its row; the rest can still be imported.
   Nothing is saved here: the chosen units fill Mess Master's editor, and Save Mess Master sends them to the server,
   which checks them again (server/mess-master.mjs). */
export type MessImportUnit={key:string;kind:'site'|'plan';name:string;company:string;rows:string;status:'New'|'Changed'|'Same';
 changes:string[];site?:MessSite;plan?:MessPlan};
export type MessImportProblem={where:string;name:string;message:string};
export type MessImport={units:MessImportUnit[];problems:MessImportProblem[];kept:string[]};
type Cell=string|number|boolean|Date|null|undefined;
const text=(value:Cell)=>value===null||value===undefined?'':String(value).trim().replace(/\s+/g,' ');
const key=(value:Cell)=>text(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const designation=(value:Cell)=>/^(all designations?|all)$/i.test(text(value))?'':text(value);
const fail=(message:string)=>{throw new Error(message);};
const copy=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));
const inr=(n:number|null)=>n===null?'no deduction':`₹${n}`;
const ruleText=(r:MessRule)=>`${r.category==='Camp'?'Camp':'Non-Camp'} ${r.duty==='HPC'?'HPC':'Fixed'}${r.designation?` for ${r.designation}`:''}: ${r.rate?`₹${r.rate} per ${r.per}`:'no deduction'}${r.food==='Not Allowed'?' (food not allowed)':''}`;
const planLabel=(t:'day'|'month',r:number)=>`₹${r} per ${t}${t==='month'?' (fixed)':''}`;

const HEADINGS={site:['site','siteproject'],company:['company'],category:['category','accommodationcategory'],duty:['dutyratetype','duty','ratetype'],designation:['designation','designations'],
 rate:['deduction','deduction₹','deductionrs','rate','rate₹'],per:['per'],food:['food'],remark:['remark','remarks']} as const;
const PLAN_HEADINGS={code:['plancode','code'],rate:['rate','rate₹','raters'],per:['per']} as const;

function columns<T extends Record<string,readonly string[]>>(rows:Cell[][],wanted:T,required:(keyof T)[],sheet:string){
 for(let r=0;r<Math.min(rows.length,20);r++){
  const heads=(rows[r]||[]).map(cell=>key(cell));
  const found:Partial<Record<keyof T,number>>={};
  for(const name of Object.keys(wanted) as (keyof T)[]){const at=heads.findIndex(h=>wanted[name].some(w=>key(w)===h));if(at>=0)found[name]=at;}
  if(required.every(name=>found[name]!==undefined))return {header:r,at:found as Record<keyof T,number|undefined>};
 }
 return fail(`Sheet "${sheet}" has no heading row with ${required.map(String).join(', ')}. Use the file from Download Excel.`);
}
function amount(value:Cell,where:string):number|null{
 if(value===null||value===undefined||text(value)===''||text(value)==='–'||text(value)==='-')return null;
 const n=typeof value==='number'?value:Number(text(value).replace(/[₹,\s]|rs\.?/gi,''));
 if(!Number.isFinite(n)||n<0)fail(`${where}: the deduction "${text(value)}" is not a rupee amount.`);
 return n===0?null:Math.round(n*100)/100;
}
function category(value:Cell,where:string):MessRule['category']{const k=key(value);
 if(k.startsWith('noncamp')||k==='local')return 'NonCamp';if(k.startsWith('camp')||k==='nonlocal')return 'Camp';
 return fail(`${where}: Category "${text(value)}" must be Camp (Non-local) or Non-Camp (Local).`);}
function duty(value:Cell,where:string):MessRule['duty']{const k=key(value);
 if(k.startsWith('hpc'))return 'HPC';if(k.startsWith('fixed')||k.startsWith('nonhpc'))return 'Fixed';
 return fail(`${where}: Duty / rate type "${text(value)}" must be HPC Rate (8 hrs duty) or Fixed Rate (12 hrs duty).`);}
function per(value:Cell,where:string):'day'|'month'{const k=key(value);
 if(k===''||k.startsWith('day')||k==='perday')return 'day';if(k.startsWith('month')||k==='permonth')return 'month';
 return fail(`${where}: Per "${text(value)}" must be day or month.`);}
function food(value:Cell,where:string):MessRule['food']{const k=key(value);
 if(k===''||k==='allowed'||k==='yes')return 'Allowed';if(k==='notallowed'||k==='no')return 'Not Allowed';
 return fail(`${where}: Food "${text(value)}" must be Allowed or Not Allowed.`);}
/* "Row 7", "Rows 13–15" when together, else "Rows 7, 29". */
const rowsText=(rows:number[])=>rows.length===1?`Row ${rows[0]}`:rows.every((row,i)=>!i||row===rows[i-1]+1)?`Rows ${rows[0]}–${rows[rows.length-1]}`:`Rows ${rows.join(', ')}`;

/** What a site's new rules change against the saved site (empty when nothing changes). */
function siteChanges(label:string,old:MessSite,next:MessSite){
 const changes:string[]=[];
 if(old.company!==next.company)changes.push(`${label}: company ${old.company} → ${next.company}`);
 if(old.plans!==next.plans)changes.push(`${label}: ${next.plans?'now a mess-plan site':'no longer a mess-plan site'}`);
 const n=Math.max(old.rules.length,next.rules.length);
 for(let i=0;i<n;i++){
  const a=old.rules[i],b=next.rules[i];
  if(a&&!b)changes.push(`${label}: rule ${i+1} removed (${ruleText(a)})`);
  else if(!a&&b)changes.push(`${label}: rule ${i+1} added (${ruleText(b)})`);
  else if(a&&b&&JSON.stringify(a)!==JSON.stringify(b)){
   const parts:string[]=[];
   if(a.rate!==b.rate||(a.rate&&a.per!==b.per))parts.push(`${inr(a.rate)}${a.rate?' per '+a.per:''} → ${inr(b.rate)}${b.rate?' per '+b.per:''}`);
   if(a.category!==b.category||a.duty!==b.duty)parts.push(`${ruleText(a).split(':')[0]} → ${ruleText(b).split(':')[0]}`);
   if(a.food!==b.food)parts.push(`food ${a.food} → ${b.food}`);
   if(a.remark!==b.remark)parts.push(`remark "${a.remark}" → "${b.remark}"`);
   changes.push(`${label}, rule ${i+1}: ${parts.join(', ')}`);
  }
 }
 return changes;
}

/** Reads the workbook (bytes of an .xlsx / .xls) against the master in use now: one unit per site and plan of the
    file, the lines it holds back with their reason, and the saved sites it does not name. Throws only for the whole
    file (not Excel, no heading row, no site line). */
export async function readMessMasterExcel(data:ArrayBuffer,current:SavedMessMaster):Promise<MessImport>{
 const {read,utils}=await import('xlsx');
 const workbook=read(new Uint8Array(data),{type:'array'});
 const sheetName=workbook.SheetNames.find(name=>key(name)==='messmaster')||workbook.SheetNames[0];
 const sheet=workbook.Sheets[sheetName];
 if(!sheet)fail('The Excel file has no worksheet.');
 const rows=utils.sheet_to_json<Cell[]>(sheet,{header:1,raw:true,defval:null,blankrows:true});
 const {header,at}=columns(rows,HEADINGS,['site','category','duty','rate'],sheetName);
 const get=(row:Cell[],name:keyof typeof HEADINGS)=>at[name]===undefined?null:row[at[name] as number];

 // The file's site names are the screen's names (siteDisplayName); a saved site is found by either name.
 const byName=new Map<string,MessSite>();
 for(const site of current.sites)byName.set(key(site.site),site);
 // Two saved lines of one site (Jayant OB East and West): the file's final name is the first of them.
 for(const site of current.sites){const shown=key(siteDisplayName(site.site));if(!byName.has(shown))byName.set(shown,site);}
 type Found={site:MessSite;saved:boolean;plans:boolean;rules:MessRule[];company:string;rows:number[];problem:string};
 const found=new Map<string,Found>();
 const order:string[]=[];
 for(let r=header+1;r<rows.length;r++){
  const row=rows[r]||[],name=text(get(row,'site'));
  if(!name)continue;
  // A note under the table (text in the first column only) is not a site line.
   if((['company','category','duty','designation','rate','per','food','remark'] as const).every(column=>text(get(row,column))===''))continue;
  const saved=byName.get(key(name));
  const siteKey=(saved?saved.site:name).toLowerCase();
  let entry=found.get(siteKey);
  if(!entry){entry={site:saved||{site:name,company:'',plans:false,rules:[]},saved:Boolean(saved),plans:false,rules:[],company:'',rows:[],problem:''};found.set(siteKey,entry);order.push(siteKey);}
  entry.rows.push(r+1);
  if(entry.problem)continue;
  try{
   const where=`Row ${r+1}`;
   const company=text(get(row,'company'));if(company)entry.company=company;
   const cat=key(get(row,'category')),perCell=key(get(row,'per')),remark=text(get(row,'remark'));
   if(perCell==='messplan'||/^mess plan/i.test(remark)&&cat.startsWith('campandnoncamp')){entry.plans=true;continue;}
   if(cat===''&&key(get(row,'duty'))==='')continue;   // an office line: no deduction, no rule
   const rate=amount(get(row,'rate'),where);
   const forDesignation=designation(get(row,'designation'));
   entry.rules.push({category:category(get(row,'category'),where),duty:duty(get(row,'duty'),where),...(forDesignation?{designation:forDesignation}:{}),rate,per:rate===null?'day':per(get(row,'per'),where),food:food(get(row,'food'),where),remark});
  }catch(error){entry.problem=(error as Error).message;}
 }
 if(!order.length)fail(`Sheet "${sheetName}" has no site lines.`);

 const units:MessImportUnit[]=[],problems:MessImportProblem[]=[];
 for(const id of order){
  const entry=found.get(id)!,label=siteDisplayName(entry.site.site),where=rowsText(entry.rows);
  if(!entry.problem&&entry.plans&&entry.rules.length)entry.problem=`A mess-plan site has no other rules: keep one "Mess plan" line, or only rule lines.`;
  const next:MessSite={site:entry.site.site,company:entry.company||entry.site.company,plans:entry.plans,rules:entry.plans?[]:entry.rules};
  if(!entry.problem&&!entry.saved&&!next.company)entry.problem='A new site needs its company.';
  if(entry.problem){problems.push({where,name:label,message:`${entry.problem} The site is kept as it is.`});continue;}
  const changes=entry.saved?siteChanges(label,entry.site,next):[`New site ${label} (${next.company}): ${next.plans?'mess plan':next.rules.length?next.rules.map(ruleText).join('; '):'no deduction'}`];
  units.push({key:'site:'+id,kind:'site',name:label,company:next.company,rows:where,status:!entry.saved?'New':changes.length?'Changed':'Same',changes,site:next});
 }
 const kept=shownMessSites(current.sites).filter(site=>!found.has(site.site.toLowerCase())).map(site=>siteDisplayName(site.site));

 // Mess plans: by code; a plan the file does not name is kept. A new code is added.
 const planSheetName=workbook.SheetNames.find(name=>key(name)==='messplans');
 if(planSheetName){
  const planRows=utils.sheet_to_json<Cell[]>(workbook.Sheets[planSheetName],{header:1,raw:true,defval:null,blankrows:true});
  const plan=columns(planRows,PLAN_HEADINGS,['code','rate'],planSheetName);
  const cell=(row:Cell[],name:keyof typeof PLAN_HEADINGS)=>plan.at[name]===undefined?null:row[plan.at[name] as number];
  const seen=new Set<string>();
  for(let r=plan.header+1;r<planRows.length;r++){
   const row=planRows[r]||[],id=text(cell(row,'code')).toUpperCase();
   if(!id||id==='NO')continue;   // "No mess" has no rate
   const where=`Mess Plans row ${r+1}`;
   try{
    if(!/^[A-Z0-9]{1,12}$/.test(id))fail('The plan code must be letters and numbers.');
    if(seen.has(id))fail(`Plan ${id} is in the file twice.`);
    seen.add(id);
    const rate=amount(cell(row,'rate'),where);
    if(rate===null)fail('Enter the rate.');
    const t=per(cell(row,'per'),where),label=planLabel(t,rate as number);
    const old=current.plans.find(p=>p.id===id);
    const changes=old?(old.r!==rate||old.t!==t?[`Mess plan ${id}: ${old.label} → ${label}`]:[]):[`New mess plan ${id}: ${label}`];
    units.push({key:'plan:'+id,kind:'plan',name:`Mess plan ${id}`,company:'',rows:where,status:!old?'New':changes.length?'Changed':'Same',changes,plan:{id,t,r:rate as number,label}});
   }catch(error){problems.push({where,name:`Mess plan ${id}`,message:`${(error as Error).message.replace(/^Mess Plans row \d+: /,'')} The plan is kept as it is.`});}
  }
 }
 return {units,problems,kept};
}

/** The master with only the chosen units of the file; every other site and plan stays exactly as it is. */
export function applyMessImport(current:SavedMessMaster,units:MessImportUnit[]):{master:SavedMessMaster;changes:string[]}{
 const sites=copy(current.sites);let plans=copy(current.plans);
 for(const unit of units){
  if(unit.site){const at=sites.findIndex(site=>site.site===unit.site!.site);if(at<0)sites.push(copy(unit.site));else sites[at]=copy(unit.site);}
  if(unit.plan){
   const plan=unit.plan;
   if(plans.some(p=>p.id===plan.id))plans=plans.map(p=>p.id===plan.id?{...p,t:plan.t,r:plan.r,label:plan.label}:p);
   else{const none=plans.filter(p=>p.id==='NO');plans=[...plans.filter(p=>p.id!=='NO'),copy(plan),...none];}
  }
 }
 return {master:{sites,plans},changes:units.flatMap(unit=>unit.changes)};
}

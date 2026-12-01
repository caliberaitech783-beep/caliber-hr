import {siteDisplayName} from './siteNames';
import type {MessPlan,MessRule,MessSite,SavedMessMaster} from './salaryCalc';

/* Mess Master › Import Excel (owner, 1 Dec 2026: "add import Excel to Mess Master"). Reads the layout Download Excel
   writes (messMasterExcel.ts): sheet "Mess Master" (Site, Company, Category, Duty / rate type, Deduction (₹), Per,
   Food, Remark) and, when present, sheet "Mess Plans" (Plan code, Rate (₹), Per). Columns are found by heading.
   "Applies to salary type", paid days and "Deduction for the paid days" are worked out, never read.

   The file is a whole-site update: the lines of a site in the file become that site's rules, in file order. A site
   the file does not name is kept exactly as it is (never removed here); a plan the file does not name is kept too.
   A new site name is added. Any line that cannot be read stops the import with its row number: skipping it would
   silently drop a rule. Nothing is saved here: the result fills Mess Master's editor, and Save Mess Master sends it
   to the server, which checks it again (server/mess-master.mjs). */
export type MessImport={master:SavedMessMaster;changes:string[];kept:string[]};
type Cell=string|number|boolean|Date|null|undefined;
const text=(value:Cell)=>value===null||value===undefined?'':String(value).trim().replace(/\s+/g,' ');
const key=(value:Cell)=>text(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const fail=(message:string)=>{throw new Error(message);};
const copy=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));
const inr=(n:number|null)=>n===null?'no deduction':`₹${n}`;
const ruleText=(r:MessRule)=>`${r.category==='Camp'?'Camp':'Non-Camp'} ${r.duty==='HPC'?'HPC':'Fixed'}: ${r.rate?`₹${r.rate} per ${r.per}`:'no deduction'}${r.food==='Not Allowed'?' (food not allowed)':''}`;

const HEADINGS={site:['site','siteproject'],company:['company'],category:['category','accommodationcategory'],duty:['dutyratetype','duty','ratetype'],
 rate:['deduction','deduction₹','deductionrs','rate','rate₹'],per:['per'],food:['food'],remark:['remark','remarks']} as const;
const PLAN_HEADINGS={code:['plancode','code'],rate:['rate','rate₹','raters'],per:['per']} as const;

function columns<T extends Record<string,readonly string[]>>(rows:Cell[][],wanted:T,required:(keyof T)[],sheet:string){
 for(let r=0;r<Math.min(rows.length,20);r++){
  const heads=rows[r].map(cell=>key(cell).replace(/₹/g,''));
  const found:Partial<Record<keyof T,number>>={};
  for(const name of Object.keys(wanted) as (keyof T)[]){const at=heads.findIndex(h=>wanted[name].some(w=>w.replace(/₹/g,'')===h));if(at>=0)found[name]=at;}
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

/** Reads the workbook (bytes of an .xlsx / .xls) against the master in use now. Throws with the reason, row by row. */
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
 for(const site of current.sites){byName.set(key(site.site),site);byName.set(key(siteDisplayName(site.site)),site);}
 const found=new Map<string,{site:MessSite;plans:boolean;rules:MessRule[];company:string;rows:number[]}>();
 const order:string[]=[];
 for(let r=header+1;r<rows.length;r++){
  const row=rows[r]||[],name=text(get(row,'site'));
  if(!name)continue;
  // A note under the table (text in the first column only) is not a site line.
  if((['company','category','duty','rate','per','food','remark'] as const).every(column=>text(get(row,column))===''))continue;
  const where=`Row ${r+1} (${name})`;
  const saved=byName.get(key(name));
  const siteKey=saved?saved.site:name;
  let entry=found.get(siteKey.toLowerCase());
  if(!entry){entry={site:saved||{site:name,company:'',plans:false,rules:[]},plans:false,rules:[],company:'',rows:[]};found.set(siteKey.toLowerCase(),entry);order.push(siteKey.toLowerCase());}
  entry.rows.push(r+1);
  const company=text(get(row,'company'));if(company)entry.company=company;
  const cat=key(get(row,'category')),perCell=key(get(row,'per')),remark=text(get(row,'remark'));
  if(perCell==='messplan'||/^mess plan/i.test(remark)&&cat.startsWith('campandnoncamp')){entry.plans=true;continue;}
  if((cat===''||cat==='–')&&key(get(row,'duty'))===''){continue;}   // an office line: no deduction, no rule
  const rate=amount(get(row,'rate'),where);
  entry.rules.push({category:category(get(row,'category'),where),duty:duty(get(row,'duty'),where),rate,per:rate===null?'day':per(get(row,'per'),where),food:food(get(row,'food'),where),remark});
 }
 if(!order.length)fail(`Sheet "${sheetName}" has no site lines.`);

 const changes:string[]=[],sites=copy(current.sites);
 for(const id of order){
  const entry=found.get(id)!,label=siteDisplayName(entry.site.site);
  if(entry.plans&&entry.rules.length)fail(`${label} (rows ${entry.rows.join(', ')}): a mess-plan site has no other rules. Keep one "Mess plan" line, or only rule lines.`);
  const next:MessSite={site:entry.site.site,company:entry.company||entry.site.company,plans:entry.plans,rules:entry.plans?[]:entry.rules};
  const at=sites.findIndex(site=>site.site===entry.site.site);
  if(at<0){
   if(!next.company)fail(`${label} (row ${entry.rows[0]}): a new site needs its company.`);
   sites.push(next);changes.push(`New site ${label} (${next.company}): ${next.plans?'mess plan':next.rules.length?next.rules.map(ruleText).join('; '):'no deduction'}`);continue;
  }
  const old=sites[at];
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
  sites[at]=next;
 }
 const kept=current.sites.filter(site=>!found.has(site.site.toLowerCase())).map(site=>siteDisplayName(site.site));

 // Mess plans: by code; a plan the file does not name is kept. A new code is added.
 let plans=copy(current.plans);
 const planSheetName=workbook.SheetNames.find(name=>key(name)==='messplans');
 if(planSheetName){
  const planRows=utils.sheet_to_json<Cell[]>(workbook.Sheets[planSheetName],{header:1,raw:true,defval:null,blankrows:true});
  const plan=columns(planRows,PLAN_HEADINGS,['code','rate'],planSheetName);
  const cell=(row:Cell[],name:keyof typeof PLAN_HEADINGS)=>plan.at[name]===undefined?null:row[plan.at[name] as number];
  for(let r=plan.header+1;r<planRows.length;r++){
   const row=planRows[r]||[],id=text(cell(row,'code')).toUpperCase();
   if(!id)continue;
   const where=`Mess Plans row ${r+1} (${id})`;
   if(!/^[A-Z0-9]{1,12}$/.test(id))fail(`${where}: the plan code must be letters and numbers.`);
   if(id==='NO')continue;   // "No mess" has no rate
   const rate=amount(cell(row,'rate'),where);
   if(rate===null)fail(`${where}: enter the rate.`);
   const t=per(cell(row,'per'),where);
   const label=`₹${rate} per ${t}${t==='month'?' (fixed)':''}`;
   const old=plans.find(p=>p.id===id);
   if(old){if(old.r!==rate||old.t!==t){changes.push(`Mess plan ${id}: ${old.label} → ${label}`);plans=plans.map(p=>p.id===id?{...p,t,r:rate as number,label}:p);}}
   else{changes.push(`New mess plan ${id}: ${label}`);const none=plans.filter(p=>p.id==='NO');plans=[...plans.filter(p=>p.id!=='NO'),{id,t,r:rate as number,label},...none];}
  }
 }
 return {master:{sites,plans:plans as MessPlan[]},changes,kept};
}

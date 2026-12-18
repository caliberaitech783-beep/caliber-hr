// The sites every location dropdown offers (owner, 15 Dec 2026, on the Leave page's Site / Office list: "I need this
// locations to be drop down wherever the location tab is in my app"; asked which list, he chose the nine payroll sites
// + Lalpeth OB). Each is found by its Site Master code, else by a name it is known by, and shown under the name below.
// Other Site Master lines (Corporate, CHADDA TRADING CO., KSR FREIGHT CARRIERS, CMPL SCR JV, WCL-HQ-NGP, WCL-SITE-NGP…)
// are not offered. Owner, 18 Dec 2026: the seven mines are named by his final list (Gauri Pauni OB 2nd; Jayant OB is
// East and West together). Only the list shown changes: the value a dropdown sends (id or saved name) is never changed, and a
// value already chosen or saved is kept in the list. A login that has none of these sites keeps its own list.
const normalize=(value:string)=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');

export const OFFERED_SITES:readonly {label:string;codes:string[];names:string[]}[]=Object.freeze([
 {label:'Dhoptala OB 2nd',codes:['WCL-DHOPTALA'],names:['Dhoptala','Dhoptala OB','Dhoptala OC','Dhoptala OB2','Dhoptala OB 2','Dhoptala OB 2nd','Dhoptala OC (2nd)','Dhoptala OC 2nd','Dhuptala OB']},
 {label:'Dudhichua OB East',codes:['NCL-DUDE'],names:['Dudhichua OB East','Dhudhichua OB East','Dudichua OB East','Dudhichua East','Dudhichua OC East','Dudhichua East OB','Dudhichua East OC']},
 {label:'Dudhichua OB West',codes:['NCL-DUDW'],names:['Dudhichua OB West','Dhudhichua OB West','Dudichua OB West','Dudhichua West','Dudhichua OC West','Dudhichua West OB','Dudhichua West OC','Dudhichua OC']},
 {label:'Gauri Pauni OB 2nd',codes:['WCL-GAURI','WCL-GAURI-PAUNI'],names:['Gauri Pauni OB','Gauri Pauni OB 2nd','Gauri Pauni OB2','Gauri Pauni OB 2','Gauri Pauni OC','Gauri Pauni OC (2nd)','Gauri Pauni OC 2nd','Gauri Pouni OB','Gouri Pauni OB','Gauri Pauni']},
 {label:'Jayant OB',codes:['NCL-JAYANT','NCL-JAYANT-W'],names:['Jayant OB','Jayant OB East','Jayant OB West','Jayant OC','Jayant']},
 {label:'Lalpeth OB',codes:['WCL-LALPETH'],names:['Lalpeth OB','Lalpeth OC','Hindustan Lalpeth OC','Hindustan Lalpeth OB','Lalpeth']},
 {label:'Majri OB',codes:['WCL-MAJRI'],names:['Majri OB','Majri OC','Majri']},
 {label:'Sasti OB',codes:['WCL-SASTI'],names:['Sasti OB','Sasti OC','Sasti']},
 {label:'Chandrapur HO',codes:['CMLL-HO'],names:['Chandrapur HO','Chandrapur Head Office','Head Office','Head Office, Chandrapur','Head Office Chandrapur']},
 {label:'Nagpur Corporate Office',codes:['CMLL-CO'],names:['Nagpur Corporate Office','Nagpur CO','Nagpur Office','Corporate Office','Nagpur Corporate']},
]);
const byCode=new Map(OFFERED_SITES.flatMap((site,index)=>site.codes.map((code,rank)=>[normalize(code),{index,rank}] as const)));
const byName=new Map(OFFERED_SITES.flatMap((site,index)=>[site.label,...site.names].map(name=>[normalize(name),{index,rank:99}] as const)));

/** Where a site stands in the offered list: its place and, among two lines of one site, which is preferred. */
function place(name:string,code=''):{index:number;rank:number}|null{
 return (code&&byCode.get(normalize(code)))||byName.get(normalize(name))||null;
}

/** The name a dropdown shows for an offered site, or null when the site is not offered. */
export function offeredSiteLabel(name:string,code=''):string|null{
 const found=place(name,code);return found?OFFERED_SITES[found.index].label:null;
}

export type SiteChoice={value:string;label:string};

/**
 * The options of a site dropdown: one per offered site, in the owner's order, named as above.
 * rows: what the page has; value: what the option sends (id or saved name, never changed); keep: the value chosen now.
 */
export function siteChoices<T>(rows:readonly T[],read:(row:T)=>{value:string;name:string;code?:string},keep=''):SiteChoice[]{
 const all=rows.map(row=>read(row)).filter(row=>row.value);
 const best=new Map<number,{value:string;rank:number}>();
 for(const row of all){
  const found=place(row.name,row.code);if(!found)continue;
  const now=best.get(found.index);
  if(!now||found.rank<now.rank)best.set(found.index,{value:row.value,rank:found.rank});
 }
 if(!best.size){
  // A login with none of the offered sites keeps the sites it has.
  const seen=new Set<string>();
  return all.filter(row=>!seen.has(row.value)&&seen.add(row.value)).map(row=>({value:row.value,label:row.name||row.value}));
 }
 const list=[...best.entries()].sort((a,b)=>a[0]-b[0]).map(([index,row])=>({value:row.value,label:OFFERED_SITES[index].label}));
 if(keep&&!list.some(choice=>choice.value===keep)){
  // A value already chosen or saved stays in the list: under its offered name when it is another line of an offered
  // site, else under its own name.
  const row=all.find(one=>one.value===keep);
  list.push({value:keep,label:row?offeredSiteLabel(row.name,row.code)||row.name||keep:offeredSiteLabel(keep)||keep});
 }
 return list;
}

/** Site dropdown options from site names (the value sent is the name). */
export const siteNameChoices=(names:readonly string[],keep='')=>siteChoices(names,name=>({value:name,name}),keep);

/** Site dropdown options from records with id, name and code (the value sent is the id; a kept id must be one of them). */
export const siteIdChoices=(rows:readonly {id:string;name:string;code?:string}[],keep='')=>siteChoices(rows,row=>({value:row.id,name:row.name,code:row.code}),rows.some(row=>row.id===keep)?keep:'');

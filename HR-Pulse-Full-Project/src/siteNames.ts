// Display aliases only: site IDs, codes and stored joining/salary values stay unchanged.
// Owner, 18 Dec 2026: "this are the final site names so rename this in whole HR software wherever it is there and remove
// the duplicates": Dhoptala OB 2nd, Dudhichua OB East, Dudhichua OB West, Gauri Pauni OB 2nd, Jayant OB, Majri OB,
// Sasti OB. Every other name or code of one of these mines is shown under its final name; Jayant OB East and Jayant OB
// West are one site, Jayant OB. Keep this list the same as server/site-names.mjs (Telegram and the server's own names).
const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases:Record<string,string[]>={
 'Jayant OB':['Jayant OB East','Jayant OB West','Jayant OC','Jayant OC East','Jayant OC West','Jayant','NCL-JAYANT','NCL-JAYANT-W'],
 'Dhoptala OB 2nd':['Dhoptala','Dhoptala OB','Dhoptala OC','Dhoptala OB2','Dhoptala OB 2','Dhoptala OC (2nd)','Dhoptala OC 2','Dhuptala OB','Dhuptala OC','Dhuptala','WCL-DHOPTALA'],
 'Gauri Pauni OB 2nd':['Gauri Pauni','Gauri Pauni OB','Gauri Pauni OC','Gauri Pauni OB2','Gauri Pauni OB 2','Gauri Pauni OC (2nd)','Gauri Pauni OC 2','Gauri Pouni OB','Gouri Pauni OB','Gouri Pauni OB 2nd','Gouri Pauni OC','Gouri Pauni','WCL-GAURI','WCL-GAURI-PAUNI'],
 'Majri OB':['Majri','Majri OC','WCL-MAJRI'],
 'Sasti OB':['Sasti','Sasti OC','WCL-SASTI'],
 'Lalpeth OB':['Hindustan Lalpeth OC','Hindustan Lalpeth OB','Lalpeth OC','WCL-LALPETH'],
 'Dudhichua OB East':['Dhudhichua OB East','Dudichua OB East','Dudhichua East','Dudhichua OC East','Dudhichua East OB','Dudhichua East OC','DCH-E','NCL-DCH E','NCL-DUDE'],
 'Dudhichua OB West':['Dhudhichua OB West','Dudichua OB West','Dudhichua West','Dudhichua OC West','Dudhichua West OB','Dudhichua West OC','Dudhichua OC','DCH W','NCL-DCH W','NCL-DUDW'],
 'Nagpur Corporate Office':['Nagpur CO','Nagpur Office','Corporate Office','CMLL-CO'],
 'Chandrapur Head Office':['Chandrapur HO','Head Office','Head Office, Chandrapur','CMLL-HO'],
};
const names=new Map(Object.entries(aliases).flatMap(([label,old])=>[label,...old].map(value=>[normalize(value),label])));
export function siteDisplayName(name:string,code=''){return names.get(normalize(code))||names.get(normalize(name))||name;}
/** Of site names that are one site on screen (Jayant OB East and West), the first only. */
export function oneNameEach<T>(list:readonly T[],name:(item:T)=>string=item=>String(item)):T[]{
 const seen=new Set<string>();return list.filter(item=>{const key=normalize(siteDisplayName(name(item)));if(seen.has(key))return false;seen.add(key);return true;});
}
// Jayant OB West is no site of its own any more: its approval line is not listed beside Jayant OB's.
const hidden=(item:unknown)=>Boolean(item)&&typeof item==='object'&&String((item as Record<string,unknown>).code||'').toUpperCase()==='NCL-JAYANT-W';
/* Lists whose "site" is only shown, never sent back by name: there the site's name is the final one too. */
const SHOWN_ONLY=/^(loans|tasks|salary-increments|comp-off|paid-trainings|biometric-exceptions|salary-heads|asset-management|working-now)(\/|$)/;
const SITE_TEXT=new Set(['siteName','site','currentSite','givenSite']);
// Covers legacy saved site masters and hierarchies without changing database identifiers.
export function displaySiteRecords<T>(value:T,siteRecord=false,path=''):T{
 const shownOnly=SHOWN_ONLY.test(path);
 const walk=(node:unknown,inSite:boolean):unknown=>{
  if(Array.isArray(node))return (inSite?node.filter(item=>!hidden(item)):node).map(item=>walk(item,inSite));
  if(!node||typeof node!=='object')return node;
  const record=node as Record<string,unknown>;
  const isSite=inSite||record.kind==='sites'||record.kind==='joiningHierarchies';
  return Object.fromEntries(Object.entries(record).map(([key,item])=>[key,
   key==='name'&&typeof item==='string'&&isSite?siteDisplayName(item,String(record.code||'')):
   typeof item==='string'&&(key==='siteName'||(shownOnly&&SITE_TEXT.has(key)))?siteDisplayName(item):
   walk(item,isSite&&(key==='data'||key==='rows'))]));
 };
 return walk(value,siteRecord) as T;
}

export function siteFieldValue(field:string,value:unknown){return /^(site(?:\s*\*)?|site \/ project|site \/ office)$/i.test(field)&&typeof value==='string'?siteDisplayName(value):value;}

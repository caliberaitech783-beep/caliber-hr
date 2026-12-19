/* A user's Pulse site rights, shared by the trial form and the employee joining form.
   null means every site (admin or "All sites"); an empty list means none. */
/* The values are the names saved on forms (kept, so old forms, hierarchies and the mess rules still find the site); the
   screen shows each under its final name (siteDisplayName / offeredSites: Dhoptala OB 2nd, Gauri Pauni OB 2nd, Jayant OB).
   Owner, 18 Dec 2026: Jayant OB is one site, so Jayant OB West is no longer offered; a login given only Jayant OB West in
   Pulse has Jayant OB. */
export const trialSitesByRegion:Record<string,string[]>={WCL:['Sasti OB','Dhoptala OB','Majri OB','Gauri Pauni OB','Hindustan Lalpeth OC'],NCL:['Jayant OB East','Dudhichua OB East','Dudhichua OB West']};
const alsoKnownAs:Record<string,string[]>={'Jayant OB East':['Jayant OB','Jayant OB West','NCL-JAYANT-W'],'Dhoptala OB':['Dhoptala OB 2nd','Dhoptala OC'],'Gauri Pauni OB':['Gauri Pauni OB 2nd','Gauri Pauni OC','WCL-GAURI-PAUNI'],'Majri OB':['Majri OC'],'Sasti OB':['Sasti OC']};
const trialSiteCodes:Record<string,string>={'Sasti OB':'WCL-SASTI','Dhoptala OB':'WCL-DHOPTALA','Majri OB':'WCL-MAJRI','Gauri Pauni OB':'WCL-GAURI','Hindustan Lalpeth OC':'WCL-LALPETH','Jayant OB East':'NCL-JAYANT','Jayant OB West':'NCL-JAYANT-W','Dudhichua OB East':'NCL-DUDE','Dudhichua OB West':'NCL-DUDW'};
const scopeKey=(value:unknown)=>String(value||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
export type SiteRight={region:string;site:string};
/* Owner, 12 Dec 2026: CMPL SCR Joint Venture works in WCL only. */
export const companyRegions=(company:string,regions:string[])=>company==='Caliber Mining And Logistics Ltd SCR JV'?regions.filter(region=>region==='WCL'):regions;
export function pulseTrialSites(siteScope:unknown,adminLevel:unknown):SiteRight[]|null{
 const values=(Array.isArray(siteScope)?siteScope:[siteScope]).flatMap(value=>typeof value==='string'?value.split('|'):[]).map(value=>value.trim()).filter(Boolean);
 if(!values.length)return /site|location/i.test(String(adminLevel||''))?[]:null;
 if(values.some(value=>value==='*'||['all','allsites','alllocations'].includes(scopeKey(value))))return null;
 const assigned=new Set(values.map(scopeKey));
 return Object.entries(trialSitesByRegion).flatMap(([region,sites])=>sites.filter(site=>{
  const keys=[site,trialSiteCodes[site],site.replace(/\s+(OB|OC)(\s+(East|West))?$/i,''),...(alsoKnownAs[site]||[])].map(scopeKey);
  return keys.some(key=>assigned.has(key));
 }).map(site=>({region,site})));
}

/* Owner, 22 Nov 2026: a site login (HR at Majri, Sasti and other OB / COAL sites) never sees Corporate / HO in
   Employee Master. A login is a site login when its site rights are limited to OB / COAL sites (not admin, not
   "All sites") and none of its assigned sites is an office (Head Office, Corporate Office, HO, CO). */
const officeScope=(value:string)=>/\b(head|corporate)\s*office\b|\bHO\b|\bCO\b|\bCO-HO\b|nagpur\s*office/i.test(value);
export function siteOnlyLogin(siteScope:unknown,adminLevel:unknown,resolved?:SiteRight[]|null):boolean{
 const values=(Array.isArray(siteScope)?siteScope:[siteScope]).flatMap(value=>typeof value==='string'?value.split('|'):[]).map(value=>value.trim()).filter(Boolean);
 if(values.some(officeScope))return false;
 const sites=resolved===undefined?pulseTrialSites(siteScope,adminLevel):resolved;
 return sites!==null&&sites.length>0;
}

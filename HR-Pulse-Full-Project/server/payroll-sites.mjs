// The sites the Payroll pages offer (owner, 15 Dec 2026, on LPC Salary's Site list: "make this sites + Chandrapur HO
// and Nagpur Corporate office", with the Employee Master's list of sites). One Site Master line per site, found by its
// code (the first code of the list that the Site Master holds), shown under the name below. Other Site Master lines
// (Corporate, KSR, CHADDA, CMPL SCR JV, WCL-HQ-NGP…) are not offered here. Lalpeth OB added (owner, 15 Dec 2026: "Yes, add
// Lalpeth"), so these are the same ten sites every location dropdown offers (src/offeredSites.ts).
export const PAYROLL_SITES=Object.freeze([
 {codes:['WCL-DHOPTALA'],label:'Dhoptala OB 2nd'},
 {codes:['NCL-DUDE'],label:'Dudhichua OB East'},
 {codes:['NCL-DUDW'],label:'Dudhichua OB West'},
 {codes:['WCL-GAURI','WCL-GAURI-PAUNI'],label:'Gauri Pauni OB 2nd'},
 {codes:['NCL-JAYANT'],label:'Jayant OB'},
 {codes:['WCL-LALPETH'],label:'Lalpeth OB'},
 {codes:['WCL-MAJRI'],label:'Majri OB'},
 {codes:['WCL-SASTI'],label:'Sasti OB'},
 {codes:['CMLL-HO'],label:'Chandrapur HO'},
 {codes:['CMLL-CO'],label:'Nagpur Corporate Office'},
]);
const label=new Map(PAYROLL_SITES.flatMap(site=>site.codes.map(code=>[code,site.label])));

/** The name a Payroll page shows for a Site Master line. */
export const payrollSiteName=site=>label.get(String(site?.code||'').toUpperCase())||String(site?.name||'');

/** The Payroll pages' site list for a login (scope: its site ids, or null for every site), in the order above. */
export async function payrollSites(db,scope){
 const codes=PAYROLL_SITES.flatMap(site=>site.codes);
 const rows=(await db.query(`SELECT id::text AS id,upper(code) AS code,name,status FROM hr_records WHERE kind='sites' AND upper(code)=ANY($1::text[]) AND ($2::text[] IS NULL OR id::text=ANY($2))`,[codes,scope])).rows;
 const list=[];
 for(const site of PAYROLL_SITES){
  // An active line first, then the first code of the list.
  const found=site.codes.flatMap(code=>rows.filter(row=>row.code===code)).sort((a,b)=>Number(b.status==='ACTIVE')-Number(a.status==='ACTIVE'))[0];
  if(found)list.push({id:found.id,code:found.code,name:site.label});
 }
 return list;
}

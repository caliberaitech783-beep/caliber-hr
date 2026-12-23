import {useEffect} from 'react';
import {api} from './api';
import {siteDisplayName} from './siteNames';

/* Official Correspondence (owner, 23 Dec 2026, with his file Official_Correspondence.html and the 12 letter drafts: "Approved,
   build it"): his form of employee letters and notices, shown in a frame (public/official-correspondence.html). The wording of
   the letters is in that file. It keeps its drafts and issued letters in this browser only; this page gives it the employee
   of an Employee ID from Employee Master. */

type Row={employeeId:string;name:string;region:string;site:string;department:string;designation:string;contact:string;email:string;status:string;
 source?:string;sourceValues?:Record<string,string>};
export type LetterEmployee={id:string;name:string;designation:string;department:string;location:string;siteName:string;dateOfJoining:string;
 address:string;email:string;mobile:string};
declare global {interface Window {hrLetterEmployee?:(id:string)=>Promise<LetterEmployee|null>}}

/** CMPL123 = CMLL123 = CML0123 = 123. */
const numberOf=(id:string)=>String(id||'').replace(/\D/g,'').replace(/^0+/,'');
const nameKey=(name:string)=>String(name||'').toLowerCase().replace(/[^a-z]/g,'');
const LEFT=/^(left|exited|terminated|absconded|inactive|resigned)$/i;
/** 25-06-2026 (as Employee Master writes a joining date) → 2026-06-25; anything else is left for HR to fill. */
const isoDate=(text:string)=>{const m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(String(text||'').trim());return m?`${m[3]}-${m[2]}-${m[1]}`:'';};

export function letterEmployee(row:Row):LetterEmployee{
 const site=siteDisplayName(row.site||''),region=String(row.region||'').toUpperCase();
 const office=/nagpur|corporate/i.test(site)?'CO':/chandrapur|head office/i.test(site)?'HO':'';
 const location=office||(region==='NCL'||region==='WCL'?region:'');
 return {id:row.employeeId,name:row.name,designation:row.designation||'',department:row.department||'',location,siteName:office?'':site,
  dateOfJoining:isoDate(row.sourceValues?.JOININGDATE||''),address:row.sourceValues?.PERMANENTADDRESS||'',email:row.email||'',
  mobile:/^\d{10}$/.test(row.contact||'')?row.contact:''};
}

/** The one person of the number in Employee Master, as the login may see it. Two people on one number, or nobody: null (HR types the details). */
export async function findLetterEmployee(grant:string,typed:string):Promise<LetterEmployee|null>{
 const number=numberOf(typed);if(!number)return null;
 for(const search of [...new Set([typed.trim(),`CMLL${number}`,number])]){
  const read=await api<{rows:Row[]}>(grant,`employee-master-register?${new URLSearchParams({site:'',search,page:'1'})}`);
  const rows=(read.rows||[]).filter(row=>row.source!=='trial'&&numberOf(row.employeeId)===number);
  if(!rows.length)continue;
  if(new Set(rows.map(row=>nameKey(row.name))).size>1)return null;
  return letterEmployee(rows.find(row=>!LEFT.test(String(row.status||'').trim()))||rows[0]);
 }
 return null;
}

export default function OfficialCorrespondence({grant}:{grant:string}){
 useEffect(()=>{
  window.hrLetterEmployee=id=>findLetterEmployee(grant,id).catch(()=>null);
  return()=>{delete window.hrLetterEmployee;};
 },[grant]);
 return <section aria-label="Official Correspondence">
  <p className="notice" role="note">Drafts and issued letters are kept in this browser only, on this PC. Print the letter or download its PDF for the record.</p>
  <iframe title="Official Correspondence" src="./official-correspondence.html" style={{height:'calc(100dvh - 170px)',minHeight:600,width:'100%',border:0,display:'block'}}
   sandbox="allow-scripts allow-forms allow-modals allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox"/>
 </section>;
}

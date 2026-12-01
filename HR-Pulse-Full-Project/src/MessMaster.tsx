import {UtensilsCrossed,Lock} from 'lucide-react';
import {siteDisplayName} from './siteNames';
import {DEFAULT_MESS_SITES,MESS_PLANS,type MessPlan,type MessRule,type MessSite} from './salaryCalc';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';
import './salary-scheme-master.css';

/* Mess Master (owner, 1 Dec 2026: "create a MESS Master in masters", with the site-wise mess deduction table).
   Master Configuration › Mess Master shows the one site-wise food (mess) deduction master that the joining form's
   salary fields and payroll read (DEFAULT_MESS_SITES in salaryCalc.ts). It is not a second copy: a change is made in
   Payroll Management › Salary Scheme › Update New Salary Scheme and is live here once the Director approves it.

   One click on a heading sorts it (sorting audit, 30 Nov 2026). A site's lines that stay together after the sort share
   one Site / Company cell; a rule column can split a site, and each part then shows its site. A site without rules
   (mess plan, no deduction) has no rule value and stays last on a rule column. */
type MessLine={S:MessSite;r:MessRule|null;key:string};
const messLines=(sites:MessSite[])=>sites.flatMap<MessLine>(S=>S.plans||!S.rules.length?[{S,r:null,key:S.site}]:S.rules.map((r,ri)=>({S,r,key:S.site+ri})));
const MESS_COLUMNS=[['Site','site'],['Company','company'],['Category','category'],['Duty / rate type','duty'],['Deduction','rate'],['Food','food'],['Remark','remark']] as const;
export const messCategory=(r:MessRule)=>r.category==='Camp'?'Camp (Non-local)':'Non-Camp (Local)';
export const messDuty=(r:MessRule)=>r.duty==='HPC'?'HPC Rate (8 hrs duty)':'Fixed Rate (12 hrs duty)';
const messValue=({S,r}:MessLine,key:string)=>key==='site'?siteDisplayName(S.site):key==='company'?S.company:!r?'':key==='category'?messCategory(r):key==='duty'?messDuty(r):key==='rate'?r.rate||'':key==='food'?r.food:r.remark;
const planDeduction=(p:MessPlan)=>p.t==='none'?'No deduction':`₹${p.r} per ${p.t}`,planHow=(p:MessPlan)=>p.t==='day'?'Rate × paid days':p.t==='month'?'Fixed amount each month':'Food not taken';
const planValue=(p:MessPlan,key:string)=>key==='plan'?p.label:key==='rate'?(p.t==='none'?'':p.r):planHow(p);
function MessPlanTable(){
 const{sorted,sort,onSort}=useTableSort(MESS_PLANS,planValue);
 return <div className="shift-table-wrap"><table aria-label="Mess plans"><thead><tr><SortableHeader label="Plan" sortKey="plan" sort={sort} onSort={onSort}/><SortableHeader label="Deduction" sortKey="rate" sort={sort} onSort={onSort}/><SortableHeader label="How it is worked out" sortKey="how" sort={sort} onSort={onSort}/></tr></thead><tbody>
  {sorted.map(p=><tr key={p.id}><td>{p.label}</td><td>{planDeduction(p)}</td><td>{planHow(p)}</td></tr>)}
 </tbody></table></div>;
}
const planText=()=>MESS_PLANS.filter(p=>p.t!=='none').map(p=>p.label).join(', ');

/* Read at render: an approved salary scheme replaces DEFAULT_MESS_SITES in place (salaryProposals.applyMaster). */
export function MessSiteTable({sites=DEFAULT_MESS_SITES}:{sites?:MessSite[]}){
 const{sorted,sort,onSort}=useTableSort(messLines(sites),messValue);
 return <div className="shift-table-wrap"><table><thead><tr>{MESS_COLUMNS.map(([label,key])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort}/>)}</tr></thead><tbody>
  {sorted.map((line,i)=>{const {S,r}=line,first=i===0||sorted[i-1].S!==S;let rows=1;if(first)while(sorted[i+rows]?.S===S)rows++;
   const head=first&&<><td rowSpan={rows}><b>{siteDisplayName(S.site)}</b></td><td rowSpan={rows}>{S.company}</td></>;
   if(S.plans)return <tr key={line.key} className="salary-site-first">{head}<td colSpan={5}><b>Mess plan – worker chooses:</b> {planText()}<small>Applies to HPC and Non-HPC, Camp and Non-Camp. Per day = rate × paid days · Per month = fixed amount.</small></td></tr>;
   if(!r)return <tr key={line.key} className="salary-site-first">{head}<td colSpan={5}>No deduction</td></tr>;
   return <tr key={line.key} className={first?'salary-site-first':''}>{head}<td>{messCategory(r)}</td><td>{messDuty(r)}</td><td>{r.rate?`₹${r.rate} per ${r.per}`:'No deduction'}</td><td>{r.food}</td><td>{r.remark}</td></tr>;})}
 </tbody></table></div>;
}

export const MESS_FOOTNOTE='From MESS_DEDUCTION_SITE_WISE. At Sasti OB the ₹100 / ₹70 Fixed-rate rows are individually approved rates offered as "Special Approval (food)" on the joining form. Mess does not apply to Standard schemes.';

export default function MessMaster(){
 return <section className="shift-master salary-scheme" aria-label="Mess Master">
  <div className="shift-title"><span className="shift-icon"><UtensilsCrossed/></span><div><small>MASTER CONFIGURATION</small><h1>Mess Master</h1><p>Site-wise food (mess) deduction for HPC and Non-HPC salaries. The joining form's Food (Mess) Deduction, Mess Plan and payroll use these lines.</p></div></div>
  <p className="salary-locked"><Lock/>Approved master – a change is made in Payroll Management › Salary Scheme › Update New Salary Scheme and applies once the Director approves it.</p>
  <div className="shift-card salary-sites"><h2>Site-wise mess deduction master</h2><MessSiteTable/><p className="shift-footnote">{MESS_FOOTNOTE}</p></div>
  <div className="shift-card salary-sites"><h2>Mess plans (Jayant and Dudhichua)</h2>
   <MessPlanTable/>
   <p className="shift-footnote">A mess-plan site has no fixed rule: each worker's plan is chosen on the joining form (Mess Plan).</p></div>
 </section>;
}

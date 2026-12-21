import {useEffect,useRef,useState} from 'react';
import {ArrowLeftRight,Download,Lock,Pencil,Plus,Save,Trash2,Upload,UtensilsCrossed,X} from 'lucide-react';
import {api,downloadBlob} from './api';
import {excelAccept} from './excelFiles';
import ImportPreview from './smartPrint/ImportPreview';
import type {MessImport} from './messMasterImport';
import {siteDisplayName} from './siteNames';
import {DEFAULT_MESS_SITES,MESS_PLANS,applyMessMaster,shownMessSites,type MessPlan,type MessRule,type MessSite,type SavedMessMaster} from './salaryCalc';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import SmartSearchBox from './smartPrint/SmartSearchBox';
import {activeFilters,applySettings,listKey,type SpColumn,type SpRow} from './smartPrint/smartPrintModel';
import {SETTINGS_EVENT,readCurrent} from './smartPrint/smartPrintStore';
import './shift-master.css';
import './salary-scheme-master.css';

/* Mess Master (owner, 1 Dec 2026: "create a MESS Master in masters", then "make mess master editable", the rate to apply
   as soon as it is saved). Master Configuration › Mess Master shows the one site-wise food (mess) deduction master that
   the joining form's Food (Mess) Deduction, Mess Plan, Special Approval (food) and the salary preview read
   (DEFAULT_MESS_SITES / MESS_PLANS in salaryCalc.ts, replaced by the saved master from /api/config). A head office login
   (every site, Master Configuration) edits and saves it on the server (server/mess-master.mjs): every login takes it.

   One click on a heading sorts the view (sorting audit, 30 Nov 2026). A site's lines that stay together after the sort
   share one Site / Company cell; a rule column can split a site, and each part then shows its site. A site without
   rules (mess plan, no deduction) has no rule value and stays last on a rule column. The edit tables keep their order. */
type MessLine={S:MessSite;r:MessRule|null;key:string};
const messLines=(sites:MessSite[])=>shownMessSites(sites).flatMap<MessLine>(S=>S.plans||!S.rules.length?[{S,r:null,key:S.site}]:S.rules.map((r,ri)=>({S,r,key:S.site+ri})));
const MESS_COLUMNS=[['Site','site'],['Company','company'],['Category','category'],['Duty / rate type','duty'],['Designation','designation'],['Deduction','rate'],['Food','food'],['Remark','remark']] as const;
export const messCategory=(r:MessRule)=>r.category==='Camp'?'Camp (Non-local)':'Non-Camp (Local)';
export const messDuty=(r:MessRule)=>r.duty==='HPC'?'HPC Rate (8 hrs duty)':'Fixed Rate (12 hrs duty)';
const messValue=({S,r}:MessLine,key:string)=>key==='site'?siteDisplayName(S.site):key==='company'?S.company:!r?'':key==='category'?messCategory(r):key==='duty'?messDuty(r):key==='designation'?r.designation||'All designations':key==='rate'?r.rate||'':key==='food'?r.food:r.remark;
const planDeduction=(p:MessPlan)=>p.t==='none'?'No deduction':`₹${p.r} per ${p.t}`,planHow=(p:MessPlan)=>p.t==='day'?'Rate × paid days':p.t==='month'?'Fixed amount each month':'Food not taken';
const planValue=(p:MessPlan,key:string)=>key==='plan'?p.label:key==='rate'?(p.t==='none'?'':p.r):planHow(p);
/* Same label as the server gives a saved plan (planLabel in server/mess-master.mjs). */
const planLabel=(p:{t:MessPlan['t'];r:number})=>p.t==='none'?'No mess – food not taken':`₹${p.r} per ${p.t}${p.t==='month'?' (fixed)':''}`;
function MessPlanTable({plans}:{plans:MessPlan[]}){
 const{sorted,sort,onSort}=useTableSort(plans,planValue);
 return <div className="shift-table-wrap"><table aria-label="Mess plans"><thead><tr><SortableHeader label="Plan" sortKey="plan" sort={sort} onSort={onSort}/><SortableHeader label="Deduction" sortKey="rate" sort={sort} onSort={onSort}/><SortableHeader label="How it is worked out" sortKey="how" sort={sort} onSort={onSort}/></tr></thead><tbody>
  {sorted.map(p=><tr key={p.id}><td>{p.label}</td><td>{planDeduction(p)}</td><td>{planHow(p)}</td></tr>)}
 </tbody></table></div>;
}
const planText=(plans:MessPlan[]=MESS_PLANS)=>plans.filter(p=>p.t!=='none').map(p=>p.label).join(', ');

/* Read at render: the saved master replaces DEFAULT_MESS_SITES in place (applyMessMaster). `lines` shows only those
   lines (Smart Print's filter); a site's Site / Company cell is then made over its lines still shown. */
export function MessSiteTable({sites=DEFAULT_MESS_SITES,lines}:{sites?:MessSite[];lines?:MessLine[]}){
 const{sorted,sort,onSort}=useTableSort(lines??messLines(sites),messValue);
 return <div className="shift-table-wrap"><table aria-label="Site-wise mess deduction"><thead><tr>{MESS_COLUMNS.map(([label,key])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort}/>)}</tr></thead><tbody>
  {sorted.map((line,i)=>{const {S,r}=line,first=i===0||sorted[i-1].S!==S;let rows=1;if(first)while(sorted[i+rows]?.S===S)rows++;
   const head=first&&<><td rowSpan={rows}><b>{siteDisplayName(S.site)}</b></td><td rowSpan={rows}>{S.company}</td></>;
   if(S.plans)return <tr key={line.key} className="salary-site-first">{head}<td colSpan={6}><b>Mess plan – worker chooses:</b> {planText()}<small>Applies to HPC and Non-HPC, Camp and Non-Camp. Per day = rate × paid days · Per month = fixed amount.</small></td></tr>;
   if(!r)return <tr key={line.key} className="salary-site-first">{head}<td colSpan={6}>No deduction</td></tr>;
   return <tr key={line.key} className={first?'salary-site-first':''}>{head}<td>{messCategory(r)}</td><td>{messDuty(r)}</td><td>{r.designation||'All designations'}</td><td>{r.rate?`₹${r.rate} per ${r.per}`:'No deduction'}</td><td>{r.food}</td><td>{r.remark}</td></tr>;})}
 </tbody></table></div>;
}

/* Smart Print (owner, 1 Dec 2026: "add Smart Print to Mess Master"). The site table merges a site's Site / Company
   cell over its lines, so the automatic toolbar (SmartPrintEverywhere), which hides lines one by one, would break it
   when filtering. The table therefore has its own toolbar (data-smart-print="manual"): Smart Print reads one line per
   rule from the master (site repeated on every line, plus "Applies to salary type" and the deduction for 26 paid
   days), and Actions › Filter / search redraws the table with only the lines that pass. Columns and sort apply to the
   outputs; the on-screen order stays the heading sort. Download as Excel there is Download Excel (the layout Import
   Excel reads). The mess plans table has no merged cells and keeps the automatic toolbar. */
export const MESS_PRINT_DAYS=26;
export const MESS_PRINT_COLUMNS:SpColumn[]=[{key:'site',label:'Site'},{key:'company',label:'Company'},{key:'category',label:'Category'},
 {key:'duty',label:'Duty / rate type'},{key:'applies',label:'Applies to salary type'},{key:'deduction',label:'Deduction'},{key:'food',label:'Food'},
 {key:'remark',label:'Remark'},{key:'paidDays',label:`Deduction for ${MESS_PRINT_DAYS} paid days`}];
const rupees=(n:number)=>'₹'+n.toLocaleString('en-IN');
function printRow({S,r}:MessLine,plans:MessPlan[]):SpRow{
 const base={site:siteDisplayName(S.site),company:S.company};
 if(S.plans)return {...base,category:'Camp and Non-Camp',duty:'HPC and Non-HPC',applies:'HPC and Non-HPC',deduction:'Mess plan',food:'Allowed',
  remark:`Mess plan – worker chooses: ${planText(plans)}`,paidDays:'As per plan'};
 if(!r)return {...base,category:'',duty:'',applies:'All',deduction:'No deduction',food:'',remark:'',paidDays:rupees(0)};
 const special=r.duty==='Fixed'&&r.rate&&S.rules.filter(x=>x.duty==='Fixed'&&x.rate).length>1;
 return {...base,category:messCategory(r),duty:messDuty(r),applies:r.duty==='HPC'?'HPC':special?'Non-HPC (special approval)':'Non-HPC',
  deduction:r.rate?`₹${r.rate} per ${r.per}`:'No deduction',food:r.food,remark:r.remark,
  paidDays:rupees(!r.rate?0:r.per==='day'?Math.round(r.rate*MESS_PRINT_DAYS*100)/100:r.rate)};
}
/* Also on Salary Scheme Master's HPC / Non-HPC tabs (owner, 1 Dec 2026: "fix the same filter issue in Salary Scheme
   Master"). Each page has its own title, so its own filters (the list key is made from the title). Without `excel`
   the toolbar's Download as Excel is Smart Print's own. */
export function MessSiteSmartPrint({title='Site-wise mess deduction',subtitle='Master Configuration › Mess Master',excel}:{title?:string;subtitle?:string;excel?:()=>Promise<void>}){
 const[,setVersion]=useState(0);
 useEffect(()=>{const changed=()=>setVersion(n=>n+1);window.addEventListener(SETTINGS_EVENT,changed);return()=>window.removeEventListener(SETTINGS_EVENT,changed);},[]);
 const list=listKey(title,MESS_PRINT_COLUMNS);
 const lines=messLines(DEFAULT_MESS_SITES),rows=lines.map(line=>printRow(line,MESS_PLANS));
 const settings=readCurrent(list,MESS_PRINT_COLUMNS);
 const filtering=Boolean(settings&&(activeFilters(settings.filters).length||settings.search.trim()));
 const keep=filtering?new Set(applySettings(rows,MESS_PRINT_COLUMNS,{...settings!,sort:null})):null;
 const shown=keep?lines.filter((_,index)=>keep.has(rows[index])):lines;
 return <div data-smart-print="manual">
  <div className="smart-print-anchor"><SmartSearchBox title={title} list={list} shown={shown.length} total={lines.length}/>
  <SmartPrintToolbar title={title} subtitle={subtitle} list={list} columns={MESS_PRINT_COLUMNS}
   read={()=>({columns:MESS_PRINT_COLUMNS,rows})} count={{shown:shown.length,total:lines.length}} excel={excel}
   note={`Deduction for ${MESS_PRINT_DAYS} paid days: per day = rate × paid days, per month = fixed amount.`}/></div>
  {shown.length?<MessSiteTable lines={shown}/>:<p className="shift-help">No lines match the search or filters. Actions › Reset table shows every line.</p>}
 </div>;
}

/* Import with filter: one line per site and mess plan of the file (messMasterImport.ts). */
const IMPORT_COLUMNS:SpColumn[]=[{key:'kind',label:'Type'},{key:'name',label:'Site / plan'},{key:'company',label:'Company'},{key:'rows',label:'Lines in file'},{key:'status',label:'Status'},{key:'changes',label:'Changes'}];

export const MESS_FOOTNOTE='At Sasti OB the ₹100 / ₹70 Fixed-rate rows are individually approved rates offered as "Special Approval (food)" on the joining form. Mess does not apply to Standard schemes.';

type Saved={master:SavedMessMaster|null;version:number;updatedBy:string;updatedAt:string;canWrite:boolean};
const copy=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));
const NEW_RULE:MessRule={category:'Camp',duty:'HPC',designation:'',rate:null,per:'day',food:'Allowed',remark:''};
const when=(value:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const amount=(value:string)=>value.trim()===''?null:Number(value);

/* The edit tables: a saved site keeps its name (the joining form stores the site by name), a saved plan stays (forms
   store its code). The server checks both again, and that Sasti's special approval rates are not removed. */
function MessEditor({draft,setDraft,savedSites,savedPlans}:{draft:SavedMessMaster;setDraft:(d:SavedMessMaster)=>void;savedSites:Set<string>;savedPlans:Set<string>}){
 const setSite=(i:number,p:Partial<MessSite>)=>setDraft({...draft,sites:draft.sites.map((s,j)=>j===i?{...s,...p}:s)});
 const setRule=(si:number,ri:number,p:Partial<MessRule>)=>setSite(si,{rules:draft.sites[si].rules.map((r,j)=>j===ri?{...r,...p}:r)});
 const setPlan=(i:number,p:Partial<MessPlan>)=>setDraft({...draft,plans:draft.plans.map((x,j)=>{if(j!==i)return x;const next={...x,...p};return {...next,label:planLabel(next)};})});
 const nextPlanId=()=>{let n=1;while(draft.plans.some(p=>p.id==='P'+n))n++;return 'P'+n;};
 return <>
  <div className="shift-card salary-sites"><h2>Site-wise mess deduction master</h2><div className="shift-table-wrap"><table aria-label="Edit site-wise mess deduction" data-smart-print="print"><thead><tr><th>Site</th><th>Company</th><th>Category</th><th>Duty / rate type</th><th>Designation</th><th>Deduction (₹)</th><th>Per</th><th>Food</th><th>Remark</th><th>Actions</th></tr></thead><tbody>
   {draft.sites.map((S,si)=>{const kept=savedSites.has(S.site.toLowerCase()),final=siteDisplayName(S.site),again=draft.sites.findIndex(x=>siteDisplayName(x.site)===final)<si,label=(again?`${final} (saved as ${S.site}, old forms)`:final)||`site ${si+1}`;
    const rows=S.plans?1:Math.max(S.rules.length,1);
    const head=<><td rowSpan={rows}>{kept?<b title="A saved site keeps its name: joining forms store the site by name.">{label}</b>:<input aria-label={`Site name, line ${si+1}`} value={S.site} placeholder="Site name" onChange={e=>setSite(si,{site:e.target.value})}/>}
      <label className="mess-plan-switch"><input type="checkbox" checked={S.plans} onChange={e=>setSite(si,{plans:e.target.checked,rules:e.target.checked?[]:S.rules})}/> Mess plan site</label></td>
     <td rowSpan={rows}><input aria-label={`Company of ${label}`} value={S.company} onChange={e=>setSite(si,{company:e.target.value})}/></td></>;
    const siteActions=<><button type="button" className="shift-remove" aria-label={`Add rule to ${label}`} onClick={()=>setSite(si,{rules:[...S.rules,{...NEW_RULE}]})}><Plus/></button>
     <button type="button" className="shift-remove" aria-label={`Remove site ${label}`} onClick={()=>{if(!kept||window.confirm(`Remove ${label} from the Mess Master? Employees of this site will get no mess deduction.`))setDraft({...draft,sites:draft.sites.filter((_,j)=>j!==si)});}}><Trash2/></button></>;
    if(S.plans)return <tr key={si} className="salary-site-first">{head}<td colSpan={7}><b>Mess plan – worker chooses:</b> {planText(draft.plans)}</td><td className="salary-site-actions"><button type="button" className="shift-remove" aria-label={`Remove site ${label}`} onClick={()=>{if(!kept||window.confirm(`Remove ${label} from the Mess Master? Employees of this site will get no mess deduction.`))setDraft({...draft,sites:draft.sites.filter((_,j)=>j!==si)});}}><Trash2/></button></td></tr>;
    if(!S.rules.length)return <tr key={si} className="salary-site-first">{head}<td colSpan={7}>No rules – no deduction</td><td className="salary-site-actions">{siteActions}</td></tr>;
    return S.rules.map((r,ri)=>{const at=`${label} rule ${ri+1}`;
     return <tr key={si+'-'+ri} className={ri===0?'salary-site-first':''}>{ri===0&&head}
      <td><select aria-label={`Category, ${at}`} value={r.category} onChange={e=>setRule(si,ri,{category:e.target.value as MessRule['category']})}><option value="Camp">Camp (Non-local)</option><option value="NonCamp">Non-Camp (Local)</option></select></td>
      <td><select aria-label={`Duty, ${at}`} value={r.duty} onChange={e=>setRule(si,ri,{duty:e.target.value as MessRule['duty']})}><option value="HPC">HPC Rate (8 hrs duty)</option><option value="Fixed">Fixed Rate (12 hrs duty)</option></select></td>
      <td><input aria-label={`Designation, ${at}`} value={r.designation||''} placeholder="All designations" onChange={e=>setRule(si,ri,{designation:e.target.value})}/><small>Comma-separated</small></td>
      <td><input aria-label={`Deduction, ${at}`} type="number" min={0} step={0.5} placeholder="No deduction" value={r.rate??''} onChange={e=>setRule(si,ri,{rate:amount(e.target.value)})}/></td>
      <td><select aria-label={`Per, ${at}`} value={r.per} disabled={!r.rate} onChange={e=>setRule(si,ri,{per:e.target.value as MessRule['per']})}><option value="day">Per day</option><option value="month">Per month</option></select></td>
      <td><select aria-label={`Food, ${at}`} value={r.food} onChange={e=>setRule(si,ri,{food:e.target.value as MessRule['food']})}><option>Allowed</option><option>Not Allowed</option></select></td>
      <td><input aria-label={`Remark, ${at}`} value={r.remark} onChange={e=>setRule(si,ri,{remark:e.target.value})}/></td>
      <td className="salary-site-actions">{ri===0&&siteActions}<button type="button" className="shift-remove" aria-label={`Remove ${at}`} onClick={()=>setSite(si,{rules:S.rules.filter((_,j)=>j!==ri)})}><X/></button></td></tr>;});})}
  </tbody></table></div>
  <div className="salary-site-foot"><button type="button" className="shift-remove salary-btn" onClick={()=>setDraft({...draft,sites:[...draft.sites,{site:'',company:'CMLL',plans:false,rules:[{...NEW_RULE}]}]})}><Plus/>Add site</button></div>
  <p className="shift-footnote">Blank designation = all designations. A matching designation rule wins before the general rule. Blank deduction = no deduction. {MESS_FOOTNOTE} Keep their number: they are saved on the joining forms by their place in the list.</p></div>

  <div className="shift-card salary-sites"><h2>Mess plans (mess-plan sites)</h2><div className="shift-table-wrap"><table aria-label="Edit mess plans" data-smart-print="print"><thead><tr><th>Plan</th><th>Deduction (₹)</th><th>Per</th><th>Actions</th></tr></thead><tbody>
   {draft.plans.map((p,i)=><tr key={p.id}><td>{p.label}<small> · code {p.id}</small></td>
    {p.id==='NO'?<td colSpan={2}>No deduction</td>:<><td><input aria-label={`Rate of plan ${p.id}`} type="number" min={0} step={0.5} value={p.r} onChange={e=>setPlan(i,{r:Number(e.target.value)})}/></td>
     <td><select aria-label={`Per, plan ${p.id}`} value={p.t} onChange={e=>setPlan(i,{t:e.target.value as MessPlan['t']})}><option value="day">Per day</option><option value="month">Per month</option></select></td></>}
    <td className="salary-site-actions">{!savedPlans.has(p.id)&&p.id!=='NO'?<button type="button" className="shift-remove" aria-label={`Remove plan ${p.id}`} onClick={()=>setDraft({...draft,plans:draft.plans.filter((_,j)=>j!==i)})}><Trash2/></button>:<small>Kept (on joining forms)</small>}</td></tr>)}
  </tbody></table></div>
  <div className="salary-site-foot"><button type="button" className="shift-remove salary-btn" onClick={()=>{const p={id:nextPlanId(),t:'day' as const,r:100};setDraft({...draft,plans:[...draft.plans.filter(x=>x.id!=='NO'),{...p,label:planLabel(p)},...draft.plans.filter(x=>x.id==='NO')]});}}><Plus/>Add plan</button></div></div>
 </>;
}

/* Other Masters (owner, 2 Dec 2026: "create a main tab before administrator setting as -- other masters and make the
   mess inside it", with an Import / Export tab with smart filter). view 'master' is Other Masters › Mess Master: the
   tables and Edit. view 'transfer' is Other Masters › Import / Export: Export (the site table with Smart Print's
   filter, search and Print/Export, the plans, Download Excel of the whole master) and Import Excel with the filter
   preview, then the list of changes and Save Mess Master. Both views read and save the same master. */
export default function MessMaster({grant,view='master'}:{grant?:string;view?:'master'|'transfer'}){
 const transfer=view==='transfer';
 const[saved,setSaved]=useState<Saved|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[draft,setDraft]=useState<SavedMessMaster|null>(null),[busy,setBusy]=useState(false),[,setShown]=useState(0);
 useEffect(()=>{if(!grant)return;let live=true;
  api<Saved>(grant,'mess-master').then(result=>{if(!live)return;if(result.master)applyMessMaster(result.master);setSaved(result);setShown(n=>n+1);}).catch(e=>{if(live)setError((e as Error).message);});
  return()=>{live=false;};},[grant]);
 const canWrite=Boolean(grant&&saved?.canWrite);
 const savedSites=new Set(DEFAULT_MESS_SITES.map(s=>s.site.toLowerCase())),savedPlans=new Set(MESS_PLANS.map(p=>p.id));
 /* Download Excel (owner, 1 Dec 2026): the master on screen, with the deduction for the paid days (messMasterExcel.ts). */
 const[downloading,setDownloading]=useState(false);
 async function downloadExcel(){
  setDownloading(true);setError('');
  try{const {messMasterExcel}=await import('./messMasterExcel');
   const data=await messMasterExcel({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS,updatedBy:saved?.updatedBy,updatedAt:saved?.updatedAt});
   const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
   downloadBlob(`Mess-Master-${day}.xlsx`,new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));}
  catch(e){setError('The Excel file could not be made: '+(e as Error).message);}finally{setDownloading(false);}
 }
 /* Import Excel (owner, 1 Dec 2026), then import with filter (owner, 1 Dec 2026: "add import with filter to Mess
    Master"): the Download Excel layout opens in ImportPreview with one line per site and mess plan of the file (never
    one rule: unticking a rule would drop it). The sites and plans shown and ticked fill the editor with the list of
    what they change; the others stay as they are. Nothing is saved until Save Mess Master (messMasterImport.ts). */
 const[imported,setImported]=useState<{file:string;changes:string[];kept:string[];skipped:string[]}|null>(null),[reading,setReading]=useState(false);
 const[preview,setPreview]=useState<{file:string;result:MessImport}|null>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 async function importExcel(file:File){
  setError('');setMessage('');
  if(!/\.xlsx?$/i.test(file.name)){setError('Choose an Excel file (.xlsx or .xls).');return;}
  if(file.size>1_500_000){setError('Choose an Excel file smaller than 1.5 MB.');return;}
  setReading(true);
  try{const {readMessMasterExcel}=await import('./messMasterImport');
   setPreview({file:file.name,result:await readMessMasterExcel(await file.arrayBuffer(),{sites:DEFAULT_MESS_SITES,plans:MESS_PLANS})});}
  catch(e){setError(`${file.name} was not imported: ${(e as Error).message}`);}
  finally{setReading(false);if(fileInput.current)fileInput.current.value='';}
 }
 async function importChosen(indexes:number[]){
  if(!preview)return;
  const {applyMessImport}=await import('./messMasterImport');
  const chosen=indexes.map(index=>preview.result.units[index]);
  const {master,changes}=applyMessImport({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS},chosen);
  const skipped=preview.result.units.filter(unit=>!chosen.includes(unit)&&unit.changes.length).map(unit=>unit.name);
  setDraft(master);setImported({file:preview.file,changes,kept:preview.result.kept,skipped});setPreview(null);
 }
 async function save(){
  if(!grant||!draft||!saved)return;
  setBusy(true);setError('');setMessage('');
  try{const result=await api<Saved>(grant,'mess-master','POST',{...draft,version:saved.version});
   if(result.master)applyMessMaster(result.master);setSaved(result);setDraft(null);setImported(null);setMessage('Mess Master saved. The new rates apply to every login and new joining forms from now on.');}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="shift-master salary-scheme" aria-label={transfer?'Mess Master Import / Export':'Mess Master'}>
  <div className="shift-title"><span className="shift-icon">{transfer?<ArrowLeftRight/>:<UtensilsCrossed/>}</span><div><small>OTHER MASTERS</small><h1>{transfer?'Import / Export':'Mess Master'}</h1><p>{transfer
    ?'Export the Mess Master with Smart Print filters, or import the Download Excel file with the filter preview. Nothing is saved until Save Mess Master.'
    :"Site-wise food (mess) deduction for HPC and Non-HPC salaries. The joining form's Food (Mess) Deduction, Mess Plan and the salary calculation use these lines."}</p></div>
   {!draft&&<div className="row-actions">{transfer?<><button type="button" className="shift-add" disabled={downloading} onClick={()=>void downloadExcel()}><Download size={16}/>{downloading?'Preparing…':'Download Excel'}</button>
    {canWrite&&<><button type="button" className="shift-add primary" disabled={reading} onClick={()=>fileInput.current?.click()}><Upload size={16}/>{reading?'Reading…':'Import Excel'}</button>
     <input ref={fileInput} type="file" accept={excelAccept} hidden aria-label="Mess Master Excel file" onChange={event=>{const file=event.target.files?.[0];if(file)void importExcel(file);}}/></>}</>
    :canWrite&&<button type="button" className="shift-add primary" onClick={()=>{setMessage('');setImported(null);setDraft(copy({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS}));}}><Pencil size={16}/>Edit</button>}</div>}</div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  {preview&&<ImportPreview title="Mess Master" fileName={preview.file} columns={IMPORT_COLUMNS} unit={['site or plan','sites and plans']}
   rows={preview.result.units.map(unit=>({kind:unit.kind==='site'?'Site':'Mess plan',name:unit.name,company:unit.company,rows:unit.rows,status:unit.status,changes:unit.changes.join('; ')||'No change'}))}
   problems={preview.result.problems.map(problem=>({where:problem.where,name:problem.name,message:problem.message}))}
   notes={[`One line per site and mess plan: a site ticked takes all its lines in the file; a site or plan left out stays exactly as it is. The chosen ones are listed with their changes; nothing is saved until Save Mess Master.`,
    preview.result.kept.length?`Not in the file, kept as they are: ${preview.result.kept.join(', ')}.`:'']}
   onImport={async indexes=>importChosen(indexes)} onClose={()=>setPreview(null)}/>}
  {!draft&&<p className="salary-locked"><Lock/>{saved?.updatedAt?`Last changed by ${saved.updatedBy} on ${when(saved.updatedAt)}. `:''}{transfer
   ?(canWrite?'Import Excel reads the Download Excel file; the sites and plans you tick are saved only when you press Save Mess Master.':'Only a head office login (every site) can import into the Mess Master; every login can export.')
   :(canWrite?'Press Edit to change a rate; it applies as soon as it is saved. Import and export are under Other Masters › Import / Export.':'Only a head office login (every site) can change the Mess Master.')}</p>}
  {draft?<>
   {imported&&<div className="shift-card salary-sites" role="region" aria-label="Imported from Excel"><h2>Imported from {imported.file}</h2>
    <p className="shift-help">Nothing is saved yet. {transfer?'Check the changes below':'Check the lines below'}, then press Save Mess Master; Cancel leaves the master as it is.</p>
    {imported.changes.length?<><p><b>{imported.changes.length} change{imported.changes.length===1?'':'s'}:</b></p><ul className="salary-changes">{imported.changes.map(change=><li key={change}>{change}</li>)}</ul></>:<p>The file holds the same rates as the master: nothing changes.</p>}
    {imported.skipped.length>0&&<p className="shift-footnote">Not chosen in the import, kept as they are: {imported.skipped.join(', ')}.</p>}
    {imported.kept.length>0&&<p className="shift-footnote">Not in the file, kept as they are: {imported.kept.join(', ')}.</p>}</div>}
   {!transfer&&<MessEditor draft={draft} setDraft={setDraft} savedSites={savedSites} savedPlans={savedPlans}/>}
   <div className="salary-site-foot"><button type="button" className="shift-add primary" disabled={busy} onClick={()=>void save()}><Save size={16}/>{busy?'Saving…':'Save Mess Master'}</button><button type="button" className="shift-remove salary-btn" disabled={busy} onClick={()=>{setDraft(null);setImported(null);setError('');}}><X/>Cancel</button></div>
  </>:transfer?<>
   <div className="shift-card salary-sites" role="region" aria-label="Export"><h2>Export – site-wise mess deduction</h2>
    <p className="shift-help">Smart filter: Actions › Filter, search and Columns choose the lines; Print/Export › Download as PDF, Download as Excel or Smart Print gives them. Download Excel (above) gives the whole master in the layout Import Excel reads.</p>
    <MessSiteSmartPrint title="Import / Export – site-wise mess deduction" subtitle="Other Masters › Import / Export" excel={downloadExcel}/><p className="shift-footnote">{MESS_FOOTNOTE}</p></div>
   <div className="shift-card salary-sites"><h2>Export – mess plans</h2><MessPlanTable plans={MESS_PLANS}/></div>
  </>:<>
   <div className="shift-card salary-sites"><h2>Site-wise mess deduction master</h2><MessSiteSmartPrint excel={downloadExcel}/><p className="shift-footnote">{MESS_FOOTNOTE}</p></div>
   <div className="shift-card salary-sites"><h2>Mess plans (mess-plan sites)</h2>
    <MessPlanTable plans={MESS_PLANS}/>
    <p className="shift-footnote">A mess-plan site has no fixed rule: each worker's plan is chosen on the joining form (Mess Plan).</p></div>
  </>}
 </section>;
}

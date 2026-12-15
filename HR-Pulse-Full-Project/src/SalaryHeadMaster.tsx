import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {Download,ListPlus,RefreshCw,Search,Upload} from 'lucide-react';
import {api} from './api';
import {evaluateHeads,entryOn,type SalaryHead} from '../server/salary-head-rules.mjs';
import {downloadSample,readSalaryHeadSheet,type SheetLine} from './salaryHeadExcel';
import {excelAccept} from './excelFiles';
import ImportPreview,{type ImportProblem} from './smartPrint/ImportPreview';
import type {SpColumn} from './smartPrint/smartPrintModel';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';
import './salary-head-master.css';
import {siteIdChoices} from './offeredSites';

/* Salary Head Master (owner, 2 Dec 2026, with the old ERP's Employee Salary form: "create this master where user needs
   to fill the salary heads like mess", "i need it site wise and need to add other heads also...provision for adding new
   heads"). Other Masters › Salary Head Master. HR fills each site's HPC values once per skill category and effective
   date; every HPC person of the site takes them. Employee Salary is only for a person paid differently. The server
   checks everything again (server/salary-heads.mjs); formulas are evaluated by the same code (salary-head-rules.mjs). */
type Site={id:string;name:string};
type Skill={code:string;label:string};
type Entry={id:string;entryNo:string;scope:'site'|'employee';siteId:string;site:string;category:string;employeeId:string;employeeNumber:string;name:string;
 effectiveFrom:string;arrearFrom:string;heads:Record<string,string>;remark:string;addedBy:string;addedAt:string;cancelledBy:string;cancelledAt:string|null;cancelReason:string;inForce?:boolean;upcoming?:boolean};
type Config={heads:SalaryHead[];sites:Site[];skills:Skill[];today:string;canManageHeads:boolean};
type Person={employeeId:string;name:string;site:string;siteId:string;designation:string;status:string;skill:string;scheme:string;
 current:{values:Record<string,number>;errors:Record<string,string>;from:Record<string,string>}|null};
export const salaryHeadTabs=['Salary Heads','Site-wise HPC Values','Employee Salary'] as const;
type Tab=typeof salaryHeadTabs[number];

const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'';
const money=(value:number|undefined)=>value===undefined?'':value.toLocaleString('en-IN',{maximumFractionDigits:2});
const sum=(values:Record<string,number>,heads:SalaryHead[],type:'Earning'|'Deduction')=>heads.filter(h=>h.type===type).reduce((a,h)=>a+(values[h.code]??0),0);
const blankHead={code:'',name:'',type:'Earning',per:'day',remark:''};

export default function SalaryHeadMaster({grant}:{grant:string}){
 const[config,setConfig]=useState<Config|null>(null),[tab,setTab]=useState<Tab>('Site-wise HPC Values');
 const[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 async function load(){
  setError('');
  try{setConfig(await api<Config>(grant,'salary-heads'));}catch(e){setError((e as Error).message);}
 }
 useEffect(()=>{void load();},[grant]);
 const say=(text:string)=>{setMessage(text);setError('');};
 const run=async(work:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setMessage('');try{await work();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 return <section className="shift-master salary-head-master" aria-labelledby="salary-head-title">
  <div className="shift-title"><span className="shift-icon"><ListPlus/></span><div><small>OTHER MASTERS</small><h1 id="salary-head-title">Salary Head Master</h1>
   <p>The salary heads, and their HPC values site-wise for each skill category from an effective date. Every HPC person of a site takes the values of their category, so nobody fills them person by person. Employee Salary is only for a person paid differently from the site's values.</p></div></div>
  <div className="module-tabs" aria-label="Salary Head Master tabs">
   {salaryHeadTabs.map(item=><button type="button" key={item} className={tab===item?'selected':''} aria-pressed={tab===item} onClick={()=>{setTab(item);setMessage('');setError('');}}>{item}</button>)}
   <button type="button" className="shift-refresh" aria-label="Refresh the Salary Head Master" disabled={busy} onClick={()=>void load()}><RefreshCw/></button>
  </div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  {!config?<p>Loading…</p>:tab==='Salary Heads'?<HeadsTab grant={grant} config={config} busy={busy} run={run} say={say} onHeads={heads=>setConfig({...config,heads})}/>
   :tab==='Site-wise HPC Values'?<SiteTab grant={grant} config={config} busy={busy} run={run} say={say}/>
   :<EmployeeTab grant={grant} config={config} busy={busy} run={run} say={say}/>}
 </section>;
}

type TabProps={grant:string;config:Config;busy:boolean;run:(work:()=>Promise<void>)=>Promise<void>;say:(text:string)=>void};

function HeadsTab({grant,config,busy,run,say,onHeads}:TabProps&{onHeads:(heads:SalaryHead[])=>void}){
 const[draft,setDraft]=useState(blankHead),[editing,setEditing]=useState('');
 const set=(key:keyof typeof blankHead)=>(event:{target:{value:string}})=>setDraft(current=>({...current,[key]:event.target.value}));
 const save=(event:FormEvent)=>{event.preventDefault();void run(async()=>{
  const result=await api<{heads:SalaryHead[]}>(grant,'salary-heads','POST',{action:'head',isNew:!editing,...draft,code:editing||draft.code});
  onHeads(result.heads);say(`${(editing||draft.code).toUpperCase()} – ${draft.name} is saved.`);setDraft(blankHead);setEditing('');
 });};
 const toggle=(head:SalaryHead)=>void run(async()=>{
  const result=await api<{heads:SalaryHead[]}>(grant,'salary-heads','POST',{action:'headActive',code:head.code,active:!head.active});
  onHeads(result.heads);say(`${head.code} is switched ${head.active?'off: it is no longer offered for new entries; saved entries keep it':'on'}.`);
 });
 const{sorted,sort,onSort}=useTableSort(config.heads,(h,key)=>h[key as keyof SalaryHead] as string|number);
 return <div className="shift-grid">
  <section className="shift-card"><h2>Salary heads</h2>
   <div className="table-scroll" role="region" aria-label="Salary heads" tabIndex={0}><table>
    <thead><tr><th scope="col">S.No.</th>
     {([['Salary Head Name','name'],['Word for Formula','code'],['Type','type'],['Per','per'],['Remark','remark']] as const).map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}
     <th scope="col">Status</th>{config.canManageHeads&&<th scope="col">Actions</th>}</tr></thead>
    <tbody>{sorted.map((h,i)=><tr key={h.code} className={h.active?'':'salary-head-off'}><td>{i+1}</td><td>{h.name}</td><td><code>{h.code}</code></td><td>{h.type}</td><td>per {h.per}</td><td>{h.remark}</td>
     <td>{h.active?'Active':'Switched off'}</td>
     {config.canManageHeads&&<td><button type="button" disabled={busy} onClick={()=>{setEditing(h.code);setDraft({code:h.code,name:h.name,type:h.type,per:h.per,remark:h.remark||''});}}>Edit</button>{' '}
      <button type="button" disabled={busy} onClick={()=>toggle(h)}>{h.active?'Switch off':'Switch on'}</button></td>}</tr>)}</tbody>
   </table></div>
   <p className="shift-help">A head is never deleted, because saved entries name it: switch it off to stop offering it.</p>
  </section>
  {config.canManageHeads?<form className="shift-card" onSubmit={save} aria-label={editing?`Edit head ${editing}`:'Add a salary head'}>
   <h2>{editing?`Edit ${editing}`:'Add a new head'}</h2>
   <div className="shift-fields">
    <label>Salary head name<input value={draft.name} onChange={set('name')} maxLength={60} required placeholder="House Rent Allowance"/></label>
    <label>Word for Formula<input value={editing||draft.code} onChange={set('code')} disabled={!!editing} maxLength={20} required placeholder="HRA"/></label>
    <label>Type<select value={draft.type} onChange={set('type')}><option>Earning</option><option>Deduction</option><option value="Reference">Reference (shown, not paid)</option></select></label>
    <label>Per<select value={draft.per} onChange={set('per')}><option value="day">per day</option><option value="month">per month</option></select></label>
    <label>Remark<input value={draft.remark} onChange={set('remark')} maxLength={200}/></label>
   </div>
   <p className="shift-help">A Reference head (such as GOVBASIC) is shown and can be used in formulas, but payroll never pays or deducts it. The Word for Formula is how other heads use it in a formula (HRA = BASIC * 5 / 100). It cannot be changed once saved.</p>
   <button type="submit" className="shift-add" disabled={busy}>{editing?'Save head':'Add head'}</button>
   {editing&&<button type="button" disabled={busy} onClick={()=>{setEditing('');setDraft(blankHead);}}>Cancel edit</button>}
  </form>:<p className="shift-help">Only a head office login (every site) adds or changes heads.</p>}
 </div>;
}

/** The grid of the old ERP's form: Salary Head Name, Word for Formula, Previous Value or Formula, New Value or Formula, both evaluated. */
function HeadGrid({heads,previous,values,onChange,label,blankMeans}:{heads:SalaryHead[];previous:Record<string,string>;values:Record<string,string>;
 onChange:(code:string,value:string)=>void;label:string;blankMeans:string}){
 const shown=heads.filter(h=>h.active||previous[h.code]!==undefined||values[h.code]);
 const before=evaluateHeads(previous),after=evaluateHeads(Object.fromEntries(Object.entries({...previous,...values}).filter(([,v])=>String(v).trim())));
 return <div className="table-scroll" role="region" aria-label={label} tabIndex={0}><table className="salary-head-grid">
  <thead><tr><th scope="col">S.No.</th><th scope="col">Salary Head Name</th><th scope="col">Word for Formula</th><th scope="col">Previous Value or Formula</th>
   <th scope="col">New Value or Formula</th><th scope="col">Prev. Pay Scale</th><th scope="col">New Pay Scale</th></tr></thead>
  <tbody>{shown.map((h,i)=><tr key={h.code}><td>{i+1}</td><td>{h.name} <small>({h.type}, per {h.per})</small></td><td><code>{h.code}</code></td><td>{previous[h.code]??''}</td>
   <td><input aria-label={`New value of ${h.name}`} value={values[h.code]??''} placeholder={blankMeans} onChange={event=>onChange(h.code,event.target.value)}/>
    {after.errors[h.code]&&String(values[h.code]??'').trim()&&<small className="error">{after.errors[h.code]}</small>}</td>
   <td className="num">{money(before.values[h.code])}</td><td className="num">{after.errors[h.code]?'—':money(after.values[h.code])}</td></tr>)}</tbody>
  <tfoot><tr><td colSpan={5}>Total earnings{heads.some(h=>h.type==='Deduction')?' (less deductions)':''}</td>
   <td className="num">{money(sum(before.values,heads,'Earning')-sum(before.values,heads,'Deduction'))}</td>
   <td className="num">{money(sum(after.values,heads,'Earning')-sum(after.values,heads,'Deduction'))}</td></tr></tfoot>
 </table></div>;
}

function EntryList({entries,heads,busy,onCancel,showCancelled,setShowCancelled,employee}:{entries:Entry[];heads:SalaryHead[];busy:boolean;onCancel:(entry:Entry)=>void;
 showCancelled:boolean;setShowCancelled:(on:boolean)=>void;employee?:boolean}){
 const name=(code:string)=>heads.find(h=>h.code===code)?.code||code;
 const{sorted,sort,onSort}=useTableSort(entries,(e,key)=>e[key as keyof Entry] as string);
 const columns:[string,keyof Entry][]=employee?[['Entry No','entryNo'],['Employee ID','employeeId'],['Name','name'],['Site','site'],['Category','category'],['Salary Effective','effectiveFrom'],['Arrear Effective','arrearFrom']]
  :[['Entry No','entryNo'],['Site','site'],['Category','category'],['Salary Effective','effectiveFrom'],['Arrear Effective','arrearFrom']];
 return <section className="shift-card"><h2>{employee?'Employee salary entries':'Saved site entries'}</h2>
  <label className="shift-check"><input type="checkbox" checked={showCancelled} onChange={event=>setShowCancelled(event.target.checked)}/> Show cancelled</label>
  <div className="table-scroll" role="region" aria-label={employee?'Employee salary entries':'Site entries'} tabIndex={0}><table>
   <thead><tr>{columns.map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}
    <th scope="col">Heads</th><th scope="col">Remark</th><th scope="col">Status</th><SortableHeader scope="col" label="Added by" sortKey="addedBy" sort={sort} onSort={onSort}/><th scope="col">Actions</th></tr></thead>
   <tbody>{sorted.length?sorted.map(e=><tr key={e.id} className={e.cancelledAt?'salary-head-off':''}>
    {columns.map(([,key])=><td key={key}>{key==='effectiveFrom'||key==='arrearFrom'?dmy(String(e[key]??'')):String(e[key]??'')}</td>)}
    <td>{Object.entries(e.heads).map(([code,value])=>`${name(code)} ${value}`).join(' · ')}</td><td>{e.remark}</td>
    <td>{e.cancelledAt?`Cancelled by ${e.cancelledBy}: ${e.cancelReason}`:e.inForce?'In force':e.upcoming?'From '+dmy(e.effectiveFrom):'Replaced by a later entry'}</td><td>{e.addedBy}</td>
    <td>{!e.cancelledAt&&<button type="button" disabled={busy} onClick={()=>onCancel(e)}>Cancel</button>}</td></tr>)
    :<tr><td colSpan={columns.length+5} className="shift-empty">No entry yet.</td></tr>}</tbody>
  </table></div>
 </section>;
}

function useEntries(grant:string,kind:'site'|'employee',siteId:string){
 const[entries,setEntries]=useState<Entry[]>([]),[showCancelled,setShowCancelled]=useState(false),[loadError,setLoadError]=useState('');
 async function reload(){
  try{setEntries((await api<{entries:Entry[]}>(grant,`salary-heads?entries=${kind}&site=${encodeURIComponent(siteId)}${showCancelled?'&cancelled=1':''}`)).entries);setLoadError('');}
  catch(e){setLoadError((e as Error).message);}
 }
 useEffect(()=>{void reload();},[grant,kind,siteId,showCancelled]);
 return {entries,showCancelled,setShowCancelled,reload,loadError};
}

function CancelBox({entry,busy,onDone,onClose}:{entry:Entry;busy:boolean;onDone:(reason:string)=>void;onClose:()=>void}){
 const[reason,setReason]=useState('');
 return <div className="shift-confirm" role="dialog" aria-label={`Cancel entry ${entry.entryNo}`}>
  <p>Cancel {entry.entryNo} ({entry.name||`${entry.site}, category ${entry.category}`}, from {dmy(entry.effectiveFrom)})? It stays under Show cancelled.</p>
  <label>Reason<input value={reason} onChange={event=>setReason(event.target.value)} maxLength={500}/></label>
  <button type="button" disabled={busy||reason.trim().length<5} onClick={()=>onDone(reason)}>Cancel entry</button> <button type="button" onClick={onClose}>Keep it</button>
 </div>;
}

const IMPORT_COLUMNS:SpColumn[]=[{key:'row',label:'Row'},{key:'site',label:'Site'},{key:'category',label:'Category'},{key:'effectiveFrom',label:'Salary Effective'},
 {key:'arrearFrom',label:'Arrear Effective'},{key:'heads',label:'Heads'},{key:'remark',label:'Remark'}];

function SiteTab({grant,config,busy,run,say}:TabProps){
 const[siteId,setSiteId]=useState(config.sites.length===1?config.sites[0].id:''),[category,setCategory]=useState('C');
 const[effectiveFrom,setEffectiveFrom]=useState(config.today),[arrearFrom,setArrearFrom]=useState(''),[remark,setRemark]=useState('');
 const[values,setValues]=useState<Record<string,string>>({}),[cancelling,setCancelling]=useState<Entry|null>(null);
 const[importing,setImporting]=useState<{file:string;lines:SheetLine[];placed:(SheetLine&{siteId:string})[];problems:ImportProblem[];notes:string[]}|null>(null);
 const list=useEntries(grant,'site',siteId);
 const live=useMemo(()=>list.entries.filter(e=>!e.cancelledAt&&e.siteId===siteId&&e.category===category),[list.entries,siteId,category]);
 const previous=entryOn(live,effectiveFrom||config.today)?.heads||{};
 const site=config.sites.find(s=>s.id===siteId);
 const save=(event:FormEvent)=>{event.preventDefault();void run(async()=>{
  const heads=Object.fromEntries(Object.entries({...previous,...values}).filter(([,v])=>String(v).trim()));
  const result=await api<{entryNo:string}>(grant,'salary-heads','POST',{action:'site',siteId,category,effectiveFrom,arrearFrom,remark,heads});
  say(`${result.entryNo} saved: ${site?.name}, category ${category}, from ${dmy(effectiveFrom)}. Every HPC person of category ${category} there takes these values from that date.`);
  setValues({});setRemark('');await list.reload();
 });};
 const cancel=(reason:string)=>void run(async()=>{
  await api(grant,'salary-heads','POST',{action:'cancel',id:cancelling!.id,reason});say(`${cancelling!.entryNo} is cancelled.`);setCancelling(null);await list.reload();
 });
 const pick=(file:File|undefined)=>{if(!file)return;void run(async()=>{
  const {lines,unused}=await readSalaryHeadSheet(await file.arrayBuffer(),config.heads);
  const checked=await api<{lines:(SheetLine&{siteId:string})[];held:{row:number;site:string;category:string;reason:string}[]}>(grant,'salary-heads','POST',{action:'importCheck',file:file.name,lines},60000);
  setImporting({file:file.name,lines,placed:checked.lines,problems:checked.held.map(h=>({where:`Row ${h.row}`,site:h.site,message:h.reason})),
   notes:[`${checked.lines.length} of ${lines.length} lines can be imported. Each line is a new entry; earlier entries stay as history.`,...(unused.length?[`Columns not used (not a head of the master): ${unused.join(', ')}.`]:[])]});
 });};
 const importChosen=async(indexes:number[])=>{
  const chosen=indexes.map(i=>importing!.placed[i]);
  const result=await api<{imported:number}>(grant,'salary-heads','POST',{action:'importApply',file:importing!.file,lines:chosen},60000);
  say(`${result.imported} site entr${result.imported===1?'y':'ies'} imported from ${importing!.file}.`);setImporting(null);await list.reload();
 };
 return <div className="shift-grid">
  <form className="shift-card" onSubmit={save} aria-label="Site-wise HPC values">
   <h2>Site-wise HPC values</h2>
   <div className="shift-fields">
    <label>Location<select value={siteId} onChange={event=>{setSiteId(event.target.value);setValues({});}} required><option value="">Choose the site</option>{siteIdChoices(config.sites,siteId).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
    <label>Skill category<select value={category} onChange={event=>{setCategory(event.target.value);setValues({});}}>{config.skills.map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</select></label>
    <label>Salary Scheme<input value="SALARY SCHEME HPC" disabled/></label>
    <label>Salary Effective Date<input type="date" value={effectiveFrom} onChange={event=>setEffectiveFrom(event.target.value)} required/></label>
    <label>Arrear Effective Date<input type="date" value={arrearFrom} onChange={event=>setArrearFrom(event.target.value)}/></label>
    <label>Remark<input value={remark} onChange={event=>setRemark(event.target.value)} maxLength={500}/></label>
   </div>
   {siteId?<HeadGrid heads={config.heads} previous={previous} values={values} label="Salary heads of the site and category" blankMeans="same as previous"
    onChange={(code,value)=>setValues(current=>({...current,[code]:value}))}/>:<p className="shift-help">Choose the site to see its heads.</p>}
   <p className="shift-help">A value is an amount (1409) or a formula of other heads (BASIC, BASIC * 5 / 100, ROUND(BASIC / 10)). A blank New Value keeps the previous one. The arrear date is kept for the record.</p>
   <button type="submit" className="shift-add" disabled={busy||!siteId}>Save site values</button>
   <span className="salary-head-import">
    <button type="button" disabled={busy} onClick={()=>void downloadSample(config.heads,site?.name)}><Download/> Download Import Sample</button>
    <label className="salary-head-file"><Upload/> Import Excel<input type="file" accept={excelAccept} disabled={busy} onChange={event=>{pick(event.target.files?.[0]);event.target.value='';}}/></label>
   </span>
  </form>
  {list.loadError&&<p className="error" role="alert">{list.loadError}</p>}
  <EntryList entries={list.entries} heads={config.heads} busy={busy} onCancel={setCancelling} showCancelled={list.showCancelled} setShowCancelled={list.setShowCancelled}/>
  {cancelling&&<CancelBox entry={cancelling} busy={busy} onDone={cancel} onClose={()=>setCancelling(null)}/>}
  {importing&&<ImportPreview title="Salary Head Master" fileName={importing.file} columns={IMPORT_COLUMNS} problems={importing.problems} notes={importing.notes} unit={['site entry','site entries']}
   rows={importing.placed.map(p=>({row:String(p.row),site:p.site,category:p.category,effectiveFrom:dmy(p.effectiveFrom),arrearFrom:dmy(p.arrearFrom),
    heads:Object.entries(p.heads).map(([c,v])=>`${c} ${v}`).join(' · '),remark:p.remark}))}
   onImport={importChosen} onClose={()=>setImporting(null)}/>}
 </div>;
}

function EmployeeTab({grant,config,busy,run,say}:TabProps){
 const[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null);
 const[effectiveFrom,setEffectiveFrom]=useState(config.today),[arrearFrom,setArrearFrom]=useState(''),[remark,setRemark]=useState('');
 const[values,setValues]=useState<Record<string,string>>({}),[cancelling,setCancelling]=useState<Entry|null>(null);
 const list=useEntries(grant,'employee','');
 const search=(event:FormEvent)=>{event.preventDefault();void run(async()=>{
  if(find.trim().length<2)throw new Error('Type an Employee ID or at least two letters of the name.');
  setPicked(null);setPeople((await api<{employees:Person[]}>(grant,'salary-heads?find='+encodeURIComponent(find.trim()))).employees);
 });};
 const previous=Object.fromEntries(Object.entries(picked?.current?.values||{}).map(([c,v])=>[c,String(v)]));
 const save=(event:FormEvent)=>{event.preventDefault();if(!picked)return;void run(async()=>{
  const result=await api<{entryNo:string;name:string}>(grant,'salary-heads','POST',{action:'employee',employeeId:picked.employeeId,effectiveFrom,arrearFrom,remark,heads:values});
  say(`${result.entryNo} saved for ${result.name} from ${dmy(effectiveFrom)}. The heads not entered stay as the site's values.`);
  setValues({});setRemark('');setPicked(null);setPeople(null);setFind('');await list.reload();
 });};
 const cancel=(reason:string)=>void run(async()=>{
  await api(grant,'salary-heads','POST',{action:'cancel',id:cancelling!.id,reason});say(`${cancelling!.entryNo} is cancelled. ${cancelling!.name} takes the site's values again.`);setCancelling(null);await list.reload();
 });
 return <div className="shift-grid">
  <section className="shift-card"><h2>Employee salary (exceptions only)</h2>
   <p className="shift-help">Not needed for every HPC person: they take their site's values for their skill category. Fill this only for a person paid differently; only the heads entered here replace the site's.</p>
   <form className="shift-pick" onSubmit={search} role="search">
    <label>Employee ID or name<input value={find} onChange={event=>setFind(event.target.value)} placeholder="CMPL19451 or PRINCE"/></label>
    <button type="submit" disabled={busy}><Search/> Find</button>
   </form>
   {people&&(people.length?<ul className="salary-head-people">{people.map(p=><li key={p.employeeId+p.siteId}>
    <button type="button" aria-pressed={picked===p} disabled={p.status==='LEFT'} onClick={()=>{setPicked(p);setValues({});}}>
     {p.name} ({p.employeeId}) · {p.site} · {p.designation||'—'} · {p.scheme==='FIX'?'Non-HPC':p.skill?`HPC category ${p.skill}`:'no skill category'}{p.status==='LEFT'?' · LEFT':''}</button></li>)}</ul>
    :<p className="shift-empty">Nobody of your sites matches.</p>)}
  </section>
  {picked&&<form className="shift-card" onSubmit={save} aria-label={`Salary of ${picked.name}`}>
   <h2>{picked.name} ({picked.employeeId})</h2>
   <p className="shift-help">{picked.site} · {picked.skill?`HPC category ${picked.skill}: Previous Value is the site's value today`:'No HPC skill category in Employee Master or the joining form, so no site values apply: enter every head this person is paid.'}</p>
   <div className="shift-fields">
    <label>Salary Effective Date<input type="date" value={effectiveFrom} onChange={event=>setEffectiveFrom(event.target.value)} required/></label>
    <label>Arrear Effective Date<input type="date" value={arrearFrom} onChange={event=>setArrearFrom(event.target.value)}/></label>
    <label>Remark<input value={remark} onChange={event=>setRemark(event.target.value)} maxLength={500}/></label>
   </div>
   <HeadGrid heads={config.heads} previous={previous} values={values} label={`Salary heads of ${picked.name}`} blankMeans="site's value"
    onChange={(code,value)=>setValues(current=>({...current,[code]:value}))}/>
   <button type="submit" className="shift-add" disabled={busy||!Object.values(values).some(v=>v.trim())}>Save employee salary</button>
  </form>}
  {list.loadError&&<p className="error" role="alert">{list.loadError}</p>}
  <EntryList employee entries={list.entries} heads={config.heads} busy={busy} onCancel={setCancelling} showCancelled={list.showCancelled} setShowCancelled={list.setShowCancelled}/>
  {cancelling&&<CancelBox entry={cancelling} busy={busy} onDone={cancel} onClose={()=>setCancelling(null)}/>}
 </div>;
}

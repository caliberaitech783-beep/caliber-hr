import {Download,Trash2,Upload} from 'lucide-react';
import {matchesSmartSearch} from '../../server/smart-search.mjs';
import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {downloadExcel} from '../excelFiles';
import {pulseAsk,readXlsxFile} from './bridge';
import './pulse-salary.css';

/* Payroll Management › Other Income & Deductions (owner, 12 Dec 2026: "i want that fully fledged in HR only ...
   without changing any data and the database"). HR Pulse's own page, not Pulse-II's page in a frame. The entries are
   still Pulse-II's (table mis_salary_adjustments, read by Salary Processing): every read and change goes through HR
   Pulse's server to Pulse-II's own routes (server/pulse-salary.mjs), which keep their rules — an employee of the
   location, a remark, an amount, and no change once the salary sheet is saved. Nothing is kept in HR Pulse's database. */

type Role={prepare?:boolean;view?:boolean};
type Run={calcNo:string;stage:string};
type Site={site:string;role:Role;runs?:Record<string,Run>};
type Person={number:string|number;employeeId:string;name:string;department?:string;scheme?:string};
type Entry={number:string|number;name:string;otherIncome:number;otherDeduction:number;remark:string;date?:string;by?:string;deleteId?:string};
type Line={line:number;employeeId:string;number:string|number;name:string;otherIncome:number;otherDeduction:number;remark:string;problem:string};
type Preview={lines:Line[];ready:number;problems:number};

const DELETE_PHRASE='DELETE OTHER INCOME DEDUCTIONS';
const SCHEME:Record<string,string>={HPC:'HPC',FIX:'Non-HPC (Fixed)',SITE:'Site Staff',NONE:'Scheme not set'};
const FIRST_MONTH='2026-11';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=(value:number)=>'₹'+Number(value||0).toLocaleString('en-IN');
const monthName=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const monthDays=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
const showDate=(date?:string)=>date?date.split('-').reverse().join('-'):'—';
const blank={number:'',otherIncome:'',otherDeduction:'',remark:''};
const nameOf=(person:Person)=>`${person.name} · ${person.employeeId}`;

export default function OtherIncomeDeductions({grant,onOpenSalary}:{grant:string;onOpenSalary?:()=>void}){
 const [month,setMonth]=useState(()=>today().slice(0,7)),[date,setDate]=useState(today),[site,setSite]=useState('');
 const [sites,setSites]=useState<Site[]|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  let live=true;setError('');setSites(null);
  pulseAsk<{sites:Site[]}>(grant,'?month='+month).then(data=>{
   if(!live)return;
   const mine=data.sites.filter(item=>item.role.prepare);
   setSites(mine);
   setSite(current=>mine.some(item=>item.site===current)?current:mine.length===1?mine[0].site:'');
  }).catch(e=>{if(live){setSites([]);setError((e as Error).message);}});
  return()=>{live=false;};
 },[grant,month]);
 const opened=sites?.find(item=>item.site===site);
 return <div className="pps pps-oid">
  <header className="pps-head">
   <div><h2>Other Income &amp; Deductions</h2><p>Optional entries for the salary sheet. They are saved in Pulse-II and read by Salary Processing.</p></div>
   {onOpenSalary&&<button type="button" className="secondary" onClick={onOpenSalary}>Open Salary Processing</button>}
  </header>
  <section className="pps-card">
   <h3><span className="pps-no">1</span>Location and month</h3>
   <div className="pps-grid">
    <label>Location *<select required value={site} disabled={!sites} onChange={event=>setSite(event.target.value)}>
     <option value="">Choose location</option>{sites?.map(item=><option key={item.site}>{item.site}</option>)}
    </select></label>
    <label>Payroll month *<input type="month" required value={month} min={FIRST_MONTH} onChange={event=>{if(event.target.validity.valid&&event.target.value)setMonth(event.target.value);}}/><small>{monthName(month)} · {monthDays(month)} days</small></label>
    <label>Entry date *<input type="date" required value={date} onChange={event=>setDate(event.target.value)}/></label>
   </div>
  </section>
  {error&&<p className="pps-error" role="alert">{error}</p>}
  {!error&&!sites&&<p role="status">Reading the payroll locations…</p>}
  {!error&&sites?.length===0&&<p className="pps-note">No payroll preparation location is given to this login in Pulse-II.</p>}
  {opened&&<Entries key={site+'|'+month} grant={grant} site={opened} month={month} date={date} setDate={setDate}/>}
 </div>;
}

function Entries({grant,site:opened,month,date,setDate}:{grant:string;site:Site;month:string;date:string;setDate:(date:string)=>void}){
 const site=opened.site;
 const [people,setPeople]=useState<Person[]|null>(null),[entries,setEntries]=useState<Entry[]|null>(null);
 const [department,setDepartment]=useState(''),[form,setForm]=useState(blank),[query,setQuery]=useState(''),[typed,setTyped]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [preview,setPreview]=useState<Preview|null>(null),[removing,setRemoving]=useState<Entry|null>(null),[wiping,setWiping]=useState(false),[phrase,setPhrase]=useState('');
 const file=useRef<HTMLInputElement>(null),amount=useRef<HTMLInputElement>(null);
 const where='?site='+encodeURIComponent(site)+'&month='+month;
 const readEntries=async()=>setEntries((await pulseAsk<{entries:Entry[]}>(grant,'/adjustments'+where)).entries);
 useEffect(()=>{
  let live=true;
  Promise.all([pulseAsk<{people:Person[]}>(grant,'/master?site='+encodeURIComponent(site)),pulseAsk<{entries:Entry[]}>(grant,'/adjustments'+where)])
   .then(([master,saved])=>{if(live){setPeople(master.people);setEntries(saved.entries);}}).catch(e=>{if(live)setError((e as Error).message);});
  return()=>{live=false;};
 },[grant,site,where]);

 const personOf=useMemo(()=>new Map((people||[]).map(person=>[String(person.number),person])),[people]);
 const departments=[...new Set((people||[]).map(person=>person.department||'').filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 const options=(people||[]).filter(person=>!department||person.department===department);
 const employee=options.find(person=>String(person.number)===form.number);
 const saved=(entries||[]).filter(row=>row.otherIncome||row.otherDeduction);
 const shown=saved.filter(row=>(!department||personOf.get(String(row.number))?.department===department)
  &&matchesSmartSearch(query,row.name,personOf.get(String(row.number))?.employeeId,row.number,row.remark));
 const sum=(rows:Entry[],key:'otherIncome'|'otherDeduction')=>rows.reduce((total,row)=>total+(Number(row[key])||0),0);
 const runs=Object.entries(opened.runs||{});

 // The employee box shows the chosen person; cleared with the form.
 useEffect(()=>{const person=personOf.get(form.number);if(person)setTyped(nameOf(person));else if(!form.number)setTyped(current=>[...personOf.values()].some(p=>nameOf(p)===current)?'':current);},[form.number,personOf]);
 function choose(number:string){
  const entry=entries?.find(row=>String(row.number)===number);
  setForm(entry?{number,otherIncome:String(entry.otherIncome||''),otherDeduction:String(entry.otherDeduction||''),remark:entry.remark}:{...blank,number});
  if(entry?.date)setDate(entry.date);
  setNotice('');
 }
 async function work(task:()=>Promise<void>){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{await task();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const save=(event:FormEvent)=>{event.preventDefault();if(!employee||!date)return;void work(async()=>{
  const done=await pulseAsk<Entry>(grant,'/other-adjustments',{site,month,date,...form});
  await readEntries();
  setNotice(`${done.name} was saved for ${monthName(month)}.`);setForm(blank);
 });};
 const remove=(row:Entry)=>work(async()=>{
  await pulseAsk(grant,'/other-adjustments/delete',{site,month,number:row.number,deleteId:row.deleteId});
  setEntries(current=>(current||[]).filter(entry=>entry.number!==row.number));
  setRemoving(null);if(form.number===String(row.number))setForm(blank);
  setNotice(`Entry for ${row.name} was deleted from ${monthName(month)} payroll.`);
 });
 const template=()=>void downloadExcel(`other-income-deductions-${site.replace(/[^a-z0-9]+/gi,'-').toLowerCase()}-${month}`,
  ['Employee ID','Employee Name','Other Income','Other Deduction','Remark'],
  (people||[]).map(person=>({'Employee ID':person.employeeId,'Employee Name':person.name,'Other Income':'','Other Deduction':'','Remark':''})));
 const exportSaved=()=>void downloadExcel(`other-income-deductions-saved-${site.replace(/[^a-z0-9]+/gi,'-').toLowerCase()}-${month}`,
  ['Employee ID','Employee Name','Department','Entry date','Other Income','Other Deduction','Remark','Entered by'],
  shown.map(row=>{const person=personOf.get(String(row.number));return {'Employee ID':person?.employeeId||row.number,'Employee Name':row.name,'Department':person?.department||'','Entry date':showDate(row.date),'Other Income':row.otherIncome,'Other Deduction':row.otherDeduction,'Remark':row.remark,'Entered by':row.by||''};}),{title:'Other income and deductions · saved entries',lines:[`${site} · ${monthName(month)}`]});
 const importFile=(chosen?:File)=>{if(!chosen)return;setPreview(null);void work(async()=>{
  if(!/\.xlsx$/i.test(chosen.name))throw new Error('Choose the Excel file (.xlsx) made from the downloaded template.');
  const rows=await readXlsxFile(chosen),text=(cell:unknown)=>String(cell??'').trim();
  const headerAt=rows.findIndex(row=>row.some(cell=>text(cell)==='Employee ID'));
  if(headerAt<0)throw new Error('Use the downloaded template. The Employee ID heading was not found.');
  const headings=rows[headerAt].map(text),at=(label:string)=>headings.indexOf(label);
  const lines=rows.slice(headerAt+1).map(row=>({employeeId:row[at('Employee ID')],name:row[at('Employee Name')],otherIncome:row[at('Other Income')],otherDeduction:row[at('Other Deduction')],remark:row[at('Remark')]}))
   .filter(line=>text(line.otherIncome)||text(line.otherDeduction)||text(line.remark));
  if(!lines.length)throw new Error('No filled rows were found in the Excel file.');
  setPreview(await pulseAsk<Preview>(grant,'/other-adjustments/bulk',{site,month,date,lines,apply:false}));
 });};
 const applyImport=()=>{if(!preview||preview.problems)return;void work(async()=>{
  const result=await pulseAsk<{saved:number}>(grant,'/other-adjustments/bulk',{site,month,date,lines:preview.lines,apply:true});
  await readEntries();setPreview(null);
  setNotice(`${result.saved} entries were imported for ${site}, ${monthName(month)}.`);
 });};
 const wipe=()=>{if(phrase!==DELETE_PHRASE)return;void work(async()=>{
  const result=await pulseAsk<{current:number;deleted:number}>(grant,'/other-adjustments/delete-site',{site,month,confirmation:phrase});
  await readEntries();setWiping(false);setPhrase('');setForm(blank);
  setNotice(`${result.current} current entries and ${result.deleted} stored rows were permanently deleted for ${site}, ${monthName(month)}.`);
 });};

 return <>
  <div className="pps-kpis">
   <div className="pps-kpi"><span>Entries</span><b>{entries?saved.length:'…'}</b></div>
   <div className="pps-kpi is-income"><span>Other income</span><b>{entries?money(sum(saved,'otherIncome')):'…'}</b></div>
   <div className="pps-kpi is-deduction"><span>Other deduction</span><b>{entries?money(sum(saved,'otherDeduction')):'…'}</b></div>
   <div className="pps-kpi is-sheet"><span>Salary sheet</span><b>{runs.length?runs.map(([scheme,run])=>`${SCHEME[scheme]||scheme}: ${run.calcNo} · ${run.stage}`).join(' | '):'Not saved yet — entries open'}</b></div>
  </div>
  {error&&<p className="pps-error" role="alert">{error}</p>}
  {notice&&<p className="pps-ok" role="status">{notice}</p>}

  <section className="pps-card">
   <h3><span className="pps-no">2</span>Sitewise bulk upload</h3>
   <p className="pps-note">Download the employee template of <strong>{site}</strong>, fill other income / deduction and a remark, then import it. You see a check before anything is saved.</p>
   <div className="pps-row">
    <button type="button" className="secondary" disabled={busy||!people} onClick={template}><Download/> Download template</button>
    <button type="button" className="secondary" disabled={busy||!people||!date} onClick={()=>file.current?.click()}><Upload/> Import Excel</button>
    <input ref={file} type="file" accept=".xlsx" hidden aria-label="Excel file of other income and deductions" onChange={event=>{const chosen=event.target.files?.[0];event.target.value='';importFile(chosen);}}/>
   </div>
   {preview&&<div className="pps-preview">
    <p className={preview.problems?'pps-warn':'pps-ok'}><strong>{preview.ready}</strong> ready · <strong>{preview.problems}</strong> {preview.problems===1?'problem':'problems'}{preview.problems?'. Correct the Excel file and import it again: nothing is saved while a row has a problem.':''}</p>
    <div className="pps-scroll"><table><thead><tr><th>Row</th><th>Employee</th><th className="is-num">Income</th><th className="is-num">Deduction</th><th>Remark / problem</th></tr></thead><tbody>
     {preview.lines.map(line=><tr key={line.line} className={line.problem?'is-problem':''}><td>{line.line}</td><td>{line.employeeId} · {line.name}</td><td className="is-num">{money(line.otherIncome)}</td><td className="is-num">{money(line.otherDeduction)}</td><td>{line.problem||line.remark}</td></tr>)}
    </tbody></table></div>
    <div className="pps-row"><button type="button" className="primary" disabled={busy||preview.problems>0} onClick={applyImport}>{busy?'Importing…':'Import all'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setPreview(null)}>Cancel</button></div>
   </div>}
  </section>

  <form className="pps-card" onSubmit={save}>
   <h3><span className="pps-no">3</span>Single entry</h3>
   <fieldset disabled={busy||!people||!entries}>
    <div className="pps-grid">
     <label>Department<select value={department} onChange={event=>{setDepartment(event.target.value);setForm(blank);}}>
      <option value="">All departments</option>{departments.map(name=><option key={name}>{name}</option>)}
     </select></label>
     <label>Employee (name or ID) *<input list="pps-oid-people" required autoComplete="off" placeholder={`Type to find an employee (${options.length})`} value={typed}
       onChange={event=>{const text=event.target.value,found=options.find(person=>nameOf(person)===text);setTyped(text);if(found)choose(String(found.number));else if(form.number)setForm(blank);}}/>
      <datalist id="pps-oid-people">{options.map(person=><option key={person.number} value={nameOf(person)}/>)}</datalist></label>
     <label>Salary scheme<input readOnly value={employee?SCHEME[employee.scheme||'NONE']||'Scheme not set':''} placeholder="Comes with the employee"/></label>
    </div>
    <div className="pps-grid pps-grid-entry">
     <label>Employee ID<input readOnly value={employee?.employeeId||''}/></label>
     <label>Name<input readOnly value={employee?.name||''}/></label>
     <label>Other income (₹)<input ref={amount} type="number" min="0" step="1" placeholder="0" value={form.otherIncome} onChange={event=>setForm(current=>({...current,otherIncome:event.target.value}))}/></label>
     <label>Other deduction (₹)<input type="number" min="0" step="1" placeholder="0" value={form.otherDeduction} onChange={event=>setForm(current=>({...current,otherDeduction:event.target.value}))}/></label>
     <label>Remark *<input required minLength={3} maxLength={300} placeholder="Arrears, canteen dues" value={form.remark} onChange={event=>setForm(current=>({...current,remark:event.target.value}))}/></label>
    </div>
    <div className="pps-row"><button type="submit" className="primary" disabled={!employee||!date}>{busy?'Saving…':'Save'}</button><button type="button" className="secondary" onClick={()=>{setForm(blank);setTyped('');setError('');}}>Clear</button></div>
   </fieldset>
  </form>

  <section className="pps-card">
   <div className="pps-card-top">
    <h3><span className="pps-no">4</span>Saved entries · {site} · {monthName(month)}</h3>
    <input type="search" placeholder="Search name, ID or remark" data-smart-search aria-label="Search saved entries" value={query} onChange={event=>setQuery(event.target.value)}/>
    <button type="button" className="secondary" disabled={!shown.length} onClick={exportSaved}><Download/> Export Excel</button>
    <button type="button" className="secondary pps-danger" disabled={busy||!saved.length} onClick={()=>{setWiping(true);setPhrase('');setError('');setNotice('');}}><Trash2/> Delete site data</button>
   </div>
   {wiping&&<div className="pps-confirm is-danger" role="group" aria-label="Confirm permanent site deletion">
    <p>This permanently deletes all other income and deduction entries and their history for <strong>{site}</strong> in <strong>{monthName(month)}</strong>. Salary and loan advances are kept. It cannot be undone.</p>
    <label>Type <strong>{DELETE_PHRASE}</strong><input value={phrase} autoComplete="off" onChange={event=>setPhrase(event.target.value)}/></label>
    <div className="pps-row"><button type="button" className="secondary pps-danger" disabled={busy||phrase!==DELETE_PHRASE} onClick={wipe}>{busy?'Deleting…':'Permanently delete'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setWiping(false);setPhrase('');}}>Cancel</button></div>
   </div>}
   {removing&&<div className="pps-confirm" role="group" aria-label="Confirm deletion">
    <p>Delete other income and deductions for <strong>{removing.name}</strong> in {monthName(month)}?</p>
    <div className="pps-row"><button type="button" className="secondary pps-danger" disabled={busy} onClick={()=>void remove(removing)}>{busy?'Deleting…':'Confirm delete'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setRemoving(null)}>Cancel</button></div>
   </div>}
   {!entries?<p role="status">Reading the saved entries…</p>:shown.length?<div className="pps-scroll"><table>
    <thead><tr><th>Employee</th><th>Entry date</th><th className="is-num">Other income</th><th className="is-num">Other deduction</th><th>Remark</th><th>Entered by</th><th>Actions</th></tr></thead>
    <tbody>
     {shown.map(row=>{const person=personOf.get(String(row.number));return <tr key={row.number}>
      <td>{row.name}<small>{person?.employeeId||'CMPL'+row.number}{person?.department?' · '+person.department:''}</small></td><td>{showDate(row.date)}</td>
      <td className="is-num is-income">{row.otherIncome?money(row.otherIncome):'—'}</td><td className="is-num is-deduction">{row.otherDeduction?money(row.otherDeduction):'—'}</td><td>{row.remark}</td><td>{row.by||''}</td>
      <td><div className="pps-row">
       {person&&<button type="button" className="secondary" disabled={busy} aria-label={`Edit entry for ${row.name}`} onClick={()=>{setDepartment('');choose(String(row.number));amount.current?.focus();}}>Edit</button>}
       {row.deleteId&&<button type="button" className="secondary pps-danger" disabled={busy} aria-label={`Delete entry for ${row.name}`} onClick={()=>{setRemoving(row);setError('');setNotice('');}}>Delete</button>}
      </div></td></tr>;})}
     <tr className="is-total"><td colSpan={2}>Total · {shown.length} {shown.length===1?'entry':'entries'}</td><td className="is-num">{money(sum(shown,'otherIncome'))}</td><td className="is-num">{money(sum(shown,'otherDeduction'))}</td><td colSpan={3}/></tr>
    </tbody>
   </table></div>:<p className="pps-note">No entries for this selection.</p>}
  </section>
 </>;
}

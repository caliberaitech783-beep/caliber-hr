import {useEffect, useMemo, useRef, useState} from 'react';
import {api} from './api';
import {readEmployeeMasterUpdateSheets, sectionFields, UPDATE_FIELDS, type EmployeeMasterUpdateEntry, type EmployeeMasterUpdateProblem, type UpdateSection} from '../server/employee-master-update-sheet.mjs';
import FilterEditor from './smartPrint/FilterEditor';
import {applySettings, type SpFilter} from './smartPrint/smartPrintModel';
import './smart-print.css';

/* Update Employee Master from Excel (owner, 1 Dec 2026: Majri OB's contract sheet, "Yes, build option 1"). The file's
   lines are matched by Employee ID; the preview shows, per person, each field that would change (old → new), who would
   be added, who is held and why, which cells were not used, and the site's lines the file does not name (kept as they
   are). Apply sends exactly the lines last checked. Server: server/employee-master-update.mjs.
   section="salary" is Import Salary Details (owner, 3 Dec 2026): the Salary Details tab's Excel read back; only Salary
   Scheme, Skill, Monthly Gross Salary, Non-HPC Fixed Salary, Camp / Non-Camp and Mess Plan change, Name only checks the
   person, and nobody is added. */
type Change = {field:string;label:string;from:string;to:string};
type Held = {employeeId:string;name:string;sheet:string;row:number;detail:string};
type HeldKey = 'twoValues'|'twoLines'|'otherSite'|'otherName'|'joined'|'notFound';
type Result = {
  applied:boolean;rows:number;people:number;duplicates:number;updated:number;added:number;same:number;fieldCounts:Record<string,number>;
  updatedList:{employeeId:string;name:string;site:string;sheet:string;row:number;changes:Change[]}[];
  addedList:{employeeId:string;name:string;site:string;department:string;designation:string}[];
  held:Record<HeldKey,number>;lists:Record<HeldKey,Held[]>;ignored:number;ignoredList:Held[];
  notInFile:number;notInFileList:{employeeId:string;name:string;status:string}[];siteOptions:{code:string;label:string}[];listLimit:number;
};
type Sheet = {sheet:string;rows:number;read:number;used:string[];ignored:string[];mapping?:{heading:string;to:string;filled:number}[];note?:string};
type Preview = {siteCode:string;file:string;all:EmployeeMasterUpdateEntry[];entries:EmployeeMasterUpdateEntry[];problems:EmployeeMasterUpdateProblem[];sheets:Sheet[];result:Result};

/** CMPL123 = CMLL123 = 123, as employeeNumber in server/employee-number.mjs. */
const idKey = (value:string) => {const match=value.trim().toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?(\d{1,9})$/);return match&&Number(match[1])>0?String(Number(match[1])):value.trim().toUpperCase();};
const lineColumnsFor = (section:UpdateSection) => [{key:'employeeId',label:'Employee ID'},...sectionFields(section).map(([key,label])=>({key,label})),{key:'site',label:'Site'},{key:'sheet',label:'Sheet'}];
const LINES_SHOWN = 300;
const fieldLabel = Object.fromEntries(UPDATE_FIELDS) as Record<string,string>;
const TITLES:Record<UpdateSection,string> = {'':'Update Employee Master from Excel',salary:'Import Salary Details from Excel',bank:'Import Bank Details from Excel'};
const BUTTONS:Record<UpdateSection,string> = {'':'Update from Excel',salary:'Import Salary Details',bank:'Import Bank Details'};
const HINTS:Record<UpdateSection,string> = {
  '':'One Excel file for every tab (personal, job, salary, bank, statutory and licence), matched by Employee ID',
  salary:'Download Salary Details as Excel, correct it, then choose it here: matched by Employee ID, only the salary columns change',
  bank:'Change bank details only: matched by Employee ID, only the bank columns change',
};
const heldTitles:Record<HeldKey,string> = {
  otherName:'Another name on this Employee ID in Employee Master',
  otherSite:'At another site (a site move is an Employee Transfer)',
  twoLines:'Employee ID on two lines of Employee Master',
  twoValues:'One Employee ID twice in the file with different details',
  joined:'Joined through HR Pulse (edit under Update Existing Employee)',
  notFound:'New Employee IDs that cannot be added',
};
const count = (value:number) => value.toLocaleString('en-IN');
const plural = (value:number,word:string) => `${count(value)} ${word}${value===1?'':'s'}`;

export async function readEmployeeMasterUpdateWorkbook(file:File,section:UpdateSection='') {
  const {read,utils} = await import('xlsx');
  const workbook = read(await file.arrayBuffer(),{type:'array'});
  return readEmployeeMasterUpdateSheets(workbook.SheetNames.map(name=>({name,rows:utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:'',raw:false}),
    rawRows:utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:'',raw:true})})),section);
}

export default function EmployeeMasterUpdateImport({grant,disabled,onDone,siteCode='',sites=[],section=''}:{grant:string;disabled?:boolean;onDone:(message:string)=>void;siteCode?:string;sites?:{code:string;label:string}[];section?:UpdateSection}) {
  const single = section!=='', salary = section==='salary';
  const title = TITLES[section];
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [preview,setPreview] = useState<Preview>();
  const [search,setSearch] = useState('');
  const [filters,setFilters] = useState<SpFilter[]>([]);
  const [unticked,setUnticked] = useState<Set<number>>(()=>new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element = dialog.current;
    if (!element || !preview) return;
    if (typeof element.showModal==='function' && !element.open) element.showModal(); else element.open = true;
  },[preview]);
  const send = (entries:EmployeeMasterUpdateEntry[],apply:boolean,site:string,file:string) => api<Result>(grant,'employee-master-update','POST',{apply,siteCode:site,file,rows:entries,...(single?{section}:{})});

  async function choose(file:File) {
    setBusy(true); setError(''); setPreview(undefined);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Choose an Excel file (.xlsx or .xls).');
      const sheets = await readEmployeeMasterUpdateWorkbook(file,section);
      if (!sheets.entries.length) throw new Error('No line with an Employee ID and a Name column was found in this file.');
      const site = siteCode||(sites.length===1?sites[0].code:'');
      setSearch(''); setFilters([]); setUnticked(new Set());
      setPreview({siteCode:site,file:file.name,...sheets,all:sheets.entries,result:await send(sheets.entries,false,site,file.name)});
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to read the Employee Master file.');
    } finally { setBusy(false); }
  }
  function close() { dialog.current?.close?.(); setPreview(undefined); }
  async function again(next:Partial<Pick<Preview,'siteCode'|'entries'>>) {
    if (!preview || busy) return;
    setBusy(true); setError('');
    try { const merged={...preview,...next}; setPreview({...merged,result:await send(merged.entries,false,merged.siteCode,merged.file)}); }
    catch (error) { setError(error instanceof Error ? error.message : 'Unable to check the chosen lines.'); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!preview || busy) return;
    setBusy(true); setError('');
    try {
      const result = await send(preview.entries,true,preview.siteCode,preview.file);
      close();
      onDone((single?`${salary?'Salary':'Bank'} Details updated: ${plural(result.updated,'employee')} changed, ${count(result.same)} already the same.`:`Employee Master updated: ${plural(result.updated,'employee')} changed, ${plural(result.added,'new employee')} added, ${count(result.same)} already the same.`)+
        ` Nothing changed for ${count(Object.values(result.held).reduce((sum,value)=>sum+value,0))} held.`+(result.notInFile?` ${plural(result.notInFile,'line')} of the site not in the file ${result.notInFile===1?'was':'were'} kept as ${result.notInFile===1?'it is':'they are'}.`:''));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update Employee Master.');
    } finally { setBusy(false); }
  }

  // Only the columns the file holds: one for every tab column would be too wide to read.
  const lineColumns = useMemo(()=>lineColumnsFor(section).filter(column=>['employeeId','name','site','sheet'].includes(column.key)||preview?.all.some(entry=>column.key in entry.values)),[section,preview?.all]);
  const lines = useMemo(()=>(preview?.all||[]).map(entry=>({employeeId:entry.employeeId,site:entry.site,sheet:`${entry.sheet} row ${entry.row}`,...entry.values})),[preview?.all]);
  const shown = useMemo(()=>applySettings(lines.map((line,index)=>({...line,__line:String(index)})),lineColumns,{columns:[],filters,search,sort:null}).map(line=>Number(line.__line)),[lines,filters,search]);
  const chosenIds = new Set(shown.filter(index=>!unticked.has(index)).map(index=>idKey(preview!.all[index].employeeId)));
  const chosenEntries = (preview?.all||[]).filter(entry=>chosenIds.has(idKey(entry.employeeId)));
  const stale = Boolean(preview) && !(chosenEntries.length===preview!.entries.length&&chosenEntries.every((entry,index)=>entry===preview!.entries[index]));
  const tick = (indexes:number[],on:boolean) => setUnticked(current=>{const next=new Set(current);indexes.forEach(index=>on?next.delete(index):next.add(index));return next;});

  const result = preview?.result, heldTotal = result ? Object.values(result.held).reduce((sum,value)=>sum+value,0) : 0;
  const more = (shownCount:number,total:number) => total>shownCount&&<p>The first {count(result!.listLimit)} are shown.</p>;
  return <>
    <label className="file-label" title={HINTS[section]}>{busy&&!preview?'Reading…':BUTTONS[section]}
      <input aria-label={title} type="file" accept=".xlsx,.xls" disabled={disabled||busy} onChange={event=>{
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void choose(file);
      }}/>
    </label>
    {error && !preview && <p role="alert" className="error">{error}</p>}
    {preview && result && <dialog ref={dialog} className="modal hr-register-details" aria-labelledby="employee-master-update-title"
      onCancel={event=>{event.preventDefault();if (!busy) close();}}>
      <div className="modal-heading">
        <h2 id="employee-master-update-title">{title}</h2>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
      </div>
      {section==='bank'
        ? <p>{preview.file}: each line is matched by Employee ID (CMPL and CMLL are the same number) and its Name must be the same person. Only Bank Account No, Bank Name, IFSC Code, Branch, New Account No and Payment Mode are updated. A blank or unreadable cell never overwrites what is saved. Nobody is added or removed.</p>
        : salary
        ? <p>{preview.file}: each line is matched by Employee ID (CMPL and CMLL are the same number) and its Name must be the same person. Salary Scheme (HPC / NON-HPC), Skill (A–D), Monthly Gross Salary, Non-HPC Fixed Salary, Camp / Non-Camp and Mess Plan are updated from the file. A blank or unreadable cell never overwrites what is saved (clear a value on Edit). Name, site and every other detail are never changed here, nobody is added and nobody is removed.</p>
        : <p>{preview.file}: each line is matched by Employee ID (CMPL and CMLL are the same number). The columns of Joining &amp; Personal, Job &amp; Posting, Salary and Bank Details are updated from the file, under the headings Download all sections uses. A blank or unreadable cell never overwrites what is saved. Status and site are never changed here, and no employee is removed.</p>}
      <label>Site of this file<select value={preview.siteCode} disabled={busy} onChange={event=>void again({siteCode:event.target.value})}>
        <option value="">{single?'Any of my sites':'Any of my sites (nobody is added)'}</option>
        {(result.siteOptions.length?result.siteOptions:sites).map(site=><option key={site.code} value={site.code}>{site.label}</option>)}
      </select></label>
      <section className="stp-panel stp-filters" aria-label="Choose the lines">
        <FilterEditor columns={lineColumns} rows={lines} search={search} filters={filters} heading="Choose the lines to apply"
          onChange={next=>{if(next.search!==undefined)setSearch(next.search);if(next.filters)setFilters(next.filters);}}/>
        <p className="stp-summary">{plural(chosenIds.size,'Employee ID')} chosen · {count(shown.length)} of {count(lines.length)} lines shown. A line chosen takes every line of its Employee ID.</p>
        <div className="stp-row">
          <button type="button" disabled={busy} onClick={()=>tick(shown,true)}>Tick all shown</button>
          <button type="button" disabled={busy} onClick={()=>tick(shown,false)}>Untick all shown</button>
          <button type="button" className="primary" disabled={busy||!stale||!chosenEntries.length} onClick={()=>void again({entries:chosenEntries})}>Check chosen lines</button>
        </div>
        <div className="stp-preview stp-preview-scroll"><table data-smart-print="print">
          <thead><tr><th><span className="sr-only">Apply</span></th>{lineColumns.map(column=><th key={column.key}>{column.label}</th>)}</tr></thead>
          <tbody>{shown.slice(0,LINES_SHOWN).map(index=><tr key={index}>
            <td><input type="checkbox" aria-label={`Apply ${lines[index].employeeId} ${lines[index].name||''}`.trim()} checked={!unticked.has(index)} disabled={busy} onChange={event=>tick([index],event.target.checked)}/></td>
            {lineColumns.map(column=><td key={column.key}>{(lines[index] as Record<string,string|undefined>)[column.key]}</td>)}
          </tr>)}
          {!shown.length&&<tr><td colSpan={lineColumns.length+1}>No lines match the filters.</td></tr>}</tbody>
        </table></div>
        {shown.length>LINES_SHOWN&&<p className="stp-summary">The first {count(LINES_SHOWN)} lines are listed; the rest follow Tick all shown / Untick all shown.</p>}
        {stale&&<p className="stp-note" role="status">The choice changed. Press Check chosen lines to see what will change before applying.</p>}
      </section>
      <dl>
        <div><dt>Lines read from the file</dt><dd>{count(preview.all.length)}</dd></div>
        <div><dt>Employee IDs checked</dt><dd>{count(result.people)}</dd></div>
        <div><dt>Employees to update</dt><dd><strong>{count(result.updated)}</strong></dd></div>
        {!single&&<div><dt>New employees to add</dt><dd><strong>{count(result.added)}</strong></dd></div>}
        <div><dt>Already the same</dt><dd>{count(result.same)}</dd></div>
        <div><dt>Held, nothing changes for them</dt><dd>{count(heldTotal)}</dd></div>
        <div><dt>Cells not used (blank never counts)</dt><dd>{count(result.ignored)}</dd></div>
        <div><dt>Lines of the file left out</dt><dd>{count(preview.problems.length)}</dd></div>
      </dl>
      {Object.keys(result.fieldCounts).length>0&&<p>Fields that change: {Object.entries(result.fieldCounts).map(([field,value])=>`${fieldLabel[field]||field} ${count(value)}`).join(' · ')}</p>}
      {result.updated>0&&<details open>
        <summary>Employees to update: {count(result.updated)}</summary>
        <div className="stp-preview stp-preview-scroll"><table data-smart-print="print">
          <thead><tr><th>Employee ID</th><th>Name</th><th>Change</th><th>Sheet</th></tr></thead>
          <tbody>{result.updatedList.map(update=><tr key={update.employeeId}>
            <td>{update.employeeId}</td><td>{update.name}</td>
            <td>{update.changes.map(change=><div key={change.field}>{change.label}: {change.from||'(blank)'} → <strong>{change.to}</strong></div>)}</td>
            <td>{update.sheet} row {update.row}</td>
          </tr>)}</tbody>
        </table></div>
        {more(result.updatedList.length,result.updated)}
      </details>}
      {result.added>0&&<details>
        <summary>New employees to add: {count(result.added)}</summary>
        <ul>{result.addedList.map(employee=><li key={employee.employeeId}>{employee.employeeId} · {employee.name} · {employee.site}{employee.department?` · ${employee.department}`:''}{employee.designation?` · ${employee.designation}`:''}</li>)}</ul>
        {more(result.addedList.length,result.added)}
      </details>}
      {(Object.keys(heldTitles) as HeldKey[]).filter(key=>result.held[key]).map(key=><details key={key}>
        <summary>{single&&key==='notFound'?`Not in Employee Master (nobody is added from a ${section} file)`:heldTitles[key]}: {count(result.held[key])}</summary>
        <ul>{result.lists[key].map((line,index)=><li key={index}>{line.employeeId} {line.name} ({line.sheet} row {line.row}){line.detail?` · ${line.detail}`:''}</li>)}</ul>
        {more(result.lists[key].length,result.held[key])}
      </details>)}
      {result.ignored>0&&<details>
        <summary>Cells not used: {count(result.ignored)} line{result.ignored===1?'':'s'}</summary>
        <p>The rest of these lines is still applied; what is saved for these cells stays.</p>
        <ul>{result.ignoredList.map((line,index)=><li key={index}>{line.employeeId} {line.name} ({line.sheet} row {line.row}) · {line.detail}</li>)}</ul>
        {more(result.ignoredList.length,result.ignored)}
      </details>}
      {result.notInFile>0&&<details>
        <summary>In Employee Master at this site but not in the lines checked: {count(result.notInFile)}</summary>
        <p>These are kept exactly as they are. If someone has left, set Status LEFT and the leaving date on Edit.</p>
        <ul>{result.notInFileList.map(line=><li key={line.employeeId+line.name}>{line.employeeId} · {line.name}{line.status?` · ${line.status}`:''}</li>)}</ul>
        {more(result.notInFileList.length,result.notInFile)}
      </details>}
      {/* Where each column of the file goes (owner, 23 Dec 2026, the one Import): every spelling of a detail is read
          into its one column; a heading HR Pulse does not know is named as not read. */}
      {preview.sheets.some(sheet=>sheet.mapping?.length)&&<details open>
        <summary>Columns found in your file</summary>
        {preview.sheets.filter(sheet=>sheet.mapping?.length).map(sheet=><div key={sheet.sheet} className="stp-preview stp-preview-scroll"><table data-smart-print="print" aria-label={`Columns of ${sheet.sheet}`}>
          <thead><tr><th>Heading in {sheet.sheet}</th><th>Goes to</th><th>Lines with a value</th></tr></thead>
          <tbody>{sheet.mapping!.map((column,index)=><tr key={index}><td>{column.heading}</td>
            <td>{column.to||<em>Not read (no column for it)</em>}</td><td>{count(column.filled)}</td></tr>)}</tbody>
        </table></div>)}
      </details>}
      <details>
        <summary>Sheets read</summary>
        <ul>{preview.sheets.map(sheet=><li key={sheet.sheet}>{sheet.sheet}: {sheet.note||`${count(sheet.read)} of ${count(sheet.rows)} lines. Used: ${sheet.used.join(', ')}.${sheet.ignored.length?` Not used: ${sheet.ignored.join(', ')}.`:''}`}</li>)}</ul>
      </details>
      {preview.problems.length>0&&<details>
        <summary>Lines of the file left out: {count(preview.problems.length)}</summary>
        <ul>{preview.problems.slice(0,300).map((line,index)=><li key={index}>{line.sheet} row {line.row}: {line.reason}{line.employeeId?` (${line.employeeId})`:''}{line.name?` ${line.name}`:''}</li>)}</ul>
      </details>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="primary" disabled={busy||stale||!(result.updated+result.added)} onClick={()=>void apply()}>
          {busy?'Updating…':single?`Apply ${plural(result.updated,'update')}`:`Apply ${plural(result.updated,'update')} and ${plural(result.added,'addition')}`}
        </button>
      </div>
    </dialog>}
  </>;
}

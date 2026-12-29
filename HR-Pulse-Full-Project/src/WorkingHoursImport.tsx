import DirectorApproval,{type ExcelApproval,type ExcelProof} from './DirectorApproval';
import {useEffect, useMemo, useRef, useState} from 'react';
import {api} from './api';
import {readWorkingHoursSheets, type WorkingHoursEntry, type WorkingHoursProblem} from '../server/working-hours-sheet.mjs';
import FilterEditor from './smartPrint/FilterEditor';
import {applySettings, type SpFilter} from './smartPrint/smartPrintModel';
import './smart-print.css';

/* Preview the Employee ID-matched hour updates and new employees before saving. */
type HeldLine = {employeeId:string;name:string;sheet:string;row:number;hours:string;detail:string};
type HeldKey = 'notFound'|'twoLines'|'twoHours';
type Result = ExcelApproval & {
  added?:number;duplicates?:number;addedList?:{employeeId:string;name:string;site:string;hours:string}[];siteOptions?:{code:string;label:string}[];
  applied:boolean;rows:number;people:number;updated:number;same:number;registerLines:number;joinedEmployees:number;
  held:Record<HeldKey,number>;lists:Record<HeldKey,HeldLine[]>;listLimit:number;
  /* Updated by Employee ID although the name is written differently: shown for information, never held. */
  nameDiffers?:number;nameDiffersList?:HeldLine[];
};
type Sheet = {sheet:string;rows:number;read:number;idColumn?:string;hoursColumn?:string;note?:string};
/* Import with filter (owner, 1 Dec 2026: "add import with filter to Update Working Hours too"). `all` is every line of
   the file; `entries` the lines of the Employee IDs last checked by the server, which Apply sends. A line ticked or
   left out takes every line of its Employee ID, so two different hours for one ID are still held, never half sent. */
type Preview = {siteCode:string;file:string;all:WorkingHoursEntry[];entries:WorkingHoursEntry[];problems:WorkingHoursProblem[];sheets:Sheet[];result:Result};
/** CMPL123 = CMLL123 = 123, as employeeNumber in server/employee-number.mjs; anything else as written. */
const idKey = (value:string) => {const match=value.trim().toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?(\d{1,9})$/);return match&&Number(match[1])>0?String(Number(match[1])):value.trim().toUpperCase();};
const lineColumns = [['employeeId','Employee ID'],['name','Name'],['hours','Working Hours'],['department','Department'],['designation','Designation'],['category','Category'],['status','Status'],['sheet','Sheet']].map(([key,label])=>({key,label}));
const LINES_SHOWN = 300;

const heldTitles:Record<HeldKey,string> = {
  notFound:'New Employee IDs held for review',
  twoLines:'Employee ID on two lines of Employee Master',
  twoHours:'Two different hours for one Employee ID in the file',
};
const count = (value:number) => value.toLocaleString('en-IN');

export async function readWorkingHoursWorkbook(file:File) {
  const {read,utils} = await import('xlsx');
  const workbook = read(await file.arrayBuffer(),{type:'array'});
  return readWorkingHoursSheets(workbook.SheetNames.map(name=>({name,rows:utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:''})})));
}

export default function WorkingHoursImport({grant,disabled,onDone,siteCode='',sites=[],pick}:{grant:string;disabled?:boolean;onDone:(message:string)=>void;siteCode?:string;sites?:{code:string;label:string}[];
  /** A file the one Import of Employee Master read as an hour-wise sheet: opened here as if it were chosen. */
  pick?:File}) {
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
  const send = (entries:WorkingHoursEntry[],apply:boolean,siteCode:string,proof:ExcelProof={},file="") => api<Result>(grant,'employee-master-working-hours','POST',{apply,siteCode,rows:entries,...proof,...(file?{file}:{})});

  async function choose(file:File) {
    setBusy(true); setError(''); setPreview(undefined);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Choose the hour-wise Excel file.');
      const sheets = await readWorkingHoursWorkbook(file);
      if (!sheets.entries.length) throw new Error('No Employee ID with working hours was found in this file.');
      const selectedSite=siteCode||(sites.length===1?sites[0].code:'');
      setSearch('');setFilters([]);setUnticked(new Set());
      setPreview({siteCode:selectedSite,file:file.name,...sheets,all:sheets.entries,result:await send(sheets.entries,false,selectedSite,{},file.name)});
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to read the working hours file.');
    } finally { setBusy(false); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the file handed over, once
  useEffect(()=>{if(pick)void choose(pick);},[pick]);
  async function update(proof:ExcelProof) {
    if (!preview || busy) return;
    setBusy(true); setError('');
    try {
      const result = await send(preview.entries,!proof.requestOtp,preview.siteCode,proof,preview.file);
      if(proof.requestOtp)return result;
      close();
      const leftOut=new Set(preview.all.map(entry=>idKey(entry.employeeId))).size-new Set(preview.entries.map(entry=>idKey(entry.employeeId))).size;
      onDone(`Working Hours updated for ${count(result.updated)} employee${result.updated===1?'':'s'}. ${count(result.added||0)} new employee${result.added===1?'':'s'} added. ${count(result.same)} already had the same hours. Existing employees not in the file were kept unchanged.`+(leftOut?` ${count(leftOut)} Employee ID${leftOut===1?' was':'s were'} left out by the filters.`:''));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update working hours.');
    } finally { setBusy(false); }
  }
  async function changeSite(next:string){
    if(!preview||busy)return;
    setBusy(true);setError('');
    try {setPreview({...preview,siteCode:next,result:await send(preview.entries,false,next,{},preview.file)});}
    catch(error){setError(error instanceof Error?error.message:'Unable to preview this site.');}
    finally{setBusy(false);}
  }
  function close() { dialog.current?.close?.(); setPreview(undefined); }
  async function check(){
    if(!preview||busy)return;
    setBusy(true);setError('');
    try {setPreview({...preview,entries:chosenEntries,result:await send(chosenEntries,false,preview.siteCode,{},preview.file)});}
    catch(error){setError(error instanceof Error?error.message:'Unable to check the chosen lines.');}
    finally{setBusy(false);}
  }

  const lines = useMemo(()=>(preview?.all||[]).map(entry=>({employeeId:entry.employeeId,name:entry.name,hours:entry.hours,sheet:`${entry.sheet} row ${entry.row}`,...entry.details})),[preview?.all]);
  const shown = useMemo(()=>applySettings(lines.map((line,index)=>({...line,__line:String(index)})),lineColumns,{columns:[],filters,search,sort:null}).map(line=>Number(line.__line)),[lines,filters,search]);
  const chosenIds = new Set(shown.filter(index=>!unticked.has(index)).map(index=>idKey(preview!.all[index].employeeId)));
  const chosenEntries = (preview?.all||[]).filter(entry=>chosenIds.has(idKey(entry.employeeId)));
  const sameEntries = (a:WorkingHoursEntry[],b:WorkingHoursEntry[]) => a.length===b.length&&a.every((entry,index)=>entry===b[index]);
  const stale = Boolean(preview)&&!sameEntries(chosenEntries,preview!.entries);
  const tick = (indexes:number[],on:boolean) => setUnticked(current=>{const next=new Set(current);indexes.forEach(index=>on?next.delete(index):next.add(index));return next;});

  const result = preview?.result, heldTotal = result ? Object.values(result.held).reduce((sum,value)=>sum+value,0) : 0;
  return <>
    <label className="file-label">{busy&&!preview?'Reading…':'Update Working Hours from Excel'}
      <input aria-label="Update Working Hours from Excel" type="file" accept=".xlsx,.xls" disabled={disabled||busy} onChange={event=>{
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void choose(file);
      }}/>
    </label>
    {error && !preview && <p role="alert" className="error">{error}</p>}
    {preview && result && <dialog ref={dialog} className="modal hr-register-details" aria-labelledby="working-hours-import-title"
      onCancel={event=>{event.preventDefault();if (!busy) close();}}>
      <div className="modal-heading">
        <h2 id="working-hours-import-title">Update Working Hours</h2>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
      </div>
      <p>{preview.file}: existing Employee IDs update Working Hours only. New IDs are added using the Excel work details and selected site. No existing employee is removed or moved.</p>
      <section className="stp-panel stp-filters" aria-label="Choose the lines">
        <FilterEditor columns={lineColumns} rows={lines} search={search} filters={filters} heading="Choose the lines to apply"
          onChange={next=>{if(next.search!==undefined)setSearch(next.search);if(next.filters)setFilters(next.filters);}}/>
        <p className="stp-summary">{count(chosenIds.size)} Employee ID{chosenIds.size===1?'':'s'} chosen · {count(shown.length)} of {count(lines.length)} lines shown. A line chosen takes every line of its Employee ID.</p>
        <div className="stp-row">
          <button type="button" disabled={busy} onClick={()=>tick(shown,true)}>Tick all shown</button>
          <button type="button" disabled={busy} onClick={()=>tick(shown,false)}>Untick all shown</button>
          <button type="button" className="primary" disabled={busy||(!stale&&!error)||!chosenEntries.length} onClick={()=>void check()}>Check chosen lines</button>
        </div>
        <div className="stp-preview stp-preview-scroll"><table>
          <thead><tr><th><span className="sr-only">Apply</span></th>{lineColumns.map(column=><th key={column.key}>{column.label}</th>)}</tr></thead>
          <tbody>{shown.slice(0,LINES_SHOWN).map(index=><tr key={index}>
            <td><input type="checkbox" aria-label={`Apply ${lines[index].employeeId} ${lines[index].name}`.trim()} checked={!unticked.has(index)} disabled={busy} onChange={event=>tick([index],event.target.checked)}/></td>
            {lineColumns.map(column=><td key={column.key}>{(lines[index] as Record<string,string|undefined>)[column.key]}</td>)}
          </tr>)}
          {!shown.length&&<tr><td colSpan={lineColumns.length+1}>No lines match the filters.</td></tr>}</tbody>
        </table></div>
        {shown.length>LINES_SHOWN&&<p className="stp-summary">The first {count(LINES_SHOWN)} lines are listed; the rest follow Tick all shown / Untick all shown.</p>}
        {stale&&<p className="stp-note" role="status">The choice changed. Press Check chosen lines to see what will change before applying.</p>}
      </section>
      <label>Site for new employees<select value={preview.siteCode} disabled={busy} onChange={event=>void changeSite(event.target.value)}>
        <option value="">Select a site to add new employees</option>
        {(result.siteOptions||sites).map(site=><option key={site.code} value={site.code}>{site.label}</option>)}
      </select></label>
      <p>Existing employees keep their names, site and other details. New employees need a name and valid working hours; status defaults to Active when it is not supplied in Excel.</p>
      <dl>
        <div><dt>Rows read from the file</dt><dd>{count(preview.all.length)}</dd></div>
        <div><dt>Rows chosen and checked</dt><dd>{count(preview.entries.length)}</dd></div>
        <div><dt>Working Hours will be updated</dt><dd><strong>{count(result.updated)}</strong></dd></div>
        <div><dt>New Employee IDs to add</dt><dd><strong>{count(result.added||0)}</strong></dd></div>
        <div><dt>Repeated rows grouped by Employee ID</dt><dd>{count(result.duplicates||0)}</dd></div>
        <div><dt>Already the same hours</dt><dd>{count(result.same)}</dd></div>
        <div><dt>Held, nothing changes for them</dt><dd>{count(heldTotal)}</dd></div>
        <div><dt>Rows of the file left out</dt><dd>{count(preview.problems.length)}</dd></div>
      </dl>
      {Boolean(result.added)&&<details>
        <summary>New employees to add: {count(result.added||0)}</summary>
        <ul>{(result.addedList||[]).map(employee=><li key={employee.employeeId}>{employee.employeeId} · {employee.name} · {employee.site} · {employee.hours}</li>)}</ul>
        {(result.added||0)>(result.addedList||[]).length&&<p>The first {count(result.listLimit)} are shown.</p>}
      </details>}
      <details>
        <summary>Sheets read</summary>
        <ul>{preview.sheets.map(sheet=><li key={sheet.sheet}>{sheet.sheet}: {sheet.note || `${count(sheet.read)} of ${count(sheet.rows)} rows (Employee ID from "${sheet.idColumn}", hours from "${sheet.hoursColumn}")`}</li>)}</ul>
      </details>
      {(Object.keys(heldTitles) as HeldKey[]).filter(key=>result.held[key]).map(key=><details key={key}>
        <summary>{heldTitles[key]}: {count(result.held[key])}</summary>
        <ul>{result.lists[key].map((line,index)=><li key={index}>{line.employeeId} {line.name} ({line.sheet} row {line.row}, {line.hours}){line.detail?` · ${line.detail}`:''}</li>)}</ul>
        {result.held[key]>result.lists[key].length && <p>The first {count(result.listLimit)} are shown.</p>}
      </details>)}
      {Boolean(result.nameDiffers) && <details>
        <summary>Updated by Employee ID, name written differently: {count(result.nameDiffers||0)}</summary>
        <p>These are updated. Check that each Employee ID belongs to the person named in the sheet.</p>
        <ul>{(result.nameDiffersList||[]).map((line,index)=><li key={index}>{line.employeeId} {line.name} ({line.sheet} row {line.row}, {line.hours}) · {line.detail}</li>)}</ul>
        {(result.nameDiffers||0)>(result.nameDiffersList||[]).length && <p>The first {count(result.listLimit)} are shown.</p>}
      </details>}
      {preview.problems.length>0 && <details>
        <summary>Rows of the file left out: {count(preview.problems.length)}</summary>
        <ul>{preview.problems.slice(0,300).map((line,index)=><li key={index}>{line.sheet} row {line.row}: {line.reason}{line.employeeId?` (${line.employeeId})`:''}</li>)}</ul>
      </details>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <DirectorApproval preview={preview} busy={busy} stale={stale} submit={update}/>
      </div>
    </dialog>}
  </>;
}

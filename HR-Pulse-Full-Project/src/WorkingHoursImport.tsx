import {useEffect, useRef, useState} from 'react';
import {api} from './api';
import {readWorkingHoursSheets, type WorkingHoursEntry, type WorkingHoursProblem} from '../server/working-hours-sheet.mjs';

/* Preview the Employee ID-matched hour updates and new employees before saving. */
type HeldLine = {employeeId:string;name:string;sheet:string;row:number;hours:string;detail:string};
type HeldKey = 'notFound'|'twoLines'|'twoHours';
type Result = {
  added?:number;duplicates?:number;addedList?:{employeeId:string;name:string;site:string;hours:string}[];siteOptions?:{code:string;label:string}[];
  applied:boolean;rows:number;people:number;updated:number;same:number;registerLines:number;joinedEmployees:number;
  held:Record<HeldKey,number>;lists:Record<HeldKey,HeldLine[]>;listLimit:number;
  /* Updated by Employee ID although the name is written differently: shown for information, never held. */
  nameDiffers?:number;nameDiffersList?:HeldLine[];
};
type Sheet = {sheet:string;rows:number;read:number;idColumn?:string;hoursColumn?:string;note?:string};
type Preview = {siteCode:string;file:string;entries:WorkingHoursEntry[];problems:WorkingHoursProblem[];sheets:Sheet[];result:Result};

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

export default function WorkingHoursImport({grant,disabled,onDone,siteCode='',sites=[]}:{grant:string;disabled?:boolean;onDone:(message:string)=>void;siteCode?:string;sites?:{code:string;label:string}[]}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [preview,setPreview] = useState<Preview>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element = dialog.current;
    if (!element || !preview) return;
    if (typeof element.showModal==='function' && !element.open) element.showModal(); else element.open = true;
  },[preview]);
  const send = (entries:WorkingHoursEntry[],apply:boolean,siteCode:string) => api<Result>(grant,'employee-master-working-hours','POST',{apply,siteCode,rows:entries});

  async function choose(file:File) {
    setBusy(true); setError(''); setPreview(undefined);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Choose the hour-wise Excel file.');
      const sheets = await readWorkingHoursWorkbook(file);
      if (!sheets.entries.length) throw new Error('No Employee ID with working hours was found in this file.');
      const selectedSite=siteCode||(sites.length===1?sites[0].code:'');
      setPreview({siteCode:selectedSite,file:file.name,...sheets,result:await send(sheets.entries,false,selectedSite)});
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to read the working hours file.');
    } finally { setBusy(false); }
  }
  async function update() {
    if (!preview || busy) return;
    setBusy(true); setError('');
    try {
      const result = await send(preview.entries,true,preview.siteCode);
      close();
      onDone(`Working Hours updated for ${count(result.updated)} employee${result.updated===1?'':'s'}. ${count(result.added||0)} new employee${result.added===1?'':'s'} added. ${count(result.same)} already had the same hours. Existing employees not in the file were kept unchanged.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update working hours.');
    } finally { setBusy(false); }
  }
  async function changeSite(next:string){
    if(!preview||busy)return;
    setBusy(true);setError('');
    try {setPreview({...preview,siteCode:next,result:await send(preview.entries,false,next)});}
    catch(error){setError(error instanceof Error?error.message:'Unable to preview this site.');}
    finally{setBusy(false);}
  }
  function close() { dialog.current?.close?.(); setPreview(undefined); }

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
      <label>Site for new employees<select value={preview.siteCode} disabled={busy} onChange={event=>void changeSite(event.target.value)}>
        <option value="">Select a site to add new employees</option>
        {(result.siteOptions||sites).map(site=><option key={site.code} value={site.code}>{site.label}</option>)}
      </select></label>
      <p>Existing employees keep their names, site and other details. New employees need a name and valid working hours; status defaults to Active when it is not supplied in Excel.</p>
      <dl>
        <div><dt>Rows read from the file</dt><dd>{count(preview.entries.length)}</dd></div>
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
        <button type="button" className="primary" disabled={busy||!(result.updated+(result.added||0))} onClick={()=>void update()}>
          {busy?'Updating…':`Apply ${count(result.updated)} update${result.updated===1?'':'s'} and ${count(result.added||0)} addition${result.added===1?'':'s'}`}
        </button>
      </div>
    </dialog>}
  </>;
}

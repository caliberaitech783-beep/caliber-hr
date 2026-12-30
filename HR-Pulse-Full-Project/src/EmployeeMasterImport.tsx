import DirectorApproval,{type ExcelApproval,type ExcelProof} from './DirectorApproval';
import {useMemo, useRef, useState, useEffect} from 'react';
import {Upload} from 'lucide-react';
import {api} from './api';
import {downloadWorkbook} from './excelFiles';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {OTHER_TARGET, readEmployeeMasterUpdateSheets, UPDATE_FIELDS, type EmployeeMasterUpdateEntry, type UpdateColumn} from '../server/employee-master-update-sheet.mjs';
import {readWorkingHoursWorkbook} from './WorkingHoursImport';

/* The one Import of Employee Master (owner, 23 Dec 2026, Employee-Master-Import-Export-Preview.html, "Yes, build it"):
   one button, one window, four steps: Choose file → Columns → Check lines → Done. HR makes no choice of what the file
   is: each Employee ID that is in Employee Master is updated, one that is not is a new person (listed apart, added only
   when ticked). A heading HR Pulse does not know can be pointed to a column by a head office login, and is remembered
   for every login. A sheet with no Employee ID heading is tried as the sites' hour-wise sheet (WorkingHoursImport).
   What a file may change is the server's rule (server/employee-master-update.mjs), unchanged. */
type Change = {field:string;label:string;from:string;to:string};
type Held = {employeeId:string;name:string;sheet:string;row:number;detail:string};
type HeldKey = 'twoValues'|'twoLines'|'otherSite'|'otherName'|'joined'|'notFound';
type Result = ExcelApproval & {
  applied:boolean;rows:number;people:number;updated:number;added:number;same:number;secondAccounts?:number;
  updatedList:{employeeId:string;name:string;site:string;sheet:string;row:number;changes:Change[]}[];
  addedList:{employeeId:string;name:string;site:string;department:string;designation:string}[];
  held:Record<HeldKey,number>;lists:Record<HeldKey,Held[]>;ignored:number;ignoredList:Held[];
  siteOptions:{code:string;label:string}[];newIds?:string[];
  /** The Column Status file's mandatory boxes still blank after this upload, for each employee of the file. Listed only; absent when not read. */
  mandatory?:number;mandatoryList?:{employeeId:string;name:string;missing:string[]}[];
};
type RawSheet = {name:string;rows:unknown[][];rawRows:unknown[][]};
type Tile = 'upd'|'new'|'same'|'held'|'cell'|'mand';
type Line = {id:string;employeeId:string;name:string;what:string[];mark:string;tone:string};

const STEPS = ['Choose file','Columns','Check lines','Done'];
const LINES_SHOWN = 300;
const heldTitles:Record<HeldKey,string> = {
  otherName:'Another name on this Employee ID in Employee Master',
  otherSite:'At another site (a site move is an Employee Transfer)',
  twoLines:'Employee ID on two lines of Employee Master',
  twoValues:'One Employee ID twice in the file with different details',
  joined:'Joined through HR Pulse (edit under Update Existing Employee)',
  notFound:'New Employee ID that cannot be added',
};
/** CMPL123 = CMLL123 = 123, as employeeNumber in server/employee-number.mjs. */
const idKey = (value:string) => {const match=value.trim().toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?(\d{1,9})$/);return match&&Number(match[1])>0?String(Number(match[1])):value.trim().toUpperCase();};
const count = (value:number) => value.toLocaleString('en-IN');
const plural = (value:number,word:string) => `${count(value)} ${word}${value===1?'':'s'}`;

async function readSheets(file:File):Promise<RawSheet[]> {
  const {read,utils} = await import('xlsx');
  const workbook = read(await file.arrayBuffer(),{type:'array'});
  return workbook.SheetNames.map(name=>({name,rows:utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:'',raw:false}),
    rawRows:utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:'',raw:true})}));
}

export default function EmployeeMasterImport({grant,disabled,onDone,onHourWise,onCurrent,onBlank,siteCode='',sites=[]}:{grant:string;disabled?:boolean;onDone:(message:string)=>void;
  /** The file is the sites' hour-wise sheet: the page opens it in the hour-wise reader. */
  onHourWise:(file:File)=>void;
  /** Downloads the current data of the list (All details, one sheet), to correct and upload again. */
  onCurrent?:()=>void;
  /** Downloads the blank format: every column of Employee Master in the page's order, headings only. */
  onBlank?:()=>void;siteCode?:string;sites?:{code:string;label:string}[]}) {
  const [open,setOpen] = useState(false);
  const [step,setStep] = useState(0);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const [file,setFile] = useState<{file:File;name:string;sheets:RawSheet[];hourWise:boolean;hours?:string}>();
  const [saved,setSaved] = useState<Record<string,string>>({});
  const [pointed,setPointed] = useState<Record<string,string>>({});
  const [canPoint,setCanPoint] = useState(false);
  const [remember,setRemember] = useState(true);
  const [site,setSite] = useState('');
  const [preview,setPreview] = useState<Result>();
  const [final,setFinal] = useState<Result>();
  const [tile,setTile] = useState<Tile>('upd');
  const [search,setSearch] = useState('');
  const [offUpdates,setOffUpdates] = useState<Set<string>>(()=>new Set());
  const [onNew,setOnNew] = useState<Set<string>>(()=>new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element = dialog.current;
    if (!element || !open) return;
    if (typeof element.showModal==='function' && !element.open) element.showModal(); else element.open = true;
  },[open]);

  const read = useMemo(()=>file&&!file.hourWise?readEmployeeMasterUpdateSheets(file.sheets,'',pointed):undefined,[file,pointed]);
  const send = (body:Record<string,unknown>) => api<Result>(grant,'employee-master-update','POST',body);

  function start() {
    setOpen(true);setStep(0);setBusy('');setError('');setFile(undefined);setPreview(undefined);setFinal(undefined);setSearch('');
    setSite(siteCode||(sites.length===1?sites[0].code:''));
    // The headings pointed by hand before, by any login. The import still works when they cannot be read.
    api<{canPoint:boolean;headings:{key:string;target:string}[]}>(grant,'employee-master-update','POST',{headings:'read'})
      .then(answer=>{const map=Object.fromEntries(answer.headings.filter(line=>line.target!==OTHER_TARGET).map(line=>[line.key,line.target]));setSaved(map);setPointed(map);setCanPoint(answer.canPoint);})
      .catch(()=>{setSaved({});setPointed({});setCanPoint(false);});
  }
  function close() {
    dialog.current?.close?.();setOpen(false);
    if (final) onDone(`Employee Master updated from ${file?.name}: ${plural(final.updated,'employee')} changed, ${plural(final.added,'new employee')} added.`);
  }
  async function choose(chosen:File) {
    setBusy('Reading the file…');setError('');setFile(undefined);setPreview(undefined);
    try {
      if (!/\.xlsx?$/i.test(chosen.name)) throw new Error('Choose an Excel file (.xlsx or .xls).');
      const sheets = await readSheets(chosen);
      const details = readEmployeeMasterUpdateSheets(sheets,'',pointed);
      if (details.entries.length) {
        // A column of hours that no column reads (Shift Time, Shift Hours): the file may be the sites' hour-wise sheet.
        const hours = details.sheets.flatMap(sheet=>sheet.mapping??[]).find(column=>!column.known&&!column.to&&/SHIFT|HOUR|HRS/.test(column.key))?.heading;
        setFile({file:chosen,name:chosen.name,sheets,hourWise:false,hours:hours&&(await readWorkingHoursWorkbook(chosen)).entries.length?hours:undefined});
        return;
      }
      // No Employee ID and Name heading: the sites' hour-wise sheet has no fixed headings, its reader finds the columns by what they hold.
      if ((await readWorkingHoursWorkbook(chosen)).entries.length) { setFile({file:chosen,name:chosen.name,sheets,hourWise:true}); return; }
      throw new Error('No line with an Employee ID was found in this file. The first rows need a heading such as Employee ID or Emp Code, and one for the Name.');
    } catch (error) { setError(error instanceof Error?error.message:'The file could not be read.'); }
    finally { setBusy(''); }
  }
  function hourWise() { if (!file) return; const chosen=file.file; dialog.current?.close?.();setOpen(false);onHourWise(chosen); }

  async function check() {
    if (!read) return;
    setBusy('Checking the lines…');setError('');
    try {
      // What was pointed in this window is remembered for every login (a head office login only).
      const changed = [...new Set([...Object.keys(pointed),...Object.keys(saved)])].filter(key=>(pointed[key]||'')!==(saved[key]||''));
      if (canPoint&&remember&&changed.length) {
        const heading = (key:string) => read.sheets.flatMap(sheet=>sheet.mapping??[]).find(column=>column.key===key)?.heading||key;
        await api(grant,'employee-master-update','POST',{headings:changed.map(key=>({heading:heading(key),target:pointed[key]||'skip'}))});
        setSaved(pointed);
      }
      const result = await send({apply:false,full:true,siteCode:site,file:file!.name,rows:read.entries,extra:read.extra});
      setPreview(result);setOffUpdates(new Set());setOnNew(new Set());setSearch('');
      setTile(result.updated?'upd':result.added?'new':Object.values(result.held).some(Boolean)||read.problems.length?'held':result.ignored?'cell':'same');
      setStep(2);
    } catch (error) { setError(error instanceof Error?error.message:'The lines could not be checked.'); }
    finally { setBusy(''); }
  }
  const updates = preview?.updatedList.filter(line=>!offUpdates.has(idKey(line.employeeId))).length ?? 0;
  const additions = preview?.addedList.filter(line=>onNew.has(idKey(line.employeeId))).length ?? 0;
  const selection=useMemo(()=>({result:{updated:updates,added:additions}}),[updates,additions,preview,offUpdates,onNew]);
  async function save(proof:ExcelProof) {
    if (!read||!preview) return;
    const chosen = new Set([...preview.updatedList.map(line=>idKey(line.employeeId)).filter(id=>!offUpdates.has(id)),...onNew]);
    const rows = read.entries.filter(entry=>chosen.has(idKey(entry.employeeId)));
    if (!rows.length) { setError('Tick at least one line to save.'); return; }
    setBusy(proof.requestOtp?'Requesting OTP…':'Saving…');setError('');
    const body={full:true,siteCode:site,file:file!.name,rows,extra:read.extra};
    try {
      if(proof.requestOtp){
        const checked=await send({...body,apply:false});
        const selected=(list:{employeeId:string}[])=>list.filter(line=>chosen.has(idKey(line.employeeId)));
        if(JSON.stringify(checked.updatedList)!==JSON.stringify(selected(preview.updatedList))||
           JSON.stringify(checked.addedList)!==JSON.stringify(selected(preview.addedList)))
          throw new Error('The selected changes are out of date. Press Back, then Next to check them again.');
        const sent=await send({...body,apply:false,requestOtp:true,planHash:checked.planHash});
        return {...sent,planHash:checked.planHash};
      }
      setFinal(await send({...body,...proof,apply:true}));setStep(3);
    }
    catch (error) { setError(error instanceof Error?error.message:'Employee Master could not be updated.'); }
    finally { setBusy(''); }
  }

  const heldLines = useMemo(()=>preview&&read?[
    ...(Object.keys(heldTitles) as HeldKey[]).flatMap(key=>(preview.lists[key]??[]).map(line=>({employeeId:line.employeeId,name:line.name,sheet:line.sheet,row:line.row,
      reason:key==='notFound'&&line.detail?line.detail:`${heldTitles[key]}${line.detail?`: ${line.detail}`:''}`}))),
    ...read.problems.map(line=>({employeeId:line.employeeId,name:line.name,sheet:line.sheet,row:line.row,reason:line.reason})),
  ]:[],[preview,read]);
  const lines:Line[] = useMemo(()=>{
    if (!preview) return [];
    if (tile==='upd') return preview.updatedList.map(line=>({id:idKey(line.employeeId),employeeId:line.employeeId,name:line.name,what:line.changes.map(change=>`${change.label}: ${change.from||'(blank)'} → ${change.to}`),mark:'Will update',tone:'ok'}));
    if (tile==='new') return preview.addedList.map(line=>({id:idKey(line.employeeId),employeeId:line.employeeId,name:line.name,what:[['New at '+line.site,line.designation,line.department].filter(Boolean).join(' · ')],mark:'New – tick to add',tone:'new'}));
    if (tile==='held') return heldLines.map((line,index)=>({id:String(index),employeeId:line.employeeId||'—',name:line.name||`(${line.sheet} row ${line.row})`,what:[line.reason],mark:'Held',tone:'bad'}));
    if (tile==='mand') return (preview.mandatoryList??[]).map((line,index)=>({id:String(index),employeeId:line.employeeId,name:line.name,what:[line.missing.join(', ')],mark:`${line.missing.length} missing`,tone:'warn'}));
    if (tile==='cell') return preview.ignoredList.map((line,index)=>({id:String(index),employeeId:line.employeeId,name:line.name,what:[line.detail],mark:'Cell skipped',tone:'warn'}));
    return [];
  },[preview,tile,heldLines]);
  const shown = lines.filter(line=>matchesSmartSearch(search,line.employeeId,line.name,...line.what));
  const tickable = tile==='upd'||tile==='new';
  const isOn = (id:string) => tile==='upd'?!offUpdates.has(id):onNew.has(id);
  const tick = (ids:string[],on:boolean) => {
    const change = (old:Set<string>,add:boolean) => {const next=new Set(old);ids.forEach(id=>add?next.add(id):next.delete(id));return next;};
    if (tile==='upd') setOffUpdates(old=>change(old,!on)); else setOnNew(old=>change(old,on));
  };
  const columns = read?.sheets ?? [];
  const unknown = columns.flatMap(sheet=>sheet.mapping??[]).filter(column=>!column.known);
  const lineCount = read ? read.entries.length+read.problems.length : 0;
  const tiles:[Tile,number,string][] = preview ? [['upd',preview.updated,'Will update'],['new',preview.added,'New people'],['same',preview.same,'Already the same'],['held',heldLines.length,'Held'],['cell',preview.ignored,'Cells skipped'],
    ...(preview.mandatory===undefined?[]:[['mand',preview.mandatory,'Mandatory missing'] as [Tile,number,string]])] : [];
  const target = (column:UpdateColumn) => <select aria-label={`Where ${column.heading} goes`} value={pointed[column.key]||''} disabled={Boolean(busy)}
    onChange={event=>setPointed(old=>{const next={...old};if(event.target.value)next[column.key]=event.target.value;else delete next[column.key];return next;})}>
    <option value="">Do not import</option>
    <optgroup label="A column of Employee Master">{UPDATE_FIELDS.map(([field,label])=><option key={field} value={field}>{label}</option>)}</optgroup>
  </select>;

  async function heldExcel() {
    await downloadWorkbook('Employee-Master-import-held',[
      {name:'Held lines',columns:['Employee ID','Name','Sheet','Row','Reason'],rows:heldLines.map(line=>({'Employee ID':line.employeeId,Name:line.name,Sheet:line.sheet,Row:line.row,Reason:line.reason}))},
      ...(preview?.ignoredList.length?[{name:'Cells skipped',columns:['Employee ID','Name','Sheet','Row','Cell not used'],rows:preview.ignoredList.map(line=>({'Employee ID':line.employeeId,Name:line.name,Sheet:line.sheet,Row:line.row,'Cell not used':line.detail}))}]:[]),
      ...(preview?.mandatoryList?.length?[{name:'Mandatory missing',columns:['Employee ID','Name','Mandatory boxes still blank'],rows:preview.mandatoryList.map(line=>({'Employee ID':line.employeeId,Name:line.name,'Mandatory boxes still blank':line.missing.join(', ')}))}]:[]),
    ],`Employee Master import: held lines of ${file?.name}`);
  }
  async function changesExcel() {
    if (!final) return;
    await downloadWorkbook('Employee-Master-import-changes',[
      {name:'Changes',columns:['Employee ID','Name','Site','Column','Old value','New value'],rows:final.updatedList.flatMap(line=>line.changes.map(change=>({'Employee ID':line.employeeId,Name:line.name,Site:line.site,Column:change.label,'Old value':change.from,'New value':change.to})))},
      ...(final.addedList.length?[{name:'New employees',columns:['Employee ID','Name','Site','Department','Designation'],rows:final.addedList.map(line=>({'Employee ID':line.employeeId,Name:line.name,Site:line.site,Department:line.department,Designation:line.designation}))}]:[]),
    ],`Employee Master import: what changed from ${file?.name}`);
  }

  return <>
    <button type="button" className="em-btn" disabled={disabled} onClick={start}><Upload aria-hidden="true"/><span>Import</span></button>
    {open && <dialog ref={dialog} className="modal em-imp" aria-labelledby="em-import-title" onCancel={event=>{event.preventDefault();if (!busy) close();}}>
      <div className="em-imp-top"><h2 id="em-import-title">Import employees from Excel</h2><button type="button" disabled={Boolean(busy)} onClick={close}>{final?'Close':'Cancel'}</button></div>
      <ol className="em-imp-steps" aria-label="Steps">{STEPS.map((name,index)=><li key={name} className={index===step?'on':index<step?'done':''} aria-current={index===step?'step':undefined}><i>{index<step?'✓':index+1}</i>{name}</li>)}</ol>
      <div className="em-imp-body">
        {error && <p role="alert" className="error">{error}</p>}
        {step===0 && <>
          <div className="em-imp-drop" onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();const dropped=event.dataTransfer.files?.[0];if(dropped&&!busy)void choose(dropped);}}>
            <b>Drop the Excel file here, or choose it</b>
            <span>Any site’s sheet. HR Pulse finds the Employee ID column and reads the rest by its headings.</span>
            <label className="file-label">{busy||'Choose file…'}
              <input aria-label="Excel file of employees" type="file" accept=".xlsx,.xls" disabled={Boolean(busy)} onChange={event=>{const chosen=event.target.files?.[0];event.target.value='';if(chosen)void choose(chosen);}}/>
            </label>
            {file && <p className="em-imp-file" role="status">{file.name} · {plural(file.sheets.length,'sheet')}{read?` · ${plural(lineCount,'line')}`:''}</p>}
          </div>
          {file?.hourWise && <p className="em-imp-read" role="status">Read as an <b>hour-wise sheet</b>: no Employee ID heading was found, so only the Working Hours of each Employee ID are read. Next opens it.</p>}
          {read && <p className="em-imp-read" role="status">Read as <b>employee details</b>: {plural(read.entries.length,'line')} with an Employee ID{read.problems.length?`, ${count(read.problems.length)} left out`:''}.
            {' '}{file?.hours&&<>Its column “{file.hours}” is read by no column. </>}<button type="button" className="em-imp-link" onClick={hourWise}>It is the sites’ hour-wise sheet: read only Working Hours</button></p>}
          {read && <label className="em-imp-site">Site of this file
            <select value={site} onChange={event=>setSite(event.target.value)}>
              <option value="">Any of my sites (nobody is added)</option>
              {sites.map(entry=><option key={entry.code} value={entry.code}>{entry.label}</option>)}
            </select>
            <small>Choose the site only when the file has new people: they are added there, and a line of another site is then held.</small>
          </label>}
          <div className="em-imp-row">
            {onBlank && <button type="button" onClick={onBlank}>Download blank format</button>}
            {onCurrent && <button type="button" onClick={onCurrent}>Download current data, to correct</button>}
          </div>
        </>}
        {step===1 && read && <>
          <p>Where each column of your file goes. A column not read changes nothing.{unknown.length?canPoint?' Choose where the headings HR Pulse does not know go.':' A head office login can point a heading HR Pulse does not know to a column.':''}</p>
          {columns.map(sheet=><div key={sheet.sheet} className="em-imp-table"><table data-smart-print="off" aria-label={`Columns of ${sheet.sheet}`}>
            <thead><tr><th>Heading in {sheet.sheet}</th><th>Goes to</th><th>Lines with a value</th></tr></thead>
            <tbody>{(sheet.mapping??[]).map((column,index)=><tr key={index}><td>{column.heading}</td>
              <td>{column.known ? (column.to ? <span className="em-imp-mark ok">{column.to}</span> : <span className="em-imp-mark off">Not read: never changed by a file, or read from another column</span>)
                : canPoint ? <>{target(column)} <span className="em-imp-mark warn">not known</span></>
                : column.to ? <span className="em-imp-mark ok">{column.to}</span> : <span className="em-imp-mark warn">Not read (no column for it)</span>}</td>
              <td>{count(column.filled)}</td></tr>)}
              {sheet.note&&<tr><td colSpan={3}>{sheet.note}</td></tr>}</tbody>
          </table></div>)}
          {canPoint&&unknown.length>0&&<label className="em-imp-check"><input type="checkbox" checked={remember} onChange={event=>setRemember(event.target.checked)}/> Remember my choices for these headings, for every login</label>}
        </>}
        {step===2 && preview && <>
          <div className="em-imp-tiles" role="group" aria-label="Lines of the file">{tiles.map(([key,value,label])=>
            <button key={key} type="button" className={key===tile?'on':''} aria-pressed={key===tile} onClick={()=>{setTile(key);setSearch('');}}><b>{count(value)}</b>{label}</button>)}</div>
          {Boolean(preview.secondAccounts)&&<p className="help-text" role="note" aria-label="Second bank accounts">{plural(preview.secondAccounts??0,'second bank account')} of this file will be added to Bank accounts as Inactive: no salary moves, the bank on record stays.</p>}
          {tile==='same' ? <p>{plural(preview.same,'employee')} of the file {preview.same===1?'is':'are'} already the same in Employee Master. Nothing changes for them.</p> : <>
            {tile==='new'&&<p>{preview.added?'These Employee IDs are not in Employee Master. Each is added only when ticked.':site?'No new Employee ID in this file.':'A new Employee ID is added only when the site of the file is chosen in step 1; they are under Held.'}</p>}
            {tile==='cell'&&<p>The rest of these lines is still applied; what is saved for these cells stays.</p>}
            {tile==='mand'&&<p>{preview.mandatory?'Mandatory boxes these employees will still be missing after this upload. Listed only: no line is held for it. Fill them in the file, or later on the employee form.':'No employee of this file will be missing a mandatory box after this upload.'}</p>}
            <div className="em-imp-row">
              <input type="search" aria-label="Search in these lines" placeholder="Search in these lines" value={search} onChange={event=>setSearch(event.target.value)}/>
              {tickable&&<><button type="button" onClick={()=>tick(shown.map(line=>line.id),true)}>Tick all shown</button><button type="button" onClick={()=>tick(shown.map(line=>line.id),false)}>Untick all shown</button></>}
            </div>
            <div className="em-imp-table"><table data-smart-print="off" aria-label={tiles.find(([key])=>key===tile)?.[2]}>
              <thead><tr>{tickable&&<th><span className="sr-only">Save</span></th>}<th>Employee ID</th><th>Name</th><th>What happens</th><th>Result</th></tr></thead>
              <tbody>{shown.slice(0,LINES_SHOWN).map((line,index)=><tr key={line.id+':'+index}>
                {tickable&&<td><input type="checkbox" aria-label={`${tile==='upd'?'Update':'Add'} ${line.employeeId} ${line.name}`.trim()} checked={isOn(line.id)} onChange={event=>tick([line.id],event.target.checked)}/></td>}
                <td><b>{line.employeeId}</b></td><td>{line.name}</td><td>{line.what.map((text,at)=><div key={at}>{text}</div>)}</td><td><span className={`em-imp-mark ${line.tone}`}>{line.mark}</span></td>
              </tr>)}
              {!shown.length&&<tr><td colSpan={tickable?5:4}>{lines.length?'No line matches the search.':'No lines here.'}</td></tr>}</tbody>
            </table></div>
            {shown.length>LINES_SHOWN&&<p className="em-imp-small">The first {count(LINES_SHOWN)} of {count(shown.length)} lines are listed; the rest follow Tick all shown / Untick all shown.</p>}
          </>}
        </>}
        {step===3 && final && preview && <>
          <h3 className="em-imp-done">✓ Saved</h3>
          {Boolean(final.secondAccounts)&&<p className="help-text" role="note" aria-label="Second bank accounts">{plural(final.secondAccounts??0,'second bank account')} added to Bank accounts as Inactive: no salary moves. Make one Active there, with the Site HR's and the RHR's OTP.</p>}
          <div className="em-imp-tiles static" role="group" aria-label="What was saved">
            {([[lineCount,'lines read'],[final.updated,'employees updated'],[final.updatedList.reduce((sum,line)=>sum+line.changes.length,0),'details changed'],[final.added,'new employees added'],[preview.same,'already the same'],[heldLines.length,'held'],
              [preview.updated-final.updated+preview.added-final.added,'not ticked or changed meanwhile']] as [number,string][]).map(([value,label])=><div key={label}><b>{count(value)}</b>{label}</div>)}
          </div>
          <div className="em-imp-row">
            {heldLines.length+preview.ignoredList.length+(preview.mandatoryList?.length??0)>0&&<button type="button" onClick={()=>void heldExcel()}>Download the held lines as Excel, with the reason</button>}
            <button type="button" onClick={()=>void changesExcel()}>Download what changed (old → new) as Excel</button>
          </div>
          <p className="em-imp-small">Every change is in the Audit Trail with the file’s name.</p>
        </>}
      </div>
      <div className="em-imp-foot">
        {step>0&&step<3 ? <button type="button" disabled={Boolean(busy)} onClick={()=>{setError('');setStep(step-1);}}>Back</button> : <span/>}
        {step===0 && <button type="button" className="primary" disabled={Boolean(busy)||!file} onClick={()=>file?.hourWise?hourWise():setStep(1)}>Next</button>}
        {step===1 && <button type="button" className="primary" disabled={Boolean(busy)||!read?.entries.length} onClick={()=>void check()}>{busy||'Next'}</button>}
        {step===2 && (updates ? <DirectorApproval preview={selection} busy={Boolean(busy)} stale={false} submit={save}/> :
          <button type="button" className="primary" disabled={Boolean(busy)||!additions} onClick={()=>void save({})}>{busy||`Add ${plural(additions,'new employee')}`}</button>)}
        {step===3 && <button type="button" className="primary" onClick={close}>Close</button>}
      </div>
    </dialog>}
  </>;
}

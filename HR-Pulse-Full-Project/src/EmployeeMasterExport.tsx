import {useEffect, useRef, useState} from 'react';
import {downloadBlob} from './api';
import {downloadWorkbook} from './excelFiles';
import TableSmartPrint from './smartPrint/TableSmartPrint';
import {buildReport, defaultSettings, layoutReport, reportFileName, reportPdfFile, type Report, type SpColumn, type SpRow} from './smartPrint/smartPrintModel';
import {smartPrintAccount} from './smartPrint/smartPrintStore';

/* The one Export of Employee Master (owner, 23 Dec 2026, Employee-Master-Import-Export-Preview.html, "Yes, build it"),
   in place of the Print/Export menu: 1. which employees (as filtered now, every employee of my sites, the ticked
   lines), 2. which details (the tabs, and single columns), 3. as what (Excel in one sheet, which Import reads back;
   Excel with a sheet for each tab; PDF on A3 with its pages counted first; Smart Print). Employee ID, Name and Site
   are always in. Nothing is read until Download is pressed. */
export type ExportColumn = {key:string;label:string;width?:number};
export type ExportTab = {name:string;columns:ExportColumn[]};
export type ExportScope = {key:string;label:string;note?:string;read:()=>Promise<Record<string,unknown>[]>};
type Format = 'sheet'|'tabs'|'pdf'|'print';
const FORMATS:{key:Format;label:string;note:string}[] = [
  {key:'sheet',label:'Excel, one sheet',note:'Every ticked detail side by side. This is the file Import reads back: correct it and upload it again.'},
  {key:'tabs',label:'Excel, one sheet for each tab',note:'Easier to read. To correct and upload, use the one-sheet file.'},
  {key:'pdf',label:'PDF (A3)',note:'A wide list goes over pages side by side, with the ID and name on each. The pages are counted before the download.'},
  {key:'print',label:'Print… (Smart Print)',note:'Sort, page size, text size, signatures; then print or save as PDF.'},
];
const count = (value:number) => value.toLocaleString('en-IN');
const width = (column:ExportColumn) => column.width ?? Math.min(Math.max(column.label.length+2,14),38);
const slug = (text:string) => text.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

export default function EmployeeMasterExport({title,accent,identity,tabs,openTab,scopes,value,onClose}:{title:string;accent?:string;
  /** Employee ID, Name and Site: on every file. */
  identity:ExportColumn[];tabs:ExportTab[];openTab:string;scopes:ExportScope[];value:(row:Record<string,unknown>,key:string)=>string;onClose:()=>void}) {
  const [scope,setScope] = useState(scopes[0].key);
  const [on,setOn] = useState<Set<string>>(()=>new Set(tabs.some(tab=>tab.name===openTab)?[openTab]:tabs.map(tab=>tab.name)));
  const [off,setOff] = useState<Set<string>>(()=>new Set());
  const [format,setFormat] = useState<Format>('sheet');
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const [done,setDone] = useState('');
  const [pdf,setPdf] = useState<{report:Report;pages:number;signature:string}>();
  const [printing,setPrinting] = useState<{columns:SpColumn[];rows:SpRow[]}>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal==='function' && !element.open) element.showModal(); else element.open = true;
  },[]);

  const chosenTabs = tabs.filter(tab=>on.has(tab.name));
  const taken = new Set(identity.map(column=>column.key));
  const tabColumns = (tab:ExportTab) => tab.columns.filter(column=>!taken.has(column.key)&&!off.has(column.key));
  // One column once, in the order of the tabs.
  const columns = [...identity,...chosenTabs.flatMap(tabColumns).filter((column,index,all)=>all.findIndex(other=>other.key===column.key)===index)];
  const signature = `${scope}|${columns.map(column=>column.key).join(',')}`;
  const chosenScope = scopes.find(entry=>entry.key===scope) ?? scopes[0];
  const toggle = (set:Set<string>,key:string,add:boolean) => {const next=new Set(set);if(add)next.add(key);else next.delete(key);return next;};
  const rowsOf = (rows:Record<string,unknown>[],list:ExportColumn[]):SpRow[] => rows.map(row=>Object.fromEntries(list.map(column=>[column.key,value(row,column.key)])));
  const fileBase = `hr-employee-master${chosenTabs.length===1?`-${slug(chosenTabs[0].name)}`:''}`;

  async function run() {
    setError('');setDone('');
    if (!chosenTabs.length) { setError('Tick at least one tab.'); return; }
    if (format==='pdf'&&pdf?.signature===signature) {
      setBusy('Preparing the PDF…');
      try { downloadBlob(reportFileName(pdf.report,'pdf'),(await reportPdfFile(pdf.report)).blob);setDone(`PDF of ${count(pdf.pages)} pages downloaded.`); }
      catch (error) { setError(error instanceof Error?error.message:'The PDF could not be prepared.'); }
      finally { setBusy(''); }
      return;
    }
    setBusy('Reading the employees…');
    try {
      const rows = await chosenScope.read();
      if (!rows.length) throw new Error('No employees match this choice.');
      if (format==='sheet') {
        const {regionEmployeeExcel} = await import('./regionEmployeeExcel');
        downloadBlob(`${fileBase}.xlsx`,await regionEmployeeExcel(columns.map(column=>({header:column.label,width:width(column)})),rows.map(row=>columns.map(column=>value(row,column.key))),
          chosenTabs.length===1?chosenTabs[0].name:'Employee Master Report'));
        setDone(`Excel of ${count(rows.length)} employees and ${count(columns.length)} columns downloaded.`);
      } else if (format==='tabs') {
        await downloadWorkbook('hr-employee-master-by-tab',chosenTabs.map(tab=>{
          // A heading once on a sheet: a second column of the same name carries its number.
          const seen = new Map<string,number>(), list = [...identity,...tabColumns(tab)].map(column=>{const times=(seen.get(column.label)||0)+1;seen.set(column.label,times);return {...column,label:times>1?`${column.label} (${times})`:column.label};});
          return {name:tab.name.slice(0,31),columns:list.map(column=>column.label),rows:rows.map(row=>Object.fromEntries(list.map(column=>[column.label,value(row,column.key)])))};
        }),title);
        setDone(`Excel of ${count(rows.length)} employees in ${count(chosenTabs.length)} sheets downloaded.`);
      } else if (format==='pdf') {
        const list = columns.map(({key,label})=>({key,label}));
        const report = buildReport({title:chosenTabs.length===1?`${title} – ${chosenTabs[0].name}`:title,subtitle:chosenScope.note||chosenScope.label,columns:list,rows:rowsOf(rows,columns),
          settings:defaultSettings(list),printedBy:smartPrintAccount().name,accent});
        setPdf({report,pages:layoutReport(report).pages.length,signature});
      } else setPrinting({columns:columns.map(({key,label})=>({key,label})),rows:rowsOf(rows,columns)});
    } catch (error) { setError(error instanceof Error?error.message:'The file could not be prepared.'); }
    finally { setBusy(''); }
  }
  const counted = format==='pdf'&&pdf?.signature===signature ? pdf : undefined;

  if (printing) return <TableSmartPrint title={title} subtitle={chosenScope.note||chosenScope.label} list="employee-master-export" accent={accent} columns={printing.columns} rows={printing.rows} focus="print" onClose={onClose}/>;
  return <dialog ref={dialog} className="modal em-imp em-exp" aria-labelledby="em-export-title" onCancel={event=>{event.preventDefault();if (!busy) onClose();}}>
    <div className="em-imp-top"><h2 id="em-export-title">Export Employee Master</h2><button type="button" disabled={Boolean(busy)} onClick={onClose}>Close</button></div>
    <div className="em-imp-body">
      <fieldset><legend>1. Which employees</legend>
        {scopes.map(entry=><label key={entry.key} className={`em-exp-opt${entry.key===scope?' on':''}`}><input type="radio" name="em-export-scope" checked={entry.key===scope} onChange={()=>setScope(entry.key)}/>
          <span><b>{entry.label}</b>{entry.note&&<small>{entry.note}</small>}</span></label>)}
      </fieldset>
      <fieldset><legend>2. Which details</legend>
        <div className="em-imp-row">
          <button type="button" onClick={()=>setOn(new Set(tabs.map(tab=>tab.name)))}>Tick all</button>
          {tabs.some(tab=>tab.name===openTab)&&<button type="button" onClick={()=>setOn(new Set([openTab]))}>Only the open tab</button>}
          <small>{identity.map(column=>column.label).join(', ')} are always included.</small>
        </div>
        <div className="em-exp-cols">{tabs.map(tab=><label key={tab.name}><input type="checkbox" checked={on.has(tab.name)} onChange={event=>setOn(toggle(on,tab.name,event.target.checked))}/> {tab.name}
          <small> {count(tab.columns.filter(column=>!taken.has(column.key)).length)}{tab.name===openTab?' · open tab':''}</small></label>)}</div>
        <details><summary>Choose single columns (optional)</summary>
          {chosenTabs.map(tab=><div key={tab.name} role="group" aria-label={`Columns of ${tab.name}`}><b className="em-exp-tab">{tab.name}</b>
            <div className="em-exp-cols">{tab.columns.filter(column=>!taken.has(column.key)).map(column=><label key={column.key}><input type="checkbox" checked={!off.has(column.key)} onChange={event=>setOff(toggle(off,column.key,!event.target.checked))}/> {column.label}</label>)}</div></div>)}
          {!chosenTabs.length&&<p>Tick a tab first.</p>}
        </details>
      </fieldset>
      <fieldset><legend>3. As what</legend>
        {FORMATS.map(entry=><label key={entry.key} className={`em-exp-opt${entry.key===format?' on':''}`}><input type="radio" name="em-export-format" checked={entry.key===format} onChange={()=>setFormat(entry.key)}/>
          <span><b>{entry.label}</b><small>{entry.note}</small></span></label>)}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {done && <p role="status" className="em-imp-read">{done}</p>}
      {counted && !done && <p role="status" className="em-imp-read">This PDF has <b>{count(counted.pages)} {counted.pages===1?'page':'pages'}</b> for {count(counted.report.rows.length)} employees and {count(columns.length)} columns. Fewer tabs or columns make fewer pages.</p>}
    </div>
    <div className="em-imp-foot">
      <small>{chosenScope.label} · {count(chosenTabs.length)} {chosenTabs.length===1?'tab':'tabs'} · {count(columns.length)} columns</small>
      <button type="button" className="primary" disabled={Boolean(busy)} onClick={()=>void run()}>{busy||(format==='print'?'Open Smart Print':format==='pdf'?counted?`Download PDF (${count(counted.pages)} ${counted.pages===1?'page':'pages'})`:'Count the pages':'Download')}</button>
    </div>
  </dialog>;
}

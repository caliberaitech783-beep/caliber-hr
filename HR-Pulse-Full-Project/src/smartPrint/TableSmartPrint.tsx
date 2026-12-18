import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, FileSpreadsheet, FileText, Printer, X} from 'lucide-react';
import {downloadBlob} from '../api';
import {
  FONT_SIZES, PAGE_SIZES, addLayout, applySettings, buildReport,
  listKey, normalizeSettings, printReport, readLayouts, reportCsv, reportFileName, reportPdf, reportWorkbook,
  type FontName, type PageName, type SpColumn, type SpLayout, type SpRow, type SpSettings, type SpSort,
} from './smartPrintModel';
import {layoutsKey, readCurrent, smartPrintAccount, writeCurrent} from './smartPrintStore';
import FilterEditor from './FilterEditor';
import '../smart-print.css';

/** Which part the dialog opens on: Actions › Columns / Filter / Sort / Save report… / Saved reports, or Smart Print. */
export type SmartPrintFocus = 'columns'|'filter'|'sort'|'save'|'layouts'|'print';

export type TableSmartPrintProps = {
  title: string;
  subtitle?: string;
  columns: SpColumn[];
  /** The rows to print: given, or read when the dialog opens (a list with pages reads all its rows). */
  rows?: SpRow[];
  load?: () => Promise<{columns?: SpColumn[]; rows: SpRow[]}>;
  /** Shown above the preview, e.g. that only the lines on the screen are printed. */
  note?: string;
  /** Settings to start with when the list has none yet, e.g. some columns ticked off. */
  initial?: Partial<SpSettings>;
  /** The list's key for its settings and layouts; by default made from the title and the columns. */
  list?: string;
  /** The page's own colour for the headings of the print, PDF and Excel (Employee Master's purple); else Pulse's. */
  accent?: string;
  focus?: SmartPrintFocus;
  onClose: () => void;
};

const PREVIEW_ROWS = 100;
type Run = 'print'|'pdf'|'excel'|'csv';


/** Smart Print for any list: columns, filters, sort, saved layouts; Print, PDF, Excel and CSV from one selection. */
export default function TableSmartPrint({title,subtitle='',columns:givenColumns,rows:givenRows,load,note,initial,list:givenList,focus='print',onClose,accent}: TableSmartPrintProps) {
  const [columns,setColumns]=useState<SpColumn[]>(givenColumns);
  const [rows,setRows]=useState<SpRow[]|undefined>(load?undefined:givenRows||[]);
  const [loadError,setLoadError]=useState('');
  const user=useMemo(smartPrintAccount,[]);
  const list=useMemo(()=>givenList||listKey(title,givenColumns),[givenList,title,givenColumns]);
  const storage=layoutsKey(list);
  const [layouts,setLayouts]=useState<SpLayout[]>(()=>storage?readLayouts(localStorage.getItem(storage),givenColumns):[]);
  const [layout,setLayout]=useState('');
  const [settings,setSettings]=useState<SpSettings>(()=>readCurrent(list,givenColumns)||normalizeSettings({...initial},givenColumns));
  const [copies,setCopies]=useState(1);
  const [busy,setBusy]=useState<Run>();
  const [message,setMessage]=useState<{text: string; error?: boolean}>();
  const dialog=useRef<HTMLDivElement>(null);
  const opener=useRef<Element|null>(typeof document!=='undefined'?document.activeElement:null);

  useEffect(()=>{
    if(!load)return;
    let live=true;
    load().then(result=>{
      if(!live)return;
      if(result.columns?.length){setColumns(result.columns);setSettings(current=>readCurrent(list,result.columns!)||normalizeSettings(current,result.columns!));}
      setRows(result.rows);
    }).catch(error=>{if(live)setLoadError(error instanceof Error?error.message:'The list could not be read.');});
    return ()=>{live=false;};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, when the dialog opens
  },[]);
  useEffect(()=>{
    dialog.current?.focus();
    const back=opener.current;
    return ()=>{if(back instanceof HTMLElement&&back.isConnected)back.focus({preventScroll:true});};
  },[]);

  const panels=useRef<Partial<Record<SmartPrintFocus,HTMLElement|null>>>({});
  const asked=useRef(false);
  // The list keeps what is chosen here (the screen's lines, PDF and Excel follow it) until Actions › Reset table.
  useEffect(()=>{if(rows)writeCurrent(list,settings);},[list,settings,rows]);
  useEffect(()=>{
    if(!rows||asked.current)return;
    asked.current=true;
    const panel=panels.current[focus==='save'?'layouts':focus];
    if(panel&&focus!=='print'){panel.scrollIntoView?.({block:'start'});panel.querySelector<HTMLElement>('input,select,button')?.focus();}
    if(focus==='save')setTimeout(saveLayout,0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the lines are read
  },[rows]);
  const change=(next: Partial<SpSettings>)=>{setSettings(current=>({...current,...next}));setLayout('');};
  const kept=useMemo(()=>rows?applySettings(rows,columns,settings):[],[rows,columns,settings]);
  const shown=settings.columns.map(key=>columns.find(column=>column.key===key)).filter((column): column is SpColumn=>Boolean(column));
  const hiddenColumns=columns.filter(column=>!settings.columns.includes(column.key));
  const label=(key: string)=>columns.find(column=>column.key===key)?.label||key;

  function move(key: string, by: number) {
    const order=[...settings.columns],from=order.indexOf(key),to=from+by;
    if(from<0||to<0||to>=order.length)return;
    [order[from],order[to]]=[order[to],order[from]];change({columns:order});
  }
  function toggle(key: string, on: boolean) {
    change({columns:on?[...settings.columns,key].filter((item,index,all)=>all.indexOf(item)===index):settings.columns.filter(item=>item!==key)});
  }
  function pickLayout(number: string) {
    setLayout(number);
    const saved=layouts.find(item=>String(item.number)===number);
    if(saved)setSettings(normalizeSettings(saved.settings,columns));
  }
  function saveLayout() {
    try{
      if(!storage)throw new Error('Sign in again to save layouts.');
      const name=window.prompt('Name this layout (columns, filters, sort and page size are kept):',`${title} ${layouts.length+1}`);
      if(name===null)return;
      const next=addLayout(readLayouts(localStorage.getItem(storage),columns),name,settings);
      localStorage.setItem(storage,JSON.stringify(next));setLayouts(next);setLayout(String(next[next.length-1].number));
      setMessage({text:`Saved as “${next[next.length-1].name}”.`});
    }catch(error){setMessage({text:error instanceof Error?error.message:'The layout could not be saved.',error:true});}
  }
  function deleteLayout() {
    const saved=layouts.find(item=>String(item.number)===layout);
    if(!saved||!storage||!window.confirm(`Delete the saved layout “${saved.name}”?`))return;
    const next=layouts.filter(item=>item.number!==saved.number);
    try{localStorage.setItem(storage,JSON.stringify(next));}catch{/* private mode */}
    setLayouts(next);setLayout('');setMessage({text:`Deleted “${saved.name}”.`});
  }
  async function run(what: Run) {
    if(!rows||!settings.columns.length||busy)return;
    setBusy(what);setMessage(undefined);
    try{
      await new Promise(resolve=>setTimeout(resolve,20));
      const report=buildReport({title,subtitle,columns,rows,settings,printedBy:user.name,accent});
      if(what==='print'){printReport(report,copies);setMessage({text:`Sent ${report.rows.length.toLocaleString('en-IN')} lines to the print window (${settings.page}${copies>1?`, ${copies} copies`:''}). Choose the printer, pages and two-sided printing there.`});}
      else if(what==='pdf'){const pdf=reportPdf(report);downloadBlob(reportFileName(report,'pdf'),pdf.blob);setMessage({text:`PDF of ${pdf.pages} page${pdf.pages===1?'':'s'} downloaded.`});}
      else if(what==='excel'){downloadBlob(reportFileName(report,'xlsx'),await reportWorkbook(report));setMessage({text:'Excel downloaded, with filter buttons on the headings.'});}
      else {downloadBlob(reportFileName(report,'csv'),reportCsv(report));setMessage({text:'CSV downloaded.'});}
    }catch(error){setMessage({text:error instanceof Error?error.message:'Could not prepare the file.',error:true});}
    finally{setBusy(undefined);}
  }

  const ready=Boolean(rows)&&!loadError;
  return <div className="modal-backdrop smart-print-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div ref={dialog} className="modal smart-print-table" role="dialog" aria-modal="true" aria-label={`Smart Print: ${title}`} tabIndex={-1}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <header className="stp-head">
        <div><h2>Smart Print</h2><p>{title}{subtitle?` · ${subtitle}`:''}</p></div>
        <button type="button" aria-label="Close Smart Print" onClick={onClose}><X aria-hidden="true"/></button>
      </header>
      <div className="stp-body">
        {loadError&&<p role="alert" className="error">{loadError}</p>}
        {!rows&&!loadError&&<p role="status">Reading every line of the list…</p>}
        {ready&&<>
          {note&&<p className="stp-note">{note}</p>}
          <section ref={node=>{panels.current.layouts=node;}} className="stp-panel" aria-label="Saved reports">
            <label>Saved reports
              <select value={layout} onChange={event=>pickLayout(event.target.value)}>
                <option value="">Current selection</option>
                {layouts.map(item=><option key={item.number} value={String(item.number)}>{item.name}</option>)}
              </select>
            </label>
            <button type="button" onClick={saveLayout} disabled={!storage}>Save report…</button>
            <button type="button" onClick={deleteLayout} disabled={!layout}>Delete report</button>
            <button type="button" onClick={()=>{setSettings(normalizeSettings({...initial},columns));setLayout('');}}>Reset table</button>
          </section>

          <section ref={node=>{panels.current.filter=node;panels.current.sort=node;}} className="stp-panel stp-filters" aria-label="Filters">
            <FilterEditor columns={columns} rows={rows!} search={settings.search} filters={settings.filters} onChange={change}>
              <label>Sort by
                <select value={settings.sort?.key||''} onChange={event=>change(event.target.value?{sort:{key:event.target.value,dir:settings.sort?.dir||'asc'},then:(settings.then||[]).filter(level=>level.key!==event.target.value)}:{sort:null,then:[]})}>
                  <option value="">As on the screen</option>
                  {columns.map(column=><option key={column.key} value={column.key}>{column.label}</option>)}
                </select>
              </label>
              {settings.sort&&<select aria-label="Sort order" value={settings.sort.dir} onChange={event=>change({sort:{key:settings.sort!.key,dir:event.target.value==='desc'?'desc':'asc'}})}>
                <option value="asc">Low to high / A–Z</option><option value="desc">High to low / Z–A</option>
              </select>}
              {/* Owner, 6 Dec 2026: custom sort, first by one column, then by a second and a third. */}
              {settings.sort&&[0,1].filter(at=>at<=(settings.then||[]).length).map(at=>{
                const then=settings.then||[],level=then[at],taken=new Set([settings.sort!.key,...then.filter((_,index)=>index!==at).map(item=>item.key)]);
                const put=(next: SpSort|null)=>change({then:next?[...then.slice(0,at),next,...then.slice(at+1)]:then.filter((_,index)=>index!==at)});
                return <span key={at} className="stp-then">
                  <label>Then by
                    <select aria-label={at?'Third sort column':'Second sort column'} value={level?.key||''} onChange={event=>put(event.target.value?{key:event.target.value,dir:level?.dir||'asc'}:null)}>
                      <option value="">—</option>
                      {columns.filter(column=>!taken.has(column.key)).map(column=><option key={column.key} value={column.key}>{column.label}</option>)}
                    </select>
                  </label>
                  {level&&<select aria-label={at?'Third sort order':'Second sort order'} value={level.dir} onChange={event=>put({key:level.key,dir:event.target.value==='desc'?'desc':'asc'})}>
                    <option value="asc">Low to high / A–Z</option><option value="desc">High to low / Z–A</option>
                  </select>}
                </span>;
              })}
            </FilterEditor>
          </section>

          <section ref={node=>{panels.current.columns=node;}} className="stp-panel stp-columns" aria-label="Columns to print">
            <h3>Columns <small>{shown.length} of {columns.length} · tick to print, arrows to change the order</small></h3>
            <div className="stp-row">
              <button type="button" onClick={()=>change({columns:columns.map(column=>column.key)})}>Select all</button>
              <button type="button" onClick={()=>change({columns:[]})}>Clear selection</button>
              <label className="stp-check"><input type="checkbox" checked={settings.serial} onChange={event=>change({serial:event.target.checked})}/>Serial No column</label>
            </div>
            <ol className="stp-column-list">
              {shown.map((column,index)=><li key={column.key}>
                <label className="stp-check"><input type="checkbox" checked onChange={()=>toggle(column.key,false)}/>{column.label}</label>
                <span>
                  <button type="button" aria-label={`Move ${column.label} up`} disabled={index===0} onClick={()=>move(column.key,-1)}><ArrowUp aria-hidden="true"/></button>
                  <button type="button" aria-label={`Move ${column.label} down`} disabled={index===shown.length-1} onClick={()=>move(column.key,1)}><ArrowDown aria-hidden="true"/></button>
                </span>
              </li>)}
              {hiddenColumns.map(column=><li key={column.key} className="off">
                <label className="stp-check"><input type="checkbox" checked={false} onChange={()=>toggle(column.key,true)}/>{column.label}</label>
              </li>)}
            </ol>
          </section>

          <section className="stp-panel stp-preview" aria-label="Print preview">
            <h3>Preview <small>{kept.length.toLocaleString('en-IN')} of {rows!.length.toLocaleString('en-IN')} lines{kept.length>PREVIEW_ROWS?` · first ${PREVIEW_ROWS} shown, every line is printed`:''}</small></h3>
            {shown.length?<div className="stp-preview-scroll"><table>
              <thead><tr>{settings.serial&&<th>Serial No</th>}{shown.map(column=><th key={column.key}>
                <button type="button" title="Sort by this column" onClick={()=>change({sort:{key:column.key,dir:settings.sort?.key===column.key&&settings.sort.dir==='asc'?'desc':'asc'},then:(settings.then||[]).filter(level=>level.key!==column.key)})}>
                  {column.label}{settings.sort?.key===column.key?(settings.sort.dir==='asc'?' ▲':' ▼'):''}
                </button>
              </th>)}</tr></thead>
              <tbody>{kept.slice(0,PREVIEW_ROWS).map((row,index)=><tr key={index}>{settings.serial&&<td>{index+1}</td>}{shown.map(column=><td key={column.key}>{row[column.key]}</td>)}</tr>)}
                {!kept.length&&<tr><td colSpan={shown.length+(settings.serial?1:0)}>No lines match the filters.</td></tr>}</tbody>
            </table></div>:<p>Select at least one column.</p>}
          </section>
        </>}
      </div>
      <footer className="stp-foot">
        {message&&<p role={message.error?'alert':'status'} className={message.error?'error':''}>{message.text}</p>}
        <label>Page
          <select value={settings.page} onChange={event=>change({page:event.target.value as PageName})}>
            {PAGE_SIZES.map(page=><option key={page.name} value={page.name}>{page.name}</option>)}
          </select>
        </label>
        <label>Text size
          <select value={settings.font||'normal'} onChange={event=>change({font:event.target.value as FontName})}>
            {FONT_SIZES.map(font=><option key={font.name} value={font.name}>{font.label}</option>)}
          </select>
        </label>
        <label>Copies<input type="number" min={1} max={99} value={copies} onChange={event=>setCopies(Math.min(99,Math.max(1,Math.trunc(Number(event.target.value))||1)))}/></label>
        <span className="stp-spacer"/>
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" disabled={!ready||!shown.length||Boolean(busy)} onClick={()=>void run('csv')}><FileText aria-hidden="true"/>CSV</button>
        <button type="button" disabled={!ready||!shown.length||Boolean(busy)} onClick={()=>void run('excel')}><FileSpreadsheet aria-hidden="true"/>{busy==='excel'?'Preparing…':'Excel'}</button>
        <button type="button" disabled={!ready||!shown.length||Boolean(busy)} onClick={()=>void run('pdf')}><FileText aria-hidden="true"/>{busy==='pdf'?'Preparing…':'PDF'}</button>
        <button type="button" className="primary" disabled={!ready||!shown.length||Boolean(busy)} onClick={()=>void run('print')}><Printer aria-hidden="true"/>Print</button>
      </footer>
    </div>
  </div>;
}

import {exportAllowed} from '../accessRights';
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpDown, ChevronDown, ChevronRight, Columns3, Download, FileSpreadsheet, FolderOpen, ListFilter, Printer, RotateCcw, Save, X} from 'lucide-react';
import {downloadBlob} from '../api';
import TableSmartPrint, {type SmartPrintFocus} from './TableSmartPrint';
import {activeFilters, buildReport, defaultSettings, reportFileName, reportPdfFile, reportWorkbook, type SpColumn, type SpRow} from './smartPrintModel';
import {SETTINGS_EVENT, readCurrent, smartPrintAccount, writeCurrent} from './smartPrintStore';

/* The action buttons of a list, as on Pulse (pulse.cmll.in): "N of M records", Actions ▾ (Columns, Filter, Data ›
 * Sort / Clear sort, Report › Save report… / Saved reports, Reset table) and Print/Export ▾ (Download as PDF,
 * Download as Excel, Smart Print). Every one of them uses the list's current columns, filters and sort. */

export type ToolbarSource = {columns: SpColumn[]; rows: SpRow[]};
export type SmartPrintToolbarProps = {
  title: string;
  subtitle?: string;
  /** The list's key for its settings and layouts (listKey(title, columns)). */
  list: string;
  columns: SpColumn[];
  /** Every line of the list, read when an action needs it. */
  read: () => Promise<ToolbarSource>|ToolbarSource;
  /** "N of M records"; left out when the page shows its own count. */
  count?: {shown: number; total: number};
  note?: string;
  /** The page's own Excel (a layout another screen imports); else the Smart Print Excel. */
  excel?: () => void|Promise<void>;
  /** One more Excel in the Print/Export menu, e.g. Employee Master's every section when a tab shows one section. */
  moreExcel?: {label: string; run: () => void|Promise<void>};
  /** The page's own export window (Employee Master): the button opens it, in place of the Print/Export menu. */
  onExport?: () => void;
  disabled?: boolean;
  /** The page's own colour for the headings of its PDF, print and Excel (Employee Master's purple); else Pulse's. */
  accent?: string;
  children?: ReactNode;
};

type MenuName = 'actions'|'export'|'';

function useMenu(open: boolean, close: ()=>void, trigger: React.RefObject<HTMLButtonElement|null>, width: number, part = '') {
  const [position,setPosition]=useState({top:0,left:0});
  useLayoutEffect(()=>{
    if(!open)return;
    const place=()=>{
      const box=trigger.current?.getBoundingClientRect();
      if(!box)return;
      // Near the bottom of the screen the menu opens upwards, so its last lines (Smart Print) are never off the screen.
      const height=document.querySelector<HTMLElement>('.sp-menu-popover')?.offsetHeight||0,below=box.bottom+6,above=box.top-6-height;
      const top=below+height<=window.innerHeight-8?below:above>=8?above:Math.max(8,window.innerHeight-8-height);
      setPosition({top:Math.round(top),left:Math.round(Math.max(12,Math.min(box.right-width,window.innerWidth-width-12)))});
    };
    const outside=(event: MouseEvent)=>{if(!(event.target as Element|null)?.closest?.('.sp-menu-popover,.sp-menu-trigger'))close();};
    const key=(event: KeyboardEvent)=>{if(event.key==='Escape'){close();trigger.current?.focus();}};
    place();
    window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    document.addEventListener('mousedown',outside);document.addEventListener('keydown',key);
    return ()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',key);};
  },[open,close,trigger,width,part]);
  return position;
}

/* User Access (owner, 18 Dec 2026): a login whose line has no Print / Export gets no toolbar on that page. */
export default function SmartPrintToolbar(props: SmartPrintToolbarProps){return exportAllowed()?<Toolbar {...props}/>:null;}
function Toolbar({title,subtitle='',list,columns,read,count,note,excel,moreExcel,onExport,disabled,accent,children}: SmartPrintToolbarProps) {
  const [menu,setMenu]=useState<MenuName>('');
  const [sub,setSub]=useState<'data'|'report'|''>('');
  const [dialog,setDialog]=useState<SmartPrintFocus>();
  const [busy,setBusy]=useState('');
  const [message,setMessage]=useState<{text: string; error?: boolean}>();
  const [version,setVersion]=useState(0);
  const actionsButton=useRef<HTMLButtonElement>(null),exportButton=useRef<HTMLButtonElement>(null);
  const close=useRef(()=>{setMenu('');setSub('');}).current;
  const actionsAt=useMenu(menu==='actions',close,actionsButton,232,sub);
  const exportAt=useMenu(menu==='export',close,exportButton,214);
  useEffect(()=>{
    const changed=(event: Event)=>{if((event as CustomEvent).detail===list)setVersion(value=>value+1);};
    window.addEventListener(SETTINGS_EVENT,changed);
    return ()=>window.removeEventListener(SETTINGS_EVENT,changed);
  },[list]);
  void version;
  const current=readCurrent(list,columns);
  const filterCount=current?activeFilters(current.filters).length+(current.search.trim()?1:0):0;

  const run=(action: ()=>void)=>{close();action();};
  async function download(kind: 'pdf'|'excel'|'more') {
    close();setBusy(kind==='pdf'?'Preparing PDF…':'Preparing Excel…');setMessage(undefined);
    try{
      if(kind==='more'&&moreExcel){await moreExcel.run();return;}
      if(kind==='excel'&&excel){await excel();return;}
      const source=await read();
      const settings=readCurrent(list,source.columns)||defaultSettings(source.columns);
      if(!settings.columns.length)throw new Error('No column is chosen. Use Actions › Columns first.');
      const report=buildReport({title,subtitle,columns:source.columns,rows:source.rows,settings,printedBy:smartPrintAccount().name,accent});
      if(kind==='pdf'){const pdf=await reportPdfFile(report);downloadBlob(reportFileName(report,'pdf'),pdf.blob);}
      else downloadBlob(reportFileName(report,'xlsx'),await reportWorkbook(report));
    }catch(error){setMessage({text:error instanceof Error?error.message:'The file could not be prepared.',error:true});}
    finally{setBusy('');}
  }
  const popover=(node: ReactNode)=>createPortal(node,document.body);

  return <div className="sp-toolbar" role="toolbar" aria-label={`${title} actions`}>
    {count&&<span className="sp-count" role="status">{count.shown===count.total?`${count.total.toLocaleString('en-IN')} records`:`${count.shown.toLocaleString('en-IN')} of ${count.total.toLocaleString('en-IN')} records`}</span>}
    {children}
    <div className="sp-menu">
      <button ref={actionsButton} type="button" className="sp-menu-trigger sp-actions-trigger" disabled={disabled} aria-haspopup="menu" aria-expanded={menu==='actions'}
        onClick={()=>{setSub('');setMenu(menu==='actions'?'':'actions');}}><span>Actions</span>{filterCount>0&&<b className="sp-badge">{filterCount}</b>}<ChevronDown aria-hidden="true"/></button>
      {menu==='actions'&&popover(<div className="sp-menu-popover" style={{...actionsAt,width:232}} role="menu" aria-label={`${title} actions`}>
        <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('columns'))}><Columns3 aria-hidden="true"/><span>Columns</span></button>
        <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('filter'))}><ListFilter aria-hidden="true"/><span>Filter</span>{filterCount>0&&<b className="sp-badge">{filterCount}</b>}</button>
        <div className="sp-menu-divider"/>
        <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub==='data'} onClick={()=>setSub(sub==='data'?'':'data')}><ArrowUpDown aria-hidden="true"/><span>Data</span><ChevronRight aria-hidden="true"/></button>
        {sub==='data'&&<div className="sp-submenu" role="menu" aria-label="Data">
          <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('sort'))}><ArrowUpDown aria-hidden="true"/><span>Sort</span></button>
          <button type="button" role="menuitem" disabled={!current?.sort} onClick={()=>run(()=>{if(current)writeCurrent(list,{...current,sort:null,then:[]});})}><X aria-hidden="true"/><span>Clear sort</span></button>
        </div>}
        <div className="sp-menu-divider"/>
        <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub==='report'} onClick={()=>setSub(sub==='report'?'':'report')}><Save aria-hidden="true"/><span>Report</span><ChevronRight aria-hidden="true"/></button>
        {sub==='report'&&<div className="sp-submenu" role="menu" aria-label="Report">
          <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('save'))}><Save aria-hidden="true"/><span>Save report…</span></button>
          <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('layouts'))}><FolderOpen aria-hidden="true"/><span>Saved reports</span></button>
        </div>}
        <div className="sp-menu-divider"/>
        <button type="button" role="menuitem" onClick={()=>run(()=>writeCurrent(list,null))}><RotateCcw aria-hidden="true"/><span>Reset table</span></button>
      </div>)}
    </div>
    <div className="sp-menu">
      <button ref={exportButton} type="button" className="sp-menu-trigger sp-export-trigger" disabled={disabled||Boolean(busy)} aria-haspopup={onExport?'dialog':'menu'} aria-expanded={onExport?undefined:menu==='export'}
        onClick={()=>{if(onExport){close();onExport();}else setMenu(menu==='export'?'':'export');}}><Download aria-hidden="true"/><span>{busy||(onExport?'Export':'Print/Export')}</span>{!onExport&&<ChevronDown aria-hidden="true"/>}</button>
      {menu==='export'&&popover(<div className="sp-menu-popover" style={{...exportAt,width:214}} role="menu" aria-label={`${title} export options`}>
        <button type="button" role="menuitem" onClick={()=>void download('pdf')}><Download aria-hidden="true"/><span>Download as PDF</span></button>
        <button type="button" role="menuitem" onClick={()=>void download('excel')}><FileSpreadsheet aria-hidden="true"/><span>Download as Excel</span></button>
        {moreExcel&&<button type="button" role="menuitem" onClick={()=>void download('more')}><FileSpreadsheet aria-hidden="true"/><span>{moreExcel.label}</span></button>}
        <button type="button" role="menuitem" onClick={()=>run(()=>setDialog('print'))}><Printer aria-hidden="true"/><span>Smart Print</span></button>
      </div>)}
    </div>
    {message&&<span className={`sp-message${message.error?' error':''}`} role={message.error?'alert':'status'}>{message.text}<button type="button" aria-label="Dismiss" onClick={()=>setMessage(undefined)}><X aria-hidden="true"/></button></span>}
    {dialog&&popover(<TableSmartPrint title={title} subtitle={subtitle} list={list} accent={accent} columns={columns} load={async()=>read()} note={note} focus={dialog} onClose={()=>setDialog(undefined)}/>)}
  </div>;
}

import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Upload, X} from 'lucide-react';
import FilterEditor from './FilterEditor';
import {applySettings, type SpColumn, type SpFilter, type SpRow} from './smartPrintModel';
import '../smart-print.css';

/* Import with filter (owner, 1 Dec 2026: "add import with filter to employee master"). After a file is read, nothing is
 * saved until HR looks at its lines: search and filter them as in Smart Print, untick any line, then Import. Only the
 * lines that are shown (pass the filters) and ticked are sent. Lines the file cannot place are listed and never sent. */

export type ImportProblem = {where: string; name?: string; site?: string; message: string};
const PREVIEW_ROWS = 300;
/** The words of the dialog; the import's by default. Another action that picks lines the same way (Cancel approved leave)
 * passes its own, so its button never says Import. */
export type PreviewWording = {heading: string; note: string; verb: string; busy: string};
const IMPORT_WORDING: PreviewWording = {heading: 'Import with filter', note: 'Nothing is saved yet. Filter the lines and untick any you do not want; only the lines shown and ticked are imported.', verb: 'Import', busy: 'Importing…'};

export default function ImportPreview({title,fileName,columns,rows,problems=[],notes=[],unit=['line','lines'],wording=IMPORT_WORDING,footer,onImport,onClose}: {
  title: string;
  fileName: string;
  columns: SpColumn[];
  /** The lines that can be imported, as shown (one value per column). */
  rows: SpRow[];
  problems?: ImportProblem[];
  notes?: string[];
  /** What one row is, singular and plural ("machine user ID"); lines by default. */
  unit?: [string, string];
  /** Saves the chosen lines (their positions in `rows`); resolves when saved. */
  onImport: (indexes: number[]) => Promise<void>;
  onClose: () => void;
  wording?: PreviewWording;
  /** Shown in the footer before the buttons (a reason box). */
  footer?: ReactNode;
}) {
  const [search,setSearch]=useState('');
  const [filters,setFilters]=useState<SpFilter[]>([]);
  const [unticked,setUnticked]=useState<Set<number>>(()=>new Set());
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{dialog.current?.focus();},[]);

  // Each line keeps its position in the file, so filtering never loses which line it is.
  const indexed=useMemo(()=>rows.map((row,index)=>({...row,__line:String(index)})),[rows]);
  const shown=useMemo(()=>applySettings(indexed,columns,{columns:columns.map(column=>column.key),filters,search,sort:null}).map(row=>Number(row.__line)),[indexed,columns,filters,search]);
  const chosen=shown.filter(index=>!unticked.has(index));
  const tick=(indexes: number[], on: boolean)=>setUnticked(current=>{const next=new Set(current);indexes.forEach(index=>on?next.delete(index):next.add(index));return next;});

  async function save() {
    if(!chosen.length||busy)return;
    setBusy(true);setError('');
    try{await onImport(chosen);}
    catch(problem){setError(problem instanceof Error?problem.message:'The lines could not be imported.');setBusy(false);}
  }
  const close=()=>{if(!busy)onClose();};
  return <div className="modal-backdrop smart-print-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)close();}}>
    <div ref={dialog} className="modal smart-print-table" role="dialog" aria-modal="true" aria-label={`${wording.heading}: ${title}`} tabIndex={-1}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();close();}}}>
      <header className="stp-head">
        <div><h2>{wording.heading}</h2><p>{title} · {fileName}</p></div>
        <button type="button" aria-label="Close import" disabled={busy} onClick={close}><X aria-hidden="true"/></button>
      </header>
      <div className="stp-body">
        <p className="stp-note">{wording.note}</p>
        {notes.filter(Boolean).map(note=><p key={note} className="stp-summary">{note}</p>)}
        {problems.length>0&&<details className="stp-panel stp-problems">
          <summary>{problems.length.toLocaleString('en-IN')} line{problems.length===1?'':'s'} cannot be imported and {problems.length===1?'is':'are'} left out</summary>
          <div className="stp-preview-scroll"><table data-smart-print="print"><thead><tr><th>Line</th><th>Name</th><th>Site / Office</th><th>Reason</th></tr></thead>
            <tbody>{problems.map(problem=><tr key={problem.where}><td>{problem.where}</td><td>{problem.name}</td><td>{problem.site}</td><td>{problem.message}</td></tr>)}</tbody></table></div>
        </details>}
        <section className="stp-panel stp-filters" aria-label="Filters">
          <FilterEditor columns={columns} rows={rows} search={search} filters={filters} heading="Filter the lines to import"
            onChange={next=>{if(next.search!==undefined)setSearch(next.search);if(next.filters)setFilters(next.filters);}}/>
        </section>
        <section className="stp-panel stp-preview" aria-label="Lines to import">
          <h3>Lines <small>{chosen.length.toLocaleString('en-IN')} to {wording.verb.toLowerCase()} · {shown.length.toLocaleString('en-IN')} of {rows.length.toLocaleString('en-IN')} shown{shown.length>PREVIEW_ROWS?` · first ${PREVIEW_ROWS} listed, the rest follow the ticks above`:''}</small></h3>
          <div className="stp-row">
            <button type="button" onClick={()=>tick(shown,true)}>Tick all shown</button>
            <button type="button" onClick={()=>tick(shown,false)}>Untick all shown</button>
          </div>
          <div className="stp-preview-scroll"><table data-smart-print="print">
            <thead><tr><th><span className="sr-only">Import</span></th>{columns.map(column=><th key={column.key}>{column.label}</th>)}</tr></thead>
            <tbody>{shown.slice(0,PREVIEW_ROWS).map(index=><tr key={index}>
              <td><input type="checkbox" aria-label={`Import ${columns.map(column=>rows[index][column.key]).filter(Boolean).slice(0,2).join(" ")||`line ${index+1}`}`} checked={!unticked.has(index)} onChange={event=>tick([index],event.target.checked)}/></td>
              {columns.map(column=><td key={column.key}>{rows[index][column.key]}</td>)}
            </tr>)}
            {!shown.length&&<tr><td colSpan={columns.length+1}>No lines match the filters.</td></tr>}</tbody>
          </table></div>
        </section>
      </div>
      <footer className="stp-foot">
        {error&&<p role="alert" className="error">{error}</p>}
        {footer}
        <span className="stp-spacer"/>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="primary" disabled={!chosen.length||busy} onClick={()=>void save()}>
          <Upload aria-hidden="true"/>{busy?wording.busy:`${wording.verb} ${chosen.length.toLocaleString('en-IN')} ${chosen.length===1?unit[0]:unit[1]}`}
        </button>
      </footer>
    </div>
  </div>;
}

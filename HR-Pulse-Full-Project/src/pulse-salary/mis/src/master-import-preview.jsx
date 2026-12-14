import React, { useMemo, useState } from 'react';
import TableSmartPrint from './table-smart-print.jsx';
import './master-import-preview.css';
import { IMPORT_FILTERS, filterImportPreview, importPreviewCounts } from './master-import-preview.mjs';

const STATUS_LABEL={new:'New',existing:'Already in master',problem:'Problem'};
// Large files show their first rows; filters, search and ticking still cover every row of the file.
const SHOWN_ROWS=500;

/** The rows read from an import file, with filter chips, search and a tick per row.
 * labels: overrides of the status names, e.g. {existing:'Will update'} for an import that updates rows. */
export default function MasterImportPreview({name,fields,preview,selected,onSelectedChange,labels={},rowLabel='Row'}){
  const statusLabel={...STATUS_LABEL,...labels};
  const filters=IMPORT_FILTERS.map(option=>({...option,label:statusLabel[option.value]||option.label}));
  const [filter,setFilter]=useState('all');
  const [query,setQuery]=useState('');
  const counts=useMemo(()=>importPreviewCounts(preview),[preview]);
  const visible=useMemo(()=>filterImportPreview(preview,filter,query,fields),[preview,filter,query,fields]);
  const tickable=visible.filter(item=>item.status!=='problem');
  const allTicked=tickable.length>0&&tickable.every(item=>selected.has(item.row));
  const toggle=row=>{const next=new Set(selected);next.has(row)?next.delete(row):next.add(row);onSelectedChange(next);};
  const toggleVisible=()=>{const next=new Set(selected);for(const item of tickable)allTicked?next.delete(item.row):next.add(item.row);onSelectedChange(next);};
  const columns=fields.slice(0,8);
  return <section className="import-preview" aria-label="Rows read from the file">
    <div className="import-preview-filters" role="group" aria-label="Show rows">
      {filters.map(option=><button key={option.value} type="button" className={filter===option.value?'active':''} aria-pressed={filter===option.value} onClick={()=>setFilter(option.value)}>{option.label} <b>{counts[option.value]}</b></button>)}
      <input type="search" aria-label="Search the rows read from the file" placeholder="Search rows" value={query} onChange={event=>setQuery(event.target.value)}/>
    </div>
    <TableSmartPrint row title={`Import ${name} · preview · ${filters.find(option=>option.value===filter)?.label}`}/>
    <div className="import-preview-table">
      <table>
        <thead><tr>
          <th data-smart-print-skip=""><input type="checkbox" aria-label="Tick every row shown" checked={allTicked} disabled={!tickable.length} onChange={toggleVisible}/></th>
          <th>{rowLabel}</th><th>Status</th>{columns.map(([key,label])=><th key={key}>{label}</th>)}
        </tr></thead>
        <tbody>{visible.length?visible.slice(0,SHOWN_ROWS).map(item=><tr key={item.row} className={'import-row-'+item.status}>
          <td data-smart-print-skip=""><input type="checkbox" aria-label={`Import row ${item.row}`} checked={selected.has(item.row)} disabled={item.status==='problem'} onChange={()=>toggle(item.row)}/></td>
          <td>{item.row}</td>
          <td><span className={'import-status import-status-'+item.status}>{statusLabel[item.status]}</span>{item.reason&&item.status==='problem'&&<small>{item.reason}</small>}</td>
          {columns.map(([key])=><td key={key}>{String(item.record?.[key]??'')}</td>)}
        </tr>):<tr><td colSpan={columns.length+3}>No rows match this filter.</td></tr>}</tbody>
      </table>
      {visible.length>SHOWN_ROWS&&<p className="import-preview-more">Showing the first {SHOWN_ROWS} of {visible.length} rows. Search or filter to see the rest; ticking every row shown ticks all {visible.length}.</p>}
    </div>
  </section>;
}

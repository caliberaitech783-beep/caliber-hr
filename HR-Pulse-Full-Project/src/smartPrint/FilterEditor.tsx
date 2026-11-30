import {useState, type ReactNode} from 'react';
import {Plus, X} from 'lucide-react';
import {FILTER_OPS, activeFilters, describeFilter, distinctValues, filterNeeds, type FilterOp, type SpColumn, type SpFilter, type SpRow} from './smartPrintModel';

/* The filters of Smart Print and of an import preview: search every column, add column filters (is one of with a
 * value list, contains, blank, at least / at most), a summary of what filters. The host is position: relative, so
 * the value list covers it. */
export default function FilterEditor({columns,rows,search,filters,onChange,heading='Filter the lines',children}: {
  columns: SpColumn[];
  rows: SpRow[];
  search: string;
  filters: SpFilter[];
  onChange: (next: {search?: string; filters?: SpFilter[]}) => void;
  heading?: string;
  /** More controls on the filter row (Smart Print's Sort by). */
  children?: ReactNode;
}) {
  const [valuesFor,setValuesFor]=useState<number>();
  const [valueSearch,setValueSearch]=useState('');
  const label=(key: string)=>columns.find(column=>column.key===key)?.label||key;
  const setFilter=(index: number, next: Partial<SpFilter>)=>onChange({filters:filters.map((filter,at)=>at===index?{...filter,...next}:filter)});
  const open=valuesFor!==undefined&&filters[valuesFor]?valuesFor:undefined;
  const needle=valueSearch.trim().toLowerCase();
  const values=open!==undefined?distinctValues(rows,filters[open].key).filter(item=>!needle||item.value.toLowerCase().includes(needle)):[];
  const active=activeFilters(filters);
  return <>
    <h3>{heading}</h3>
    <label className="stp-search">Search all columns
      <input type="search" value={search} placeholder="Words to find, e.g. Majri driver" onChange={event=>onChange({search:event.target.value})}/>
    </label>
    {filters.map((filter,index)=>{
      const needs=filterNeeds(filter.op);
      return <div className="stp-filter" key={index} role="group" aria-label={`Filter ${index+1}`}>
        <select aria-label="Column" value={filter.key} onChange={event=>setFilter(index,{key:event.target.value,values:[]})}>
          {columns.map(column=><option key={column.key} value={column.key}>{column.label}</option>)}
        </select>
        <select aria-label="Condition" value={filter.op} onChange={event=>setFilter(index,{op:event.target.value as FilterOp})}>
          {FILTER_OPS.map(op=><option key={op.value} value={op.value}>{op.label}</option>)}
        </select>
        {needs==='text'&&<input aria-label="Value" value={filter.text||''} placeholder={filter.op==='atLeast'||filter.op==='atMost'?'e.g. 1409 or 01-11-2026':'Text'} onChange={event=>setFilter(index,{text:event.target.value})}/>}
        {needs==='values'&&<button type="button" className="stp-values-button" onClick={()=>{setValuesFor(index);setValueSearch('');}}>
          {filter.values?.length?`${filter.values.length} chosen: ${filter.values.slice(0,3).map(value=>value||'(blank)').join(', ')}${filter.values.length>3?'…':''}`:'Choose values…'}
        </button>}
        {needs==='none'&&<span/>}
        <button type="button" aria-label={`Remove filter on ${label(filter.key)}`} onClick={()=>onChange({filters:filters.filter((_,at)=>at!==index)})}><X aria-hidden="true"/></button>
      </div>;
    })}
    <div className="stp-row">
      <button type="button" disabled={!columns.length} onClick={()=>onChange({filters:[...filters,{key:columns[0].key,op:'is',values:[]}]})}><Plus aria-hidden="true"/>Add filter</button>
      {children}
      {(active.length>0||search)&&<button type="button" onClick={()=>onChange({filters:[],search:''})}>Clear filters</button>}
    </div>
    {active.length>0&&<p className="stp-summary">{active.map(filter=>describeFilter(filter,columns)).join(' · ')}</p>}
    {open!==undefined&&<div className="stp-values" role="dialog" aria-label={`Values of ${label(filters[open].key)}`}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setValuesFor(undefined);}}}>
      <div className="stp-values-box">
        <h3>{label(filters[open].key)}: choose values</h3>
        <input type="search" aria-label="Find a value" placeholder="Find a value" value={valueSearch} onChange={event=>setValueSearch(event.target.value)} autoFocus/>
        <div className="stp-row">
          <button type="button" onClick={()=>setFilter(open,{values:values.map(item=>item.value)})}>Tick all{needle?' found':''}</button>
          <button type="button" onClick={()=>setFilter(open,{values:[]})}>Untick all</button>
        </div>
        <ul>{values.map(item=>{
          const chosen=filters[open].values||[];
          return <li key={item.value}><label className="stp-check"><input type="checkbox" checked={chosen.includes(item.value)}
            onChange={event=>setFilter(open,{values:event.target.checked?[...chosen,item.value]:chosen.filter(value=>value!==item.value)})}/>
            {item.value||'(blank)'} <small>{item.count.toLocaleString('en-IN')}</small></label></li>;
        })}</ul>
        <button type="button" className="primary" onClick={()=>setValuesFor(undefined)}>Done</button>
      </div>
    </div>}
  </>;
}

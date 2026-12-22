import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, Check, Search, X} from 'lucide-react';
import {matchesSmartSearch} from '../../server/smart-search.mjs';
import {activeFilters, applySettings, cellText, defaultSettings, distinctValues, readTable, type SpFilter, type SpRow} from './smartPrintModel';
import {SETTINGS_EVENT, readCurrent, writeCurrent} from './smartPrintStore';
import {COLUMN_FILTER, COLUMN_FILTER_EVENT, columnSource, manualFilters, setManualFilters} from './columnFilter';

/* The panel a heading's funnel opens (owner, 22 Dec 2026, with a picture of Pulse-II's): the column's name, sort low to
 * high / high to low / clear, a box that narrows the values, "All values", and every value of the column with how many
 * lines hold it. A value pressed shows only its lines; more than one can be pressed. */

export type ColumnFilterTarget = {
  table: HTMLTableElement;
  th: HTMLTableCellElement;
  key: string;
  /** The list's key when its filters are kept with Smart Print's; none for a list with its own toolbar. */
  list?: string;
  onePage?: boolean;
};
const WIDTH = 292, SHOWN_MAX = 300, TICK_MAX = 500;
type Order = 'ascending'|'descending'|'none';

/** Presses the heading's own sort until it stands at the order asked for (none → low to high → high to low → none). */
function sortHeading(th: HTMLTableCellElement, want: Order, seen: () => void, left = 3) {
  const now=(th.getAttribute('aria-sort')||'none') as Order,button=th.querySelector<HTMLButtonElement>('button.sort-header');
  seen();
  if(now===want||!button||!th.isConnected||left<=0)return;
  button.click();
  window.setTimeout(()=>sortHeading(th,want,seen,left-1),40);
}

export default function ColumnFilterPanel({target,onClose}: {target: ColumnFilterTarget; onClose: () => void}) {
  const {table,th,key,list}=target;
  const [version,setVersion]=useState(0);
  const [text,setText]=useState('');
  const [at,setAt]=useState({top:0,left:0,height:420});
  const box=useRef<HTMLDivElement>(null);
  // A list shown in pages gives every line itself (columnSource): read once the panel opens.
  const paged=Boolean(columnSource(table));
  const [every,setEvery]=useState<SpRow[]>();
  const [failed,setFailed]=useState('');
  useEffect(()=>{
    const source=columnSource(table);
    if(!source)return;
    let live=true;
    source.rows().then(rows=>{if(live){setEvery(rows);setFailed('');}}).catch(error=>{if(live)setFailed(error instanceof Error?error.message:'The list could not be read.');});
    return ()=>{live=false;};
  },[table,version]);
  useEffect(()=>{
    const changed=()=>setVersion(value=>value+1);
    window.addEventListener(SETTINGS_EVENT,changed);window.addEventListener(COLUMN_FILTER_EVENT,changed);
    return ()=>{window.removeEventListener(SETTINGS_EVENT,changed);window.removeEventListener(COLUMN_FILTER_EVENT,changed);};
  },[]);
  useLayoutEffect(()=>{
    const place=()=>{
      if(!th.isConnected){onClose();return;}
      const head=th.getBoundingClientRect(),room=window.innerHeight-head.bottom-12,above=room<260&&head.top>room;
      const height=Math.max(200,Math.min(460,above?head.top-12:room));
      setAt({top:Math.round(above?Math.max(8,head.top-4-height):head.bottom+4),left:Math.round(Math.max(8,Math.min(head.left,window.innerWidth-WIDTH-8))),height});
    };
    const outside=(event: MouseEvent)=>{
      const hit=event.target as Element|null;
      if(!hit?.closest?.(`.col-filter-panel,button.${COLUMN_FILTER}`))onClose();
    };
    const pressed=(event: KeyboardEvent)=>{if(event.key==='Escape'){event.stopPropagation();onClose();th.querySelector<HTMLButtonElement>(`button.${COLUMN_FILTER}`)?.focus();}};
    place();
    window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    document.addEventListener('mousedown',outside);document.addEventListener('keydown',pressed,true);
    return ()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',pressed,true);};
  },[th,onClose]);
  useEffect(()=>{box.current?.querySelector('input')?.focus();},[]);
  // The page drew another table (a list read again): the panel goes with its heading.
  useEffect(()=>{if(!th.isConnected)onClose();});

  const data=useMemo(()=>{
    void version;
    const read=readTable(table),source=columnSource(table);
    const column=read.columns.find(item=>item.key===key)||(source?{key,label:cellText(th)}:undefined);
    const settings=list&&!source?readCurrent(list,read.columns):null;
    const filters=source?source.filters:list?settings?.filters||[]:manualFilters(table),search=settings?.search||'';
    const rows=source?every||[]:read.rows;
    const others=filters.filter(filter=>filter.key!==key),own=activeFilters(filters.filter(filter=>filter.key===key));
    const pool=applySettings(rows,read.columns,{filters:others,search,sort:null,columns:[]});
    const shown=own.length?applySettings(pool,read.columns,{filters:own,search:'',sort:null,columns:[]}).length:pool.length;
    return {read,column,others,own,values:column?distinctValues(pool,key,Infinity):[],shown,total:rows.length};
  },[table,th,key,list,version,every]);

  const name=data.column?.label||th.textContent?.trim()||'Column';
  const chosen=data.own.find(filter=>filter.op==='is')?.values||[];
  const otherOwn=data.own.filter(filter=>filter.op!=='is');
  const put=(values: string[])=>{
    const next: SpFilter[]=[...data.others,...(values.length?[{key,op:'is' as const,values:values.slice(0,TICK_MAX)}]:[])];
    const source=columnSource(table);
    if(source){source.put(next);return;}
    if(!list){setManualFilters(table,next);return;}
    const base=readCurrent(list,data.read.columns)||defaultSettings(data.read.columns);
    writeCurrent(list,{...base,filters:next});
  };
  const toggle=(value: string)=>put(chosen.includes(value)?chosen.filter(item=>item!==value):[...chosen,value]);
  const found=text.trim()?data.values.filter(item=>matchesSmartSearch(text,item.value||'(blank)')):data.values;
  const sortable=Boolean(th.querySelector('button.sort-header')),order=(th.getAttribute('aria-sort')||'none') as Order;
  const why=sortable?'':' (this column does not sort on the screen)';
  const filtering=data.own.length>0,seen=()=>setVersion(value=>value+1);

  return <div ref={box} className="col-filter-panel" role="dialog" aria-label={`Filter ${name}`} style={{top:at.top,left:at.left,width:WIDTH,maxHeight:at.height}}>
    <div className="cfp-head"><strong>{name}</strong><button type="button" aria-label="Close" onClick={onClose}><X aria-hidden="true"/></button></div>
    <div className="cfp-sort" role="group" aria-label="Sort">
      <button type="button" disabled={!sortable} aria-pressed={order==='ascending'} aria-label="Sort low to high" title={`Sort low to high, A to Z${why}`} onClick={()=>sortHeading(th,'ascending',seen)}><ArrowUp aria-hidden="true"/></button>
      <button type="button" disabled={!sortable} aria-pressed={order==='descending'} aria-label="Sort high to low" title={`Sort high to low, Z to A${why}`} onClick={()=>sortHeading(th,'descending',seen)}><ArrowDown aria-hidden="true"/></button>
      <button type="button" disabled={!sortable} aria-label="Clear sort" title="Clear sort" onClick={()=>sortHeading(th,'none',seen)}><X aria-hidden="true"/></button>
    </div>
    <label className="cfp-find"><Search aria-hidden="true"/>
      <input type="search" value={text} placeholder="Filter..." aria-label={`Find a value of ${name}`} autoComplete="off" onChange={event=>setText(event.target.value)}
        onKeyDown={event=>{if(event.key==='Enter'&&text.trim()&&found.length){event.preventDefault();put(found.map(item=>item.value));}}}/>
    </label>
    {failed?<p className="cfp-note" role="alert">{failed}</p>:paged&&!every?<p className="cfp-note" role="status">Reading every line of the list…</p>:!data.column?<p className="cfp-note">This column has no values to filter.</p>:<>
      <button type="button" className={`cfp-all${filtering?'':' on'}`} onClick={()=>{setText('');put([]);}}>All values</button>
      {text.trim()&&found.length>0&&<button type="button" className="cfp-all" onClick={()=>put(found.map(item=>item.value))}>Show only the {found.length.toLocaleString('en-IN')} found{found.length>TICK_MAX?` (first ${TICK_MAX})`:''}</button>}
      {otherOwn.length>0&&<p className="cfp-note">Also filtered in Actions › Filter. “All values” clears it.</p>}
      <ul role="listbox" aria-label={`Values of ${name}`} aria-multiselectable="true">
        {found.slice(0,SHOWN_MAX).map(item=>{
          const on=chosen.includes(item.value);
          return <li key={item.value} role="option" aria-selected={on} tabIndex={0} className={on?'on':''}
            onClick={()=>toggle(item.value)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle(item.value);}}}>
            <span className="cfp-tick">{on&&<Check aria-hidden="true"/>}</span><span className="cfp-value">{item.value||'(blank)'}</span><small>{item.count.toLocaleString('en-IN')}</small>
          </li>;
        })}
        {!found.length&&<li className="cfp-none" aria-disabled="true">Nothing found.</li>}
        {found.length>SHOWN_MAX&&<li className="cfp-none" aria-disabled="true">{(found.length-SHOWN_MAX).toLocaleString('en-IN')} more: type above to narrow.</li>}
      </ul>
    </>}
    <div className="cfp-foot" role="status">{data.shown.toLocaleString('en-IN')} of {data.total.toLocaleString('en-IN')} lines shown{paged?' · every page of the list':target.onePage?' · this page of the list only':''}</div>
  </div>;
}

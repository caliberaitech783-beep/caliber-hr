import {useEffect, useState, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import SmartPrintToolbar from './SmartPrintToolbar';
import FormPrint from './FormPrint';
import SmartSearchBox from './SmartSearchBox';
import {activeFilters, applySettings, listKey, pageFilters, readTable, tableTitle, type SpColumn} from './smartPrintModel';
import {SETTINGS_EVENT, clearSearches, readCurrent} from './smartPrintStore';

/* The action buttons of Pulse on every list (owner, 1 Dec 2026: Smart Print everywhere, "and also action button as it
 * is pulse.cmll.in"). Every table shown in the workspace gets, just above it, "N of M records", Actions ▾ and
 * Print/Export ▾ (SmartPrintToolbar). Actions › Filter hides the lines that do not match on the screen too.
 * Smart Search (owner, 21 Dec 2026) stands before them on every list whose page has no search box for it (ownSearch).
 * A list with its own toolbar says so with data-smart-print="manual" (Employee Master); a table that must never get
 * one says data-smart-print="off". Tables in a dialog and tables with no line are skipped. */

const ANCHOR = 'smart-print-anchor';
const HIDDEN = 'data-smart-print-hidden';

/** A table that is being filled in, or a file's lines before an import (owner, 21 Dec 2026): it gets the buttons, also in
 * a dialog, but no search, and its filters are for the paper only, so no line that will be saved is ever hidden. */
const PRINT_ONLY = '[data-smart-print="print"]';
/** A dialog that holds a list to print says data-smart-print="on" (the lists behind the Dashboard's figures, the loan
 * lists, an employee's attendance card); every other dialog is a form or a question and gets no buttons. */
const inDialog = (element: Element) => !element.matches(PRINT_ONLY)&&Boolean(element.closest('[role="dialog"],dialog,.modal,.modal-backdrop'))&&!element.closest('[data-smart-print="on"]');
/** A table that gets the buttons: shown in the page, has a line, two or more columns, not in a dialog of its own. */
export function wantsSmartPrint(table: HTMLTableElement) {
  if(table.closest('[data-smart-print="off"],[data-smart-print="manual"]')||(table.closest('.smart-print-table')&&!table.matches(PRINT_ONLY))||inDialog(table))return false;
  if(table.parentElement?.closest('table'))return false;
  const body=[...table.rows].filter(row=>row.parentElement?.tagName!=='THEAD'&&[...row.cells].some(cell=>cell.tagName==='TD'));
  const widest=Math.max(0,...[...table.rows].map(row=>row.cells.length));
  return body.length>0&&widest>=2;
}
/** The block the buttons go above: the table's scroll box when the table is alone in it, else the table. */
function anchorBlock(table: HTMLTableElement): Element {
  const parent=table.parentElement;
  if(parent&&parent.childElementCount===1&&parent.parentElement&&!parent.matches('td,th,main,.content'))return parent;
  return table;
}
/** Lines on the screen only, when the page shows a list in pages (Previous / Next beside it). */
function paged(table: HTMLTableElement) {
  const box=table.closest('section,.data-card')||table.parentElement?.parentElement;
  return Boolean(box&&[...box.querySelectorAll('button')].some(button=>/^(previous|next|prev|›|‹|»|«)$/i.test(button.textContent?.trim()||'')));
}
/** The lists a page searches with its own box: each box marked data-smart-search is for the first list after it. */
export function ownSearch(host: Element, tables: readonly HTMLTableElement[]) {
  const own=new Set<HTMLTableElement>();
  for(const box of host.querySelectorAll('[data-smart-search]')){
    if(box.closest('table')||inDialog(box))continue;
    const list=tables.find(table=>box.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING);
    if(list)own.add(list);
  }
  return own;
}
type Entry = {id: number; table: HTMLTableElement; anchor: HTMLElement; list: string; title: string; columns: SpColumn[]; shown: number; total: number; search: boolean; onePage: boolean};

/** Hides the lines that do not pass the list's filters and search; gives back how many are shown. */
function filterScreen(entry: Pick<Entry,'table'|'list'|'columns'>) {
  const saved=readCurrent(entry.list,entry.columns);
  if(entry.table.matches(PRINT_ONLY)||!saved||!(activeFilters(saved.filters).length||saved.search.trim())){
    // Nothing to filter: show every line, counted without reading the cells.
    entry.table.querySelectorAll(`[${HIDDEN}]`).forEach(row=>{row.removeAttribute(HIDDEN);(row as HTMLElement).style.removeProperty('display');});
    const total=[...entry.table.tBodies].reduce((sum,body)=>sum+[...body.rows].filter(row=>[...row.cells].some(cell=>cell.tagName==='TD'&&cell.textContent?.trim())).length,0);
    return {shown:total,total};
  }
  const read=readTable(entry.table);
  const settings=readCurrent(entry.list,read.columns);
  const filtering=Boolean(settings&&(activeFilters(settings.filters).length||settings.search.trim()));
  const keep=filtering?new Set(applySettings(read.rows,read.columns,{...settings!,sort:null})):null;
  let shown=0;
  // Lines joined by a cell that runs over them (the roster's trip card and biometric line) stay or go together.
  const joined=new Map<Element,number>();
  read.elements.forEach((element,index)=>{
    const over=Math.max(1,...[...element.cells].map(cell=>cell.rowSpan||1));
    if(over<2||joined.has(element))return;
    let next: Element|null=element;for(let at=0;at<over&&next;at++,next=next.nextElementSibling)joined.set(next,index);
  });
  const groups=new Set(keep?read.rows.flatMap((row,index)=>keep.has(row)&&joined.has(read.elements[index])?[joined.get(read.elements[index])]:[]):[]);
  read.rows.forEach((row,index)=>{
    const element=read.elements[index],visible=!keep||keep.has(row)||(joined.has(element)&&groups.has(joined.get(element)));
    if(visible)shown++;
    if(visible&&element.hasAttribute(HIDDEN)){element.removeAttribute(HIDDEN);element.style.removeProperty('display');}
    else if(!visible&&!element.hasAttribute(HIDDEN)){element.setAttribute(HIDDEN,'');element.style.display='none';}
  });
  return {shown,total:read.rows.length};
}

/** The buttons of every list and every form of the page. */
export default function SmartPrintEverywhere(props: {root: RefObject<HTMLElement|null>; pageName: string}) {
  return <><ListPrint {...props}/><FormPrint pageName={props.pageName}/></>;
}
function ListPrint({root,pageName}: {root: RefObject<HTMLElement|null>; pageName: string}) {
  const [entries,setEntries]=useState<Entry[]>([]);
  useEffect(()=>{
    const host=root.current;
    if(!host)return;
    const known=new Map<HTMLTableElement,Entry>();
    let frame=0,ids=0;
    const publish=()=>setEntries(current=>{
      const next=[...known.values()];
      return next.length===current.length&&next.every((entry,index)=>entry===current[index])?current:next;
    });
    const scan=()=>{
      frame=0;
      const tables=new Set([...host.querySelectorAll('table')].filter(wantsSmartPrint));
      for(const [table,entry] of known){
        if(!tables.has(table)||!table.isConnected||!entry.anchor.isConnected){entry.anchor.remove();known.delete(table);}
      }
      const own=ownSearch(host,[...host.querySelectorAll('table')].filter(table=>tables.has(table)||table.matches('[data-smart-print="manual"]')||table.closest('[data-smart-print="manual"]')));
      for(const table of tables){
        const old=known.get(table),search=!own.has(table)&&!table.matches(PRINT_ONLY),onePage=paged(table);
        if(old){
          const count=filterScreen(old);
          if(count.shown!==old.shown||count.total!==old.total||search!==old.search||onePage!==old.onePage)known.set(table,{...old,...count,search,onePage});
          continue;
        }
        const block=anchorBlock(table);
        if(!block.parentElement)continue;
        const anchor=document.createElement('div');
        anchor.className=ANCHOR;
        block.parentElement.insertBefore(anchor,block);
        const title=tableTitle(table,pageName),columns=readTable(table).columns;
        // A step of a step report names its list itself: its title changes with the site or date pressed, its saved columns must not.
        const named=table.closest('[data-smart-print-list]')?.getAttribute('data-smart-print-list')||title;
        const entry={id:++ids,table,anchor,title,columns,list:listKey(named,columns),shown:0,total:0,search,onePage};
        known.set(table,{...entry,...filterScreen(entry)});
      }
      publish();
    };
    const later=()=>{if(!frame)frame=requestAnimationFrame(scan);};
    const observer=new MutationObserver(records=>{
      // The buttons' own changes, and the lines this hides, need no other look.
      const ours=(record: MutationRecord)=>{
        const target=record.target instanceof Element?record.target:record.target.parentElement;
        if(target?.closest(`.${ANCHOR}`))return true;
        const nodes=[...record.addedNodes,...record.removedNodes];
        return nodes.length>0&&nodes.every(node=>node instanceof HTMLElement&&node.classList.contains(ANCHOR));
      };
      if(records.every(ours))return;
      later();
    });
    observer.observe(host,{childList:true,subtree:true,characterData:true});
    const settingsChanged=()=>later();
    window.addEventListener(SETTINGS_EVENT,settingsChanged);
    scan();
    return ()=>{
      observer.disconnect();window.removeEventListener(SETTINGS_EVENT,settingsChanged);
      if(frame)cancelAnimationFrame(frame);
      for(const entry of known.values()){
        entry.anchor.remove();
        entry.table.querySelectorAll(`[${HIDDEN}]`).forEach(row=>{row.removeAttribute(HIDDEN);(row as HTMLElement).style.removeProperty('display');});
      }
      known.clear();clearSearches();
    };
  },[root,pageName]);
  return <>{entries.map(entry=>createPortal(<>{entry.search&&<SmartSearchBox title={entry.title} list={entry.list} shown={entry.shown} total={entry.total} onePage={entry.onePage}/>}<SmartPrintToolbar
    title={entry.title}
    subtitle={[entry.title===pageName?'':pageName,pageFilters(entry.table)].filter(Boolean).join(' · ')}
    list={entry.list}
    columns={entry.columns}
    count={{shown:entry.shown,total:entry.total}}
    note={entry.onePage?'Only the lines on this page of the list are printed. Go to the other pages, or use the page\'s own Export, for the rest.':undefined}
    read={()=>{const read=readTable(entry.table);return {columns:read.columns,rows:read.rows};}}
  /></>,entry.anchor,String(entry.id)))}</>;
}

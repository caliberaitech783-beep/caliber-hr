import {isSerialLabel} from '../../server/xlsx-file.mjs';
import {cellText, type SpFilter, type SpRow} from './smartPrintModel';

/* Column filter on every heading (owner, 22 Dec 2026: "I want this type of column filter ... in every modules present in
 * HR anywhere it should be not left"). Every heading of every list carries a small funnel; it opens ColumnFilterPanel.
 * The funnels are put on the headings from outside (SmartPrintEverywhere), so a new page gets them with no code.
 * A list with the automatic toolbar keeps its column filters with its other filters (Smart Print, PDF and Excel take
 * the same lines); a list with its own toolbar (data-smart-print="manual") keeps them here, for the screen only. */

export const COLUMN_FILTER = 'col-filter';
export const COLUMN_FILTER_EVENT = 'hr-column-filter';
const FUNNEL = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z"/></svg>';

const manual = new WeakMap<HTMLTableElement,SpFilter[]>();
/** The column filters of a list that has its own toolbar: for this table on the screen, until the page draws another. */
export const manualFilters = (table: HTMLTableElement) => manual.get(table) || [];
export function setManualFilters(table: HTMLTableElement, filters: SpFilter[]) {
  if(filters.length)manual.set(table,filters);else manual.delete(table);
  window.dispatchEvent(new Event(COLUMN_FILTER_EVENT));
}

/* A list the page shows in pages (Employee Master, 50 a page; owner, 22 Dec 2026: "make the column filter work on all
 * pages of employee master") gives the panel every line itself and does its own filtering: the table says
 * data-column-source="name" and the page keeps a ColumnSource under that name. Keys are the table's own (c0, c1 …). */
export type ColumnSource = {
  /** The column filters in force. */
  filters: SpFilter[];
  /** Every line of the list, not only the page on screen. */
  rows: () => Promise<SpRow[]>;
  put: (filters: SpFilter[]) => void;
};
const sources = new Map<string,ColumnSource>();
export function setColumnSource(name: string, source: ColumnSource|null) {if(source)sources.set(name,source);else sources.delete(name);}
export function columnSource(table: Element) {
  const name=table.closest('[data-column-source]')?.getAttribute('data-column-source');
  return name?sources.get(name):undefined;
}

/** The heading cell of each column (the lowest one over exactly that column), by the column's place as readTable counts it. */
export function headCells(table: HTMLTableElement) {
  const all=[...table.rows];
  const rows=table.tHead?[...table.tHead.rows]:all.length&&[...all[0].cells].every(cell=>cell.tagName==='TH')?[all[0]]:[];
  const found=new Map<number,HTMLTableCellElement|null>(),spans: Record<number,number>={};
  for(const row of rows){
    let column=0;
    const skip=()=>{while(spans[column]){spans[column]--;column++;}};
    for(const cell of row.cells){
      skip();
      const colspan=Math.max(1,Math.min(100,cell.colSpan||1)),rowspan=Math.max(1,Math.min(500,cell.rowSpan||1));
      for(let offset=0;offset<colspan;offset++){
        found.set(column,colspan===1&&!cell.hasAttribute('data-smart-print-columns')?cell:null);
        if(rowspan>1)spans[column]=rowspan-1;
        column++;
      }
    }
    skip();
  }
  const cells=new Map<number,HTMLTableCellElement>();
  // The list's own Sr. No. only counts the lines, and Actions holds buttons: nothing to filter by.
  for(const [index,cell] of found){
    const name=cell?cellText(cell):'';
    if(cell&&name&&!(index===0&&isSerialLabel(name))&&!/^actions?$/i.test(name))cells.set(index,cell);
  }
  return cells;
}

/** Puts the funnel on every heading that names one column, and marks those that filter now. */
export function markHeadings(table: HTMLTableElement, active: ReadonlySet<string>) {
  const cells=headCells(table),wanted=new Set<Element>();
  for(const [index,cell] of cells){
    const key=`c${index}`,name=cellText(cell);
    let button=[...cell.children].find(child=>child.classList.contains(COLUMN_FILTER)) as HTMLButtonElement|undefined;
    if(!button){
      button=document.createElement('button');
      button.type='button';button.className=COLUMN_FILTER;button.innerHTML=FUNNEL;
      cell.appendChild(button);
    }
    wanted.add(button);
    const on=active.has(key),label=`Filter ${name}`;
    if(button.dataset.col!==key)button.dataset.col=key;
    if(button.getAttribute('aria-label')!==label){button.setAttribute('aria-label',label);button.title=`Filter and sort by ${name}`;}
    if(button.classList.contains('on')!==on){button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));}
  }
  table.tHead?.querySelectorAll(`button.${COLUMN_FILTER}`).forEach(button=>{if(!wanted.has(button))button.remove();});
}
export const clearHeadings = (table: HTMLTableElement) => table.querySelectorAll(`button.${COLUMN_FILTER}`).forEach(button=>button.remove());

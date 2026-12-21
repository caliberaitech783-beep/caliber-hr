// Owner, 6 Dec 2026: custom sort (first by one column, then by a second and a third) on every table that sorts from its
// headings and in Smart Print, and a text size (Normal, Big, Extra big) for the print and the PDF.
import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {SortableHeader, useTableSort} from './SortableHeader';
import {addSortLevel, nextSort, sortLevels, sortRows, type SortState} from './sortRows';
import {applySettings, buildReport, defaultSettings, filterSummary, fitSize, normalizeSettings, printHtml, readTable, reportPdf, sortList} from '../smartPrint/smartPrintModel';

const people=[
  {site:'Majri OC',date:'05-11-2026',name:'Ravi',pay:'12'},
  {site:'Dhoptala',date:'29-11-2026',name:'Asha',pay:'1,200'},
  {site:'Majri OC',date:'29-11-2026',name:'Bala',pay:'—'},
  {site:'Dhoptala',date:'05-11-2026',name:'Asha',pay:'90'},
];
const value=(row: typeof people[number], key: string)=>row[key as keyof typeof row];
const names=(sort: SortState)=>sortRows(people,sort,value).map(row=>people.indexOf(row));

describe('custom sort', () => {
  it('sorts by one column exactly as before, and by a second and third when asked', () => {
    expect(names({key:'site',direction:'asc'})).toEqual([1,3,0,2]);
    expect(names({key:'site',direction:'asc',then:[{key:'date',direction:'asc'}]})).toEqual([3,1,0,2]);
    expect(names({key:'site',direction:'desc',then:[{key:'date',direction:'desc'}]})).toEqual([2,0,1,3]);
    // Each column read as it is alone: figures as figures, a blank last both ways.
    expect(names({key:'site',direction:'asc',then:[{key:'pay',direction:'desc'}]})).toEqual([1,3,0,2]);
  });
  it('adds a column, turns it round, takes it out, and keeps three at most', () => {
    let sort=addSortLevel({key:'site',direction:'asc'},'date');
    expect(sort).toEqual({key:'site',direction:'asc',then:[{key:'date',direction:'asc'}]});
    sort=addSortLevel(sort,'date');expect(sort.then).toEqual([{key:'date',direction:'desc'}]);
    sort=addSortLevel(sort,'date');expect(sort).toEqual({key:'site',direction:'asc'});
    sort=addSortLevel(addSortLevel(addSortLevel(sort,'a'),'b'),'c');
    expect(sortLevels(sort).map(level=>level.key)).toEqual(['site','a','c']);
    expect(addSortLevel(undefined,'site')).toEqual({key:'site',direction:'asc'});
    // A plain heading click goes back to one column.
    expect(nextSort(sort,'a')).toEqual({key:'a',direction:'asc'});
  });
  it('offers + on the other headings once a column is sorted, and numbers the columns of the sort', () => {
    function Table(){
      const {sorted,sort,onSort}=useTableSort(people,value);
      return <table><thead><tr><SortableHeader label="Site" sortKey="site" sort={sort} onSort={onSort}/><SortableHeader label="Date" sortKey="date" sort={sort} onSort={onSort}/><SortableHeader label="Name" sortKey="name" sort={sort} onSort={onSort}/></tr></thead>
        <tbody>{sorted.map((row,index)=><tr key={index}><td>{row.site}</td><td>{row.date}</td><td>{row.name}</td></tr>)}</tbody></table>;
    }
    const {container}=render(<Table/>);
    const order=()=>[...container.querySelectorAll('tbody tr')].map(row=>row.textContent);
    expect(screen.queryByLabelText('Add to the sort')).toBeNull();
    fireEvent.click(screen.getByTitle('Sort by Site'));
    expect(screen.getAllByLabelText('Add to the sort')).toHaveLength(2);
    fireEvent.click(screen.getByTitle('Then sort by Date'));
    expect(order()).toEqual(['Dhoptala05-11-2026Asha','Dhoptala29-11-2026Asha','Majri OC05-11-2026Ravi','Majri OC29-11-2026Bala']);
    expect([...container.querySelectorAll('.sort-level')].map(node=>node.textContent)).toEqual(['1','2']);
    fireEvent.click(screen.getByLabelText('Turn round or remove from the sort'));
    expect(order()[0]).toBe('Dhoptala29-11-2026Asha');
    // Shift + click adds too; Smart Print reads the heading names without the marks.
    fireEvent.click(screen.getByTitle('Sort by Name'),{shiftKey:true});
    expect([...container.querySelectorAll('.sort-level')].map(node=>node.textContent)).toEqual(['1','2','3']);
    expect(readTable(container.querySelector('table')!).columns.map(column=>column.label)).toEqual(['Site','Date','Name']);
    fireEvent.click(screen.getByTitle('Sort by Name'));
    expect(container.querySelectorAll('.sort-level')).toHaveLength(0);
  });
  it('leaves a table that keeps its own one-column sort without the +', () => {
    render(<table><thead><tr><SortableHeader label="Site" sortKey="site" sort={{key:'date',direction:'asc'}} onSort={()=>{}}/></tr></thead></table>);
    expect(screen.queryByLabelText('Add to the sort')).toBeNull();
  });
});

describe('Smart Print: then by, and text size', () => {
  const columns=[{key:'site',label:'Site'},{key:'date',label:'Date'},{key:'name',label:'Name'}];
  const rows=people.map(({site,date,name})=>({site,date,name}));
  const base=defaultSettings(columns);
  it('prints in the order of two and three columns and says so', () => {
    const settings={...base,sort:{key:'site',dir:'asc' as const},then:[{key:'date',dir:'desc' as const}]};
    expect(applySettings(rows,columns,settings).map(row=>`${row.site} ${row.date}`)).toEqual(['Dhoptala 29-11-2026','Dhoptala 05-11-2026','Majri OC 29-11-2026','Majri OC 05-11-2026']);
    expect(filterSummary(settings,columns)).toBe('Sorted by Site (low to high / A–Z), then Date (high to low / Z–A)');
    expect(applySettings(rows,columns,{...base,sort:{key:'site',dir:'asc'}}).map(row=>row.name)).toEqual(['Asha','Asha','Ravi','Bala']);
  });
  it('keeps a saved second column, drops one the list no longer has, and a plain sort is saved as before', () => {
    expect(normalizeSettings({sort:{key:'site',dir:'asc'},then:[{key:'gone',dir:'asc'},{key:'site',dir:'asc'},{key:'date',dir:'desc'}],font:'big'},columns)).toMatchObject({sort:{key:'site',dir:'asc'},then:[{key:'date',dir:'desc'}],font:'big'});
    const plain=normalizeSettings({sort:{key:'site',dir:'asc'},font:'giant'},columns);
    expect('then' in plain).toBe(false);expect(plain.font).toBe('big');
    expect(normalizeSettings({then:[{key:'date',dir:'asc'}]},columns).then).toBeUndefined();
    expect(sortList({sort:null,then:[{key:'date',dir:'asc'}]})).toEqual([]);
  });
  it('fits the text to the page width, one step smaller or bigger on request', () => {
    const report=(font: 'normal'|'big'|'extra')=>buildReport({title:'Check',columns,rows,settings:{...base,page:'A3 landscape',font},printedAt:'06-12-2026, 10:00'});
    const inner=400*72/25.4;
    // Three short columns: as big as a page is read (16 points), not a poster.
    expect(fitSize(report('big'),inner)).toBe(16);expect(fitSize(report('normal'),inner)).toBeCloseTo(12.8);expect(fitSize(report('extra'),inner)).toBeCloseTo(19.2);
    expect(printHtml(report('big'))).toContain('font-size="16.00"');expect(printHtml(report('extra'))).toContain('@page{size:a3 landscape');
    // Forty columns: small, never unreadable.
    const many=Array.from({length:40},(_,index)=>({key:`k${index}`,label:`Heading ${index}`}));
    const wide=buildReport({title:'Wide',columns:many,rows:[Object.fromEntries(many.map(column=>[column.key,'A value of some words']))],settings:defaultSettings(many)});
    expect(fitSize(wide,inner)).toBeGreaterThanOrEqual(6);expect(reportPdf(wide).pages).toBe(2);
  });
});

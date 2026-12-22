// Owner, 22 Dec 2026: "I want this type of column filter ... in every modules present in HR anywhere it should be not left".
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {useRef, type ReactNode} from 'react';
import SmartPrintEverywhere from './SmartPrintEverywhere';
import {listKey, readTable} from './smartPrintModel';
import {clearSearches, readCurrent} from './smartPrintStore';
import {SortableHeader, useTableSort} from '../sorting/SortableHeader';

const people=[['CMLL3228','VIJAY KUMAR','Volvo Driver','Sasti OB'],['CMLL20611','AADIL KHAN','Tipper Helper','Dhoptala OB 2nd'],['CMLL18653','VIJAY SINGH','Volvo Driver','Majri OB'],['CMLL9','ANIL','Operator','Sasti OB']];
const HEADS=['Employee ID','Name','Designation','Site'];
const List=({name='People',manual=false}: {name?: string; manual?: boolean})=><section><h2>{name}</h2><div className="table-scroll"><table data-smart-print={manual?'manual':undefined}><thead><tr>{HEADS.map(head=><th key={head}>{head}</th>)}<th>Actions</th></tr></thead>
  <tbody>{people.map(row=><tr key={row[0]}>{row.map(cell=><td key={cell}>{cell}</td>)}<td><button>View</button></td></tr>)}</tbody></table></div></section>;
function Sorted() {
  const {sorted,sort,onSort}=useTableSort(people,(row,key)=>row[Number(key)]);
  return <section><h2>Sorted</h2><table><thead><tr>{HEADS.map((head,index)=><SortableHeader key={head} label={head} sortKey={String(index)} sort={sort} onSort={onSort}/>)}</tr></thead>
    <tbody>{sorted.map(row=><tr key={row[0]}>{row.map(cell=><td key={cell}>{cell}</td>)}</tr>)}</tbody></table></section>;
}
function Page({children}: {children: ReactNode}) {
  const root=useRef<HTMLDivElement>(null);
  return <div ref={root} className="content"><SmartPrintEverywhere root={root} pageName="Employee Management"/>{children}</div>;
}
const shown=(index=0)=>[...document.querySelectorAll('table')[index].tBodies[0].rows].filter(row=>row.style.display!=='none').map(row=>row.cells[0].textContent);
const funnel=(name: string)=>screen.findByRole('button',{name:`Filter ${name}`});
beforeEach(()=>{localStorage.clear();clearSearches();});
afterEach(cleanup);

describe('Column filter on every heading', () => {
  it('puts a funnel on every heading that names a column, and the heading still reads as before', async () => {
    render(<Page><List/></Page>);
    for(const head of HEADS)expect(await funnel(head)).toBeInTheDocument();
    expect(readTable(document.querySelector('table')!).columns.map(column=>column.label)).toEqual(HEADS);
  });
  it('lists the values of the column with their counts and shows only the lines of the values pressed', async () => {
    render(<Page><List/></Page>);
    fireEvent.click(await funnel('Site'));
    const panel=await screen.findByRole('dialog',{name:'Filter Site'});
    expect(within(panel).getAllByRole('option').map(option=>option.textContent)).toEqual(['Dhoptala OB 2nd1','Majri OB1','Sasti OB2']);
    fireEvent.click(within(panel).getByRole('option',{name:/Sasti OB/}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL3228','CMLL9']));
    expect(within(panel).getByRole('status')).toHaveTextContent('2 of 4 lines shown');
    fireEvent.click(within(panel).getByRole('option',{name:/Majri OB/}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL3228','CMLL18653','CMLL9']));
    expect(await funnel('Site')).toHaveAttribute('aria-pressed','true');
    // Smart Print, PDF and Excel take the same lines: the filter is kept with the list's other filters.
    const columns=readTable(document.querySelector('table')!).columns;
    expect(readCurrent(listKey('People',columns),columns)?.filters).toEqual([{key:'c3',op:'is',text:'',values:['Sasti OB','Majri OB']}]);
    fireEvent.click(within(panel).getByRole('button',{name:'All values'}));
    await waitFor(()=>expect(shown()).toHaveLength(4));
    expect(await funnel('Site')).toHaveAttribute('aria-pressed','false');
  });
  it('narrows the values by what is typed, and a second column narrows what the first left', async () => {
    render(<Page><List/></Page>);
    fireEvent.click(await funnel('Designation'));
    let panel=await screen.findByRole('dialog',{name:'Filter Designation'});
    fireEvent.change(within(panel).getByRole('searchbox'),{target:{value:'driver'}});
    expect(within(panel).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(within(panel).getByRole('button',{name:/Show only the 1 found/}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL3228','CMLL18653']));
    fireEvent.click(await funnel('Site'));
    panel=await screen.findByRole('dialog',{name:'Filter Site'});
    expect(within(panel).getAllByRole('option').map(option=>option.textContent)).toEqual(['Majri OB1','Sasti OB1']);
    fireEvent.keyDown(document,{key:'Escape'});
    await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('filters a list that has its own toolbar on the screen', async () => {
    render(<Page><List manual/></Page>);
    fireEvent.click(await funnel('Site'));
    const panel=await screen.findByRole('dialog',{name:'Filter Site'});
    fireEvent.click(within(panel).getByRole('option',{name:/Dhoptala/}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL20611']));
    expect(JSON.stringify({...localStorage})).not.toContain('Dhoptala');
    fireEvent.click(within(panel).getByRole('button',{name:'All values'}));
    await waitFor(()=>expect(shown()).toHaveLength(4));
  });
  it('sorts by the heading\'s own sort, and says so where a column does not sort', async () => {
    render(<Page><Sorted/><List/></Page>);
    fireEvent.click((await screen.findAllByRole('button',{name:'Filter Name'}))[0]);
    let panel=await screen.findByRole('dialog',{name:'Filter Name'});
    fireEvent.click(within(panel).getByRole('button',{name:'Sort high to low'}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL18653','CMLL3228','CMLL9','CMLL20611']));
    fireEvent.click(within(panel).getByRole('button',{name:'Sort low to high'}));
    await waitFor(()=>expect(shown()).toEqual(['CMLL20611','CMLL9','CMLL3228','CMLL18653']));
    fireEvent.click(within(panel).getByRole('button',{name:'Clear sort'}));
    await waitFor(()=>expect(shown()).toEqual(people.map(row=>row[0])));
    fireEvent.click((await screen.findAllByRole('button',{name:'Filter Name'}))[1]);
    panel=await screen.findByRole('dialog',{name:'Filter Name'});
    expect(within(panel).getByRole('button',{name:'Sort low to high'})).toBeDisabled();
  });
  it('gives no funnel to a table that is being filled in or is kept out', async () => {
    render(<Page><List/><table data-smart-print="off"><thead><tr><th>Field</th><th>Before</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>
      <table data-smart-print="print"><thead><tr><th>Menu</th><th>Access</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table></Page>);
    await funnel('Site');
    expect(screen.queryByRole('button',{name:'Filter Field'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Filter Menu'})).toBeNull();
  });
});

// Owner, 21 Dec 2026: "also give a smart search from MIS2" and "start building step number 2": Smart Search on every list.
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {useRef, type ReactNode} from 'react';
import SmartPrintEverywhere from './SmartPrintEverywhere';
import {listKey} from './smartPrintModel';
import {clearSearches, readCurrent} from './smartPrintStore';

const people=[['CMLL3228','VIJAY KUMAR','Volvo Driver','Sasti OB'],['CMLL20611','AADIL KHAN','Tipper Helper','Dhoptala OB 2nd'],['CMLL18653','VIJAY SINGH','Volvo Driver','Majri OB']];
const List=({name='People',rows=people}: {name?: string; rows?: string[][]})=><section><h2>{name}</h2><div className="table-scroll"><table><thead><tr><th>Employee ID</th><th>Name</th><th>Designation</th><th>Site</th></tr></thead>
  <tbody>{rows.map(row=><tr key={row[0]}>{row.map(cell=><td key={cell}>{cell}</td>)}</tr>)}</tbody></table></div></section>;
function Page({children,area='Employee Management'}: {children: ReactNode; area?: string}) {
  const root=useRef<HTMLDivElement>(null);
  return <div ref={root} className="content"><SmartPrintEverywhere root={root} pageName={area}/>{children}</div>;
}
const shown=(index=0)=>[...document.querySelectorAll('table')[index].tBodies[0].rows].filter(row=>row.style.display!=='none').map(row=>row.cells[0].textContent);
const type=(box: HTMLElement,value: string)=>fireEvent.change(box,{target:{value}});
beforeEach(()=>{localStorage.clear();clearSearches();});
afterEach(cleanup);

describe('Smart Search on every list', () => {
  it('finds words in any order and column, without dashes, capitals or spaces, and clears', async () => {
    render(<Page><List/></Page>);
    const box=await screen.findByRole('searchbox',{name:'Smart Search in People'});
    type(box,'sasti driver');await waitFor(()=>expect(shown()).toEqual(['CMLL3228']));
    expect(screen.getByText('1 of 3 records')).toBeInTheDocument();
    type(box,'vijaykumar');await waitFor(()=>expect(screen.getByText('1 of 3 records')).toBeInTheDocument());
    type(box,'CMLL-18653');await waitFor(()=>expect(shown()).toEqual(['CMLL18653']));
    type(box,'nobody');await waitFor(()=>expect(shown()).toEqual([]));
    expect(screen.getByText(/Nothing found/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Clear the search'}));
    await waitFor(()=>expect(shown()).toHaveLength(3));
    expect(box).toHaveValue('');
  });
  it('gives Smart Print the same lines, saves nothing, and starts empty on another page', async () => {
    const {rerender}=render(<Page><List/></Page>);
    type(await screen.findByRole('searchbox'),'volvo');
    await waitFor(()=>expect(shown()).toHaveLength(2));
    const columns=[{key:'c0',label:'Employee ID'},{key:'c1',label:'Name'},{key:'c2',label:'Designation'},{key:'c3',label:'Site'}];
    expect(readCurrent(listKey('People',columns),columns)?.search).toBe('volvo');
    expect(JSON.stringify({...localStorage})).not.toContain('volvo');
    rerender(<Page area="Payroll Management"><List/></Page>);
    await waitFor(()=>expect(shown()).toHaveLength(3));
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
  it('keeps the search when the list is read again', async () => {
    const {rerender}=render(<Page><List/></Page>);
    type(await screen.findByRole('searchbox'),'majri');
    await waitFor(()=>expect(shown()).toEqual(['CMLL18653']));
    rerender(<Page><List rows={[...people,['CMLL9','ANIL','Operator','Majri OB'],['CMLL8','SUNIL','Operator','Sasti OB']]}/></Page>);
    await waitFor(()=>expect(shown()).toEqual(['CMLL18653','CMLL9']));
  });
  it('adds no second box to a list whose page has its own, and gives the next list one', async () => {
    render(<Page><input type="search" data-smart-search aria-label="Own search"/><List name="First"/><List name="Second"/></Page>);
    expect(await screen.findByRole('searchbox',{name:'Smart Search in Second'})).toBeInTheDocument();
    expect(screen.queryByRole('searchbox',{name:'Smart Search in First'})).toBeNull();
  });
  it('says so when the page shows one page of a longer list', async () => {
    render(<Page><section><table><thead><tr><th>ID</th><th>Name</th></tr></thead><tbody>{people.map(row=><tr key={row[0]}><td>{row[0]}</td><td>{row[1]}</td></tr>)}</tbody></table><button>Previous</button><button>Next</button></section></Page>);
    const box=await screen.findByRole('searchbox');
    expect(box).toHaveAttribute('placeholder','Smart Search on this page…');
    type(box,'vijay');
    await waitFor(()=>expect(shown()).toHaveLength(2));
    expect(screen.getByText('This page of the list only')).toBeInTheDocument();
  });
  it('leaves no page with a matching of its own', () => {
    const files=import.meta.glob('../**/*.tsx',{query:'?raw',import:'default',eager:true}) as Record<string,string>;
    const own=Object.entries(files).filter(([name,source])=>!name.includes('.test.')&&/\.join\(' '\)\.toLowerCase\(\)\.includes\(|\.some\(v(alue)?=>[^)]*toLowerCase\(\)\.includes\(/.test(source)).map(([name])=>name);
    expect(own).toEqual([]);
  });
});

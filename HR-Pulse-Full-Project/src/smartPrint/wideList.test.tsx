// Owner, 21 Dec 2026: Employee Master's 31 columns printed tiny, IDs over two lines; "yes, please go ahead and build it",
// then "fix this issue in the complete HR portal, each and every page, tab, sub-tab".
import {afterEach,beforeEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useRef,type ReactNode} from 'react';
import {buildReport,columnParts,defaultSettings,layoutReport,normalizeSettings,repeatedColumns,reportPdfFile,type SpSettings} from './smartPrintModel';
import SmartPrintEverywhere from './SmartPrintEverywhere';
import TableSmartPrint from './TableSmartPrint';
import {clearSearches} from './smartPrintStore';

const labels=['Employee ID','A-Form No','Name',...Array.from({length:28},(_,index)=>`Detail number ${index+1}`)];
const columns=labels.map((label,index)=>({key:`c${index}`,label}));
const rows=Array.from({length:120},(_,line)=>Object.fromEntries(columns.map((column,index)=>[column.key,index===0?`CMLL${10000+line}`:index===2?`SAMPLE PERSON ${line}`:`98765${10000+line}`])));
const report=(more: Partial<SpSettings>={},only=columns)=>buildReport({title:'Employee Master',columns:only,rows,settings:{...defaultSettings(only),...more}});
const inner=400*72/25.4;
beforeEach(()=>{localStorage.clear();clearSearches();});
afterEach(cleanup);

it('a list too wide to read goes over pages side by side: no ID breaks, the same lines, number, ID and name on each',()=>{
  const wide=report(),laid=layoutReport(wide),parts=columnParts(wide,inner);
  expect(laid.across).toBeGreaterThan(1);expect(laid.pages.length%laid.across).toBe(0);
  // Every column once, Sr. No., ID and Name on each page.
  for(const part of parts)expect(part.slice(0,3)).toEqual([0,1,3]);
  expect(parts.flatMap(part=>part.slice(3)).sort((a,b)=>a-b)).toEqual(wide.columns.map((_,index)=>index).filter(index=>![0,1,3].includes(index)));
  const texts=(page: number)=>laid.pages[page].filter(item=>item.t==='text');
  const ids=(page: number)=>texts(page).filter(item=>/^CMLL\d{5}$/.test(item.text)).map(item=>`${item.text} ${item.y.toFixed(1)}`);
  expect(ids(0).length).toBeGreaterThan(10);
  for(let page=0;page<laid.pages.length;page+=laid.across)for(let next=1;next<laid.across;next++)expect(ids(page+next)).toEqual(ids(page));
  expect(texts(0).filter(item=>/^98765\d{5}$/.test(item.text))[0].size).toBeGreaterThanOrEqual(8.5);
  expect(texts(1).some(item=>item.text===`Columns 2 of ${laid.across} · Page 2 of ${laid.pages.length}`)).toBe(true);
});
it('a list that fits stays on one page across, and "All on one page" keeps every column together',()=>{
  expect(layoutReport(report({},columns.slice(0,9))).across).toBe(1);
  expect(layoutReport(report({wide:'one'})).across).toBe(1);
  expect(normalizeSettings({wide:'one'},columns).wide).toBe('one');expect('wide' in normalizeSettings({},columns)).toBe(false);
});
it('finds the ID and the name, else keeps the first column',()=>{
  expect(repeatedColumns(['Sr. No.','Employee ID','A-Form No','Name','Site'])).toEqual([0,1,3]);
  expect(repeatedColumns(['Sr. No.','Site','Month'])).toEqual([0,1]);
  expect(repeatedColumns(['Date','Employee Name','Emp. Code'])).toEqual([1,2]);
});
it('the signature page and the packed PDF hold every page',async()=>{
  const signed=report({head:{sign:'Prepared by, Approved by'}}),laid=layoutReport(signed),pdf=await reportPdfFile(signed);
  expect(pdf.pages).toBe(laid.pages.length);expect(laid.pages.flat().filter(item=>item.t==='text'&&item.text==='Approved by')).toHaveLength(1);
});
it('Smart Print offers the choice only for a wide list',async()=>{
  const {unmount}=render(<TableSmartPrint title="Employee Master" columns={columns} rows={rows} onClose={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'All on one page'}));
  await waitFor(()=>expect(screen.queryByText(/pages side by side$/)).toBeNull());
  fireEvent.click(screen.getByRole('button',{name:'Side by side pages'}));
  await waitFor(()=>expect(screen.getByText(/pages side by side$/)).toBeInTheDocument());
  unmount();
  render(<TableSmartPrint title="Short" columns={columns.slice(0,4)} rows={rows} onClose={()=>{}}/>);
  expect(screen.queryByRole('group',{name:'Wide list'})).toBeNull();
});

function Page({children}: {children: ReactNode}){const root=useRef<HTMLDivElement>(null);return <div ref={root}><SmartPrintEverywhere root={root} pageName="Dashboard"/>{children}</div>;}
const Table=()=><table><thead><tr><th>Name</th><th>Site</th></tr></thead><tbody><tr><td>ANIL</td><td>Sasti OB</td></tr><tr><td>SUNIL</td><td>Majri OB</td></tr></tbody></table>;
it('a pop-up that holds a list gets the buttons; a pop-up that asks something does not',async()=>{
  render(<Page><div role="dialog" aria-label="A form"><h2>Form</h2><Table/></div><div role="dialog" aria-label="A list" data-smart-print="on"><h2>Behind the figure</h2><Table/></div></Page>);
  expect(await screen.findByRole('toolbar',{name:'Behind the figure actions'})).toBeInTheDocument();
  expect(screen.queryByRole('toolbar',{name:'Form actions'})).toBeNull();
});
it('lines joined by one cell stay together in a search',async()=>{
  render(<Page><section><h2>Roster</h2><table><thead><tr><th>Source</th><th>Name</th><th>01</th></tr></thead><tbody>
    <tr><td>Trip Card</td><td rowSpan={2}>ANIL</td><td>P</td></tr><tr><td>Bio Matric</td><td>A</td></tr>
    <tr><td>Trip Card</td><td rowSpan={2}>SUNIL</td><td>P</td></tr><tr><td>Bio Matric</td><td>MP</td></tr></tbody></table></section></Page>);
  fireEvent.change(await screen.findByRole('searchbox'),{target:{value:'mp'}});
  const shown=()=>[...document.querySelectorAll('tbody tr')].map(row=>(row as HTMLElement).style.display!=='none');
  await waitFor(()=>expect(shown()).toEqual([false,false,true,true]));
});

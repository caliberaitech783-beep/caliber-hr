// Owner, 22 Dec 2026: "make the column filter work on all pages of employee master".
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {useRef} from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import SmartPrintEverywhere from './smartPrint/SmartPrintEverywhere';

const every=[
  {id:'e1',name:'Aadika Yadav',employeeId:'CMLL1',status:'ACTIVE',site:'Sasti OB'},
  {id:'e2',name:'Bharat Singh',employeeId:'CMLL2',status:'LEFT',site:'Sasti OB'},
  {id:'e3',name:'Chandan Kumar',employeeId:'CMLL3',status:'ACTIVE',site:'Majri OB'},
  {id:'e4',name:'Deepak Verma',employeeId:'CMLL4',status:'ACTIVE',site:'Majri OB'},
];
function Page() {
  const root=useRef<HTMLDivElement>(null);
  return <div ref={root} className="content"><SmartPrintEverywhere root={root} pageName="Employee Master"/><EmployeeMasterRegister grant={'a'.repeat(43)}/></div>;
}
const names=()=>[...document.querySelectorAll('table.em-table tbody tr')].map(row=>row.querySelector('b')?.textContent);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

it('offers the values of every page and shows the lines found on every page', async () => {
  const asked: string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url: string)=>{
    const params=new URL(url).searchParams;asked.push(params.toString());
    if(params.get('export')==='1')return Response.json({complete:true,rows:every,sourceColumns:[]});
    const page=Number(params.get('page')||1);
    return Response.json({rows:every.slice((page-1)*2,page*2),total:4,pageSize:2,sites:[],canImport:false});
  }));
  render(<Page/>);
  await screen.findByText('Aadika Yadav');
  expect(names()).toEqual(['Aadika Yadav','Bharat Singh']);
  fireEvent.click(await screen.findByRole('button',{name:'Filter STATUS'}));
  const panel=await screen.findByRole('dialog',{name:'Filter STATUS'});
  // ACTIVE is on three lines, two of them on the second page.
  await waitFor(()=>expect(within(panel).getAllByRole('option').map(option=>option.textContent)).toEqual(['ACTIVE3','LEFT1']));
  expect(within(panel).getByRole('status')).toHaveTextContent('4 of 4 lines shown · every page of the list');
  fireEvent.click(within(panel).getByRole('option',{name:/ACTIVE/}));
  await waitFor(()=>expect(names()).toEqual(['Aadika Yadav','Chandan Kumar']));
  expect(screen.getByText('3 employee entries · All sites')).toBeInTheDocument();
  expect(screen.getByRole('status',{name:'Column filters'})).toHaveTextContent('Status is one of ACTIVE · 3 found');
  expect(await screen.findByRole('button',{name:'Filter STATUS'})).toHaveAttribute('aria-pressed','true');
  // The pages are cut here: the second page of what was found, with no other read of the server.
  const reads=asked.length;
  fireEvent.click(screen.getByRole('button',{name:'Next'}));
  await waitFor(()=>expect(names()).toEqual(['Deepak Verma']));
  expect(asked).toHaveLength(reads);
  expect(asked.filter(query=>query.includes('export=1'))).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:'Clear column filters'}));
  await waitFor(()=>expect(names()).toEqual(['Aadika Yadav','Bharat Singh']));
  expect(screen.queryByRole('status',{name:'Column filters'})).toBeNull();
});

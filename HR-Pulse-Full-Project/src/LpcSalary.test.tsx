import {render,screen,fireEvent,within} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import LpcSalary from './LpcSalary';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
const line=(extra:object)=>({number:'101',code:'CMLL101',name:'Ramesh Yadav',designation:'Fitter',scheme:'Non-HPC',skill:'C',rateFrom:'HPC rate of category C',
  monthDays:30,paidDays:30,gross:30000,net:26400,rate:1409,unitDays:21.29,lpcDays:21,basic:29589,incentive:411,pfWage:29589,pfFixed:true,epf:3000,slipPf:1800,problems:[],
  heads:[{sn:1,head:'TOTAL DAYS',value:30},{sn:2,head:'LPC DAYS',value:21},{sn:3,head:'A-BASIC',value:29589},{sn:4,head:'B-OTHER ALLOWANCE',value:411},{sn:5,head:'PF (payslip)',value:1800}],...extra});
const hpc={number:'102',code:'CMLL102',name:'Suresh Kumar',designation:'Driver',scheme:'HPC',skill:'C',monthDays:30,paidDays:30,basicDays:26,extraDays:4,slipBasic:42270,
  basic:36634,otherAllowance:5636,otherEarnings:4500,gross:46770,net:41700,problems:[],heads:[{sn:1,head:'BASIC DAYS (max 26)',value:26},{sn:2,head:'OTHER ALLOWANCE',value:5636}]};

it('shows the Non-HPC and HPC LPC of the finalized payslips apart, and the LPC sheet',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>{
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
    if(path.startsWith('lpc-salary?site=s1&month='))return {site:'Majri OC',month:'2026-11',hpc:[hpc],nonHpc:[line({})],others:{notSet:1,open:2},
      rates:{from:'2026-10-01',rates:{A:1341,B:1375,C:1409,D:1443}},lpcDaysMax:26};
    throw new Error('unexpected '+path);
  });
  render(<LpcSalary grant="g"/>);
  fireEvent.click(await screen.findByRole('tab',{name:'Non-HPC LPC (1)'}));
  const row=(await screen.findByRole('button',{name:'CMLL101'})).closest('tr')!;
  const cells=[...row.querySelectorAll('td')].map(td=>td.textContent);
  for(const text of ['₹30,000','21.29','21','₹29,589','₹411','₹3,000 *','₹1,800','₹26,400'])expect(cells).toContain(text);
  const headings=screen.getAllByRole('columnheader').map(th=>th.textContent??'');
  for(const name of ['A-Basic','B-Other allowance','EPF on A-Basic','PF (payslip)'])expect(headings.some(h=>h.startsWith(name))).toBe(true);
  expect(screen.queryByText(/Performance incentive/i)).not.toBeInTheDocument();
  expect(screen.getByText(/1 Non-HPC · 1 HPC · Majri OC · November 2026 · 2 not finalized yet · 1 with no salary type/)).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'CMLL102'})).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'HPC LPC (1)'}));
  const hpcRow=screen.getByRole('button',{name:'CMLL102'}).closest('tr')!;
  const hpcCells=[...hpcRow.querySelectorAll('td')].map(td=>td.textContent);
  expect(hpcCells).toEqual(['CMLL102','Suresh Kumar','Driver','C','30','26','4','₹42,270','₹36,634','₹5,636','₹4,500','₹46,770','₹41,700']);
  fireEvent.click(screen.getByRole('button',{name:'CMLL102'}));
  const hpcSheet=screen.getByRole('dialog',{name:/Suresh Kumar/});
  expect(within(hpcSheet).getByText('₹5,636')).toBeInTheDocument();
  expect(within(hpcSheet).getByText('26')).toBeInTheDocument();
  fireEvent.click(within(hpcSheet).getByRole('button',{name:'Close'}));
  expect(screen.queryByRole('button',{name:'CMLL101'})).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'Non-HPC LPC (1)'}));
  fireEvent.click(screen.getByRole('button',{name:'CMLL101'}));
  const sheet=screen.getByRole('dialog',{name:/Ramesh Yadav/});
  expect(within(sheet).getByText('B-OTHER ALLOWANCE')).toBeInTheDocument();
  expect(within(sheet).getByText('₹1,800')).toBeInTheDocument();
  expect(within(sheet).getByText('₹29,589')).toBeInTheDocument();
  fireEvent.click(within(sheet).getByRole('button',{name:'Close'}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'Wage rates'}));
  expect(screen.getByText('C · Skilled')).toBeInTheDocument();
});

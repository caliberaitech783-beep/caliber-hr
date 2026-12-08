import {render,screen,fireEvent,within} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import LpcSalary from './LpcSalary';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
const made={earnedOtherIncome:0,otherIncome:0,arrear:0,esic:0,pt:200,mess:0,tds:0,salaryAdvance:0,loanAdvance:0,otherDeduction:0,exGratia:0,problems:[]};
// Non-HPC: the sheet's EPF ₹1,800 is overwritten by the EPF on A-Basic ₹3,000; the server's total deductions and net follow it.
const fix={number:'101',code:'CMPL101',name:'Ramesh Yadav',designation:'Fitter',schemeLabel:'Non-HPC',skill:'C',rateFrom:'HPC rate of category C',monthDays:30,paidDays:30,fixedSalary:30000,
  earning:30000,rate:1409,unitDays:21.29,lpcDays:21,basic:29589,otherAllowance:411,pfFixed:true,epf:3000,gross:30000,...made,sheetEpf:1800,deductions:3200,net:26800,toPay:26800,
  sheetDeductions:2000,sheetNet:28000,sheetToPay:28000,otDays:0,phWorkedDays:1,totalDays:31,exGratia:1000};
fix.toPay=27800;
const hpc={number:'201',code:'CMPL201',name:'Suresh Kumar',designation:'Dumper Operator',schemeLabel:'HPC',skill:'C',monthDays:30,paidDays:30,earning:42270,rate:1409,basicDays:26,extraDays:4,
  basic:36634,otherAllowance:5636,gross:42270,epf:3000,sheetEpf:3000,deductions:3200,net:39070,toPay:39070,...made,totalDays:30,phPaidDays:1};
const DEDUCTION_HEADS=['EPF','ESIC','Professional Tax','Food (mess)','TDS (new regime)','Salary advance','Loan advance','Other deduction','Total deductions'];

it('one click generates the Non-HPC and HPC LPC salary from the saved Pulse-II sheet, with the conversion slips',async()=>{
  const asked:string[]=[];
  vi.mocked(api).mockImplementation(async(_grant,path)=>{
    asked.push(path);
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
    if(path.includes('convert=FIX'))return {site:'Majri OC',misSite:'Majri OB',month:'2026-11',scheme:'FIX',schemeLabel:'Non-HPC',run:{calcNo:'SC-0010',stage:'With RHR for review'},people:[fix],phRuleMissing:1};
    if(path.includes('convert=HPC'))return {site:'Majri OC',misSite:'Majri OB',month:'2026-11',scheme:'HPC',schemeLabel:'HPC',run:{calcNo:'SC-0009',stage:'With RHR for review'},people:[hpc]};
    if(path.startsWith('lpc-salary?site=s1&month='))return {site:'Majri OC',month:'2026-11',hpc:[],nonHpc:[],others:{notSet:0,open:0},rates:{from:'2026-10-01',rates:{C:1409}},lpcDaysMax:26};
    throw new Error('unexpected '+path);
  });
  render(<LpcSalary grant="g"/>);
  expect(await screen.findByRole('tab',{name:'Convert Non-HPC → LPC',selected:true})).toBeInTheDocument();
  const go=await screen.findByRole('button',{name:'Generate Non-HPC LPC salary'});
  await vi.waitFor(()=>expect(go).not.toBeDisabled());
  expect(asked.some(p=>p.includes('convert='))).toBe(false);
  fireEvent.click(go);
  const row=(await screen.findByRole('button',{name:'CMPL101'})).closest('tr')!;
  const headings=[...row.closest('table')!.querySelectorAll('thead th')].map(th=>th.textContent??'');
  expect(headings.slice(-16,-7).map(h=>DEDUCTION_HEADS.find(d=>h.startsWith(d)))).toEqual(DEDUCTION_HEADS);
  expect(headings.some(h=>/EPF \(sheet\)|EPF on A-Basic/.test(h))).toBe(false);
  expect([...row.querySelectorAll('td')].map(td=>td.textContent)).toEqual(['CMPL101','Ramesh Yadav','Fitter','C','₹1,409','30','₹30,000','21.29','21','₹29,589','₹411','—','₹30,000',
    '₹3,000 *','—','₹200','—','—','—','—','—','₹3,200','₹26,800','—','1','—','31','₹1,000','₹27,800']);
  expect(screen.getByText(/saved in Pulse-II before a PH not worked but paid \(PH-P\) moved from the salary to ex-gratia/)).toHaveTextContent(/Re-run salary \(OTP\) in Pulse-II/);
  expect(headings).toContain('PH not worked (ex-gratia days)');
  expect(screen.getByText(/SC-0010/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'CMPL101'}));
  const slip=screen.getByRole('dialog',{name:/Conversion slip of Ramesh Yadav/});
  expect(within(slip).getByText('LPC conversion slip · Non-HPC')).toBeInTheDocument();
  expect(within(slip).getByText('21 days')).toBeInTheDocument();
  expect(within(slip).getByText(/= Gross ₹30,000 ✓/)).toBeInTheDocument();
  expect(within(slip).getByText('on A-Basic · salary sheet ₹1,800')).toBeInTheDocument();
  for(const head of ['OT days','PH worked (ex-gratia days)','PH not worked (ex-gratia days)','Total days','Ex-gratia','Total pay'])expect(within(slip).getByText(head)).toBeInTheDocument();
  expect(within(slip).getByText('₹27,800')).toBeInTheDocument();
  expect(within(slip).getAllByText(/salary sheet ₹28,000/).length).toBe(2);
  fireEvent.click(within(slip).getByRole('button',{name:'Close'}));

  fireEvent.click(screen.getByRole('tab',{name:'Convert HPC → LPC'}));
  fireEvent.click(screen.getByRole('button',{name:'Generate HPC LPC salary'}));
  const hpcRow=(await screen.findByRole('button',{name:'CMPL201'})).closest('tr')!;
  expect([...hpcRow.querySelectorAll('td')].map(td=>td.textContent)).toEqual(['CMPL201','Suresh Kumar','Dumper Operator','C','₹1,409','30','26','4','₹42,270','₹36,634','₹5,636','—','₹42,270',
    '₹3,000','—','₹200','—','—','—','—','—','₹3,200','₹39,070','—','—','1','30','—','₹39,070']);
  expect(screen.queryByText(/before a PH not worked but paid/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'CMPL201'}));
  const hpcSlip=screen.getByRole('dialog',{name:/Conversion slip of Suresh Kumar/});
  expect(within(hpcSlip).getByText('LPC conversion slip · HPC')).toBeInTheDocument();
  expect(within(hpcSlip).getByText('₹1,409 × 4 days')).toBeInTheDocument();
  expect(within(hpcSlip).getByText('as on the salary sheet')).toBeInTheDocument();
});

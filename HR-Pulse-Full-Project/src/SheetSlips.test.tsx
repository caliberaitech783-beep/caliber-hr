import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {SheetSlips,lastMonth} from './PayrollProcessing';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn(),downloadBlob:vi.fn()}));

it('lists everyone on the Salary Processing sheet and opens a provisional payslip', async()=>{
  const slip={month:'2026-11',days:30,paidDays:28,earnings:{basic:39452},deductions:{pf:3000,salaryAdvance:1000},gross:39452,withheld:4000,net:35452,
    employee:{name:'Imported Driver',code:'CMPL101',site:'Majri OC',designation:'Driver'},ref:'PSL/2026-11/CMPL101',sheet:{calcNo:'SC-0021',scheme:'HPC',stage:'With RHR for review',approved:false}};
  const query=vi.mocked(api);
  query.mockImplementation(async(_grant,path)=>path==='payroll?sites=1'?[{id:'s1',name:'Majri OC'}]
    :{site:'Majri OC',month:'2026-11',sheets:[{scheme:'HPC',calcNo:'SC-0021',stage:'With RHR for review',approved:false}],people:[{number:'101',hasPan:false,slip}]});
  render(<SheetSlips grant="grant"/>);
  await screen.findByRole('option',{name:'Majri OC'});
  fireEvent.click(screen.getByRole('button',{name:'Show payslips'}));
  expect(await screen.findByText('Imported Driver')).toBeInTheDocument();
  expect(query).toHaveBeenCalledWith('grant','payroll?sheet=slips&site=s1&month='+lastMonth());
  const scrolled=vi.fn();
  Element.prototype.scrollIntoView=scrolled;
  fireEvent.click(screen.getByRole('button',{name:'View'}));
  // The payslip opens above the list and the page goes to it.
  expect(screen.getByRole('button',{name:'Close'}).compareDocumentPosition(document.querySelector('[data-smart-print-list="sheet-payslips"]')!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(scrolled).toHaveBeenCalled();
  expect(screen.getByText(/Provisional: the salary sheet is not approved/)).toBeInTheDocument();
  expect(screen.getByText('Salary advance')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Download PDF (locked by PAN)'})).toBeDisabled();
});

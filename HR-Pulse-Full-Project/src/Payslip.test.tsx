import {render,screen,within} from '@testing-library/react';
import {it,expect} from 'vitest';
import Payslip,{qrText,rupeesInWords,type PayslipData} from './Payslip';

const day=(n:number)=>'2026-11-'+String(n).padStart(2,'0');
const code=(n:number)=>[1,8,15,22,29].includes(n)?'WO':[11,19].includes(n)?'A':n===30?'':'P';
const slip:PayslipData={month:'2026-11',days:30,paidDays:28,hours:12,
  employee:{name:'Sample Employee',code:'CMLL00000',site:'Majri OC',designation:'Dumper Operator',department:'Operations'},
  rates:{basic:15000,hra:6000,fixedAllowance:3000},
  earnings:{basic:14000,hra:5600,fixedAllowance:2800,allowance:500,overtime:1200,bonus:0,incentive:0},
  deductions:{deduction:0,pf:1680,esic:0,pt:200,tds:0},gross:24100,withheld:1880,net:22220,
  attendance:{days:Array.from({length:30},(_,i)=>({date:day(i+1),code:code(i+1)})),paidDays:27,locked:29,
    counts:{present:22,half:0,leave:0,od:0,ph:0,wo:5,absent:2,check:0,notLocked:1}}};

it('shows the payslip with the day-wise attendance strip from the Final Report',()=>{
  render(<Payslip slip={slip}/>);
  const days=within(screen.getByRole('list',{name:'Day-wise attendance'})).getAllByRole('listitem');
  expect(days).toHaveLength(30);
  expect(days[0]).toHaveTextContent('1WO');
  expect(days[10]).toHaveTextContent('11A');
  expect(days[10]).toHaveClass('a');
  expect(days[29]).toHaveClass('none');
  expect(screen.getByText('P present 22')).toBeInTheDocument();
  expect(screen.getByText('A absent 2')).toBeInTheDocument();
  expect(screen.getByText('Absent on 11, 19 November 2026.')).toBeInTheDocument();
  expect(screen.getByText(/1 day was not locked/)).toBeInTheDocument();
  expect(screen.getByText('₹22,220.00')).toBeInTheDocument();
  expect(screen.getByText('Rupees twenty-two thousand two hundred twenty only')).toBeInTheDocument();
  expect(screen.getByText('Dumper Operator')).toBeInTheDocument();
  expect(screen.getByText('15,000')).toBeInTheDocument();
});

it('shows UAN, masked PAN and bank, employer cost and year to date, with the Caliber logo',()=>{
  render(<Payslip slip={{...slip,
    statutory:{uan:'101234567845',pfNo:'MH/NAG/0012345/123',esicNo:'',pan:'ABCPX****K',bank:'SBI',account:'XXXX4521',ifsc:'SBIN0001234',joiningDate:'2022-03-12'},
    employer:{pf:1680,esic:0,gratuity:673.4,ctc:26453.4},
    ytd:{from:'2026-04',to:'2026-11',months:8,gross:192800,net:177760,pf:13440,esic:0,pt:1600,tds:0}}}/>);
  expect(screen.getByAltText('Caliber')).toHaveAttribute('src',expect.stringContaining('employee-letter-logo-word.png'));
  expect(screen.getByText('101234567845')).toBeInTheDocument();
  expect(screen.getByText('ABCPX****K')).toBeInTheDocument();
  expect(screen.getByText('SBI · XXXX4521')).toBeInTheDocument();
  expect(screen.getByText('12-03-2022')).toBeInTheDocument();
  expect(screen.getByText('ESIC No. not recorded')).toBeInTheDocument();
  expect(screen.getByText('Monthly CTC').nextSibling).toHaveTextContent('26,453.40');
  expect(screen.queryByText('Employer ESIC 3.25%')).toBeNull();
  expect(screen.getByText('Year to date · Apr 2026 – Nov 2026')).toBeInTheDocument();
  expect(screen.getByText('1,92,800.00')).toBeInTheDocument();
  expect(screen.getByText('8 finalized months of the financial year.')).toBeInTheDocument();
});

it('prints a verification QR with the reference and code, and none on a slip issued without a code',()=>{
  const coded={...slip,ref:'PSL/2026-11/CMLL00000',verifyCode:'7KQ2M9XD4P'};
  const {unmount}=render(<Payslip slip={coded}/>);
  const qr=screen.getByRole('img',{name:'Verification QR for PSL/2026-11/CMLL00000'});
  expect(qr.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
  expect(screen.getByText('7KQ2M-9XD4P')).toBeInTheDocument();
  expect(qrText(coded)).toBe('Caliber Mining & Logistics Ltd. payslip\nRef PSL/2026-11/CMLL00000\nCMLL00000 · Sample Employee\nNovember 2026 · Net pay ₹22,220.00\nCode 7KQ2M-9XD4P\nVerify: Caliber HR › Payroll › Verify a payslip');
  unmount();
  render(<Payslip slip={slip}/>);
  expect(screen.queryByRole('img',{name:/Verification QR/})).toBeNull();
});

it('OT is not calculated for now: an Overtime line of 0 and OT hours of 0 are not shown; a slip that paid OT keeps them',()=>{
  const {unmount}=render(<Payslip slip={{...slip,hours:0,earnings:{...slip.earnings,overtime:0},gross:22900,net:21020}}/>);
  expect(screen.queryByRole('cell',{name:'Overtime'})).toBeNull();
  expect(screen.queryByText('OT hours')).toBeNull();
  unmount();
  render(<Payslip slip={slip}/>);
  expect(screen.getByRole('cell',{name:'Overtime'})).toBeInTheDocument();
  expect(screen.getByText('OT hours')).toBeInTheDocument();
});
it('a payslip issued before attendance was kept shows no strip',()=>{
  render(<Payslip slip={{...slip,attendance:undefined}}/>);
  expect(screen.queryByRole('list',{name:'Day-wise attendance'})).toBeNull();
  expect(screen.getByText('₹22,220.00')).toBeInTheDocument();
});

it('writes rupees in Indian words',()=>{
  expect(rupeesInWords(0)).toBe('Rupees zero only');
  expect(rupeesInWords(105)).toBe('Rupees one hundred five only');
  expect(rupeesInWords(1234567.5)).toBe('Rupees twelve lakh thirty-four thousand five hundred sixty-seven and fifty paise only');
  expect(rupeesInWords(10000000)).toBe('Rupees one crore only');
});

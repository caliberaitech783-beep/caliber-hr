import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import PayrollProcessing,{SendSlips,VerifySlip} from './PayrollProcessing';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn(),downloadBlob:vi.fn()}));
it('opens every payroll workflow; OT is not calculated for now, so there is no Overtime tab', async()=>{
  const query=vi.mocked(api);
  query.mockImplementation(async(_grant,path,method)=>{
    if(path==='payroll') return [{id:'e1',name:'Employee One',code:'E01'}];
    if(method==='POST') return {ok:true};
    return {history:[{month:'2020-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:4,slip:null,settlement:null,exitMonth:null,
      preview:{days:30,paidDays:30,earnings:{basic:30000,overtime:0},deductions:{},gross:30000,withheld:0,net:30000}};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByRole('heading',{name:'Salary structure'});
  for(const name of ['Monthly payroll processing','Salary revision','Allowances & deductions','Bonus & incentives','Payslip generation','PF / ESIC / PT / TDS','Full & final settlement']){
    fireEvent.click(screen.getByRole('button',{name}));
    expect(screen.getByRole('heading',{name})).toBeInTheDocument();
  }
  expect(screen.queryByRole('button',{name:'Overtime calculations'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Allowances & deductions'}));
  fireEvent.change(screen.getByLabelText('Additional allowance (₹)'),{target:{value:'250'}});
  fireEvent.click(screen.getByRole('button',{name:'Save allowances & deductions'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('grant',expect.stringContaining('employee=e1&month='),'POST',expect.objectContaining({
    action:'adjustments',structureMonth:'2020-01',version:4,allowance:250
  })));
  await screen.findByText('Saved.');
});

it('verifies a payslip by the reference and code beside its QR',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockResolvedValueOnce({valid:true,ref:'PSL/2026-11/CMLL00000',name:'Sample Employee',code:'CMLL00000',month:'2026-11',paidDays:28,gross:24100,net:22220})
    .mockResolvedValueOnce({valid:false});
  render(<VerifySlip grant="grant"/>);
  fireEvent.change(screen.getByLabelText('Payslip reference'),{target:{value:' PSL/2026-11/CMLL00000 '}});
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'7KQ2M-9XD4P'}});
  fireEvent.click(screen.getByRole('button',{name:'Verify'}));
  expect(await screen.findByText(/Genuine: PSL\/2026-11\/CMLL00000, Sample Employee \(CMLL00000\), November 2026, paid days 28/)).toBeInTheDocument();
  expect(query).toHaveBeenCalledWith('grant','payroll?verify=PSL%2F2026-11%2FCMLL00000&code=7KQ2M-9XD4P');
  fireEvent.click(screen.getByRole('button',{name:'Verify'}));
  expect(await screen.findByText(/Not genuine/)).toBeInTheDocument();
});

it('shows whether the digital signature matches',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockResolvedValueOnce({valid:true,ref:'PSL/2026-11/CMLL00000',name:'Sample Employee',code:'CMLL00000',month:'2026-11',paidDays:28,gross:24100,net:22220,signature:'changed'});
  render(<VerifySlip grant="grant"/>);
  fireEvent.change(screen.getByLabelText('Payslip reference'),{target:{value:'PSL/2026-11/CMLL00000'}});
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'7KQ2M9XD4P'}});
  fireEvent.click(screen.getByRole('button',{name:'Verify'}));
  expect(await screen.findByText(/digital signature does not match/)).toBeInTheDocument();
});

it('sends a site\'s payslips to Site HR after confirming, and names those without a PAN',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockImplementation(async(_grant,path,method)=>{
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'},{id:'s2',name:'Sasti OB'}];
    if(method==='POST')return {site:'Sasti OB',month:'2026-11',sent:11,parts:2,to:['sitehr1'],noPan:['CMLL3 Person 3']};
    throw new Error(path);
  });
  vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<SendSlips grant="grant" month="2026-11"/>);
  const site=await screen.findByLabelText('Site');
  await waitFor(()=>expect(site).toHaveValue('s1'));
  fireEvent.change(site,{target:{value:'s2'}});
  fireEvent.click(screen.getByRole('button',{name:'Send to Site HR'}));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Sasti OB for November 2026'));
  expect(await screen.findByText(/Queued 11 payslips of Sasti OB in 2 Telegram messages to sitehr1\. Not sent, no valid PAN \(1\): CMLL3 Person 3/)).toBeInTheDocument();
  expect(query).toHaveBeenCalledWith('grant','payroll','POST',{action:'sendSlips',site:'s2',month:'2026-11'});
});


it('shows the month\'s paid training in the payroll preview and on the payslip',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  const training={amount:2500,days:5,lines:[{id:'t1',type:'New vehicle / equipment',from:'2026-11-25',to:'2026-11-29',days:5,rate:500,amount:2500}]};
  const preview={days:30,paidDays:30,earnings:{basic:30000,paidTraining:2500},deductions:{},gross:32500,withheld:0,net:32500};
  query.mockImplementation(async(_grant,path)=>{
    if(path==='payroll') return [{id:'e1',name:'Driver One',code:'CMLL812'}];
    return {history:[{month:'2020-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:1,slip:null,settlement:null,exitMonth:null,preview,paidTraining:training};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByRole('heading',{name:'Salary structure'});
  fireEvent.click(screen.getByRole('button',{name:'Monthly payroll processing'}));
  const hint=await screen.findByRole('region',{name:'Paid training this month'});
  expect(hint).toHaveTextContent('Paid training this month: ₹2,500.00 for 5 days, added to earnings.');
  expect(hint).toHaveTextContent('New vehicle / equipment25-11-202629-11-20265₹500.00₹2,500.00');
  expect(screen.getByRole('rowheader',{name:'Paid training'}).nextSibling).toHaveTextContent('₹2,500.00');
});

it('prints paid training as an earning with its days on the payslip',async()=>{
  const {default:Payslip}=await import('./Payslip');
  render(<Payslip slip={{paidDays:30,days:30,earnings:{basic:30000,paidTraining:2500},deductions:{pf:1800},gross:32500,withheld:1800,net:30700,month:'2026-11',
    employee:{name:'Driver One',code:'CMLL812'},rates:{basic:30000},paidTraining:{amount:2500,days:5,lines:[]}}}/>);
  const row=screen.getByText('Paid training').closest('tr')!;
  expect(row).toHaveTextContent('Paid training5 d');
});

// Owner, 2 Dec 2026: "add mess deduction to HR Pulse payroll processing too".
it('shows the food (mess) deduction from the Mess Master in the preview and on the payslip',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  const preview={days:30,paidDays:30,earnings:{basic:30000},deductions:{mess:6150},gross:30000,withheld:6150,net:23850};
  query.mockImplementation(async(_grant,path)=>{
    if(path==='payroll') return [{id:'e1',name:'Driver One',code:'CMLL812'}];
    return {history:[{month:'2020-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:1,slip:null,settlement:null,exitMonth:null,preview,
      mess:{messUnit:'day',messAmount:205,messRule:'Majri OB · Camp · HPC'}};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByRole('heading',{name:'Salary structure'});
  fireEvent.click(screen.getByRole('button',{name:'Monthly payroll processing'}));
  expect(await screen.findByText(/Food \(mess\) from the Mess Master: ₹205\.00 per paid day \(Majri OB · Camp · HPC\)\./)).toBeInTheDocument();
  expect(screen.getByRole('rowheader',{name:'Food (mess)'}).nextSibling).toHaveTextContent('₹6,150.00');
  const {default:Payslip}=await import('./Payslip');
  render(<Payslip slip={{paidDays:30,days:30,earnings:{basic:30000},deductions:{mess:6150},gross:30000,withheld:6150,net:23850,month:'2026-11',employee:{name:'Driver One',code:'CMLL812'}}}/>);
  expect(screen.getAllByText('Food (mess)').some(cell=>cell.closest('tr')?.textContent?.includes('6,150'))).toBe(true);
});

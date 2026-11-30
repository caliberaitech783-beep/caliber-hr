import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import PayrollProcessing,{SendSlips,VerifySlip} from './PayrollProcessing';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn(),downloadBlob:vi.fn()}));
it('opens all nine payroll workflows and saves overtime against the selected employee and period', async()=>{
  const query=vi.mocked(api);
  query.mockImplementation(async(_grant,path,method)=>{
    if(path==='payroll') return [{id:'e1',name:'Employee One',code:'E01'}];
    if(method==='POST') return {ok:true};
    return {history:[{month:'2020-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:4,slip:null,settlement:null,exitMonth:null,
      preview:{days:30,paidDays:30,earnings:{basic:30000,overtime:0},deductions:{},gross:30000,withheld:0,net:30000}};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByRole('heading',{name:'Salary structure'});
  for(const name of ['Monthly payroll processing','Salary revision','Allowances & deductions','Bonus & incentives','Payslip generation','PF / ESIC / PT / TDS','Full & final settlement','Overtime calculations']){
    fireEvent.click(screen.getByRole('button',{name}));
    expect(screen.getByRole('heading',{name})).toBeInTheDocument();
  }
  fireEvent.change(screen.getByLabelText('Overtime hours'),{target:{value:'2.5'}});
  fireEvent.change(screen.getByLabelText('Overtime rate per hour (₹)'),{target:{value:'150'}});
  fireEvent.click(screen.getByRole('button',{name:'Save overtime calculations'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('grant',expect.stringContaining('employee=e1&month='),'POST',{
    action:'overtime',structureMonth:'2020-01',version:4,hours:2.5,hourlyRate:150
  }));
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


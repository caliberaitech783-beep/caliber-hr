import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import PayrollProcessing from './PayrollProcessing';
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


it('the one-employee payslip shows designation and bank details on screen, in print and in the .txt', async()=>{
  const {downloadBlob}=await import('./api');
  const query=vi.mocked(api);
  const slip={paidDays:26,days:30,earnings:{basic:26000},deductions:{pf:1800},gross:26000,withheld:1800,net:24200,month:'2026-11',structureMonth:'2026-01',
    employee:{name:'Employee One',code:'E01',designation:'Shift Incharge',bank:{name:'State Bank of India',accountNo:'XXXXXXX6789',ifsc:'SBIN0001234',branch:'Chandrapur'}}};
  query.mockImplementation(async(_grant,path)=>path==='payroll'?[{id:'e1',name:'Employee One',code:'E01'}]
    :{history:[{month:'2026-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:2,slip,settlement:null,exitMonth:null,preview:slip});
  render(<PayrollProcessing grant="grant"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Payslip generation'}));
  const details=await screen.findAllByRole('table',{name:'Employee details'});
  expect(details).toHaveLength(2);   // the page and the print copy
  expect(details[0]).toHaveTextContent('Shift Incharge');
  expect(details[0]).toHaveTextContent('State Bank of India - Chandrapur');
  expect(details[0]).toHaveTextContent('XXXXXXX6789');
  expect(details[0]).toHaveTextContent('SBIN0001234');
  fireEvent.click(screen.getByRole('button',{name:'Download payslip (.txt)'}));
  const blob=vi.mocked(downloadBlob).mock.calls.at(-1)![1] as Blob;
  const text=await blob.text();
  expect(text).toContain('Designation: Shift Incharge');
  expect(text).toContain('Account no: XXXXXXX6789');
  expect(text).toContain('IFSC: SBIN0001234');
});

it('the one-employee payslip downloads as Excel with the columns the server built', async()=>{
  const excel=await import('./excelFiles');
  const spy=vi.spyOn(excel,'downloadExcel').mockResolvedValue(undefined);
  const query=vi.mocked(api);
  const slip={paidDays:26,days:30,earnings:{basic:26000},deductions:{pf:1800},gross:26000,withheld:1800,net:24200,month:'2026-11',structureMonth:'2026-01',employee:{name:'Employee One',code:'E01'}};
  const sheet={fileName:'Payslip-E01-2026-11.xlsx',columns:['Employee ID','Net pay'],rows:[{'Employee ID':'E01','Net pay':24200}]};
  query.mockImplementation(async(_grant,path)=>path==='payroll'?[{id:'e1',name:'Employee One',code:'E01'}]:String(path).endsWith('&excel=1')?sheet
    :{history:[{month:'2026-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:2,slip,settlement:null,exitMonth:null,preview:slip});
  render(<PayrollProcessing grant="grant"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Payslip generation'}));
  fireEvent.click(await screen.findByRole('button',{name:'Download payslip (Excel)'}));
  await waitFor(()=>expect(spy).toHaveBeenCalledWith('Payslip-E01-2026-11.xlsx',sheet.columns,sheet.rows));
  expect(query).toHaveBeenCalledWith('grant',expect.stringMatching(/^payroll\?employee=e1&month=\d{4}-\d{2}&excel=1$/));
  spy.mockRestore();
});

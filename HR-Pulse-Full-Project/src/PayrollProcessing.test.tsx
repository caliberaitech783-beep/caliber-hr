import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import PayrollProcessing,{BulkSlips,SendSlips,VerifySlip,lastMonth,phSplit} from './PayrollProcessing';
import {api,downloadBlob} from './api';

vi.mock('./api',()=>({api:vi.fn(),downloadBlob:vi.fn()}));
it('opens every payroll workflow, Overtime calculations included (OT is paid again, 6 Dec 2026)', async()=>{
  const query=vi.mocked(api);
  query.mockImplementation(async(_grant,path,method)=>{
    if(path==='payroll') return [{id:'e1',name:'Employee One',code:'E01'}];
    if(method==='POST') return {ok:true};
    return {history:[{month:'2020-01',amounts:{basic:30000,hra:0,fixedAllowance:0},reason:''}],inputs:{},version:4,slip:null,settlement:null,exitMonth:null,approvedOt:{hours:4,days:[{kind:'TRIP',day:'2026-11-04',shift:'S2',site:'Jayant OB',hours:4,computedHours:0,reason:'Breakdown recovery',approvedBy:'vinodpinjarkar'}]},
      preview:{days:30,paidDays:30,earnings:{basic:30000,overtime:0},deductions:{},gross:30000,withheld:0,net:30000}};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByRole('heading',{name:'Salary structure'});
  for(const name of ['Monthly payroll processing','Overtime calculations','Salary revision','Allowances & deductions','Bonus & incentives','Payslip generation','PF / ESIC / PT / TDS','Full & final settlement']){
    fireEvent.click(screen.getByRole('button',{name}));
    expect(await screen.findByRole('heading',{name})).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('button',{name:'Overtime calculations'}));
  expect(await screen.findByText(/OT changes approved by the RHR for this month/)).toBeInTheDocument();
  expect(screen.getByText(/Breakdown recovery \(vinodpinjarkar\)/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Allowances & deductions'}));
  fireEvent.change(screen.getByLabelText('Additional allowance (₹)'),{target:{value:'250'}});
  fireEvent.click(screen.getByRole('button',{name:'Save allowances & deductions'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('grant',expect.stringContaining('employee=e1&month='),'POST',expect.objectContaining({
    action:'adjustments',structureMonth:'2020-01',version:4,allowance:250
  })));
  await screen.findByText('Saved.');
});

it('Payslip generation has its own Payslip month, starting on last month, for one employee\'s payslip and PDF',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockImplementation(async(_grant,path)=>{
    if(path==='payroll') return [{id:'e1',name:'Employee One',code:'E01'}];
    if(path==='payroll?sites=1') return [];
    return {history:[],inputs:{},version:1,slip:null,settlement:null,exitMonth:null,preview:null};
  });
  render(<PayrollProcessing grant="grant"/>);
  await screen.findByLabelText('Payroll date');
  fireEvent.click(screen.getByRole('button',{name:'Payslip generation'}));
  expect(screen.queryByLabelText('Payroll date')).toBeNull();
  expect(screen.getByLabelText('Payslip month')).toHaveValue(lastMonth());
  await waitFor(()=>expect(query).toHaveBeenCalledWith('grant','payroll?employee=e1&month='+lastMonth()));
  fireEvent.change(screen.getByLabelText('Payslip month'),{target:{value:'2026-10'}});
  await waitFor(()=>expect(query).toHaveBeenCalledWith('grant','payroll?employee=e1&month=2026-10'));
  fireEvent.click(screen.getByRole('button',{name:'Salary structure'}));
  expect(screen.getByLabelText('Payroll date')).toBeInTheDocument();
});

it('verifies a payslip by the reference and code beside its QR',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockResolvedValueOnce({valid:true,ref:'PSL/2026-11/CMLL00000',name:'Sample Employee',code:'CMLL00000',month:'2026-11',paidDays:28,gross:24100,net:22220})
    .mockResolvedValueOnce({valid:false});
  render(<VerifySlip grant="grant"/>);
  fireEvent.change(screen.getByLabelText('Employee ID or reference'),{target:{value:' PSL/2026-11/CMLL00000 '}});
  expect(screen.getByLabelText('Month')).toBeDisabled();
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
  fireEvent.change(screen.getByLabelText('Employee ID or reference'),{target:{value:'PSL/2026-11/CMLL00000'}});
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'7KQ2M9XD4P'}});
  fireEvent.click(screen.getByRole('button',{name:'Verify'}));
  expect(await screen.findByText(/digital signature does not match/)).toBeInTheDocument();
});

it('verifies by month and Employee ID, the month starting on last month',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  query.mockResolvedValue({valid:false});
  render(<VerifySlip grant="grant"/>);
  expect(screen.getByLabelText('Month')).toHaveValue(lastMonth());
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-10'}});
  fireEvent.change(screen.getByLabelText('Employee ID or reference'),{target:{value:' cmll1234 '}});
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'7KQ2M9XD4P'}});
  fireEvent.click(screen.getByRole('button',{name:'Verify'}));
  await screen.findByText(/Not genuine/);
  expect(query).toHaveBeenCalledWith('grant','payroll?verify=PSL%2F2026-10%2FCMLL1234&code=7KQ2M9XD4P');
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
  render(<SendSlips grant="grant"/>);
  const site=await screen.findByLabelText('Site');
  await waitFor(()=>expect(site).toHaveValue('s1'));
  expect(screen.getByLabelText('Month')).toHaveValue(lastMonth());
  fireEvent.change(site,{target:{value:'s2'}});
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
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

it('generates a site\'s payslips in pages, lists who was not generated, downloads the ZIP and prints all',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  const posted:unknown[]=[];
  query.mockImplementation(async(_grant,path,method,body)=>{
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
    if(method==='POST'){posted.push(body);const offset=(body as {offset:number}).offset;
      return offset===0?{site:'Majri OC',month:'2026-11',total:3,done:2,next:2,results:[{code:'CMLL1',name:'One',status:'issued'},{code:'CMLL2',name:'Two',status:'review',reason:'Paid days set to 28 from the Final Report. Review PF / ESIC / PT / TDS, then generate again.'}]}
        :{site:'Majri OC',month:'2026-11',total:3,done:3,next:null,results:[{code:'CMLL3',name:'Three',status:'skipped',reason:'No salary structure for this month.'}]};}
    if(String(path).includes('bulk=zip'))return {name:'Payslips-Majri-OC-2026-11.zip',data:btoa('PK'),count:2,noPan:['CMLL3 Three']};
    if(String(path).includes('bulk=slips'))return {slips:[]};
    throw new Error(String(path));
  });
  vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<BulkSlips grant="grant"/>);
  await waitFor(()=>expect(screen.getByLabelText('Site')).toHaveValue('s1'));
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
  fireEvent.click(screen.getByRole('button',{name:'Generate payslips'}));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Majri OC for November 2026'));
  expect(await screen.findByText('Majri OC, November 2026: 1 payslip issued, 0 already issued, 1 to review, 1 not generated.')).toBeInTheDocument();
  expect(posted).toEqual([{action:'bulkFinalize',site:'s1',month:'2026-11',offset:0},{action:'bulkFinalize',site:'s1',month:'2026-11',offset:2}]);
  expect(screen.getByText('Review deductions')).toBeInTheDocument();
  expect(screen.getByText('No salary structure for this month.')).toBeInTheDocument();
  expect(screen.queryByText('One')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Download all PDFs (ZIP)'}));
  expect(await screen.findByText(/Downloaded 2 payslip PDFs\. .*Left out, no valid PAN \(1\): CMLL3 Three\./)).toBeInTheDocument();
  expect(downloadBlob).toHaveBeenCalledWith('Payslips-Majri-OC-2026-11.zip',expect.any(Blob));
  const print=vi.spyOn(window,'print').mockImplementation(()=>{});
  fireEvent.click(screen.getByRole('button',{name:'Print all'}));
  await waitFor(()=>expect(print).toHaveBeenCalled());
});

it('last month is the month before today, across the year end',()=>{
  expect(lastMonth(new Date(2026,11,3))).toBe('2026-11');
  expect(lastMonth(new Date(2027,0,31))).toBe('2026-12');
  expect(lastMonth(new Date(2026,2,31))).toBe('2026-02');
});

it('Bulk payslips has its own month selector, starting on last month',async()=>{
  const query=vi.mocked(api);
  query.mockReset();
  const posted:unknown[]=[];const read:string[]=[];
  query.mockImplementation(async(_grant,path,method,body)=>{
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
    if(method==='POST'){posted.push(body);return {site:'Majri OC',month:'2026-10',total:0,done:0,next:null,results:[]};}
    read.push(String(path));
    return {name:'Payslips.zip',data:btoa('PK'),count:0,noPan:[]};
  });
  vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<BulkSlips grant="grant"/>);
  await waitFor(()=>expect(screen.getByLabelText('Site')).toHaveValue('s1'));
  expect(screen.getByLabelText('Month')).toHaveValue(lastMonth());
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-10'}});
  fireEvent.click(screen.getByRole('button',{name:'Generate payslips'}));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Majri OC for October 2026'));
  await waitFor(()=>expect(posted).toEqual([{action:'bulkFinalize',site:'s1',month:'2026-10',offset:0}]));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Download all PDFs (ZIP)'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Download all PDFs (ZIP)'}));
  await waitFor(()=>expect(read.some(p=>p.includes('bulk=zip')&&p.includes('month=2026-10'))).toBe(true));
});

// Final PH rule (owner, 5 Dec 2026): worked on the PH = 1 working day + 1 PH day (2, never 3); absent but paid = 1 PH day.
it('splits the Non-HPC paid days into working days and PH days',()=>{
  expect(phSplit(27,{worked:1,paid:0})).toBe('Working days 26 + PH days 1 = 27 paid days.');
  expect(phSplit(26,{worked:0,paid:1})).toBe('Working days 25 + PH days 1 = 26 paid days.');
  expect(phSplit(11,{worked:0,paid:0})).toBe('Working days 11 + PH days 0 = 11 paid days.');
});

import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import MusterApproval from './MusterApproval';
import MusterSalary from './MusterSalary';
import {api,downloadBlob} from './api';

vi.mock('./api',()=>({api:vi.fn(),downloadBlob:vi.fn()}));
const query=vi.mocked(api);
beforeEach(()=>{query.mockReset();vi.spyOn(window,'confirm').mockReturnValue(true);});
const muster=(over:Record<string,unknown>={})=>({site:'Majri OC',month:'2026-11',days:30,lockedDays:30,approval:null,problem:'',canSubmit:true,canDecide:false,
 approvers:{siteHr:['sitehr'],rhr:['viratsingh'],rhrName:'Virat Singh (WCL)'},
 people:[{key:'1',code:'CMPL1',name:'A',designation:'',department:'',paidDays:26,totals:{present:24,leave:0,od:0,ph:1,wo:1,absent:4,check:0}}],...over});

it('submits a fully locked month for approval', async()=>{
  query.mockImplementation(async(_g,path,method)=>path==='attendance/dat/muster/pending'?{pending:[]}:method==='POST'?{status:'SITE_HR'}:muster());
  render(<MusterApproval grant="g" site="Majri OC" initialMonth="2026-11"/>);
  expect(await screen.findByText(/30 of 30 days locked/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Submit muster for approval/}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','attendance/dat/muster/submit','POST',{site:'Majri OC',month:'2026-11'}));
  expect(await screen.findByText(/submitted for approval/)).toBeInTheDocument();
});

it('lets the waiting approver approve, and a rejection needs a reason', async()=>{
  const waiting=muster({canSubmit:false,canDecide:true,approval:{status:'RHR',submittedBy:'sitehr',submittedAt:'2026-12-01T05:00:00Z',siteHrBy:'sitehr',siteHrAt:'2026-12-01T05:00:00Z',
    rhrBy:'',rhrAt:null,rejectedBy:'',rejectedAt:null,reason:'',generatedBy:'',generatedAt:null,waiting:'Regional HR'}});
  query.mockImplementation(async(_g,path,method)=>path==='attendance/dat/muster/pending'?{pending:[{site:'Majri OC',month:'2026-11',step:'Regional HR',submittedBy:'sitehr',submittedAt:'',people:1}]}:method==='POST'?{status:'APPROVED'}:waiting);
  render(<MusterApproval grant="g" site="Majri OC" initialMonth="2026-11"/>);
  expect(await screen.findByText(/Waiting for Regional HR/)).toBeInTheDocument();
  expect(screen.getByText(/Waiting for your approval/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Reject'}));
  expect(screen.getByRole('button',{name:'Reject muster'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
  fireEvent.click(screen.getByRole('button',{name:/Approve muster/}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','attendance/dat/muster/decide','POST',{site:'Majri OC',month:'2026-11',decision:'approve'}));
});

it('payroll generates salary only for an approved muster and lists held employees', async()=>{
  query.mockImplementation(async(_g,path,method)=>method==='POST'?{site:'Majri OC',month:'2026-11',generate:[{code:'CMPL1',name:'A',paidDays:26}],unchanged:[],finalized:[],
    held:[{code:'CMPL3',name:'C',paidDays:20,reason:'No salary structure effective in or before 2026-11.'}]}
    :[{siteId:'s1',site:'Majri OC',month:'2026-11',status:'APPROVED',submittedBy:'x',siteHrBy:'sitehr',rhrBy:'viratsingh',approvedAt:'',people:2,generatedBy:'',generatedAt:null,generated:null},
      {siteId:'s2',site:'Sasti OC',month:'2026-11',status:'SITE_HR',submittedBy:'x',siteHrBy:'',rhrBy:'',approvedAt:'',people:5,generatedBy:'',generatedAt:null,generated:null}]);
  render(<MusterSalary grant="g"/>);
  expect(await screen.findByText('Not approved yet')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Generate salary'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','payroll','POST',{action:'muster',site:'s1',month:'2026-11'}));
  expect(await screen.findByText(/No salary structure effective/)).toBeInTheDocument();
  expect(screen.getByText(/paid days set for 1/)).toBeInTheDocument();
});

it('finalize payslips: nothing is finalized until every chosen line has its deductions; then exactly those amounts are sent', async()=>{
  const {default:MusterFinalize}=await import('./MusterFinalize');
  const pf=(await import('./salaryCalc')).epf(26000);
  const open=(employeeId:string,name:string,version:number)=>({employeeId,code:'C-'+name,name,version,structureMonth:'2026-01',structure:{basic:30000,hra:0,fixedAllowance:0},
    preview:{paidDays:26,days:30,gross:26000,earnings:{basic:26000},deductions:{deduction:0}},statutory:{pf:null,esic:null,pt:null,tds:null},reviewed:false});
  query.mockImplementation(async(_g,path,method)=>method==='POST'?{finalized:[{employeeId:'e1',code:'C-A',name:'A',net:1}],held:[{employeeId:'e2',code:'C-B',name:'B',reason:'Already finalized.'}]}
    :path.startsWith('payroll?')?{site:'Majri OC',month:'2026-11',open:[open('e1','A',2),open('e2','B',3)],finalized:[]}:[]);
  render(<MusterFinalize grant="g" siteId="s1" month="2026-11"/>);
  const button=await screen.findByRole('button',{name:'Finalize 2 payslips'});
  expect(button).toBeDisabled();
  expect(screen.getByText(/2 chosen lines have a missing deduction/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('PT state'),{target:{value:'Maharashtra'}});
  fireEvent.click(screen.getByRole('button',{name:'Fill estimated deductions'}));
  expect((screen.getByLabelText('PF of A') as HTMLInputElement).value).toBe(String(pf));
  fireEvent.change(screen.getByLabelText('TDS of A'),{target:{value:'150'}});
  fireEvent.click(screen.getByLabelText('Finalize B'));
  fireEvent.click(screen.getByRole('button',{name:'Finalize 1 payslip'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','payroll','POST',{action:'finalize-muster',site:'s1',month:'2026-11',
    lines:[{employeeId:'e1',version:2,pf,esic:expect.any(Number),pt:expect.any(Number),tds:150}]}));
  expect(await screen.findByText(/1 payslip finalized, 1 held/)).toBeInTheDocument();
  expect(screen.getByText(/Already finalized/)).toBeInTheDocument();
});

it('downloads one PDF of every finalized payslip of a generated muster', async()=>{
  const row={siteId:'s1',site:'Majri OC',month:'2026-11',status:'APPROVED',submittedBy:'x',siteHrBy:'sitehr',rhrBy:'viratsingh',approvedAt:'',people:2,
    generatedBy:'payroll',generatedAt:'',generated:{generated:2,unchanged:0,held:0,finalized:0}};
  query.mockImplementation(async(_g,path)=>String(path).includes('payslips=1')?{fileName:'Payslips-Majri-OC-2026-11.pdf',payslips:2,pdfBase64:btoa('%PDF-1.4 test')}:[row]);
  render(<MusterSalary grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Download payslips (PDF)'}));
  await waitFor(()=>expect(vi.mocked(downloadBlob)).toHaveBeenCalledWith('Payslips-Majri-OC-2026-11.pdf',expect.any(Blob)));
  expect(query).toHaveBeenCalledWith('g','payroll?payslips=1&site=s1&month=2026-11','GET',undefined,120_000);
  const blob=vi.mocked(downloadBlob).mock.calls[0][1] as Blob;
  expect(blob.type).toBe('application/pdf');
});

it('Preview shows one payslip as it will be finalized, with the typed deductions; nothing is saved', async()=>{
  const {default:MusterFinalize}=await import('./MusterFinalize');
  const open={employeeId:'e1',code:'CMPL1',name:'Asha',designation:'Shift Incharge',bank:{name:'State Bank of India',accountNo:'XXXXXXX6789',ifsc:'SBIN0001234',branch:'Chandrapur'},
    version:2,structureMonth:'2026-01',structure:{basic:30000,hra:0,fixedAllowance:0},
    preview:{paidDays:26,days:30,gross:26000,earnings:{basic:26000,hra:0},deductions:{deduction:0}},statutory:{pf:null,esic:null,pt:null,tds:null},reviewed:false};
  query.mockImplementation(async(_g,path,method)=>method==='POST'?{finalized:[{employeeId:'e1',code:'CMPL1',name:'Asha',net:24000}],held:[],notice:'Sent on Telegram to 1 of 1 employee and Site HR and Regional HR.'}
    :{site:'Majri OC',month:'2026-11',open:[open],finalized:[]});
  render(<MusterFinalize grant="g" siteId="s1" month="2026-11"/>);
  for(const [k,v] of [['PF','1800'],['ESIC','0'],['PT','200']]) fireEvent.change(await screen.findByLabelText(`${k} of Asha`),{target:{value:v}});
  fireEvent.click(screen.getByRole('button',{name:'Preview'}));
  const preview=screen.getByRole('dialog',{name:'Payslip preview of Asha'});
  expect(preview).toHaveTextContent('Preview: not finalized. Some deductions are still empty');   // TDS not typed yet
  for(const text of ['Caliber Mining and Logistics Ltd','CIN No.: L74999MH2014PLC255811','Shift Incharge','State Bank of India - Chandrapur','XXXXXXX6789','SBIN0001234','26 / 30','Rs. 26,000.00','Rs. 2,000.00','Rs. 24,000.00'])
    expect(preview).toHaveTextContent(text);
  fireEvent.change(screen.getByLabelText('TDS of Asha'),{target:{value:'500'}});
  expect(screen.getByRole('dialog',{name:'Payslip preview of Asha'})).toHaveTextContent('Rs. 23,500.00');
  expect(screen.getByRole('dialog',{name:'Payslip preview of Asha'})).toHaveTextContent('These are the amounts that Finalize will save.');
  expect(query).not.toHaveBeenCalledWith('g','payroll','POST',expect.anything());
  fireEvent.click(screen.getByRole('button',{name:'Close preview'}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Finalize 1 payslip'}));
  expect(await screen.findByText(/1 payslip finalized\. Sent on Telegram to 1 of 1 employee and Site HR and Regional HR\./)).toBeInTheDocument();
});

it('downloads an Excel of every finalized payslip, with the columns and rows the server built', async()=>{
  const excel=await import('./excelFiles');
  const spy=vi.spyOn(excel,'downloadExcel').mockResolvedValue(undefined);
  const row={siteId:'s1',site:'Majri OC',month:'2026-11',status:'APPROVED',submittedBy:'x',siteHrBy:'sitehr',rhrBy:'viratsingh',approvedAt:'',people:2,
    generatedBy:'payroll',generatedAt:'',generated:{generated:2,unchanged:0,held:0,finalized:0}};
  const columns=['Employee ID','Net pay'],rows=[{'Employee ID':'CMPL1','Net pay':25000}];
  query.mockImplementation(async(_g,path)=>String(path).includes('payslipsExcel=1')?{fileName:'Payslips-Majri-OC-2026-11.xlsx',payslips:1,columns,rows}:[row]);
  render(<MusterSalary grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Download payslips (Excel)'}));
  await waitFor(()=>expect(spy).toHaveBeenCalledWith('Payslips-Majri-OC-2026-11.xlsx',columns,rows));
  expect(query).toHaveBeenCalledWith('g','payroll?payslipsExcel=1&site=s1&month=2026-11','GET',undefined,120_000);
  spy.mockRestore();
});

it('the payslips workbook opens with one row per payslip, numbers as numbers, the total row and the masked account', async()=>{
  const {excelBuffer}=await import('./excelFiles');
  // @ts-expect-error: plain JavaScript server module
  const {payslipExcel}=await import('../server/payroll.mjs');
  const slip=(name:string,code:string,net:number)=>({employee:{name,code,designation:'Clerk',bank:{name:'SBI',accountNo:'30123456789',ifsc:'SBIN0001',branch:'Majri'}},
    month:'2026-11',structureMonth:'2026-01',paidDays:26,days:30,earnings:{basic:26000},deductions:{pf:1800},gross:26000,withheld:1800,net});
  const {columns,rows}=payslipExcel([slip('Asha','CMPL1',24200),slip('Chetan','CMPL3',24200)],'Majri OC','2026-11');
  const {read,utils}=await import('xlsx');
  const sheet=read(new Uint8Array(await excelBuffer(columns,rows)),{type:'array'});
  const back=utils.sheet_to_json<Record<string,unknown>>(sheet.Sheets[sheet.SheetNames[0]]);
  expect(back.map(r=>[r['Employee ID']??'',r.Name,r['Account no']??'',r['Net pay']])).toEqual([['CMPL1','Asha','XXXXXXX6789',24200],['CMPL3','Chetan','XXXXXXX6789',24200],['','Total','',48400]]);
});

import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import LoanAdvances,{newEntryPlan,skipChoices} from './LoanAdvances';

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ID='60000000-0000-4000-8000-000000000001';
const schedule={lines:[
  ...['2026-07','2026-08','2026-09','2026-10','2026-11'].map((month,i)=>({month,amount:10000,status:'Recovered',balance:110000-i*10000,sources:['Payroll']})),
  ...['2026-12','2027-01','2027-02','2027-03','2027-04','2027-05','2027-06'].map((month,i)=>({month,amount:10000,status:'Due',balance:60000-i*10000}))],
  recovered:50000,pending:70000,next:{month:'2026-12',amount:10000,status:'Due',balance:60000},status:'Active',endMonth:'2027-06',recoveredCount:5,remainingCount:7,emiNow:10000};
const loan={id:ID,employeeId:'CMLL101',name:'RAVI SHARMA',site:'Majri OB',department:'',designation:'FITTER',type:'Loan',purpose:'Medical',sanctionDate:'2026-06-15',issueDate:'2026-06-20',
  amount:120000,startMonth:'2026-07',instalments:12,emi:10000,firstPart:10000,plan:[{from:'2026-07',emi:10000,reason:'Sanctioned',by:'hr',at:'2026-06-20T10:00:00Z'}],foreclosure:null,remarks:'',
  addedBy:'hr',addedAt:'2026-06-20T10:00:00Z',cancelledBy:'',cancelledAt:null,cancelReason:'',recoveries:[],schedule};

it('shows what a new entry will recover: a salary advance in one month or split over two, a loan by instalments',()=>{
  const base={type:'Salary Advance',purpose:'',sanctionDate:'',issueDate:'',amount:'15000',instalments:'',emi:'',startMonth:'2026-12',months:'2',firstPart:'9000',remarks:''};
  expect(newEntryPlan(base).text).toBe('Dec 2026: ₹9,000 · Jan 2027: ₹6,000 (rest)');
  expect(newEntryPlan({...base,firstPart:'15000'}).error).toMatch(/less than ₹15,000/);
  expect(newEntryPlan({...base,months:'1'}).text).toBe('Dec 2026: ₹15,000 (whole advance in one month)');
  expect(newEntryPlan({...base,type:'Loan',amount:'120000',instalments:'12'}).text).toBe('12 instalments of ₹10,000, Dec 2026 to Nov 2027');
  expect(newEntryPlan({...base,type:'Loan',amount:'100',instalments:'3'}).text).toBe('3 instalments of ₹33.34 (last ₹33.32), Dec 2026 to Feb 2027');
});

it('a month lists only the lines deducted in it, with that month\'s amount and total; All months shows every line again',async()=>{
  const later={...loan,id:'60000000-0000-4000-8000-000000000002',name:'ASHA DEVI',employeeId:'CMLL202',startMonth:'2027-01',
    schedule:{...schedule,lines:[{month:'2027-01',amount:5000,status:'Due',balance:5000}],recovered:0,pending:5000,next:{month:'2027-01',amount:5000,status:'Due',balance:5000}}};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({loans:[loan,later],today:'2026-12-01'})));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  const table=within(await screen.findByRole('region',{name:'Loan and advance list'}));
  expect(await table.findByText('ASHA DEVI')).toBeInTheDocument();
  expect(screen.getByLabelText('Month')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
  expect(table.queryByText('ASHA DEVI')).toBeNull();
  expect(table.getByText('RAVI SHARMA')).toBeInTheDocument();
  expect(table.getByText('₹10,000 · Recovered')).toBeInTheDocument();
  expect(screen.getByText(/deduction in Nov 2026 ₹10,000/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2027-01'}});
  expect(table.getByText('₹5,000 · Due')).toBeInTheDocument();
  expect(screen.getByText(/deduction in Jan 2027 ₹15,000/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2028-01'}});
  expect(screen.getByText('No loan or advance has a deduction in Jan 2028 with these filters.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'All months'}));
  expect(table.getByText('ASHA DEVI')).toBeInTheDocument();
  expect(table.queryByRole('columnheader',{name:/Month deduction/})).toBeNull();
});

it('opens a loan, changes the EMI for the remaining months and forecloses it',async()=>{
  const posts:{url:string;body:Record<string,unknown>}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push({url,body:JSON.parse(String(options.body))});return Response.json({changed:true});}
    return Response.json({loans:[loan],today:'2026-12-01'});
  }));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  const table=within(await screen.findByRole('region',{name:'Loan and advance list'}));
  expect(await table.findByText('RAVI SHARMA')).toBeInTheDocument();
  fireEvent.click(table.getByRole('button',{name:'Open the loan of RAVI SHARMA'}));
  fireEvent.click(screen.getByRole('button',{name:'Change EMI'}));
  const emi=within(screen.getByRole('group',{name:'Change EMI'}));
  expect(emi.getByLabelText('From month')).toHaveValue('2026-12');
  fireEvent.change(emi.getByLabelText('New EMI (₹)'),{target:{value:'5000'}});
  expect(emi.getByText('Pending ₹70,000 → 14 instalments of ₹5,000, ending Jan 2028. EMI now ₹10,000.')).toBeInTheDocument();
  const save=emi.getByRole('button',{name:'Save EMI change'});
  expect(save).toBeDisabled();
  fireEvent.change(emi.getByLabelText('Reason'),{target:{value:'Employee request'}});
  fireEvent.click(save);
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({url:expect.stringMatching(new RegExp(`/api/loans/${ID}$`)),body:{action:'emi',from:'2026-12',emi:5000,reason:'Employee request'}});
  expect(await screen.findByText('EMI changed to ₹5,000 from Dec 2026.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Foreclose'}));
  const fc=within(screen.getByRole('group',{name:'Foreclose'}));
  fireEvent.change(fc.getByLabelText('Paid by'),{target:{value:'Bank transfer'}});
  expect(fc.getByRole('button',{name:'Foreclose loan'})).toBeDisabled();
  fireEvent.change(fc.getByLabelText('Receipt no. / UTR'),{target:{value:'UTR123'}});
  fireEvent.click(fc.getByRole('button',{name:'Foreclose loan'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1].body).toEqual({action:'foreclose',month:'2026-12',mode:'Bank transfer',ref:'UTR123'});
});

it('saves a salary advance split over two months for an employee found in Employee Master',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);return Response.json({id:ID,name:'RAVI SHARMA',employeeId:'CMLL101',type:body.type,amount:body.amount});}
    if(url.includes('find=')) return Response.json({employees:[{employeeId:'CMLL101',name:'RAVI SHARMA',site:'Majri OB',department:'',designation:'FITTER',status:'ACTIVE'}]});
    return Response.json({loans:[],today:'2026-12-01'});
  }));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  expect(await screen.findByText(/No loan or advance yet/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/New entry/}));
  fireEvent.change(screen.getByLabelText('Employee ID or name'),{target:{value:'CMLL101'}});
  fireEvent.click(screen.getByRole('button',{name:/Find in Employee Master/}));
  fireEvent.click(await screen.findByRole('button',{name:'Select RAVI SHARMA (CMLL101)'}));
  const entry=within(screen.getByRole('form',{name:'Loan or advance form'}));
  fireEvent.change(entry.getByLabelText('Type'),{target:{value:'Salary Advance'}});
  fireEvent.change(entry.getByLabelText('Amount (₹)'),{target:{value:'15000'}});
  fireEvent.change(entry.getByLabelText('Recover in'),{target:{value:'2'}});
  fireEvent.change(entry.getByLabelText("First month's part (₹)"),{target:{value:'9000'}});
  expect(screen.getByText('Dec 2026: ₹9,000 · Jan 2027: ₹6,000 (rest)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Save salary advance/}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({employeeId:'CMLL101',type:'Salary Advance',purpose:'',sanctionDate:'2026-12-01',issueDate:'2026-12-01',amount:15000,startMonth:'2026-12',remarks:'',months:2,firstPart:9000});
  expect(await screen.findByText('Salary Advance of ₹15,000 saved for RAVI SHARMA (CMLL101).')).toBeInTheDocument();
});

it('edits a saved entry: money fields stay fixed once something is recovered, purpose and remarks change with a reason',async()=>{
  const posts:Record<string,unknown>[]=[];
  const recovered={...loan,recoveries:[{id:'r1',month:'2026-07',amount:10000,source:'Payroll',ref:'PSL',note:'',addedBy:'hr',addedAt:'2026-07-31T10:00:00Z',removedBy:'',removedAt:null,removeReason:''}]};
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({edited:true,changed:['purpose']});}
    return Response.json({loans:[recovered],today:'2026-12-01'});
  }));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  const table=within(await screen.findByRole('region',{name:'Loan and advance list'}));
  fireEvent.click(await table.findByRole('button',{name:'Open the loan of RAVI SHARMA'}));
  fireEvent.click(screen.getByRole('button',{name:'Edit'}));
  const edit=within(screen.getByRole('group',{name:'Edit entry'}));
  expect(edit.getByLabelText('Amount (₹)')).toHaveValue(120000);
  expect(edit.getByLabelText('Amount (₹)')).toBeDisabled();
  expect(edit.getByLabelText('Instalment / EMI (₹)')).toBeDisabled();
  expect(edit.getByText(/Something is already recovered/)).toBeInTheDocument();
  fireEvent.change(edit.getByLabelText('Purpose'),{target:{value:'House repair'}});
  const save=edit.getByRole('button',{name:'Save changes'});
  expect(save).toBeDisabled();
  fireEvent.change(edit.getByLabelText('Reason for the edit'),{target:{value:'Purpose corrected'}});
  fireEvent.click(save);
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({action:'edit',type:'Loan',purpose:'House repair',sanctionDate:'2026-06-15',issueDate:'2026-06-20',amount:120000,startMonth:'2026-07',remarks:'',
    instalments:12,emi:10000,reason:'Purpose corrected'});
  expect(await screen.findByText('Entry edited.')).toBeInTheDocument();
});

it('fills the edit form from a saved salary advance split over two months',async()=>{
  const {draftOf}=await import('./LoanAdvances');
  expect(draftOf({type:'Salary Advance',purpose:'',sanctionDate:'2026-11-25',issueDate:'2026-11-28',amount:15000,startMonth:'2026-12',instalments:2,emi:9000,firstPart:9000,remarks:''}))
    .toMatchObject({months:'2',firstPart:'9000',emi:'',amount:'15000'});
});

it('a salary advance over more months runs at an EMI like a loan',async()=>{
  const {newEntryPlan,draftOf,isSplit}=await import('./LoanAdvances');
  const base={type:'Salary Advance',purpose:'',sanctionDate:'',issueDate:'',amount:'50000',instalments:'10',emi:'',startMonth:'2026-11',months:'N',firstPart:'',remarks:''};
  expect(newEntryPlan(base).text).toBe('10 instalments of ₹5,000, Nov 2026 to Aug 2027');
  const saved={type:'Salary Advance',purpose:'',sanctionDate:'2026-10-01',issueDate:'2026-10-01',amount:50000,startMonth:'2026-11',instalments:10,emi:5000,firstPart:5000,remarks:''};
  expect(isSplit(saved)).toBe(false);
  expect(draftOf(saved)).toMatchObject({months:'N',instalments:'10',emi:'5000'});
});

it('imports the loan report: the preview shows the next salary month and amount, and only ticked lines are saved',async()=>{
  const {utils,write}=await import('xlsx');
  const sheet=utils.aoa_to_sheet([['Emp ID','Employee Name','Loan Sanction Date','Loan Type Name','Loan Sanction Amount','No Of Installment','AMOUNT PER MONTH','Sep-26','Oct-26','Nov-26'],
    ['CMPL101','RAVI SHARMA - CMPL101','2026-08-20','SALARY ADVANCE',30000,6,5000,5000,5000,0]]);
  const book=utils.book_new();utils.book_append_sheet(book,sheet,'ALL REPORT');
  const file=new File([write(book,{type:'array',bookType:'xlsx'})],'LOAN REPORT.xlsx');
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'&&url.endsWith('/loans/import')){
      const body=JSON.parse(String(options.body));posts.push(body);
      if(body.apply) return Response.json({imported:1,amount:30000,recovered:10000});
      return Response.json({lines:[{line:2,ok:true,employeeCode:'CMLL101',employeeName:'RAVI SHARMA',site:'Majri OB',type:'Salary Advance',amount:30000,emi:5000,instalments:6,
        startMonth:'2026-09',recovered:10000,pending:20000,nextMonth:'2026-11',nextAmount:5000,endMonth:'2027-02',note:''}]});
    }
    return Response.json({loans:[],today:'2026-12-01'});
  }));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Import from Excel/}));
  fireEvent.change(screen.getByLabelText('Choose loan Excel'),{target:{files:[file]}});
  const preview=await screen.findByRole('dialog',{name:/Import with filter: Loan and Advances/});
  expect(posts[0].lines).toEqual([expect.objectContaining({employeeId:'CMPL101',type:'SALARY ADVANCE',months:{'2026-09':'5000','2026-10':'5000'}})]);
  expect(within(preview).getByText('Nov 2026')).toBeInTheDocument();
  fireEvent.click(within(preview).getByRole('button',{name:/^Import/}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({apply:true,file:'LOAN REPORT.xlsx'});
  expect(await screen.findByText(/1 new loan \/ advance line imported, 0 saved lines overwritten from the sheet: ₹30,000 sanctioned, ₹10,000 already recovered/)).toBeInTheDocument();
});

// Loan skip (6 Dec 2026): 1 or 2 months deduct nothing after a Director's OTP.
it('offers the months to skip, asks the Directors\' OTP with a reason, then applies it with the OTP',async()=>{
  expect(skipChoices(schedule.lines as never,'2026-12')).toEqual(['2026-12','2027-01','2027-02','2027-03','2027-04','2027-05','2027-06']);
  const posts:Record<string,unknown>[]=[];
  let asked=false;
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);
      if(body.action==='skipOtp'){asked=true;return Response.json({requested:true,requestId:'r1',months:body.months,endAfter:'2027-08',directors:['Mohit Chadda','Manish Chadda','Rahul Chadda']});}
      return Response.json({skipped:true,months:['2026-12','2027-01'],endMonth:'2027-08'});}
    return Response.json({loans:[{...loan,skipRequest:asked?{id:'r1',months:['2026-12','2027-01'],reason:'Medical emergency',requestedBy:'hr',requestedName:'HR One',expiresAt:'2026-12-01T10:15:00Z'}:null}],today:'2026-12-01'});
  }));
  render(<LoanAdvances grant={'a'.repeat(43)}/>);
  const table=within(await screen.findByRole('region',{name:'Loan and advance list'}));
  fireEvent.click(await table.findByRole('button',{name:'Open the loan of RAVI SHARMA'}));
  fireEvent.click(screen.getByRole('button',{name:"Skip deduction (Directors' OTP)"}));
  const panel=within(screen.getByRole('group',{name:'Skip deduction'}));
  fireEvent.click(panel.getByLabelText(/Dec 2026/));
  fireEvent.click(panel.getByLabelText(/Jan 2027/));
  expect(panel.getByLabelText(/Feb 2027/)).toBeDisabled();
  expect(panel.getByRole('button',{name:'Request OTP from Directors'})).toBeDisabled();
  fireEvent.change(panel.getByLabelText('Reason'),{target:{value:'Medical emergency'}});
  fireEvent.click(panel.getByRole('button',{name:'Request OTP from Directors'}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({action:'skipOtp',months:['2026-12','2027-01'],reason:'Medical emergency'});
  const otp=within(await screen.findByRole('group',{name:"Enter the Directors' OTP for the skip"}));
  expect(otp.getByText(/asked by HR One/)).toBeInTheDocument();
  fireEvent.change(otp.getByLabelText("Directors' OTP"),{target:{value:'12a3456'}});
  expect(otp.getByLabelText("Directors' OTP")).toHaveValue('123456');
  fireEvent.click(otp.getByRole('button',{name:'Apply skip'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toEqual({action:'skipVerify',requestId:'r1',otp:'123456'});
  expect(await screen.findByText(/nothing is deducted in Dec 2026, Jan 2027\. The loan now ends Aug 2027/)).toBeInTheDocument();
});

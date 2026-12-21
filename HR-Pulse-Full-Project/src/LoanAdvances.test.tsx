import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import LoanAdvances,{dayEntries,derive,monthLine,newEntryPlan,type Loan,type Row} from './LoanAdvances';
import {LOAN_EXPORT_COLUMNS,approvalOf,loanExportLines,loanWorkbookSheets} from './loanExport';

/* Loan and Advances rebuild (owner, 15 Dec 2026): Register, Month view, Site summary, Day book, employee card. */
afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TODAY='2026-12-15',SALARY='2026-11';
const ID='60000000-0000-4000-8000-000000000001',ASHA='60000000-0000-4000-8000-000000000002',VINOD='60000000-0000-4000-8000-000000000003';
const rec=(month:string,amount:number,source='Pulse-II salary',addedAt=month+'-28T10:00:00Z',extra={})=>({id:'r-'+month+source,month,amount,source,ref:'',note:'',addedBy:'Pulse-II',
  addedAt,removedBy:'',removedAt:null,removeReason:'',...extra});
const due=(months:string[],amount:number,from:number)=>months.map((month,i)=>({month,amount,status:'Due' as const,balance:from-(i+1)*amount}));
const ravi:Loan={id:ID,employeeId:'CMLL101',name:'RAVI SHARMA',site:'Majri OB',currentSite:'Majri OB',department:'',designation:'FITTER',type:'Loan',purpose:'Medical',
  sanctionDate:'2026-06-15',issueDate:'2026-06-20',amount:120000,startMonth:'2026-07',instalments:12,emi:10000,firstPart:10000,
  plan:[{from:'2026-07',emi:10000,reason:'Sanctioned',by:'hr',at:'2026-06-20T10:00:00Z'}],foreclosure:null,remarks:'',addedBy:'hr',addedAt:'2026-06-20T10:00:00Z',
  cancelledBy:'',cancelledAt:null,cancelReason:'',
  recoveries:['2026-07','2026-08','2026-09','2026-10'].map(m=>rec(m,10000,'Pulse-II salary',`2026-${String(Number(m.slice(5))+1).padStart(2,'0')}-08T06:00:00Z`)),
  schedule:{lines:[...['2026-07','2026-08','2026-09','2026-10'].map((month,i)=>({month,amount:10000,status:'Recovered' as const,balance:110000-i*10000,sources:['Pulse-II salary']})),
    ...due(['2026-11','2026-12','2027-01','2027-02','2027-03','2027-04','2027-05','2027-06'],10000,80000)],
    recovered:40000,pending:80000,next:{month:'2026-11',amount:10000,status:'Due',balance:70000},status:'Active',endMonth:'2027-06',recoveredCount:4,remainingCount:8,emiNow:10000}};
const asha:Loan={...ravi,id:ASHA,employeeId:'CMLL202',name:'ASHA DEVI',site:'Majri OB',currentSite:'Sasti OB',type:'Salary Advance',purpose:'Education',
  sanctionDate:'2026-12-05',issueDate:'2026-12-05',amount:15000,startMonth:'2027-01',instalments:1,emi:15000,firstPart:15000,plan:[{from:'2027-01',emi:15000,reason:'Sanctioned',by:'hr',at:'2026-12-05T10:00:00Z'}],
  recoveries:[],schedule:{lines:[{month:'2027-01',amount:15000,status:'Due',balance:0}],recovered:0,pending:15000,next:{month:'2027-01',amount:15000,status:'Due',balance:0},
    status:'Not started',endMonth:'2027-01',recoveredCount:0,remainingCount:1,emiNow:15000}};
const vinod:Loan={...ravi,id:VINOD,employeeId:'CMLL303',name:'VINOD SINGH',site:'Sasti OB',currentSite:'Sasti OB',purpose:'Marriage',sanctionDate:'2026-08-10',issueDate:'2026-08-10',
  amount:30000,startMonth:'2026-09',instalments:3,emi:10000,firstPart:10000,plan:[{from:'2026-09',emi:10000,reason:'Sanctioned',by:'hr',at:'2026-08-10T10:00:00Z'}],
  recoveries:[rec('2026-09',10000,'Pulse-II salary','2026-10-08T06:00:00Z'),rec('2026-08',500,'Opening (import)','2026-12-02T06:00:00Z',{id:'opening'})],
  schedule:{lines:[{month:'2026-08',amount:500,status:'Recovered',balance:29500,sources:['Opening (import)']},{month:'2026-09',amount:10000,status:'Recovered',balance:19500,sources:['Pulse-II salary']},
    {month:'2026-10',amount:0,status:'Not recovered',balance:19500},{month:'2026-11',amount:10000,status:'Due',balance:9500},{month:'2026-12',amount:9500,status:'Due',balance:0}],
    recovered:10500,pending:19500,next:{month:'2026-11',amount:10000,status:'Due',balance:9500},status:'Active',endMonth:'2026-12',recoveredCount:2,remainingCount:2,emiNow:10000}};
const answer=(loans:Loan[]=[ravi,asha,vinod])=>Response.json({loans,today:TODAY,salaryMonth:SALARY});
const rows=():Row[]=>[ravi,asha,vinod].map(l=>({...l,d:derive(l,SALARY)}));
const grant='a'.repeat(43);

it('shows what a new entry will recover: a salary advance in one month or split over two, a loan by instalments',()=>{
  const base={type:'Salary Advance',purpose:'',sanctionDate:'',issueDate:'',amount:'15000',instalments:'',emi:'',startMonth:'2026-12',months:'2',firstPart:'9000',remarks:''};
  expect(newEntryPlan(base).text).toBe('Dec 2026: ₹9,000 · Jan 2027: ₹6,000 (rest)');
  expect(newEntryPlan({...base,firstPart:'15000'}).error).toMatch(/less than ₹15,000/);
  expect(newEntryPlan({...base,months:'1'}).text).toBe('Dec 2026: ₹15,000 (whole advance in one month)');
  expect(newEntryPlan({...base,type:'Loan',amount:'120000',instalments:'12'}).text).toBe('12 instalments of ₹10,000, Dec 2026 to Nov 2027');
  expect(newEntryPlan({...base,type:'Loan',amount:'100',instalments:'3'}).text).toBe('3 instalments of ₹33.34 (last ₹33.32), Dec 2026 to Feb 2027');
  expect(newEntryPlan({...base,months:'N',amount:'50000',instalments:'10'}).text).toBe('10 instalments of ₹5,000, Dec 2026 to Sep 2027');
});

it('counts each loan: last month\'s due is in the salary sheet, the next due is after it, a missed month and the current site',()=>{
  const [r,a,v]=rows();
  expect(r.d).toMatchObject({sheet:10000,pending:70000,status:'Active',emiNow:10000,missed:0,site:'Majri OB',moved:false});
  expect(r.d.next?.month).toBe('2026-12');
  expect(a.d).toMatchObject({sheet:0,pending:15000,status:'Not started',site:'Sasti OB',moved:true});
  expect(v.d).toMatchObject({sheet:10000,pending:9500,missed:1,status:'Active'});
  // The whole pending in the sheet: it closes when the salary is approved.
  const last={...vinod,schedule:{...vinod.schedule,pending:9500,lines:[...vinod.schedule.lines.slice(0,3),{month:'2026-11',amount:9500,status:'Due' as const,balance:0}]}};
  expect(derive(last,SALARY).status).toBe('Closes on approval');
  expect(derive({...ravi,cancelledAt:'2026-12-01T00:00:00Z'},SALARY)).toMatchObject({status:'Cancelled',sheet:0,emiNow:0});
});

it('a month: opening + given − recovered − in salary sheet = closing; a past month taken short shows it; a future month is projected',()=>{
  const [r,a,v]=rows();
  expect(monthLine(r,'2026-10',SALARY)).toMatchObject({opening:90000,given:0,due:10000,recovered:10000,sheet:0,short:0,closing:80000});
  expect(monthLine(v,'2026-10',SALARY)).toMatchObject({opening:19500,due:10000,recovered:0,short:10000,closing:19500});
  expect(monthLine(r,'2026-11',SALARY)).toMatchObject({opening:80000,due:10000,recovered:0,sheet:10000,closing:70000,projected:false});
  // Each month opens with the month before's closing, the salary sheet and later dues included.
  expect(monthLine(r,'2026-12',SALARY)).toMatchObject({opening:70000,due:10000,closing:60000,projected:true});
  expect(monthLine(r,'2027-01',SALARY)).toMatchObject({opening:60000,due:10000,closing:50000});
  expect(monthLine(v,'2026-12',SALARY)).toMatchObject({opening:9500,due:9500,closing:0});
  expect(monthLine(v,'2027-01',SALARY)).toBeNull();
  expect(monthLine(a,'2026-11',SALARY)).toBeNull();
  // Cash taken in December while November's salary is still waiting: the server's due of the sheet wins over the
  // schedule, which calls November "Not recovered"; it is not counted as missed and December opens at November's close.
  const cashDec:Loan={...ravi,inSalarySheet:10000,recoveries:[...ravi.recoveries,{...rec("2026-12",5000,"Cash","2026-12-14T06:00:00Z")}],
   schedule:{...ravi.schedule,recovered:45000,pending:75000,lines:ravi.schedule.lines.map(l=>l.month==='2026-11'?{...l,status:'Not recovered' as const,amount:0}:l.month==='2026-12'?{...l,status:'Recovered' as const,amount:5000}:l)}};
  const c={...cashDec,d:derive(cashDec,SALARY)} as Row;
  expect([c.d.sheet,c.d.pending,c.d.missed]).toEqual([10000,65000,0]);
  expect(monthLine(c,'2026-11',SALARY)).toMatchObject({sheet:10000,closing:70000});
  expect(monthLine(c,'2026-12',SALARY)).toMatchObject({opening:70000,recovered:5000,closing:65000});
  expect(monthLine(a,'2026-12',SALARY)).toMatchObject({opening:0,given:15000,due:0,closing:15000,projected:true});
  expect(monthLine(a,'2027-01',SALARY)).toMatchObject({opening:15000,due:15000,closing:0,projected:true});
  expect(monthLine(v,'2026-08',SALARY)).toMatchObject({opening:0,given:30000,recovered:500,closing:29500});
});

it('the day book lists money given and recovered by day; an imported opening is not money received on the import day',()=>{
  const entries=dayEntries(rows());
  expect(entries.filter(e=>e.kind==='Given').map(e=>[e.day,e.row.name])).toEqual([['2026-12-05','ASHA DEVI'],['2026-08-10','VINOD SINGH'],['2026-06-20','RAVI SHARMA']]);
  expect(entries.filter(e=>e.kind==='Recovered'&&e.row.id===VINOD).map(e=>[e.day,e.recovered])).toEqual([['2026-10-08',10000]]);
  expect(entries.some(e=>e.details.includes('Opening (import)'))).toBe(false);
});

it('the register lists every line under its current site with the headline figures; site and issue-date filters narrow it; no Start button',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<LoanAdvances grant={grant}/>);
  const table=within(await screen.findByRole('region',{name:'Loan and advance list'}));
  expect(await table.findByText('RAVI SHARMA')).toBeInTheDocument();
  expect(table.getByText('given at Majri OB')).toBeInTheDocument();
  expect(table.getByText('1 month not recovered')).toBeInTheDocument();
  expect(table.getByText('Not started')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/Start EMI/})).toBeNull();
  const kpi=(label:string)=>screen.getAllByRole('button',{name:new RegExp('^'+label)}).find(b=>b.classList.contains('la-kpi'))!;
  expect(kpi('Sanctioned')).toHaveTextContent('₹1,65,000');
  expect(kpi('Recovered')).toHaveTextContent('₹50,500');
  expect(kpi('In Nov 2026 salary sheet')).toHaveTextContent('₹20,000');
  expect(kpi('Pending')).toHaveTextContent('₹94,500');
  expect(kpi('Due in Dec 2026')).toHaveTextContent('₹19,500');
  // A figure opens its list.
  fireEvent.click(kpi('Short / missed months'));
  const list=within(screen.getByRole('dialog',{name:'Short / missed months'}));
  expect(list.getByText('VINOD SINGH')).toBeInTheDocument();
  expect(list.queryByText('RAVI SHARMA')).toBeNull();
  fireEvent.click(list.getByRole('button',{name:'Close Short / missed months'}));
  // Site: the moved person counts at Sasti OB.
  fireEvent.click(screen.getByRole('button',{name:'Site: All sites'}));
  fireEvent.click(within(screen.getByRole('group',{name:'Choose sites'})).getByLabelText(/Sasti OB/));
  expect(table.queryByText('RAVI SHARMA')).toBeNull();
  expect(table.getByText('ASHA DEVI')).toBeInTheDocument();
  expect(table.getByText('VINOD SINGH')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Issued from'),{target:{value:'2026-12-01'}});
  expect(table.queryByText('VINOD SINGH')).toBeNull();
  expect(table.getByText('ASHA DEVI')).toBeInTheDocument();
});

it('the month view adds up by site, and the site summary opens the loans behind a figure',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<LoanAdvances grant={grant}/>);
  await screen.findByText('RAVI SHARMA');
  fireEvent.click(screen.getByRole('tab',{name:'Month view'}));
  expect(screen.getByLabelText('Month')).toHaveValue('2026-11');
  const month=within(screen.getByRole('region',{name:'Month view list'}));
  const foot=()=>month.getByText(/^Total /).closest('tr')!;
  expect(foot()).toHaveTextContent('Total Nov 2026₹99,500—₹20,000—₹20,000—₹79,500');
  expect(month.getByText('Sasti OB · 1 line')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-10'}});
  expect(foot()).toHaveTextContent('Total Oct 2026₹1,09,500—₹20,000₹10,000—₹10,000₹99,500');
  fireEvent.change(screen.getByLabelText('Show'),{target:{value:'short'}});
  expect(month.queryByText('RAVI SHARMA')).toBeNull();
  expect(month.getByText('VINOD SINGH')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'Site summary'}));
  fireEvent.click(screen.getByRole('button',{name:'Sasti OB Pending'}));
  const list=within(screen.getByRole('dialog',{name:'Sasti OB · Pending'}));
  expect(list.getByText('ASHA DEVI')).toBeInTheDocument();
  expect(list.getByText('VINOD SINGH')).toBeInTheDocument();
  // A line in the list opens the employee card.
  fireEvent.click(list.getByRole('button',{name:/Open ASHA DEVI/}));
  const card=within(screen.getByRole('dialog',{name:'Salary Advance of ASHA DEVI'}));
  expect(card.getByText(/given at Majri OB, moved since/)).toBeInTheDocument();
});

it('the day book shows the chosen dates with day totals',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<LoanAdvances grant={grant}/>);
  await screen.findByText('RAVI SHARMA');
  fireEvent.click(screen.getByRole('tab',{name:'Day book (date-wise)'}));
  expect(screen.getByLabelText('From')).toHaveValue('2026-11-01');
  const book=within(screen.getByRole('region',{name:'Day book list'}));
  expect(book.getByText('ASHA DEVI')).toBeInTheDocument();
  expect(book.getByText('RAVI SHARMA')).toBeInTheDocument(); // October salary approved on 8 Nov
  expect(book.queryByText('VINOD SINGH')).toBeNull();
  fireEvent.change(screen.getByLabelText('From'),{target:{value:'2026-10-01'}});
  fireEvent.change(screen.getByLabelText('To'),{target:{value:'2026-10-31'}});
  expect(screen.getByText('2 entries · given ₹0 · recovered ₹20,000')).toBeInTheDocument();
});

it('the card changes the EMI for the remaining months and forecloses',async()=>{
  const posts:{url:string;body:Record<string,unknown>}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push({url,body:JSON.parse(String(options.body))});return Response.json({changed:true});}
    return answer();
  }));
  render(<LoanAdvances grant={grant}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open RAVI SHARMA (CMLL101), Loan ₹1,20,000'}));
  const card=within(screen.getByRole('dialog',{name:'Loan of RAVI SHARMA'}));
  expect(card.getByText('In salary sheet')).toBeInTheDocument();
  fireEvent.click(card.getByRole('button',{name:'Change EMI'}));
  const emi=within(card.getByRole('group',{name:'Change EMI'}));
  expect(emi.getByLabelText('From month')).toHaveValue('2026-12');
  fireEvent.change(emi.getByLabelText('New EMI (₹)'),{target:{value:'5000'}});
  expect(emi.getByText('Pending ₹70,000 → 14 instalments of ₹5,000, ending Jan 2028. EMI now ₹10,000.')).toBeInTheDocument();
  const save=emi.getByRole('button',{name:'Save EMI change'});
  expect(save).toBeDisabled();
  fireEvent.change(emi.getByLabelText('Reason'),{target:{value:'Employee request'}});
  fireEvent.click(save);
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({url:expect.stringMatching(new RegExp(`/api/loans/${ID}$`)),body:{action:'emi',from:'2026-12',emi:5000,reason:'Employee request'}});
  expect(await card.findByText('EMI changed to ₹5,000 from Dec 2026.')).toBeInTheDocument();
  fireEvent.click(card.getByRole('button',{name:'Foreclose'}));
  const fc=within(card.getByRole('group',{name:'Foreclose'}));
  fireEvent.change(fc.getByLabelText('Paid by'),{target:{value:'Bank transfer'}});
  expect(fc.getByRole('button',{name:'Foreclose loan'})).toBeDisabled();
  fireEvent.change(fc.getByLabelText('Receipt no. / UTR'),{target:{value:'UTR123'}});
  fireEvent.click(fc.getByRole('button',{name:'Foreclose loan'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1].body).toEqual({action:'foreclose',month:'2026-12',mode:'Bank transfer',ref:'UTR123'});
});

it('the card edits only purpose, dates and remarks once something is recovered, and keeps a refusal visible',async()=>{
  const posts:Record<string,unknown>[]=[];let refuse=true;
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));if(refuse){refuse=false;return Response.json({error:'Saved entry changed. Refresh and try again.'},{status:409});}return Response.json({edited:true});}
    return answer();
  }));
  render(<LoanAdvances grant={grant}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open RAVI SHARMA (CMLL101), Loan ₹1,20,000'}));
  const card=within(screen.getByRole('dialog',{name:'Loan of RAVI SHARMA'}));
  fireEvent.click(card.getByRole('button',{name:'Edit'}));
  const edit=within(card.getByRole('group',{name:'Edit entry'}));
  expect(edit.getByLabelText('Amount (₹)')).toBeDisabled();
  expect(edit.getByLabelText('Instalment / EMI (₹)')).toBeDisabled();
  expect(edit.getByText(/Something is already recovered/)).toBeInTheDocument();
  fireEvent.change(edit.getByLabelText('Purpose'),{target:{value:'House repair'}});
  const save=edit.getByRole('button',{name:'Save changes'});
  expect(save).toBeDisabled();
  fireEvent.change(edit.getByLabelText('Reason for the edit'),{target:{value:'Purpose corrected'}});
  fireEvent.click(save);
  expect(await card.findByRole('alert')).toHaveTextContent('Saved entry changed. Refresh and try again.');
  fireEvent.click(edit.getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toEqual({action:'edit',type:'Loan',purpose:'House repair',sanctionDate:'2026-06-15',issueDate:'2026-06-20',amount:120000,startMonth:'2026-07',remarks:'',
    instalments:12,emi:10000,reason:'Purpose corrected'});
  expect(await card.findByText('Entry edited.')).toBeInTheDocument();
});

it('a new entry finds the person, warns of a loan already running and saves a salary advance split over two months',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);return Response.json({id:ID,name:'RAVI SHARMA',employeeId:'CMLL101',type:body.type,amount:body.amount});}
    if(url.includes('find=')) return Response.json({employees:[{employeeId:'CMLL101',name:'RAVI SHARMA',site:'Majri OB',department:'',designation:'FITTER',status:'ACTIVE'}]});
    return answer();
  }));
  render(<LoanAdvances grant={grant}/>);
  await screen.findByText('RAVI SHARMA');
  fireEvent.click(screen.getByRole('button',{name:/New entry/}));
  const dialog=within(screen.getByRole('dialog',{name:'New loan or advance'}));
  fireEvent.change(dialog.getByLabelText('Employee ID or name'),{target:{value:'CMLL101'}});
  fireEvent.click(dialog.getByRole('button',{name:/Find in Employee Master/}));
  expect(await dialog.findByText(/already has 1 running \(₹70,000 pending\)/)).toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button',{name:'Select RAVI SHARMA (CMLL101)'}));
  const entry=within(dialog.getByRole('form',{name:'Loan or advance form'}));
  fireEvent.change(entry.getByLabelText('Type'),{target:{value:'Salary Advance'}});
  fireEvent.change(entry.getByLabelText('Amount (₹)'),{target:{value:'15000'}});
  fireEvent.change(entry.getByLabelText('Recover in'),{target:{value:'2'}});
  fireEvent.change(entry.getByLabelText("First month's part (₹)"),{target:{value:'9000'}});
  expect(entry.getByText('Dec 2026: ₹9,000 · Jan 2027: ₹6,000 (rest)')).toBeInTheDocument();
  fireEvent.click(entry.getByRole('button',{name:/Save salary advance/}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({employeeId:'CMLL101',type:'Salary Advance',purpose:'',sanctionDate:TODAY,issueDate:TODAY,amount:15000,startMonth:'2026-12',remarks:'',months:2,firstPart:9000});
  expect(await screen.findByText('Salary Advance of ₹15,000 saved for RAVI SHARMA (CMLL101).')).toBeInTheDocument();
});

it('imports the loan report from its own window: the preview shows the next salary month, only ticked lines are saved',async()=>{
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
    return answer([]);
  }));
  render(<LoanAdvances grant={grant}/>);
  expect(await screen.findByText(/No loan or advance yet/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Import from Excel/}));
  fireEvent.change(screen.getByLabelText('Choose loan Excel'),{target:{files:[file]}});
  const preview=await screen.findByRole('dialog',{name:/Import with filter: Loan and Advances/});
  expect(posts[0].lines).toEqual([expect.objectContaining({employeeId:'CMPL101',type:'SALARY ADVANCE',months:{'2026-09':'5000','2026-10':'5000'}})]);
  expect(within(preview).getByText('Nov 2026')).toBeInTheDocument();
  fireEvent.click(within(preview).getByRole('button',{name:/^Import/}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({apply:true,file:'LOAN REPORT.xlsx'});
  expect(await screen.findByText(/1 new loan \/ advance line imported, 0 saved lines overwritten from the sheet: ₹30,000 sanctioned, ₹10,000 already recovered/)).toBeInTheDocument();
});

it('fills the edit form from a saved salary advance split over two months, or over more months at an EMI',async()=>{
  const {draftOf,isSplit}=await import('./LoanAdvances');
  expect(draftOf({type:'Salary Advance',purpose:'',sanctionDate:'2026-11-25',issueDate:'2026-11-28',amount:15000,startMonth:'2026-12',instalments:2,emi:9000,firstPart:9000,remarks:''}))
    .toMatchObject({months:'2',firstPart:'9000',emi:'',amount:'15000'});
  const saved={type:'Salary Advance',purpose:'',sanctionDate:'2026-10-01',issueDate:'2026-10-01',amount:50000,startMonth:'2026-11',instalments:10,emi:5000,firstPart:5000,remarks:''};
  expect(isSplit(saved)).toBe(false);
  expect(draftOf(saved)).toMatchObject({months:'N',instalments:'10',emi:'5000'});
});

/* Approval Master › Loan (owner, 15 Dec 2026): Office HR → RHR → Director; nothing deducted before the Director. */
const waitingAsha:Loan={...asha,approvalStatus:'DIRECTOR',canDecide:true,addedBy:'officehr',
 approval:{route:{officeHr:['officehr'],rhr:['rhr1'],directors:['dir1','dir2']},raisedBy:'officehr',
  trail:[{step:'OFFICE_HR',action:'Raised by Office HR',by:'officehr',at:'2026-12-14T05:00:00Z'},{step:'RHR',action:'Approved',by:'rhr1',at:'2026-12-14T07:00:00Z'}]}};
it('an entry waiting for approval counts nowhere yet, and its approver approves or rejects it from the card',async()=>{
  const d=derive(waitingAsha,SALARY);
  expect([d.status,d.sheet,d.next,d.recovered]).toEqual(['Waiting for Director',0,null,0]);
  expect(monthLine({...waitingAsha,d},'2026-12',SALARY)).toBeNull();
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({decided:true,status:'APPROVED',statusText:'Approved'});}
    return Response.json({loans:[ravi,waitingAsha],today:TODAY,salaryMonth:SALARY,approverOnly:true});
  }));
  render(<LoanAdvances grant={grant}/>);
  expect(await screen.findByText('1 loan / advance entry is waiting for your approval.')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/New entry/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Open the list'}));
  fireEvent.click(within(screen.getByRole('dialog',{name:'Waiting for your approval'})).getByRole('button',{name:/Open ASHA DEVI/}));
  const card=within(screen.getByRole('dialog',{name:'Salary Advance of ASHA DEVI'}));
  const steps=within(card.getByRole('group',{name:'Approval'}));
  expect(steps.getByText(/✓ rhr1/)).toBeInTheDocument();
  expect(steps.getByText('waiting: dir1, dir2')).toBeInTheDocument();
  expect(card.queryByRole('button',{name:'Record recovery'})).toBeNull();
  expect(steps.getByRole('button',{name:'Reject'})).toBeDisabled();
  fireEvent.click(steps.getByRole('button',{name:'Approve'}));
  await waitFor(()=>expect(posts).toEqual([{action:'approve',remark:''}]));
  expect(await card.findByText('Approved. It is deducted from the first deduction month.')).toBeInTheDocument();
});

/* Download with full details (owner, 15 Dec 2026: "need the download option with full details"). */
it('the full details name who raised and approved each step, when (India time) and the time taken; a waiting entry says with whom and how long',()=>{
  const approved:Loan={...waitingAsha,approvalStatus:'APPROVED',canDecide:false,approval:{...waitingAsha.approval!,
    trail:[...waitingAsha.approval!.trail,{step:'DIRECTOR',action:'Approved',by:'dir2',at:'2026-12-15T08:30:00Z'}]}};
  expect(approvalOf(approved)).toMatchObject({approval:'Approved',raisedBy:'officehr',raisedAt:'14-12-2026 10:30',officeHrBy:'officehr (raised it)',
    rhrBy:'rhr1',rhrAt:'14-12-2026 12:30',rhrTook:'2 h',directorBy:'dir2',directorAt:'15-12-2026 14:00',directorTook:'1 d 1 h 30 m',totalTook:'1 d 3 h 30 m'});
  expect(approvalOf(waitingAsha,Date.parse('2026-12-15T07:00:00Z'))).toMatchObject({approval:'Waiting for Director',waitingWith:'dir1, dir2',waitingFor:'1 d'});
  expect(approvalOf(ravi).approval).toBe('Approved (saved before the approval route)');
  const rejected:Loan={...waitingAsha,approvalStatus:'REJECTED',approval:{...waitingAsha.approval!,
    trail:[...waitingAsha.approval!.trail,{step:'DIRECTOR',action:'Rejected',by:'dir1',at:'2026-12-14T09:00:00Z',remark:'Too large'}]}};
  expect(approvalOf(rejected)).toMatchObject({approval:'Rejected',rejectedBy:'dir1 (Director)',rejectReason:'Too large',totalTook:'4 h'});
  const [r]=rows(),line=loanExportLines([r])[0];
  expect(line).toMatchObject({employeeId:'CMLL101',amount:'1,20,000',recovered:'40,000',sheet:'10,000',pending:'70,000',plan:'12 instalments of 10,000 from Jul 2026',status:'Active'});
  expect(line.recoveries).toBe('Jul 2026 10,000 Pulse-II salary; Aug 2026 10,000 Pulse-II salary; Sep 2026 10,000 Pulse-II salary; Oct 2026 10,000 Pulse-II salary');
  expect(Object.keys(line)).toEqual(LOAN_EXPORT_COLUMNS.map(c=>c.key));
});

/** The lines of a sheet under its title lines: the headings are the first line with more than one filled cell. */
const linesOf=(utils:typeof import('xlsx').utils,sheet:import('xlsx').WorkSheet)=>{
  const grid=utils.sheet_to_json<unknown[]>(sheet,{header:1}),at=grid.findIndex(row=>row.filter(cell=>cell!==undefined&&cell!=='').length>1);
  return utils.sheet_to_json<Record<string,unknown>>(sheet,{range:at});
};
it('the workbook has the register with full details, then month by month, recoveries, EMI changes and the approval trail',async()=>{
  const sheets=loanWorkbookSheets(rows(),SALARY);
  expect(sheets.map(s=>s.name)).toEqual(['Register (full details)','Month by month','Recoveries','EMI changes','Approvals']);
  expect(sheets[0].rows).toHaveLength(3);
  expect(sheets[0].rows[0]).toMatchObject({'Employee ID':'CMLL101',Amount:120000,'In salary sheet':10000,Pending:70000});
  const ravis=sheets[1].rows.filter(l=>l['Employee ID']==='CMLL101');
  expect(ravis.map(l=>l.Status).slice(3,6)).toEqual(['Recovered','In salary sheet','Due']);
  expect(sheets[2].rows.filter(l=>l['Employee ID']==='CMLL303').map(l=>l['Recovered by'])).toEqual(['Opening (import)','Pulse-II salary']);
  // The page: Download full details gives the Register's lines as filtered, in one workbook.
  const blobs:Blob[]=[];
  vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:(b:Blob)=>{blobs.push(b);return 'blob:x';},revokeObjectURL:()=>{}}));
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<LoanAdvances grant={grant}/>);
  await within(await screen.findByRole('region',{name:'Loan and advance list'})).findByText('RAVI SHARMA');
  expect(screen.getByRole('toolbar',{name:'Loan and Advances register actions'})).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Type'),{target:{value:'Loan'}});
  fireEvent.click(screen.getByRole('button',{name:/Download full details/}));
  await waitFor(()=>expect(blobs).toHaveLength(1));
  const {read,utils}=await import('xlsx');
  const book=read(new Uint8Array(await blobs[0].arrayBuffer()),{type:'array'});
  expect(book.SheetNames[0]).toBe('Register (full details)');
  expect(linesOf(utils,book.Sheets[book.SheetNames[0]]).map(r=>r.Name)).toEqual(['VINOD SINGH','RAVI SHARMA']);
});

/* The same download on the other tabs (owner, 15 Dec 2026: "add the same download to the other loan tabs"). */
it('month view, site summary and day book each have Print/Export, and their full details start with the tab\'s own lines',async()=>{
  const blobs:Blob[]=[];
  vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:(b:Blob)=>{blobs.push(b);return 'blob:x';},revokeObjectURL:()=>{}}));
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<LoanAdvances grant={grant}/>);
  await screen.findByText('RAVI SHARMA');
  const {read,utils}=await import('xlsx');
  const download=async()=>{
    const before=blobs.length;
    fireEvent.click(screen.getByRole('button',{name:/Download full details/}));
    await waitFor(()=>expect(blobs).toHaveLength(before+1));
    const book=read(new Uint8Array(await blobs[before].arrayBuffer()),{type:'array'});
    const lines=(name:string)=>linesOf(utils,book.Sheets[name]);
    return {names:book.SheetNames,lines};
  };
  const LOAN_SHEETS=['Register (full details)','Month by month','Recoveries','EMI changes','Approvals'];

  fireEvent.click(screen.getByRole('tab',{name:'Month view'}));
  expect(screen.getByRole('toolbar',{name:'Loan and Advances month view actions'})).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Show'),{target:{value:'short'}});
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-10'}});
  let book=await download();
  expect(book.names).toEqual(['Month view Oct 2026',...LOAN_SHEETS]);
  expect(book.lines('Month view Oct 2026').map(l=>l.Name)).toEqual(['VINOD SINGH']);
  expect(book.lines('Month view Oct 2026')[0]).toMatchObject({'Short / missed':10000});
  expect(book.lines('Register (full details)').map(l=>l.Name)).toEqual(['VINOD SINGH']);

  fireEvent.click(screen.getByRole('tab',{name:'Site summary'}));
  expect(screen.getByRole('toolbar',{name:'Loan and Advances site summary actions'})).toBeInTheDocument();
  book=await download();
  expect(book.names[0]).toMatch(/^Site summary /);
  expect(book.lines(book.names[0]).map(l=>l.Site)).toEqual(['Majri OB','Sasti OB']);
  expect(book.lines('Register (full details)').map(l=>l.Name).sort()).toEqual(['ASHA DEVI','RAVI SHARMA','VINOD SINGH']);

  fireEvent.click(screen.getByRole('tab',{name:'Day book (date-wise)'}));
  expect(screen.getByRole('toolbar',{name:'Loan and Advances day book actions'})).toBeInTheDocument();
  book=await download();
  expect(book.names).toEqual(['Day book',...LOAN_SHEETS]);
  expect(book.lines('Register (full details)').map(l=>l.Name).sort()).toEqual(['ASHA DEVI','RAVI SHARMA']);
  // One toolbar a table: the automatic one does not add a second.
  expect(screen.getByRole('region',{name:'Day book list'}).querySelector('table')).toHaveAttribute('data-smart-print','manual');
});

it('the new entry window deletes a running line with nothing recovered for good; a line with recoveries has no Delete',async()=>{
  const posts:{url:string;body:Record<string,unknown>}[]=[];let left=[ravi,asha,vinod];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push({url,body});left=left.filter(l=>l.id!==ASHA);return Response.json({deleted:true});}
    if(url.includes('find=')) return Response.json({employees:[{employeeId:'CMLL202',name:'ASHA DEVI',site:'Sasti OB',department:'',designation:'CLERK',status:'ACTIVE'},
      {employeeId:'CMLL101',name:'RAVI SHARMA',site:'Majri OB',department:'',designation:'FITTER',status:'ACTIVE'}]});
    return answer(left);
  }));
  render(<LoanAdvances grant={grant}/>);
  await screen.findByText('RAVI SHARMA');
  fireEvent.click(screen.getByRole('button',{name:/New entry/}));
  const dialog=within(screen.getByRole('dialog',{name:'New loan or advance'}));
  fireEvent.change(dialog.getByLabelText('Employee ID or name'),{target:{value:'CMLL'}});
  fireEvent.click(dialog.getByRole('button',{name:/Find in Employee Master/}));
  expect(await dialog.findByText('recovered on it: cannot be deleted')).toBeInTheDocument();
  expect(dialog.queryByRole('button',{name:/Delete Loan .* of RAVI SHARMA/})).toBeNull();
  fireEvent.click(dialog.getByRole('button',{name:'Delete Salary Advance ₹15,000 of ASHA DEVI'}));
  const sure=dialog.getByRole('button',{name:'Delete permanently'});
  expect(sure).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Why it is deleted'),{target:{value:'Entered twice'}});
  fireEvent.click(sure);
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({url:expect.stringMatching(new RegExp(`/api/loans/${ASHA}$`)),body:{action:'delete',reason:'Entered twice'}});
  expect(await dialog.findByText('Salary Advance of ₹15,000 of ASHA DEVI (CMLL202) deleted permanently.')).toBeInTheDocument();
  await waitFor(()=>expect(dialog.queryByRole('button',{name:/Delete Salary Advance/})).toBeNull());
});

it('the employee card deletes a line with nothing recovered, after a reason',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({deleted:true});}
    return answer(posts.length?[ravi,vinod]:[ravi,asha,vinod]);
  }));
  render(<LoanAdvances grant={grant}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Open ASHA DEVI/}));
  const actions=within(screen.getByRole('group',{name:'Actions'}));
  fireEvent.click(actions.getByRole('button',{name:'Delete'}));
  const panel=within(screen.getByRole('group',{name:'Delete entry'}));
  fireEvent.change(panel.getByLabelText('Why'),{target:{value:'Wrong person'}});
  fireEvent.click(panel.getByRole('button',{name:'Delete permanently'}));
  await waitFor(()=>expect(posts).toEqual([{action:'delete',reason:'Wrong person'}]));
  expect(await screen.findByText('Salary Advance of ₹15,000 of ASHA DEVI (CMLL202) deleted permanently.')).toBeInTheDocument();
});

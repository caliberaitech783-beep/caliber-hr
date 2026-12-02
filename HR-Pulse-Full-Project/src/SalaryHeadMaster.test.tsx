import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import SalaryHeadMaster from './SalaryHeadMaster';
import OtherMasters,{otherMastersMenus} from './OtherMasters';
import {readSalaryHeadSheet,sampleWorkbook,sheetCategory,sheetDate} from './salaryHeadExcel';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const SITE='30000000-0000-4000-8000-000000000001';
const HEADS=[{code:'BASIC',name:'Basic',type:'Earning',per:'day',order:1,active:true,remark:''},{code:'GOVBASIC',name:'Govt Basic',type:'Earning',per:'day',order:2,active:true,remark:''},
 {code:'FOODALLOWANCE',name:'Food Allowance',type:'Earning',per:'day',order:3,active:true,remark:''}] as const;
const config=(canManageHeads=true)=>({heads:HEADS,sites:[{id:SITE,name:'Dudhichua East OB'}],skills:[{code:'A',label:'A – Unskilled'},{code:'B',label:'B – Semi-Skilled'},{code:'C',label:'C – Skilled'},{code:'D',label:'D – Highly Skilled'}],
 today:'2026-12-02',canManageHeads});
const entry={id:'e1',entryNo:'SHM/26-27/000007',scope:'site',siteId:SITE,site:'Dudhichua East OB',category:'C',employeeId:'',employeeNumber:'',name:'',effectiveFrom:'2026-04-01',arrearFrom:'',
 heads:{BASIC:'1387',GOVBASIC:'BASIC',FOODALLOWANCE:'150'},remark:'',addedBy:'hr',addedAt:'2026-04-02T00:00:00Z',cancelledBy:'',cancelledAt:null,cancelReason:'',inForce:true};

it('is a menu of Other Masters',()=>{
  expect(otherMastersMenus).toContain('Salary Head Master');
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(config())));
  render(<OtherMasters grant={'a'.repeat(43)} menu="Salary Head Master" onMenu={()=>{}}/>);
  expect(screen.getByRole('heading',{name:'Salary Head Master'})).toBeInTheDocument();
});

it('fills a site and category from the previous values, evaluates formulas and saves only the site set',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);return Response.json({saved:true,entryNo:'SHM/26-27/000008'});}
    if(url.includes('entries=site'))return Response.json({entries:[entry]});
    return Response.json(config());
  }));
  render(<SalaryHeadMaster grant={'a'.repeat(43)}/>);
  const grid=await screen.findByRole('region',{name:'Salary heads of the site and category'});
  // Previous: BASIC 1387, GOVBASIC = BASIC, food 150 → 2924.
  expect(await within(grid).findAllByText('2,924')).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('New value of Basic'),{target:{value:'1409'}});
  expect(within(grid).getByText('2,968')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Salary Effective Date'),{target:{value:'2026-10-01'}});
  fireEvent.change(screen.getByLabelText('Arrear Effective Date'),{target:{value:'2026-10-01'}});
  fireEvent.click(screen.getByRole('button',{name:'Save site values'}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({action:'site',siteId:SITE,category:'C',effectiveFrom:'2026-10-01',arrearFrom:'2026-10-01',remark:'',heads:{BASIC:'1409',GOVBASIC:'BASIC',FOODALLOWANCE:'150'}});
  expect(await screen.findByRole('status')).toHaveTextContent('Every HPC person of category C there takes these values');
});

it('a formula error shows under the value',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('entries=')?Response.json({entries:[]}):Response.json(config())));
  render(<SalaryHeadMaster grant={'a'.repeat(43)}/>);
  fireEvent.change(await screen.findByLabelText('New value of Govt Basic'),{target:{value:'BASIC * 2'}});
  expect(screen.getByText('BASIC has no value')).toBeInTheDocument();
});

it('head office adds a head; a site login only reads them',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({saved:true,heads:[...HEADS,{code:'HRA',name:'House Rent',type:'Earning',per:'month',order:4,active:true,remark:''}]});}
    return url.includes('entries=')?Response.json({entries:[]}):Response.json(config());
  }));
  render(<SalaryHeadMaster grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Salary Heads'}));
  fireEvent.change(screen.getByLabelText('Salary head name'),{target:{value:'House Rent'}});
  fireEvent.change(screen.getByLabelText('Word for Formula'),{target:{value:'HRA'}});
  fireEvent.change(screen.getByLabelText('Per'),{target:{value:'month'}});
  fireEvent.click(screen.getByRole('button',{name:'Add head'}));
  await waitFor(()=>expect(posts).toEqual([{action:'head',isNew:true,code:'HRA',name:'House Rent',type:'Earning',per:'month',remark:''}]));
  expect(await screen.findByText('HRA',{selector:'code'})).toBeInTheDocument();
});

it('a site login sees no Add head form',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('entries=')?Response.json({entries:[]}):Response.json(config(false))));
  render(<SalaryHeadMaster grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Salary Heads'}));
  expect(screen.queryByRole('button',{name:'Add head'})).toBeNull();
  expect(screen.getByText(/Only a head office login/)).toBeInTheDocument();
});

it('the import sample reads back, by Word for Formula or head name',async()=>{
  expect(sheetDate('01-10-2026')).toBe('2026-10-01');
  expect(sheetDate('1 Oct 2026')).toBe('2026-10-01');
  expect(sheetCategory('C – Skilled')).toBe('C');
  expect(sheetCategory('Semi Skilled')).toBe('B');
  const {lines,unused}=await readSalaryHeadSheet(await sampleWorkbook([...HEADS]),[...HEADS]);
  expect(unused).toEqual([]);
  expect(lines).toEqual([{row:2,site:'Dudhichua East OB',category:'C',effectiveFrom:'2026-10-01',arrearFrom:'2026-10-01',remark:'VDA revision Oct 2026',
    heads:{BASIC:'1409',GOVBASIC:'BASIC',FOODALLOWANCE:'150'}}]);
  const {utils,write}=await import('xlsx');
  const sheet=utils.aoa_to_sheet([['Site','Category','Effective From','Basic','PF'],['Majri OB','B','2026-10-01',1375,12]]);
  const book=utils.book_new();utils.book_append_sheet(book,sheet,'S');
  const read=await readSalaryHeadSheet(write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer,[...HEADS]);
  expect(read.unused).toEqual(['PF']);
  expect(read.lines[0].heads).toEqual({BASIC:'1375'});
});

it('the payslip names the Salary Head Master lines and their rates',async()=>{
  const {default:Payslip}=await import('./Payslip');
  render(<Payslip slip={{paidDays:26,days:30,month:'2026-11',gross:43134,withheld:265,net:42869,employee:{name:'PRINCE KUMAR',code:'CMPL19451'},
    earnings:{basic:36634,head_FOODALLOWANCE:3900,allowance:0},deductions:{head_CANTEEN:200,pf:0},rates:{basic:1409,head_FOODALLOWANCE:150},
    salaryHeads:{rule:'Dudhichua East OB · category C',lines:[{code:'BASIC',name:'Basic',type:'Earning',per:'day',value:1409},{code:'GOVBASIC',name:'Govt Basic',type:'Reference',per:'day',value:1409},
      {code:'FOODALLOWANCE',name:'Food Allowance',type:'Earning',per:'day',value:150},{code:'CANTEEN',name:'Canteen',type:'Deduction',per:'month',value:200}]}}}/>);
  const food=screen.getByText('Food Allowance').closest('tr')!;
  expect(food).toHaveTextContent('150');
  expect(food).toHaveTextContent('3,900');
  expect(screen.getByText('Canteen').closest('tr')).toHaveTextContent('200');
  expect(screen.queryByText('Govt Basic')).toBeNull();
});

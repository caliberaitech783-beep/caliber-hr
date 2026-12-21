import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import SalaryIncrement from './SalaryIncrement';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
const line=(extra:object)=>({employeeNumber:'6667',employeeId:'CMLL6667',name:'Sumant Kumar',site:'Majri OC',designation:'Clerk',skill:'',scheme:'NON',unit:'month',
 oldAmount:30000,newAmount:30900,increase:900,increaseMonth:900,arrearAmount:1800,arrearWorked:1800,pfArrear:216,esiArrear:0,esiNote:'',ok:true,...extra});
const saved={id:'11111111-1111-1111-1111-111111111111',requestId:'r1',no:'INC/26-27/000001',employeeNumber:'6667',employeeId:'CMLL6667',name:'Sumant Kumar',site:'Majri OC',designation:'Clerk',
 skill:'',salaryType:'NON',incType:'percent',incValue:3,unit:'month',oldAmount:30000,newAmount:30900,effectiveDate:'2026-12-01',effectiveMonth:'2026-12',arrearFrom:'2026-10-01',
 arrearMonth:'2026-12',arrearAmount:1800,arrearTyped:false,pfArrear:216,esiArrear:0,esiNote:'',remark:'Annual increment 2026',status:'RHR',statusText:'Waiting for RHR',step:'RHR',
 trail:[],createdBy:'sitehr',createdAt:'2026-12-09T05:00:00Z',appliedAt:null,applied:null};
const person={employeeId:'CMLL6667',name:'Sumant Kumar',site:'Majri OC',designation:'Clerk',department:'Accounts',status:'ACTIVE',salaryType:'SITE_STAFF',skill:'',current:30000};
let posts:{path:string;body:Record<string,unknown>}[]=[];
beforeEach(()=>{posts=[];vi.mocked(api).mockImplementation(async(_g,path,method,body)=>{
 if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
 if(path.startsWith('salary-increments?view=people')){posts.push({path,body:{}});return {people:path.includes('CMLL6667')?[person]:[]};}
 if(path==='salary-increments?view=approval')return {role:'RHR',increments:[saved]};
 if(path==='salary-increments'&&method==='POST'){const b=body as Record<string,unknown>;posts.push({path,body:b});
  if(b.action==='preview')return {lines:[line({}),line({employeeNumber:'7002',employeeId:'CMLL7002',name:'Hari Ram',ok:false,reason:'Salary type is HPC (Daily rate) in Employee Master'})],totals:{employees:1,increaseMonth:900,arrear:1800,pf:216,esi:0}};
  if(b.action==='approve')return {ok:true,status:'DIRECTOR',count:1,applied:0};
  return {saved:true,no:'INC/26-27/000002',employees:1,status:'RHR'};}
 throw new Error('unexpected '+path);});});

it('works out the increment on the server, shows the lines and sends it to RHR',async()=>{
 render(<SalaryIncrement grant="g" actor="viratsingh"/>);
 expect(await screen.findByDisplayValue('RHR')).toBeInTheDocument();
 for(const tab of ['Increment','Approval','Register','Employee Details','Summary','Increment History','Rule Book'])expect(screen.getByRole('tab',{name:tab})).toBeInTheDocument();
 expect(screen.getByText(/only after Director approval/)).toBeInTheDocument();
 expect(screen.getByText('Enter an Employee ID, or select the Site / Project to see employees.')).toBeInTheDocument();
 fireEvent.change(await screen.findByLabelText(/Site \/ Project/),{target:{value:'s1'}});
 fireEvent.change(screen.getByLabelText(/^Increment \(/),{target:{value:'3'}});
 fireEvent.change(screen.getByLabelText(/Arrear from/),{target:{value:'2026-10-01'}});
 const row=(await screen.findByText('CMLL6667',{},{timeout:3000})).closest('tr')!;
 for(const t of ['₹30,000','₹30,900','₹900','₹216'])expect(within(row).getAllByText(t).length).toBeGreaterThan(0);
 expect(screen.getByText(/Salary type is HPC/)).toBeInTheDocument();
 expect(screen.getByText(/1 employee · increase ₹900 a month · arrears ₹1,800/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save & submit to RHR'}));
 expect(await screen.findByText(/INC\/26-27\/000002: 1 employee sent to RHR/)).toBeInTheDocument();
 const save=posts.find(p=>p.body.action==='save')!.body;
 expect(save).toMatchObject({site:'s1',salaryType:'NON',incType:'percent',value:'3',arrearFrom:'2026-10-01',draft:false});
});

it('fetches the amount from a typed % and the % from a typed amount, and saves the box typed in (21 Dec 2026)',async()=>{
 render(<SalaryIncrement grant="g" actor="viratsingh"/>);
 fireEvent.change(await screen.findByLabelText(/Site \/ Project/),{target:{value:'s1'}});
 const percent=screen.getByLabelText(/^Increment \(%\)/) as HTMLInputElement,amount=()=>screen.getByLabelText(/^Increment amount \(₹ a month\)/) as HTMLInputElement;
 fireEvent.change(percent,{target:{value:'3'}});
 const row=(await screen.findByText('CMLL6667',{},{timeout:3000})).closest('tr')!;
 expect(within(row).getByText('3%')).toBeInTheDocument();
 await waitFor(()=>expect(amount().value).toBe('900'));
 fireEvent.change(amount(),{target:{value:'950'}});
 expect((screen.getByLabelText('Increment type') as HTMLSelectElement).value).toBe('amount');
 await waitFor(()=>expect(posts.some(p=>p.body.action==='preview'&&p.body.incType==='amount'&&p.body.value==='950')).toBe(true));
 await waitFor(()=>expect(percent.value).toBe('3'));
 fireEvent.click(screen.getByRole('button',{name:'Save draft'}));
 await waitFor(()=>expect(posts.find(p=>p.body.action==='save')?.body).toMatchObject({incType:'amount',value:'950',draft:true}));
});

it('fetches the name and Salary Type from the Employee ID and works out the % at once (21 Dec 2026)',async()=>{
 render(<SalaryIncrement grant="g" actor="viratsingh"/>);
 fireEvent.change(await screen.findByLabelText(/^Employee ID/),{target:{value:'cmll6667'}});
 await waitFor(()=>expect((screen.getByLabelText('Employee name') as HTMLInputElement).value).toBe('Sumant Kumar'),{timeout:3000});
 expect(screen.getByText(/Clerk · Majri OC · present gross ₹30,000/)).toBeInTheDocument();
 expect((screen.getByLabelText(/^Salary Type/) as HTMLSelectElement).value).toBe('SITE_STAFF');
 expect(posts.some(p=>p.path.includes('view=people&employee=CMLL6667&date='))).toBe(true);
 // No waiting for the server's lines: the % stands as soon as the amount is typed, and the amount as soon as the % is.
 fireEvent.change(screen.getByLabelText(/^Increment amount/),{target:{value:'6000'}});
 expect((screen.getByLabelText(/^Increment \(%\)/) as HTMLInputElement).value).toBe('20');
 fireEvent.change(screen.getByLabelText(/^Increment \(%\)/),{target:{value:'22.23'}});
 expect((screen.getByLabelText(/^Increment amount/) as HTMLInputElement).value).toBe('6669');
 fireEvent.change(screen.getByLabelText(/^Employee ID/),{target:{value:'CMLL9'}});
 expect(await screen.findByText(/Not in Employee Master, has left, or is outside your sites/,{},{timeout:3000})).toBeInTheDocument();
 expect((screen.getByLabelText('Employee name') as HTMLInputElement).value).toBe('');
});

it('lets the RHR approve the ticked lines',async()=>{
 render(<SalaryIncrement grant="g" actor="viratsingh"/>);
 fireEvent.click(screen.getByRole('tab',{name:'Approval'}));
 fireEvent.click(await screen.findByRole('checkbox',{name:'Pick Sumant Kumar'}));
 fireEvent.click(screen.getByRole('button',{name:/^Approve/}));
 await waitFor(()=>expect(posts.some(p=>p.body.action==='approve')).toBe(true));
 expect(posts.find(p=>p.body.action==='approve')!.body.ids).toEqual([saved.id]);
 expect(await screen.findByText(/passed to the Directors/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:'Rule Book'}));
 expect(screen.getByText(/What the Director's approval changes/)).toBeInTheDocument();
});

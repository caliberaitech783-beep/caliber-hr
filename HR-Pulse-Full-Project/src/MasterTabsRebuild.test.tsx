import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import LeaveMaster from './LeaveMaster';
import PaidTrainingMaster,{daysInMonth,trainingMonths} from './PaidTrainingMaster';
import WorkingHourMaster from './WorkingHourMaster';
import {exceptionState} from './BiometricExceptionMaster';
import {setWorkingHours} from '../server/working-hours.mjs';

/* The four Master Configuration tabs rebuilt on 12 Dec 2026 (owner: "rebuild all this 4 tabs"). */
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();setWorkingHours(undefined);});
const grant='a'.repeat(43);

it('Biometric Exception: an entry is On the list, Ending soon within 7 days, Ended after its To date, or Removed',()=>{
 const entry=(toDate:string,removedAt:string|null=null)=>({id:'1',employeeId:'CMLL1',name:'ONE',site:'',department:'',designation:'',fromDate:'2026-11-01',toDate,reason:'',addedBy:'',addedAt:'',removedBy:'',removedAt,removeReason:''});
 expect(exceptionState(entry(''),'2026-12-12')).toBe('On the list');
 expect(exceptionState(entry('2026-12-30'),'2026-12-12')).toBe('On the list');
 expect(exceptionState(entry('2026-12-19'),'2026-12-12')).toBe('Ending soon');
 expect(exceptionState(entry('2026-12-12'),'2026-12-12')).toBe('Ending soon');
 expect(exceptionState(entry('2026-12-11'),'2026-12-12')).toBe('Ended');
 expect(exceptionState(entry('',' 2026-12-01T00:00:00Z'),'2026-12-12')).toBe('Removed');
});

it('Paid Training: a month shows only the days and amount inside it, and the totals follow the filters',async()=>{
 expect(trainingMonths('2026-11-28','2027-01-02')).toEqual(['2026-11','2026-12','2027-01']);
 expect(daysInMonth({fromDate:'2026-11-28',toDate:'2026-12-03',days:6},'2026-11')).toBe(3);
 expect(daysInMonth({fromDate:'2026-11-28',toDate:'2026-12-03',days:6},'2026-12')).toBe(3);
 expect(daysInMonth({fromDate:'2026-11-28',toDate:'2026-12-03',days:6},'2027-01')).toBe(0);
 expect(daysInMonth({fromDate:'2026-11-28',toDate:'2026-12-03',days:6},'')).toBe(6);
 const form=(id:string,name:string,site:string,fromDate:string,toDate:string,days:number,rate:number)=>({id,employeeId:'CMLL'+id,name,site,department:'',designation:'DRIVER',trainingType:'Induction',vehicle:'',trainer:'T',
  fromDate,toDate,days,rate,amount:days*rate,remarks:'',addedBy:'hr',addedAt:'2026-12-01T10:00:00Z',cancelledBy:'',cancelledAt:null,cancelReason:''});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({today:'2026-12-12',forms:[form('1','ONE','Majri OB','2026-11-28','2026-12-03',6,500),form('2','TWO','Sasti OC','2026-12-08','2026-12-09',2,750)]})));
 render(<PaidTrainingMaster grant={grant}/>);
 const totals=within(screen.getByLabelText('Totals of the lines shown'));
 await waitFor(()=>expect(totals.getByText('Amount').nextElementSibling).toHaveTextContent('₹4,500.00'));
 expect(totals.getByText('Training days').nextElementSibling).toHaveTextContent('8');
 fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
 expect(totals.getByText('Training forms').nextElementSibling).toHaveTextContent('1');
 expect(totals.getByText('Training days in November 2026').nextElementSibling).toHaveTextContent('3');
 expect(totals.getByText('Amount in November 2026').nextElementSibling).toHaveTextContent('₹1,500.00');
 const table=within(screen.getByRole('region',{name:'Paid training list'}));
 expect(table.queryByText('TWO')).toBeNull();
 expect(table.getByText('of 6')).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Month'),{target:{value:''}});
 // The list names a site the final way (owner, 18 Dec 2026): Site Master's "Sasti OC" is Sasti OB.
 fireEvent.change(screen.getByLabelText('Site'),{target:{value:'Sasti OB'}});
 expect(totals.getByText('Amount').nextElementSibling).toHaveTextContent('₹1,500.00');
 expect(table.queryByText('ONE')).toBeNull();
});

it('Working Hour: a remark is changed on hours that are on, with the same record and version',async()=>{
 const rows=[{id:'a',kind:'workingHours',code:'8',name:'8 hours',data:{remarks:'General'},status:'ACTIVE',version:4,updated_at:''},{id:'b',kind:'workingHours',code:'11',name:'11 hours',data:{remarks:''},status:'INACTIVE',version:1,updated_at:''}];
 const calls:{url:string;method:string;body?:unknown}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{calls.push({url,method:options?.method||'GET',body:options?.body?JSON.parse(String(options.body)):undefined});return Response.json({rows,total:rows.length});}));
 render(<WorkingHourMaster grant={grant} module={{title:'',menu:'',fields:[],canWrite:true}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit remark of 8 hours'}));
 // Hours that are switched off have no Edit remark: saving the record would switch them on.
 expect(screen.queryByRole('button',{name:'Edit remark of 11 hours'})).toBeNull();
 fireEvent.change(screen.getByLabelText('Remark of 8 hours'),{target:{value:' Day shift '}});
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(calls.some(call=>call.method==='PUT')).toBe(true));
 expect(calls.find(call=>call.method==='PUT')).toMatchObject({url:expect.stringMatching(/records\/workingHours\/a$/),body:{code:'8',remarks:'Day shift',version:4}});
 expect(await screen.findByRole('status')).toHaveTextContent('Remark of 8 hours saved.');
});

it('Holiday & Leave: drafts are flagged on the Overview and the tab, holidays are drawn by month with the same actions',async()=>{
 const row=(id:string,kind:string,name:string,data:Record<string,unknown>,status='ACTIVE')=>({id,kind,code:name.toUpperCase().replace(/\W+/g,'-'),name,data,status,version:1,updated_at:'2026-12-01T10:00:00Z'});
 const holidays=[row('h2','holidays','Republic Day',{date:'2099-01-26',holidayType:'National'}),row('h1','holidays','New Year',{date:'2099-01-01'},'PENDING'),row('h3','holidays','Holi',{date:'2099-03-10'})];
 const allocations=[row('a1','leaveAllocations','Good',{allocated:10,used:4,reserved:1,balance:5}),row('a2','leaveAllocations','Draft',{__importDraft:'true',__importIssue:'Employee: no active record matches'})];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('/lookups')?[]:url.includes('holiday-groups')?[]:url.includes('records/holidays')?{rows:holidays,total:3,page:1,pageSize:50}:url.includes('records/leaveAllocations')?{rows:allocations,total:2,page:1,pageSize:50}:{rows:[],total:0,page:1,pageSize:50})));
 const module={title:'Holidays',menu:'Holiday & Leave',canWrite:true,fields:[{key:'code',label:'Code',type:'text',required:true},{key:'name',label:'Name',type:'text',required:true}]};
 render(<LeaveMaster grant={grant} config={{holidays:module,leaveAllocations:{...module,title:'Leave Allocation'}}} actor="hr" canApprove={false} notice={()=>{}}/>);
 expect(await screen.findByText('1 allocation draft needs review')).toBeInTheDocument();
 expect(within(screen.getByRole('list',{name:'Upcoming holidays'})).getAllByRole('listitem').map(item=>item.querySelector('strong')!.textContent)).toEqual(['Republic Day','Holi']);
 // The badge is not part of the tab's name.
 expect(screen.getByRole('button',{name:'Leave Allocation'})).toHaveTextContent('Leave Allocation1');
 fireEvent.click(screen.getByRole('button',{name:'Holidays'}));
 const list=await screen.findByRole('list',{name:'Holidays'});
 await waitFor(()=>expect(within(list).getAllByRole('listitem')).toHaveLength(3));
 expect(within(list).getAllByRole('heading').map(heading=>heading.textContent)).toEqual(['January 2099','March 2099']);
 const first=within(list).getAllByRole('listitem')[0];
 expect(first).toHaveTextContent('New Year');
 expect(within(first).getByText('Awaiting approval')).toBeInTheDocument();
 expect(within(first).getByRole('button',{name:'View'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Add holiday'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Import Excel'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Leave Allocation'}));
 expect(await screen.findByText('Needs review')).toBeInTheDocument();
 expect(screen.getByText('Employee: no active record matches')).toBeInTheDocument();
 expect(screen.getByRole('img',{name:'4 used and 1 pending of 10'})).toBeInTheDocument();
});

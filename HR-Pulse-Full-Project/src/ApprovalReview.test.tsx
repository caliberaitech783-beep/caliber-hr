import {it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {Approvals} from './Modules';
afterEach(()=>{vi.unstubAllGlobals();cleanup();});
for(const actor of ['reviewer','viewer'])it(`readable employee details and approval permission for ${actor}`,async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify([{id:'1',kind:'employees',code:'E1',name:'Test Employee',state:'PENDING',stage:0,approvers:['reviewer'],requested_by:'maker',history:[],data:{officeData:{'Full Name *':'Test Person','Department *':'HR'}}}])));
 render(<Approvals grant="test" actor={actor} kind="employees" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 expect(screen.getByRole('form',{name:'Editable joining review form'})).toBeTruthy();expect((screen.getByLabelText('Full Name *') as HTMLInputElement).value).toBe('Test Person');expect(screen.queryByText('officeData')).toBeNull();
 expect((screen.getByRole('button',{name:'Approve'}) as HTMLButtonElement).disabled).toBe(actor!=='reviewer');
});
for(const completed of [true,false])it(`separates completed forms: ${completed}`,async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify(['PENDING','APPROVED'].map((state,i)=>({id:String(i),kind:'employees',code:state+'-code',name:state,state,stage:0,approvers:['reviewer'],requested_by:'maker',history:[],data:{}})))));
 render(<Approvals grant="test" actor="reviewer" kind="employees" completed={completed} notice={()=>{}}/>);
 await screen.findByText(completed?/APPROVED-code/:/PENDING-code/);
 expect(screen.queryByText(completed?/PENDING-code/:/APPROVED-code/)).toBeNull();
 if(completed){expect(screen.queryByRole('columnheader',{name:'Offer Letter'})).toBeNull();expect(screen.queryByRole('button',{name:'View Offer Letter'})).toBeNull();expect(screen.getByRole('columnheader',{name:'Confirmation Letter'})).toBeTruthy();expect(screen.getByRole('button',{name:'View Appointment Letter'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'View Appointment Letter'}));expect(document.querySelectorAll('.employee-letter-page')).toHaveLength(3);expect(screen.queryByRole('menuitem',{name:/Download as Excel/})).toBeNull();}
});

// Completed Form › Delete Permanently erased an employee without any OTP: gone (owner, 21 Dec 2026). An employee is
// deleted only from Employee Master, by the RHR with the owners' OTP (EmployeeDelete.test.tsx).
it('has no permanent deletion on Completed Form, even when an older server offers it',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify([{id:'1',kind:'employees',code:'E1',name:'Site Employee',state:'APPROVED',stage:0,approvers:[],requested_by:'maker',history:[],data:{},can_permanent_delete:true}])));
 render(<Approvals grant="test" actor="admin" kind="employees" completed notice={()=>{}}/>);
 await screen.findByText('Site Employee');
 expect(screen.queryByRole('columnheader',{name:'Delete Permanently'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Delete Permanently'})).toBeNull();
});


/* Owner, 21 Nov 2026: Completed Form asks for every approved employee in the user's sites; Employee Verify asks
   only for employee forms, so other requests never hide them. */
for(const [completed,path] of [[true,'/api/approvals/completed-employees'],[false,'/api/approvals/employees'],[undefined,'/api/approvals/employees']] as const)it(`employee list ${String(completed)} reads ${path}`,async()=>{
 const urls:string[]=[];
 vi.stubGlobal('fetch',async(url:string)=>{urls.push(String(url));return new Response('[]');});
 render(<Approvals grant="test" actor="reviewer" kind="employees" completed={completed} notice={()=>{}}/>);
 await screen.findByRole('button',{name:/Refresh/});
 await vi.waitFor(()=>expect(urls.length).toBeGreaterThan(0));
 expect(new URL(urls[0],'http://x').pathname).toBe(path);
 if(completed)expect(screen.getByText(/Every fully approved employee in your sites/)).toBeTruthy();
});

for(const completed of [false,true])it('shows and sorts by site after Record on '+(completed?'Completed Form':'Employee Verify'),async()=>{
 const rows=[{siteId:'WCL-SASTI · Sasti OC'},{officeData:{'Site *':'Jayant OB West'}}].map((data,i)=>({
  id:String(i),kind:'employees',code:'E'+i,name:'Employee '+i,state:completed?'APPROVED':'PENDING',stage:0,approvers:['reviewer'],requested_by:'maker',history:[],data
 }));
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify(rows)));
 render(<Approvals grant="test" actor="reviewer" kind="employees" completed={completed} notice={()=>{}}/>);
 await screen.findByText('Sasti OB');
 expect(screen.getAllByRole('columnheader').slice(0,3).map(h=>h.textContent)).toEqual(['Record','Site Name','Submitted By']);
 fireEvent.click(screen.getByRole('button',{name:/Site Name/i}));
 const first=screen.getAllByRole('row')[1] as HTMLTableRowElement;
 expect(first.cells[0].textContent).toContain('E1');
 expect(first.cells[1].textContent).toBe('Jayant OB');
});

/* The approvals pop-up's Open full form (owner, 28 Dec 2026): Employee Verify opens that employee's review form by itself. */
it('opens the review form of the approval it is given, reading the list once',async()=>{
 const rows=['1','2'].map(id=>({id,kind:'employees',code:'E'+id,name:'Employee '+id,state:'PENDING',stage:0,approvers:['reviewer'],requested_by:'maker',history:[],data:{officeData:{'Full Name *':'Person '+id}}}));
 const fetched=vi.fn(async()=>new Response(JSON.stringify(rows)));vi.stubGlobal('fetch',fetched);
 const opened=vi.fn();
 render(<Approvals grant="test" actor="reviewer" kind="employees" completed={false} openId="2" onOpened={opened} notice={()=>{}}/>);
 expect(await screen.findByRole('heading',{name:'E2 · Employee 2'})).toBeTruthy();
 expect((screen.getByLabelText('Full Name *') as HTMLInputElement).value).toBe('Person 2');
 expect(opened).toHaveBeenCalledTimes(1);expect(fetched).toHaveBeenCalledTimes(1);
});
it('says so when the approval it is given is no longer in the list',async()=>{
 vi.stubGlobal('fetch',async()=>new Response('[]'));
 const notice=vi.fn(),opened=vi.fn();
 render(<Approvals grant="test" actor="reviewer" kind="employees" completed={false} openId="9" onOpened={opened} notice={notice}/>);
 await vi.waitFor(()=>expect(opened).toHaveBeenCalled());
 expect(notice).toHaveBeenCalledWith(expect.stringMatching(/no longer waiting/));
 expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows the transfer employee by name in the sortable list and review heading, keeping the reason separate',async()=>{
 const base={kind:'employeeTransfers',name:'Manpower shortage',state:'PENDING',stage:0,approvers:['reviewer'],requested_by:'maker',history:[]};
 const transfers=[
  {...base,id:'1',code:'TR01/CMLL101',data:{employeeName:'Zoya Patel',registerId:'reg1',toDesignation:'Helper'}},
  {...base,id:'2',code:'TR02/CMLL102',data:{employeeId:'CMLL102 · Ajay Kumar',toDesignation:'Operator'}},
  {...base,id:'3',code:'TR03/CMLL103',data:{employeeId:'internal-id'}}
 ];
 vi.stubGlobal('fetch',async()=>Response.json(transfers));
 render(<Approvals grant="test" actor="reviewer" kind="employeeTransfers" notice={()=>{}}/>);
 const heading=await screen.findByRole('columnheader',{name:/Employee Name/i});
 expect(screen.getByRole('cell',{name:'Zoya Patel'})).toBeVisible();
 expect(screen.getByRole('cell',{name:'Name unavailable'})).toBeVisible();
 expect(screen.getAllByText('Manpower shortage')).toHaveLength(3);
 fireEvent.click(heading.querySelector('button')!);
 expect(screen.getAllByRole('row')[1]).toHaveTextContent('Ajay Kumar');
 fireEvent.click(screen.getAllByRole('button',{name:'Review'})[0]);
 expect(screen.getByRole('dialog',{name:/Ajay Kumar.*TR02.*Manpower shortage/})).toBeVisible();
 expect(screen.getByRole('button',{name:'Approve'})).toBeEnabled();
 expect(screen.getByRole('button',{name:'Reject'})).toBeDisabled();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Check the destination'}});
 expect(screen.getByRole('button',{name:'Reject'})).toBeEnabled();
});

it('splits Employee Verify, searches across pages and keeps searches separate',async()=>{
 const pending=Array.from({length:202},(_,i)=>({id:String(i),kind:'employees',code:'EMP'+i,name:'Sample '+i,state:'PENDING',stage:0,approvers:['pm'],requested_by:'maker',history:[],data:{}}));
 const rejected=[1,2].map(i=>({...pending[0],id:'r'+i,code:'REJ'+i,state:'REJECTED',history:[{actor:'lead',decision:'REJECTED',stage:1,comments:'Reason '+i,at:'2026-12-0'+i+'T08:00:00Z'}]}));
 vi.stubGlobal('fetch',async()=>Response.json([...pending,...rejected]));
 render(<Approvals grant="test" actor="maker" kind="employees" completed={false} notice={()=>{}}/>);
 await screen.findByText('EMP0');
 expect(screen.queryByText('REJ1')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Next'}));
 expect(screen.getByText('EMP50')).toBeTruthy();
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'EMP201'}});
 expect(screen.getByText('EMP201')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:/Rejected 2/}));
 expect(screen.queryByText('EMP201')).toBeNull();
 expect(screen.getAllByRole('row')[1]).toHaveTextContent('Reason 2');
 expect(screen.getByRole('searchbox')).toHaveValue('');
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'REJ1'}});
 expect(screen.queryByText('REJ2')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/Pending 202/}));
 expect(screen.getByRole('searchbox')).toHaveValue('EMP201');
 expect(screen.getByText('EMP201')).toBeTruthy();
});

import {it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {Approvals,Records} from './Modules';
import LeaveRequestBotLinks from './LeaveRequestBotLinks';
afterEach(()=>{vi.unstubAllGlobals();cleanup();});

it('offers single and bulk deletion for leave drafts and confirms the server selection',async()=>{
 const siteId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const draft={id:'11111111-1111-4111-8111-111111111111',version:1};
 const rows=[
  {...draft,code:'LR-1',name:'Draft leave',status:'DRAFT',data:{}},
  {id:'22222222-2222-4222-8222-222222222222',version:2,code:'LR-2',name:'Approved leave',status:'APPROVED',data:{}}
 ];
 const deletes:unknown[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/preview'))return Response.json({records:[draft]});
  if(url.endsWith('/confirm')){deletes.push(JSON.parse(String(init?.body)));return Response.json({deleted:1});}
  return Response.json(url.endsWith('/lookups')?[{id:siteId,kind:'sites',code:'WCL-SASTI',name:'Sasti OC'}]:{rows,total:2,page:1,pageSize:50});
 });
 render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'}]} notice={()=>{}}/>);
 expect(await screen.findAllByRole('button',{name:/^Delete$/})).toHaveLength(1);
 fireEvent.change(screen.getByLabelText('Site / Office'),{target:{value:siteId}});
 fireEvent.click(await screen.findByRole('button',{name:'More'}));
 const deleteDrafts=screen.getByRole('button',{name:'Delete all drafts'}) as HTMLButtonElement;
 await waitFor(()=>expect(deleteDrafts.disabled).toBe(false));
 fireEvent.click(deleteDrafts);
 expect(await screen.findByText('all draft leave requests at Sasti OB')).toBeTruthy();
 expect((screen.getByRole('button',{name:'Delete permanently'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Type DELETE to confirm'),{target:{value:'DELETE'}});
 fireEvent.click(screen.getByRole('button',{name:'Delete permanently'}));
 await waitFor(()=>expect(deletes).toEqual([{records:[draft],siteId}]));
});

it('offers a separate all-leave purge with a stronger confirmation phrase',async()=>{
 const siteId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const approved={id:'22222222-2222-4222-8222-222222222222',version:2};
 const calls:{url:string;body:unknown}[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/all-preview'))return Response.json({records:[approved]});
  if(url.endsWith('/all-confirm')){calls.push({url,body:JSON.parse(String(init?.body))});return Response.json({deleted:1});}
  return Response.json(url.endsWith('/lookups')?[{id:siteId,kind:'sites',code:'WCL-SASTI',name:'Sasti OC'}]:{rows:[],total:0,page:1,pageSize:50});
 });
 render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'}]} notice={()=>{}}/>);
 fireEvent.change(await screen.findByLabelText('Site / Office'),{target:{value:siteId}});
 fireEvent.click(await screen.findByRole('button',{name:'More'}));
 const deleteAll=await screen.findByRole('button',{name:'Delete all leave records'}) as HTMLButtonElement;
 await waitFor(()=>expect(deleteAll.disabled).toBe(false));
 fireEvent.click(deleteAll);
 expect(await screen.findByText('all leave records at Sasti OB')).toBeTruthy();
 const confirm=screen.getByRole('button',{name:'Delete permanently'}) as HTMLButtonElement;
 expect(confirm.disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Type DELETE ALL LEAVE RECORDS to confirm'),{target:{value:'DELETE ALL LEAVE RECORDS'}});
 fireEvent.click(confirm);
 await waitFor(()=>expect(calls).toEqual([{url:expect.stringContaining('/all-confirm'),body:{records:[approved],siteId,confirmation:'DELETE ALL LEAVE RECORDS'}}]));
});

it('deletes all accessible drafts when Site / Office is All, including unresolved import drafts',async()=>{
 const imported={id:'33333333-3333-4333-8333-333333333333',version:1};const calls:unknown[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/preview'))return Response.json({records:[imported]});
  if(url.endsWith('/confirm')){calls.push(JSON.parse(String(init?.body)));return Response.json({deleted:1});}
  return Response.json(url.endsWith('/lookups')?[]:{rows:[],total:0,page:1,pageSize:50});
 });
 render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'}]} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'More'}));
 fireEvent.click(await screen.findByRole('button',{name:'Delete all drafts'}));
 expect(await screen.findByText('all draft leave requests across your accessible sites')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Type DELETE to confirm'),{target:{value:'DELETE'}});
 fireEvent.click(screen.getByRole('button',{name:'Delete permanently'}));
 await waitFor(()=>expect(calls).toEqual([{records:[imported]}]));
});

it('permanently deletes one approved OD after the explicit confirmation',async()=>{
 const approved={id:'44444444-4444-4444-8444-444444444444',version:3,code:'OD0123/29-11-2026/CMLL19841',name:'VINAY KUMAR SINGH',status:'APPROVED',updated_at:'2026-12-07T07:43:00Z',data:{outDutyDate:'2026-11-29',toDate:'2026-11-29'}};
 const calls:unknown[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/preview'))return Response.json({records:[{id:approved.id,version:approved.version}]});
  if(url.endsWith('/confirm')){calls.push(JSON.parse(String(init?.body)));return Response.json({deleted:1});}
  return Response.json(url.endsWith('/lookups')?[]:{rows:[approved],total:1,page:1,pageSize:50});
 });
 render(<Records grant="test" kind="outDutyRequests" module={{title:'Out Duty Form',menu:'Leave / OD / Gatepass',fields:[],canWrite:true}} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Delete'}));
 expect(await screen.findByText(/permanently deletes only this OD record and removes its approval history/i)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Type DELETE to confirm'),{target:{value:'DELETE'}});
 fireEvent.click(screen.getByRole('button',{name:'Delete permanently'}));
 await waitFor(()=>expect(calls).toEqual([{records:[{id:approved.id,version:approved.version}]}]));
});

it('has no Import Excel on the Leave Request and OD Form pages',async()=>{
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/lookups')?[]:{rows:[],total:0,page:1,pageSize:50}));
 const leave=render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'}]} notice={()=>{}}/>);
 await screen.findByRole('button',{name:/Export Excel/});
 expect(screen.queryByRole('button',{name:/Import Excel/})).toBeNull();
 leave.unmount();
 render(<Records grant="test" kind="outDutyRequests" module={{title:'Out Duty Form',menu:'Leave / OD / Gatepass',fields:[],canWrite:true}} notice={()=>{}}/>);
 await screen.findByRole('button',{name:/Export Excel/});
 expect(screen.queryByRole('button',{name:/Import Excel/})).toBeNull();
});

it('shows a locked imported leave using only the fields supplied by Excel',async()=>{
 const row={id:'33333333-3333-4333-8333-333333333333',version:1,code:'LR-LOCKED',name:'Approved leave (Excel import)',status:'APPROVED',updated_at:'2026-12-03T00:00:00Z',data:{lockedImport:'Yes',employeeId:'employee-1',importedExcelFields:{'Employee ID':'CMPL1203','Extra column':'kept'}}};
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/lookups')?[]:{rows:[row],total:1,page:1,pageSize:50}));
 render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[{key:'name',label:'Reason',type:'text',required:true}],canWrite:true}} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'View'}));
 expect(await screen.findByText('Imported Excel fields (locked)')).toBeTruthy();
 expect(screen.getByLabelText('Extra column')).toHaveValue('kept');
 expect(screen.queryByLabelText('Reason')).toBeNull();
 expect(screen.queryByText('This request will go to:')).toBeNull();
 expect(screen.queryByRole('button',{name:'Submit for approval'})).toBeNull();
});

/* Owner, 20 Nov 2026: Employee → HOD → Directors (OTP) → Regional HR (final). */
const steps=[{stage:1,label:'HOD (concerned) — any one',approvers:['ops.hod']},{stage:2,label:'Directors — approve by OTP, any one',approvers:['mohitchadda','manishchadda'],otp:true},{stage:3,label:'Regional HR — final approval, any one',approvers:['vinodpinjarkar']}];
const leave={id:'11111111-1111-4111-8111-111111111111',kind:'leaveRequests',code:'LR-1',name:'Family function',state:'PENDING',stage:1,approvers:['ops.hod','mohitchadda','manishchadda','vinodpinjarkar'],approval_steps:steps,telegram_flow:true,requested_by:'ravi.k',version:4,history:[],data:{employeeName:'Ravi Kumar'}};

it('Regional HR requests the Directors\' OTP and enters it at the Directors\' step',async()=>{
 const calls:{url:string;body:unknown}[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{calls.push({url,body:init?.body?JSON.parse(String(init.body)):undefined});
  if(url.endsWith('/otp'))return new Response(JSON.stringify({status:'OTP_SENT',sentTo:['mohitchadda','manishchadda']}));
  if(url.endsWith('/otp-verify'))return new Response(JSON.stringify({status:'APPROVED'}));
  return new Response(JSON.stringify([leave]));});
 const notice=vi.fn();
 render(<Approvals grant="test" actor="vinodpinjarkar" notice={notice}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 expect(screen.queryByRole('button',{name:'Approve'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Request OTP from Directors'}));
 expect(await screen.findByText(/OTP sent to the Directors on Telegram \(mohitchadda \/ manishchadda\)/)).toBeTruthy();
 const enter=screen.getByRole('button',{name:'Enter OTP'}) as HTMLButtonElement;expect(enter.disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('OTP from a Director'),{target:{value:'12a3456'}});
 expect(enter.disabled).toBe(false);
 fireEvent.click(enter);
 await waitFor(()=>expect(notice).toHaveBeenCalledWith("Directors' approval recorded. The leave now waits for your final approval."));
 expect(calls.find(c=>c.url.endsWith('/otp-verify'))?.body).toEqual({otp:'123456'});
});

/* Owner, 21 Nov 2026: Directors approve directly; the OTP through Regional HR is the backup when they are out of station. */
it('a Director can approve directly or reject; the OTP note is the backup',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify([leave])));
 render(<Approvals grant="test" actor="mohitchadda" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 expect(screen.getByRole('button',{name:'Approve'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'Reject'})).toBeTruthy();
 expect(screen.getByText(/Out of station\? Tell Regional HR the OTP/)).toBeTruthy();
 expect(screen.queryByLabelText('OTP from a Director')).toBeNull();
});
it('Regional HR at the Directors\' step gets the OTP backup, not an Approve button',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify([leave])));
 render(<Approvals grant="test" actor="vinodpinjarkar" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 expect(screen.queryByRole('button',{name:'Approve'})).toBeNull();
 expect(screen.getByLabelText('OTP from a Director')).toBeTruthy();
});

it('Regional HR searches the full handover list and approves only the selected employee ID',async()=>{
 const employees=[
  ...Array.from({length:60},(_,i)=>({kind:'employees',id:String(i),code:'CMLL'+i,name:'Other Employee'})),
  {kind:'employees',id:'first',code:'CMLL22721',name:'Ajay Kumar Kewat'},
  {kind:'employees',id:'second',code:'CMLL22739',name:'AJAY KUMAR KEWAT'},
  {kind:'sites',id:'site',code:'CMLL22730',name:'Ajay Kewat'}
 ];
 const decisions:unknown[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(init?.method==='POST'){decisions.push(JSON.parse(String(init.body)));return Response.json({});}
  return Response.json(url.endsWith('/handover')?{site:'Sasti OB',rows:employees.filter(e=>e.kind==='employees')}:[{...leave,stage:2}]);
 });
 render(<Approvals grant="test" actor="vinodpinjarkar" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 const box=screen.getByRole('combobox',{name:'Charge handed over to (required for approval)'});
 const approve=screen.getByRole('button',{name:'Approve'});
 expect(approve).toBeDisabled();
 expect(await screen.findByText(/Sasti OB · 62 eligible employees/)).toBeVisible();
 fireEvent.focus(box);
 expect(screen.getAllByRole('option')).toHaveLength(62);
 fireEvent.change(box,{target:{value:'kew aJa'}});
 expect(screen.getAllByRole('option')).toHaveLength(2);
 fireEvent.click(screen.getByRole('option',{name:/22721/}));
 expect(approve).toBeEnabled();
 fireEvent.change(box,{target:{value:'nobody matches'}});
 expect(screen.getByText('No matches')).toBeVisible();
 expect(approve).toBeDisabled();
 fireEvent.change(box,{target:{value:'22739'}});
 fireEvent.keyDown(box,{key:'Enter'});
 expect(box).toHaveValue('CMLL22739 · AJAY KUMAR KEWAT');
 expect(decisions).toHaveLength(0);
 fireEvent.click(approve);
 await waitFor(()=>expect(decisions).toEqual([expect.objectContaining({decision:'APPROVED',chargeEmployeeId:'second'})]));
});

it('Regional HR can reject with a comment without selecting a handover employee',async()=>{
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/handover')?{site:'Sasti OB',rows:[]}:[{...leave,stage:2}]));
 render(<Approvals grant="test" actor="vinodpinjarkar" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 fireEvent.change(screen.getByLabelText('Comments (required for rejection)'),{target:{value:'Check dates'}});
 expect(screen.getByRole('button',{name:'Reject'})).toBeEnabled();
 expect(screen.getByRole('button',{name:'Approve'})).toBeDisabled();
});

it('Approval Master › Leave Request bot sends join links to everyone not yet joined',async()=>{
 const people=[{actor:'vinodpinjarkar',stage:'Regional HR',roles:['Regional HR · Jayant OB'],connected:true,via:'mt'},{actor:'ravi.k',name:'Ravi Kumar',stage:'Employee',roles:['Employee · Jayant OB'],connected:false,via:'mt',delivery:null},{actor:'new.user',name:'New User',stage:'Employee',roles:['Employee · Sasti OB'],connected:false,via:'',delivery:null}];
 const posts:unknown[]=[];
 vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{if(init?.method==='POST'){posts.push(JSON.parse(String(init.body)));return new Response(JSON.stringify({botUsername:'CMLLLeaveRequestBot',configured:true,people:[{...people[1],status:'sent on CMLL HR'},{...people[2],status:'not on any HR bot – forward this link',url:'https://t.me/CMLLLeaveRequestBot?start=x'}]}));}
  return new Response(JSON.stringify({botUsername:'CMLLLeaveRequestBot',configured:true,people}));});
 render(<LeaveRequestBotLinks grant="test"/>);
 expect(await screen.findByText('Leave Request bot · @CMLLLeaveRequestBot')).toBeTruthy();
 expect(screen.getByRole('status').textContent).toBe('1 of 3 joined · 1 can be sent a link on Telegram · 1 are on no HR bot (copy their link to forward).');
 fireEvent.change(screen.getByLabelText('Search'),{target:{value:'sasti'}});
 expect(screen.queryByText('ravi.k')).toBeNull();expect(screen.getByText('new.user')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Send join links to all users (2)'}));
 fireEvent.click(screen.getByRole('button',{name:'Yes, send'}));
 expect(await screen.findByLabelText('Join link for new.user')).toBeTruthy();
 expect(posts).toEqual([{}]);
});

it('clears the leave cards of the previous choice when the chosen site cannot be loaded',async()=>{
 const {setApiRetryPause}=await import('./api');setApiRetryPause(async()=>{});
 const siteId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const rows=[{id:'11111111-1111-4111-8111-111111111111',version:1,code:'LR-1',name:'LR-1',status:'APPROVED',data:{employeeName:'Parag earlier leave'}}];
 vi.stubGlobal('fetch',async(url:string)=>{
  if(url.endsWith('/lookups'))return Response.json([{id:siteId,kind:'sites',code:'JAYANT',name:'Jayant OB'}]);
  if(url.includes('siteId='+siteId))return Response.json({error:'Unable to complete the request. Try again.'},{status:500});
  return Response.json({rows,total:1,page:1,pageSize:50});
 });
 render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'}]} notice={()=>{}}/>);
 expect(await screen.findByText(/Parag earlier leave/)).toBeTruthy();
 await screen.findByRole('option',{name:'Jayant OB'});
 fireEvent.change(screen.getByLabelText('Site / Office'),{target:{value:siteId}});
 expect(await screen.findByText('Unable to complete the request. Try again.')).toBeTruthy();
 expect(screen.queryByText(/Parag earlier leave/)).toBeNull();
});

it('RHR sees the submitted leave handover and can approve without selecting again',async()=>{
 const decisions:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(init?.method==='POST'){decisions.push(JSON.parse(String(init.body)));return Response.json({});}
  return Response.json(url.includes('lookups')?[]:[{...leave,stage:2,data:{...leave.data,chargeHandedOverTo:'Colleague (East)'}}]);
 });
 render(<Approvals grant="test" actor="vinodpinjarkar" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Review'}));
 expect(screen.getByText('Colleague (East)')).toBeVisible();
 expect(screen.queryByRole('combobox',{name:/Charge handed over to/})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Approve'}));
 await waitFor(()=>expect(decisions).toHaveLength(1));
 expect(decisions[0].decision).toBe('APPROVED');
 expect(decisions[0]).not.toHaveProperty('chargeEmployeeId');
});

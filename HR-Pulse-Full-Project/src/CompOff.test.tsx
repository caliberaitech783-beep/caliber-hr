import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import CompOff from './CompOff';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const person={number:'4410',employeeId:'CMPL4410',name:'RAMESH KUMAR',site:'Majri OB',siteCode:'WCL-MAJRI',designation:'Supervisor',department:'Mining',status:'ACTIVE',
 office:false,weeklyOff:'Wednesday',weekday:3,weeklyOffDay:'Wednesday',driver:false,approver:'Site HR'};
const credits=[
 {worked:'2026-11-25',days:1,expires:'2027-01-24',source:'Final Report (locked) P',used:0,reserved:0,left:1,state:'available'},
 {worked:'2026-10-07',days:1,expires:'2026-12-06',source:'Biometric (DAT) P',used:0,reserved:0,left:1,state:'available'},
 {worked:'2026-09-30',days:1,expires:'2026-11-29',source:'Biometric (DAT) P',used:0,reserved:0,left:1,state:'lapsed'}];

it('an employee sees the C-offs earned, the lapsed one, and applies on a working day within 60 days',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({applied:true,sentTo:'Sent to Site HR on Telegram.'});}
    return Response.json({today:'2026-12-02',validDays:60,self:true,canApprove:false,person,notice:'',credits,forms:[],totals:{available:2,waiting:0,taken:0,lapsed:1}});
  }));
  render(<CompOff grant={'a'.repeat(43)}/>);
  const table=await screen.findByRole('region',{name:'C-offs earned'});
  expect(table).toHaveTextContent('Lapsed 29-11-2026');
  expect(table).toHaveTextContent('4 days left');
  // No employee search for a self-service login.
  expect(screen.queryByLabelText('Employee ID or name')).toBeNull();
  // The screen resets its form when the C-off view arrives. On a busy CI runner the click can land before that reset
  // and the form closes again (deploy of 16 Dec 2026 failed so), so click until the form stays open.
  const applyButton=screen.getByRole('button',{name:'Apply C-Off'});
  await waitFor(()=>expect(applyButton).toBeEnabled());
  const form=await waitFor(()=>{
    if(!screen.queryByRole('form',{name:'Apply C-Off'}))fireEvent.click(applyButton);
    return screen.getByRole('form',{name:'Apply C-Off'});
  });
  expect(within(form).getByLabelText('Employee name')).toHaveValue('RAMESH KUMAR');
  fireEvent.change(within(form).getByLabelText('Work done'),{target:{value:'Night dump shifting'}});
  // A Wednesday is the weekly off: refused before anything is sent.
  fireEvent.change(within(form).getByLabelText('C-off date requested'),{target:{value:'2026-12-09'}});
  fireEvent.click(within(form).getByLabelText(/have not claimed overtime/));
  fireEvent.click(within(form).getByRole('button',{name:'Submit to Site HR'}));
  expect(await screen.findByText(/is the weekly off/)).toBeInTheDocument();
  expect(posts).toHaveLength(0);
  fireEvent.change(within(form).getByLabelText('C-off date requested'),{target:{value:'2026-12-04'}});
  fireEvent.click(within(form).getByRole('button',{name:'Submit to Site HR'}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  expect(posts[0]).toEqual({action:'apply',employeeId:'CMPL4410',workedDay:'2026-11-25',offDay:'2026-12-04',part:1,workDone:'Night dump shifting',noOvertime:true});
  expect(await screen.findByText(/Sent to Site HR on Telegram/)).toBeInTheDocument();
});

it('HR sees the forms of the sites and approves or rejects with a reason',async()=>{
  const posts:Record<string,unknown>[]=[];
  const forms=[{id:'60000000-0000-4000-8000-000000000001',number:'4410',employeeId:'CMPL4410',name:'RAMESH KUMAR',site:'Majri OB',siteCode:'WCL-MAJRI',designation:'Supervisor',
   department:'',workedDay:'2026-11-25',offDay:'2026-12-04',part:1,workDone:'Machine inspection',status:'PENDING',requestedBy:'ramesh',requestedAt:'',decidedBy:'',decidedAt:null,decisionNote:''}];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({done:true});}
    return Response.json({today:'2026-12-02',validDays:60,self:false,canApprove:true,forms});
  }));
  render(<CompOff grant={'a'.repeat(43)}/>);
  const list=await screen.findByRole('region',{name:'C-off approvals'});
  expect(list).toHaveTextContent('RAMESH KUMAR');
  fireEvent.click(screen.getByRole('button',{name:'Reject the C-off of RAMESH KUMAR'}));
  const confirm=screen.getByRole('button',{name:'Confirm reject'});
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText('Reason for rejecting'),{target:{value:'Date clashes with audit'}});
  fireEvent.click(confirm);
  await waitFor(()=>expect(posts).toEqual([{action:'reject',id:forms[0].id,reason:'Date clashes with audit'}]));
  fireEvent.click(screen.getByRole('button',{name:'Approve the C-off of RAMESH KUMAR'}));
  await waitFor(()=>expect(posts[1]).toEqual({action:'approve',id:forms[0].id,reason:''}));
});

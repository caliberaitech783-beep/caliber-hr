import {fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {LeaveTasksSwitch} from './Workspace';

/* HOD teams (owner, 17 Dec 2026, question 3): an employee login (Leave / OD / Gatepass only) found in Pulse
   C-Directory also opens Task Management; one the server refuses never sees the button. Made-up people. */
afterEach(()=>vi.unstubAllGlobals());
const mine={me:{actor:'imrank',name:'Imran Khan',role:'HR',scope:'site',sites:['NCL-JAYANT'],seenAt:null,canGiveOthers:false,keys:['imrank','emp:104'],hr:false,hod:false,line:null},team:[],tasks:[],names:{},sites:[],today:'2026-12-17',
 categories:['Other'],priorities:['High'],status:{TODO:'Not started',DOING:'In progress',WAITING:'Waiting',REVIEW:'Sent for checking',DONE:'Done',CANCELLED:'Cancelled'},repeats:{'':'Only once'},fileMax:3145728};

it('shows Task Management beside the leave page when the server lets the login in',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(mine)));
 render(<LeaveTasksSwitch grant={'a'.repeat(43)} notice={()=>{}}><p>Leave page</p></LeaveTasksSwitch>);
 fireEvent.click(await screen.findByRole('tab',{name:/Task Management/}));
 expect(await screen.findByRole('tab',{name:/My status/})).toBeInTheDocument();
 expect(screen.queryByText('Leave page')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:'Leave / OD / Gate pass'}));
 expect(screen.getByText('Leave page')).toBeInTheDocument();
});

it('keeps only the leave page for a login the server refuses',async()=>{
 const fetch=vi.fn(async()=>Response.json({error:'Task Management is for HR logins and the people in Pulse C-Directory.'},{status:403}));
 vi.stubGlobal('fetch',fetch);
 render(<LeaveTasksSwitch grant={'a'.repeat(43)} notice={()=>{}}><p>Leave page</p></LeaveTasksSwitch>);
 await vi.waitFor(()=>expect(fetch).toHaveBeenCalled());
 await new Promise(r=>setTimeout(r,30));
 expect(screen.getByText('Leave page')).toBeInTheDocument();
 expect(screen.queryByRole('tab',{name:/Task Management/})).not.toBeInTheDocument();
});

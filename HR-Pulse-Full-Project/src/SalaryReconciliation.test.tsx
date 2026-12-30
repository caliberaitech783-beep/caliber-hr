import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import SalaryReconciliation from './SalaryReconciliation';
import {api} from './api';

/* Payroll Management › Salary Headcount Reconciliation (owner, 30 Dec 2026): the sites of the login, the differences of
   a site, the Site HR's reason, Send to RHR, and the mistake register with the HR person's name and ID. */
vi.mock('./api',()=>({api:vi.fn()}));
const who={name:'Adapa Lakshmana Rao',id:'CMLL17814',why:'Site HR of the site'};
const choices={Added:[{key:'rejoined',label:'Rejoined'},{key:'other',label:'Other (write a remark)'}],
 Dropped:[{key:'notDone',label:'Left: separation not done',mistake:'Separation not done'},{key:'absent',label:'Absent the whole month, still working (no leave applied)'},{key:'other',label:'Other (write a remark)'}]};
const line=(extra:object)=>({key:'D6',number:'6',code:'CMLL6',name:'Vanished',designation:'Tipper Driver',kind:'Driver / Operator',side:'Dropped',before:26,now:0,auto:'',proof:'Not on the roster in Dec 2026. Still Active in Employee Master. No leave, no transfer.',
 mistake:'',who:null,reason:'',choice:'',remark:'',cleared:false,by:'',at:'',...extra});
let answered='',status='OPEN',posts:Record<string,unknown>[]=[],gets:string[]=[];
const lines=()=>[line(answered==='notDone'?{reason:'Left: separation not done',choice:'notDone',cleared:true,mistake:'Separation not done',who,by:'sitehr',at:'2027-01-05T06:00:00Z'}:{}),
 line({key:'A11',number:'11',code:'CMLL11',name:'New Joiner',side:'Added',before:0,now:24,auto:'New joining',reason:'New joining',proof:'Joined 04-12-2026',cleared:true})];
const summary=()=>({last:2,now:2,added:1,dropped:1,auto:1,check:answered?0:1,mistakes:answered?[{code:'CMLL6',name:'Vanished',what:'Separation not done',who}]:[]});
const detail=()=>({code:'WCL-DHOPTALA',site:'Dhoptala OB 2nd',month:'2026-12',monthLabel:'Dec 2026',beforeLabel:'Nov 2026',status,lines:lines(),summary:summary(),choices,computedAt:'2027-01-05T06:00:00Z',
 sentBy:status==='OPEN'?'':'sitehr',sentAt:'',passedBy:'',passedAt:'',backBy:'',backReason:'',rhr:'Virat Singh',siteHr:who,can:{answer:status==='OPEN',send:status==='OPEN'&&Boolean(answered),pass:false,back:false}});
beforeEach(()=>{answered='';status='OPEN';posts=[];gets=[];vi.mocked(api).mockImplementation(async(_g,path,method,body)=>{
 if(method==='POST'){const b=body as Record<string,unknown>;posts.push(b);if(b.action==='answer')answered=String(b.choice);if(b.action==='send')status='SENT';return detail();}
 gets.push(path);
 if(path.includes('&site='))return detail();
 return {month:'2026-12',months:[{key:'2026-12',label:'Nov 2026 → Dec 2026'}],monthLabel:'Dec 2026',beforeLabel:'Nov 2026',all:false,mistakeKinds:['Separation not done','Separation entered late'],
  sites:[{code:'WCL-DHOPTALA',name:'Dhoptala OB 2nd',status,summary:gets.some(one=>one.includes('&site='))?summary():null,computedAt:'',passedBy:'',passedAt:'',rhr:'Virat Singh'}],
  register:answered?[{name:who.name,id:who.id,site:'Dhoptala OB 2nd',why:who.why,counts:{'Separation not done':1,'Separation entered late':0},total:1}]:[]};
});});

it('lists the login\'s sites, clears a difference with a reason, sends to the RHR and names the HR person', async()=>{
 render(<SalaryReconciliation grant="g"/>);
 expect(await screen.findByText(/You see the sites of your login/)).toBeTruthy();
 expect(screen.getByText('Not worked out yet: press the site')).toBeTruthy();
 expect(screen.getByText('No HR mistake is recorded for Dec 2026 so far.')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Dhoptala OB 2nd'}));
 const select=await screen.findByLabelText('Reason for CMLL6') as HTMLSelectElement;
 expect(gets).toContain('salary-reconciliation?month=2026-12&site=WCL-DHOPTALA');
 // The line the records explain has no choice; the other waits for the Site HR.
 expect(screen.queryByLabelText('Reason for CMLL11')).toBeNull();
 expect(screen.getByText('from records')).toBeTruthy();
 expect((screen.getByRole('button',{name:'Send to RHR'}) as HTMLButtonElement).disabled).toBe(true);
 expect(screen.getByText('1 difference still to be checked.')).toBeTruthy();
 // The Employee ID and the name are their own columns.
 const row=select.closest('tr') as HTMLElement;
 expect(within(row).getByText('CMLL6')).toBeTruthy();expect(within(row).getByText('Vanished')).toBeTruthy();
 fireEvent.change(select,{target:{value:'notDone'}});
 await waitFor(()=>expect(posts[0]).toEqual({site:'WCL-DHOPTALA',month:'2026-12',action:'answer',key:'D6',choice:'notDone'}));
 await waitFor(()=>expect((screen.getByRole('button',{name:'Send to RHR'}) as HTMLButtonElement).disabled).toBe(false));
 // The mistake, with the HR person's name and ID, on the line and in the register.
 expect(screen.getAllByText('Adapa Lakshmana Rao · CMLL17814').length).toBe(1);
 await waitFor(()=>expect(screen.getAllByText('CMLL17814').length).toBe(1));
 fireEvent.click(screen.getByRole('button',{name:'Send to RHR'}));
 await waitFor(()=>expect(posts[1]).toMatchObject({action:'send'}));
 expect(await screen.findByText(/Sent to the RHR \(Virat Singh\) by sitehr/)).toBeTruthy();
 // Once sent, no reason can be chosen.
 expect(screen.queryByLabelText('Reason for CMLL6')).toBeNull();
 expect(screen.getByText('Waiting for the RHR')).toBeTruthy();
});

it('"Other" asks for a remark before it is saved', async()=>{
 render(<SalaryReconciliation grant="g"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Dhoptala OB 2nd'}));
 fireEvent.change(await screen.findByLabelText('Reason for CMLL6'),{target:{value:'other'}});
 const save=screen.getByRole('button',{name:'Save'}) as HTMLButtonElement;
 expect(save.disabled).toBe(true);expect(posts.length).toBe(0);
 fireEvent.change(screen.getByLabelText('Remark for CMLL6'),{target:{value:'Was in training at Nagpur'}});
 fireEvent.click(save);
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'answer',key:'D6',choice:'other',remark:'Was in training at Nagpur'}));
});

it('a refusal that dropped the site\'s figures takes the old list off the screen', async()=>{
 render(<SalaryReconciliation grant="g"/>);
 fireEvent.click(await screen.findByText('Dhoptala OB 2nd'));
 expect(await screen.findByText('Vanished')).toBeTruthy();
 const usual=vi.mocked(api).getMockImplementation()!;
 vi.mocked(api).mockImplementation(async(g,path,method,body,wait)=>{
  if(method!=='POST'&&String(path).includes('fresh=1'))throw new Error('The Final Attendance Roster of Dhoptala OB 2nd for Dec 2026 is not final yet: Roster 2 (other staff) is not marked final.');
  const got=await usual(g,path,method,body,wait) as {sites?:{summary:unknown}[]};
  if(got.sites)got.sites[0].summary=null;
  return got;
 });
 fireEvent.click(screen.getByRole('button',{name:/Work out again/}));
 expect((await screen.findByRole('alert')).textContent).toContain('is not final yet');
 await waitFor(()=>expect(screen.queryByText('Vanished')).toBeNull());
 expect(screen.getByText(/Not worked out yet/)).toBeTruthy();
});

it('Refresh tries again a site that did not open, so the sign-in message does not stay', async()=>{
 const usual=vi.mocked(api).getMockImplementation()!;let signedIn=false;
 vi.mocked(api).mockImplementation(async(g,path,method,body,wait)=>{
  if(method!=='POST'&&String(path).includes('&site=')&&!signedIn)throw new Error('Open Pulse-II once and sign in, then come back and press Refresh.');
  return usual(g,path,method,body,wait);
 });
 render(<SalaryReconciliation grant="g"/>);
 fireEvent.click(await screen.findByText('Dhoptala OB 2nd'));
 expect((await screen.findByRole('alert')).textContent).toContain('sign in');
 signedIn=true;
 fireEvent.click(screen.getByRole('button',{name:/^Refresh$/}));
 expect(await screen.findByText('Vanished')).toBeTruthy();
 expect(screen.queryByRole('alert')).toBeNull();
});

it('Send to RHR refused for a roster not final takes the old list off the screen', async()=>{
 answered='notDone';
 render(<SalaryReconciliation grant="g"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Dhoptala OB 2nd'}));
 expect(await screen.findByText('Vanished')).toBeTruthy();
 const usual=vi.mocked(api).getMockImplementation()!;
 vi.mocked(api).mockImplementation(async(g,path,method,body,wait)=>{
  if(method==='POST')throw new Error('The Final Attendance Roster of Dhoptala OB 2nd for Dec 2026 is not final yet: Roster 2 (other staff) is not marked final.');
  const got=await usual(g,path,method,body,wait) as {sites?:{summary:unknown}[]};
  if(got.sites)got.sites[0].summary=null;
  return got;
 });
 fireEvent.click(screen.getByRole('button',{name:/Send to RHR/}));
 expect((await screen.findByRole('alert')).textContent).toContain('is not final yet');
 await waitFor(()=>expect(screen.queryByText('Vanished')).toBeNull());
});

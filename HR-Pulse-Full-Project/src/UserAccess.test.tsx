import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import UserAccess from './UserAccess';
import {accessOf,exportAllowed,setExportAllowed} from './accessRights';
import {STARTING_ROLES,effective,keyOf} from '../server/user-access-catalog.mjs';
import type {Profile} from './api';

/* Administration & Settings › User Access (owner, 18 Dec 2026): role templates, per-user lines, View as, Save with a reason. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();setExportAllowed(true);});
const grant='a'.repeat(43);
const profile={name:'HR Head',actor:'hrhead',permissions:{application:'HR'}} as Profile;
const LOAN=keyOf('Payroll Management','Loan and Advances');
const roles=STARTING_ROLES.map(r=>({...r,version:1}));
const users=[
 {actor:'neha',name:'Neha Thakre',pulseRole:'Site HR',sites:['Majri OB'],seenAt:null,kind:'hr',mode:'set',role:'Site HR',own:{[LOAN]:{lv:2,del:false,exp:true,imp:false}},version:3,updatedBy:'hrhead',updatedAt:'2026-12-18T05:00:00Z'},
 {actor:'rakesh',name:'Rakesh Yadav',pulseRole:'Site HR',sites:['Sasti OB'],seenAt:null,kind:'hr',mode:'asBefore',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
 {actor:'hrhead',name:'HR Head',pulseRole:'HR',sites:['All sites'],seenAt:null,kind:'hr',mode:'asBefore',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
 {actor:'mohitchadda',name:'Mohit Chadda',pulseRole:'Director',sites:['All sites'],seenAt:null,kind:'director',mode:'fixed',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
];
const sites=[{code:'WCL-MAJRI',name:'Majri OC'},{code:'WCL-GAURI',name:'Gauri Pauni OC'},{code:'WCL-GAURI-PAUNI',name:'Gauri Pauni OC (2nd)'},{code:'NCL-JAYANT',name:'Jayant OB'},{code:'KSR',name:'KSR FREIGHT CARRIERS'}];
const page={canWrite:true,me:'hrhead',own:null,roles,users,sites,settings:{newNeedRole:false,newFrom:null,telegram:true},history:[{actor:'hrhead',action:'SET_USER_ACCESS',at:'2026-12-18T05:00:00Z',detail:{user:'neha',reason:'Site enters loans',changes:['Payroll Management › Loan and Advances: View → Edit']}}]};
function server(){
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(String(url).includes('user-access')&&options?.method==='POST')posts.push(JSON.parse(String(options.body)));
    return Response.json(page);
  }));
  return posts;
}
it('lists the users with their status; a Director and your own login cannot be opened',async()=>{
  server();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  expect(await screen.findByText('Neha Thakre')).toBeTruthy();
  expect(screen.getByText('Director: everything')).toBeTruthy();
  expect(screen.getByText('Your own login')).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Open Mohit Chadda'})).toBeNull();
  expect(screen.getAllByText('As before: every menu').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('tab',{name:'Change history'}));
  expect(screen.getByText('Payroll Management › Loan and Advances: View → Edit')).toBeTruthy();
  expect(screen.getByText('Site enters loans')).toBeTruthy();
});
it('a line is changed for a user, shown in View as, and saved with a reason',async()=>{
  const posts=server(),said:string[]=[];
  render(<UserAccess grant={grant} profile={profile} notice={m=>said.push(m)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open Neha Thakre'}));
  expect(screen.getByRole('button',{name:'Save changes'})).toHaveProperty('disabled',true);
  fireEvent.click(screen.getByRole('button',{name:'Show sub menus of Payroll Management'}));
  const loan=screen.getByRole('group',{name:'Access to Loan and Advances'});
  expect(within(loan).getByRole('button',{name:'Edit'}).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getAllByText('● changed').length).toBeGreaterThan(0);
  fireEvent.click(within(loan).getByRole('button',{name:'No access'}));
  const side=screen.getByLabelText('Side menu preview');
  expect(within(side).queryByText('Loan and Advances')).toBeNull();
  expect(within(side).getByText('Trial Form')).toBeTruthy();
  // the fixed lists are shown locked
  expect(screen.getByText(/Fixed list: the three RHR/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Save changes (1)'}));
  const dialog=screen.getByRole('dialog',{name:'Save access'});
  expect(within(dialog).getByText('Payroll Management › Loan and Advances: Edit → No access')).toBeTruthy();
  expect(within(dialog).getByRole('button',{name:'Save'})).toHaveProperty('disabled',true);
  fireEvent.change(within(dialog).getByLabelText('Reason (needed)'),{target:{value:'Loans moved to Office HR'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toMatchObject({action:'user',actor:'neha',role:'Site HR',version:3,reason:'Loans moved to Office HR'});
  expect((posts[0].access as Record<string,{lv:number}>)[LOAN].lv).toBe(0);
  await waitFor(()=>expect(said).toEqual(['Neha Thakre: access saved.']));
});
it('a user not set yet is given a role; a role template opens with its lines',async()=>{
  const posts=server();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open Rakesh Yadav'}));
  expect(screen.getByText(/this login sees every menu, as before/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Role'),{target:{value:'Payroll'}});
  expect(within(screen.getByLabelText('Side menu preview')).getByText('Payroll Processing')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
  fireEvent.change(screen.getByLabelText('Reason (needed)'),{target:{value:'Payroll desk'}});
  fireEvent.click(screen.getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts[0]).toMatchObject({action:'user',actor:'rakesh',role:'Payroll',version:0}));
  fireEvent.click(await screen.findByRole('tab',{name:'Role templates'}));
  fireEvent.click(screen.getByRole('button',{name:/^Site HR/}));
  expect(screen.getByText('Role: Site HR')).toBeTruthy();
  expect(within(screen.getByRole('group',{name:'Access to HR Analytics'})).getByRole('button',{name:'View'}).getAttribute('aria-pressed')).toBe('true');
});
it('a login that cannot change access sees its own lines only',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({canWrite:false,own:{role:'Site HR',cells:effective(STARTING_ROLES.find(r=>r.name==='Site HR')!.access,{}),waiting:false}})));
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  expect(await screen.findByText('Your access')).toBeTruthy();
  expect(screen.getByText('Employee Management › Trial Form')).toBeTruthy();
  expect(screen.queryByRole('tab',{name:'Users'})).toBeNull();
});
it('accessOf: a login not set is as before; a set login opens only its lines; Print / Export can be switched off',()=>{
  const free=accessOf(profile);
  expect(free.governed).toBe(false);expect(free.menuOpen('Payroll Management')).toBe(true);
  const cells=effective(STARTING_ROLES.find(r=>r.name==='Site HR')!.access,{});
  const set=accessOf({...profile,userAccess:{role:'Site HR',cells}} as Profile);
  expect(set.governed).toBe(true);
  expect(set.menuOpen('Employee Master')).toBe(true);
  expect(set.menuOpen('Master Configuration')).toBe(false);
  expect(set.subOpen('Payroll Management','Loan and Advances')).toBe(true);
  expect(set.subOpen('Payroll Management','Payroll Processing')).toBe(false);
  expect(set.subOpen('Payroll Management','Salary Hold')).toBe(true);
  expect(set.subOpen('Employee Master','Corporate / HO')).toBe(false);
  expect(set.level(LOAN)).toBe(1);
  expect(set.pulse).toContain('Employee Master');
  setExportAllowed(false);expect(exportAllowed()).toBe(false);
});

/* Owner, 18 Dec 2026: "add site/location option and can get one or more location for the user", "Yes, replace Pulse". */
it('locations: one or more are ticked for a user and saved, with the menus left as before',async()=>{
  const posts=server();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open Rakesh Yadav'}));
  const box=screen.getByRole('group',{name:'Locations'});
  // only the offered locations Site Master holds: no KSR, and Gauri Pauni's two lines are one tick
  expect(within(box).getAllByRole('checkbox').map(c=>c.parentElement?.textContent?.trim())).toEqual(['Gauri Pauni OB 2nd','Jayant OB','Majri OB']);
  expect((screen.getByLabelText('Role') as HTMLSelectElement).value).toBe('#all');
  expect(screen.queryByLabelText('Side menu preview')).toBeNull();
  expect(screen.getByRole('button',{name:'Save changes'})).toHaveProperty('disabled',true);
  fireEvent.click(within(box).getByLabelText('Majri OB'));
  fireEvent.click(within(box).getByLabelText('Gauri Pauni OB 2nd'));
  expect(within(box).getByText(/works on only the 2 ticked/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
  const dialog=screen.getByRole('dialog',{name:'Save access'});
  expect(within(dialog).getByText(/Menus: every menu, as before/)).toBeTruthy();
  expect(dialog.textContent).toContain('Locations: as set in Pulse → Gauri Pauni OB 2nd, Majri OB');
  fireEvent.change(within(dialog).getByLabelText('Reason (needed)'),{target:{value:'Looks after two sites'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toMatchObject({action:'user',actor:'rakesh',menus:false,role:'',version:0});
  expect([...(posts[0].sites as string[])].sort()).toEqual(['WCL-GAURI','WCL-GAURI-PAUNI','WCL-MAJRI']);
});

/* Login types (owner, 24 Dec 2026): every login is opened and given a type; tick many; add a login by its username. */
const typed=[
 {actor:'asha',name:'Asha Verma',pulseRole:'Pulse Leave User',sites:['Jayant OB'],seenAt:'2026-12-20T05:00:00Z',kind:'fixed',type:'employee',kindSet:'',pulseKind:'employee',mode:'fixed',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
 {actor:'chetan',name:'Chetan Rao',pulseRole:'Pulse Leave User',sites:['Majri OB'],seenAt:'2026-12-20T05:00:00Z',kind:'fixed',type:'employee',kindSet:'',pulseKind:'employee',mode:'fixed',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
 {actor:'eshan',name:'Eshan Kulkarni',pulseRole:'Project Manager',sites:['Majri OB'],seenAt:'2026-12-20T05:00:00Z',kind:'fixed',type:'pm',kindSet:'',pulseKind:'pm',mode:'fixed',role:'',own:{},version:0,updatedBy:'',updatedAt:null},
 {actor:'farid',name:'Farid Sheikh',pulseRole:'Pulse Leave User',sites:['Sasti OB'],seenAt:'2026-12-20T05:00:00Z',kind:'hr',type:'hr',kindSet:'hr',pulseKind:'employee',mode:'set',role:'Site HR',own:{},version:2,updatedBy:'hrhead',updatedAt:'2026-12-22T05:00:00Z'},
 ...users.slice(2),
];
function typedServer(){
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(String(url).includes('user-access')&&options?.method==='POST')posts.push(JSON.parse(String(options.body)));
    return Response.json({...page,users:typed,bulkMax:50});
  }));
  return posts;
}
it('shows each login\'s real type and who decided it; nobody is labelled "PM / employee"',async()=>{
  typedServer();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  const asha=(await screen.findByText('Asha Verma')).closest('tr')!;
  expect(within(asha).getByText('Employee')).toBeTruthy();
  expect(within(asha).getByText('Pulse')).toBeTruthy();
  expect(within(screen.getByText('Eshan Kulkarni').closest('tr')!).getByText('PM')).toBeTruthy();
  const farid=screen.getByText('Farid Sheikh').closest('tr')!;
  expect(within(farid).getByText('HR')).toBeTruthy();
  expect(within(farid).getByText('Set here')).toBeTruthy();
  expect(screen.queryByText(/PM \/ employee/)).toBeNull();
  // The type chips count and filter.
  const chips=screen.getByRole('group',{name:'Login types'});
  expect(within(chips).getByRole('button',{name:'Employee 2'})).toBeTruthy();
  fireEvent.click(within(chips).getByRole('button',{name:'PM 1'}));
  expect(screen.queryByText('Asha Verma')).toBeNull();
  expect(screen.getByText('Eshan Kulkarni')).toBeTruthy();
});
it('an employee login is opened and made HR: the warning, then the type, role and locations are sent',async()=>{
  const posts=typedServer();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open Asha Verma'}));
  const type=screen.getByLabelText('Login type') as HTMLSelectElement;
  expect(type.value).toBe('');
  expect(within(type).getByText('As Pulse gives: Employee')).toBeTruthy();
  expect(screen.queryByLabelText('Role')).toBeNull();
  expect(screen.getByText(/Own Leave \/ OD \/ Gate pass/)).toBeTruthy();
  expect((screen.getByRole('button',{name:/Save changes/}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(type,{target:{value:'hr'}});
  expect(screen.getByRole('alert').textContent).toMatch(/Asha Verma is Employee today.*Aadhaar, bank, salary.*Directors are told/);
  fireEvent.change(screen.getByLabelText('Role'),{target:{value:'Site HR'}});
  fireEvent.click(screen.getByRole('button',{name:/Save changes/}));
  const dialog=screen.getByRole('dialog');
  expect(dialog.textContent).toMatch(/Login type: Employee → HR/);
  fireEvent.change(within(dialog).getByRole('textbox'),{target:{value:'Site HR of Jayant'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toMatchObject({action:'user',actor:'asha',kind:'hr',role:'Site HR',menus:true,version:0,reason:'Site HR of Jayant'});
});
it('an HR login made Employee: the warning, and no role or lines are sent',async()=>{
  const posts=typedServer();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open Farid Sheikh'}));
  fireEvent.change(screen.getByLabelText('Login type'),{target:{value:'employee'}});
  expect(screen.getByRole('alert').textContent).toMatch(/loses every HR menu/);
  fireEvent.click(screen.getByRole('button',{name:/Save changes/}));
  const dialog=screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox'),{target:{value:'left the HR team'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toMatchObject({action:'user',actor:'farid',kind:'employee',role:'',menus:false,access:{},version:2});
});
it('tick many: one type under one reason; a Director and your own login have no tick',async()=>{
  const posts=typedServer();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  await screen.findByText('Asha Verma');
  expect(screen.queryByRole('checkbox',{name:'Tick Mohit Chadda'})).toBeNull();
  expect(screen.queryByRole('checkbox',{name:'Tick HR Head'})).toBeNull();
  fireEvent.click(screen.getByRole('checkbox',{name:'Tick Asha Verma'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'Tick Chetan Rao'}));
  const bar=screen.getByRole('group',{name:'Ticked logins'});
  expect(within(bar).getByText('2 ticked')).toBeTruthy();
  fireEvent.change(within(bar).getByLabelText('Login type for ticked'),{target:{value:'hr:Payroll'}});
  fireEvent.click(within(bar).getByRole('button',{name:'Set login type for ticked'}));
  const dialog=screen.getByRole('dialog',{name:'Set login type'});
  expect(dialog.textContent).toMatch(/Set 2 logins to HR · Payroll\?/);
  expect(dialog.textContent).toMatch(/Asha Verma, Chetan Rao/);
  expect(dialog.textContent).toMatch(/Directors are told/);
  fireEvent.change(within(dialog).getByRole('textbox'),{target:{value:'payroll team'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toEqual({action:'bulk',actors:['asha','chetan'],kind:'hr',role:'Payroll',menus:true,reason:'payroll team'});
  await waitFor(()=>expect(screen.queryByRole('group',{name:'Ticked logins'})).toBeNull());
});
it('Add a login: a Pulse username that has not signed in yet is opened and saved with its type',async()=>{
  const posts=typedServer();
  render(<UserAccess grant={grant} profile={profile} notice={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Add a login'}));
  fireEvent.change(screen.getByLabelText('Pulse username'),{target:{value:'New.Trainer'}});
  fireEvent.click(screen.getByRole('button',{name:'Open'}));
  const type=screen.getByLabelText('Login type') as HTMLSelectElement;
  expect(within(type).getByText('As Pulse gives (not signed in yet)')).toBeTruthy();
  fireEvent.change(type,{target:{value:'trainer'}});
  expect(screen.getByText(/Never opens employee records/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Save changes/}));
  const dialog=screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox'),{target:{value:'new trainer at Sasti'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save'}));
  await waitFor(()=>expect(posts.length).toBe(1));
  expect(posts[0]).toMatchObject({action:'user',actor:'new.trainer',kind:'trainer',menus:false,version:0});
});

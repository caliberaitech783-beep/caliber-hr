import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import Dashboard,{dashboardTabsFor} from './Dashboard';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
vi.mock('./WorkingNow',()=>({default:()=>null}));
vi.mock('./Modules',()=>({Approvals:()=><p>Approvals to decide</p>}));

/* Dashboard (owner, 14 Dec 2026, "Build as shown"): the page draws the parts HR Pulse's server sends for a tab, and a
   click on a number lists what is behind it. The people below are made up. */
beforeEach(()=>{vi.mocked(api).mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

const months=[{key:'2026-12',label:'Dec 2026'},{key:'2026-11',label:'Nov 2026'}],sites=[{id:'s1',name:'Majri OC'},{id:'s2',name:'Sasti OC'}];
const overview={tab:'overview',asOf:'14-12-2026 10:00',month:'2026-12',months,sites,sections:[
  {type:'tiles',items:[{label:'Active employees',value:1234,note:'3 sites',list:{k:'people',f:'active'}},{label:'Present now',value:'—',note:'not kept in HR Pulse'}]},
  {type:'alerts',title:'Needs action',items:[{tone:'bad',text:'2 employees with an expired driving licence',sub:'Documents tab'}]},
  {type:'list',title:'Today',items:[{label:'On leave today',value:4,list:{k:'leaveToday'}}]},
  {type:'missing',title:'Late coming',text:'Late coming is not kept in HR Pulse.',kept:false},
  {type:'missing',title:'Comp off',text:'This part could not be read just now. Press Refresh.'},
  {type:'heat',title:'Attendance by day',columns:['1','2'],rows:[{label:'Majri OC',cells:[91,null]}]},
]};
const listing={title:'Active employees',total:2,columns:[{key:'code',label:'Code'},{key:'name',label:'Name'},{key:'joined',label:'Joined'}],
  rows:[{code:'CMPL101',name:'Ramesh Kumar',joined:'01-02-2020'},{code:'CMPL202',name:'Mohan Lal',joined:'03-12-2026'}]};
const answers=(more:Record<string,unknown>={})=>vi.mocked(api).mockImplementation(async(_grant,path)=>{
  const asked=String(path);
  if(asked.startsWith('dashboard/list'))return listing as never;
  const tab=new URLSearchParams(asked.split('?')[1]).get('tab')||'';
  return (more[tab]||{...overview,tab}) as never;
});
const show=(tab:Parameters<typeof Dashboard>[0]['tab']='Overview',canApprove=false)=>render(<Dashboard tab={tab} select={()=>{}} grant="grant" actor="hr" notice={()=>{}} canApprove={canApprove} payrollView systemView/>);
const calls=()=>vi.mocked(api).mock.calls.map(call=>String(call[1]));

it('a tab draws the parts the server sends, and says plainly what HR Pulse does not keep',async()=>{
  answers();show();
  expect(await screen.findByText('1,234')).toBeTruthy();
  expect(screen.getByText('As of 14-12-2026 10:00')).toBeTruthy();
  expect(screen.getByText('2 employees with an expired driving licence')).toBeTruthy();
  expect(screen.getByText('Late coming is not kept in HR Pulse.')).toHaveClass('dash-not-kept');
  expect(screen.getByText(/could not be read just now/)).toHaveClass('dash-not-read');
  /* A figure HR Pulse does not have is a dash that cannot be clicked. */
  expect(screen.getByText('Present now').closest('button')).toBeNull();
  expect(within(screen.getByRole('table')).getByText('91')).toHaveClass('good');
  expect(within(screen.getByRole('group',{name:'Dashboard views'})).getAllByRole('button')).toHaveLength(10);
  expect(calls()[0]).toBe('dashboard?tab=overview&month=&site=');
});

it('a click on a number lists the people behind it, with a search and the list sorted by a heading',async()=>{
  answers();show();
  fireEvent.click((await screen.findByText('Active employees')).closest('button')!);
  const box=within(await screen.findByRole('dialog',{name:'Active employees'}));
  expect(calls().at(-1)).toBe('dashboard/list?list='+encodeURIComponent('{"k":"people","f":"active"}')+'&month=2026-12&site=');
  const names=()=>box.getAllByRole('row').slice(1).map(row=>within(row).getAllByRole('cell')[1].textContent);
  expect(names()).toEqual(['Ramesh Kumar','Mohan Lal']);
  /* Joined is a date written day first: it sorts by the day, not by its letters. */
  fireEvent.click(box.getByRole('button',{name:'Joined'}));
  fireEvent.click(box.getByRole('button',{name:'Joined'}));
  expect(names()).toEqual(['Mohan Lal','Ramesh Kumar']);
  fireEvent.change(box.getByRole('searchbox'),{target:{value:'ramesh'}});
  expect(names()).toEqual(['Ramesh Kumar']);
  expect(box.getByText('1 of 2')).toBeTruthy();
  fireEvent.click(box.getByRole('button',{name:'Close'}));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('the month and the site are asked of the server, and Refresh reads again',async()=>{
  answers();show();
  await screen.findByText('1,234');
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'s2'}});
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=overview&month=&site=s2'));
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=overview&month=2026-11&site=s2'));
  const before=calls().length;
  await waitFor(()=>expect(screen.getByRole('button',{name:'Refresh'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  await waitFor(()=>expect(calls().length).toBe(before+1));
});

it('the Payroll tab keeps its own month and no site list; a site of it opens that site\'s lists',async()=>{
  const payroll={tab:'payroll',month:'2026-11',months,sites,sections:[{type:'table',title:'Sr 1',drill:[['days','Days'],['sheets','Salary sheets']],columns:[{key:'site',label:'Site'},{key:'locked',label:'Days locked'}],rows:[{site:'Majri OC',locked:'30 / 30',list:{k:'pay',list:'days',site:'Majri OC'}}]}]};
  answers({payroll});show('Payroll');
  fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
  expect(calls()[0]).toBe('dashboard?tab=payroll&month=&site=');
  expect(screen.queryByLabelText('Site')).toBeNull();
  const lists=within(await screen.findByRole('group',{name:'Lists of this site'}));
  fireEvent.click(lists.getByRole('button',{name:'Salary sheets'}));
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard/list?list='+encodeURIComponent('{"k":"pay","list":"sheets","site":"Majri OC"}')+'&month=2026-11&site='));
});

it('the Approvals tab keeps the approvals to decide under its counts, for a login that may decide',async()=>{
  answers();
  const first=show('Approvals',true);
  expect(await screen.findByText('Approvals to decide')).toBeTruthy();
  first.unmount();
  show('Approvals',false);
  expect(await screen.findByText(/Approval Management access is required/)).toBeTruthy();
  expect(screen.queryByText('Approvals to decide')).toBeNull();
});

it('what the server refuses is shown in its words, and the tabs offered follow the login',async()=>{
  vi.mocked(api).mockRejectedValue(new Error('Dashboard access is required.'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard access is required.');
  expect(dashboardTabsFor(false,false)).toEqual(['Overview','People','Attendance','Leave & Requests','Approvals','Documents','Hiring & Training','Mess & Assets']);
  expect(dashboardTabsFor(true,true)).toHaveLength(10);
});

import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import Dashboard,{dashboardTabsFor} from './Dashboard';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
vi.mock('./WorkingNow',()=>({default:()=>null}));
vi.mock('./Modules',()=>({Approvals:()=><p>Approvals to decide</p>}));

/* Dashboard (owner, 14 Dec 2026, "Build as shown"): the page draws the parts HR Pulse's server sends for a tab, and a
   click on a number lists what is behind it. The same day he asked for a better look with "drill down everywhere": a band
   of headline figures, counts on the tabs, and a panel that slides in and goes deeper with each click (the figure by
   site, its list, one person, one request). The people below are made up. */
beforeEach(()=>{vi.mocked(api).mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

const months=[{key:'2026-12',label:'Dec 2026'},{key:'2026-11',label:'Nov 2026'}],sites=[{id:'s1',name:'Majri OC'},{id:'s2',name:'Sasti OC'}];
const overview={tab:'overview',asOf:'14-12-2026 10:00',month:'2026-12',months,sites,badges:{approvals:{n:108,tone:'bad'},documents:{n:0,tone:'bad'}},
  hero:[{label:'Approvals waiting',value:108,note:'61 older than 3 days',list:{k:'waiting'}},{label:'Away today',value:'—',note:'could not be read',list:{k:'awayToday'}}],sections:[
  {type:'tiles',items:[{label:'Active employees',value:1234,note:'3 sites',list:{k:'people',f:'active'}},{label:'Present now',value:'—',note:'not kept in HR Pulse'}]},
  {type:'alerts',title:'Needs action',items:[{tone:'bad',text:'2 employees with an expired driving licence',sub:'Documents tab'}]},
  {type:'list',title:'Today',items:[{label:'On leave today',value:4,list:{k:'leaveToday'}}]},
  {type:'missing',title:'Late coming',text:'Late coming is not kept in HR Pulse.',kept:false},
  {type:'missing',title:'Comp off',text:'This part could not be read just now. Press Refresh.'},
  {type:'heat',title:'Attendance by day',columns:['1','2'],days:['2026-12-01','2026-12-02'],cell:{k:'dayMarks'},rows:[{label:'Majri OC',site:'s1',cells:[91,null]}]},
  {type:'bars',title:'Who is away',items:[{label:'15 Dec',value:3,list:{k:'away',day:'2026-12-15'}},{label:'16 Dec',value:0,list:{k:'away',day:'2026-12-16'}}]},
  {type:'table',title:'Site-wise',columns:[{key:'site',label:'Site'},{key:'drivers',label:'Driving staff',num:true}],rows:[{site:'Majri OC',drivers:40,lists:{drivers:{k:'people',f:'active',site:'s1',group:'Drivers'}}}],total:{site:'All sites',drivers:40},totalLists:{drivers:{k:'people',f:'active',group:'Drivers'}}},
  {type:'donut',title:'Who we have',center:'active',items:[{label:'Drivers',value:900,list:{k:'people',f:'active',group:'Drivers'}},{label:'Helpers',value:300}]},
  {type:'columns',title:'Joined and left',series:['Joined','Left'],rows:[{label:'Dec',values:[7,0],lists:[{k:'people',f:'joined',month:'2026-12'},{k:'people',f:'left',month:'2026-12'}]}]},
]};
const listing={title:'Active employees',total:2,breakups:[{title:'By site',items:[{label:'Majri OC',value:1,list:{k:'people',f:'active',site:'s1'}},{label:'Sasti OC',value:1,list:{k:'people',f:'active',site:'s2'}}]}],columns:[{key:'code',label:'Code'},{key:'name',label:'Name'},{key:'joined',label:'Joined'}],
  rows:[{code:'CMPL101',name:'Ramesh Kumar',joined:'01-02-2020',open:{k:'person',id:'p1'}},{code:'CMPL202',name:'Mohan Lal',joined:'03-12-2026'}]};
const person={title:'Ramesh Kumar',columns:[],rows:[],total:0,detail:{name:'Ramesh Kumar',sub:'CMPL101 · Dumper Operator · Majri OC',chips:[{text:'Active',tone:'good'},{text:'Driving licence expired',tone:'bad'}],hint:'To change anything, open this person in Employee Master.',sections:[
  {title:'Identity and statutory',items:[{label:'UAN',value:'Missing',tone:'warn'},{label:'Bank account',value:'On record',tone:'good'}]},
  {title:'Requests',toneKey:'status',columns:[{key:'kind',label:'Type'},{key:'code',label:'No.'},{key:'status',label:'Status'}],rows:[{kind:'Leave',code:'LR-1',status:'Waiting for approval',tone:'warn',open:{k:'request',id:'r1'}}]}]}};
const request={title:'Leave LR-1',columns:[],rows:[],total:0,detail:{name:'Leave · LR-1',sub:'Ramesh Kumar · Majri OC',chips:[{text:'Waiting for approval',tone:'warn'}],sections:[{title:'Request',items:[{label:'Days',value:'2'}]}],
  timeline:[{label:'Sent for approval',note:'10-12-2026 09:00',state:'done'},{label:'Regional HR',note:'Waiting with rhr.one · sent 4 days ago',state:'wait'}],links:[{label:'Open Ramesh Kumar',open:{k:'person',id:'p1'}}]}};
const answers=(more:Record<string,unknown>={})=>vi.mocked(api).mockImplementation(async(_grant,path)=>{
  const asked=String(path);
  if(asked.startsWith('dashboard/list')){const spec=JSON.parse(new URLSearchParams(asked.split('?')[1]).get('list')||'{}');
    if(spec.k==='person')return person as never;
    if(spec.k==='request')return request as never;
    return (spec.site?{...listing,title:'Active employees · Majri OC',total:1,breakups:[],rows:listing.rows.slice(0,1)}:listing) as never;}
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
  expect(screen.getByText('Late coming: not kept in HR Pulse.').closest('div')).toHaveClass('dash-notkept');
  expect(screen.getByText(/could not be read just now/)).toHaveClass('dash-not-read');
  /* A figure HR Pulse does not have is a dash that cannot be clicked. */
  expect(screen.getByText('Present now').closest('button')).toBeNull();
  /* Attendance by day is one colour, darker for more, and each box says its site, day and figure. */
  expect(screen.getByText('91')).toHaveClass('h4');
  expect(screen.getByTitle('Majri OC, day 1: 91% present')).toBeTruthy();
  /* The band on top: a headline figure opens its list, one that could not be read does not. The tab says how many wait. */
  expect(screen.getByText('61 older than 3 days').closest('button')).toHaveTextContent('108');
  expect(screen.getByText('Away today').closest('button')).toBeNull();
  expect(screen.getByRole('button',{name:'Approvals'})).toHaveTextContent('Approvals108');
  expect(screen.getByRole('button',{name:'Approvals'})).toHaveAttribute('title','Approvals: 108');
  expect(screen.getByRole('button',{name:'Documents'})).toBeTruthy();
  /* The ring chart names every slice with its figure and share; the columns say theirs to a pointer and to a reader. */
  expect(screen.getByText('Drivers').closest('button')).toHaveTextContent('Drivers90075%');
  expect(screen.getByLabelText('Workforce insight')).toHaveTextContent('100%in operational roles');
  expect(screen.getByLabelText('1,200 of 1,200 active employees are in operational roles')).toBeTruthy();
  expect(screen.getByLabelText('Workforce insight')).toHaveTextContent('Largest groupDrivers · 75%');
  expect(screen.getByRole('button',{name:'Dec · Joined: 7'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Dec · Left: 0'})).toBeNull();
  expect(within(screen.getByRole('group',{name:'Dashboard views'})).getAllByRole('button')).toHaveLength(10);
  expect(calls()[0]).toBe('dashboard?tab=overview&month=&site=');
});

it('a click on a number lists the people behind it, with a search and the list sorted by a heading',async()=>{
  answers();show();
  fireEvent.click((await screen.findByText('1,234')).closest('button')!);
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

it('the panel goes deeper with each click: by site, one person, one request, and the trail steps back',async()=>{
  answers();show();
  fireEvent.click((await screen.findByText('1,234')).closest('button')!);
  const panel=()=>within(screen.getByRole('dialog'));
  /* The figure split by site: a click on a site narrows the same list. */
  await screen.findByRole('dialog',{name:'Active employees'});
  fireEvent.click(panel().getByText('Sasti OC').closest('button')!);
  await screen.findByRole('dialog',{name:'Active employees · Majri OC'});
  expect(calls().at(-1)).toContain(encodeURIComponent('{"k":"people","f":"active","site":"s2"}'));
  /* A name opens the person: statutory details as on record or missing, never the numbers. */
  fireEvent.click(panel().getByRole('button',{name:'CMPL101'}));
  await screen.findByRole('dialog',{name:'Ramesh Kumar'});
  expect(panel().getByText('Driving licence expired')).toHaveClass('dash-chip','bad');
  expect(panel().getByText('Missing')).toHaveClass('warn');
  /* A request of the person opens with the steps of its approval. */
  fireEvent.click(panel().getByRole('button',{name:'Leave'}));
  await screen.findByRole('dialog',{name:'Leave · LR-1'});
  expect(panel().getByText('Regional HR').closest('li')).toHaveClass('wait');
  expect(panel().getByText(/Waiting with rhr.one/)).toBeTruthy();
  /* The trail: Overview › list › site › person › request. Escape and Back step one level back, the first crumb closes. */
  expect(within(panel().getByRole('navigation',{name:'Where you are'})).getAllByRole('button').map(button=>button.textContent)).toEqual(['Overview','Active employees','Active employees · Majri OC','Ramesh Kumar']);
  fireEvent.keyDown(window,{key:'Escape'});
  await screen.findByRole('dialog',{name:'Ramesh Kumar'});
  fireEvent.click(panel().getByRole('button',{name:'Back'}));
  await screen.findByRole('dialog',{name:'Active employees · Majri OC'});
  fireEvent.click(within(panel().getByRole('navigation')).getByRole('button',{name:'Overview'}));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('bars, the boxes of a day and the total line of a table open their lists too',async()=>{
  answers();show();
  await screen.findByText('1,234');
  const last=()=>decodeURIComponent(calls().at(-1)!);
  const shut=async()=>{fireEvent.click(await screen.findByRole('button',{name:'Close'}));};
  /* A bar of a day: the people away on that day. A day with nobody is not a click. */
  fireEvent.click(screen.getByRole('button',{name:'15 Dec: 3'}));
  await waitFor(()=>expect(last()).toContain('{"k":"away","day":"2026-12-15"}'));
  expect(screen.queryByRole('button',{name:'16 Dec: 0'})).toBeNull();
  await shut();
  /* A box of the attendance grid: the marks of that site on that day. */
  fireEvent.click(screen.getByRole('button',{name:'91'}));
  await waitFor(()=>expect(last()).toContain('{"k":"dayMarks","site":"s1","day":"2026-12-01"}'));
  await shut();
  /* The total line: the same figure for every site together. */
  const table=within(screen.getByText('Site-wise').closest('section')!);
  const forty=table.getAllByRole('button',{name:'40'});
  expect(forty).toHaveLength(2);
  fireEvent.click(forty[1]);
  await waitFor(()=>expect(last()).toContain('{"k":"people","f":"active","group":"Drivers"}'));
});

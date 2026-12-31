import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import Dashboard,{dashboardTabsFor} from './Dashboard';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
vi.mock('./WorkingNow',()=>({default:()=><p>Working now strip</p>}));
vi.mock('./Modules',()=>({Approvals:()=><p>Approvals to decide</p>}));

/* Dashboard (owner, 14 Dec 2026, "Build as shown"): the page draws the parts HR Pulse's server sends for a tab, and a
   click on a number lists what is behind it. The same day he asked for a better look with "drill down everywhere": a band
   of headline figures, counts on the tabs, and a panel that slides in and goes deeper with each click (the figure by
   site, its list, one person, one request). The people below are made up. */
beforeEach(()=>{vi.mocked(api).mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

const months=[{key:'2026-12',label:'Dec 2026'},{key:'2026-11',label:'Nov 2026'}],sites=[{id:'s1',name:'Majri OC'},{id:'s2',name:'Sasti OC'}];
const overview={tab:'overview',asOf:'14-12-2026 10:00',month:'2026-12',months,sites,period:{months:12,label:'Dec 2025 – Nov 2026'},badges:{approvals:{n:108,tone:'bad'},documents:{n:0,tone:'bad'}},
  hero:[{label:'Approvals waiting',value:108,note:'61 older than 3 days',list:{k:'waiting'}},{label:'Absent, Nov 2026',value:'—',note:'could not be read',list:{k:'aMarks',mark:'absent',from:'2026-11',to:'2026-11',kind:'all'}}],sections:[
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
const calls=()=>vi.mocked(api).mock.calls.map(call=>String(call[1])).filter(path=>!/^(person-form|bank-accounts)\?/.test(path)); // the two frozen boxes read for themselves

it('a tab draws the parts the server sends, and says plainly what HR Pulse does not keep',async()=>{
  answers();show();
  expect(await screen.findByText('1,234')).toBeTruthy();
  expect(screen.getByText('Dec 2026 · trends over Dec 2025 – Nov 2026 (whole months) · as of 14-12-2026 10:00')).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'HR Analytics',level:1})).toBeNull();
  expect(screen.queryByText('Where things stand today and how they have moved month by month. Click any figure for its list.')).toBeNull();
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
  expect(screen.getByText('Absent, Nov 2026').closest('button')).toBeNull();
  expect(screen.getByRole('button',{name:'Approvals'})).toHaveTextContent('Approvals108');
  expect(screen.getByRole('button',{name:'Approvals'})).toHaveAttribute('title','Approvals: 108');
  expect(screen.getByRole('button',{name:'Documents & data health'})).toBeTruthy();
  /* The ring chart names every slice with its figure and share; the columns say theirs to a pointer and to a reader. */
  expect(screen.getByText('Drivers').closest('button')).toHaveTextContent('Drivers90075%');
  expect(screen.getByLabelText('Workforce insight')).toHaveTextContent('100%in operational roles');
  expect(screen.getByLabelText('1,200 of 1,200 active employees are in operational roles')).toBeTruthy();
  expect(screen.getByLabelText('Workforce insight')).toHaveTextContent('Largest groupDrivers · 75%');
  expect(screen.getByRole('button',{name:'Dec · Joined: 7'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Dec · Left: 0'})).toBeNull();
  expect(within(screen.getByRole('group',{name:'HR Analytics views'})).getAllByRole('button')).toHaveLength(11);
  expect(calls()[0]).toBe('dashboard?tab=overview&month=&site=&kind=all&months=12');
  /* Working now is on the Overview only. */
  expect(screen.getByText('Working now strip')).toBeTruthy();
});

it('a click on a number lists the people behind it, with a search and the list sorted by a heading',async()=>{
  answers();show();
  fireEvent.click((await screen.findByText('1,234')).closest('button')!);
  const box=within(await screen.findByRole('dialog',{name:'Active employees'}));
  expect(calls().at(-1)).toBe('dashboard/list?list='+encodeURIComponent('{"k":"people","f":"active"}')+'&month=2026-12&site=&kind=all');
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
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=overview&month=&site=s2&kind=all&months=12'));
  fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}});
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=overview&month=2026-11&site=s2&kind=all&months=12'));
  const before=calls().length;
  await waitFor(()=>expect(screen.getByRole('button',{name:'Refresh'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  await waitFor(()=>expect(calls().length).toBe(before+1));
});

it('the Payroll tab keeps its own month and no site list; a site of it opens that site\'s lists',async()=>{
  const payroll={tab:'payroll',month:'2026-11',months,sites,sections:[{type:'table',title:'Sr 1',drill:[['days','Days'],['sheets','Salary sheets']],columns:[{key:'site',label:'Site'},{key:'locked',label:'Days locked'}],rows:[{site:'Majri OC',locked:'30 / 30',list:{k:'pay',list:'days',site:'Majri OC'}}]}]};
  answers({payroll});show('Payroll & cost');
  fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
  expect(calls()[0]).toBe('dashboard?tab=payroll&month=&site=&kind=all&months=12');
  expect(screen.queryByLabelText('Site')).toBeNull();
  const lists=within(await screen.findByRole('group',{name:'Lists of this site'}));
  fireEvent.click(lists.getByRole('button',{name:'Salary sheets'}));
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard/list?list='+encodeURIComponent('{"k":"pay","list":"sheets","site":"Majri OC"}')+'&month=2026-11&site=&kind=all'));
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
  expect(await screen.findByText('Dashboard access is required.')).toHaveAttribute('role','alert');
  expect(dashboardTabsFor(false,false)).toEqual(['Overview','People & workforce','Attrition & retention','Attendance','Leave & OD','Approvals','Documents & data health','Hiring & training','Mess & assets']);
  expect(dashboardTabsFor(true,true)).toHaveLength(11);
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

/* HR Analytics (owner, 15 Dec 2026): the Dashboard and HR Analytics as one page. Its line and grid charts, the Kind of
   work and Trend over filters, the heading between the parts of a tab and the two kinds of line of one attention card. */
const trends={tab:'attrition',asOf:'15-12-2026 10:00',month:'2026-12',months,sites,period:{months:12,label:'Dec 2025 – Nov 2026'},hero:[],sections:[
  {type:'tiles',items:[{label:'Left within 90 days',value:4,list:{k:'aPeople',f:'early',from:'2025-12',to:'2026-11',kind:'all'}},{label:'Marked Left, no leaving date',value:0}]},
  {type:'heading',title:'Month by month'},
  {type:'trend',title:'Headcount, month by month',labels:['Oct 2026','Nov 2026'],series:[{name:'Headcount',values:[780,790],lists:[{k:'aPeople',f:'head',from:'2026-10',to:'2026-10'},{k:'aPeople',f:'head',from:'2026-11',to:'2026-11'}]}]},
  {type:'grid',title:'Who is still here, by month of joining',columns:['After 1 month','After 3 months'],unit:'%',rows:[{label:'Oct 2026 · 10 joined',cells:[90,null],lists:[{k:'aPeople',f:'cohort',month:'2026-10',after:'1'},{k:'aPeople',f:'cohort',month:'2026-10',after:'3'}]}]},
  {type:'alerts',title:'Needs your attention',items:[{tone:'bad',text:'1 driver has an expired licence',group:'To act on',list:{k:'docs'}},{tone:'warn',text:'Majri OC loses people fastest',group:'What stands out',list:{k:'aPeople',f:'left'}}]},
]};

it('Kind of work and Trend over are asked of the server for every tab, and the lists follow the kind',async()=>{
  answers({attrition:trends});show('Attrition & retention');
  expect(await screen.findByText('Headcount, month by month')).toBeTruthy();
  /* Working now is not under the other tabs. */
  expect(screen.queryByText('Working now strip')).toBeNull();
  fireEvent.change(screen.getByLabelText('Kind of work'),{target:{value:'driving'}});
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=attrition&month=&site=&kind=driving&months=12'));
  fireEvent.change(screen.getByLabelText('Trend over'),{target:{value:'6'}});
  await waitFor(()=>expect(calls().at(-1)).toBe('dashboard?tab=attrition&month=&site=&kind=driving&months=6'));
  fireEvent.click((await screen.findByText('Left within 90 days')).closest('button')!);
  await screen.findByRole('dialog');
  expect(calls().at(-1)).toMatch(/&kind=driving$/);
});

it('a point of the line, a box of the grid and a tile open their lists; a nought and a blank box open nothing',async()=>{
  answers({attrition:trends});show('Attrition & retention');
  expect(await screen.findByRole('heading',{name:'Month by month'})).toHaveClass('dash-sect');
  fireEvent.click(await screen.findByRole('button',{name:'Nov 2026 · Headcount: 790'}));
  expect(await within(await screen.findByRole('dialog')).findByText('Ramesh Kumar')).toBeTruthy();
  expect(calls().at(-1)).toContain(encodeURIComponent('{"k":"aPeople","f":"head","from":"2026-11","to":"2026-11"}'));
  fireEvent.keyDown(window,{key:'Escape'});
  fireEvent.click(screen.getByRole('button',{name:'Oct 2026 · 10 joined · After 1 month: 90%'}));
  await screen.findByRole('dialog');
  expect(calls().at(-1)).toContain(encodeURIComponent('"f":"cohort"'));
  fireEvent.keyDown(window,{key:'Escape'});
  expect(screen.queryByRole('button',{name:/After 3 months/})).toBeNull();
  expect(screen.getByText('Marked Left, no leaving date').closest('button')).toBeNull();
  /* One attention card, its two kinds of line under their own headings. */
  expect(screen.getAllByRole('heading',{level:4}).map(one=>one.textContent)).toEqual(['To act on','What stands out']);
});

it('shows the line as a table on request, its figures still opening their lists',async()=>{
  answers({attrition:trends});show('Attrition & retention');
  fireEvent.click(await screen.findByRole('button',{name:'Show as a table'}));
  expect(screen.getByRole('columnheader',{name:/Month/})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'790'}));
  expect(await screen.findByRole('dialog')).toBeTruthy();
});

/* Owner, 31 Dec 2026: "make this both freezed … it should be not be hidden anytime". */
/* Then, seeing it live: "make it freezzed but inside driver master details". */
it('both waiting lists stand frozen at the top of Serial No. 1 while it is open, on every tab, and are read again after a form was open',async()=>{
  const reads=()=>vi.mocked(api).mock.calls.filter(call=>/^(person-form|bank-accounts)\?waiting=1/.test(String(call[1]))).length;
  vi.mocked(api).mockImplementation(async(_grant,path)=>(/waiting=1/.test(String(path))?{rows:[],batches:[],minutes:60}:/figures=1/.test(String(path))?{none:3,saved:2}:String(path).startsWith('dashboard/list')?{title:'Active employees',total:0,columns:[],rows:[]}:/driver-master/.test(String(path))?{asOf:'x',cells:[]}:/left-added/.test(String(path))?{asOf:'x',month:'2026-12',months:[],sites:[],cells:[],payroll:true}:/update-progress/.test(String(path))?{read:true,sites:[],users:[],people:[],categories:[]}:overview) as never);
  const openSerial=()=>fireEvent.click(screen.getByRole('button',{name:/Driver Master Details/}));
  const page=show();
  await screen.findByText('1,234');expect(document.querySelector('.ow-box')).toBeNull();expect(reads()).toBe(0);
  openSerial();
  const form=await screen.findByRole('group',{name:'Employee form: waiting for OTP'}),bank=await screen.findByRole('group',{name:'Bank accounts: waiting for OTP'}),serial=screen.getByRole('region',{name:/Serial No. 1/});
  expect(form.parentElement).toBe(bank.parentElement);expect(form.parentElement).toHaveClass('ow-pin');
  expect(form.compareDocumentPosition(bank)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(serial).toContainElement(bank);expect(form.compareDocumentPosition(within(serial).getByRole('region',{name:/where their data came from/}))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(await within(bank).findByRole('button',{name:'3 No bank for salary, to be entered'})).toBeTruthy();
  const before=reads();
  fireEvent.click((await screen.findByText('1,234')).closest('button')!);
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'Close'}));
  await waitFor(()=>expect(reads()).toBe(before+3)); // the two boxes, and the drafts under Step 1
  page.unmount();show('Leave & OD');openSerial();
  expect(await screen.findByRole('group',{name:'Bank accounts: waiting for OTP'})).toBeTruthy();
});

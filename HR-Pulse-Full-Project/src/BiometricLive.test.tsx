import {beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import BiometricLive,{hourLabel,hourRange,shownOf,span,whyOf} from './BiometricLive';
import {readTable} from './smartPrint/smartPrintModel';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const cells=(state:string,minutes:number)=>Array.from({length:24},(_,hour)=>hour<=10?{state,minutes,counted:60,silent:state==='amber'?['Workshop']:[]}:{state:'grey',minutes:0,counted:0});
const machine=(key:string,name:string,state:string,tone:string)=>({key,name,location:'',serial:'SN'+key,state,firstContact:'2026-12-21T01:00:00Z',lastContact:'2026-12-21T04:00:00Z',cells:cells(tone,tone==='green'?60:0),
  esslName:'eSSL '+name,downSince:state==='silent'?'2026-12-21T01:30:00Z':null,downMinutes:state==='silent'?180:0,reason:state==='silent'?'This machine or its cable.':'',answeredBy:state==='silent'?'System':'',outage:null as number|null});
const outage={id:7,siteId:'s2',site:'Sasti OC',startedAt:'2026-12-21T01:30:00Z',endedAt:null,alerts:1,machines:['Gate'],systemHead:'unknown',systemHeadLabel:'Not known',systemProof:'likely',systemReason:'The machine stopped calling.',
  ackBy:'',ackAt:null,siteHead:'',siteHeadLabel:'',siteReason:'',siteBy:'',siteAt:null,decision:'',finalHead:'',finalHeadLabel:'',delayHeadLabel:'',decidedBy:'',decidedAt:null,decisionRemark:'',
  state:'waiting',stateLabel:'Waiting for the site\'s reason',counted:{key:'unknown',label:'Not known (likely)',firm:false},minutes:180,log:[{at:'2026-12-21T01:45:00Z',what:'opened',detail:''}]};
const board=(canConfirm=false)=>({asOf:'21-12-2026 10:00 AM',now:'2026-12-21T04:30:00Z',date:'2026-12-21',today:'2026-12-21',nowHour:10,countingSince:'2026-12-21T00:00:00Z',lastCount:'2026-12-21T04:30:00Z',
  rules:{liveWithinMinutes:5,alertHours:2,answerHours:12},feed:{at:'2026-12-21T04:29:40Z',stale:false,devices:36,staleMinutes:5},heads:[{key:'power',name:'Power'},{key:'site-staff',name:'Site staff'},{key:'unknown',name:'Not known'}],canConfirm,everySite:true,
  told:{linked:['rohitkarade'],missing:['anoop']},
  sites:[{id:'s1',name:'Majri OC',status:'partly',statusLabel:'Partly live',total:2,connected:2,live:1,awaiting:0,noSerial:0,lastContact:'2026-12-21T04:29:00Z',silentMinutes:0,reason:'Workshop silent.',outage:null,lastImport:null,siteHr:['majri.hr'],
     cells:cells('amber',30),machines:[machine('a','Main gate','live','green'),machine('b','Workshop','silent','red')]},
    {id:'s2',name:'Sasti OC',status:'down',statusLabel:'Not live',total:1,connected:1,live:0,awaiting:0,noSerial:0,lastContact:'2026-12-21T01:30:00Z',silentMinutes:180,reason:'The machine stopped calling.',outage:7,lastImport:null,siteHr:[],
     cells:cells('red',0),machines:[machine('c','Gate','silent','red')]}],
  outages:[outage],unknown:[{serial:'STRANGER9',name:'CHD M2 · STORE Chandrapur HO',lastPing:'2026-12-21T04:29:00Z',online:true,listed:true,firstSeen:'2026-12-21T02:00:00Z',lastSeen:'2026-12-21T04:00:00Z',hits:12}]});
const month={asOf:'21-12-2026 10:00 AM',month:'2026-12',heads:[{key:'power',name:'Power'}],lines:[{site:'Sasti OC',outages:2,minutes:300,heads:{power:300},notAnswered:1,open:1,time:'5 h',average:'2 h 30 m',ack:'20 m'}]};
let confirm=false;
beforeEach(()=>{confirm=false;vi.mocked(api).mockReset();vi.mocked(api).mockImplementation(async(_grant,path,method)=>(method==='POST'?{ok:true}:String(path).includes('view=month')?month:board(confirm)) as never);});
const start=async()=>{render(<BiometricLive grant="g"/>);fireEvent.click(screen.getByRole('button',{name:/Biometric Live/}));await screen.findAllByText('Sasti OC');
  return {sites:screen.getByRole('region',{name:'Sites now'}),grid:screen.getByRole('region',{name:'Hour by hour'}),outages:screen.getByRole('region',{name:'Outages'})};};

it('is closed and reads nothing until serial number 3 is clicked',()=>{
  render(<BiometricLive grant="g"/>);
  expect(api).not.toHaveBeenCalled();
  expect(screen.getByRole('button',{name:/Biometric Live/})).toHaveAttribute('aria-expanded','false');
});

it('shows each site now, who is not on the bot, and the sites with no Site HR',async()=>{
  const {sites}=await start();
  const row=[...within(sites).getByRole('button',{name:'Sasti OC'}).closest('tr')!.querySelectorAll('td')].map(cell=>cell.textContent);
  expect(row[0]).toBe('2');expect(row[3]).toBe('0');expect(row[4]).toBe('1');expect(row[5]).toBe('Not live');expect(row[7]).toBe('3 h');
  // The figures on top: machines, online, offline, and the sites by colour.
  expect([...sites.querySelectorAll('.bl-band span')].map(one=>one.textContent)).toEqual(['3Machines','1Online','2Offline','0Sites live','1Sites partly live','1Sites not live']);
  expect(within(sites).getByText(/1 machine offline: Workshop\. Press the site for each reason\./)).toBeInTheDocument();
  expect(within(sites).getByText(/Not on the CALIBER HR bot, so not told: anoop\./)).toBeInTheDocument();
  expect(within(sites).getByText(/No Site HR \(HR Manager\) is set.*Sasti OC/)).toBeInTheDocument();
  expect(screen.getByText('STRANGER9')).toBeInTheDocument();
});

it('a click on a red box, an orange box or a status says why',async()=>{
  const {sites,grid}=await start();
  const sasti=within(grid).getByRole('button',{name:'Sasti OC'}).closest('tr')!;
  fireEvent.click(within(sasti as HTMLElement).getAllByRole('button',{name:/^9 AM – 10 AM: Not live in this hour/})[0]);
  const why=within(grid).getByRole('status');
  expect(why).toHaveTextContent('Sasti OC · 9 AM – 10 AM · Not live in this hour');expect(why).toHaveTextContent('Offline in all 60 minutes checked.');expect(why).toHaveTextContent(/offline (since|from)/);
  const majri=within(grid).getByRole('button',{name:'Majri OC'}).closest('tr')!;
  fireEvent.click(within(majri as HTMLElement).getAllByRole('button',{name:/^9 AM – 10 AM: Live for part of the hour/})[0]);
  expect(within(grid).getByRole('status')).toHaveTextContent(/Offline for (all or )?part of the hour: Workshop\./);
  fireEvent.click(within(sites).getByRole('button',{name:'Partly live'}));
  expect(within(grid).getByRole('status')).toHaveTextContent('1 of 2 connected machines are in touch now.');
  // A site opens its machines, each with its own hours.
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  expect(within(grid).getByText('Workshop')).toBeInTheDocument();expect(within(grid).getByRole('button',{name:/All sites/})).toBeInTheDocument();
});

it('numbers the lines of the grid and shows each machine\'s serial no., on the screen and on the print',async()=>{
  const {grid}=await start();
  const table=grid.querySelector('table.bl-grid') as HTMLTableElement;
  expect([...table.tBodies[0].rows].map(row=>row.cells[0].textContent)).toEqual(['1','1.1','1.2','2','2.1']);
  expect([...table.tHead!.rows[0].cells].slice(0,4).map(cell=>cell.textContent)).toEqual(['Sr.','Site / machine','Status','12 AM –1 AM']);
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  expect([...table.tHead!.rows[0].cells].slice(0,3).map(cell=>cell.textContent)).toEqual(['Sr.','Machine','Machine serial no.']);
  expect([...table.tBodies[0].rows].map(row=>[row.cells[0].textContent,row.cells[2].textContent])).toEqual([['1','SNa'],['2','SNb']]);
  // What Print / Export reads from the grid: the line number and the serial no. are columns of the paper.
  const read=readTable(table);
  expect(read.columns.slice(0,3).map(column=>column.label)).toEqual(['Sr.','Machine','Machine serial no.']);
  expect(read.rows.map(row=>row.c2)).toEqual(['SNa','SNb']);
});

it('the grid says the status in colour, and each box a tick, the minutes off or a cross',async()=>{
  const {grid}=await start();
  const table=grid.querySelector('table.bl-grid') as HTMLTableElement,row=(at:number)=>{const sites=table.tBodies[0].querySelectorAll('tr.bl-siterow');return (sites.length?sites[at]:table.tBodies[0].rows[at]) as HTMLTableRowElement;};
  const status=(at:number,cell:number)=>[row(at).cells[cell].querySelector('.bl-status')!.className,row(at).cells[cell].textContent];
  const marks=(at:number)=>[...row(at).querySelectorAll('.bl-cell')].map(one=>one.getAttribute('data-mark'));
  expect(status(0,2)).toEqual(['bl-status partly','Partly live1 of 2 offline']);
  expect(status(1,2)[0]).toBe('bl-status down');expect(status(1,2)[1]).toMatch(/^Not livesince 7:00/);
  expect(marks(0)[9]).toBe('1 of 2');expect(marks(1)[9]).toBe('✕');expect(marks(1)[15]).toBe('');
  // Every machine stands under its site, hour by hour, without a click.
  expect([...table.tBodies[0].rows].map(one=>one.cells[1].firstChild?.textContent)).toEqual(['Majri OC','Main gate','Workshop','Sasti OC','Gate']);
  expect(table.tBodies[0].rows[2].querySelector('.bl-status')!.className).toBe('bl-status down');
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  expect(status(0,3)).toEqual(['bl-status live','Online']);expect(status(1,3)[0]).toBe('bl-status down');
  expect(marks(0)[9]).toBe('✓');expect(marks(1)[9]).toBe('✕');
  // The print has no tick or cross in its letters: it reads words.
  const read=readTable(table);
  expect(read.columns[3].label).toBe('Status');expect(read.rows[1].c3).toMatch(/^Offline since 7:00/);
  expect(read.columns.map(column=>column.label)).toContain('9 AM – 10 AM');
  expect([read.rows[0].c13,read.rows[1].c13]).toEqual(['On','Off']);
});

it('an offline machine is red back to its last ping where nothing was counted; an online one stays grey',()=>{
  const seen=board(),grey={state:'grey',minutes:0,counted:0};
  const site=seen.sites[0],[online,offline]=site.machines;
  online.cells=online.cells.map((cell,hour)=>hour<10?{...grey}:cell) as never;offline.cells=offline.cells.map((cell,hour)=>hour<10?{...grey}:cell) as never;
  offline.downSince='2026-12-21T01:40:00Z'; // 7:10 am
  const at=(hour:number,machine:unknown,from:unknown=seen)=>shownOf(from as never,site as never,hour,machine as never);
  expect(at(6,offline)).toMatchObject({tone:'grey',mark:''});
  expect(at(7,offline)).toMatchObject({tone:'red',back:true,mark:'7:10',text:'Off from 7:10'});
  expect(at(8,offline)).toMatchObject({tone:'red',back:true,mark:'✕'});
  expect(at(10,offline)).toMatchObject({tone:'red',back:false});expect(at(11,offline)).toMatchObject({tone:'grey'});
  expect(at(8,online)).toMatchObject({tone:'grey'});
  // Down since another day: the whole day before counting is red, and the day before the last ping is not.
  offline.downSince='2026-12-19T18:06:00Z';expect(at(0,offline)).toMatchObject({back:true,mark:'✕'});
  expect(at(0,offline,{...seen,date:'2026-12-18',nowHour:-1})).toMatchObject({tone:'grey'});
  // The list stopped at 8:30 am: nothing is said of an hour that began after it.
  const stale={...seen,feed:{at:'2026-12-21T03:00:00Z',stale:true,devices:36,staleMinutes:5}};
  expect(at(8,offline,stale)).toMatchObject({back:true});expect(at(9,offline,stale)).toMatchObject({tone:'grey'});
  // Part of an hour: the minutes off.
  online.cells[10]={state:'amber',minutes:56,counted:60} as never;expect(at(10,online)).toMatchObject({tone:'amber',mark:'4 min off'});
  const why=whyOf(seen as never,{site:'s1',hour:8,machine:'b'});
  expect(why).toMatchObject({tone:'red'});expect(why.title).toContain('Offline');expect(why.lines[0]).toMatch(/^Offline since 19 Dec.*by eSSL's last ping\.$/);
});

it('a machine with no serial no. says so, and its line is still counted for the print',async()=>{
  const waiting=board();waiting.sites[0].machines=[{...machine('a','Driver Operator','no-serial','grey'),serial:''}];
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:waiting) as never);
  const {grid}=await start();
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  const table=grid.querySelector('table.bl-grid') as HTMLTableElement;
  expect(table.tBodies[0].rows[0].cells[2].textContent).toBe('Not in Machine Master');
  expect(readTable(table).rows).toHaveLength(1);
});

it('the site writes its reason; only the three who confirm see Pass and Reject',async()=>{
  const {outages}=await start();
  fireEvent.click(within(outages).getByRole('button',{name:'Open'}));
  expect(within(outages).queryByRole('button',{name:/Pass the site's answer/})).toBeNull();
  fireEvent.change(within(outages).getByLabelText('What caused it'),{target:{value:'power'}});
  fireEvent.change(within(outages).getByLabelText('What happened'),{target:{value:'Feeder fault 7 to 10'}});
  fireEvent.click(within(outages).getByRole('button',{name:'Save the reason'}));
  await vi.waitFor(()=>expect(api).toHaveBeenCalledWith('g','biometric-live/reason','POST',{id:7,head:'power',reason:'Feeder fault 7 to 10'}));
});

it('Virat, Vinod or Rohit reject and set the responsibility',async()=>{
  confirm=true;const {outages}=await start();
  fireEvent.click(within(outages).getByRole('button',{name:'Open'}));
  expect(within(outages).getByRole('button',{name:/Pass the site's answer/})).toBeDisabled();
  fireEvent.change(within(outages).getByLabelText('Responsibility (for a rejection)'),{target:{value:'site-staff'}});
  fireEvent.change(within(outages).getByLabelText('Remark'),{target:{value:'PC switched off'}});
  fireEvent.click(within(outages).getByRole('button',{name:'Reject and set it'}));
  await vi.waitFor(()=>expect(api).toHaveBeenCalledWith('g','biometric-live/decide','POST',{id:7,head:'site-staff',delayHead:'',remark:'PC switched off',decision:'reject'}));
});

it('the month shows each site\'s hours under their head',async()=>{
  await start();
  const part=screen.getByRole('region',{name:'The month, site-wise'});
  const row=[...(await within(part).findByText('Sasti OC')).closest('tr')!.querySelectorAll('td')].map(cell=>cell.textContent);
  expect(row).toEqual(['1','Sasti OC','2','5.0','5.0','2 h 30 m','20 m','1','1']);
});

it('words: hours, spans, and an hour still to come',()=>{
  expect(hourLabel(0)).toBe('12 AM');expect(hourLabel(13)).toBe('1 PM');expect(hourRange(11)).toBe('11 AM – 12 PM');expect(hourRange(23)).toBe('11 PM – 12 AM');expect(span(150)).toBe('2 h 30 m');expect(span(0)).toBe('0 m');expect(span(1500)).toBe('1 d 1 h');
  expect(whyOf(board() as never,{site:'s1',hour:15}).lines).toEqual(['This hour is still to come.']);
});

it('a site opens its machines: green or red, down since, down for, the reason and who answered',async()=>{
  const seen=board();seen.sites[1].machines[0].outage=7;
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:seen) as never);
  const {sites,outages}=await start();
  expect(screen.queryByRole('region',{name:'Machines of the site'})).toBeNull();
  fireEvent.click(within(sites).getByRole('button',{name:'Majri OC'}));
  const part=screen.getByRole('region',{name:'Machines of the site'});
  expect(within(part).getByRole('heading',{name:/Machines of Majri OC.*2 machines · 1 online · 1 offline/})).toBeInTheDocument();
  const rows=[...part.querySelectorAll('tbody tr')].map(row=>[...row.querySelectorAll('td')].map(cell=>cell.textContent));
  expect(rows[0].slice(0,4)).toEqual(['1','Main gateeSSL: eSSL Main gate','SNa','Online']);expect(rows[0][5]).toBe('');
  expect(rows[1].slice(1,4)).toEqual(['WorkshopeSSL: eSSL Workshop','SNb','Offline']);expect(rows[1][5]).toMatch(/21 Dec/);expect(rows[1].slice(6,9)).toEqual(['3 h','This machine or its cable.','System']);
  expect(part.querySelector('tbody tr:nth-child(2) .bl-status')).toHaveClass('down');expect(part.querySelector('tbody tr:nth-child(1) .bl-status')).toHaveClass('live');
  // Smart Print reads the machines of the site with their serial no.
  expect(readTable(part.querySelector('table') as HTMLTableElement).rows).toHaveLength(2);
  // A machine with a line for its reason opens it under Outages.
  fireEvent.click(within(sites).getByRole('button',{name:'Sasti OC'}));
  fireEvent.click(within(screen.getByRole('region',{name:'Machines of the site'})).getByRole('button',{name:'Write the reason'}));
  expect(within(outages).getByLabelText('What caused it')).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('region',{name:'Machines of the site'})).getByRole('button',{name:/Back to all sites/}));
  expect(screen.queryByRole('region',{name:'Machines of the site'})).toBeNull();
});

it('says when the eSSL list has not come, or has stopped coming; and lists what eSSL has that the Machine Master has not',async()=>{
  const stopped={...board(),feed:{at:'2026-12-21T03:00:00Z',stale:true,devices:36,staleMinutes:5}};
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:stopped) as never);
  const {sites}=await start();
  expect(within(sites).getByRole('alert')).toHaveTextContent(/eSSL list not received since 21 Dec/);
  expect(within(sites).queryByText(/Connect the machines/)).toBeNull();
  const extra=screen.getByRole('region',{name:'In eSSL but not in the Machine Master'});
  expect([...extra.querySelectorAll('tbody td')].map(cell=>cell.textContent).slice(0,4)).toEqual(['1','CHD M2 · STORE Chandrapur HO','STRANGER9','Online']);
});

it('before the program is installed on the eSSL server PC the page says so',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:{...board(),feed:{at:null,stale:false,devices:0,staleMinutes:5}}) as never);
  const {sites}=await start();
  expect(within(sites).getByRole('alert')).toHaveTextContent(/has not been received yet/);
});

// Punches fetched from eSSL by themselves (22 Dec 2026): the page says when they last came, what waits, and when they stop.
it('says that punches come from eSSL, how many wait and why, and when they have stopped coming',async()=>{
  const punchFeed={at:'2026-12-21T04:28:00Z',stale:false,staleMinutes:30,from:'2026-12-01',added:7082,lastPunch:'2026-12-21T09:55:00+05:30',waiting:{machine:12,locked:3,serials:[{serial:'jnp2242100332',punches:12}]}};
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:{...board(),punchFeed}) as never);
  const {sites}=await start();
  expect(within(sites).getByRole('columnheader',{name:'Last punches received'})).toBeInTheDocument();
  expect(within(sites).getByText(/Attendance punches come from eSSL by themselves, for dates from 01-12-2026/)).toBeInTheDocument();
  const waiting=within(sites).getByText(/15 punches from eSSL are waiting/).closest('p')!;
  expect(waiting).toHaveTextContent(/12 are of a machine that is not an Active machine of the Machine Master \(serial no\. jnp2242100332: 12\)/);
  expect(waiting).toHaveTextContent(/3 are of locked days: a locked day does not change/);
  expect(within(sites).queryByText(/Punches not received from eSSL/)).toBeNull();
});

it('says when punches have stopped coming from eSSL; without the program the page is as before',async()=>{
  const punchFeed={at:'2026-12-21T03:00:00Z',stale:true,staleMinutes:30,from:'2026-12-01',added:10,lastPunch:null,waiting:{machine:0,locked:0,serials:[]}};
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:{...board(),punchFeed}) as never);
  const first=await start();
  expect(within(first.sites).getByRole('alert')).toHaveTextContent(/Punches not received from eSSL since 21 Dec/);
  cleanup();
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('view=month')?month:{...board(),punchFeed:{...punchFeed,at:null,stale:false}}) as never);
  const {sites}=await start();
  expect(within(sites).getByRole('columnheader',{name:'Last .DAT import'})).toBeInTheDocument();
  expect(within(sites).getByText(/Attendance itself still comes from each machine's \.DAT import/)).toBeInTheDocument();
});

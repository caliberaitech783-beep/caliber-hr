import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import BiometricLive,{hourLabel,span,whyOf} from './BiometricLive';
import {readTable} from './smartPrint/smartPrintModel';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const cells=(state:string,minutes:number)=>Array.from({length:24},(_,hour)=>hour<=10?{state,minutes,counted:60,silent:state==='amber'?['Workshop']:[]}:{state:'grey',minutes:0,counted:0});
const machine=(key:string,name:string,state:string,tone:string)=>({key,name,location:'',serial:'SN'+key,state,firstContact:'2026-12-21T01:00:00Z',lastContact:'2026-12-21T04:00:00Z',cells:cells(tone,tone==='green'?60:0)});
const outage={id:7,siteId:'s2',site:'Sasti OC',startedAt:'2026-12-21T01:30:00Z',endedAt:null,alerts:1,machines:['Gate'],systemHead:'unknown',systemHeadLabel:'Not known',systemProof:'likely',systemReason:'The machine stopped calling.',
  ackBy:'',ackAt:null,siteHead:'',siteHeadLabel:'',siteReason:'',siteBy:'',siteAt:null,decision:'',finalHead:'',finalHeadLabel:'',delayHeadLabel:'',decidedBy:'',decidedAt:null,decisionRemark:'',
  state:'waiting',stateLabel:'Waiting for the site\'s reason',counted:{key:'unknown',label:'Not known (likely)',firm:false},minutes:180,log:[{at:'2026-12-21T01:45:00Z',what:'opened',detail:''}]};
const board=(canConfirm=false)=>({asOf:'21-12-2026 10:00 AM',now:'2026-12-21T04:30:00Z',date:'2026-12-21',today:'2026-12-21',nowHour:10,countingSince:'2026-12-21T00:00:00Z',lastCount:'2026-12-21T04:30:00Z',
  rules:{liveWithinMinutes:3,alertHours:2,answerHours:12},heads:[{key:'power',name:'Power'},{key:'site-staff',name:'Site staff'},{key:'unknown',name:'Not known'}],canConfirm,everySite:true,
  told:{linked:['rohitkarade'],missing:['anoop']},
  sites:[{id:'s1',name:'Majri OC',status:'partly',statusLabel:'Partly live',total:2,connected:2,live:1,awaiting:0,noSerial:0,lastContact:'2026-12-21T04:29:00Z',silentMinutes:0,reason:'Workshop silent.',outage:null,lastImport:null,siteHr:['majri.hr'],
     cells:cells('amber',30),machines:[machine('a','Main gate','live','green'),machine('b','Workshop','silent','red')]},
    {id:'s2',name:'Sasti OC',status:'down',statusLabel:'Not live',total:1,connected:1,live:0,awaiting:0,noSerial:0,lastContact:'2026-12-21T01:30:00Z',silentMinutes:180,reason:'The machine stopped calling.',outage:7,lastImport:null,siteHr:[],
     cells:cells('red',0),machines:[machine('c','Gate','silent','red')]}],
  outages:[outage],unknown:[{serial:'STRANGER9',firstSeen:'2026-12-21T02:00:00Z',lastSeen:'2026-12-21T04:00:00Z',hits:12}]});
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
  expect(row[0]).toBe('2');expect(row[3]).toBe('0 of 1');expect(row[6]).toBe('3 h');expect(row[8]).toBe('Not live');
  expect(within(sites).getByText(/Not on the CALIBER HR bot, so not told: anoop\./)).toBeInTheDocument();
  expect(within(sites).getByText(/No Site HR \(HR Manager\) is set.*Sasti OC/)).toBeInTheDocument();
  expect(screen.getByText('STRANGER9')).toBeInTheDocument();
});

it('a click on a red box, an orange box or a status says why',async()=>{
  const {sites,grid}=await start();
  const sasti=within(grid).getByRole('button',{name:'Sasti OC'}).closest('tr')!;
  fireEvent.click(within(sasti as HTMLElement).getAllByRole('button',{name:/^9 AM: Not live in this hour/})[0]);
  const why=within(grid).getByRole('status');
  expect(why).toHaveTextContent('Sasti OC · 9 AM · Not live in this hour');expect(why).toHaveTextContent('In touch 0 of the 60 minutes counted.');expect(why).toHaveTextContent('Outage from');
  const majri=within(grid).getByRole('button',{name:'Majri OC'}).closest('tr')!;
  fireEvent.click(within(majri as HTMLElement).getAllByRole('button',{name:/^9 AM: Live for part of the hour/})[0]);
  expect(within(grid).getByRole('status')).toHaveTextContent('Silent in this hour: Workshop.');
  fireEvent.click(within(sites).getByRole('button',{name:'Partly live'}));
  expect(within(grid).getByRole('status')).toHaveTextContent('1 of 2 connected machines are in touch now.');
  // A site opens its machines, each with its own hours.
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  expect(within(grid).getByText('Workshop')).toBeInTheDocument();expect(within(grid).getByRole('button',{name:/All sites/})).toBeInTheDocument();
});

it('numbers the lines of the grid and shows each machine\'s serial no., on the screen and on the print',async()=>{
  const {grid}=await start();
  const table=grid.querySelector('table.bl-grid') as HTMLTableElement;
  expect([...table.tBodies[0].rows].map(row=>row.cells[0].textContent)).toEqual(['1','2']);
  expect([...table.tHead!.rows[0].cells].slice(0,3).map(cell=>cell.textContent)).toEqual(['Sr.','Site','12 AM']);
  fireEvent.click(within(grid).getByRole('button',{name:'Majri OC'}));
  expect([...table.tHead!.rows[0].cells].slice(0,3).map(cell=>cell.textContent)).toEqual(['Sr.','Machine','Machine serial no.']);
  expect([...table.tBodies[0].rows].map(row=>[row.cells[0].textContent,row.cells[2].textContent])).toEqual([['1','SNa'],['2','SNb']]);
  // What Print / Export reads from the grid: the line number and the serial no. are columns of the paper.
  const read=readTable(table);
  expect(read.columns.slice(0,3).map(column=>column.label)).toEqual(['Sr.','Machine','Machine serial no.']);
  expect(read.rows.map(row=>row.c2)).toEqual(['SNa','SNb']);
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
  expect(hourLabel(0)).toBe('12 AM');expect(hourLabel(13)).toBe('1 PM');expect(span(150)).toBe('2 h 30 m');expect(span(0)).toBe('0 m');expect(span(1500)).toBe('1 d 1 h');
  expect(whyOf(board() as never,{site:'s1',hour:15}).lines).toEqual(['This hour is still to come.']);
});

it('shows how to connect a machine, to whom the steps went, and sends them again',async()=>{
  const steps=['Give the machine internet.','Server Address hr-api-cmll-783.azurewebsites.net.'];
  const waiting={...board().sites[0],id:'s3',name:'Gauri OC',status:'awaiting',statusLabel:'Awaiting contact',connected:0,live:0,awaiting:1,noSerial:1,siteHr:['gauri.hr'],connect:{sentAt:'2026-12-21T05:00:00Z',sentTo:['gauri.hr'],missing:[],by:'system',times:1},
    machines:[{...machine('g','Gate','awaiting','grey')},{...machine('h','Office','no-serial','grey'),serial:''}]};
  vi.mocked(api).mockImplementation(async(_grant,path,method)=>(method==='POST'?{ok:true,sent:['gauri.hr']}:String(path).includes('view=month')?month:{...board(),connectSteps:steps,sites:[...board().sites,waiting]}) as never);
  const {sites}=await start();
  expect(within(sites).getByText(/1 site has a machine that is not connected yet/)).toBeInTheDocument();
  expect(within(sites).getByText(steps[1])).toBeInTheDocument();
  expect(within(sites).getByText(/Gate: serial no\. SNg, has not called yet · Office: no serial no\. in the Machine Master/)).toBeInTheDocument();
  fireEvent.click(within(sites).getByRole('button',{name:'Send again'}));
  await vi.waitFor(()=>expect(api).toHaveBeenCalledWith('g','biometric-live/connect-steps','POST',{site:'s3'}));
  expect(await within(sites).findByText(/Sent to gauri\.hr\./)).toBeInTheDocument();
});

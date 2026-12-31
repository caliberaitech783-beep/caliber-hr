import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import BankUpdates,{BankWaitingBox,ofStatus,THIS_MONTH,reportLines,siteFigures,waitLines,type ReportRow,type WaitRow} from './BankUpdates';

/* Owner, 31 Dec 2026: a separate waiting list for new banks, one OTP of the RHR for all of them, the salary check and the report.
   The server is a stand-in; the people and the numbers are made up. */
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
const grant='a'.repeat(43);
const old={bankName:'State Bank of India',accountNo:'10000004821',ifsc:'SBIN0000001',branch:'Rajura'};
const row=(n:number,more:Partial<WaitRow>={}):WaitRow=>({id:'r'+n,person:'p'+n,code:'CMLL9000'+n,name:'SAMPLE '+n,site:n<3?'Majri OB':'Jayant OB',rhr:[n<3?'Virat Singh':'Vinod Pinjarkar'],old,state:'RHR',note:'',salary:true,reason:'Old account closed',
  bankName:'Canara Bank',accountNo:'7050000445'+n,ifsc:'CNRB0000007',branch:'Warora',file:true,by:'Majri HR',at:'31-12-2026, 10:00',batch:null,mayReturn:true,...more});
const list=(id:string,to:string,count:number)=>({id,sentTo:[to],count,expires:'2026-12-31T07:00:00Z',at:'31-12-2026, 11:30',triesLeft:5,requestedBy:'Majri HR',mine:true});
function server(rows:WaitRow[]){
  const calls:Record<string,unknown>[]=[];let now=rows,batches:ReturnType<typeof list>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    if(!init?.body)return Response.json(String(url).includes('request=')?{mime:'image/png',name:'passbook.png',data:btoa('png')}:{rows:now,batches});
    const body=JSON.parse(String(init.body));calls.push(body);
    if(body.action==='send'){const groups=new Map<string,WaitRow[]>();for(const one of now.filter(x=>body.ids.includes(x.id)))groups.set(one.rhr[0],[...(groups.get(one.rhr[0])||[]),one]);
      batches=[...groups].map(([to,mine],i)=>list('b'+i,to,mine.length));now=now.map(one=>body.ids.includes(one.id)?{...one,state:'SENT',batch:batches.find(b=>b.sentTo[0]===one.rhr[0])!}:one);return Response.json({batches});}
    if(body.action==='verify'){if(body.otp==='000000')return Response.json({error:'Wrong OTP. 4 attempts left.'},{status:400});
      const mine=now.filter(one=>one.batch?.id===body.batch),bad=mine.slice(1),good=mine.slice(0,1);batches=batches.filter(b=>b.id!==body.batch);
      now=now.filter(one=>!good.includes(one)).map(one=>bad.includes(one)?{...one,state:'RHR',batch:null,note:'This account now belongs to CMLL90009 SOME ONE.'}:one);
      return Response.json({saved:good.map(one=>({code:one.code,name:one.name,salary:true,from:'Dec 2026'})),refused:bad.map(one=>({code:one.code,name:one.name,reason:'This account now belongs to CMLL90009 SOME ONE.'}))});}
    if(body.action==='back'){now=now.map(one=>body.ids.includes(one.id)?{...one,state:'BACK',note:body.reason}:one);return Response.json({sentBack:[]});}
    if(body.action==='drop'){now=now.filter(one=>one.id!==body.id);return Response.json({removed:true});}
    return Response.json({});
  }));
  return calls;
}

it('ticks many employees of any site and sends one OTP to each RHR; saved ones leave, a refused one is named and stays',async()=>{
  const calls=server([row(1),row(2),row(3),row(4,{state:'BACK',note:'Passbook is not readable'})]),onClose=vi.fn();
  render(<BankUpdates grant={grant} onClose={onClose}/>);
  await screen.findByRole('table',{name:'Bank accounts waiting for OTP'});
  expect(screen.queryByRole('checkbox',{name:'Tick SAMPLE 4'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Tick all 3'}));
  fireEvent.click(screen.getByRole('button',{name:'Send one OTP to RHR for 3 ticked'}));
  await screen.findByText('2 OTPs are sent for 3 employees: Virat Singh (2), Vinod Pinjarkar (1). Enter it below.');
  expect(calls[0]).toEqual({action:'send',ids:['r1','r2','r3']});
  const box=within(screen.getByRole('group',{name:'OTP of Virat Singh'}));
  fireEvent.change(box.getByLabelText('OTP'),{target:{value:'000000'}});fireEvent.click(box.getByRole('button',{name:'Verify and save 2'}));
  await screen.findByText('Wrong OTP. 4 attempts left.');expect((box.getByLabelText('OTP') as HTMLInputElement).value).toBe('');
  await waitFor(()=>expect((box.getByLabelText('OTP') as HTMLInputElement).disabled).toBe(false));
  fireEvent.change(box.getByLabelText('OTP'),{target:{value:'123456'}});fireEvent.click(box.getByRole('button',{name:'Verify and save 2'}));
  await screen.findByText('1 employee saved in Employee Master. The Directors are told on Telegram.');
  expect(screen.getByRole('alert')).toHaveTextContent('SAMPLE 2 (CMLL90002): This account now belongs to CMLL90009 SOME ONE.');
  expect(screen.queryByText('SAMPLE 1')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Close bank updates'}));expect(onClose).toHaveBeenCalledWith(true);
});

it('the RHR opens the passbook and sends one back with a reason; a line is removed after a question; figures and search narrow the list',async()=>{
  const calls=server([row(1),row(2),row(3)]);vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:()=>'blob:x',revokeObjectURL:()=>{}}));
  render(<BankUpdates grant={grant} onClose={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'View the passbook of SAMPLE 1'}));
  await screen.findByAltText('passbook.png');fireEvent.keyDown(document,{key:'Escape'});
  await waitFor(()=>expect(screen.queryByAltText('passbook.png')).toBeNull());expect(screen.getByRole('dialog',{name:'Bank updates'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Send back SAMPLE 1'}));
  const back=screen.getByRole('button',{name:'Send back'}) as HTMLButtonElement;expect(back.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Reason for sending back'),{target:{value:'Passbook is not readable'}});fireEvent.click(back);
  await screen.findByText(/SAMPLE 1 is sent back/);expect(calls[0]).toEqual({action:'back',ids:['r1'],reason:'Passbook is not readable'});
  fireEvent.click(screen.getByRole('button',{name:/Sent back or not saved/}));
  expect(within(screen.getByRole('table',{name:'Bank accounts waiting for OTP'})).getAllByRole('row')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button',{name:/^3All$/}));
  fireEvent.change(screen.getByLabelText('Search'),{target:{value:'sample 3 jayant'}});
  expect(within(screen.getByRole('table',{name:'Bank accounts waiting for OTP'})).getAllByRole('row')).toHaveLength(2);
  const ask=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true),remove=screen.getByRole('button',{name:'Remove SAMPLE 3 from the waiting list'});
  fireEvent.click(remove);expect(calls).toHaveLength(1);fireEvent.click(remove);
  await waitFor(()=>expect(calls[1]).toEqual({action:'drop',id:'r3'}));expect(ask).toHaveBeenCalledTimes(2);
  await screen.findByText(/SAMPLE 3 is taken out of the list/);
});

const line=(more:Partial<ReportRow>):ReportRow=>({id:'x',person:'p1',code:'CMLL90001',name:'SAMPLE 1',site:'Majri OB',gone:false,oldBank:'State Bank of India',oldAccount:'10000004821',oldIfsc:'SBIN0000001',oldBranch:'Rajura',newBank:'Canara Bank',newAccount:'70500004451',newIfsc:'CNRB0000007',newBranch:'Warora',
  use:'For salary',reason:'Old account closed',passbook:'Uploaded',file:{person:'p1',account:'a1'},by:'Majri HR',at:'30-12-2026, 10:00',day:'2026-12-30',otpAt:'31-12-2026, 11:00',approvedBy:'Virat Singh',approvedAt:'31-12-2026, 11:10',status:'Updated',note:'',from:'Dec 2026',pulse:'New bank received',...more});

it('the report: site by site, then the employees of the site pressed; status and dates narrow it; the site figures count an employee once',async()=>{
  const rows=[line({}),line({id:'y',oldBank:'Union Bank'}),line({id:'z',code:'CMLL90003',name:'SAMPLE 3',site:'Jayant OB',status:"Waiting for RHR's OTP",approvedBy:'',approvedAt:'',from:'',pulse:''}),line({id:'n',code:'CMLL90004',name:'SAMPLE 4',newBank:'',newAccount:'',status:'No bank on record',file:null})],asked:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{asked.push(String(url));return Response.json({rows,sites:[{site:'Jayant OB',rhr:'Vinod Pinjarkar',employees:5},{site:'Majri OB',rhr:'Virat Singh',employees:7}],from:'',to:'',more:false,max:5000,pulseRead:true,at:'31-12-2026, 12:00'});}));
  render(<BankUpdates grant={grant} start="report" onClose={vi.fn()}/>);
  const sites=await screen.findByRole('table',{name:'Bank update report, site by site'});
  expect(within(within(sites).getByText('Majri OB').closest('tr')!).getAllByRole('cell').map(cell=>cell.textContent)).toEqual(['Majri OB','Virat Singh','7','1','1','0','0','1','100%']);
  expect(within(sites).getAllByRole('row').at(-1)).toHaveTextContent('Total122110150%');
  fireEvent.click(within(sites).getByRole('button',{name:'Jayant OB'}));
  const table=()=>screen.getByRole('table',{name:'Bank update report'});
  expect(within(table()).getAllByRole('row')).toHaveLength(2);
  fireEvent.click(within(sites).getByRole('button',{name:'Jayant OB'}));
  fireEvent.change(screen.getByLabelText('Status'),{target:{value:'Updated'}});
  expect(within(table()).getAllByRole('row')).toHaveLength(3);expect(table()).toHaveTextContent('New bank received');
  fireEvent.change(screen.getByLabelText('Entered from'),{target:{value:'2026-12-30'}});fireEvent.click(screen.getByRole('button',{name:'Show'}));
  await waitFor(()=>expect(asked.at(-1)).toMatch(/report=1&from=2026-12-30$/));
  expect(siteFigures(rows).entered).toBe(2);
  expect(reportLines(rows)[0]).toMatchObject({code:'CMLL90001',oldAccount:'10000004821',newAccount:'70500004451',approvedBy:'Virat Singh',from:'Dec 2026',pulse:'New bank received'});
  expect(waitLines([row(1,{state:'SENT'})])[0]).toMatchObject({status:'OTP sent to RHR',use:'For salary',oldAccount:'10000004821'});
});

it('every figure of Step 1 opens the employees it counts, the total too; a nought is no button',async()=>{
  const rows=[line({}),line({id:'y',oldBank:'Union Bank'}),line({id:'s',code:'CMLL90002',name:'SAMPLE 2',status:'OTP sent'}),line({id:'w',code:'CMLL90003',name:'SAMPLE 3',site:'Jayant OB',status:"Waiting for RHR's OTP"}),line({id:'n',code:'CMLL90004',name:'SAMPLE 4',status:'No bank on record',file:null})],asked:string[]=[];
  const staff=[{person:'p1',code:'CMLL90001',name:'SAMPLE 1',site:'Majri OB',designation:'Fitter',accountNo:'70500004451'},{person:'p7',code:'CMLL90007',name:'SAMPLE 7',site:'Majri OB',designation:'Helper',accountNo:''}];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{asked.push(String(url));return Response.json(String(url).includes('employees=1')?{people:staff}:{rows,sites:[{site:'Jayant OB',rhr:'Vinod Pinjarkar',employees:0},{site:'Majri OB',rhr:'Virat Singh',employees:2}],from:'',to:'',more:false,max:5000,pulseRead:true,at:'31-12-2026, 12:00'});}));
  render(<BankUpdates grant={grant} start="report" onClose={vi.fn()}/>);
  const sites=within(await screen.findByRole('table',{name:'Bank update report, site by site'})),press=(name:string)=>fireEvent.click(sites.getByRole('button',{name}));
  const names=()=>within(screen.getByRole('table',{name:'Bank update report'})).getAllByRole('button',{name:/^Bank accounts of/}).map(one=>one.textContent);
  fireEvent.change(screen.getByLabelText('Search'),{target:{value:'nobody'}});
  press('Bank entered, Majri OB: 2');expect(names()).toEqual(['SAMPLE 1','SAMPLE 1','SAMPLE 2']);
  expect(screen.getByRole('heading',{name:'Step 2. Bank entered (all): employees of Majri OB (2 employees, 3 changes)'})).toBeTruthy();
  press('Waiting for RHR, Majri OB: 1');expect(names()).toEqual(['SAMPLE 2']);
  press('Waiting for RHR, all sites: 2');expect(names()).toEqual(['SAMPLE 2','SAMPLE 3']);
  press('No bank on record, Majri OB: 1');expect(names()).toEqual(['SAMPLE 4']);
  expect(sites.queryByRole('button',{name:/^Sent back/})).toBeNull();expect(sites.queryByRole('button',{name:/^Employees, Jayant/})).toBeNull();
  press('Employees, Majri OB: 2');
  const everyone=await screen.findByRole('table',{name:'Employees of the site'});
  expect(asked.at(-1)).toMatch(/employees=1&site=Majri\+OB$/);expect(within(everyone).getAllByRole('row')).toHaveLength(3);
  expect(everyone).toHaveTextContent('Updated');expect(within(everyone).getAllByRole('row')[2]).toHaveTextContent('None on recordNo change entered');
  // The site's name shows everything of the site again.
  press('Majri OB');expect(names()).toHaveLength(4);
});

it('the frozen bank box shows its five figures and opens the window at each; it stays when the list cannot be read; a login that may not open it sees none',async()=>{
  const rows=[row(1),row(2,{state:'BACK',note:'x'}),row(3,{state:'SENT'})];
  const read=(url:string)=>url.includes('figures=1')?{none:38,saved:27}:url.includes('check=1')?{at:'31-12-2026, 11:00',sites:[{site:'Majri OB',rhr:'Virat Singh',employees:2,ready:0,waiting:1,none:1}],
    people:[{person:'p8',code:'CMLL90008',name:'NO BANK',site:'Majri OB',designation:'',kind:'none',wrong:'No bank',todo:'Add'},{person:'p1',code:'CMLL90001',name:'WAITS',site:'Majri OB',designation:'',kind:'waiting',wrong:'w',todo:'t'}]}:{rows,batches:[]};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(read(String(url)))));
  const {unmount,rerender}=render(<BankWaitingBox grant={grant} refresh={0} onSaved={vi.fn()}/>);
  await screen.findByRole('button',{name:'38 No bank for salary, to be entered'});
  const figures=screen.getByRole('group',{name:'Bank accounts: waiting for OTP, in figures'});
  expect(within(figures).getAllByRole('button').map(one=>one.getAttribute('aria-label'))).toEqual(["1 Waiting for the RHR's OTP",'1 OTP sent, to be entered','1 Sent back or not saved','38 No bank for salary, to be entered','27 Saved in Employee Master this month']);
  fireEvent.click(within(figures).getByRole('button',{name:/Sent back/}));
  const wait=await screen.findByRole('table',{name:'Bank accounts waiting for OTP'});
  expect(within(wait).getAllByRole('row')).toHaveLength(2);expect(within(wait).getByText('SAMPLE 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Close bank updates'}));
  fireEvent.click(within(figures).getByRole('button',{name:/No bank/}));
  const people=await screen.findByRole('table',{name:'Employees to finish before the salary'});
  expect(within(people).getByText('NO BANK')).toBeTruthy();expect(within(people).queryByText('WAITS')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Close bank updates'}));
  // A later read that fails keeps the earlier figures and says so.
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'x'},{status:410})));
  rerender(<BankWaitingBox grant={grant} refresh={1} onSaved={vi.fn()}/>);
  expect((await screen.findByRole('alert')).textContent).toContain('these are the earlier figures');
  expect(screen.getByRole('button',{name:'38 No bank for salary, to be entered'})).toBeTruthy();unmount();
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Edit on Employee Master is needed for the bank accounts.'},{status:403})));
  const {container}=render(<BankWaitingBox grant={grant} refresh={0} onSaved={vi.fn()}/>);
  await waitFor(()=>expect(fetch).toHaveBeenCalled());await new Promise(done=>setTimeout(done,20));expect(container.textContent).toBe('');
});

it('Saved this month is what was approved in the month the report is read in',()=>{
  const of=(status:string,approvedAt:string)=>ofStatus({status,approvedAt},THIS_MONTH,'31-12-2026, 11:00');
  expect([of('Updated','02-12-2026, 10:00'),of('Updated','30-11-2026, 10:00'),of('OTP sent',''),of('Updated','02-12-2025, 10:00')]).toEqual([true,false,false,false]);
});

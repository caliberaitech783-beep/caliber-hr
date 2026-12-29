import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import DriverMaster from './DriverMaster';

/* Serial No. 1 › Update progress: an Excel import in HR figure opens the step report on the page. Everybody below is made up. */
vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const master={asOf:'21-12-2026 17:30',cells:[{site:'Jayant OB',group:'Drivers',category:'Volvo Driver',software:20,excel:73,updated:7},{site:'Sasti OB',group:'Drivers',category:'Scania Driver',software:5,excel:10,updated:0}]};
const change={asOf:'21-12-2026 17:30',month:'2026-12',months:[{key:'2026-12',label:'Nov 2026 to Dec 2026'}],beforeLabel:'Nov 2026',afterLabel:'Dec 2026',payroll:true,sites:[],cells:[]};
const sites=[{site:'Sasti OB',todo:10,done:8,complete:6,approvedPartly:2,approvedPct:80,balance:2,partly:1,pct:60,now:['chetan'],last:'2 min ago',lastAt:'2026-12-21T11:58:00Z',lastBy:'chetan',lastCode:'CMLL8',lastName:'RAJU SAKET'},
  {site:'Jayant OB',todo:80,done:7,complete:3,approvedPartly:4,approvedPct:9,balance:73,partly:12,pct:4,now:[],last:'3 h ago',lastAt:'2026-12-21T09:00:00Z',lastBy:'anita',lastCode:'CMLL1',lastName:'ABDUL HAK'}];
const users=[{by:'anita',completed:5,full:2,approvedPartly:3,partly:9,boxes:60,saves:20,employees:14,last:'3 h ago',lastAt:'2026-12-21T09:00:00Z',now:false,top:['Bank name','UAN']},{by:'bharat',completed:2,full:1,approvedPartly:1,partly:3,boxes:11,saves:6,employees:5,last:'5 h ago',lastAt:'2026-12-21T07:00:00Z',now:false,top:['PAN']}];
const people=[{code:'CMLL1',name:'ABDUL HAK',designation:'Volvo Driver',changed:['Bank name','UAN'],missing:['PAN'],at:'21-12-2026 14:30',by:'anita',status:'Partly',open:{k:'person',id:'p1'}}];
const categories=[{category:'Volvo Driver',group:'Drivers',todo:50,done:5,complete:2,approvedPartly:3,balance:45,partly:8,pct:4},{category:'Helper',group:'Helpers',todo:30,done:2,complete:1,approvedPartly:1,balance:28,partly:4,pct:3}];
// One change waiting for the Site HR's OTP: the block of Waiting for OTP stands right under Step 1 (29 Dec 2026).
const waiting={max:0,minutes:60,batches:[],rows:[{id:'w1',person:'p1',code:'CMLL1',name:'ABDUL HAK',site:'Jayant OB',rhr:['Vinod'],fields:['UAN'],requestedBy:'anita',at:'21-12-2026, 14:30',note:'',batch:null,stage:'SITE',region:'NCL',group:'Driver'}]};
let asked:URLSearchParams[]=[];
beforeEach(()=>{asked=[];vi.mocked(api).mockReset();vi.mocked(api).mockImplementation(async(_grant,path)=>{
  const text=String(path);if(text.includes('left-added'))return change as never;if(text.includes('person-form'))return waiting as never;if(!text.includes('update-progress'))return master as never;
  const params=new URLSearchParams(text.split('?')[1]);asked.push(params);const place=params.get('place')||'',by=params.get('by')||'';
  return {asOf:'21-12-2026 17:31',read:true,place,by,cat:by==='*'?params.get('cat')||'':'',show:by==='*'?params.get('show')||'balance':'',sites,users:place?users:[],people:by?people:[],categories:place?categories:[]} as never;});});
const start=async()=>{const open=vi.fn();render(<DriverMaster grant="g" open={open}/>);fireEvent.click(screen.getByRole('button',{name:/Driver Master Details/}));
  const a=screen.getByRole('region',{name:/where their data came from/});await within(a).findAllByText('Sasti OB');return {open,a};};
// Table A is the first table of the block; Update progress stands under it.
const inA=(a:HTMLElement,site:string)=>within(within(a.querySelector('table')!).getByText(site).closest('tr')!);
const cells=(row:Element|null)=>[...row!.querySelectorAll('td')].map(cell=>cell.textContent);

it('an Excel import in HR figure of a site opens the sites, then who has updated there, then what was updated',async()=>{
  const {open,a}=await start();
  // Step 1 is open at once, for every site, with Waiting for OTP right under it (owner, 29 Dec 2026).
  const before=await screen.findByRole('region',{name:'Update progress'});
  await within(before).findByText('Step 1 · All sites · update progress · All employees');
  expect(asked[0].get('place')).toBe('');expect(within(before).queryByRole('button',{name:'Close'})).toBeNull();
  const tiles=await within(before).findByRole('group',{name:'Waiting for OTP, in figures'});
  expect([...tiles.querySelectorAll('strong')].map(one=>one.textContent)).toEqual(['1','0','0','0','0']);
  expect(within(before).getByText(/^Step 1/).compareDocumentPosition(tiles)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  asked=[];
  fireEvent.click(inA(a,'Jayant OB').getByRole('button',{name:'73'}));
  expect(open).not.toHaveBeenCalled();
  const box=await screen.findByRole('region',{name:'Update progress'});
  await vi.waitFor(()=>expect(asked.length).toBeGreaterThan(0));
  // Step 1: best first, with the rank, who is working now and the last save.
  await within(box).findByText('Step 1 · All sites · update progress · All employees');
  const first=within(box).getAllByText('Sasti OB')[0].closest('tr');
  expect(cells(first)).toEqual(['1','Sasti OB','1 · chetan','2 min ago','chetan','CMLL8 · RAJU SAKET','10','6','2','2','1','60%','80%','Average']);
  const table=first!.closest('table')!;
  expect(cells(table.tFoot!.rows[0])).toHaveLength(table.tHead!.rows[0].cells.length);
  fireEvent.click(within(table).getByRole('button',{name:'Last worked by'}));
  expect(cells(table.tBodies[0].rows[0]).slice(1,6)).toEqual(['Jayant OB','Nobody','3 h ago','anita','CMLL1 · ABDUL HAK']);
  expect(asked[0].get('place')).toBe('Jayant OB');
  // A site's figure opens on Step 3, the site's categories (owner, 23 Dec 2026); no names until a figure is pressed.
  expect(asked[0].get('by')).toBe('');
  await within(box).findByText('Step 3 · Jayant OB · category-wise total, done and balance');
  expect(within(box).queryByText(/^Step 4/)).toBeNull();
  // Step 2: the logins of the site that was pressed.
  await within(box).findByText('Step 2 · Jayant OB · who has updated');
  expect(cells(within(box).getByRole('button',{name:'anita'}).closest('tr'))).toEqual(['1','anita','2','3','9','60','20','3 h ago','Bank name, UAN']);
  expect(within(box).getByText(/3 of 80 100% complete · 4 approved, partly filled · 12 partly filled, not approved · 73 still under Excel import in HR/)).toBeTruthy();
  // Step 3 (owner, 23 Dec 2026): category-wise total, done and balance; a figure lists those names in Step 4.
  await within(box).findByText('Step 3 · Jayant OB · category-wise total, done and balance');
  expect(cells(within(box).getByText('Volvo Driver',{selector:'strong'}).closest('tr'))).toEqual(['1','Volvo Driver','50','2','3','45','8','4%']);
  expect(cells(within(box).getByText('Total',{selector:'strong'}).closest('tr'))).toEqual(['','Total','80','3','4','73','12','4%']);
  fireEvent.click(within(box).getByRole('button',{name:'Approved, partly filled: Volvo Driver, 3'}));
  await within(box).findByText('Step 4 · Jayant OB · Volvo Driver · approved, partly filled');
  expect([asked[asked.length-1].get('by'),asked[asked.length-1].get('cat'),asked[asked.length-1].get('show')]).toEqual(['*','Volvo Driver','partly']);
  fireEvent.click(within(box).getByRole('button',{name:'100% complete: Volvo Driver, 2'}));
  await within(box).findByText('Step 4 · Jayant OB · Volvo Driver · 100% complete');
  expect(asked[asked.length-1].get('show')).toBe('complete');
  // Step 4: the employees of a login: names of boxes only, and the name opens the person card.
  fireEvent.click(within(box).getByRole('button',{name:'anita'}));
  await within(box).findByText('Step 4 · Jayant OB · updated by anita');
  expect(cells(within(box).getByText('ABDUL HAK',{selector:'button'}).closest('tr'))).toEqual(['1','CMLL1','ABDUL HAK','Volvo Driver','Bank name, UAN','PAN','21-12-2026 14:30','anita','Partly','Not read']);
  fireEvent.click(within(box).getByRole('button',{name:'ABDUL HAK'}));
  expect(open).toHaveBeenCalledWith({k:'person',id:'p1'});
  // Today only, the balance, and Close.
  fireEvent.click(within(box).getAllByRole('button',{name:'Today'})[0]);
  await vi.waitFor(()=>expect(asked[asked.length-1].get('day')).toBe('today'));
  fireEvent.click(within(box).getByRole('button',{name:/73 employees still under Excel import in HR/}));
  await within(box).findByText('Step 4 · Jayant OB · still under Excel import in HR (balance)');
  expect(asked[asked.length-1].get('by')).toBe('*');
  // Close of a site's view goes back to every site: Step 1 never leaves the page.
  fireEvent.click(within(box).getByRole('button',{name:'Close'}));
  const again=await screen.findByRole('region',{name:'Update progress'});
  await vi.waitFor(()=>expect(asked[asked.length-1].get('place')).toBe(''));
  expect(within(again).queryByText(/^Step 2/)).toBeNull();
},20000);

it('the Total line opens every site only, and says so when the Audit Trail was not read',async()=>{
  const {a}=await start();
  fireEvent.click(within(a.querySelector('tfoot')!).getByRole('button',{name:'83'}));
  const box=await screen.findByRole('region',{name:'Update progress'});
  await within(box).findByText('Step 1 · All sites · update progress · All employees');
  expect([asked[0].get('drivers'),asked[0].get('place')]).toEqual(['','']);
  expect(within(box).queryByText(/^Step 2/)).toBeNull();
  fireEvent.click(within(box).getByRole('button',{name:'Sasti OB'}));
  await within(box).findByText('Step 2 · Sasti OB · who has updated');
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?{asOf:'x',read:false,sites:[],users:[],people:[]}:String(path).includes('left-added')?change:master) as never);
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  expect(await within(box).findByText(/could not be read from the Audit Trail/)).toBeTruthy();
  expect(within(box).queryByText(/^Step 1/)).toBeNull();
});

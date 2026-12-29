import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import DriverMaster from './DriverMaster';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const master={asOf:'21-12-2026 08:30',cells:[{site:'Jayant OB',group:'Drivers',category:'Volvo Driver',software:20,excel:73,updated:7,complete:2,partly:5},{site:'Jayant OB',group:'Operators',category:'Dozer Operator',software:0,excel:30},{site:'Sasti OB',group:'Drivers',category:'Scania Driver',software:5,excel:10}]};
const none={before:0,after:0,left:0,leave:0,check:0,movedIn:0,movedOut:0,added:0};
// Update progress stands under table A always (29 Dec 2026); here it has no site to show.
const steps={asOf:'21-12-2026 08:30',read:true,place:'',by:'',sites:[],users:[],people:[],categories:[]};
const change={asOf:'21-12-2026 08:30',month:'2026-12',months:[{key:'2026-12',label:'Nov 2026 to Dec 2026'}],beforeLabel:'Nov 2026',afterLabel:'Dec 2026',payroll:true,
  sites:[{site:'Jayant OB',state:'ready',before:true},{site:'Sasti OB',state:'waiting',before:true}],
  cells:[{site:'Jayant OB',group:'Drivers',category:'Volvo Driver',...none,before:100,after:95,left:4,leave:2,check:1,added:2},{site:'Sasti OB',group:'Drivers',category:'Scania Driver',...none,before:15,added:3}]};
beforeEach(()=>{vi.mocked(api).mockReset();vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?steps:String(path).includes('left-added')?change:master) as never);});
const start=async()=>{const open=vi.fn();render(<DriverMaster grant="g" open={open}/>);fireEvent.click(screen.getByRole('button',{name:/Driver Master Details/}));
  const a=screen.getByRole('region',{name:/where their data came from/}),b=screen.getByRole('region',{name:/left and added/});await within(a).findByText('Total employees',{selector:'div>*,div'}).catch(()=>null);await within(b).findByText('Sasti OB');return {open,a,b};};
const row=(part:HTMLElement,name:string)=>[...within(part).getByText(name).closest('tr')!.querySelectorAll('td')].map(cell=>cell.textContent);

it('is closed and reads nothing until serial number 1 is clicked',()=>{
  render(<DriverMaster grant="g" open={()=>{}}/>);
  expect(api).not.toHaveBeenCalled();
  expect(screen.getByRole('button',{name:/Driver Master Details/})).toHaveAttribute('aria-expanded','false');
});

/* Owner, 22–23 Dec 2026: MIS HR enrolled + Excel import in HR + Excel to MIS HR updated = Total employees; no Drivers / Not drivers split. */
it('A shows MIS HR enrolled, Excel import in HR, Excel to MIS HR updated and the total for each site; a site opens its categories; a number opens the names',async()=>{
  const {open,a}=await start();
  expect([...a.querySelectorAll('thead th')].map(cell=>cell.textContent)).toEqual(['Sr.','Site','MIS HR enrolled','Excel import in HR','Updated · 100% complete','Updated · partly filled (approved by OTP)','Total employees','On leave (31+ days absent)','Inactive (90+ days absent)']);
  // The Employee Status not read: its two columns say so, never noughts.
  expect(row(a,'Jayant OB')).toEqual(['1','Jayant OB','20','103','2','5','130','not read','not read']);
  expect([...a.querySelectorAll('tfoot td')].map(cell=>cell.textContent)).toEqual(['','Total','25','113','2','5','145','not read','not read']);
  expect(within(a).queryByRole('button',{name:'Drivers'})).toBeNull();
  expect(within(a).queryByRole('button',{name:'Not drivers'})).toBeNull();
  fireEvent.click(within(a).getByRole('button',{name:'Jayant OB'}));
  expect(row(a,'Volvo Driver')).toEqual(['Volvo Driver','20','73','2','5','100','not read','not read']);
  expect(row(a,'Dozer Operator')).toEqual(['Dozer Operator','0','30','0','0','30','not read','not read']);
  fireEvent.click(within(within(a).getByText('Volvo Driver').closest('tr')!).getByRole('button',{name:'20'}));
  expect(open).toHaveBeenCalledWith({k:'driverMaster',from:'software',place:'Jayant OB',group:'Drivers',category:'Volvo Driver'});
  fireEvent.click(within(a).getByRole('button',{name:'All sites'}));
  expect(within(a).getByText('Sasti OB')).toBeTruthy();
});

it('A adds up as the owner wrote it and opens the names of Excel to MIS HR updated',async()=>{
  const {open,a}=await start();
  expect([...a.querySelectorAll('.dm-sum strong')].map(one=>one.textContent)).toEqual(['25','113','2','5','145']);
  expect(within(a).getByRole('group',{name:'Excel to MIS HR updated'}).textContent).toContain('(approved by the RHR\'s OTP): 7');
  expect([...a.querySelectorAll('.dm-sum i')].map(one=>one.textContent)).toEqual(['+','+','=']);
  fireEvent.click(within(within(a).getByText('Jayant OB').closest('tr')!).getByRole('button',{name:'5'}));
  expect(open).toHaveBeenCalledWith({k:'driverMaster',from:'updated',fill:'partly',place:'Jayant OB'});
  fireEvent.click(within(within(a).getByText('Jayant OB').closest('tr')!).getByRole('button',{name:'2'}));
  expect(open).toHaveBeenCalledWith({k:'driverMaster',from:'updated',fill:'complete',place:'Jayant OB'});
});

it('A never shows the updated column as noughts when the Audit Trail was not read',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?steps:String(path).includes('left-added')?change:{...master,updatedRead:false}) as never);
  const {a}=await start();
  expect(row(a,'Jayant OB').slice(4,7)).toEqual(['not read','not read','130']);
  expect(a.querySelector('.dm-new strong')!.textContent).toBe('not read');
  expect(within(a).getByText(/still counted under Excel import in HR/)).toBeTruthy();
});

/* Owner, 29 Dec 2026: the approved in two columns; the scans of the form not read: "not read", never noughts. */
it('A says "not read" in the two columns when the scans could not be read, and keeps the approved total',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?steps:String(path).includes('left-added')?change:{...master,completeRead:false}) as never);
  const {a}=await start();
  expect(row(a,'Jayant OB').slice(4,7)).toEqual(['not read','not read','130']);
  expect(within(a).getByRole('group',{name:'Excel to MIS HR updated'}).textContent).toContain('): 7');
  expect(within(a).getByText(/not split into 100% complete and partly filled/)).toBeTruthy();
});

it('B compares the months, and a site whose sheets are not saved is waiting, never "not paid"',async()=>{
  const {open,b}=await start();
  expect(row(b,'Jayant OB')).toEqual(['1','Jayant OB','100','95','4','2','1','2']);
  expect(row(b,'Sasti OB')).toEqual(['2','Sasti OB','15','waiting','0','waiting','waiting','3']);
  expect([...b.querySelectorAll('tfoot td')].map(cell=>cell.textContent)).toEqual(['','Total','115','waiting','4','waiting','waiting','5']);
  expect(within(b).getByText(/not all saved for Sasti OB\./)).toBeTruthy();
  fireEvent.click(within(b).getByRole('button',{name:'Jayant OB'}));
  expect(row(b,'Volvo Driver')).toEqual(['Volvo Driver','100','95','4','2','1','2']);
  fireEvent.click(within(within(b).getByText('Volvo Driver').closest('tr')!).getByRole('button',{name:'4'}));
  expect(open).toHaveBeenCalledWith({k:'leftAdded',what:'left',of:'2026-12',place:'Jayant OB',group:'Drivers',category:'Volvo Driver'});
});

it('a login without Payroll Management sees left and added only, and is told why',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?steps:String(path).includes('left-added')?{...change,payroll:false,sites:change.sites.map(one=>({...one,state:'noAccess'}))}:master) as never);
  const {b}=await start();
  expect(row(b,'Jayant OB')).toEqual(['1','Jayant OB','4','2']);
  expect(within(b).getByText(/Payroll Management is not assigned/)).toBeTruthy();
});

/* 26 Dec 2026: "add Leave / Inactive count on the Serial No. 1 table". */
it('A counts On leave and Inactive for each site, and a figure opens its names',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('update-progress')?steps:String(path).includes('left-added')?change:{...master,statusRead:true,cells:master.cells.map((cell,index)=>({...cell,leave:index?0:4,inactive:index===2?2:0}))}) as never);
  const {open,a}=await start();
  expect(row(a,'Jayant OB').slice(-2)).toEqual(['4','0']);
  expect([...a.querySelectorAll('tfoot td')].map(cell=>cell.textContent).slice(-2)).toEqual(['4','2']);
  fireEvent.click(within(within(a).getByText('Sasti OB').closest('tr')!).getByRole('button',{name:'2'}));
  expect(open).toHaveBeenCalledWith({k:'driverMaster',status:'Inactive',place:'Sasti OB'});
});

import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import LicenceCompliance from './LicenceCompliance';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const none={expired:0,d15:0,m1:0,m3:0,m6:0,valid:0,none:0};
const standard={asOf:'21-12-2026 08:30',today:'2026-12-21',period:{kind:'standard',label:'',fromLabel:'',toLabel:''},
  columns:[['expired','Expired'],['d15','Within 15 days'],['m1','16 days to 1 month'],['m3','1 to 3 months'],['m6','3 to 6 months'],['valid','Valid beyond 6 months'],['none','DL date not entered']].map(([key,label])=>({key,label})),
  cells:[{site:'Jayant OB',group:'Drivers',category:'Volvo Driver',...none,expired:3,d15:2,m1:1,m3:4,valid:40,none:1},{site:'Jayant OB',group:'Operators',category:'Dozer Operator',...none,expired:1,valid:9},{site:'Sasti OB',group:'Drivers',category:'Scania Driver',...none,m6:2,valid:8}]};
const three={...standard,period:{kind:'period',months:3,from:'2026-12-21',to:'2027-03-21',label:'Next 3 months',fromLabel:'21-12-2026',toLabel:'21-03-2027'},
  columns:[['expired','Expired'],['due','Due in the period'],['later','Valid beyond the period'],['none','DL date not entered']].map(([key,label])=>({key,label})),
  cells:[{site:'Jayant OB',group:'Drivers',category:'Volvo Driver',expired:3,due:7,later:40,none:1}]};
beforeEach(()=>{vi.mocked(api).mockReset();vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).includes('period=3')?three:standard) as never);});
const row=(part:HTMLElement,name:string)=>[...within(part).getByText(name).closest('tr')!.querySelectorAll('td')].map(cell=>cell.textContent);
const start=async()=>{const open=vi.fn();render(<LicenceCompliance grant="g" open={open}/>);fireEvent.click(screen.getByRole('button',{name:/License Compliance – Category Wise/}));
  const part=screen.getByRole('region',{name:/Driving licences, site-wise/});await within(part).findByText('Sasti OB');return {open,part};};

it('is serial number 4, closed, and reads nothing until clicked',()=>{
  render(<LicenceCompliance grant="g" open={()=>{}}/>);
  expect(api).not.toHaveBeenCalled();
  const button=screen.getByRole('button',{name:/License Compliance – Category Wise/});
  expect(button).toHaveAttribute('aria-expanded','false');
  expect(within(button).getByText('4')).toBeTruthy();
});

it('site-wise buckets, expired on its own, a site opens its categories and a number the names',async()=>{
  const {open,part}=await start();
  expect(row(part,'Jayant OB')).toEqual(['1','Jayant OB','61','4','2','1','4','0','49','1']);
  expect([...part.querySelectorAll('tfoot td')].map(cell=>cell.textContent)).toEqual(['','Total','71','4','2','1','4','2','57','1']);
  fireEvent.click(within(part).getByRole('button',{name:'Jayant OB'}));
  expect(row(part,'Volvo Driver')).toEqual(['Volvo Driver','51','3','2','1','4','0','40','1']);
  fireEvent.click(within(within(part).getByText('Volvo Driver').closest('tr')!).getByRole('button',{name:'3'}));
  expect(open).toHaveBeenCalledWith({k:'licenceCompliance',what:'expired',place:'Jayant OB',group:'Drivers',category:'Volvo Driver'});
});

it('next 3 months asks the server for that period, and its names keep it',async()=>{
  const {open,part}=await start();
  fireEvent.click(within(part).getByRole('button',{name:'3 months'}));
  await within(part).findByRole('columnheader',{name:'Due in the period'});
  expect(api).toHaveBeenLastCalledWith('g','dashboard?tab=licence-compliance&period=3','GET',undefined,90000);
  fireEvent.click(within(within(part).getByText('Jayant OB').closest('tr')!).getByRole('button',{name:'7'}));
  expect(open).toHaveBeenCalledWith({k:'licenceCompliance',period:'3',what:'due',place:'Jayant OB'});
});

it('a custom date range is asked only once both dates are chosen and Show is pressed',async()=>{
  const {part}=await start();
  fireEvent.click(within(part).getByRole('button',{name:'Custom date'}));
  fireEvent.change(within(part).getByLabelText('From'),{target:{value:'2027-01-01'}});
  fireEvent.change(within(part).getByLabelText('To'),{target:{value:'2027-04-30'}});
  expect(api).not.toHaveBeenCalledWith('g',expect.stringContaining('custom'),'GET',undefined,90000);
  fireEvent.click(within(part).getByRole('button',{name:'Show'}));
  expect(api).toHaveBeenLastCalledWith('g','dashboard?tab=licence-compliance&period=custom&from=2027-01-01&to=2027-04-30','GET',undefined,90000);
});

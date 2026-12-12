// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import {DashboardAlertStrip,DocumentAlerts,JoiningDashboard} from './DashboardAlerts';

const row=(id:string,site:string,over={})=>({id,code:'CMLL'+id,name:'Person '+id,designation:'Helper',department:'',siteId:site,site,status:'PENDING',
  step:'Project Manager',waitingOn:['pm'],submittedBy:'hr',since:'2026-12-01T00:00:00Z',attachments:[] as string[],errors:[] as string[],...over});
const joinings={all:true,rows:[row('1','Majri OC'),row('2','Sasti OC',{status:'DRAFT',attachments:['Candidate photo'],errors:['UAN missing']})]};
const documents={today:'2026-12-12',documentTypes:{SITE:['WC Policy'],VEHICLE:['PUC']},sites:[{id:'s1',name:'Majri OC'}],
  counts:[{siteId:'s1',site:'Majri OC',expired:1,expiring:2,pending:3}],
  alerts:[{category:'VEHICLE',siteId:'s1',site:'Majri OC',name:'MH34AB1234',code:'',vehicleNo:'MH34AB1234',docType:'PUC',expiry:'2026-12-20',status:'Expires this month'}]};

const answer=(body:unknown)=>Promise.resolve(new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}}));
function serve(){
  vi.stubGlobal('fetch',vi.fn((url:string)=>answer(url.includes('dashboard/joinings')?joinings:url.includes('dashboard/documents')?documents:[])));
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test('the strip counts what waits and opens its view',async()=>{
  serve();const open=vi.fn();
  render(<DashboardAlertStrip grant="g" open={open}/>);
  const button=await screen.findByRole('button',{name:/Joining approvals pending: 1/});
  fireEvent.click(button);
  expect(open).toHaveBeenCalledWith('Pending Approvals');
  expect(await screen.findByRole('button',{name:/1 expired · 2 expiring this month · 3 pending/})).toBeTruthy();
});

test('offices are listed together and one can be picked',async()=>{
  serve();
  render(<JoiningDashboard grant="g"/>);
  expect(await screen.findByText('Person 1')).toBeTruthy();
  expect(screen.getByText('Waiting: Project Manager (pm)')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Sasti OC'}));
  expect(screen.queryByText('Person 1')).toBeNull();
  const line=screen.getByText('Person 2').closest('tr')!;
  expect(within(line).getByText('Candidate photo')).toBeTruthy();
  expect(within(line).getByText('UAN missing')).toBeTruthy();
});

test('a site shows the vehicle number and the expiry date',async()=>{
  serve();
  render(<DocumentAlerts grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
  const line=(await screen.findByText('MH34AB1234')).closest('tr')!;
  expect(within(line).getByText('20-12-2026')).toBeTruthy();
});

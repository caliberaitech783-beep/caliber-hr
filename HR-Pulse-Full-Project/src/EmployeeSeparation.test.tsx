import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import EmployeeSeparation,{type Separation} from './EmployeeSeparation';
import {cleanExit,cleanForm,DUES,ITEMS} from '../server/separation-rules.mjs';
import {api} from './api';

/* Employee Separation (30 Dec 2026): the page on stand-in answers of server/separation.mjs. */
vi.mock('./api',()=>({api:vi.fn()}));
const call=vi.mocked(api);
const steps=['siteHr','pm','officeHr','rhr','directors'].map(key=>({key,approvers:[key+'1']}));
const form=cleanForm({docType:'Resignation',separationDate:'2026-12-01',acceptanceDate:'2026-12-02',notice:'15',reason:'New job'});
const base:Separation={id:'s1',no:'SEP/2026/0001',employeeId:'CMLL1001',name:'Ramesh Kumar',site:'Majri OB',department:'',designation:'Driver',joiningDate:'2020-01-01',status:'APPROVED',statusText:'Approved, F&F pending',form,steps,step:4,trail:[],
 exitDate:'2026-12-17',expected:'2026-12-17',addedBy:'a',addedAt:'2026-12-01T00:00:00Z',raisedBy:'a',closedBy:'',secret:false,waitingStep:'',waitingWith:[],canDecide:false,canCancel:false,version:3,settlement:null};
const ready=cleanExit({dues:Object.fromEntries(DUES.map(k=>[k,{state:'Cleared'}])),items:Object.fromEntries(ITEMS.map(k=>[k,{state:'Returned'}])),pay:{salary:'1000'},paidOn:'2026-12-29',interviewOn:'2026-12-16'});
const facts={assets:[] as string[],loanPending:0,gratuity:{no:'GRT/1',status:'APPROVED',statusText:'Approved',amount:5000},settlement:null,gratuityDue:''};
let list:Separation[],view:Separation,approverOnly:boolean,posted:Record<string,unknown>[];
beforeEach(()=>{
 list=[base];view={...base,exit:ready};approverOnly=false;posted=[];
 call.mockReset();call.mockImplementation(async(_grant:string,path:string,method?:string,body?:unknown)=>{
  if(method==='POST'){posted.push(body as Record<string,unknown>);return {separation:{...view,status:'PENDING',waitingStep:'siteHr',waitingWith:['siteHr1']}} as never;}
  if(path.startsWith('separations?find='))return {people:[{employeeId:'CMLL1001',name:'Ramesh Kumar',designation:'Driver',site:'Majri OB'}]} as never;
  if(path.startsWith('separations?employee='))return {person:{employeeId:'CMLL1001',name:'Ramesh Kumar',site:'Majri OB',department:'',designation:'Driver',status:'ACTIVE',left:false,joiningDate:'2020-01-01'},steps,problem:'',open:null} as never;
  if(path.startsWith('separations?id='))return {separation:view,facts,today:'2026-12-30',canFill:!approverOnly} as never;
  if(path.startsWith('separations?view=route'))return {sites:[{id:'1',name:'Majri OB',office:false,route:{siteHr:['h'],pm:[]}}]} as never;
  return {today:'2026-12-30',approverOnly,separations:list} as never;});
});
const set=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});

describe('Employee Separation',()=>{
 it('offers POSH separation, works out the exit date from the notice and submits',async()=>{
  render(<EmployeeSeparation grant="g"/>);
  fireEvent.change(screen.getByLabelText('Employee'),{target:{value:'ramesh'}});
  fireEvent.click(await screen.findByRole('button',{name:/CMLL1001 Ramesh Kumar/}));
  await waitFor(()=>expect((screen.getByLabelText('Location') as HTMLInputElement).value).toBe('Majri OB'));
  const types=within(screen.getByLabelText('Doc Type')).getAllByRole('option').map(o=>o.textContent);
  expect(types).toContain('POSH separation');
  fireEvent.click(screen.getByRole('button',{name:'Submit for approval'}));
  expect(posted).toEqual([]);expect(screen.getByText('Choose the doc type.',{selector:'.sep-err'})).toBeTruthy();
  set('Doc Type','Resignation');set('Separation Date','2026-12-01');set('Acceptance Date','2026-12-02');set('Notice Period','15');set('Reason','New job');
  expect((screen.getByLabelText('Last Working Day') as HTMLInputElement).value).toBe('2026-12-17');
  expect(screen.getByLabelText('Exit Date').textContent).toBe('17-12-2026');
  set('Last Working Day','2026-12-10');
  expect(screen.getByText('7 days of notice not served')).toBeTruthy();
  set('Notice shortfall','Waived');
  fireEvent.click(screen.getByRole('button',{name:'Submit for approval'}));
  await waitFor(()=>expect(posted[0]).toMatchObject({action:'save',submit:true,employeeId:'CMLL1001',form:{lastDay:'2026-12-10',shortfall:'Waived'}}));
  expect(await screen.findByText(/is sent to Site HR: siteHr1/)).toBeTruthy();
 });
 it('highlights F&F pending in the register and completes the F&F, which makes the employee inactive',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<EmployeeSeparation grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:/^Register/}));
  const open=await screen.findByRole('button',{name:'Open SEP/2026/0001'});
  expect(open.closest('tr')!.className).toContain('s-APPROVED');
  fireEvent.click(open);
  expect(await screen.findByText('Net payable ₹6,000')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Complete F&F and make inactive'}));
  await waitFor(()=>expect(posted[0]).toMatchObject({action:'exit',done:true,id:'s1'}));
  expect(confirm.mock.calls[0][0]).toMatch(/becomes inactive \(LEFT\).*17-12-2026/);confirm.mockRestore();
 });
 it('keeps Complete F&F off while something is left, and names it',async()=>{
  view={...view,exit:cleanExit({})};
  render(<EmployeeSeparation grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:/^Register/}));fireEvent.click(await screen.findByRole('button',{name:'Open SEP/2026/0001'}));
  expect(await screen.findByText('No dues from Store, Accounts, IT, Camp / Mess')).toBeTruthy();
  expect((screen.getByRole('button',{name:'Complete F&F and make inactive'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('an approver without Employee Master gets the register only, and decides',async()=>{
  approverOnly=true;view={...view,status:'PENDING',step:1,waitingStep:'pm',waitingWith:['pm1'],canDecide:true,exitDate:''};list=[view];
  render(<EmployeeSeparation grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Open SEP/2026/0001'}));
  expect(screen.queryByRole('button',{name:'Submit for approval'})).toBeNull();
  const reject=await screen.findByRole('button',{name:'Reject'}) as HTMLButtonElement;expect(reject.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Approve'}));
  await waitFor(()=>expect(posted[0]).toMatchObject({action:'decide',decision:'approve'}));
 });
});

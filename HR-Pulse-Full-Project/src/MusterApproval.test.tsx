import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import MusterApproval from './MusterApproval';
import MusterSalary from './MusterSalary';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
const query=vi.mocked(api);
beforeEach(()=>{query.mockReset();vi.spyOn(window,'confirm').mockReturnValue(true);});
const muster=(over:Record<string,unknown>={})=>({site:'Majri OC',month:'2026-11',days:30,lockedDays:30,approval:null,problem:'',canSubmit:true,canDecide:false,
 approvers:{siteHr:['sitehr'],rhr:['viratsingh'],rhrName:'Virat Singh (WCL)'},
 people:[{key:'1',code:'CMPL1',name:'A',designation:'',department:'',paidDays:26,totals:{present:24,leave:0,od:0,ph:1,wo:1,absent:4,check:0}}],...over});

it('submits a fully locked month for approval', async()=>{
  query.mockImplementation(async(_g,path,method)=>path==='attendance/dat/muster/pending'?{pending:[]}:method==='POST'?{status:'SITE_HR'}:muster());
  render(<MusterApproval grant="g" site="Majri OC" initialMonth="2026-11"/>);
  expect(await screen.findByText(/30 of 30 days locked/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Submit muster for approval/}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','attendance/dat/muster/submit','POST',{site:'Majri OC',month:'2026-11'}));
  expect(await screen.findByText(/submitted for approval/)).toBeInTheDocument();
});

it('lets the waiting approver approve, and a rejection needs a reason', async()=>{
  const waiting=muster({canSubmit:false,canDecide:true,approval:{status:'RHR',submittedBy:'sitehr',submittedAt:'2026-12-01T05:00:00Z',siteHrBy:'sitehr',siteHrAt:'2026-12-01T05:00:00Z',
    rhrBy:'',rhrAt:null,rejectedBy:'',rejectedAt:null,reason:'',generatedBy:'',generatedAt:null,waiting:'Regional HR'}});
  query.mockImplementation(async(_g,path,method)=>path==='attendance/dat/muster/pending'?{pending:[{site:'Majri OC',month:'2026-11',step:'Regional HR',submittedBy:'sitehr',submittedAt:'',people:1}]}:method==='POST'?{status:'APPROVED'}:waiting);
  render(<MusterApproval grant="g" site="Majri OC" initialMonth="2026-11"/>);
  expect(await screen.findByText(/Waiting for Regional HR/)).toBeInTheDocument();
  expect(screen.getByText(/Waiting for your approval/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Reject'}));
  expect(screen.getByRole('button',{name:'Reject muster'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
  fireEvent.click(screen.getByRole('button',{name:/Approve muster/}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','attendance/dat/muster/decide','POST',{site:'Majri OC',month:'2026-11',decision:'approve'}));
});

it('payroll generates salary only for an approved muster and lists held employees', async()=>{
  query.mockImplementation(async(_g,path,method)=>method==='POST'?{site:'Majri OC',month:'2026-11',generate:[{code:'CMPL1',name:'A',paidDays:26}],unchanged:[],finalized:[],
    held:[{code:'CMPL3',name:'C',paidDays:20,reason:'No salary structure effective in or before 2026-11.'}]}
    :[{siteId:'s1',site:'Majri OC',month:'2026-11',status:'APPROVED',submittedBy:'x',siteHrBy:'sitehr',rhrBy:'viratsingh',approvedAt:'',people:2,generatedBy:'',generatedAt:null,generated:null},
      {siteId:'s2',site:'Sasti OC',month:'2026-11',status:'SITE_HR',submittedBy:'x',siteHrBy:'',rhrBy:'',approvedAt:'',people:5,generatedBy:'',generatedAt:null,generated:null}]);
  render(<MusterSalary grant="g"/>);
  expect(await screen.findByText('Not approved yet')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Generate salary'}));
  await waitFor(()=>expect(query).toHaveBeenCalledWith('g','payroll','POST',{action:'muster',site:'s1',month:'2026-11'}));
  expect(await screen.findByText(/No salary structure effective/)).toBeInTheDocument();
  expect(screen.getByText(/paid days set for 1/)).toBeInTheDocument();
});

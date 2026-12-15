import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import HrAnalytics,{ANALYTICS_TABS} from './HrAnalytics';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
vi.mock('./Modules',()=>({Approvals:()=>null}));

/* HR Analytics (owner, 15 Dec 2026, "Yes, build it" to the clickable preview): the page draws the parts HR Pulse's
   server sends for a tab, with the filters on top, and a click on any figure, point or box opens what is behind it in
   the Dashboard's panel. The people below are made up. */
beforeEach(()=>{vi.mocked(api).mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

const page=(tab:string)=>({tab,asOf:'15-12-2026 10:00',period:{months:12,label:'Dec 2025 – Nov 2026'},sites:[{id:'s1',name:'Majri OC'},{id:'s2',name:'Sasti OC'}],
  hero:[{label:'Active employees',value:812,note:'790 at the end of Nov 2026',spark:[780,790],list:{k:'people',f:'active'}},{label:'Attrition, yearly rate',value:'18.4%',note:'left ÷ average headcount',list:{k:'aPeople',f:'left',from:'2025-12',to:'2026-11',kind:'all'}}],
  sections:[
    {type:'tiles',items:[{label:'Left within 90 days',value:4,list:{k:'aPeople',f:'early',from:'2025-12',to:'2026-11',kind:'all'}},{label:'Marked Left, no leaving date',value:0}]},
    {type:'trend',title:'Headcount, month by month',labels:['Oct 2026','Nov 2026'],series:[{name:'Headcount',values:[780,790],lists:[{k:'aPeople',f:'head',from:'2026-10',to:'2026-10'},{k:'aPeople',f:'head',from:'2026-11',to:'2026-11'}]}]},
    {type:'grid',title:'Who is still here, by month of joining',columns:['After 1 month','After 3 months'],unit:'%',rows:[{label:'Oct 2026 · 10 joined',cells:[90,null],lists:[{k:'aPeople',f:'cohort',month:'2026-10',after:'1'},{k:'aPeople',f:'cohort',month:'2026-10',after:'3'}]}]},
    {type:'missing',title:'Reason for leaving',text:'The Employee Master keeps Status LEFT and the leaving date only.',kept:false},
  ]});
const answers=()=>vi.mocked(api).mockImplementation(async(_grant,path)=>{
  const asked=String(path);
  if(asked.startsWith('dashboard/list'))return {title:'Joined in Oct 2026, gone within 1 month',total:1,columns:[{key:'code',label:'Employee code'},{key:'name',label:'Name'}],rows:[{code:'CMLL1004',name:'Suresh',open:{k:'person',id:'p4'}}]};
  return page(new URLSearchParams(asked.split('?')[1]).get('tab')||'overview');
});

it('asks for the tab with the period, kind of work and site, and draws its parts',async()=>{
  answers();
  render(<HrAnalytics grant="g"/>);
  expect(await screen.findByText('Headcount, month by month')).toBeTruthy();
  expect(String(vi.mocked(api).mock.calls[0][1])).toBe('hr-analytics?tab=overview&months=12&kind=all&site=');
  expect(screen.getByText('Dec 2025 – Nov 2026 · whole months · as of 15-12-2026 10:00')).toBeTruthy();
  expect(screen.getByText(/Reason for leaving: not kept in HR Pulse/)).toBeTruthy();
  expect(screen.getAllByRole('button',{name:/^(Overview|Workforce mix|Attrition & retention|Attendance|Leave & OD|Pay & cost|Hiring funnel|Data health)$/}).map(button=>button.textContent)).toEqual(ANALYTICS_TABS.map(([,label])=>label));
  fireEvent.change(screen.getByLabelText('Period'),{target:{value:'6'}});
  fireEvent.change(screen.getByLabelText('Kind of work'),{target:{value:'driving'}});
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'s2'}});
  fireEvent.click(screen.getByRole('button',{name:'Attrition & retention'}));
  await waitFor(()=>expect(String(vi.mocked(api).mock.calls.at(-1)![1])).toBe('hr-analytics?tab=attrition&months=6&kind=driving&site=s2'));
});

it('a point of the line, a box of the grid and a tile open their lists; a nought and a blank box open nothing',async()=>{
  answers();
  render(<HrAnalytics grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Nov 2026 · Headcount: 790'}));
  let panel=await screen.findByRole('dialog');
  expect(await within(panel).findByText('Suresh')).toBeTruthy();
  expect(String(vi.mocked(api).mock.calls.at(-1)![1])).toContain(encodeURIComponent('{"k":"aPeople","f":"head","from":"2026-11","to":"2026-11"}'));
  fireEvent.keyDown(window,{key:'Escape'});
  fireEvent.click(screen.getByRole('button',{name:'Oct 2026 · 10 joined · After 1 month: 90%'}));
  panel=await screen.findByRole('dialog');
  expect(String(vi.mocked(api).mock.calls.at(-1)![1])).toContain(encodeURIComponent('"f":"cohort"'));
  fireEvent.keyDown(window,{key:'Escape'});
  expect(screen.queryByRole('button',{name:/After 3 months/})).toBeNull();
  expect(screen.getByText('Marked Left, no leaving date').closest('button')).toBeNull();
  fireEvent.click(screen.getByText('Left within 90 days').closest('button')!);
  expect(await screen.findByRole('dialog')).toBeTruthy();
});

it('shows the line as a table on request, its figures still opening their lists',async()=>{
  answers();
  render(<HrAnalytics grant="g"/>);
  fireEvent.click(await screen.findByRole('button',{name:'Show as a table'}));
  expect(screen.getByRole('columnheader',{name:/Month/})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'790'}));
  expect(await screen.findByRole('dialog')).toBeTruthy();
});

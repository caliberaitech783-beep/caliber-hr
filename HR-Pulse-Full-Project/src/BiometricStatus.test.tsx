import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import Dashboard from './Dashboard';

vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
vi.mock('./WorkingNow',()=>({default:()=><p>Working now strip</p>}));
vi.mock('./Modules',()=>({Approvals:()=><p>Approvals to decide</p>}));

/* Biometric status (owner, 21 Dec 2026, "Yes, build it"): on HR Analytics › Attendance, how far each site has got:
   file imported, manual sheet, rectified, locked. Step 1 the sites, Step 2 the days of the site pressed, Step 3 the date
   pressed, each on the page with Back; every other figure opens the side panel. The sites and people are made up. */
beforeEach(()=>{vi.mocked(api).mockReset();Element.prototype.scrollIntoView=vi.fn();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

const col=(key:string,label:string,num=false)=>({key,label,num});
const status={type:'biostatus',title:'Biometric status · Dec 2026',period:'1 to 20 Dec 2026',toneKey:'status',note:'A day is imported once a .DAT file from every working machine holds it.',
  items:[{label:'.DAT files imported',value:81,note:'files that hold dates of Dec 2026',list:{k:'bioFiles'}},{label:'Site-days locked',value:'30 / 40',note:'10 still open',tone:'warn',list:{k:'bioGaps',f:'open'}}],
  columns:[col('site','Site'),col('files','Files imported',true),col('imported','1 · Days imported',true),col('rectified','3 · Rectified (P*)',true),col('locked','4 · Days locked',true),col('status','Status')],
  rows:[{site:'Majri OB',files:15,imported:'20 / 20',rectified:36,locked:'18 / 20',status:'2 days not locked',tone:'warn',list:{k:'bioDays',site:'s1'},lists:{files:{k:'bioFiles',site:'s1'},imported:{k:'bioDays',site:'s1'},rectified:{k:'corrections',site:'s1'}}},
    {site:'Sasti OB',files:10,imported:'9 / 20',rectified:0,locked:'12 / 20',status:'8 days not locked',tone:'bad',list:{k:'bioDays',site:'s2'}}],
  total:{site:'All 2 sites',files:25,imported:'29 / 40',rectified:36,locked:'30 / 40',status:''},totalLists:{files:{k:'bioFiles'}}};
const board={tab:'attendance',asOf:'21-12-2026 10:00',month:'2026-12',months:[{key:'2026-12',label:'Dec 2026'}],sites:[{id:'s1',name:'Majri OB'},{id:'s2',name:'Sasti OB'}],hero:[],badges:{},sections:[status]};
const days={title:'Biometric status, days of Dec 2026 · Majri OB',total:2,columns:[],rows:[
  {day:'18-12-2026',file:'3 of 3 machines',fileMark:'y',fileBy:'site.hr · 20-12-2026 10:10',manual:'Uploaded',manualMark:'y',manualBy:'site.hr · 20-12-2026 11:00',rectified:'4 changed to P*',rectifiedMark:'y',rectifiedBy:'office.hr · 20-12-2026 15:00',
    locked:'Locked',lockedMark:'y',lockedBy:'office.hr · 20-12-2026 17:40',status:'Locked',tone:'good',open:{k:'bioDay',site:'s1',day:'2026-12-18'}},
  {day:'19-12-2026',file:'2 of 3 machines',fileMark:'w',fileBy:'',manual:'Not uploaded',manualMark:'x',manualBy:'',rectified:'—',rectifiedMark:'o',rectifiedBy:'',locked:'Not locked',lockedMark:'o',lockedBy:'',
    status:'File missing: 1 machine',tone:'bad',open:{k:'bioDay',site:'s1',day:'2026-12-19'}}]};
const day={title:'Majri OB · 19-12-2026',columns:[],rows:[],total:0,detail:{name:'Majri OB · 19-12-2026',sub:'Biometric status',chips:[{text:'File missing: 1 machine',tone:'bad'}],links:[],sections:[
  {title:'.DAT files that hold this date',toneKey:'file',columns:[col('machine','Machine'),col('file','File')],rows:[{machine:'Machine 1 · Gate',file:'1_attlog.dat'},{machine:'Machine 3 · Workshop',file:'No file holds this date',tone:'bad'}]},
  {title:'Lock',items:[{label:'Locked',value:'Not locked yet',tone:'warn'}]}]}};
const listing={title:'.DAT files that hold dates of Dec 2026',total:1,columns:[col('file','File')],rows:[{file:'1_attlog.dat'}],breakups:[]};
const asked=()=>vi.mocked(api).mock.calls.map(call=>String(call[1])).filter(path=>path.startsWith('dashboard/list')).map(path=>JSON.parse(new URLSearchParams(path.split('?')[1]).get('list')||'{}'));
const show=()=>{
  vi.mocked(api).mockImplementation(async(_grant,path)=>{
    const text=String(path);if(!text.startsWith('dashboard/list'))return board as never;
    const spec=JSON.parse(new URLSearchParams(text.split('?')[1]).get('list')||'{}');
    return (spec.k==='bioDays'?days:spec.k==='bioDay'?day:listing) as never;});
  return render(<Dashboard tab="Attendance" select={()=>{}} grant="grant" actor="hr" notice={()=>{}} canApprove={false}/>);
};

it('Step 1 lists the sites with the figures on top; a site opens Step 2 and a date Step 3, on the page, each with Back',async()=>{
  show();
  expect(await screen.findByRole('heading',{name:'Step 1 · Biometric status · Sites'})).toBeTruthy();
  expect(screen.getByText('One line per site, 1 to 20 Dec 2026. Press a site for its days.')).toBeTruthy();
  expect(screen.getByText('.DAT files imported').closest('button')).toBeTruthy();
  expect(screen.getByText('2 days not locked')).toHaveClass('dash-chip','warn');
  expect(screen.queryByRole('heading',{name:/^Step 2/})).toBeNull();
  expect(screen.queryByRole('button',{name:/Back to Step/})).toBeNull();

  fireEvent.click(screen.getByRole('button',{name:'Majri OB'}));
  expect(await screen.findByRole('heading',{name:'Step 2 · Majri OB · Days'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Back to Step 1'})).toBeTruthy();
  const line=(await screen.findByRole('button',{name:'19-12-2026'})).closest('tr')!;
  expect(within(line).getByText('2 of 3 machines')).toBeTruthy();
  expect(within(line).getByText('File missing: 1 machine')).toHaveClass('dash-chip','bad');
  expect(line.querySelectorAll('.bio-tick.w')).toHaveLength(1);
  expect(line.querySelectorAll('.bio-tick.x')).toHaveLength(1);
  expect(screen.getByText('office.hr · 20-12-2026 17:40')).toHaveClass('bio-by');
  /* Nothing slid in: the days are on the page, not in the side panel. */
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(line);
  expect(await screen.findByRole('heading',{name:'Step 3 · Majri OB · 19-12-2026'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Back to Step 2'})).toBeTruthy();
  expect(await screen.findByText('No file holds this date')).toHaveClass('dash-chip','bad');
  expect(screen.getByText('Not locked yet')).toBeTruthy();
  expect(line).toHaveClass('step-picked');
  expect(asked()).toEqual([{k:'bioDays',site:'s1'},{k:'bioDay',site:'s1',day:'2026-12-19'}]);

  /* Another site starts its own Step 2 and closes the date of the first. */
  fireEvent.click(screen.getByRole('button',{name:'Sasti OB'}));
  expect(await screen.findByRole('heading',{name:'Step 2 · Sasti OB · Days'})).toBeTruthy();
  expect(screen.queryByRole('heading',{name:/^Step 3/})).toBeNull();
});

it('a figure that is not a site\'s days opens the side panel, as on the rest of HR Analytics',async()=>{
  show();
  fireEvent.click(await screen.findByRole('button',{name:'15'}));
  expect(await screen.findByRole('dialog',{name:'.DAT files that hold dates of Dec 2026'})).toBeTruthy();
  expect(asked()).toEqual([{k:'bioFiles',site:'s1'}]);
  expect(screen.queryByRole('heading',{name:/^Step 2/})).toBeNull();
});

it('"16 / 20" sorts as a number, so 9 of 20 comes before 20 of 20',async()=>{
  show();
  fireEvent.click(await screen.findByRole('button',{name:/1 · Days imported/}));
  const names=()=>[...document.querySelectorAll('.step-section[data-step-no="1"] tbody tr td:first-child')].map(cell=>cell.textContent);
  expect(names()).toEqual(['Sasti OB','Majri OB']);
});

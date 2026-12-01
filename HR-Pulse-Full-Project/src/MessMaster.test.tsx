import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import MessMaster from './MessMaster';
import App from './App';
import {DEFAULT_MESS_SITES,MESS_PLANS,applyMessMaster,foodRule} from './salaryCalc';

afterEach(()=>{applyMessMaster(null);vi.unstubAllGlobals();vi.restoreAllMocks();sessionStorage.clear();window.location.hash='';});
const GRANT='a'.repeat(43);
const siteTable=()=>screen.getByRole('table',{name:'Site-wise mess deduction'});
const savedReply=(over:Record<string,unknown>={})=>({master:null,version:0,updatedBy:'',updatedAt:'',canWrite:true,...over});

it('shows the site-wise mess deduction master with every site, rule and the mess plans',()=>{
 render(<MessMaster/>);
 expect(screen.getByRole('heading',{name:'Mess Master'})).toBeVisible();
 const table=siteTable();
 expect(within(table).getAllByRole('columnheader').map(cell=>cell.textContent?.replace(/[↕↑↓▲▼]/g,'').trim()))
  .toEqual(['Site','Company','Category','Duty / rate type','Deduction','Food','Remark']);
 // 4 mess-plan sites + 2 offices + Majri, Dhoptala, Gauri Pauni (3 rules each) + Sasti (5 rules) = 20 lines, as in the owner's sheet.
 expect(within(table).getAllByRole('row')).toHaveLength(21);
 const text=table.textContent||'';
 expect(text).toContain('Mess plan – worker chooses: ₹113 per day, ₹150 per day, ₹500 per month (fixed)');
 expect(text).toContain('₹102.5 per day');
 expect(text).toContain('CMPL SCR JV');
 expect(within(table).getAllByText('₹205 per day')).toHaveLength(4);
 expect(text).toContain('Fixed Rate (12 hrs duty) – special approval');
 const plans=screen.getByRole('table',{name:'Mess plans'});
 expect(within(plans).getAllByRole('row')).toHaveLength(5);
 expect(plans.textContent).toContain('No mess – food not taken');
 expect(screen.queryByRole('button',{name:'Edit'})).toBeNull();
});

it('a head office login edits a rate and saves it; the joining form and salary take it at once',async()=>{
 const calls:{method:string;body?:any}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  const method=options?.method||'GET',body=options?.body?JSON.parse(String(options.body)):undefined;
  calls.push({method,body});
  expect(url).toMatch(/\/api\/mess-master$/);
  if(method==='POST')return Response.json(savedReply({master:{sites:body.sites,plans:body.plans.map((p:any)=>({...p}))},version:1,updatedBy:'hrhead',updatedAt:'2026-12-01T12:00:00Z'}));
  return Response.json(savedReply());
 }));
 render(<MessMaster grant={GRANT}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit'}));
 const editor=screen.getByRole('table',{name:'Edit site-wise mess deduction'});
 // A saved site keeps its name: no name box for it.
 expect(within(editor).queryByRole('textbox',{name:/Site name/})).toBeNull();
 fireEvent.change(within(editor).getByRole('spinbutton',{name:'Deduction, Majri OB rule 1'}),{target:{value:'215'}});
 fireEvent.change(screen.getByRole('spinbutton',{name:'Rate of plan D150'}),{target:{value:'160'}});
 // Saved plans cannot be removed; the "No mess" plan has no rate box.
 expect(screen.queryByRole('button',{name:'Remove plan D113'})).toBeNull();
 expect(screen.queryByRole('spinbutton',{name:'Rate of plan NO'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Save Mess Master'}));
 expect(await screen.findByRole('status')).toHaveTextContent('Mess Master saved');
 const post=calls.find(call=>call.method==='POST')!;
 expect(post.body.version).toBe(0);
 expect(post.body.sites.find((s:any)=>s.site==='Majri OB').rules[0].rate).toBe(215);
 expect(post.body.plans.find((p:any)=>p.id==='D150')).toMatchObject({r:160,label:'₹160 per day'});
 expect(within(siteTable()).getAllByText('₹215 per day')).toHaveLength(1);
 expect(foodRule('Majri OB','HPC','Camp','','')?.r).toBe(215);
 expect(MESS_PLANS.find(p=>p.id==='D150')?.label).toBe('₹160 per day');
});

it('a new site and a new plan can be added and removed again before saving',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(savedReply())));
 render(<MessMaster grant={GRANT}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit'}));
 fireEvent.click(screen.getByRole('button',{name:'Add site'}));
 const name=screen.getByRole('textbox',{name:`Site name, line ${DEFAULT_MESS_SITES.length+1}`});
 fireEvent.change(name,{target:{value:'Bhatadi OB'}});
 expect(screen.getByRole('spinbutton',{name:'Deduction, Bhatadi OB rule 1'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Remove site Bhatadi OB'}));
 expect(screen.queryByRole('textbox',{name:/Site name/})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Add plan'}));
 const plans=screen.getByRole('table',{name:'Edit mess plans'});
 expect(within(plans).getAllByRole('row').at(-1)?.textContent).toContain('No mess'); // "No mess" stays last
 fireEvent.click(within(plans).getByRole('button',{name:'Remove plan P1'}));
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 expect(screen.getByRole('table',{name:'Mess plans'})).toBeVisible();
});

it('Download Excel gives every login the master as an .xlsx file',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(savedReply({canWrite:false}))));
 const files:{name:string;type:string}[]=[];
 vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{files.push({name:'',type:(blob as Blob).type});return 'blob:mess';});
 vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
 vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){files[files.length-1].name=this.download;});
 render(<MessMaster grant={GRANT}/>);
 const button=await screen.findByRole('button',{name:'Download Excel'});
 expect(screen.queryByRole('button',{name:'Edit'})).toBeNull();
 fireEvent.click(button);
 await waitFor(()=>expect(files).toHaveLength(1));
 expect(files[0].name).toMatch(/^Mess-Master-\d{4}-\d{2}-\d{2}\.xlsx$/);
 expect(files[0].type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 await waitFor(()=>expect(screen.getByRole('button',{name:'Download Excel'})).toBeEnabled());
});

it('shows the server\'s reason when a save is refused and keeps the edits',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>options?.method==='POST'
  ?Response.json({error:'Somebody else saved the Mess Master since you opened it. Open it again and make your change.'},{status:409})
  :Response.json(savedReply())));
 render(<MessMaster grant={GRANT}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit'}));
 fireEvent.change(screen.getByRole('spinbutton',{name:'Deduction, Majri OB rule 1'}),{target:{value:'215'}});
 fireEvent.click(screen.getByRole('button',{name:'Save Mess Master'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Somebody else saved the Mess Master');
 expect((screen.getByRole('spinbutton',{name:'Deduction, Majri OB rule 1'}) as HTMLInputElement).value).toBe('215');
 expect(foodRule('Majri OB','HPC','Camp','','')?.r).toBe(205);
});

it('a site login reads the saved master and has no Edit',async()=>{
 const sites=JSON.parse(JSON.stringify(DEFAULT_MESS_SITES));sites.find((s:any)=>s.site==='Majri OB').rules[0].rate=230;
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(savedReply({master:{sites,plans:MESS_PLANS},version:3,updatedBy:'hrhead',updatedAt:'2026-12-01T12:00:00Z',canWrite:false}))));
 render(<MessMaster grant={GRANT}/>);
 await waitFor(()=>expect(within(siteTable()).getAllByText('₹230 per day')).toHaveLength(1));
 expect(screen.getByText(/Last changed by hrhead/)).toHaveTextContent('Only a head office login');
 expect(screen.queryByRole('button',{name:'Edit'})).toBeNull();
});

it('the workspace takes the saved master from the configuration and opens Mess Master',async()=>{
 const profile={name:'HR administrator',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Master Configuration']}};
 const sites=JSON.parse(JSON.stringify(DEFAULT_MESS_SITES));sites.find((s:any)=>s.site==='Sasti OB').rules[0].rate=240;
 window.location.hash='Master%20Configuration';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:GRANT,profile}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/config')?{profile,modules:{},messMaster:{sites,plans:MESS_PLANS}}
  :url.endsWith('/mess-master')?savedReply({canWrite:false}):url.endsWith('/lookups')?[]:{rows:[],total:0})));
 render(<App/>);
 const configuration=await screen.findByRole('region',{name:'Master Configuration'});
 await waitFor(()=>expect(foodRule('Sasti OB','HPC','Camp','','')?.r).toBe(240));
 const tab=within(configuration).getByRole('button',{name:'Mess Master'});
 fireEvent.click(tab);
 expect(tab).toHaveAttribute('aria-pressed','true');
 expect(await within(configuration).findByRole('heading',{name:'Mess Master'})).toBeVisible();
});

import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import MessMaster from './MessMaster';
import App from './App';
import {DEFAULT_MESS_SITES,MESS_PLANS,applyMessMaster,foodRule} from './salaryCalc';
import {DEFAULT_POLICY} from '../server/attendance-policy.mjs';

afterEach(()=>{applyMessMaster(null);vi.unstubAllGlobals();vi.restoreAllMocks();sessionStorage.clear();window.location.hash='';});
const GRANT='a'.repeat(43);
const siteTable=()=>screen.getByRole('table',{name:'Site-wise mess deduction'});
const savedReply=(over:Record<string,unknown>={})=>({master:null,version:0,updatedBy:'',updatedAt:'',canWrite:true,...over});

it('shows the site-wise mess deduction master with every site, rule and the mess plans',()=>{
 render(<MessMaster/>);
 expect(screen.getByRole('heading',{name:'Mess Master'})).toBeVisible();
 const table=siteTable();
 expect(within(table).getAllByRole('columnheader').map(cell=>cell.textContent?.replace(/[↕↑↓▲▼]/g,'').trim()))
  .toEqual(['Site','Company','Category','Duty / rate type','Designation','Deduction','Food','Remark']);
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
 expect(await screen.findByText(/^Mess Master saved/)).toBeVisible();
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
 render(<MessMaster grant={GRANT} view="transfer"/>);
 const button=await screen.findByRole('button',{name:'Download Excel'});
 expect(screen.queryByRole('button',{name:'Edit'})).toBeNull();
 fireEvent.click(button);
 await waitFor(()=>expect(files).toHaveLength(1),{timeout:5000});   // building the workbook can take over a second under load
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

it('Other Masters includes the HR Policy Master moved from Attendance Management',async()=>{
 const profile={name:'HR administrator',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Master Configuration','Administration & Settings']}};
 const sites=JSON.parse(JSON.stringify(DEFAULT_MESS_SITES));sites.find((s:any)=>s.site==='Sasti OB').rules[0].rate=240;
 window.location.hash='Master%20Configuration';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:GRANT,profile}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/config')?{profile,modules:{},messMaster:{sites,plans:MESS_PLANS}}
  :url.endsWith('/mess-master')?savedReply({canWrite:false}):url.endsWith('/attendance/policy')?{policy:DEFAULT_POLICY,version:0,updatedBy:'',updatedAt:null,canEdit:false}:url.endsWith('/lookups')?[]:{rows:[],total:0})));
 render(<App/>);
 const configuration=await screen.findByRole('region',{name:'Master Configuration'});
 await waitFor(()=>expect(foodRule('Sasti OB','HPC','Camp','','')?.r).toBe(240));
 expect(within(configuration).queryByRole('button',{name:'Mess Master'})).toBeNull();
 // The sidebar: Other Masters right before Administration & Settings, with its master sub menus.
 const sidebar=screen.getByRole('complementary');
 const mains=within(sidebar).getAllByRole('button').map(button=>button.getAttribute('title')).filter(Boolean);
 expect(mains.indexOf('Other Masters')).toBe(mains.indexOf('Administration & Settings')-1);
 fireEvent.click(within(sidebar).getByRole('button',{name:'Other Masters'}));
 const submenu=await within(sidebar).findByLabelText('Other Masters submenus');
 expect(within(submenu).getAllByRole('button').map(button=>button.textContent)).toEqual(['Mess Master','Salary Head Master','HR Policy Master','Import / Export']);
 const other=await screen.findByRole('region',{name:'Other Masters'});
 expect(await within(other).findByRole('heading',{name:'Mess Master'})).toBeVisible();
 fireEvent.click(within(submenu).getByRole('button',{name:'Import / Export'}));
 expect(await within(other).findByRole('heading',{name:'Import / Export'})).toBeVisible();
 expect(within(other).getByRole('button',{name:'Import / Export'})).toHaveAttribute('aria-pressed','true');
 expect(within(other).getByRole('button',{name:'Download Excel'})).toBeVisible();
 fireEvent.click(within(submenu).getByRole('button',{name:'HR Policy Master'}));
 expect(await within(other).findByRole('heading',{name:'HR policy · attendance'})).toBeVisible();
 expect(within(other).getByRole('button',{name:'HR Policy Master'})).toHaveAttribute('aria-pressed','true');
});

it('a login without Master Configuration does not see Other Masters',async()=>{
 const profile={name:'HR clerk',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Administration & Settings']}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:GRANT,profile}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/config')?{profile,modules:{}}:url.endsWith('/lookups')?[]:{rows:[],total:0})));
 render(<App/>);
 const sidebar=await screen.findByRole('complementary');
 await within(sidebar).findByRole('button',{name:'Administration & Settings'});
 expect(within(sidebar).queryByRole('button',{name:'Other Masters'})).toBeNull();
});

it('Import / Export: Import Excel opens import with filter, one line per site and plan; the ticked ones are listed with their changes, Save sends them',async()=>{
 const {Workbook}=await import('exceljs');
 const {messMasterExcel}=await import('./messMasterExcel');
 const workbook=new Workbook();
 await workbook.xlsx.load(await messMasterExcel({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS}));
 const sheet=workbook.getWorksheet('Mess Master')!;
 for(let r=7;r<=sheet.rowCount;r++)if(sheet.getCell(`A${r}`).value==='Majri OB'){sheet.getCell(`G${r}`).value=215;break;}
 for(let r=7;r<=sheet.rowCount;r++)if(sheet.getCell(`A${r}`).value==='Sasti OB'){sheet.getCell(`G${r}`).value=230;break;}
 const file=new File([await workbook.xlsx.writeBuffer() as ArrayBuffer],'Mess-Master-2026-12-01.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 const posts:any[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);return Response.json(savedReply({master:{sites:body.sites,plans:body.plans},version:1,updatedBy:'hrhead',updatedAt:'2026-12-01T12:00:00Z'}));}
  return Response.json(savedReply());
 }));
 render(<MessMaster grant={GRANT} view="transfer"/>);
 await screen.findByRole('button',{name:'Import Excel'});
 const input=screen.getByLabelText('Mess Master Excel file');
 fireEvent.change(input,{target:{files:[file]}});
 // Import with filter: one line per site (10) and mess plan (3), all ticked; nothing in the editor yet.
 const dialog=await screen.findByRole('dialog',{name:'Import with filter: Mess Master'});
 expect(within(dialog).getByText(/Mess-Master-2026-12-01\.xlsx/)).toBeVisible();
 expect(screen.queryByRole('button',{name:'Save Mess Master'})).toBeNull();
 const lines=within(dialog).getByRole('region',{name:'Lines to import'});
 expect(within(lines).getAllByRole('checkbox')).toHaveLength(13);
 expect(within(lines).getByText('Sasti OB, rule 1: ₹205 per day → ₹230 per day')).toBeVisible();
 // Leave Sasti out: it stays as it is.
 fireEvent.click(within(lines).getByRole('checkbox',{name:'Import Site Sasti OB'}));
 fireEvent.click(within(dialog).getByRole('button',{name:'Import 12 sites and plans'}));
 const note=await screen.findByRole('region',{name:'Imported from Excel'});
 expect(screen.queryByRole('dialog',{name:'Import with filter: Mess Master'})).toBeNull();
 expect(note).toHaveTextContent('Imported from Mess-Master-2026-12-01.xlsx');
 expect(within(note).getAllByRole('listitem').map(item=>item.textContent)).toEqual(['Majri OB, rule 1: ₹205 per day → ₹215 per day']);
 expect(note).toHaveTextContent('Not chosen in the import, kept as they are: Sasti OB.');
 // Import / Export lists the changes; the rule editor stays on the Mess Master tab.
 expect(screen.queryByRole('spinbutton',{name:'Deduction, Majri OB rule 1'})).toBeNull();
 // Nothing is saved or in use until Save.
 expect(posts).toEqual([]);
 expect(foodRule('Majri OB','HPC','Camp','','')?.r).toBe(205);
 fireEvent.click(screen.getByRole('button',{name:'Save Mess Master'}));
 expect(await screen.findByText(/^Mess Master saved/)).toBeVisible();
 expect(posts[0].sites.find((s:any)=>s.site==='Majri OB').rules[0].rate).toBe(215);
 expect(posts[0].sites.find((s:any)=>s.site==='Sasti OB').rules[0].rate).toBe(205);
 expect(screen.queryByRole('region',{name:'Imported from Excel'})).toBeNull();
 expect(foodRule('Majri OB','HPC','Camp','','')?.r).toBe(215);

 // A file that cannot be read changes nothing and says why.
 fireEvent.change(screen.getByLabelText('Mess Master Excel file'),{target:{files:[new File(['x'],'notes.txt')]}});
 expect(await screen.findByRole('alert')).toHaveTextContent('Choose an Excel file (.xlsx or .xls).');
 expect(screen.queryByRole('button',{name:'Save Mess Master'})).toBeNull();
});

it('a site login gets no Import Excel',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(savedReply({canWrite:false}))));
 render(<MessMaster grant={GRANT} view="transfer"/>);
 await screen.findByRole('button',{name:'Download Excel'});
 expect(screen.queryByRole('button',{name:'Import Excel'})).toBeNull();
});

it('Smart Print: the site table has its own toolbar; a filter redraws it with each site cell over the lines still shown',async()=>{
 const {writeCurrent,readCurrent}=await import('./smartPrint/smartPrintStore');
 const {listKey,defaultSettings}=await import('./smartPrint/smartPrintModel');
 const {MESS_PRINT_COLUMNS}=await import('./MessMaster');
 const SmartPrintEverywhere=(await import('./smartPrint/SmartPrintEverywhere')).default;
 const {useRef}=await import('react');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(savedReply({canWrite:false}))));
 function Page(){const root=useRef<HTMLDivElement>(null);return <div ref={root} className="content"><SmartPrintEverywhere root={root} pageName="Master Configuration"/><MessMaster grant={GRANT}/></div>;}
 render(<Page/>);
 await screen.findByText(/Only a head office login/);
 const card=screen.getByRole('heading',{name:'Site-wise mess deduction master'}).closest('.shift-card') as HTMLElement;
 await waitFor(()=>expect(within(card).getAllByRole('button',{name:/Print\/Export/})).toHaveLength(1));
 expect(within(card).getByText('20 records')).toBeVisible();
 // The mess plans table keeps the automatic toolbar.
 const plansCard=screen.getByRole('heading',{name:'Mess plans (mess-plan sites)'}).closest('.shift-card') as HTMLElement;
 await waitFor(()=>expect(within(plansCard).getAllByRole('button',{name:/Print\/Export/})).toHaveLength(1));

 const list=listKey('Site-wise mess deduction',MESS_PRINT_COLUMNS);
 act(()=>writeCurrent(list,{...defaultSettings(MESS_PRINT_COLUMNS),filters:[{key:'category',op:'is',values:['Non-Camp (Local)']}]}));
 await waitFor(()=>expect(within(card).getByText('4 of 20 records')).toBeVisible());
 const rows=within(screen.getByRole('table',{name:'Site-wise mess deduction'})).getAllByRole('row').slice(1);
 expect(rows.map(row=>[...(row as HTMLTableRowElement).cells].map(cell=>cell.textContent))).toEqual([
  ['Majri OB','CMLL','Non-Camp (Local)','HPC Rate (8 hrs duty)','All designations','₹102.5 per day','Allowed','Only for HPC Rate (8 hrs duty)'],
  ['Dhoptala OB 2nd','CMLL','Non-Camp (Local)','HPC Rate (8 hrs duty)','All designations','No deduction','Not Allowed','Only for HPC Rate (8 hrs duty)'],
  ['Gauri Pauni OB 2nd','CMLL','Non-Camp (Local)','HPC Rate (8 hrs duty)','All designations','No deduction','Not Allowed','Only for HPC Rate (8 hrs duty)'],
  ['Sasti OB','CMPL SCR JV','Non-Camp (Local)','HPC Rate (8 hrs duty)','All designations','No deduction','Not Allowed','Only for HPC Rate (8 hrs duty)']]);
 act(()=>writeCurrent(list,null));
 await waitFor(()=>expect(within(card).getByText('20 records')).toBeVisible());
 expect(readCurrent(list,MESS_PRINT_COLUMNS)).toBeNull();
});

it('Salary Scheme Master: the same site table, its own toolbar and its own filters, which do not reach Mess Master',async()=>{
 const {writeCurrent,readCurrent}=await import('./smartPrint/smartPrintStore');
 const {listKey,defaultSettings}=await import('./smartPrint/smartPrintModel');
 const {MESS_PRINT_COLUMNS}=await import('./MessMaster');
 const SalarySchemeMaster=(await import('./SalarySchemeMaster')).default;
 const SmartPrintEverywhere=(await import('./smartPrint/SmartPrintEverywhere')).default;
 const {useRef}=await import('react');
 function Page(){const root=useRef<HTMLDivElement>(null);return <div ref={root} className="content"><SmartPrintEverywhere root={root} pageName="Payroll Management"/><SalarySchemeMaster/></div>;}
 render(<Page/>);
 const card=screen.getByRole('heading',{name:'3. Site-wise mess deduction master'}).closest('.shift-card') as HTMLElement;
 await waitFor(()=>expect(within(card).getAllByRole('button',{name:/Print\/Export/})).toHaveLength(1));
 expect(within(card).getByText('20 records')).toBeVisible();
 const salaryList=listKey('Salary Scheme – site-wise mess deduction',MESS_PRINT_COLUMNS),messList=listKey('Site-wise mess deduction',MESS_PRINT_COLUMNS);
 act(()=>writeCurrent(salaryList,{...defaultSettings(MESS_PRINT_COLUMNS),search:'Sasti'}));
 await waitFor(()=>expect(within(card).getByText('5 of 20 records')).toBeVisible());
 const rows=within(within(card).getByRole('table')).getAllByRole('row').slice(1) as HTMLTableRowElement[];
 // One Site / Company cell over Sasti's five lines, every line in its columns.
 expect(rows.map(row=>row.cells.length)).toEqual([8,6,6,6,6]);
 expect(rows[0].cells[0]).toHaveTextContent('Sasti OB');
 expect(rows[0].cells[0].rowSpan).toBe(5);
 expect(rows.map(row=>row.cells[row.cells.length-3].textContent)).toEqual(['₹205 per day','No deduction','No deduction','₹100 per day','₹70 per day']);
 expect(readCurrent(messList,MESS_PRINT_COLUMNS)).toBeNull();
 act(()=>writeCurrent(salaryList,null));
 await waitFor(()=>expect(within(card).getByText('20 records')).toBeVisible());
});

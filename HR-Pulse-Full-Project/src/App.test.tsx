import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import App,{setStartupRetryPause,temporaryStartupError} from './App';
import {setApiRetryPause} from './api';
import appSource from './App.tsx?raw';
import workspaceSource from './Workspace.tsx?raw';
import * as joiningDrafts from './joiningDrafts';
import {DOCS,type Trial} from './trial-workflow-preview/records';
import {sampleAnswer} from './pulse-payroll/sampleAnswers';
/* The Payroll Dashboard opens by itself under Payroll Management: an answer with no sites breaks its page whenever it arrives before the test moves on. */
const payrollAnswer=(url:string)=>{const at=new URL(String(url),'http://hr.test');return sampleAnswer(at.pathname.replace('/api/pulse-payroll',''),at.searchParams);};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();setStartupRetryPause(ms=>new Promise(resolve=>setTimeout(resolve,ms)));setApiRetryPause(ms=>new Promise(resolve=>setTimeout(resolve,ms)));});
it('hides Administration even when assigned in the Pulse session',async()=>{
 const profile={name:'Test user',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Dashboard','Administration']}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>new Response(JSON.stringify(url.endsWith('validate')?{profile}:url.endsWith('config')?{profile,modules:{}}:{counts:[],sites:[]})));
 const {container}=render(<App/>);await waitFor(()=>expect(container.querySelector('button[title="HR Analytics"]')).not.toBeNull(),{timeout:5000});expect(screen.queryByRole('button',{name:'Administration'})).toBeNull();
});
describe('HR Pulse',()=>{it('shows login',()=>{render(<App/>);expect(screen.getByRole('heading',{name:'HR sign in'})).not.toBeNull()});it('toggles password visibility',()=>{render(<App/>);const password=screen.getByLabelText('Password');expect(password.getAttribute('type')).toBe('password');fireEvent.click(screen.getByRole('button',{name:'Toggle password'}));expect(password.getAttribute('type')).toBe('text')})});
it('never renders the HR login form inside the Pulse leave workspace',()=>{
 expect(appSource).toMatch(/if\(!session\?\.grant\)return leaveOnly\?<div className="loading-screen" role="status">Opening your HR workspace…<\/div>:<HrLogin/);
});

it('does not render the shared page title on Dashboard or Compliance & Statutory',()=>{
 expect(workspaceSource).toContain("page!=='Approval Master'&&page!=='Payroll Management'&&page!=='Dashboard'&&page!=='Compliance & Statutory'&&page!==TASKS&&<div className=\"page-title\"");
 expect(workspaceSource).toContain("page==='Dashboard'?' dashboard-page':''");
});

it('opens the full trial workflow directly from the Trial Form menu',async()=>{
 const profile={name:'HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Employee Master']}};
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/trial-trainer')?{roles:['hr']}: {profile,modules:{}}));
 const {container}=render(<App/>);
 fireEvent.click((await screen.findAllByRole('button',{name:'OB / COAL'}))[0]);
 fireEvent.click(await screen.findByRole('button',{name:/^Trial Form$/}));
 await screen.findByRole('button',{name:'Upload A/D'},{timeout:5000});
 expect(container.querySelector('[aria-label="Trial workflow local preview"]')?.shadowRoot?.querySelector('#myName')).toHaveValue('HR user');
 expect(screen.queryByRole('group',{name:'Trial Form views'})).toBeNull();
 const preview=container.querySelector('[aria-label="Trial workflow local preview"]')?.shadowRoot;
 expect(preview?.querySelector('#tabs button[aria-pressed="true"]')).toHaveTextContent('Upload Aadhaar Card & Driving License');
 const stages=preview?.querySelector('#pipe');
 expect(stages).toHaveAttribute('hidden');
 expect(Array.from(stages?.querySelectorAll('.l')??[],label=>label.textContent))
  .toEqual(['Trial pending','Completed','Rejected']);
 /* The button is locked until the uploader is ready, which a busy build server reaches a moment later. */
 await waitFor(()=>expect(screen.getByRole('button',{name:'Upload A/D'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Upload A/D'}));
 expect(screen.getByRole('button',{name:'Upload Aadhaar Image'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Upload Front Driving License Image'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Upload Back Driving License Image'})).toBeInTheDocument();
 expect(Array.from(preview?.querySelectorAll('#tabs button')??[],button=>button.getAttribute('data-tab')))
  .toEqual(['aadhaar','hr','trainer','approve','overview','cleared']);
 for(const tab of ['hr','trainer','approve','overview']){
  fireEvent.click(preview!.querySelector(`[data-tab="${tab}"]`)!);
  expect(stages).not.toHaveAttribute('hidden');
 }
 fireEvent.click(preview!.querySelector('[data-tab="aadhaar"]')!);
 expect(stages).toHaveAttribute('hidden');
 window.location.hash='';
});

it('finds candidates saved under the original sign-in and current HR account keys, and opens Step 2',async()=>{
 const profile={name:'HR user',username:'TestUser',permissions:{application:'HR',hrDesktopAccess:['Employee Master']}};
 const currentProfile={...profile,name:'Configured HR user',actor:'testuser'};
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/trial-trainer')?{roles:['hr']}:{profile:url.endsWith('/config')?currentProfile:profile,modules:{}}));
 vi.spyOn(joiningDrafts,'listJoiningDrafts').mockResolvedValue([]);
 const saveDraft=vi.spyOn(joiningDrafts,'saveJoiningDraft').mockResolvedValue(undefined);
 const writeStorage=Storage.prototype.setItem;
 vi.spyOn(Storage.prototype,'setItem').mockImplementation(function(this: Storage,key,value){
  if(key==='hrPulse.trialHandoff')throw new DOMException('Storage full','QuotaExceededError');
  writeStorage.call(this,key,value);
 });
 const trial:Trial={
  id:'passed',formNo:'TF/2026-27/0001',stage:'done',result:'PASS',site:'Jayant OB East',name:'Sample Driver',
  father:'Sample Parent',dob:'2000-04-02',mobile:'9876543210',aadhaar:'',address:'Sample Address',
  dl:'DL123',dlValid:'',referredBy:'',employer:'',batch:'',createdAt:'2026-11-12',trialDate:'2026-11-12T10:00',
  photo:'',post:'Driver',experience:'',vehicles:['Excavator'],otherVehicle:'',
  docs:Object.fromEntries(DOCS.map(([key])=>[key,{seen:'',remarks:''}])) as Trial['docs'],
  history:(['pm','ohr','rhr','director'] as const).map(role=>({role,action:'Approved',by:'Sample Approver',at:'2026-11-12'})),
  outcome:{at:'2026-11-12',result:'PASS',post:'Driver',machine:'Excavator',reason:'',trainer:'Sample Trainer',remarks:''},
 };
 const failed={...trial,id:'failed',formNo:'TF/2026-27/0002',result:'FAIL',name:'Failed trial'};
 const pending={...trial,stage:'trainer',result:'',outcome:undefined};
 const other={...trial,id:'unrelated',formNo:'TF/2026-27/0003',name:'Other account candidate'};
 const key=(owner:string)=>'hrPulse.localTrialWorkflow.v1:'+JSON.stringify([owner,'','']);
 localStorage.setItem(key('TestUser'),JSON.stringify([trial]));
 localStorage.setItem(key('testuser'),JSON.stringify([failed,{...pending,history:[]}]));
 localStorage.setItem(key('other'),JSON.stringify([other]));
 const {container}=render(<App/>);
 await screen.findAllByText('Configured HR user');
 fireEvent.click((await screen.findAllByRole('button',{name:'OB / COAL'}))[0]);
 fireEvent.click(await screen.findByRole('button',{name:'Trial Form'}));
 await screen.findByRole('button',{name:'Upload A/D'},{timeout:5000});
 const preview=container.querySelector('[aria-label="Trial workflow local preview"]')!.shadowRoot!;
 await waitFor(()=>expect(preview.querySelector('#v-aadhaar')).not.toHaveAttribute('hidden'));
 fireEvent.click(preview.querySelector('[data-tab="overview"]')!);
 expect(preview.querySelector('#ovList')).not.toHaveTextContent(trial.name);   // cleared by the Directors: on the Cleared tab
 expect(preview.querySelector('#ovList')).toHaveTextContent(failed.name);
 fireEvent.click(preview.querySelector('[data-tab="cleared"]')!);
 expect(preview.querySelector('#ovList')).toHaveTextContent(trial.name);
 expect(preview.querySelector('#ovList')).not.toHaveTextContent(failed.name);
 expect(preview.querySelector('#ovList')).not.toHaveTextContent(other.name);
 expect(preview.querySelectorAll('#ovList [data-open="passed"]')).toHaveLength(1);
 fireEvent.click(preview.querySelector('[data-stage="done"]')!);
 expect(preview.querySelector('[data-join-trial="failed"]')).toBeNull();
 const open=preview.querySelector('[data-join-trial="passed"]')!;
 expect(open).toHaveTextContent('Open Step 2');
 fireEvent.click(open);
 expect(await screen.findByRole('heading',{name:'Joining & Personal Details',level:2})).toBeVisible();
 expect(screen.getByLabelText(/^Full Name \*/)).toHaveValue(trial.name);
 expect(screen.getByLabelText(/^Mobile \*/)).toHaveValue(trial.mobile);
 expect(saveDraft).toHaveBeenCalledWith(expect.objectContaining({owner:'testuser',step:1,trialHandoff:expect.objectContaining({id:trial.id})}));
 const trialDraftIds=saveDraft.mock.calls.flatMap(([draft])=>draft.trialHandoff?.id===trial.id?[draft.id]:[]);
 expect(new Set(trialDraftIds).size).toBe(1);
 window.location.hash='';
});

it('shows employee and payroll submenus inside the sidebar',async()=>{
 const profile={name:'HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Employee Master','Attendance Management','Payroll Management','Asset Management','Calendar','Leave / OD / Gatepass']}};
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>String(url).includes('/api/pulse-payroll/')?Response.json(payrollAnswer(url)):new Response(JSON.stringify({profile,modules:{}})));
 render(<App/>);
 await screen.findByRole('button',{name:'Attendance Management'},{timeout:8000});
 const sidebar=screen.getByRole('complementary');
 const smartSearch=within(sidebar).getByLabelText('Smart search navigation');
 expect(within(sidebar).queryByRole('button',{name:'VTC Batch Module'})).toBeNull();
 /* The top bar's search button opens its own search box under it: menus and sub menus, opened from the list. */
 const searchButton=screen.getByRole('button',{name:'Search menus'});
 expect(searchButton).toHaveAttribute('aria-expanded','false');
 fireEvent.click(searchButton);
 const headerSearch=screen.getByLabelText('Search menus and sub menus');
 await waitFor(()=>expect(document.activeElement).toBe(headerSearch));
 expect(searchButton).toHaveAttribute('aria-expanded','true');
 const headerBox=screen.getByRole('dialog',{name:'Search menus'});
 fireEvent.change(headerSearch,{target:{value:'zzzz'}});
 expect(within(headerBox).getByText('No matching menu')).toBeTruthy();
 fireEvent.change(headerSearch,{target:{value:'payroll'}});
 expect(within(headerBox).queryByRole('button',{name:/Attendance Management/})).toBeNull();
 fireEvent.click(within(headerBox).getByRole('button',{name:'Payroll Management'}));
 expect(decodeURIComponent(window.location.hash)).toBe('#Payroll Management');
 expect(screen.queryByRole('dialog',{name:'Search menus'})).toBeNull();
 fireEvent.click(within(sidebar).getByRole('button',{name:'Employee Management'}));
 fireEvent.click(searchButton);
 fireEvent.keyDown(screen.getByLabelText('Search menus and sub menus'),{key:'Escape'});
 expect(screen.queryByRole('dialog',{name:'Search menus'})).toBeNull();
 /* The sidebar's Smart search still works as before: Ctrl+K puts the cursor in it and the box flashes. */
 fireEvent.keyDown(window,{key:'k',ctrlKey:true});
 await waitFor(()=>expect(document.activeElement).toBe(smartSearch));
 expect(smartSearch.closest('.sidebar-search')).toHaveClass('attention');
 fireEvent.change(smartSearch,{target:{value:'Payroll'}});
 expect(within(sidebar).getByRole('button',{name:'Payroll Management'})).toBeTruthy();
 expect(within(sidebar).queryByRole('button',{name:'Dashboard'})).toBeNull();
 fireEvent.change(smartSearch,{target:{value:''}});
 const autoHide=within(sidebar).getByRole('switch',{name:'Auto-hide Off'});
 fireEvent.click(autoHide);
 expect(autoHide).toHaveAttribute('aria-checked','true');
 expect(document.querySelector('.app')).toHaveClass('auto-hide');
 // Owner, 23 Nov 2026: no temperature sign on any site.
 expect(screen.queryByRole('button',{name:'Toggle temperature unit'})).toBeNull();
 expect(document.querySelector('.weather-chip')).toBeNull();
 expect(screen.getByRole('button',{name:'Go back'})).toBeTruthy();
 expect(document.querySelector('.day-scene')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Notifications'}));
 expect(await screen.findByText('No new notifications.')).toBeTruthy();
 expect(within(sidebar).getByRole('button',{name:'Leave / OD / Gatepass / VTC'})).toBeTruthy();
 fireEvent.click(within(sidebar).getByRole('button',{name:'Attendance Management'}));
 expect(screen.getByRole('heading',{name:'Attendance Management'})).toBeTruthy();
 const attendanceMenu=within(sidebar).getByLabelText('Attendance Management submenus');
 for(const group of ['Attendance fetch','Shift management'])expect(within(attendanceMenu).getByRole('button',{name:group})).toBeTruthy();
 expect(within(attendanceMenu).queryByRole('button',{name:'Attendance regularization'})).toBeNull();
 expect(within(attendanceMenu).queryByRole('button',{name:'Biometric integration'})).toBeNull();
 for(const item of ['Trip card and logbook','Biometric Attendance'])expect(within(attendanceMenu).getByRole('button',{name:item})).toBeTruthy();
 expect(within(attendanceMenu).queryByRole('button',{name:'Late come / early going'})).toBeNull();
 fireEvent.click(within(attendanceMenu).getByRole('button',{name:'Shift management'}));
 expect(within(attendanceMenu).getByRole('button',{name:'Shift roster'})).toBeTruthy();
 for(const item of ['Monthly attendance register','Weekly and daily attendance register','Site-wise attendance'])expect(within(attendanceMenu).queryByRole('button',{name:item})).toBeNull();
 expect(within(attendanceMenu).queryByRole('button',{name:'Settings'})).toBeNull();
 expect(within(attendanceMenu).queryByRole('button',{name:'HR policy · attendance'})).toBeNull();
 for(const item of ['OD (on duty)','Miss punch','Gate pass','Overtime','Weekly off and holiday'])expect(within(attendanceMenu).queryByRole('button',{name:item})).toBeNull();
 fireEvent.click(within(attendanceMenu).getByRole('button',{name:'Shift roster'}));
 expect(screen.getByRole('heading',{name:'Shift roster'})).toBeTruthy();
 expect(within(attendanceMenu).getByRole('button',{name:'Shift roster'})).toHaveAttribute('aria-pressed','true');
 fireEvent.click(within(sidebar).getByRole('button',{name:'Employee Management'}));
 fireEvent.click(screen.getByRole('button',{name:'Add New Employee'}));
 expect(screen.getByRole('button',{name:'Add New Employee'}).getAttribute('aria-pressed')).toBe('true');
 fireEvent.click(screen.getByRole('button',{name:'Payroll Management'}));
 await screen.findByRole('button',{name:'Salary Scheme'});
 expect(within(sidebar).getByRole('button',{name:'Salary Scheme'})).toBeTruthy();
 expect(screen.getByRole('heading',{name:'Salary Scheme Master'})).toBeTruthy();
 for(const name of ['Payroll Processing','Gratuity','Loan and Advances','Expense Claims']){
  fireEvent.click(screen.getByRole('button',{name}));
  expect(screen.getByRole('heading',{name})).toBeTruthy();
 }
 /* Owner, 30 Nov 2026: Final Attendance Roster and Salary Processing moved from MIS to HR. They run in Pulse-II.
    Owner, 1 Dec 2026: shown on the same page (a frame in the workspace); the click never opens a new tab. */
 const opened=vi.spyOn(window,'open').mockReturnValue(null);
 /* Owner, 12 Dec 2026: Salary Processing and Other Income & Deductions are HR Pulse's own pages (src/pulse-salary):
    no frame, no "Open in a new tab". Their data is still Pulse-II's. Payroll Dashboard too (owner, 2 Jan 2027). */
 for(const name of ['Payroll Dashboard','Other Income & Deductions','Salary Processing']){
  fireEvent.click(within(sidebar).getByRole('button',{name}));
  expect(await screen.findByRole('heading',{name},{timeout:4000})).toBeTruthy();
  if(name==='Payroll Dashboard')await screen.findByRole('button',{name:'Open the roster of Majri OC'},{timeout:4000});
  expect(screen.queryByTitle(name)).toBeNull();
  expect(screen.queryByRole('link',{name:'Open in a new tab'})).toBeNull();
 }
/* Owner, 12 Dec 2026: Final Attendance Roster is HR Pulse's own page; Pulse-II's is framed only to make changes. */
 fireEvent.click(within(sidebar).getByRole('button',{name:'Final Attendance Roster'}));
 expect(screen.getByRole('heading',{name:'Final Attendance Roster',level:2})).toBeTruthy();
 expect(screen.queryByTitle('Final Attendance Roster')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Make changes'}));
 expect(screen.getByTitle('Final Attendance Roster')).toHaveAttribute('src','https://pulse-ll.cmll.in/?page=final-attendance-roster');
 expect(opened).not.toHaveBeenCalled();
 /* Salary Hold (owner, 1 Dec 2026) is only for the six named RHR and Director logins. */
 expect(within(sidebar).queryByRole('button',{name:'Salary Hold'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Asset Management'}));
 expect(screen.getByRole('heading',{name:'Asset Management',level:1})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Calendar'}));
 expect(screen.getByRole('heading',{name:'HR Calendar',level:2})).toBeTruthy();
 window.location.hash='';
},20000);

it('shows only explicitly assigned desktop privileges',async()=>{
 const profile={name:'Limited HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Dashboard','Employee Master','Employee Directory','Reports & MIS','Administration & Settings'],hrMobileAccess:['Calendar','Asset Management','Approval Master']}};
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async()=>Response.json({profile,modules:{}}));
 render(<App/>);
 const sidebar=await screen.findByRole('complementary');
 for(const name of ['HR Analytics','Employee Management','Employee Directory','Reports & MIS','Administration & Settings'])expect(within(sidebar).getByRole('button',{name})).toBeTruthy();
 for(const name of ['Attendance Management','Payroll Management','Asset Management','Calendar','Approval Hierarchy','Telegram Hierarchy','Recruitment Management'])expect(within(sidebar).queryByRole('button',{name})).toBeNull();
 window.location.hash='';
});

it('shows Salary Hold to a named Director who has no other Payroll Management menu',async()=>{
 const profile={name:'Mohit Chadda',actor:'mohitchadda',permissions:{application:'HR',hrDesktopAccess:['Dashboard']}};
 window.location.hash='Payroll%20Management';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(String(url).includes('/salary-hold/sheets')?{sheets:[]}:{profile,modules:{}}));
 render(<App/>);
 const sidebar=await screen.findByRole('complementary');
 expect(within(sidebar).getByRole('button',{name:'Payroll Management'})).toBeTruthy();
 expect(await within(sidebar).findByRole('button',{name:'Salary Hold'})).toBeTruthy();
 for(const name of ['Salary Scheme','Payroll Processing','Salary Processing'])expect(within(sidebar).queryByRole('button',{name})).toBeNull();
 expect(await screen.findByRole('heading',{name:'Salary Hold'})).toBeTruthy();
 window.location.hash='';
});

it.each([true,false])('shows the HR employee register under the Employee Master menu (%s)',async(hasConfigurationAccess)=>{
 const profile={name:'HR administrator',actor:'test',permissions:{application:'HR',hrDesktopAccess:hasConfigurationAccess?['Master Configuration','Employee Master']:['Employee Master']}};
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 const request=vi.fn(async(url:string)=>Response.json(url.endsWith('/config')?{profile,modules:{}}:url.endsWith('/lookups')?[]:url.endsWith('/employee-master-register/local-1')?{
  name:'Imported Employee',sources:[{label:'Test workbook',fields:[['Designation','Operator']]}],
 }:{
  rows:url.includes('/employee-master-register?')?[{id:'local-1',employeeId:'HR123',name:'Imported Employee',site:'Sasti OB',region:'WCL',department:'Operations',designation:'Operator'}]:[],
  total:1,page:1,pageSize:50,sites:[],canImport:false,
 }));
 vi.stubGlobal('fetch',request);
 render(<App/>);
 const sidebar=await screen.findByRole('complementary');
 const employeeSubmenu=await within(sidebar).findByLabelText('Employee Management submenus');
 expect(within(sidebar).queryByLabelText('Master Configuration submenus')).toBeNull();
 if(hasConfigurationAccess){
  const registerLink=within(employeeSubmenu).getByRole('button',{name:'Employee Master'});
  fireEvent.click(registerLink);
  expect(registerLink).toHaveAttribute('aria-pressed','true');
  const table=await screen.findByRole('table');
  expect(within(table).getByRole('columnheader',{name:'EMPLOYEE ID'})).toBeVisible();
  expect(within(table).getByText('Imported Employee')).toBeVisible();
  fireEvent.click(within(table).getByRole('button',{name:'View details for Imported Employee'}));
  const details=screen.getByRole('dialog',{name:'Imported Employee'});
  expect(within(details).queryByRole('button',{name:/Other imported columns/})).toBeNull();
  expect(within(details).getByRole('button',{name:/Assets/})).toBeVisible();
  fireEvent.click(within(details).getByRole('button',{name:'Close details'}));
  expect(screen.queryByRole('dialog',{name:'Imported Employee'})).toBeNull();
  fireEvent.click(within(sidebar).getByRole('button',{name:'Master Configuration'}));
  const configuration=await screen.findByRole('region',{name:'Master Configuration'});
  expect(within(configuration).queryByRole('button',{name:'Employee Master'})).toBeNull();
 }else{
  expect(within(employeeSubmenu).queryByRole('button',{name:'Employee Master'})).toBeNull();
 }
 expect(request.mock.calls.some(([url])=>url.includes('/employee-master-register?'))).toBe(hasConfigurationAccess);
 expect(request.mock.calls.every(([url])=>url.startsWith('https://hr-api-cmll-783.azurewebsites.net/'))).toBe(true);
 window.location.hash='';
});

 it('opens the existing hierarchy setup screens from Approval Master',async()=>{
  const profile={name:'HR administrator',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Approval Master']}};
  window.location.hash='Approval%20Master';
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
  const fetchMock=vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('validate')?{profile}:url.endsWith('config')?{profile,modules:{}}:url.endsWith('telegram/account')?{configured:false,connected:false}:url.endsWith('telegram/hierarchies')?{sites:[],accounts:[],employees:[],deliveries:[]}:url.endsWith('hierarchies')?{rows:[],canWrite:true}:{})));
  vi.stubGlobal('fetch',fetchMock);
  const {container}=render(<App/>);
  const approvalButton=await screen.findByRole('button',{name:'Approval Hierarchy'});
  const telegramButton=screen.getByRole('button',{name:'Telegram Hierarchy'});
  expect(approvalButton).toBeTruthy();
  expect(telegramButton).toBeTruthy();
  expect(approvalButton.compareDocumentPosition(telegramButton)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText('View employee records and pending approvals.')).toBeNull();
  expect(container.querySelector('.page-title')).toBeNull();
  await screen.findByRole('heading',{name:'Trial Hierarchy'});
  fireEvent.click(screen.getByRole('button',{name:'Leave'}));
  await screen.findByRole('heading',{name:'Leave Approval Flow'});
  expect(await screen.findByRole('button',{name:'Save leave flow'})).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url])=>url.endsWith('telegram/hierarchies'))).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'OD'}));
  expect(screen.getByRole('heading',{name:'OD Approval Flow'})).toBeTruthy();
  expect(await screen.findByRole('button',{name:'Save OD flow'})).toBeTruthy();
  expect(screen.queryByLabelText(/Gate Security/i)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Gate Pass'}));
  expect(await screen.findByLabelText(/Gate Security — Pulse usernames/i)).toBeTruthy();
  expect(screen.queryByRole('button',{name:'CMLLHRBOT'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Trial Form'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Rectification OTP'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Trial Status bot'})).toBeNull();
  fireEvent.click(telegramButton);
  expect(await screen.findByRole('button',{name:'CMLLHRBOT'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Trial Form'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Rectification OTP'})).toBeTruthy();
  fireEvent.click(approvalButton);
  fireEvent.click(screen.getByRole('button',{name:'Trial Hierarchy'}));
  await screen.findByRole('heading',{name:'Trial Hierarchy'});
  window.location.hash='';
 });

it('restores a saved session with one authenticated configuration request',async()=>{
 /* This test's own sign-in, and only the requests made with it are counted: a request an earlier test of this file
    started can finish late on a slow machine and reach this fetch mock with that test's grant (the website deploy of
    1 Dec 2026, #264, failed on "called 2 times" while every local run passed). */
 const grant='s'.repeat(43);
 const profile={name:'Saved user',actor:'test',permissions:{application:'HR',hrDesktopAccess:[]}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant,profile}));
 const request=vi.fn(async(_url:string,_options?:RequestInit)=>Response.json({profile,modules:{}}));
 vi.stubGlobal('fetch',request);
 render(<App/>,{reactStrictMode:true});
 await screen.findByText('No HR menus are assigned. Contact your Pulse administrator.');
 const ours=request.mock.calls.filter(([,options])=>new Headers(options?.headers).get('Authorization')===`Bearer ${grant}`);
 expect(ours.map(([url])=>url)).toEqual([expect.stringMatching(/\/api\/config$/)]);
});

it('keeps the saved session and automatically retries configuration during a temporary API outage',async()=>{
 const profile={name:'Saved user',actor:'test',permissions:{application:'HR',hrDesktopAccess:[]}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 /* Answer by address: timers left by earlier tests in this file may also call fetch on a slow CI machine,
    so only the configuration calls are counted (first one fails, the retry succeeds). */
 const configCalls=()=>request.mock.calls.filter(([url])=>String(url).endsWith('/api/config')).length;
 const request=vi.fn(async(url:string)=>String(url).endsWith('/api/config')
  ?(configCalls()===1?new Response('<html>Service unavailable</html>',{status:503}):Response.json({profile,modules:{}}))
  :Response.json({}));
 vi.stubGlobal('fetch',request);
 render(<App/>);
 await screen.findByText('No HR menus are assigned. Contact your Pulse administrator.');
 expect(sessionStorage.getItem('hrPulseSession')).not.toBeNull();
 expect(screen.queryByRole('alert')).toBeNull();
 expect(configCalls()).toBe(2);
});

it('keeps reconnecting after the quick API retries are exhausted and recovers without sign-out',async()=>{
 setStartupRetryPause(async()=>{});setApiRetryPause(async()=>{});
 const profile={name:'Saved user',actor:'test',permissions:{application:'HR',hrDesktopAccess:[]}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'r'.repeat(43),profile}));
 let configCalls=0;
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>String(url).endsWith('/api/config')&&++configCalls<=3?Promise.reject(new TypeError('network offline')):Response.json({profile,modules:{}})));
 render(<App/>);
 await screen.findByText('No HR menus are assigned. Contact your Pulse administrator.');
 expect(configCalls).toBe(4);expect(sessionStorage.getItem('hrPulseSession')).not.toBeNull();
});

it('retries only temporary startup failures',()=>{
 expect(temporaryStartupError('HR Pulse could not be reached. Check the connection and try again.')).toBe(true);
 expect(temporaryStartupError('Service unavailable')).toBe(true);
 expect(temporaryStartupError('HR access is not assigned to this account.')).toBe(false);
});

it('returns to sign-in when the HR API rejects a saved session',async()=>{
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
 vi.stubGlobal('fetch',async()=>new Response(null,{status:401}));
 render(<App/>);
 await screen.findByRole('button',{name:'Sign in'});
 await waitFor(()=>expect(sessionStorage.getItem('hrPulseSession')).toBeNull());
});

it('places both settings sections around reports and opens their module chips',async()=>{
 /* Audit Trail (owner, 15 Dec 2026): the server marks a Director or a login of every site at Admin level (auditTrail). */
 const profile={name:'HR admin',actor:'admin',auditTrail:true,permissions:{application:'HR',hrDesktopAccess:['Master Configuration','Compliance & Statutory','Reports & MIS','Audit Logs','Administration & Settings','Others']}};
 const register={title:'Audit register',menu:'Compliance & Statutory',fields:[],canWrite:true};
 const other = (category:string,title:string) => ({...register,menu:'Others',category,title});
 const modules={complianceAuditRegister:register,contractorManpower:other('Contractor Management','Contractor Wise Manpower'),
   laptopAllocations:other('Asset Allocations','Laptop'),ppeAllocations:other('Asset Allocations','PPE')};
 window.location.hash=encodeURIComponent('Administration & Settings');
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(input:RequestInfo|URL)=>new Response(JSON.stringify(String(input).includes('/config')?{profile,modules}:{rows:[],total:0,pageSize:50})));
 render(<App/>);
 const chips=await screen.findByRole('group',{name:'Administration & Settings modules'});
 expect(within(chips).getAllByRole('button')).toHaveLength(10);
 /* Owner, 18 Dec 2026: User Access left this page for the side menu, under Task Management, for a login that changes access. */
 expect(within(chips).queryByRole('button',{name:'User Access'})).toBeNull();
 const sidebar=within(screen.getByRole('navigation'));
 const names=sidebar.getAllByRole('button').map(button=>button.title).filter(Boolean);
 /* Owner, 12 Dec 2026: the side menu is sorted under group names; Setup ends with Other Masters and Administration & Settings, then Reports, then Others. */
 expect(names.slice(-6)).toEqual(['Other Masters','Administration & Settings','Reports & MIS','Compliance & Statutory','Audit Trail','Others']);
 /* Owner, 15 Dec 2026: the Dashboard and HR Analytics are one page, HR Analytics, the first menu; Reports & MIS opens it too. */
 expect(names[0]).toBe('HR Analytics');
 fireEvent.click(sidebar.getByRole('button',{name:'Compliance & Statutory'}));
 // Owner, 15 Dec 2026: the Compliance page; the earlier compliance records are its last tab.
 // It draws its own heading (month and Refresh): the workspace's title is not shown above it a second time.
 expect(await screen.findByRole('heading',{level:1,name:'Compliance & Statutory'})).toBeInTheDocument();
 expect(screen.getAllByRole('heading',{name:'Compliance & Statutory'})).toHaveLength(1);
 expect(document.querySelector('.page-title')).toBeNull();
 fireEvent.click(await screen.findByRole('tab',{name:'Earlier records'}));
 expect(await screen.findByRole('button',{name:'Audit register'})).toHaveAttribute('aria-pressed','true');
 fireEvent.click(sidebar.getByRole('button',{name:'Others'}));
 expect(await screen.findByRole('heading',{name:'Contractor Wise Manpower'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Asset Allocations'}));
 expect(screen.getByRole('heading',{name:'Laptop'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'PPE'}));
 expect(screen.getByRole('heading',{name:'PPE'})).toBeVisible();
 window.location.hash='';
});

it('a link that names a payroll page opens that page, not Salary Scheme',async()=>{
 const profile={name:'HR',actor:'hr',permissions:{application:'HR',hrDesktopAccess:['Dashboard','Payroll Management']}};
 window.history.replaceState(null,'','/?payrollMenu=Salary%20Headcount%20Reconciliation#Payroll%20Management');
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(String(url).includes('salary-reconciliation')?{month:'2026-12',months:[{key:'2026-12',label:'Nov 2026 → Dec 2026'}],monthLabel:'Dec 2026',beforeLabel:'Nov 2026',all:false,sites:[],mistakeKinds:[],register:[]}:{profile,modules:{}}));
 render(<App/>);
 expect(await screen.findByRole('heading',{name:/Salary Headcount Reconciliation/},{timeout:12000})).toBeTruthy();
 expect(screen.queryByRole('heading',{name:/Salary Scheme/})).toBeNull();
 window.history.replaceState(null,'','/');
},20000);

import Dashboard,{dashboardTabsFor,type DashboardView} from './Dashboard';
import {offerExcelToFrames} from './frameExcel';
import {inPulseII} from './hr-paths';
import ManagementModules, {managementSections, isManagementSection} from './ManagementModules';
import Recruitment from './Recruitment';
import ApprovalMaster from './ApprovalMaster';
import TelegramHierarchy from './TelegramHierarchy';
import HRCalendar from './HRCalendar';
import AssetManagement from './AssetManagement';
import SalarySchemeMaster from './SalarySchemeMaster';
import SettingsRegisters from './SettingsRegisters';
import Compliance from './Compliance';
import PayrollProcessing from './PayrollProcessing';
import PulseIIPayrollPage,{isPulseIIPayrollPage,openPulseIIPage} from './PulseIIPayrollPages';
import TrialForm,{loadSelection,saveSelection,showsTrialForm,type TrialSelection} from './TrialForm';
import LeaveMaster,{LeaveRequests} from './LeaveMaster';
import ShiftMaster from './ShiftMaster';
import WorkingHourMaster from './WorkingHourMaster';
import OtherMasters,{otherMastersMenus,type OtherMastersMenu} from './OtherMasters';
import {applyMessMaster} from './salaryCalc';
import {setWorkingHours} from '../server/working-hours.mjs';
import AttendanceManagement,{attendanceGroup,attendanceSidebarView,attendanceSidebarViews,attendanceViews} from './AttendanceManagement';
import {useCallback,useEffect,useRef,useState,lazy,Suspense} from 'react';
import {ListChecks,Library,BadgeCheck,Contact,History,Send,SlidersHorizontal,ArrowLeft,Banknote,Bell,Boxes,CalendarDays,ChevronDown,Clock,KeyRound,FileBarChart,Folder,LayoutDashboard,LogOut,Moon,Search,Settings,ShieldCheck,Sun,TrendingUp,UserPlus,Users,X} from 'lucide-react';
import {api,savedSession,type Session,type HRConfig} from './api';
import Logo from './Logo';
import Sidebar from './Sidebar';
import {Records,Approvals,Overview,AccessAdministration} from './Modules';
import EmployeeLocation from './EmployeeLocation';
import TalentPool,{type TalentStep} from './TalentPool';
import AdditionApprovalPopup from './AdditionApprovalPopup';
import TrialJoiningPopup from './TrialJoiningPopup';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import BiometricExceptionMaster from './BiometricExceptionMaster';
import PaidTrainingMaster from './PaidTrainingMaster';
import LoanAdvances from './LoanAdvances';
import LpcSalary from './LpcSalary';
import SalaryIncrement from './SalaryIncrement';
import Gratuity from './Gratuity';
import SalaryReconciliation from './SalaryReconciliation';
import OfficialCorrespondence from './OfficialCorrespondence';
import ProbationEvaluation from './ProbationEvaluation';
import EmployeeSeparation from './EmployeeSeparation';
import SalaryHold,{salaryHoldRole} from './SalaryHold';
import FinalRosterView from './FinalRosterView';
/* Owner, 12 Dec 2026 (Payroll Dashboard: 2 Jan 2027): these are HR Pulse's own pages (src/pulse-salary, src/pulse-payroll), no longer Pulse-II's pages in a frame. */
const HR_OWN_PAYROLL_PAGES:string[]=['Payroll Dashboard','Salary Processing','Other Income & Deductions'];
// Loaded only when opened: Salary Processing brings the whole screen copied from Pulse-II with it.
const SalaryProcessingPage=lazy(()=>import('./pulse-salary/SalaryProcessingPage'));
const PayrollDashboardPage=lazy(()=>import('./pulse-payroll/PayrollDashboardPage'));
const OtherIncomeDeductions=lazy(()=>import('./pulse-salary/OtherIncomeDeductions'));
const TaskManagement=lazy(()=>import('./TaskManagement'));
const UserAccess=lazy(()=>import('./UserAccess'));
const AuditTrail=lazy(()=>import('./AuditTrail'));
const pageLoading=<p role="status">Opening the page…</p>;
import SmartPrintEverywhere from './smartPrint/SmartPrintEverywhere';
import {PM_APPROVALS_PAGE,pmApprovalMenus,isProjectManager,type PmApprovalMenu} from './pmAccess';
import type {JoiningDraft} from './joiningDrafts';
import {accessOf,keyOf as accessKey,setExportAllowed} from './accessRights';
import './modules.css';
import './night.css';
import './pulse-leave-workspace.css';
/* Owner, 30 Nov 2026: the VTC Batch Module is now the VTC Module, a tab of Employee Master › Leave / OD / Gatepass / VTC.
   The Pulse menu that grants the leave forms keeps its name 'Leave / OD / Gatepass' (server/modules.mjs). */
const LEAVE_VTC_MENU='Leave / OD / Gatepass / VTC';
/* Owner, 2 Dec 2026: "create a main tab before administrator setting as -- other masters and make the mess inside it",
   with an Import / Export tab with smart filter. Shown to logins with Master Configuration (the Mess Master routes check it). */
const OTHER_MASTERS='Other Masters';
/* The side menu, in the order it is listed (owner, 12 Dec 2026: sidebar rebuilt, menus sorted under group names).
   Other Masters stays right before Administration & Settings (owner, 2 Dec 2026). */
/* HR Analytics (owner, 15 Dec 2026: the Dashboard and HR Analytics "IN ONE SINGLE DASHBOARD AND NAME IT HR ANALYTICS").
   The menu keeps its Pulse name, Dashboard, inside (the permission and the page's address), and is shown as HR
   Analytics, for a login with the Dashboard or Reports & MIS menu, as HR Analytics was. An old HR Analytics address opens it. */
const HR_ANALYTICS='HR Analytics';
/* Task Management (owner, 15 Dec 2026: "Yes, build it"): work given to a person and that person's status. For every HR
   login (Dashboard or Employee Master); no Pulse menu of its own. Right under HR Analytics, with no group name.
   HOD teams (owner, 17 Dec 2026, question 3): a PM login gets it beside its approvals, and an employee login (Leave /
   OD / Gatepass only) a Task Management button, when the server finds it in Pulse C-Directory. */
const TASKS='Task Management';
/* User Access (owner, 18 Dec 2026: "also add user access at down of Task Management"): right under Task Management in the
   side menu, with no group name, only for a login that changes access (profile.userAccessAdmin). It left
   Administration & Settings, so there is one place. */
const USER_ACCESS='User Access';
const navItems=[['Dashboard',TrendingUp],[TASKS,ListChecks],[USER_ACCESS,KeyRound],
  ['Employee Master',Users],['Employee Onboarding',UserPlus],['Employee Directory',Contact],...managementSections,
  ['Attendance Management',Clock],['Payroll Management',Banknote],['Calendar',CalendarDays],
  ['Approval Master',ShieldCheck],['Telegram Hierarchy',Send],
  ['Master Configuration',SlidersHorizontal],['Asset Management',Boxes],[OTHER_MASTERS,Library],['Administration & Settings',Settings],
  ['Reports & MIS',FileBarChart],['Compliance & Statutory',BadgeCheck],['Audit Logs',History],
  ['Others',Folder]] as const;
/* The group name each menu is listed under in the side menu. HR Analytics and a PM login's approvals page have none. */
const navGroups:Record<string,string>={
  'Employee Master':'People','Employee Onboarding':'People','Employee Directory':'People',...Object.fromEntries(managementSections.map(([name])=>[name,'People'])),
  'Attendance Management':'Time and pay','Payroll Management':'Time and pay','Calendar':'Time and pay',
  'Approval Master':'Approvals','Telegram Hierarchy':'Approvals',
  'Master Configuration':'Setup','Asset Management':'Setup',[OTHER_MASTERS]:'Setup','Administration & Settings':'Setup',
  'Reports & MIS':'Reports','Compliance & Statutory':'Reports','Audit Logs':'Reports',
  'Others':'More'};
const menuLabel=(name:string)=>name==='Audit Logs'?'Audit Trail':name==='Dashboard'?HR_ANALYTICS:name==='Employee Master'?'Employee Management':name==='Approval Master'?'Approval Hierarchy':name;
const submenuLabel=(parent:string,name:string)=>parent==='Employee Master'&&name==='Employee Management'?'Add New Employee':name;
const masterGroups=[{name:'B1 · Company & sites',kinds:['companies','clients','regions','sites']},{name:'B2 · Organization',kinds:['departments','grades','designations']},{name:'B3 · Approval workflows',kinds:['workflows']},{name:'B4 · New employee',kinds:['employees']},{name:'B5 · Staff import',kinds:['employees']},{name:'B6 · Shifts',kinds:['shifts']},{name:'B7 · Holiday & leave',kinds:['holidays','leavePolicies','leaveRequests']},{name:'B8 · Approval matrix',kinds:['approvalRules']}];
function HeaderClock(){
  const[now,setNow]=useState(()=>new Date());
  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),1000);return()=>clearInterval(timer);},[]);
  const time=now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true});
  const date=[String(now.getDate()).padStart(2,'0'),String(now.getMonth()+1).padStart(2,'0'),String(now.getFullYear()).slice(-2)].join('-');
  return <div className="header-clock" aria-label={`${time}, ${date}`}><strong>{time}</strong><CalendarDays/><span>{date}</span></div>;
}
/** An employee login (Leave / OD / Gatepass only) found in Pulse C-Directory also opens Task Management (owner,
 * 17 Dec 2026, question 3): the button shows once the server answers the page; a login it refuses never sees it. */
export function LeaveTasksSwitch({grant,notice,children}:{grant:string;notice:(message:string)=>void;children:React.ReactNode}){
  const[open,setOpen]=useState(false),[found,setFound]=useState(false);
  useEffect(()=>{let live=true;api(grant,'tasks').then(()=>{if(live)setFound(true);},()=>{});return()=>{live=false;};},[grant]);
  if(!found)return <>{children}</>;
  return <><div className="leave-tasks-switch" role="tablist" aria-label="Choose a page">
    <button role="tab" aria-selected={!open} className={open?'':'on'} onClick={()=>setOpen(false)}>Leave / OD / Gate pass</button>
    <button role="tab" aria-selected={open} className={open?'on':''} onClick={()=>setOpen(true)}><ListChecks size={15}/> Task Management</button></div>
   {open?<Suspense fallback={pageLoading}><TaskManagement grant={grant} notice={notice}/></Suspense>:children}</>;
}
offerExcelToFrames();
export default function Workspace({session,initialConfig,logout,leaveOnly=false}:{session:Session;initialConfig:HRConfig;logout:()=>void;leaveOnly?:boolean}){
  const[config,setConfig]=useState(initialConfig.modules),[profile,setProfile]=useState(initialConfig.profile),[page,setPage]=useState(()=>decodeURIComponent(window.location.hash.slice(1))),[kind,setKind]=useState('companies'),[group,setGroup]=useState(0),[error,setError]=useState(''),[collapsed,setCollapsed]=useState(()=>window.innerWidth<=760),[notice,setNotice]=useState('');
  const[autoHide,setAutoHide]=useState(false),[navQuery,setNavQuery]=useState(''),[dayMode,setDayMode]=useState(()=>{try{return localStorage.getItem('hrPulse.night')!=='1';}catch{return true;}});
  // Night turns the whole page dark from <html> (night.css) and is remembered in this browser.
  useEffect(()=>{document.documentElement.classList.toggle('hr-night',!dayMode);try{localStorage.setItem('hrPulse.night',dayMode?'0':'1');}catch{/* ignore */}return()=>document.documentElement.classList.remove('hr-night');},[dayMode]);
  const navSearch=useRef<HTMLInputElement>(null);
  const contentRef=useRef<HTMLDivElement>(null);
  const[searchAttention,setSearchAttention]=useState(false);const searchAttentionTimer=useRef<number|undefined>(undefined);
  const[headerSearch,setHeaderSearch]=useState(false),[headerQuery,setHeaderQuery]=useState('');
  const headerSearchInput=useRef<HTMLInputElement>(null),headerSearchPop=useRef<HTMLDivElement>(null),headerSearchButton=useRef<HTMLButtonElement>(null);
  /* null: the login has not picked a view yet, so the Dashboard opens on its own first view (dashboardView below). */
  const[dashboardTab,setDashboardTab]=useState<DashboardView|null>(null);
  /* The top bar's Dashboard button (owner, 23 Dec 2026): a new key opens the page afresh, whatever was open on it. */
  const[dashboardOpened,setDashboardOpened]=useState(0);
  const[masterMenu,setMasterMenu]=useState('Shift Master');
  const[otherMenu,setOtherMenu]=useState<OtherMastersMenu>('Mess Master');
  /* Working Hour Master (owner, 28 Nov 2026): the hours every Working Hours field offers come with the configuration. */
  const[,setWorkingHoursVersion]=useState(()=>{setWorkingHours(initialConfig.workingHours);return 0;});
  /* Mess Master (owner, 1 Dec 2026): the saved food (mess) deduction master comes with the configuration too. */
  useState(()=>{applyMessMaster(initialConfig.messMaster);return 0;});
  const[expandedMenu,setExpandedMenu]=useState(()=>isProjectManager(initialConfig.profile)?PM_APPROVALS_PAGE:decodeURIComponent(window.location.hash.slice(1))||'Employee Master');
  const workflow=new URLSearchParams(window.location.search).get('hrWorkflow');
  const[employeeMenu,setEmployeeMenuState]=useState(()=>{
    /* A CALIBER HR bot message opens Probation Evaluation with ?employeeMenu=Probation%20Evaluation#Employee%20Master. */
    const linked=new URLSearchParams(window.location.search).get('employeeMenu');if(linked==='Probation Evaluation'||linked==='Employee Separation')return linked;
    if(workflow==='trial')return 'Trial Form';
    if(workflow==='employee')return 'Employee Management';
    if(workflow==='leave')return LEAVE_VTC_MENU;
    try{const saved=localStorage.getItem('hrPulse.employeeMenu');return saved==='Leave/OD Management'||saved==='Leave / OD / Gatepass'?LEAVE_VTC_MENU:saved==='Attendance Management'?'Employee Management':saved||'Employee Management';}catch{return 'Employee Management';}
  });
  const setEmployeeMenu=(menu:string)=>{if(menu==='Corporate / HO'||menu==='OB / COAL'){const nextGroup=menu as 'Corporate / HO'|'OB / COAL';setEmployeeGroup(nextGroup);setSelection(current=>{const next={...current,employeeGroup:nextGroup,...(nextGroup==='Corporate / HO'?{site:'',region:''}:{})};saveSelection(next);return next;});return;}setEmployeeMenuState(menu);try{localStorage.setItem('hrPulse.employeeMenu',menu);}catch{/* ignore */}};
  const[attendanceMenu,setAttendanceMenuState]=useState(()=>{try{const saved=localStorage.getItem('hrPulse.attendanceMenu')||'';return attendanceViews.includes(saved)?saved:'Trip card and logbook';}catch{return 'Trip card and logbook';}});
  const[expandedAttendanceGroup,setExpandedAttendanceGroup]=useState<string>(()=>attendanceGroup(attendanceSidebarView(attendanceMenu))||'Attendance fetch');
  const setAttendanceMenu=(menu:string)=>{setAttendanceMenuState(menu);try{localStorage.setItem('hrPulse.attendanceMenu',menu);}catch{/* ignore */}};
  const[transferTab,setTransferTab]=useState('requests');
  /* Talent Pool (15 Dec 2026): its next step opens the Trial Form or Employee Management with a note naming the candidate. */
  const[talentNote,setTalentNote]=useState<TalentStep|null>(null);
  const[selection,setSelection]=useState<TrialSelection>(()=>workflow==='trial'?{...loadSelection(),employeeGroup:'OB / COAL'}:loadSelection()),trialVisible=showsTrialForm(selection);
  useEffect(()=>{if(employeeMenu==='Trial Form'&&!trialVisible)setEmployeeMenu('Employee Management');},[trialVisible]);const updateSelection=(next:TrialSelection)=>{setSelection(next);saveSelection(next);};
  /* A link names the payroll page: ?payrollMenu=Salary%20Hold#Payroll%20Management (the CALIBER HR bot's Salary Hold, Loan,
     Gratuity and Salary Increment messages, Salary Headcount Reconciliation). A name the login may not open, or that is
     no payroll page, gives way to the first one it may (firstOpen below). */
  const[payrollMenu,setPayrollMenu]=useState(()=>new URLSearchParams(window.location.search).get('payrollMenu')||'Salary Scheme');
  const[approvalMenu,setApprovalMenu]=useState<PmApprovalMenu>(()=>{const linked=new URLSearchParams(window.location.search).get('employeeMenu');return linked==='Probation Evaluation'?'Probation Approvals':linked==='Employee Separation'?'Separation Approvals':'Trial Approvals';});
  /* The approval the pop-up's Open full form asked for: Employee Verify opens its review form (owner, 28 Dec 2026). */
  const[verifyId,setVerifyId]=useState('');const verifyOpened=useCallback(()=>setVerifyId(''),[]);
  const[employeeGroup,setEmployeeGroup]=useState<'Corporate / HO'|'OB / COAL'>(workflow==='trial'?'OB / COAL':'Corporate / HO');
  /* Owner, 22 Nov 2026 (latest): every HR login (site HR, office HR, regional HR) sees every HRMS menu and sub menu,
     Corporate / HO included, while the HRMS is still being built. Only PM logins keep their approvals-only menu. */
  const[trialDraft,setTrialDraft]=useState<JoiningDraft>();
  const draftOwner=profile.actor||profile.username||profile.email||'';
  const storedSession=savedSession();
  const originalProfile=storedSession?.grant===session.grant?storedSession.profile:session.profile;
  const legacyTrialOwner=originalProfile.actor||originalProfile.username||originalProfile.email;
  function openTrialJoining(draft: JoiningDraft){
    setEmployeeGroup(draft.group);
    setTrialDraft(draft);
    setEmployeeMenu('Employee Management');
  }
  const pmOnly=isProjectManager(profile);
  /* User Access (owner, 18 Dec 2026): a login whose access is set sees only its own menus and sub menus; the server
     refuses the rest. A login not set (ua.governed false) is as before. */
  const ua=accessOf(profile),userAccessAdmin=(profile as {userAccessAdmin?:boolean}).userAccessAdmin===true;
  const access=new Set(ua.governed?ua.pulse:profile.permissions.hrDesktopAccess||[]);
  /* A PM login gets Task Management only when the server lets it in (it is in Pulse C-Directory), asked once. */
  const[pmTasks,setPmTasks]=useState(false);
  useEffect(()=>{if(!pmOnly)return;let live=true;api(session.grant,'tasks').then(()=>{if(live)setPmTasks(true);},()=>{});return()=>{live=false;};},[pmOnly,session.grant]);
  /* Salary Hold (owner, 1 Dec 2026): only the named RHR and Directors see it, even without the rest of Payroll Management. */
  const salaryHoldLogin=salaryHoldRole(profile.actor||'')!=='',payrollAccess=access.has('Payroll Management');
  /* Dashboard (owner, 14 Dec 2026, "Build as shown"): ten tabs worked out by HR Pulse's own server, opening on Overview.
     The Payroll tab is for a login with Payroll Management; it is HR Pulse's own page here and inside Pulse-II (/hr/)
     alike, read from Pulse-II by the server, so nothing is framed. System is offered to a login at Admin level; the
     server decides again who sees it. This replaces the big Payroll Dashboard view of 3 Dec 2026. */
  const dashboardViews=dashboardTabsFor(payrollAccess,/^(admin|super admin)$/i.test(String(profile.permissions.adminLevel||'').trim()));
  const dashboardView:DashboardView=dashboardTab&&dashboardViews.includes(dashboardTab)?dashboardTab:'Overview';
  const permitted=(pmOnly?[[PM_APPROVALS_PAGE,ShieldCheck] as const,...(pmTasks?[[TASKS,ListChecks] as const]:[])]:navItems.filter(([name])=>name==='Audit Logs'?profile.auditTrail===true:name===USER_ACCESS?userAccessAdmin:ua.governed?(ua.menuOpen(name)||(name==='Payroll Management'&&salaryHoldLogin)):access.has(name)||(name==='Telegram Hierarchy'&&access.has('Approval Master'))||(name==='Payroll Management'&&salaryHoldLogin)||(name===OTHER_MASTERS&&access.has('Master Configuration'))||(name==='Dashboard'&&access.has('Reports & MIS'))||(name===TASKS&&(access.has('Dashboard')||access.has('Employee Master'))))) as readonly (readonly [string,typeof ShieldCheck])[];
  async function refreshConfig(){const started=performance.now();try{const value=await api<HRConfig>(session.grant,'config');applyMessMaster(value.messMaster);setConfig(value.modules);setProfile(value.profile);setError('');setNotice(`Data loaded. Time taken: ${((performance.now()-started)/1000).toFixed(1)} sec.`);}catch(err){setError((err as Error).message);}}
  useEffect(()=>{const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void refreshConfig();},60000);return()=>clearInterval(timer);},[session.grant]);
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(timer);},[notice]);
  useEffect(()=>{const change=()=>{try{setPage(decodeURIComponent(window.location.hash.slice(1)));}catch{setPage('');}};window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
  /* Owner, 29 Nov 2026: the top bar's search button opens its own search box right under it (menus and sub menus);
     the sidebar's Smart search and Ctrl+K stay as they were. Ctrl+K puts the cursor in the sidebar's box, which
     flashes for a moment because it is far from where the user was looking. */
  function closeHeaderSearch(){setHeaderSearch(false);setHeaderQuery('');}
  useEffect(()=>{if(!headerSearch)return;requestAnimationFrame(()=>headerSearchInput.current?.focus());
    const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!headerSearchPop.current?.contains(target)&&!headerSearchButton.current?.contains(target))closeHeaderSearch();};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[headerSearch]);
  function focusMenuSearch(){setCollapsed(false);setSearchAttention(true);window.clearTimeout(searchAttentionTimer.current);searchAttentionTimer.current=window.setTimeout(()=>setSearchAttention(false),1800);requestAnimationFrame(()=>{navSearch.current?.focus();navSearch.current?.select();});}
  useEffect(()=>()=>window.clearTimeout(searchAttentionTimer.current),[]);
  useEffect(()=>{const shortcut=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();focusMenuSearch();}};window.addEventListener('keydown',shortcut);return()=>window.removeEventListener('keydown',shortcut);},[]);
  useEffect(()=>{if(permitted.length&&!permitted.some(([name])=>name===page)){if(page===HR_ANALYTICS&&permitted.some(([name])=>name==='Dashboard')){window.location.hash='Dashboard';setPage('Dashboard');return;}if(page==='VTC Batch Module'&&access.has('Employee Master')){setEmployeeMenu(LEAVE_VTC_MENU);window.location.hash=encodeURIComponent('Employee Master');setPage('Employee Master');return;}const isLegacyMaster=['Shift Management','Holiday & Leave'].includes(page)&&access.has('Master Configuration');if(isLegacyMaster)setMasterMenu(page==='Holiday & Leave'?'Holiday & Leave Master':'Shift Master');const next=isLegacyMaster?'Master Configuration':permitted[0][0];window.location.hash=encodeURIComponent(next);setPage(next);}},[profile,page]);
  function navigate(name:string){window.location.hash=encodeURIComponent(name);setPage(name);setNotice('');if(window.innerWidth<=760)setCollapsed(true);if(name==='Master Configuration'){setGroup(0);setKind('companies');}if(name==='Holiday & Leave')setKind('leaveRequests');}
  function openDashboard(){setDashboardTab(null);setDashboardOpened(count=>count+1);setExpandedMenu('Dashboard');navigate('Dashboard');window.scrollTo(0,0);}
  const employeePage=['Employee Master','Employee Onboarding','Employee Directory'].includes(page);
  const activeKind=employeePage?'employees':kind;
  const groups=masterGroups[group].kinds.filter(k=>config[k]);
  const initials=profile.name?.split(' ').map(x=>x[0]).slice(0,2).join('')||'HR';
  const registerVisible=ua.governed?ua.subOpen('Employee Master','Employee Master'):access.has('Master Configuration')&&access.has('Employee Master');useEffect(()=>{if(employeeMenu==='Employee Master'&&!registerVisible)setEmployeeMenuState('Employee Management');},[registerVisible,employeeMenu]);
  const childrenFor=(name:string):string[]=>allChildrenFor(name).filter(item=>pmOnly||ua.subOpen(name,item));
  const allChildrenFor=(name:string):string[]=>pmOnly?(name===PM_APPROVALS_PAGE?[...pmApprovalMenus]:[]):name==='Dashboard'?[...dashboardViews]:name==='Employee Master'?['Corporate / HO','OB / COAL',...(trialVisible?['Trial Form']:[]),'Talent Pool','Employee Management',LEAVE_VTC_MENU,'Employee Transfer','Official Correspondence','Probation Evaluation','Employee Separation',...(registerVisible?['Employee Master']:[])]:name==='Attendance Management'?attendanceSidebarViews:name===OTHER_MASTERS?[...otherMastersMenus]:name==='Payroll Management'?(payrollAccess?['Payroll Dashboard','Salary Scheme','Payroll Processing','Final Attendance Roster','Other Income & Deductions','Salary Headcount Reconciliation','Salary Processing','LPC Salary','Salary Increment','Gratuity',...(salaryHoldLogin?['Salary Hold']:[]),'Loan and Advances','Expense Claims']:['Salary Hold']):[];
  function openSubmenu(name:string,item:string){if(name===PM_APPROVALS_PAGE&&pmOnly)setApprovalMenu(item as PmApprovalMenu);else if(name==='Dashboard')setDashboardTab(item as DashboardView);else if(name==='Employee Master')setEmployeeMenu(item);else if(name==='Attendance Management'){setAttendanceMenu(item);setExpandedAttendanceGroup(attendanceGroup(item));}else if(name==='Master Configuration')setMasterMenu(item);else if(name===OTHER_MASTERS)setOtherMenu(item as OtherMastersMenu);else{setPayrollMenu(item);if(isPulseIIPayrollPage(item))openPulseIIPage(item);}setNavQuery('');navigate(name);}
  /* What the top bar's search box offers: every menu and sub menu of this login whose name holds the typed words. */
  const headerNeedle=headerQuery.trim().toLowerCase();
  const headerResults=headerNeedle?permitted.flatMap(([name])=>[...(name.toLowerCase().includes(headerNeedle)?[{menu:name,item:''}]:[]),...childrenFor(name).filter(item=>item.toLowerCase().includes(headerNeedle)).map(item=>({menu:name,item}))]).slice(0,12):[];
  function openHeaderResult(result:{menu:string;item:string}){if(result.item)openSubmenu(result.menu,result.item);else{if(childrenFor(result.menu).length)setExpandedMenu(result.menu);navigate(result.menu);}closeHeaderSearch();}
  const currentArea=pmOnly?(page===TASKS?TASKS:approvalMenu):page==='Employee Master'?employeeMenu:page==='Attendance Management'?attendanceMenu:menuLabel(page||'Dashboard');
  /* PM logins (owner, 21 Nov 2026): approvals only. Trial approvals, new employees waiting at the Site PM step, transfers waiting at the PM step, and the full inbox. */
  const actor=profile.actor||'';
  const pmContent=approvalMenu==='Trial Approvals'?<TrialForm selection={{...selection,employeeGroup:'OB / COAL'}} profile={profile} owner={draftOwner} legacyOwner={legacyTrialOwner}/>
    :approvalMenu==='Employee Verify'?<Approvals key="employees" grant={session.grant} actor={actor} notice={setNotice} kind="employees" openId={verifyId||undefined} onOpened={verifyOpened}/>
    :approvalMenu==='Transfer Approvals'?<Approvals key="transfers" grant={session.grant} actor={actor} notice={setNotice} kind="employeeTransfers"/>
    :approvalMenu==='Requisition Approvals'?<Recruitment key="requisitions" grant={session.grant} actor={actor} notice={setNotice}/>
    :approvalMenu==='Probation Approvals'?<ProbationEvaluation key="probation" grant={session.grant}/>
    :approvalMenu==='Separation Approvals'?<EmployeeSeparation key="separation" grant={session.grant}/>
    :<Approvals key="all" grant={session.grant} actor={actor} notice={setNotice}/>;
  /* Employee Verify is under Employee Master › Employee Management; a login that cannot open it gets no Open full form for a new employee. */
  const verifyReachable=permitted.some(([name])=>name==='Employee Master')&&childrenFor('Employee Master').includes('Employee Management');
  const masterTabs=['Shift Master','Working Hour Master','Holiday & Leave Master','Biometric Exception Master','Paid Training Master'].filter(item=>ua.subOpen('Master Configuration',item));
  const mastersOpen=ua.subOpen('Master Configuration','Masters');
  /* A sub menu the login may not open is never the one on screen: the first one it may open is taken instead. */
  const firstOpen=(name:string,current:string)=>{const list=name==='Master Configuration'?masterTabs:childrenFor(name).filter(item=>item!=='Corporate / HO'&&item!=='OB / COAL');return list.includes(current)||!list.length?current:list[0];};
  useEffect(()=>{if(!ua.governed||pmOnly)return;
    const e=firstOpen('Employee Master',employeeMenu);if(e!==employeeMenu)setEmployeeMenuState(e);
    const a=firstOpen('Attendance Management',attendanceMenu);if(a!==attendanceMenu)setAttendanceMenuState(a);
    const m=firstOpen('Master Configuration',masterMenu);if(m!==masterMenu)setMasterMenu(m);
    const o=firstOpen(OTHER_MASTERS,otherMenu);if(o!==otherMenu)setOtherMenu(o as OtherMastersMenu);
    const p=firstOpen('Payroll Management',payrollMenu);if(p!==payrollMenu)setPayrollMenu(p);
    if(!ua.subOpen('Employee Master',employeeGroup)){const other=employeeGroup==='Corporate / HO'?'OB / COAL':'Corporate / HO';if(ua.subOpen('Employee Master',other))setEmployeeGroup(other);}
  });
  const subOnScreen=page==='Employee Master'?employeeMenu:page==='Attendance Management'?attendanceSidebarView(attendanceMenu):page==='Master Configuration'?masterMenu:page===OTHER_MASTERS?otherMenu:page==='Payroll Management'?payrollMenu:'';
  const lineOnScreen=subOnScreen?accessKey(page,subOnScreen):page;
  const viewOnly=ua.governed&&!pmOnly&&ua.level(lineOnScreen)===1;
  setExportAllowed(!ua.governed||pmOnly||ua.can(lineOnScreen,'view')&&(profile as {userAccess?:{cells?:Record<string,{exp?:boolean}>}}).userAccess?.cells?.[lineOnScreen]?.exp!==false);
  if(leaveOnly)return <main className="pulse-leave-workspace"><LeaveTasksSwitch grant={session.grant} notice={setNotice}><LeaveRequests grant={session.grant} module={config.leaveRequests} odModule={config.outDutyRequests} gateModule={config.gatePasses} actor={profile.actor||''} canApprove={false} notice={setNotice}/></LeaveTasksSwitch>{notice&&<div className="toast" role="status">{notice}<button aria-label="Dismiss notification" onClick={()=>setNotice('')}><X/></button></div>}</main>;
  return <div className={'app '+(collapsed?'collapsed ':'')+(autoHide?'auto-hide ':'')+(dayMode?'':'night-mode')}>
   <Sidebar menus={permitted} page={page} groupOf={name=>navGroups[name]||''} childrenFor={childrenFor} selectedFor={name=>name===PM_APPROVALS_PAGE&&pmOnly?approvalMenu:name==='Dashboard'?dashboardView:name==='Employee Master'?employeeMenu:name==='Attendance Management'?attendanceSidebarView(attendanceMenu):name==='Master Configuration'?masterMenu:name===OTHER_MASTERS?otherMenu:payrollMenu} menuLabel={menuLabel} submenuLabel={submenuLabel} employeeGroup={employeeGroup}
    expandedMenu={expandedMenu} setExpandedMenu={setExpandedMenu} expandedAttendanceGroup={expandedAttendanceGroup} setExpandedAttendanceGroup={setExpandedAttendanceGroup}
    collapsed={collapsed} setCollapsed={setCollapsed} autoHide={autoHide} setAutoHide={setAutoHide} navQuery={navQuery} setNavQuery={setNavQuery} navSearch={navSearch} searchAttention={searchAttention} focusMenuSearch={focusMenuSearch}
    navigate={navigate} openSubmenu={openSubmenu}>
    <div className="side-user"><div className="avatar">{initials}</div><div><strong>{profile.name}</strong><small>{profile.assignedRole}</small></div><button aria-label="Sign out" onClick={logout}><LogOut/></button></div>
   </Sidebar>
   {collapsed&&<button type="button" className="menu-edge" aria-label="Open side menu" title="Open side menu" onMouseEnter={()=>{if(autoHide)setCollapsed(false);}} onTouchStart={()=>setCollapsed(false)} onClick={()=>setCollapsed(false)}/>}
   <main className="main">
    {/* Smart Print and Pulse's action buttons on every list of every page (owner, 1 Dec 2026). */}
    <SmartPrintEverywhere root={contentRef} pageName={currentArea}/>
    <header className="workspace-header">
     {/* The bar measures its own width (styles.css, "Top bar"), so this row can drop words or move the clock down instead of overlapping. */}
     <div className="header-row">
     <div className="header-left">
      {/* Owner, 5 Dec 2026: no Hide menu / Show menu button in the top bar. A menu hidden completely (auto-hide, or a phone) comes back from the left edge of the screen (menu-edge, nothing drawn). */}
      <button className="header-back" aria-label="Go back" onClick={()=>window.history.back()}><ArrowLeft/></button>
      <div className="header-breadcrumbs"><span>Operations</span><ChevronDown/><strong title={currentArea}>{currentArea}</strong></div>
      {/* Owner, 23 Dec 2026: Dashboard, left of Sign out, opens the dashboard from any page. Only for a login that has it. */}
      {permitted.some(([name])=>name==='Dashboard')&&<button type="button" className="header-dashboard" aria-label="Dashboard" title="Dashboard" onClick={openDashboard}><LayoutDashboard/><span>Dashboard</span></button>}
      <div className="header-account">
       <button className="header-signout" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut/><span>Sign out</span></button>
       <small title={profile.username||profile.name}>{profile.username||profile.name}</small>
      </div>
     </div>
     <HeaderClock/>
     <div className="header-utilities">
      <button className="day-toggle" type="button" aria-pressed={!dayMode} onClick={()=>setDayMode(value=>!value)}><span className="day-scene" aria-hidden="true">{dayMode?<Sun/>:<Moon/>}<i/></span><span>{dayMode?'Day':'Night'}</span></button>
      <button ref={headerSearchButton} type="button" aria-label="Search menus" title="Search menus" aria-expanded={headerSearch} aria-controls="header-search-pop" onClick={()=>headerSearch?closeHeaderSearch():setHeaderSearch(true)}><Search/></button>
      <button type="button" aria-label="Open employee directory" onClick={()=>access.has('Employee Directory')?navigate('Employee Directory'):setNotice('Employee Directory access is not assigned.')}><Folder/></button>
      {!pmOnly&&access.has('Employee Master')&&<TrialJoiningPopup grant={session.grant} onOpen={()=>{setEmployeeMenu('Trial Form');navigate('Employee Master');}}/>}
      <button type="button" aria-label="Notifications" onClick={()=>setNotice('No new notifications.')}><Bell/></button>
      {headerSearch&&<div id="header-search-pop" className="header-search-pop" ref={headerSearchPop} role="dialog" aria-label="Search menus">
       <label><Search/><input ref={headerSearchInput} value={headerQuery} onChange={event=>setHeaderQuery(event.target.value)} placeholder="Search menus…" aria-label="Search menus and sub menus" onKeyDown={event=>{if(event.key==='Escape'){closeHeaderSearch();headerSearchButton.current?.focus();}else if(event.key==='Enter'&&headerResults[0])openHeaderResult(headerResults[0]);}}/></label>
       {headerNeedle?<div className="header-search-results">{headerResults.length?headerResults.map(result=><button type="button" key={result.menu+'|'+result.item} onClick={()=>openHeaderResult(result)}><strong>{result.item||result.menu}</strong>{result.item&&<small>{result.menu}</small>}</button>):<p>No matching menu</p>}</div>:<p>Type a menu name, such as Payroll. Enter opens the first match.</p>}
      </div>}
     </div>
     </div>
    </header>
    {ua.waiting&&<p className="notice" role="status">Your login has no HR Pulse access yet. A Director or the HR Head gives it in Administration &amp; Settings › User Access.</p>}
    {viewOnly&&<p className="notice view-only-note" role="status">View only: you can see this page but not change it. A change is refused when saved.</p>}
    <div ref={contentRef} className={`content${page==='Dashboard'?' dashboard-page':''}${page==='Approval Master'?' approval-page':''}${page==='Payroll Management'&&isPulseIIPayrollPage(payrollMenu)&&(inPulseII||!HR_OWN_PAYROLL_PAGES.includes(payrollMenu))?' payroll-frame-page':''}`}>{pmOnly?(page===TASKS?<Suspense fallback={pageLoading}><TaskManagement grant={session.grant} notice={setNotice}/></Suspense>:pmContent):<>{page==='Master Configuration'&&<section className="master-configuration" aria-label="Master Configuration">
      <div className="module-tabs" aria-label="Master configuration menus">
        {masterTabs.map(item=><button type="button" key={item} className={masterMenu===item?'selected':''} aria-pressed={masterMenu===item} onClick={()=>setMasterMenu(item)}>{item}</button>)}
      </div>
      {masterMenu==='Shift Master'?<ShiftMaster grant={session.grant} module={config.shifts}/>
        :masterMenu==='Working Hour Master'?<WorkingHourMaster grant={session.grant} module={config.workingHours} onChange={()=>setWorkingHoursVersion(x=>x+1)}/>
        
        :masterMenu==='Biometric Exception Master'?<BiometricExceptionMaster grant={session.grant}/>
        :masterMenu==='Paid Training Master'?<PaidTrainingMaster grant={session.grant}/>
        :masterMenu==='Holiday & Leave Master'?<LeaveMaster grant={session.grant} config={config} actor={profile.actor||''} canApprove={access.has('Approval Management')} notice={setNotice}/>
        :null}
    </section>} {page==='Employee Master'&&<>{talentNote&&talentNote.menu===employeeMenu&&<p className="notice talent-note" role="status">Talent Pool: {talentNote.note} <button type="button" className="secondary" onClick={()=>setTalentNote(null)}>Done</button></p>}{employeeMenu==='Employee Separation'&&<EmployeeSeparation grant={session.grant}/>}{employeeMenu==='Official Correspondence'&&<OfficialCorrespondence grant={session.grant}/>}{employeeMenu==='Talent Pool'&&<TalentPool grant={session.grant} onStep={step=>{if(step.menu==='Trial Form')updateSelection({...selection,employeeGroup:'OB / COAL'});setTalentNote(step);setEmployeeMenu(step.menu);}}/>}{employeeMenu==='Employee Master'&&registerVisible&&<EmployeeMasterRegister grant={session.grant}/>}{employeeMenu==='Probation Evaluation'&&<ProbationEvaluation grant={session.grant}/>}{employeeMenu===LEAVE_VTC_MENU&&<LeaveRequests grant={session.grant} module={config.leaveRequests} odModule={config.outDutyRequests} gateModule={config.gatePasses} actor={profile.actor||''} canApprove={access.has('Approval Management')} notice={setNotice} vtc/>} {employeeMenu==='Employee Transfer'&&<section className="transfer-management" aria-labelledby="employee-transfer-title">
      <div className="page-title"><div>
        <h1 id="employee-transfer-title">Employee Transfer</h1>
        <p>Enter the employee's current and destination details, save the draft, then submit it for approval.</p>
      </div></div>
      <p className="help-text">Approval route: Site HR (from location) → PM (from location) → Office HR → Regional HR Head → Director (set up in Approval Master › Employee Transfer). The posting changes only after the Director approves. A Site HR of the from location who submits the transfer has done the Site HR step: it goes straight to the PM.</p>
      <div className="module-tabs" aria-label="Employee transfer tabs">
        <button type="button" className={transferTab==='requests'?'selected':''} aria-pressed={transferTab==='requests'} onClick={()=>setTransferTab('requests')}>Transfer requests</button>
        {access.has('Approval Management')&&<button type="button" className={transferTab==='review'?'selected':''} aria-pressed={transferTab==='review'} onClick={()=>setTransferTab('review')}>Approve / reject</button>}
      </div>
      {transferTab==='review'
        ?<Approvals grant={session.grant} actor={profile.actor||''} notice={setNotice} kind="employeeTransfers"/>
        :config.employeeTransfers
          ?<Records grant={session.grant} kind="employeeTransfers" module={config.employeeTransfers} notice={setNotice} actionLabel="Create transfer"/>
          :<p role="status">Loading transfer configuration...</p>}
    </section>}{employeeMenu==='Employee Management'&&<EmployeeLocation verifyId={verifyId||undefined} onVerifyOpened={verifyOpened} canApprove={access.has('Approval Management')} draftOwner={draftOwner} initialTrialDraft={trialDraft} onTrialDraftOpened={()=>setTrialDraft(undefined)} grant={session.grant} module={config.employees} notice={setNotice} employeeGroup={employeeGroup} onEmployeeGroupChange={setEmployeeGroup} onSelectionChange={updateSelection}/>}{employeeMenu==='Trial Form'&&<TrialForm selection={selection} owner={draftOwner} legacyOwner={legacyTrialOwner} onPassed={openTrialJoining}/>}</>} {page==='Attendance Management'&&permitted.some(([name])=>name===page)&&<AttendanceManagement grant={session.grant} view={attendanceMenu} onNavigate={setAttendanceMenu} shiftModule={config.shifts} config={config} actor={profile.actor||''} canApprove={access.has('Approval Management')} notice={setNotice}/>}{page===OTHER_MASTERS&&permitted.some(([name])=>name===page)&&<OtherMasters grant={session.grant} menu={otherMenu} onMenu={setOtherMenu}/>}{page!=='Employee Master'&&page!=='Master Configuration'&&page!=='Attendance Management'&&page!==OTHER_MASTERS&&<>{page!=='Approval Master'&&page!=='Payroll Management'&&page!=='Dashboard'&&page!=='Compliance & Statutory'&&page!==TASKS&&<div className="page-title"><div><p>{new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p><h1>{page||'HR workspace'}</h1>{page!=='Approval Master'&&!isManagementSection(page)&&<small>View employee records and pending approvals.</small>}</div></div>}{error&&<div className="error" role="alert">{error} <button onClick={()=>void refreshConfig()}>Retry connection</button></div>}{!permitted.length?<p>No HR menus are assigned. Contact your Pulse administrator.</p>:<>
    {page==='Approval Master'&&<ApprovalMaster grant={session.grant}/>}
    {isManagementSection(page)&&permitted.some(([name])=>name===page)&&<ManagementModules key={page} section={page} config={config} grant={session.grant} notice={setNotice} actor={profile.actor||''} onOpenJoining={draft=>{openTrialJoining(draft);navigate('Employee Master');}}/>}
    {page==='Telegram Hierarchy'&&<TelegramHierarchy grant={session.grant}/>}
    {page==='Dashboard'&&<Dashboard key={dashboardOpened} tab={dashboardView} select={setDashboardTab} grant={session.grant} actor={profile.actor||''} notice={setNotice} canApprove={access.has('Approval Management')} payrollView={dashboardViews.includes('Payroll & cost')} systemView={dashboardViews.includes('System')}/>}
    {page===TASKS&&permitted.some(([name])=>name===page)&&<Suspense fallback={pageLoading}><TaskManagement grant={session.grant} notice={setNotice}/></Suspense>}
    {page===USER_ACCESS&&permitted.some(([name])=>name===page)&&<Suspense fallback={pageLoading}><UserAccess grant={session.grant} profile={profile} notice={setNotice}/></Suspense>}
    {page==='Reports & MIS'&&<Overview grant={session.grant} report onEmployees={()=>navigate('Employee Directory')} showEmployees={access.has('Employee Directory')}/>}
    {page==='Master Configuration'&&mastersOpen&&<><div className="module-tabs master-groups">{masterGroups.map((g,i)=>g.kinds.some(k=>config[k])&&<button key={g.name} className={group===i?'selected':''} onClick={()=>{setGroup(i);setKind(g.kinds.find(k=>config[k])||'');}}>{g.name}</button>)}</div><div className="module-tabs">{groups.map(k=><button key={k} className={kind===k?'selected':''} onClick={()=>setKind(k)}>{config[k].title}</button>)}</div></>}
    {page==='Payroll Management'&&<>{(payrollMenu==='Salary Hold'||!payrollAccess)?<SalaryHold grant={session.grant} actor={profile.actor||''}/>:payrollMenu==='Salary Scheme'?<SalarySchemeMaster actor={profile.actor||''} canApprove={access.has('Approval Management')}/>:payrollMenu==='Payroll Processing'?<PayrollProcessing grant={session.grant}/>:payrollMenu==='Loan and Advances'?<LoanAdvances grant={session.grant}/>:payrollMenu==='LPC Salary'?<LpcSalary grant={session.grant}/>:payrollMenu==='Final Attendance Roster'&&!inPulseII?<FinalRosterView grant={session.grant}/>:payrollMenu==='Salary Increment'?<SalaryIncrement grant={session.grant} actor={profile.actor||''}/>:payrollMenu==='Gratuity'?<Gratuity grant={session.grant} actor={profile.actor||''}/>:payrollMenu==='Salary Headcount Reconciliation'?<SalaryReconciliation grant={session.grant}/>:payrollMenu==='Payroll Dashboard'&&!inPulseII?<Suspense fallback={pageLoading}><PayrollDashboardPage grant={session.grant} canOpen={name=>childrenFor('Payroll Management').includes(name)} onOpenPage={setPayrollMenu}/></Suspense>:payrollMenu==='Salary Processing'&&!inPulseII?<Suspense fallback={pageLoading}><SalaryProcessingPage grant={session.grant}/></Suspense>:payrollMenu==='Other Income & Deductions'&&!inPulseII?<Suspense fallback={pageLoading}><OtherIncomeDeductions grant={session.grant} onOpenSalary={()=>setPayrollMenu('Salary Processing')}/></Suspense>:isPulseIIPayrollPage(payrollMenu)?<PulseIIPayrollPage name={payrollMenu}/>:<ModuleLanding title={payrollMenu}/>}</>}
    {page==='Asset Management'&&<AssetManagement grant={session.grant} config={config} notice={setNotice}/>}
    {page==='Calendar'&&<HRCalendar grant={session.grant} config={config}/>}
    {page==='Holiday & Leave'&&<><p className="help-text">Leave entitlement uses calendar days, including weekends and holidays. Split requests at the calendar-year boundary.</p><div className="module-tabs">{['leaveRequests','holidays','leavePolicies'].filter(k=>config[k]).map(k=><button key={k} className={kind===k?'selected':''} onClick={()=>setKind(k)}>{config[k].title}</button>)}</div></>}
    {(employeePage||(page==='Master Configuration'&&mastersOpen)||page==='Holiday & Leave')&&config[activeKind]&&<Records key={page+activeKind+group} grant={session.grant} kind={activeKind} module={config[activeKind]} readOnly={page==='Employee Directory'} allowDelete={page==='Employee Onboarding'||page==='Employee Directory'} importFirst={page==='Master Configuration'&&group===4} notice={setNotice}/>}
    {page==='Approval Management'&&<Approvals grant={session.grant} actor={profile.actor||''} notice={setNotice}/>}
    {page==='Administration & Settings'&&permitted.some(([name])=>name===page)&&
      <SettingsRegisters key={page} page={page} grant={session.grant} profile={profile} modules={config} notice={setNotice}/>}
    {/* Compliance & Statutory (Compliance.tsx, owner 15 Dec 2026); the earlier compliance records are its last tab. */}
    {page==='Compliance & Statutory'&&permitted.some(([name])=>name===page)&&<Compliance grant={session.grant} profile={profile} modules={config} notice={setNotice}/>}
    {/* Reports › Audit Trail (owner, 15 Dec 2026): the Directors and a login of every site at Admin level only. */}
    {page==='Audit Logs'&&permitted.some(([name])=>name===page)&&<Suspense fallback={pageLoading}><AuditTrail grant={session.grant}/></Suspense>}
    {page==='Administration'&&<AccessAdministration grant={session.grant} profile={profile} modules={config} notice={setNotice}/>}
    </>}</>}</>}</div>{(access.has('Approval Management')||access.has('Employee Master'))&&<AdditionApprovalPopup grant={session.grant} actor={profile.actor||''} employees={access.has('Approval Management')} trials={access.has('Employee Master')} onOpenApprovals={pmOnly?id=>{setVerifyId(id);setApprovalMenu('Employee Verify');navigate('Approval Management');}:verifyReachable?id=>{setVerifyId(id);setEmployeeMenu('Employee Management');navigate('Employee Master');}:undefined} onOpenTrials={()=>{if(pmOnly){setApprovalMenu('Trial Approvals');navigate('Approval Management');}else{setEmployeeMenu('Trial Form');navigate('Employee Master');}}}/>}{notice&&(page!=='Master Configuration'||masterMenu==='Holiday & Leave Master')&&<div className="toast" role="status">{notice}<button aria-label="Dismiss notification" onClick={()=>setNotice('')}><X/></button></div>}</main></div>;
}

function ModuleLanding({title}:{title:string}){return <section className="data-card"><h2>{title}</h2><div className="empty"><h3>Module setup pending</h3><p>This menu is ready. The management workflow is not yet configured.</p></div></section>;}

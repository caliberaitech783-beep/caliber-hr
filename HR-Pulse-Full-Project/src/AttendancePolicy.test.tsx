import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import AttendancePolicySettings from './AttendancePolicy';
import AttendanceRegister,{hoursText,monthRange,siteTotals,weekStart,type RegisterRow} from './AttendanceRegister';
import AttendanceManagement,{ATTENDANCE_MENU,attendanceGroup,attendanceSidebarView,attendanceSidebarViews,legacyModuleUrl} from './AttendanceManagement';
import {DEFAULT_POLICY} from '../server/attendance-policy.mjs';

afterEach(()=>{vi.unstubAllGlobals();});
const policy={...DEFAULT_POLICY,exemptRoles:[...DEFAULT_POLICY.exemptRoles]};

it('groups the Attendance Management sub menus as approved',()=>{
 expect(ATTENDANCE_MENU.map(g=>[g.group,[...g.items]])).toEqual([
  ['Attendance fetch',['Trip card and logbook','Biometric Attendance']],
  ['Shift management',['Shift roster']],
 ]);
 expect(attendanceGroup('Gate pass')).toBe('');
 expect(legacyModuleUrl('punch',{...policy,graceMinutes:10})).toMatch(/attendance-module\.html\?view=punch&grace=10&full=7&absent=4&lunch=60&perCut=3$/);
});

it('formats register periods and site totals',()=>{
 expect(monthRange('2026-02')).toEqual({from:'2026-02-01',to:'2026-02-28'});
 expect(weekStart('2026-11-20')).toBe('2026-11-16');
 expect(weekStart('2026-11-16')).toBe('2026-11-16');
 expect(hoursText(419)).toBe('6:59');
 expect(hoursText(null)).toBe('—');
 const day=(status:string,extra={})=>({date:'2026-11-02',status,note:'',in:'',out:'',workedMinutes:null,late:false,early:false,missPunch:status==='MP',gatePassMinutes:0,gatePassDeduction:0,exempt:false,...extra});
 const row=(site:string,days:ReturnType<typeof day>[])=>({id:site+days.length,code:'',name:'',siteId:'',site,siteType:'',shift:'',designation:'',exempt:false,shiftStart:'',shiftEnd:'',days,summary:{} as RegisterRow['summary']});
 expect(siteTotals([row('Nagpur',[day('P',{late:true})]),row('Nagpur',[day('HD',{early:true})]),row('Sasti',[day('MP'),day('L'),day('H')])])).toEqual([
  {site:'Nagpur',employees:2,P:1,HD:1,A:0,MP:0,leave:0,off:0,late:1,early:1},
  {site:'Sasti',employees:1,P:0,HD:0,A:0,MP:1,leave:1,off:1,late:0,early:0},
 ]);
});

it('shows the policy rules and lets an HR administrator change the numbers',async()=>{
 const calls:{url:string;body?:string}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  calls.push({url,body:init?.body as string});
  if(init?.method==='POST')return Response.json({policy:JSON.parse(String(init.body)).policy,version:1,updatedBy:'hr.admin',updatedAt:'2026-11-20T05:00:00Z'});
  return Response.json({policy,version:0,updatedBy:'',updatedAt:null,canEdit:true});
 }));
 render(<AttendancePolicySettings grant={'a'.repeat(43)}/>);
 expect(await screen.findByText(/Under 4 hrs = Absent · 4 hrs to under 7 hrs = Half duty · 7 hrs or more = Full duty/)).toBeTruthy();
 expect(screen.getByText(/08:15 is on time and 08:16 is late/)).toBeTruthy();
 expect(screen.getByText(/Drivers are not exempt/)).toBeTruthy();
 const save=screen.getByRole('button',{name:'Save policy'});
 expect(save).toBeDisabled();
 fireEvent.change(screen.getByLabelText(/^Late come grace after shift start/),{target:{value:'10'}});
 expect(screen.getByText(/08:10 is on time and 08:11 is late/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Exempt roles (comma separated)'),{target:{value:'CMD, Driver'}});
 expect(screen.getByRole('alert')).toHaveTextContent('Drivers are not exempt');
 expect(save).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Exempt roles (comma separated)'),{target:{value:'CMD, Director, VP, CFO, CA'}});
 fireEvent.click(save);
 expect(await screen.findByText(/Attendance policy saved/)).toBeTruthy();
 const posted=calls.find(c=>c.body);
 expect(JSON.parse(posted!.body!)).toEqual({version:0,policy:{...policy,graceMinutes:10}});
});

it('keeps the policy read-only for site-restricted users',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({policy,version:2,updatedBy:'hr.admin',updatedAt:null,canEdit:false})));
 render(<AttendancePolicySettings grant={'a'.repeat(43)}/>);
 expect(await screen.findByText(/Only an HR administrator without a site restriction/)).toBeTruthy();
 expect(screen.getByLabelText(/^Lunch break excluded from working hours/)).toBeDisabled();
 expect(screen.queryByRole('button',{name:'Save policy'})).toBeNull();
});

const register={from:'2026-11-02',to:'2026-11-02',policy,rows:[{id:'e1',code:'C001',name:'Ravi Kumar',siteId:'s1',site:'Nagpur',siteType:'Office',shift:'General',designation:'Accountant',exempt:false,shiftStart:'08:00',shiftEnd:'17:00',
 days:[{date:'2026-11-02',status:'HD',note:'',in:'08:16',out:'14:00',workedMinutes:284,late:true,early:true,missPunch:false,gatePassMinutes:135,gatePassDeduction:225,exempt:false}],
 summary:{full:0,half:1,absent:0,missPunch:0,late:1,early:1,lateEarly:2,halfDutyCuts:0,duties:0.5,gatePassDeduction:225,H:0,L:0,OD:0,WO:0,IN:0}}]};

it('shows the daily register and gate pass deductions from the server day calculation',async()=>{
 const fetch=vi.fn(async(url:string)=>{const q=new URL(url,'https://x').searchParams;return Response.json({...register,from:q.get('from'),to:q.get('to'),rows:register.rows.map(r=>({...r,days:r.days.map(d=>({...d,date:q.get('from')}))}))});});
 vi.stubGlobal('fetch',fetch);
 const {unmount}=render(<AttendanceRegister grant={'a'.repeat(43)} mode="week-day"/>);
 const table=await screen.findByRole('table');
 await waitFor(()=>expect(within(table).getByText('Ravi Kumar')).toBeTruthy());
 expect(within(table).getByText('Half duty')).toBeTruthy();
 expect(within(table).getByRole('cell',{name:'Late'})).toBeTruthy();
 expect(within(table).getByText('4:44')).toBeTruthy();
 unmount();
 render(<AttendanceRegister grant={'a'.repeat(43)} mode="gate"/>);
 const gate=await screen.findByRole('table');
 await waitFor(()=>expect(within(gate).getByText('₹225')).toBeTruthy());
 expect(within(gate).getByText('2:15')).toBeTruthy();
 expect(String((fetch.mock.calls.at(-1) as unknown[]|undefined)?.[0])).toMatch(/attendance\/register\?from=\d{4}-\d{2}-01&to=/);
});

it('fully removes attendance regularization and its tabs',()=>{
 expect(attendanceSidebarViews).toEqual(['Trip card and logbook','Biometric Attendance','Shift roster']);
 expect(attendanceSidebarView('Late come / early going')).toBe('Trip card and logbook');
 expect(attendanceSidebarView('Shift roster')).toBe('Shift roster');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));
 render(<AttendanceManagement grant={'a'.repeat(43)} view="Late come / early going"/>);
 expect(screen.queryByRole('tablist',{name:'Attendance regularization'})).toBeNull();
 expect(screen.queryByText(/Attendance regularization/)).toBeNull();
});

it('keeps only the trip-card shift roster after biometric removal',()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('lookups')?[{kind:'sites',id:'s1',name:'Majri OC'}]:url.includes('policy')?{policy,version:0,canEdit:false}:{rows:[]})));
 render(<AttendanceManagement grant={'a'.repeat(43)} view="Shift roster"/>);
 expect(screen.getByRole('heading',{name:'Shift roster'})).toBeTruthy();
 expect(screen.queryByRole('tablist',{name:'Roster'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Other Staff Biometric'})).toBeNull();
});

it('shows no regularization tabs on other attendance screens',()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));
 render(<AttendanceManagement grant={'a'.repeat(43)} view="Shift roster"/>);
 expect(screen.queryByRole('tablist',{name:'Attendance regularization'})).toBeNull();
});

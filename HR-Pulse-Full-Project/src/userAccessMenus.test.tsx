import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {STARTING_ROLES,effective,keyOf} from '../server/user-access-catalog.mjs';

/* User Access (owner, 18 Dec 2026): a login whose access is set sees only its own menus and sub menus in the side menu;
   a login not set sees what it saw before. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});
const every=['Dashboard','Employee Master','Leave / OD / Gatepass','Attendance Management','Payroll Management','Master Configuration','Approval Management','Approval Master','Reports & MIS','Administration & Settings','Calendar'];
function open(profile:object){
 window.location.hash=encodeURIComponent('Employee Master');
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(input:RequestInfo|URL)=>new Response(JSON.stringify(String(input).includes('/config')?{profile,modules:{}}:{rows:[],total:0,pageSize:50})));
 render(<App/>);
}
const titles=async()=>{const sidebar=within(await screen.findByRole('navigation',{},{timeout:8000}));return sidebar.getAllByRole('button').map(button=>button.title).filter(Boolean);};
it('a Site HR role: no payroll pages but Loan and Advances, no setup, no Corporate / HO; a view-only page says so',async()=>{/* the whole app starts here: slow when other test files run beside it */
 const cells=effective(STARTING_ROLES.find(r=>r.name==='Site HR')!.access,{[keyOf('Employee Master','Employee Management')]:{lv:1}});
 open({name:'Site HR',actor:'sitehr',permissions:{application:'HR',hrDesktopAccess:every},userAccess:{role:'Site HR',cells}});
 const names=await titles();
 expect(names).toContain('Employee Management');
 expect(names).toContain('Payroll Management');
 expect(names).not.toContain('Master Configuration');
 expect(names).not.toContain('Other Masters');
 expect(names).not.toContain('Approval Hierarchy');
 expect(names).not.toContain('Administration & Settings');
 expect(names).not.toContain('User Access');
 const sidebar=within(screen.getByRole('navigation'));
 expect(sidebar.queryByRole('button',{name:'Corporate / HO'})).toBeNull();
 expect(sidebar.getByRole('button',{name:'OB / COAL'})).toBeTruthy();
 expect(await screen.findByText(/View only: you can see this page but not change it/)).toBeTruthy();
});
it('a login not set sees its menus as before; a manager has User Access right under Task Management',async()=>{
 open({name:'Head',actor:'head',userAccessAdmin:true,permissions:{application:'HR',hrDesktopAccess:every.filter(name=>name!=='Administration & Settings')}});
 const names=await titles();
 expect(names).toContain('Master Configuration');
 expect(names).toContain('Payroll Management');
 /* Owner, 18 Dec 2026: "also add user access at down of Task Management". */
 expect(names.slice(0,3)).toEqual(['HR Analytics','Task Management','User Access']);
 expect(names).not.toContain('Administration & Settings');
 expect(screen.queryByText(/View only/)).toBeNull();
 fireEvent.click(within(screen.getByRole('navigation')).getByTitle('User Access'));
 expect(await screen.findByRole('heading',{name:'User Access'},{timeout:8000})).toBeTruthy();
});

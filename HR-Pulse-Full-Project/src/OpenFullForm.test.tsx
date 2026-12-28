import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 28 Dec 2026, on the approvals pop-up: "when i am clicking on open full form it is unable to open and it is
   throwing back". The button went to a page only a PM login has in its menu, so the workspace sent every other login to
   its first menu. It now opens Employee Master › Employee Management › Employee Verify with that employee's review form. */
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});
const menus=['Dashboard','Employee Master','Attendance Management','Master Configuration','Approval Master','Approval Management'];
const hr={name:'Vinod Pinjarkar',actor:'vinodpinjarkar',assignedRole:'Regional HR',permissions:{application:'HR',adminLevel:'Site',site:'NCL-JAYANT',hrDesktopAccess:menus}};
const steps=[{stage:1,label:'Project Manager',approvers:['pm']},{stage:2,label:'Office HR — either one',approvers:['ohr']},{stage:2,label:'HR Manager — either one',approvers:['vinodpinjarkar']}];
const row={id:'a1',code:'CMLL23091',name:'Sheshman',kind:'employees',state:'PENDING',stage:2,version:3,approvers:['vinodpinjarkar'],requested_by:'sitehr',approval_steps:steps,history:[],created_at:new Date().toISOString(),
 data:{siteId:'NCL-JAYANT · Jayant OB',officeData:{'Full Name *':'Sheshman','Department *':'Production','Designation *':'BLASTING HELPER'}}};

it('an HR login opens the full form from the pop-up and is not thrown back',async()=>{
 window.location.hash='Dashboard';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile:hr}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/config')||url.endsWith('validate')?{profile:hr,modules:{}}:/\/approvals(\/employees)?(\?|$)/.test(url)?[row]:url.includes('trial-scope')?{admin:false,sites:[]}:url.includes('trial-awaiting')?{rows:[]}:{}));
 render(<App/>);
 fireEvent.click(await screen.findByRole('button',{name:'View Sheshman'},{timeout:5000}));
 fireEvent.click(screen.getByRole('button',{name:'Open full form'}));
 expect(await screen.findByRole('heading',{name:'CMLL23091 · Sheshman'},{timeout:5000})).toBeTruthy();
 expect(screen.getByRole('form',{name:'Editable joining review form'})).toBeTruthy();
 expect(decodeURIComponent(window.location.hash.slice(1))).toBe('Employee Master');
 expect(screen.getByRole('heading',{name:'Employee Verify'})).toBeTruthy();
 // It stays there: nothing sends the login back to its first menu.
 await new Promise(done=>setTimeout(done,50));
 await waitFor(()=>expect(decodeURIComponent(window.location.hash.slice(1))).toBe('Employee Master'));
});

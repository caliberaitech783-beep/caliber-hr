import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 12 Dec 2026: the side menu was rebuilt (Sidebar.tsx). The menus sit under group names, Hide sidebar and
   Auto-hide are two small buttons beside the logo, a hidden menu is a strip of icons with a Show sidebar button, and
   with Auto-hide on the menu leaves again when the pointer leaves it. */
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});
const menus=['Dashboard','Employee Master','Attendance Management','Payroll Management','Calendar','Approval Master','Master Configuration','Reports & MIS'];
const profile={name:'Office HR',username:'office.hr',actor:'officehr',assignedRole:'HR Executive',permissions:{application:'HR',adminLevel:'Corporate',site:'',hrDesktopAccess:menus}};

it('sorts the side menu under group names and hides, shows and auto-hides it',async()=>{
 window.location.hash='Employee%20Master';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(String(url).endsWith('/config')||String(url).endsWith('validate')?{profile,modules:{}}:String(url).includes('approvals')?[]:{roles:[]}));
 render(<App/>);
 const nav=await screen.findByRole('navigation',{},{timeout:5000});
 const app=document.querySelector('.app')!;
 // Group names, in order, each once; HR Analytics (the Dashboard) has none above it.
 expect([...nav.querySelectorAll('.nav-section')].map(label=>label.textContent)).toEqual(['People','Time and pay','Approvals','Setup','Reports']);
 expect(nav.firstElementChild).toHaveClass('nav-entry');
 expect([...nav.querySelectorAll('button.nav-main')].map(button=>button.getAttribute('title'))).toEqual(['HR Analytics','Task Management','Employee Management','Attendance Management','Payroll Management','Calendar','Approval Hierarchy','Telegram Hierarchy','Master Configuration','Other Masters','Reports & MIS']);
 // The open menu is marked, and its sub menu is one list with the two employee groups side by side on top.
 expect(within(nav).getByRole('button',{name:'Employee Management'})).toHaveClass('active');
 const submenu=within(nav).getByLabelText('Employee Management submenus');
 expect([...submenu.querySelector('.side-seg')!.children].map(button=>button.textContent)).toEqual(['Corporate / HO','OB / COAL']);
 // Searching hides the group names of menus that do not match.
 fireEvent.change(screen.getByLabelText('Smart search navigation'),{target:{value:'calendar'}});
 expect([...nav.querySelectorAll('.nav-section')].map(label=>label.textContent)).toEqual(['Time and pay']);
 fireEvent.change(screen.getByLabelText('Smart search navigation'),{target:{value:''}});
 // Hide sidebar leaves a strip of icons with a Show sidebar button.
 fireEvent.click(screen.getByRole('button',{name:'Hide sidebar'}));
 expect(app).toHaveClass('collapsed');
 fireEvent.click(screen.getByRole('button',{name:'Show sidebar'}));
 expect(app).not.toHaveClass('collapsed');
 // Auto-hide: the menu goes away, comes back from the left edge, and leaves when the pointer leaves it.
 const sidebar=screen.getByRole('complementary');
 fireEvent.mouseLeave(sidebar);
 expect(app).not.toHaveClass('collapsed');
 fireEvent.click(screen.getByRole('switch',{name:'Auto-hide Off'}));
 expect(screen.getByRole('switch',{name:'Auto-hide On'})).toHaveAttribute('aria-checked','true');
 expect(app).toHaveClass('auto-hide','collapsed');
 fireEvent.mouseEnter(screen.getByRole('button',{name:'Open side menu'}));
 expect(app).not.toHaveClass('collapsed');
 fireEvent.mouseLeave(sidebar);
 expect(app).toHaveClass('collapsed');
},20000);

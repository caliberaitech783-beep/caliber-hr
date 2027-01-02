import {fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 23 Nov 2026: with the side menu open, Sign out sat on top of the clock and date in the top bar.
   The bar now measures its own width and gives way in a set order (styles.css, "Top bar"), so nothing overlaps
   with the menu open, closed or on auto-hide. Only a browser can measure the layout itself; this check keeps the
   row the stylesheet depends on: without `header-row` the bar cannot restyle itself from its own width. */
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});
const menus=['Dashboard','Employee Master','Attendance Management'];
const profile={name:'Majri HR',username:'majri.hr',actor:'majrihr',assignedRole:'HR Executive',permissions:{application:'HR',adminLevel:'Site',site:'WCL-MAJRI',hrDesktopAccess:menus}};

it('keeps the top bar in one measured row: page name and Sign out, clock, then the buttons',async()=>{
 window.location.hash='Attendance%20Management';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/trial-joining-pending')?{rows:[{formNo:'TF-1',name:'Sample',site:'Majri OB'}]}:url.endsWith('/config')||url.endsWith('validate')?{profile,modules:{}}:url.includes('approvals')||url.includes('trial-scope')?[]:{roles:[]}));
 render(<App/>);
 await screen.findByRole('navigation',{},{timeout:5000});
 const row=document.querySelector('.workspace-header>.header-row');
 expect(row).toBeTruthy();
 expect([...row!.children].map(child=>child.className)).toEqual(['header-left','header-clock','header-utilities']);
 fireEvent.click(await screen.findByRole('button',{name:'Later'}));
 const reminder=screen.getByRole('button',{name:'1 trial joining to complete'});
 expect(reminder.parentElement).toBe(row!.querySelector('.header-utilities'));
 expect(reminder.nextElementSibling?.getAttribute('aria-label')).toBe('Notifications');
 const left=row!.querySelector('.header-left')!;
 // Owner, 5 Dec 2026: no Hide menu and no Show menu button in the top bar, with the side menu open or closed.
 expect([...left.children].map(child=>child.className)).toEqual(['header-back','header-breadcrumbs','header-dashboard','header-account']);
 expect(document.querySelector('.menu-edge')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Hide sidebar'}));
 expect(left.querySelector('.header-menu')).toBeNull();
 expect(screen.queryByText(/^(Hide|Show) menu$/)).toBeNull();
 // A menu hidden completely (auto-hide, a phone) comes back from the left edge of the screen; nothing is drawn there (no grip).
 expect(document.querySelector('.app')!.className).toContain('collapsed');
 fireEvent.click(screen.getByRole('button',{name:'Open side menu'}));
 expect(document.querySelector('.app')!.className).not.toContain('collapsed');
 expect(document.querySelector('.menu-edge')).toBeNull();
 // Icon-only states still say what the button does, and a shortened page name shows in full on hover.
 expect(left.querySelector('.header-signout')!.getAttribute('title')).toBe('Sign out');
 expect(left.querySelector('.header-account small')!.textContent).toBe('majri.hr');
 const name=left.querySelector('.header-breadcrumbs strong')!;
 expect(name.textContent).toBeTruthy();
 expect(name.getAttribute('title')).toBe(name.textContent);
});

/* Owner, 23 Dec 2026: "On the left side of sign out, give the option to click dashboard. Whenever at any position we
   click dashboard, it should bring us to the dashboard." */
const open=async(access:string[],hash:string)=>{
 const login={...profile,permissions:{...profile.permissions,hrDesktopAccess:access}};
 window.location.hash=hash;
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile:login}));
 vi.stubGlobal('scrollTo',vi.fn());
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/config')||url.endsWith('validate')?{profile:login,modules:{}}:url.includes('approvals')||url.includes('trial-scope')?[]:{roles:[]}));
 render(<App/>);
 await screen.findByRole('navigation',{},{timeout:5000});
};
it('opens the dashboard from another page with the Dashboard button left of Sign out',async()=>{
 await open(menus,'Attendance%20Management');
 expect(document.querySelector('.content')!.className).not.toContain('dashboard-page');
 const button=document.querySelector<HTMLButtonElement>('.header-dashboard')!;
 expect(button.nextElementSibling!.querySelector('.header-signout')).toBeTruthy();
 fireEvent.click(button);
 expect(window.location.hash).toBe('#Dashboard');
 expect(document.querySelector('.content')!.className).toContain('dashboard-page');
});
it('shows no Dashboard button to a login without the dashboard',async()=>{
 await open(['Employee Master'],'Employee%20Master');
 expect(document.querySelector('.header-signout')).toBeTruthy();
 expect(document.querySelector('.header-dashboard')).toBeNull();
});

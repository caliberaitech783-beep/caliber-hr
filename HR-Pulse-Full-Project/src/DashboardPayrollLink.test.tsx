import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 3 Dec 2026: "show how many users are working on which site" (Working now, kept). Owner, 14 Dec 2026, "Build
   as shown" and "i want in HR not in pulse II": the Dashboard is HR Pulse's own ten tabs, opening on Overview (owner, 15 Dec 2026: merged with HR Analytics as one page of eleven tabs, named HR Analytics); the big
   Payroll Dashboard view and its frame of 3 Dec 2026 are gone from this page (the framed page stays under Payroll
   Management). The people below are made up. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});

type Reply=Record<string,unknown>|null;
function open(hrDesktopAccess:string[],working:Reply=null){
 const profile={name:'HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess}};
 window.location.hash='Dashboard';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(input:RequestInfo|URL)=>String(input).includes('/api/working-now')
  ?(working?Response.json(working):Response.json({error:'Unable to complete the request'},{status:400}))
  :String(input).includes('/api/dashboard')?Response.json({tab:'overview',asOf:'14-12-2026 10:00',month:'2026-12',months:[{key:'2026-12',label:'Dec 2026'}],sites:[],sections:[{type:'tiles',items:[{label:'Active employees',value:12}]}]})
  :Response.json({profile,modules:{}}));
 render(<App/>);
}

it('the Dashboard opens on Overview, HR Pulse\'s own page, with a Payroll tab for a login that has Payroll Management',async()=>{
 open(['Dashboard','Payroll Management']);
 const views=await screen.findByRole('group',{name:'HR Analytics views'},{timeout:60000});
 expect(within(views).getAllByRole('button').map(button=>button.textContent)).toEqual(['Overview','People & workforce','Attrition & retention','Attendance','Leave & OD','Payroll & cost','Approvals','Documents & data health','Hiring & training','Mess & assets']);
 expect(within(views).getByRole('button',{name:'Overview'})).toHaveAttribute('aria-pressed','true');
 expect(await screen.findByText('Active employees')).toBeTruthy();
 /* The Payroll tab is drawn by HR Pulse: no frame of Pulse-II on the Dashboard. */
 fireEvent.click(within(views).getByRole('button',{name:'Payroll & cost'}));
 expect(within(views).getByRole('button',{name:'Payroll & cost'})).toHaveAttribute('aria-pressed','true');
 expect(document.querySelector('iframe')).toBeNull();
 expect(decodeURIComponent(window.location.hash)).toBe('#Dashboard');
});

it('the sidebar lists the same tabs under Dashboard and opens the one clicked',async()=>{
 open(['Dashboard','Payroll Management']);
 await screen.findByRole('group',{name:'HR Analytics views'},{timeout:60000});
 const submenu=within(within(screen.getByRole('complementary')).getByLabelText('HR Analytics submenus')).getAllByRole('button');
 expect(submenu.map(button=>button.textContent)).toEqual(['Overview','People & workforce','Attrition & retention','Attendance','Leave & OD','Payroll & cost','Approvals','Documents & data health','Hiring & training','Mess & assets']);
 expect(submenu[0]).toHaveAttribute('aria-pressed','true');
 fireEvent.click(submenu[7]);
 expect(within(screen.getByRole('group',{name:'HR Analytics views'})).getByRole('button',{name:'Documents & data health'})).toHaveAttribute('aria-pressed','true');
});

it('a login without Payroll Management has no Payroll tab, and only a login at Admin level is offered System',async()=>{
 open(['Dashboard','Employee Master']);
 const views=await screen.findByRole('group',{name:'HR Analytics views'},{timeout:60000});
 expect(within(views).getByRole('button',{name:'Overview'})).toHaveAttribute('aria-pressed','true');
 expect(within(views).queryByRole('button',{name:'Payroll & cost'})).toBeNull();
 expect(within(views).queryByRole('button',{name:'System'})).toBeNull();
});

const WORKING={asOf:'2026-12-03T04:00:00.000Z',withinMinutes:3,pulseII:true,total:4,everySite:true,groups:[
 {key:'site:WCL-MAJRI',site:'Majri OB',kind:'site',count:2,logins:[
  {name:'Majri HR',login:'majri.hr',software:['HR Pulse','Pulse-II'],seenAt:'2026-12-03T04:00:00.000Z'},
  {name:'Majri Operator',login:'majri.operator',software:['Pulse-II'],seenAt:'2026-12-03T03:59:00.000Z'}]},
 {key:'several',site:'More than one site',kind:'several',count:1,logins:[{name:'Region HR',login:'region.hr',software:['HR Pulse'],seenAt:null,sites:['Majri OB','Sasti OB']}]},
 {key:'all',site:'All sites',kind:'all',count:1,logins:[{name:'Sample Director',login:'sample.director',software:['HR Pulse'],seenAt:'2026-12-03T04:00:00.000Z'}]},
]};

it('Working now shows how many logins are signed in at which site, and the names on a click',async()=>{
 open(['Dashboard','Payroll Management'],WORKING);
 const strip=within(await screen.findByRole('region',{name:'Working now'},{timeout:60000}));
 expect(strip.getByText('4')).toBeTruthy();
 expect(strip.getAllByRole('button').map(button=>button.textContent)).toEqual(['Majri OB2','More than one site1','All sites1']);
 expect(strip.queryByRole('table')).toBeNull();
 expect(strip.queryByText(/not counted just now/)).toBeNull();
 fireEvent.click(strip.getByRole('button',{name:/Majri OB/}));
 const rows=within(strip.getByRole('table')).getAllByRole('row').map(row=>[...row.querySelectorAll('th,td')].map(cell=>cell.textContent));
 expect(rows).toEqual([['Majri OB (2)','Login','Software','Last seen'],['Majri HR','majri.hr','HR Pulse + Pulse-II','09:30'],['Majri Operator','majri.operator','Pulse-II','09:29']]);
 /* A login of several sites names them. */
 fireEvent.click(strip.getByRole('button',{name:/More than one site/}));
 expect(within(strip.getByRole('table')).getByText('Majri OB, Sasti OB')).toBeTruthy();
 /* A second click closes the names. */
 fireEvent.click(strip.getByRole('button',{name:/More than one site/}));
 expect(strip.queryByRole('table')).toBeNull();
});

it('Working now says so when Pulse-II is not counted or the login sees its own sites only',async()=>{
 open(['Dashboard','Employee Master'],{...WORKING,pulseII:false,everySite:false});
 const strip=within(await screen.findByRole('region',{name:'Working now'},{timeout:60000}));
 expect(strip.getByText(/Pulse-II's logins are not counted just now: HR Pulse only\./)).toBeTruthy();
 expect(strip.getByText(/You see your own sites\./)).toBeTruthy();
});

it('the Dashboard stands when Working now cannot be read',async()=>{
 open(['Dashboard','Employee Master']);
 expect(await screen.findByText(/Working now: the count could not be read/,{},{timeout:60000})).toBeTruthy();
 expect(within(screen.getByRole('group',{name:'HR Analytics views'})).getByRole('button',{name:'Overview'})).toHaveAttribute('aria-pressed','true');
 expect(screen.queryByRole('region',{name:'Working now'})).toBeNull();
});

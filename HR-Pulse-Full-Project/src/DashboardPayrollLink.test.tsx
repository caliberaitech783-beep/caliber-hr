import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 3 Dec 2026, on the HR Dashboard: "give this link on hr dashbaoord also" (the Payroll Dashboard, which was
   only under Payroll Management). The same day, with a picture of that button: "make this double size big and bold
   and open dashboard on this default and also show how many users are working on which site". The people below are
   made up. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});

type Reply=Record<string,unknown>|null;
function open(hrDesktopAccess:string[],working:Reply=null){
 const profile={name:'HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess}};
 window.location.hash='Dashboard';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(input:RequestInfo|URL)=>String(input).includes('/api/working-now')
  ?(working?Response.json(working):Response.json({error:'Unable to complete the request'},{status:400}))
  :String(input).includes('/api/summary')?Response.json({counts:[],sites:[]})
  :Response.json({profile,modules:{}}));
 render(<App/>);
}

it('the Dashboard opens on the Payroll Dashboard for a login that has Payroll Management',async()=>{
 const opened=vi.spyOn(window,'open').mockReturnValue(null);
 open(['Dashboard','Payroll Management']);
 const views=await screen.findByRole('group',{name:'Dashboard views'},{timeout:60000});
 const buttons=within(views).getAllByRole('button');
 /* The first view, the big one, and the one on screen. */
 expect(buttons[0]).toHaveTextContent('Payroll Dashboard');
 expect(buttons[0]).toHaveClass('dashboard-payroll-link','selected');
 expect(buttons[0]).toHaveAttribute('aria-pressed','true');
 expect(within(views).getByRole('button',{name:'HR Dashboard'})).toHaveAttribute('aria-pressed','false');
 /* The same Pulse-II page as Payroll Management › Payroll Dashboard, in the same frame, without leaving the Dashboard. */
 expect(decodeURIComponent(window.location.hash)).toBe('#Dashboard');
 expect(screen.getByRole('heading',{name:'Payroll Dashboard',level:2})).toBeTruthy();
 expect(screen.getByTitle('Payroll Dashboard')).toHaveAttribute('src','https://pulse-ll.cmll.in/?page=payroll-dashboard');
 expect(opened).not.toHaveBeenCalled();
 /* The other views stay one click away, and the big button brings the Payroll Dashboard back. */
 fireEvent.click(within(views).getByRole('button',{name:'Employee Summary'}));
 expect(screen.queryByTitle('Payroll Dashboard')).toBeNull();
 expect(buttons[0]).toHaveAttribute('aria-pressed','false');
 fireEvent.click(buttons[0]);
 expect(screen.getByTitle('Payroll Dashboard')).toBeTruthy();
 expect(decodeURIComponent(window.location.hash)).toBe('#Dashboard');
});

it('the sidebar lists the Payroll Dashboard first under Dashboard, and Payroll Management keeps its own entry',async()=>{
 open(['Dashboard','Payroll Management']);
 await screen.findByRole('group',{name:'Dashboard views'},{timeout:60000});
 /* The Dashboard's sub menu is open in the sidebar when HR Pulse opens on the Dashboard. */
 const submenu=within(within(screen.getByRole('complementary')).getByLabelText('Dashboard submenus')).getAllByRole('button');
 expect(submenu.map(button=>button.textContent)).toEqual(['Payroll Dashboard','Management Dashboard','HR Dashboard','Department-Wise Dashboard','Employee Summary','Pending Approvals','Alerts & Notifications']);
 expect(submenu[0]).toHaveAttribute('aria-pressed','true');
 fireEvent.click(submenu[2]);
 expect(within(screen.getByRole('group',{name:'Dashboard views'})).getByRole('button',{name:'HR Dashboard'})).toHaveAttribute('aria-pressed','true');
 expect(screen.queryByTitle('Payroll Dashboard')).toBeNull();
});

it('a login without Payroll Management opens on HR Dashboard and has no Payroll Dashboard view',async()=>{
 open(['Dashboard','Employee Master']);
 const views=await screen.findByRole('group',{name:'Dashboard views'},{timeout:60000});
 expect(within(views).getByRole('button',{name:'HR Dashboard'})).toHaveAttribute('aria-pressed','true');
 expect(within(views).queryByRole('button',{name:'Payroll Dashboard'})).toBeNull();
 expect(screen.queryByTitle('Payroll Dashboard')).toBeNull();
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
 expect(within(screen.getByRole('group',{name:'Dashboard views'})).getByRole('button',{name:'HR Dashboard'})).toHaveAttribute('aria-pressed','true');
 expect(screen.queryByRole('region',{name:'Working now'})).toBeNull();
});

import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';

/* Owner, 3 Dec 2026, on the HR Dashboard: "give this link on hr dashbaoord also" (the Payroll Dashboard, which was
   only under Payroll Management). */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.location.hash='';});

function open(hrDesktopAccess:string[]){
 const profile={name:'HR user',actor:'test',permissions:{application:'HR',hrDesktopAccess}};
 window.location.hash='Dashboard';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async()=>Response.json({profile,modules:{}}));
 render(<App/>);
}

it('the Dashboard has a Payroll Dashboard link that opens the same page as the Payroll Management entry',async()=>{
 const opened=vi.spyOn(window,'open').mockReturnValue(null);
 open(['Dashboard','Payroll Management']);
 const views=await screen.findByRole('group',{name:'Dashboard views'},{timeout:60000});
 const link=within(views).getByRole('button',{name:'Payroll Dashboard'});
 /* It is a way to another page, not a view of this one: it is never shown as the pressed view. */
 expect(link).not.toHaveAttribute('aria-pressed');
 fireEvent.click(link);
 expect(decodeURIComponent(window.location.hash)).toBe('#Payroll Management');
 expect(screen.getByRole('heading',{name:'Payroll Dashboard',level:2})).toBeTruthy();
 expect(screen.getByTitle('Payroll Dashboard')).toHaveAttribute('src','https://pulse-ll.cmll.in/?page=payroll-dashboard');
 expect(within(screen.getByRole('complementary')).getByRole('button',{name:'Payroll Dashboard'})).toHaveAttribute('aria-pressed','true');
 expect(opened).not.toHaveBeenCalled();
});

it('a login without Payroll Management gets no Payroll Dashboard link on the Dashboard',async()=>{
 open(['Dashboard','Employee Master']);
 const views=await screen.findByRole('group',{name:'Dashboard views'},{timeout:60000});
 expect(within(views).getByRole('button',{name:'HR Dashboard'})).toBeTruthy();
 expect(within(views).queryByRole('button',{name:'Payroll Dashboard'})).toBeNull();
});

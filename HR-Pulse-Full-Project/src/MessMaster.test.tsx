import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import MessMaster from './MessMaster';
import App from './App';
import {DEFAULT_MESS_SITES} from './salaryCalc';

const original=JSON.parse(JSON.stringify(DEFAULT_MESS_SITES));
afterEach(()=>{DEFAULT_MESS_SITES.splice(0,DEFAULT_MESS_SITES.length,...JSON.parse(JSON.stringify(original)));vi.unstubAllGlobals();sessionStorage.clear();window.location.hash='';});

const siteTable=()=>within(screen.getByRole('heading',{name:'Site-wise mess deduction master'}).closest('.shift-card') as HTMLElement).getByRole('table');

it('shows the site-wise mess deduction master with every site, rule and the mess plans',()=>{
 render(<MessMaster/>);
 expect(screen.getByRole('heading',{name:'Mess Master'})).toBeVisible();
 const table=siteTable();
 expect(within(table).getAllByRole('columnheader').map(cell=>cell.textContent?.replace(/[↕↑↓▲▼]/g,'').trim()))
  .toEqual(['Site','Company','Category','Duty / rate type','Deduction','Food','Remark']);
 // 4 mess-plan sites + 2 offices + Majri, Dhoptala, Gauri Pauni (3 rules each) + Sasti (5 rules) = 20 lines, as in the owner's sheet.
 expect(within(table).getAllByRole('row')).toHaveLength(21);
 const text=table.textContent||'';
 expect(text).toContain('Mess plan – worker chooses: ₹113 per day, ₹150 per day, ₹500 per month (fixed)');
 expect(text).toContain('₹102.5 per day');
 expect(text).toContain('CMPL SCR JV');
 expect(within(table).getAllByText('₹205 per day')).toHaveLength(4);
 expect(text).toContain('Fixed Rate (12 hrs duty) – special approval');
 const plans=screen.getByRole('table',{name:'Mess plans'});
 expect(within(plans).getAllByRole('row')).toHaveLength(5);
 expect(plans.textContent).toContain('No mess – food not taken');
 expect(screen.getByText(/Director approves/)).toBeVisible();
});

it('reads the live master, so a Director-approved salary scheme change shows here', ()=>{
 DEFAULT_MESS_SITES.find(site=>site.site==='Majri OB')!.rules[0].rate=215;
 render(<MessMaster/>);
 expect(within(siteTable()).getByText('₹215 per day')).toBeVisible();
});

it('opens from Master Configuration as Mess Master',async()=>{
 const profile={name:'HR administrator',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Master Configuration']}};
 window.location.hash='Master%20Configuration';
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('/config')?{profile,modules:{}}:url.endsWith('/lookups')?[]:{rows:[],total:0})));
 render(<App/>);
 const configuration=await screen.findByRole('region',{name:'Master Configuration'});
 const tab=within(configuration).getByRole('button',{name:'Mess Master'});
 fireEvent.click(tab);
 expect(tab).toHaveAttribute('aria-pressed','true');
 expect(await within(configuration).findByRole('heading',{name:'Mess Master'})).toBeVisible();
});

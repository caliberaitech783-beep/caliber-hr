import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import PayrollDashboardPage from './PayrollDashboardPage';
import {sampleAnswer} from './sampleAnswers';

const PREFIX='/api/pulse-payroll';
let asked:string[]=[],refuse=false;
beforeEach(()=>{
 asked=[];refuse=false;
 vi.stubGlobal('fetch',vi.fn(async(url:string,options:RequestInit={})=>{
  const at=new URL(url,'http://hr.test');
  expect((options.headers as Record<string,string>).Authorization).toBe('Bearer grant');
  expect(options.method||'GET').toBe('GET');
  expect(at.pathname.startsWith(PREFIX+'/')).toBe(true);
  asked.push(at.pathname.slice(PREFIX.length)+at.search);
  if(refuse)return Response.json({error:'Open Pulse-II once and sign in, then come back and press Refresh.'},{status:403});
  return Response.json(sampleAnswer(at.pathname.slice(PREFIX.length),at.searchParams));
 }));
});
afterEach(()=>vi.unstubAllGlobals());
const open=(canOpen=true)=>{const onOpenPage=vi.fn();render(<PayrollDashboardPage grant="grant" canOpen={()=>canOpen} onOpenPage={onOpenPage}/>);return onOpenPage;};
const tab=(name:RegExp)=>fireEvent.click(screen.getByRole('tab',{name}));

it('is HR Pulse\'s own page: the four Sr Nos, no frame, and only the one on screen is read',async()=>{
 const view=render(<PayrollDashboardPage grant="grant" canOpen={()=>true} onOpenPage={()=>{}}/>);
 expect(screen.getByRole('heading',{name:'Payroll Dashboard',level:1})).toBeTruthy();
 expect(screen.getAllByRole('tab').map(one=>one.textContent)).toEqual(['Sr 1Salary status, site-wise','Sr 2Salary Tracker','Sr 3Exceptions, site-wise','Sr 4Trip card OT vs Final Roster']);
 expect(view.container.querySelector('iframe')).toBeNull();
 expect(view.container.querySelector('nav')).toBeNull();
 await screen.findByRole('button',{name:'Open the roster of Majri OC'});
 expect(asked.every(one=>one.startsWith('/payroll-dashboard/status?month='))).toBe(true);
 tab(/Salary Tracker/);
 await screen.findByText('Dhoptala OC (2nd)',{selector:'#pd-sr-2 *'});
 tab(/Exceptions/);
 await screen.findByText('Days reopened');
 tab(/Trip card OT/);
 await screen.findByRole('option',{name:'All my sites (6)'});
 expect(asked.map(one=>one.split('?')[0])).toEqual(expect.arrayContaining(['/salary/tracker','/payroll-dashboard/exceptions','/payroll-dashboard/ot-difference/sites']));
});

it('a figure inside a line opens its own list, and the line itself opens the days',async()=>{
 open();
 fireEvent.click(await screen.findByRole('button',{name:'Open the people not on the salary master of Majri OC'}));
 await screen.findByText('TEST DRIVER ONE');
 expect(asked.filter(one=>one.startsWith('/payroll-dashboard/site')).map(one=>new URLSearchParams(one.split('?')[1]).get('list'))).toEqual(['not-on-master']);
 fireEvent.click(screen.getByText('Sasti OC'));
 await screen.findByText(/Days of Sasti OC/);
 fireEvent.keyDown(screen.getByText('Majri OC').closest('tr')!,{key:'Enter'});
 await screen.findByText(/Days of Majri OC/);
});

it('Open of the tracker goes to HR Pulse\'s own page where it has one, and to Pulse-II for the rest',async()=>{
 const onOpenPage=open();
 tab(/Salary Tracker/);
 fireEvent.click(await screen.findByText('Sasti OC',{selector:'#pd-sr-2 td *'}));
 const step=(await screen.findByText(/Where it stands/)).closest('section')!;
 const links=within(step).getAllByRole('link',{name:'Open'});
 expect(links[0]).toHaveAttribute('href','https://pulse-ll.cmll.in/?page=attendance-approval');
 expect(links[0]).toHaveAttribute('target','_blank');
 expect(fireEvent.click(links[0])).toBe(true);
 expect(onOpenPage).not.toHaveBeenCalled();
 expect(fireEvent.click(links[1])).toBe(false);
 expect(onOpenPage).toHaveBeenLastCalledWith('Final Attendance Roster');
 fireEvent.click(links[4]);
 expect(onOpenPage).toHaveBeenLastCalledWith('Salary Processing');
});

it('says how to sign in to Pulse-II when it has no sign-in of this login, and the note goes once it answers',async()=>{
 refuse=true;open();
 expect(await screen.findByRole('link',{name:'Open Pulse-II'})).toHaveAttribute('href','https://pulse-ll.cmll.in');
 refuse=false;
 fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
 await screen.findByText('Sasti OC');
 await waitFor(()=>expect(screen.queryByRole('link',{name:'Open Pulse-II'})).toBeNull());
});

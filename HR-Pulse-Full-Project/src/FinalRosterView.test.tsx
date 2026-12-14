import {fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import FinalRosterView,{dayFigures} from './FinalRosterView';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const person={number:'2101',employeeId:'CMPL2101',name:'Sample Driver',designation:'Operator',category:'driver',payableDays:2,phWorkedDays:1,otDays:0,openIssues:0,counts:{'PH-W':1},
 days:{'2026-12-01':{mark:'P',note:'Trip card'},'2026-12-02':{mark:'L',note:'Approved leave'}}};
const sites={sites:[{site:'Majri OC',siteKey:'majri',roster1:null,roster2:null,lockedAt:null,lockedBy:'',summary:null}]};
const roster={days:['2026-12-01','2026-12-02'],people:[person],marks:[{mark:'P',label:'Present'},{mark:'L',show:'PL',label:'Paid leave'}],categoryLabel:{driver:'Driver / Operator',staff:'Other staff'},
 locked:false,summary:{drivers:1,staff:0,missPunch:0,pendingDays:0}};

it('counts a holiday worked as a working day and a PH day',()=>{
 expect(dayFigures(person)).toEqual({working:2,ph:1,total:3});
});

it('lists the sites, then the roster of a site and the days of a person, and only reads',async()=>{
 const calls:(string|undefined)[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{calls.push(options?.method);return Response.json(String(url).includes('final-roster/sites')?sites:roster);}));
 render(<FinalRosterView grant={'a'.repeat(43)}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
 const grid=within(await screen.findByRole('region',{name:'Person by date'}));
 expect(grid.getByText('PL')).toBeInTheDocument();
 fireEvent.click(grid.getByRole('button',{name:'Sample Driver'}));
 expect(within(screen.getByRole('region',{name:'Days of the person'})).getByText('Approved leave')).toBeInTheDocument();
 expect(calls.every(method=>method==='GET')).toBe(true);
});

it('shows what Pulse-II answered when the person may not see it',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Open Pulse-II once and sign in, then come back and press Refresh.'},{status:403})));
 render(<FinalRosterView grant={'a'.repeat(43)}/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('Open Pulse-II once');
});

it('splits trip card and biometric attendance, and sends the lock panel steps to Pulse-II',async()=>{
 const staff={...person,number:'2102',employeeId:'CMPL2102',name:'Sample Staff',category:'staff'};
 const open={...roster,people:[person,staff],summary:{drivers:1,staff:1,missPunch:0,pendingDays:0},state:{roster1:{name:'HR user',at:'2026-12-08T10:00:00Z'},roster2:null},refusals:{lock:'Mark Roster 2 final first.'}};
 const posts:{url:string;body:unknown}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){posts.push({url:String(url),body:JSON.parse(String(options.body))});return Response.json({ok:true});}
  return Response.json(String(url).includes('final-roster/sites')?sites:open);}));
 render(<FinalRosterView grant={'a'.repeat(43)}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
 let grid=within(await screen.findByRole('region',{name:'Person by date'}));
 expect(grid.queryByRole('button',{name:'Sample Staff'})).toBeNull();
 fireEvent.click(screen.getByRole('tab',{name:/Biometric attendance/}));
 grid=within(screen.getByRole('region',{name:'Person by date'}));
 expect(grid.getByRole('button',{name:'Sample Staff'})).toBeInTheDocument();
 expect(grid.queryByRole('button',{name:'Sample Driver'})).toBeNull();
 expect(screen.getByRole('button',{name:'Lock for salary'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Mark Roster 2 final'}));
 expect(await screen.findByText('Roster 2 marked final for Majri OC.')).toBeInTheDocument();
 expect(posts).toHaveLength(1);
 expect(posts[0].url).toContain('final-roster/final');
 expect(posts[0].body).toMatchObject({site:'Majri OC',roster:2,final:true});
});

it('asks for the Director OTP of a locked roster and unlocks with it',async()=>{
 const locked={...roster,locked:true,lockedBy:'HR user',lockedAt:'2026-12-08T10:00:00Z',directors:['director'],state:{}};
 const posts:{url:string;body:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){posts.push({url:String(url),body:JSON.parse(String(options.body))});return Response.json({request:{id:'r1',sentTo:['director'],channels:['Telegram'],reason:'wrong days kept',expiresAt:'2026-12-12T12:00:00Z'}});}
  return Response.json(String(url).includes('final-roster/sites')?sites:locked);}));
 render(<FinalRosterView grant={'a'.repeat(43)}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
 const ask=await screen.findByRole('button',{name:'Send OTP request to the Director'});
 expect(ask).toBeDisabled();
 fireEvent.change(screen.getByLabelText(/Why does this roster/),{target:{value:'wrong days kept'}});
 fireEvent.click(ask);
 fireEvent.change(await screen.findByLabelText("Director's OTP"),{target:{value:'123456'}});
 fireEvent.click(screen.getByRole('button',{name:'Unlock'}));
 expect(await screen.findByText(/Majri OC is unlocked/)).toBeInTheDocument();
 expect(posts.map(p=>p.url.split('final-roster/')[1])).toEqual(['unlock','unlock/verify']);
 expect(posts[1].body).toMatchObject({id:'r1',otp:'123456'});
});

it('shows what the trip cards give on a day the Directors have not locked yet, in a dashed outline',async()=>{
 const early={...person,days:{'2026-12-01':{mark:'?',note:'The Directors have not locked this day yet. The trip cards give P',provisional:{mark:'P'}},'2026-12-02':{mark:'?',note:'The Directors have not locked this day yet.'}}};
 const marks=[...roster.marks,{mark:'?',label:'Day not locked by the Directors yet'}];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(String(url).includes('final-roster/sites')?sites:{...roster,marks,people:[early],summary:{...roster.summary,pendingDays:2}})));
 render(<FinalRosterView grant={'a'.repeat(43)}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Majri OC'}));
 const grid=await screen.findByRole('region',{name:'Person by date'});
 const cells=[...grid.querySelectorAll('tbody .hfr-mark')];
 expect(cells.map(cell=>[cell.textContent,cell.classList.contains('is-provisional')])).toEqual([['P',true],['?',false]]);
});

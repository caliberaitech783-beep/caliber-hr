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

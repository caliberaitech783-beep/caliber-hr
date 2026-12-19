import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import FinalAttendanceRoster from './FinalAttendanceRoster';

// Biometric Attendance › Final Attendance Roster (owner, 29 Nov 2026, "Option A (sirf view)"): drivers from Pulse-II's
// Roster 1, other staff from the Final Report; read only, the lock stays in Pulse-II.
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const today=new Date(Date.now()+330*60_000).toISOString().slice(0,10),month=today.slice(0,7),D=month+'-01';
const roster1=(extra:object={})=>({site:'Majri OC',siteKey:'majri ob',month,monthLabel:'',today,days:[D],pendingDates:[D],holidays:[],locked:false,state:{roster1:null,roster2:null,lockedAt:null,lockedBy:''},
 people:[{number:'8812',employeeId:'CMPL8812',name:'Driver One',designation:'Dumper Operator',days:{[D]:{mark:'?',note:'The Directors have not locked this day yet.',ot:0}},counts:{'?':1},payableDays:0,otDays:0,phWorkedDays:0}],
 summary:{drivers:1,pendingDays:1,payableDays:0,otDays:0},...extra});

function server(misAnswer:()=>Response){
 const calls:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  calls.push(url);
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]);
  if(url.includes('mis/final-roster?'))return misAnswer();
  if(url.includes('dat/final?'))return Response.json({site:'Majri OB',from:D,to:today,dates:[D],locks:[{day:D,by:'hr',at:''}],people:[
   {key:'1002',code:'CMLL1002',name:'Staff One',designation:'Supervisor',department:'',days:[{date:D,code:'P*',bio:'MP',manual:'P',minutes:0,remark:'Out not pressed'}],totals:{}}]});
  return Response.json({});
 }));
 return calls;
}

it('shows drivers from Pulse-II and other staff from the Final Report in one roster, read only',async()=>{
 const calls=server(()=>Response.json(roster1()));
 render(<FinalAttendanceRoster grant={grant}/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 const grid=await screen.findByRole('table',{name:'Final Attendance Roster'});
 const rows=within(grid).getAllByRole('row').slice(1).map(r=>r.textContent);
 expect(rows[0]).toMatch(/Driver One.*CMPL8812.*Driver \/ Operator\?/);
 expect(rows[1]).toMatch(/Staff One.*CMLL1002.*Other staffP\*/);
 expect(screen.getByText(/1 day is not locked by the Directors yet/)).toBeTruthy();
 expect(screen.getByText(/Salary roster:/).textContent).toMatch(/Not locked/);
 expect(screen.getByText(/Locked in Rectification/)).toBeTruthy();
 expect(calls.find(u=>u.includes('mis/final-roster?'))).toContain(`site=Majri+OB&month=${month}`);
 expect(calls.find(u=>u.includes('dat/final?'))).toContain(`from=${D}&to=${today}`);
 expect(screen.queryByRole('button',{name:/lock/i})).toBeNull();
 // Other staff only.
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'staff'}});
 expect(within(grid).getAllByRole('row').slice(1).map(r=>r.textContent?.slice(0,9))).toEqual(['Staff One']);
});

it('still shows other staff when Pulse-II cannot give Roster 1, and says why',async()=>{
 server(()=>Response.json({error:'Pulse-II does not give its Final Attendance Roster to HR Pulse yet. It will after its next release.'},{status:503}));
 render(<FinalAttendanceRoster grant={grant}/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/after its next release/)).toBeTruthy();
 const grid=await screen.findByRole('table',{name:'Final Attendance Roster'});
 expect(within(grid).getAllByRole('row')).toHaveLength(2);
});

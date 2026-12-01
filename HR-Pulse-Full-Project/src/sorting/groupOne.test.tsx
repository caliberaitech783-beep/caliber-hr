import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import BiometricExceptionMaster from '../BiometricExceptionMaster';
import BiometricMachines,{type Machine} from '../BiometricMachines';
import BridgePcs,{type BridgePc} from '../BridgePcs';
import MachineMaster from '../MachineMaster';
import PunctualitySummary from '../PunctualitySummary';
import AttendanceRegister,{type RegisterDay,type RegisterRow} from '../AttendanceRegister';
import {ROSTER_TOTALS,RosterTable} from '../AttendanceRoster';
import {buildRoster} from '../rosterModel';
import {DEFAULT_POLICY} from '../../server/attendance-policy.mjs';

/* Sorting audit, group one (owner, 30 Nov 2026): the attendance, biometric machine and bridge PC tables sort on one
   click of a heading; Sr. No., action columns and the roster's date columns stay plain. */
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
const grant='a'.repeat(43);

const bodyRows=(table:HTMLElement)=>within(table).getAllByRole('row').slice(1);
const column=(table:HTMLElement,index:number)=>bodyRows(table).map(row=>within(row).getAllByRole('cell')[index].textContent);
const sortBy=(table:HTMLElement,name:string)=>fireEvent.click(within(table).getByRole('button',{name}));
/** The headings that sort on one click; every other heading is a plain th. */
const sortable=(table:HTMLElement)=>[...table.querySelectorAll('thead .sort-header')].map(button=>button.textContent);
function serve(reply:(url:URL)=>unknown){vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(reply(new URL(url,'http://hr.test')))));}

it('Biometric Exception Master: Exempt from sorts by date, Sr. No. keeps counting 1..n and stays plain, the third click puts it back',async()=>{
 const entry=(id:string,employeeId:string,name:string,fromDate:string)=>({id,employeeId,name,site:'Majri OB',department:'STORE',designation:'STORE KEEPER',fromDate,toDate:'',reason:'Works at the office',
  addedBy:'hr-admin',addedAt:'2026-11-28T10:00:00Z',removedBy:'',removedAt:null,removeReason:''});
 serve(()=>({entries:[entry('1','CMLL20','ONE','2026-11-20'),entry('2','CMLL3','TWO','2026-10-05'),entry('3','CMLL100','THREE','2026-11-03')],today:'2026-11-30',canEdit:true}));
 render(<BiometricExceptionMaster grant={grant}/>);
 await screen.findByText('ONE');
 const table=screen.getByRole('table');
 expect(sortable(table)).toEqual(['Employee ID','Name','Site / office','Designation','Exempt from','Exempt up to','Reason','Added by']);
 expect(within(within(table).getByRole('columnheader',{name:'Sr. No.'})).queryByRole('button')).toBeNull();
 expect(within(within(table).getByRole('columnheader',{name:'Actions'})).queryByRole('button')).toBeNull();
 sortBy(table,'Exempt from');
 expect(column(table,5)).toEqual(['05-10-2026','03-11-2026','20-11-2026']);
 expect(column(table,0)).toEqual(['1','2','3']);
 sortBy(table,'Exempt from');
 expect(column(table,5)).toEqual(['20-11-2026','03-11-2026','05-10-2026']);
 sortBy(table,'Exempt from');
 expect(column(table,1)).toEqual(['CMLL20','CMLL3','CMLL100']);
 sortBy(table,'Employee ID');
 expect(column(table,1)).toEqual(['CMLL3','CMLL20','CMLL100']);
});

it('Late Come / Early Going: counts sort as numbers and the Total column adds both',async()=>{
 const total=(id:string,name:string,late:number,early:number,halfDutyCuts:number)=>({id,code:'CMLL'+id,name,site:'Gevra',shift:'General',late,early,halfDutyCuts});
 serve(()=>({rows:[],summary:[total('1','Ramesh',2,9,3),total('2','Anil',10,0,3),total('3','Suresh',1,1,0)],policy:{graceMinutes:15,lateEarlyPerHalfCut:3}}));
 render(<PunctualitySummary grant={grant} initialMonth="2026-11"/>);
 await screen.findByText('Ramesh · CMLL1');
 const table=screen.getByRole('table');
 expect(sortable(table)).toEqual(['Employee','Site','Shift','Late comings','Early goings','Total','Half duty cuts']);
 sortBy(table,'Late comings');
 expect(column(table,0)).toEqual(['Suresh · CMLL3','Ramesh · CMLL1','Anil · CMLL2']);
 sortBy(table,'Total');
 expect(column(table,5)).toEqual(['2','10','11']);
 sortBy(table,'Total');
 expect(column(table,5)).toEqual(['11','10','2']);
 sortBy(table,'Total');
 expect(column(table,0)).toEqual(['Ramesh · CMLL1','Anil · CMLL2','Suresh · CMLL3']);
});

it('Bridge PCs: Machines reporting sorts by count with no machine last both ways; Key and Action stay plain',()=>{
 const bridge=(id:string,name:string,machines:string[]):BridgePc=>({id,name,siteId:'s',siteName:'Site '+id,keyHint:'7Qx2',lastSeen:null,online:false,machines,main:false});
 render(<BridgePcs grant={grant} bridges={[bridge('a','Gevra PC',['M1','M2','M3']),bridge('b','Dipka PC',[]),bridge('c','Kusmunda PC',['K1']),bridge('d','Sasti PC',['S1','S2','S3','S4','S5'])]}
  sites={[]} canManage={false} onSaved={vi.fn()} onError={vi.fn()}/>);
 const table=screen.getByRole('table',{name:'Bridge PCs'});
 expect(sortable(table)).toEqual(['Site','Bridge PC','Status','Machines reporting']);
 sortBy(table,'Machines reporting');
 expect(column(table,1)).toEqual(['Kusmunda PC','Gevra PC','Sasti PC','Dipka PC']);
 sortBy(table,'Machines reporting');
 expect(column(table,1)).toEqual(['Sasti PC','Gevra PC','Kusmunda PC','Dipka PC']);
 sortBy(table,'Machines reporting');
 expect(column(table,1)).toEqual(['Gevra PC','Dipka PC','Kusmunda PC','Sasti PC']);
});

const machine=(serial:string,extra:Partial<Machine>={}):Machine=>({serial,name:'ESSL '+serial,location:'Gate',siteId:'s1',siteName:'Gevra',online:false,lastContact:null,lastSeen:null,logsToday:0,lastPunch:null,ipAddress:'',direct:true,...extra});

it('Machine master: Machine no. sorts as a number with a blank last; Action stays plain',()=>{
 const machines=[machine('A',{machineNo:'10',ipAddress:'192.168.1.31'}),machine('B',{machineNo:''}),machine('C',{machineNo:'2',ipAddress:'192.168.1.201'}),machine('D',{machineNo:'1',ipAddress:'192.168.1.4'})];
 render(<MachineMaster grant={grant} machines={machines} sites={[]} canManage onSaved={vi.fn()} onError={vi.fn()}/>);
 const table=screen.getByRole('table',{name:'Machine master'});
 expect(sortable(table)).toEqual(['Site','Machine no.','Machine name','Machine location','Serial no.','IP address','Make','Model']);
 expect(within(within(table).getByRole('columnheader',{name:'Action'})).queryByRole('button')).toBeNull();
 sortBy(table,'Serial no.');sortBy(table,'Serial no.');
 expect(column(table,4)).toEqual(['D','C','B','A']);
 sortBy(table,'Machine no.');
 expect(column(table,4)).toEqual(['D','C','A','B']);
 sortBy(table,'Machine no.');
 expect(column(table,4)).toEqual(['A','C','D','B']);
 sortBy(table,'IP address');
 expect(column(table,5)).toEqual(['192.168.1.4','192.168.1.31','192.168.1.201','—']);
});

it('Biometric machines: the order is taken at the click, so a status that changes or a line being edited does not move',()=>{
 const props={grant,sites:[],bridgeOnline:true,configured:true,canManage:true,fetching:false,onFetch:vi.fn(),onSaved:vi.fn(),onError:vi.fn()};
 const first=[machine('A',{online:true,lastContact:'2026-11-30T05:00:00Z'}),machine('B'),machine('C',{lastContact:'2026-11-29T05:00:00Z'})];
 const {rerender}=render(<BiometricMachines {...props} machines={first}/>);
 const table=()=>screen.getByRole('table');
 expect(sortable(table())).toEqual(['Site','Machine location','Machine name','Serial no.','IP address','Bridge PC','Status','Last contact','Active logs']);
 sortBy(table(),'Status');
 expect(column(table(),3)).toEqual(['B','C','A']);
 fireEvent.click(screen.getByRole('button',{name:'Edit machine C'}));
 // The 15-second refresh: C is online now and D is new. C keeps its line (still open for editing); D goes to the bottom.
 rerender(<BiometricMachines {...props} machines={[first[0],first[1],{...first[2],online:true},machine('D',{lastContact:'2026-11-28T05:00:00Z'})]}/>);
 expect(screen.getByRole('form',{name:'Edit machine C'})).toBeTruthy();
 expect(bodyRows(table()).map(row=>row.querySelector('.machine-serial')?.textContent||'form')).toEqual(['B','form','A','D']);
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 sortBy(table(),'Status');
 expect(column(table(),3)).toEqual(['A','C','D','B']);
 sortBy(table(),'Status');
 expect(column(table(),3)).toEqual(['A','B','C','D']);
});

const registerDay=(date:string,status:string,extra:Partial<RegisterDay>={}):RegisterDay=>({date,status,note:'',in:'',out:'',workedMinutes:null,late:false,early:false,missPunch:status==='MP',gatePassMinutes:0,gatePassDeduction:0,exempt:false,...extra});
const person=(id:string,name:string,site:string,days:RegisterDay[]):RegisterRow=>({id,code:'CMLL'+id,name,siteId:site,site,siteType:'Site',department:'Operations',shift:'General',designation:'Operator',exempt:false,shiftStart:'08:00',shiftEnd:'17:00',days,
 summary:{full:0,half:0,absent:0,missPunch:0,late:0,early:0,lateEarly:0,halfDutyCuts:0,duties:0,gatePassDeduction:0,H:0,L:0,OD:0,WO:0,IN:0}});
const serveRegister=(rows:RegisterRow[])=>serve(url=>({from:url.searchParams.get('from'),to:url.searchParams.get('to'),policy:DEFAULT_POLICY,rows}));

it('Miss punch list: In and Out sort as times of day (+1 after the day itself), a blank last both ways; Date sorts by date',async()=>{
 serveRegister([
  person('1','Ramesh','Gevra',[registerDay('2026-11-03','MP',{in:'08:10'})]),
  person('2','Anil','Gevra',[registerDay('2026-11-02','MP',{out:'06:05 (+1)'})]),
  person('3','Suresh','Dipka',[registerDay('2026-11-04','MP',{in:'22:15'}),registerDay('2026-11-05','P',{in:'08:00',out:'17:00'})]),
  person('4','Vikas','Dipka',[registerDay('2026-11-06','MP',{out:'23:30'})])]);
 render(<AttendanceRegister grant={grant} mode="miss"/>);
 await screen.findByText('Ramesh');
 const table=screen.getByRole('table');
 expect(sortable(table)).toEqual(['Date','Employee','Site / shift','In','Out','Worked','Status','Late','Early','Note']);
 const names=()=>bodyRows(table).map(row=>row.querySelector('strong')?.textContent);
 sortBy(table,'In');
 expect(names()).toEqual(['Ramesh','Suresh','Anil','Vikas']);
 sortBy(table,'In');
 expect(names()).toEqual(['Suresh','Ramesh','Anil','Vikas']);
 sortBy(table,'Out');
 expect(names()).toEqual(['Vikas','Anil','Ramesh','Suresh']);
 sortBy(table,'Date');
 expect(column(table,0)).toEqual(['02-11-2026','03-11-2026','04-11-2026','06-11-2026']);
});

it('Site-wise attendance: the count columns sort as numbers',async()=>{
 serveRegister([
  person('1','Ramesh','Gevra',[registerDay('2026-11-30','A'),registerDay('2026-11-29','A')]),
  person('2','Anil','Dipka',[registerDay('2026-11-30','P')]),
  person('3','Suresh','Kusmunda',[registerDay('2026-11-30','A')])]);
 render(<AttendanceRegister grant={grant} mode="site"/>);
 await screen.findByText('Gevra');
 const table=screen.getByRole('table');
 expect(column(table,0)).toEqual(['Dipka','Gevra','Kusmunda']);
 sortBy(table,'Absent');
 expect(column(table,0)).toEqual(['Dipka','Kusmunda','Gevra']);
 sortBy(table,'Absent');
 expect(column(table,0)).toEqual(['Gevra','Kusmunda','Dipka']);
});

it('Attendance roster: Name and Worked hours sort on one click; Sr. No. and the date columns keep only their filter',()=>{
 const dates=['2026-11-02','2026-11-03','2026-11-04'];
 const worked=(date:string)=>registerDay(date,'P',{in:'08:00',out:'16:00',workedMinutes:480});
 const rows=[person('1','Ramesh','Gevra',[worked('2026-11-02'),worked('2026-11-03'),registerDay('2026-11-04','A')]),
  person('2','Anil','Gevra',[registerDay('2026-11-02','A'),registerDay('2026-11-03','A'),registerDay('2026-11-04','A')]),
  person('3','Suresh','Gevra',dates.map(worked))];
 const groups=buildRoster(rows,null,dates,'2026-11-05',DEFAULT_POLICY);
 render(<RosterTable groups={groups} dates={dates} view="bio" trip={{status:'idle',message:'',rows:null}} monthly={false} from={dates[0]} to={dates[2]}/>);
 const table=screen.getByRole('table',{name:'Attendance roster'});
 expect(sortable(table)).toEqual(['Employee ID','Name','Site','Department','Designation',...ROSTER_TOTALS.map(([,label])=>label),'Worked hours']);
 const names=()=>bodyRows(table).map(row=>row.querySelector('.roster-name strong')?.textContent);
 const opening=names();
 sortBy(table,'Name');
 expect(names()).toEqual(['Anil','Ramesh','Suresh']);
 expect(column(table,0)).toEqual(['1','2','3']);
 sortBy(table,'Worked hours');
 expect(names()).toEqual(['Ramesh','Suresh','Anil']);
 expect(within(table).getByRole('columnheader',{name:/Worked hours/})).toHaveAttribute('aria-sort','ascending');
 sortBy(table,'Worked hours');
 expect(names()).toEqual(['Suresh','Ramesh','Anil']);
 sortBy(table,'Worked hours');
 expect(names()).toEqual(opening);
});

import {describe,expect,it} from 'vitest';
import {lineTotals,mergeFinalRoster,monthDays,personNumber,rosterMonths,staffRange,type MisRoster1,type StaffReport} from './finalRosterModel';

// Biometric Attendance › Final Attendance Roster (owner, 29 Nov 2026, "Option A (sirf view)").
const day=(mark:string,note='')=>({mark,note,ot:0});
const roster1:MisRoster1={site:'Majri OC',siteKey:'majri ob',month:'2026-11',monthLabel:'November 2026',today:'2026-11-29',days:monthDays('2026-11'),pendingDates:['2026-11-21'],
 holidays:[],locked:false,state:{roster1:null,roster2:null,lockedAt:null,lockedBy:''},
 people:[{number:'8812',employeeId:'CMPL8812',name:'Ramesh Yadav',designation:'Dumper Operator',days:{'2026-11-01':day('P','VLB S1'),'2026-11-02':day('PH-W'),'2026-11-03':day('VTC'),'2026-11-21':day('?')},
  counts:{P:1},payableDays:2,otDays:1,phWorkedDays:1}],summary:{drivers:1,pendingDays:1,payableDays:2,otDays:1}};
const staff:StaffReport={site:'WCL Majri',from:'2026-11-01',to:'2026-11-29',dates:monthDays('2026-11').slice(0,29),locks:[{day:'2026-11-01',by:'hr',at:''}],people:[
 {key:'b1',code:'CMLL2602',name:'Anita Wankhede',designation:'Store keeper',department:'Stores',days:[{date:'2026-11-01',code:'P*',bio:'MP',manual:'P',minutes:0,remark:'Forgot to punch'},{date:'2026-11-02',code:'L',bio:'A',manual:'L',minutes:0,remark:''},{date:'2026-11-03',code:'HD',bio:'HD',manual:'HD',minutes:0,remark:''}]},
 // On Pulse-II's Roster 1 already (a trip card): shown with the drivers only.
 {key:'b2',code:'CMLL08812',name:'Ramesh Yadav',designation:'Helper',department:'Workshop',days:[{date:'2026-11-01',code:'A',bio:'A',manual:'',minutes:0,remark:''}]}]};

describe('Final Attendance Roster',()=>{
 it('one line per employee: drivers from Pulse-II, other staff from the Final Report',()=>{
  const merged=mergeFinalRoster('2026-11',roster1,staff);
  expect(merged.dates).toHaveLength(30);
  expect(merged.lines.map(l=>[l.code,l.category])).toEqual([['CMPL8812','driver'],['CMLL2602','staff']]);
  expect([merged.drivers,merged.staff,merged.onTripCard]).toEqual([1,1,1]);
  const [ramesh,anita]=merged.lines;
  expect([ramesh.days['2026-11-01'],ramesh.days['2026-11-21'].mark,ramesh.days['2026-11-30'].mark]).toEqual([{mark:'P',note:'VLB S1'},'?','']);
  expect([ramesh.payableDays,ramesh.otDays]).toEqual([2,1]);
  expect(ramesh.totals).toEqual({present:2,leave:0,od:0,ph:0,vtc:1,absent:0,open:1});
  expect([anita.days['2026-11-01'].mark,anita.days['2026-11-01'].note,anita.payableDays]).toEqual(['P*','Bio MP, manual P · Forgot to punch',null]);
  expect(anita.totals).toEqual({present:1.5,leave:1,od:0,ph:0,vtc:0,absent:0.5,open:0});
  expect([merged.staffDays,merged.staffLocked]).toEqual([29,1]);
 });
 it('shows the other part when one could not be read',()=>{
  expect(mergeFinalRoster('2026-11',null,staff).lines.map(l=>l.code)).toEqual(['CMLL2602','CMLL08812']);
  expect(mergeFinalRoster('2026-11',roster1,null).lines.map(l=>l.code)).toEqual(['CMPL8812']);
 });
 it('months, dates and people',()=>{
  expect(rosterMonths('2027-01-05')).toEqual(['2026-11','2026-12','2027-01']);
  expect(staffRange('2026-11','2026-11-29')).toEqual({from:'2026-11-01',to:'2026-11-29'});
  expect(staffRange('2026-11','2026-12-03')).toEqual({from:'2026-11-01',to:'2026-11-30'});
  expect(staffRange('2026-12','2026-11-29')).toBeNull();
  expect(['CMPL8812','CMLL8812','8812','cmll08812'].map(personNumber)).toEqual(['8812','8812','8812','8812']);
  expect(lineTotals(['A','MP','LWP','OD','PH','WO','DO','HM'])).toEqual({present:0,leave:0,od:1,ph:2,vtc:0,absent:3,open:2});
 });
});

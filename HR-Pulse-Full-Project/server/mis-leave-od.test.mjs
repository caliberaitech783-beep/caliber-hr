// Owner, 1 Dec 2026: Pulse-II's Final Attendance Roster reads the leave and OD approved in HR Pulse. Made-up people.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMisLeaveOd,leaveOdFeed,plBalanceLines,PL_BALANCE_TYPES} from './mis-leave-od.mjs';
import {createApi} from './app.mjs';

const KEY='k'.repeat(40);
const leave=(extra={})=>({id:'l1',employee_code:'CMPL8812',number:'8812',from_date:'2026-11-03',to_date:'2026-11-05',half_day:'',leave_type:'CL Casual Leave',is_paid:'Yes',site:'Majri OB',...extra});
const od=(extra={})=>({id:'o1',employee_code:'CMLL2711',number:'2711',from_date:'2026-11-05',to_date:'2026-11-05',site:'Sasti OB',...extra});

test('approved leave and OD go by employee number, with the type, paid and comp off; no reason is sent',()=>{
 const feed=leaveOdFeed([leave(),leave({id:'l2',leave_type:'LWP Leave Without Pay',is_paid:'No',half_day:'Yes',from_date:'2026-11-09',to_date:'2026-11-09'}),
  leave({id:'l3',leave_type:'CO Comp Off',is_paid:'Not configured'})],[od()]);
 // Every approved leave is paid without Pulse-II's leave balance (asWorking), except a type marked Paid: No.
 assert.deepEqual(feed.leaves[0],{id:'l1',employeeCode:'CMPL8812',number:'8812',from:'2026-11-03',to:'2026-11-05',halfDay:false,type:'CL Casual Leave',paid:'Yes',compOff:false,site:'Majri OB',asWorking:true});
 assert.deepEqual([feed.leaves[1].paid,feed.leaves[1].halfDay,feed.leaves[1].asWorking,feed.leaves[2].paid,feed.leaves[2].compOff],['No',true,undefined,'Yes',true]);
 assert.deepEqual(feed.pendingLeaves,[]);
 assert.deepEqual(feed.ods,[{id:'o1',employeeCode:'CMLL2711',number:'2711',from:'2026-11-05',to:'2026-11-05',site:'Sasti OB'}]);
 assert.ok(!JSON.stringify(feed).includes('reason'));
 assert.deepEqual(feed.leftOut,{leaves:0,ods:0,vtc:0,gatePasses:0,joinings:0});
});

test('only the requested site-wise Paid (PH) dates are sent to the Final Attendance Roster',()=>{
 const feed=leaveOdFeed([],[],[],[
  {id:'majri',date:'2026-11-08',name:'Goverdhan Puja (PH)',site:'Majri OC',holiday_type:'Paid (PH)'},
  {id:'gauri',date:'2026-11-09',name:'Paid holiday',site:'Gauri Pauni OB 2nd',holiday_type:'Paid (PH)'},
  {id:'sasti',date:'2026-11-09',name:'Paid holiday',site:'Sasti OB',holiday_type:'Paid (PH)'},
  {id:'dhoptala',date:'2026-11-09',name:'Paid holiday',site:'Dhoptala OB 2nd',holiday_type:'Paid (PH)'},
  {id:'other-date',date:'2026-11-09',name:'Another PH',site:'Majri OC',holiday_type:'Paid (PH)'},
  {id:'other-site',date:'2026-11-08',name:'Goverdhan Puja (PH)',site:'Sasti OC',holiday_type:'Paid (PH)'},
  {id:'festival',date:'2026-11-08',name:'Festival',site:'Majri OC',holiday_type:'Festival'},
 ]);
 assert.deepEqual(feed.holidays.map(h=>[h.id,h.date,h.site]),[
  ['majri','2026-11-08','Majri OC'],['gauri','2026-11-09','Gauri Pauni OB 2nd'],['sasti','2026-11-09','Sasti OB'],['dhoptala','2026-11-09','Dhoptala OB 2nd'],
 ]);
});

test('a request with no employee number or with broken dates is left out and counted',()=>{
 const feed=leaveOdFeed([leave({number:''}),leave({to_date:'2026-11-01'}),leave({from_date:'03/11/2026'})],[od({number:null})]);
 assert.deepEqual([feed.leaves.length,feed.ods.length,feed.leftOut],[0,0,{leaves:3,ods:1,vtc:0,gatePasses:0,joinings:0}]);
});

test('the route answers only Pulse-II\'s key, reads only, for up to 31 dates',async()=>{
 const queries=[];
 const holidayRows=[
  {id:'majri',date:'2026-11-08',name:'Goverdhan Puja (PH)',site:'Majri OC',holiday_type:'Paid (PH)'},
  {id:'gauri',date:'2026-11-09',name:'Paid holiday',site:'Gauri Pauni OB 2nd',holiday_type:'Paid (PH)'},
  {id:'sasti',date:'2026-11-09',name:'Paid holiday',site:'Sasti OB',holiday_type:'Paid (PH)'},
  {id:'dhoptala',date:'2026-11-09',name:'Paid holiday',site:'Dhoptala OB 2nd',holiday_type:'Paid (PH)'},
 ];
 const pool={query:async(sql,params)=>{queries.push([sql,params]);return {rows:sql.includes("'leaveRequests'")?[leave()]:sql.includes("'outDutyRequests'")?[od()]:sql.includes("h.kind='holidays'")?holidayRows:[]};}};
 const feed=createMisLeaveOd(pool,{syncKey:KEY});
 await assert.rejects(feed.misLeaveOd('wrong',{from:'2026-11-01',to:'2026-11-30'}),{status:401});
 await assert.rejects(createMisLeaveOd(pool,{syncKey:''}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'}),{status:503});
 await assert.rejects(feed.misLeaveOd(KEY,{from:'2026-11-01',to:'2026-12-15'}),{status:400});
 const answer=await feed.misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual([answer.from,answer.to,answer.leaves.map(l=>l.number),answer.ods.map(o=>o.number),answer.holidays.map(h=>[h.date,h.site])],['2026-11-01','2026-11-30',['8812'],['2711'],[
  ['2026-11-08','Majri OC'],['2026-11-09','Gauri Pauni OB 2nd'],['2026-11-09','Sasti OB'],['2026-11-09','Dhoptala OB 2nd'],
 ]]);
 const requests=queries.filter(([sql])=>/kind='(leaveRequests|outDutyRequests|gatePasses)'/.test(sql));
 assert.equal(requests.length,3);
 assert.ok(queries.every(([sql])=>/^\s*(?:SELECT|WITH)\b/i.test(sql)),'reads only');
 assert.ok(requests.every(([sql,params])=>/status='APPROVED'/.test(sql)&&params.join()==='2026-11-01,2026-11-30'),'only reads approved requests of the dates');
 const holidayQuery=queries.find(([sql])=>/h\.kind='holidays'/.test(sql));
 assert.ok(holidayQuery);assert.match(holidayQuery[0],/h\.status IN \('ACTIVE','APPROVED'\)/);assert.match(holidayQuery[0],/2026-11-08/);assert.match(holidayQuery[0],/2026-11-09/);assert.match(holidayQuery[0],/paid \(ph\)/i);
 assert.deepEqual(holidayQuery[1],['2026-11-01','2026-11-30']);
 assert.deepEqual(answer.gatePassRule,{freeMinutes:60,hoursPerDay:8},'the Attendance Policy rule goes with the gate passes');
 const server=createApi({query:async()=>({}),service:{misLeaveOd:(key,query)=>feed.misLeaveOd(key,query)}}).listen(0);
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/integrations/mis/leave-od?from=2026-11-01&to=2026-11-30`;
  const ok=await fetch(url,{headers:{'X-MIS-Sync-Key':KEY}});
  assert.equal(ok.status,200);assert.deepEqual((await ok.json()).leaves.map(l=>l.id),['l1']);
  assert.equal((await fetch(url,{headers:{'X-MIS-Sync-Key':'wrong'}})).status,401);
  assert.equal((await fetch(url,{method:'POST',headers:{'X-MIS-Sync-Key':KEY}})).status,405);
 }finally{server.close();}
});

test('a driver or operator picked from Employee Master (not joined) has their approved OD and leave sent too',async()=>{
 // Owner, 1 Dec 2026: OD of the Driver / Operator category must reach the Final Attendance Roster. Most drivers are
 // Employee Master lines: the form keeps that line's own id as employeeId, so the feed reads the register as well.
 const queries=[];
 const pool={query:async sql=>{queries.push(sql);return {rows:sql.includes("'outDutyRequests'")?[od({id:'o9',employee_code:'CMPL8812',number:'8812',site:'Majri OB'})]:[]};}};
 const answer=await createMisLeaveOd(pool,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.ods.map(o=>[o.id,o.number,o.site]),[['o9','8812','Majri OB']]);
 for(const sql of queries.filter(sql=>/kind='(leaveRequests|outDutyRequests|gatePasses)'/.test(sql))){
  assert.match(sql,/LEFT JOIN hr_records e ON e\.id::text=r\.data->>'employeeId' AND e\.kind='employees'/,'a joined employee is still read first');
  assert.match(sql,/LEFT JOIN hr_employee_master_register m ON e\.id IS NULL AND m\.id::text=r\.data->>'employeeId'/,'else the Employee Master line');
  assert.match(sql,/coalesce\(e\.code,m\.data->>'employeeId'\)/);
  assert.match(sql,/m\.site_id::text/,'the site of the Employee Master line when the request has none');
  assert.doesNotMatch(sql,/\n\s*JOIN hr_records e /,'no inner join that drops Employee Master people');
 }
});

test('VTC training goes in vtc with its centre, never in ods, so it is never paid as OD',()=>{
 // Owner, 1 Dec 2026: VTC must reach the roster after final approval; Pulse-II's rule is that a VTC day is not paid.
 const feed=leaveOdFeed([],[od(),od({id:'v1',vtc:true,vtc_centre:'VTC Nagpur · Dumper',from_date:'2026-11-10',to_date:'2026-11-12'}),od({id:'v2',vtc:true,number:''})]);
 assert.deepEqual(feed.ods.map(o=>o.id),['o1']);
 assert.deepEqual(feed.vtc,[{id:'v1',employeeCode:'CMLL2711',number:'2711',from:'2026-11-10',to:'2026-11-12',site:'Sasti OB',centre:'VTC Nagpur · Dumper'}]);
 assert.deepEqual(feed.leftOut,{leaves:0,ods:0,vtc:1,gatePasses:0,joinings:0});
});

test('a gate pass back in goes with the times security recorded, else the planned times; no purpose is sent',()=>{
 const gate=(extra={})=>({id:'g1',employee_code:'CMPL8812',number:'8812',date:'2026-11-04',pass_type:'Personal',out_time:'10:00',return_time:'12:00',history:[],site:'Majri OB',purpose:'bank',...extra});
 const history=[{stage:1,decision:'APPROVED',at:'2026-11-04T04:00:00Z'},{stage:2,decision:'APPROVED',at:'2026-11-04T04:45:00Z'},{stage:3,decision:'APPROVED',at:'2026-11-04T07:00:00Z'}];
 const feed=leaveOdFeed([],[],[gate({history}),gate({id:'g2'}),gate({id:'g3',out_time:'12:00',return_time:'11:00'}),gate({id:'g4',number:''}),gate({id:'g5',pass_type:'Official duty'})]);
 assert.deepEqual(feed.gatePasses,[
  {id:'g1',employeeCode:'CMPL8812',number:'8812',date:'2026-11-04',type:'Personal',out:'10:15',back:'12:30',minutes:135,actual:true,cut:true,site:'Majri OB'},
  {id:'g2',employeeCode:'CMPL8812',number:'8812',date:'2026-11-04',type:'Personal',out:'10:00',back:'12:00',minutes:120,actual:false,cut:true,site:'Majri OB'},
  {id:'g5',employeeCode:'CMPL8812',number:'8812',date:'2026-11-04',type:'Official duty',out:'10:00',back:'12:00',minutes:120,actual:false,cut:false,site:'Majri OB'}],
  'owner, 1 Dec 2026: only a Personal pass is cut; Official duty and Medical are sent to be shown');
 assert.equal(feed.leftOut.gatePasses,2,'no time out, or no employee number');
 assert.ok(!JSON.stringify(feed).includes('bank'));
});

test('a leave imported as approved and paid as working is sent paid, asWorking, with a type', () => {
 const feed=leaveOdFeed([leave({id:'l9',leave_type:'',is_paid:'',as_working:true}),leave({id:'l1'})],[]);
 assert.deepEqual(feed.leaves[0],{id:'l9',employeeCode:'CMPL8812',number:'8812',from:'2026-11-03',to:'2026-11-05',halfDay:false,type:'Approved leave (paid as working)',paid:'Yes',compOff:false,site:'Majri OB',asWorking:true});
 assert.equal(feed.leaves[1].asWorking,true,'every approved leave of a paid type is paid outside the balance too (owner, 1 Dec 2026)');
});

test('a leave waiting for approval goes in pendingLeaves, unpaid, never in leaves',()=>{
 const feed=leaveOdFeed([leave({id:'p1',approved:false}),leave({id:'a1',approved:true})],[]);
 assert.deepEqual(feed.leaves.map(l=>l.id),['a1']);
 assert.deepEqual(feed.pendingLeaves,[{id:'p1',employeeCode:'CMPL8812',number:'8812',from:'2026-11-03',to:'2026-11-05',halfDay:false,type:'CL Casual Leave',paid:'No',compOff:false,site:'Majri OB'}]);
});

test('joining dates (owner, 4 Dec 2026): joined employees after the first date asked go in joinings, by number, with the site',async()=>{
 const feed=leaveOdFeed([],[],[],[],[{employee_code:'CMPL21365',number:'21365',joining_date:'2026-11-09',site:'Majri OB'},
  {employee_code:'CMPL9',number:'',joining_date:'2026-11-09',site:'Majri OB'},{employee_code:'CMPL7',number:'7',joining_date:'09/11/2026',site:'Majri OB'}]);
 assert.deepEqual(feed.joinings,[{employeeCode:'CMPL21365',number:'21365',date:'2026-11-09',site:'Majri OB'}]);
 assert.equal(feed.leftOut.joinings,2,'no employee number, or a joining date that is not YYYY-MM-DD');
 const queries=[];
 const pool={query:async(sql,params)=>{queries.push([sql,params]);return {rows:sql.includes('AS joining_date')?[{employee_code:'CMPL21365',number:'21365',joining_date:'2026-11-09',site:'Majri OB'}]:[]};}};
 const answer=await createMisLeaveOd(pool,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.joinings.map(j=>[j.number,j.date]),[['21365','2026-11-09']]);
 const joined=queries.find(([sql])=>sql.includes('AS joining_date'));
 assert.ok(joined);assert.equal(joined[1],undefined,'every joining date is read: the earlier ones go out with their real date (owner, 5 Dec 2026)');
 assert.match(joined[0],/^\s*SELECT\b/);assert.match(joined[0],/e\.kind='employees' AND e\.status IN \('ACTIVE','APPROVED','INACTIVE'\)/);
 assert.match(joined[0],/'joiningDate'/);assert.match(joined[0],/'Joining Date \*'/);
});

// Owner, 5 Dec 2026: the PL balance HR keeps in Leave Allocation goes to Pulse-II ("if he has 15 paid leaves, he is allowed
// to take complete 15 ... if he goes to 17 leaves ... 2 absent").
test('the PL balance of Leave Allocation goes to Pulse-II by employee number',async()=>{
 const rows=[{employee_code:'CMLL5449',number:'5449',allocated:'15',leave_type:'PL Paid Leave',period:'LEAVE YEAR 2026'},
  {employee_code:'CMPL77',number:'',allocated:'10',leave_type:'EL Earned Leave (EL)',period:'LEAVE YEAR 2026'},
  {employee_code:'CMLL9',number:'9',allocated:'x',leave_type:'PL Paid Leave',period:'LEAVE YEAR 2026'}];
 assert.deepEqual(plBalanceLines(rows),{list:[{employeeCode:'CMLL5449',number:'5449',allocated:15,type:'PL Paid Leave',period:'LEAVE YEAR 2026'}],leftOut:2});
 const queries=[];
 const pool={query:async(sql,params)=>{queries.push([sql,params]);return {rows:sql.includes("a.kind='leaveAllocations'")?[rows[0]]:[]};}};
 const answer=await createMisLeaveOd(pool,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-12-01',to:'2026-12-31'});
 assert.deepEqual(answer.plBalances,[{employeeCode:'CMLL5449',number:'5449',allocated:15,type:'PL Paid Leave',period:'LEAVE YEAR 2026'}]);
 assert.equal(answer.leftOut.plBalances,0);
 const [sql,params]=queries.find(([q])=>q.includes("a.kind='leaveAllocations'"));
 assert.ok(/^\s*SELECT /.test(sql),'reads only');
 assert.ok(sql.includes("a.status='ACTIVE' AND coalesce(a.data->>'__importDraft','')<>'true'"),'an upload draft is not a balance');
 assert.ok(sql.includes("p.data->>'fromDate'<=$1 AND p.data->>'toDate'>=$1"),'the leave period that holds the first date asked');
 assert.deepEqual(params,['2026-12-01',['PL','EL']]);
 assert.deepEqual([...PL_BALANCE_TYPES],['PL','EL']);
});

test('the Biometric Exception Master goes to Pulse-II, so its roster shows a listed public holiday as PH (owner, 7 Dec 2026)',async()=>{
 const rows=[{number:'2050',employee_id:'CMLL2050',site:'Sasti OC',from_date:'2026-11-02',to_date:'',added_by:'hr.head'},
  {number:'',employee_id:'CMPL4100',site:'Majri OC',from_date:'2026-11-05',to_date:'2026-11-20',added_by:'hr.head'},
  {number:'',employee_id:'KSR9',site:'Majri OC',from_date:'2026-11-05',to_date:'',added_by:'hr.head'}];
 const pool={query:async sql=>({rows:sql.includes('FROM hr_biometric_exceptions')?rows:[]})};
 const answer=await createMisLeaveOd(pool,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.biometricExceptions,[{number:'2050',employeeCode:'CMLL2050',from:'2026-11-02',to:'',site:'Sasti OC'},
  {number:'4100',employeeCode:'CMPL4100',from:'2026-11-05',to:'2026-11-20',site:'Majri OC'}]);
 assert.ok(!JSON.stringify(answer.biometricExceptions).includes('hr.head'),'who added it is not sent');
 // A database without the list yet sends none.
 const old={query:async sql=>{if(sql.includes('FROM hr_biometric_exceptions'))throw Object.assign(Error('no table'),{code:'42P01'});return {rows:[]};}};
 assert.deepEqual((await createMisLeaveOd(old,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'})).biometricExceptions,[]);
});

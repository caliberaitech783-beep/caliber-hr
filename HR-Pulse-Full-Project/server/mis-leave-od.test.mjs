// Owner, 1 Dec 2026: Pulse-II's Final Attendance Roster reads the leave and OD approved in HR Pulse. Made-up people.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMisLeaveOd,leaveOdFeed} from './mis-leave-od.mjs';
import {createApi} from './app.mjs';

const KEY='k'.repeat(40);
const leave=(extra={})=>({id:'l1',employee_code:'CMPL8812',number:'8812',from_date:'2026-11-03',to_date:'2026-11-05',half_day:'',leave_type:'CL Casual Leave',is_paid:'Yes',site:'Majri OB',...extra});
const od=(extra={})=>({id:'o1',employee_code:'CMLL2711',number:'2711',from_date:'2026-11-05',to_date:'2026-11-05',site:'Sasti OB',...extra});

test('approved leave and OD go by employee number, with the type, paid and comp off; no reason is sent',()=>{
 const feed=leaveOdFeed([leave(),leave({id:'l2',leave_type:'LWP Leave Without Pay',is_paid:'No',half_day:'Yes',from_date:'2026-11-09',to_date:'2026-11-09'}),
  leave({id:'l3',leave_type:'CO Comp Off',is_paid:'Not configured'})],[od()]);
 assert.deepEqual(feed.leaves[0],{id:'l1',employeeCode:'CMPL8812',number:'8812',from:'2026-11-03',to:'2026-11-05',halfDay:false,type:'CL Casual Leave',paid:'Yes',compOff:false,site:'Majri OB'});
 assert.deepEqual([feed.leaves[1].paid,feed.leaves[1].halfDay,feed.leaves[2].paid,feed.leaves[2].compOff],['No',true,'',true]);
 assert.deepEqual(feed.ods,[{id:'o1',employeeCode:'CMLL2711',number:'2711',from:'2026-11-05',to:'2026-11-05',site:'Sasti OB'}]);
 assert.ok(!JSON.stringify(feed).includes('reason'));
 assert.deepEqual(feed.leftOut,{leaves:0,ods:0});
});

test('a request with no employee number or with broken dates is left out and counted',()=>{
 const feed=leaveOdFeed([leave({number:''}),leave({to_date:'2026-11-01'}),leave({from_date:'03/11/2026'})],[od({number:null})]);
 assert.deepEqual([feed.leaves.length,feed.ods.length,feed.leftOut],[0,0,{leaves:3,ods:1}]);
});

test('the route answers only Pulse-II\'s key, reads only, for up to 31 dates',async()=>{
 const queries=[];
 const pool={query:async(sql,params)=>{queries.push([sql,params]);return {rows:sql.includes("'leaveRequests'")?[leave()]:[od()]};}};
 const feed=createMisLeaveOd(pool,{syncKey:KEY});
 await assert.rejects(feed.misLeaveOd('wrong',{from:'2026-11-01',to:'2026-11-30'}),{status:401});
 await assert.rejects(createMisLeaveOd(pool,{syncKey:''}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'}),{status:503});
 await assert.rejects(feed.misLeaveOd(KEY,{from:'2026-11-01',to:'2026-12-15'}),{status:400});
 const answer=await feed.misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual([answer.from,answer.to,answer.leaves.map(l=>l.number),answer.ods.map(o=>o.number)],['2026-11-01','2026-11-30',['8812'],['2711']]);
 assert.ok(queries.every(([sql,params])=>/^\s*SELECT/i.test(sql)&&/status='APPROVED'/.test(sql)&&params.join()==='2026-11-01,2026-11-30'),'only reads approved requests of the dates');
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
 const pool={query:async sql=>{queries.push(sql);return {rows:sql.includes("'leaveRequests'")?[]:[od({id:'o9',employee_code:'CMPL8812',number:'8812',site:'Majri OB'})]};}};
 const answer=await createMisLeaveOd(pool,{syncKey:KEY}).misLeaveOd(KEY,{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.ods.map(o=>[o.id,o.number,o.site]),[['o9','8812','Majri OB']]);
 for(const sql of queries){
  assert.match(sql,/LEFT JOIN hr_records e ON e\.id::text=r\.data->>'employeeId' AND e\.kind='employees'/,'a joined employee is still read first');
  assert.match(sql,/LEFT JOIN hr_employee_master_register m ON e\.id IS NULL AND m\.id::text=r\.data->>'employeeId'/,'else the Employee Master line');
  assert.match(sql,/coalesce\(e\.code,m\.data->>'employeeId'\)/);
  assert.match(sql,/m\.site_id::text/,'the site of the Employee Master line when the request has none');
  assert.doesNotMatch(sql,/\n\s*JOIN hr_records e /,'no inner join that drops Employee Master people');
 }
});

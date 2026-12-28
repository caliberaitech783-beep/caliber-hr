import {validate} from './modules.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';

for(const kind of ['employeeTransfers','outDutyRequests'])test(kind+' drafts respect employee site scope and never change the employee posting',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const input={code:'TR-1',name:'Transfer',employeeId:id,transferDate:'2026-10-27',outDutyDate:'2026-10-28',toDate:'2026-10-29',designation:'Operator',department:'Operations',siteId:id,purpose:'Site meeting',visitLocation:'Nagpur',fromSiteId:id,toSiteId:'00000000-0000-4000-8000-000000000002',fromDesignation:'Operator',toDesignation:'Supervisor',fromManager:'Manager A',toManager:'Manager B'};
 let employeeSite=id;const writes=[];
 const db={release(){},async query(sql,args){
  if(sql.startsWith('SELECT id FROM hr_records'))return {rows:[{id}]};
  if(sql.startsWith("SELECT data->>'siteId'"))return {rows:[{site:employeeSite}]};
  if(sql.startsWith('SELECT * FROM hr_records'))return {rows:[{id,data:{siteId:employeeSite}}],rowCount:1};
  if(sql.startsWith('INSERT INTO hr_records')){writes.push(sql);return {rows:[{id,code:args[2],status:args[5]}]};}
  if(sql.startsWith('INSERT')||sql.startsWith('UPDATE'))writes.push(sql);
  return {rows:[]};
 }};
 const service=createService({connect:async()=>db});
 const profile={actor:'hr',permissions:{hrDesktopAccess:['Employee Master'],site:'Site A'}};
 if(kind==='outDutyRequests')assert.throws(()=>validate(kind,{...input,toDate:'2026-10-27'}),/To date/);
 const result=await service.save(profile,kind,input);
 assert.equal(result.status,'DRAFT');
 assert.equal(writes.length,2); // Transfer record and audit entry only.
 assert.ok(writes.every(sql=>sql.startsWith('INSERT INTO hr_records')||sql.startsWith('INSERT INTO hr_audit')));
 writes.length=0;employeeSite='another-site';
 await assert.rejects(service.save(profile,kind,input),e=>e.status===403);
 assert.equal(writes.length,0);
});

// Owner, 23 Nov 2026: the transfer form numbers itself, starts From the employee's current site and never moves to the same site.
test('employee transfer gets a TR number, From location from Employee Master, and refuses the same site',async()=>{
 const emp='00000000-0000-4000-8000-0000000000e1',home='00000000-0000-4000-8000-0000000000a1',other='00000000-0000-4000-8000-0000000000b2';
 let inserted=null;
 const db={release(){},async query(sql,args){
  if(sql.startsWith('SELECT id FROM hr_records')||sql.startsWith('SELECT * FROM hr_records'))return {rows:[{id:args?.[0],data:{}}],rowCount:1};
  if(sql.startsWith("SELECT data->>'siteId'"))return {rows:[{site:home}]};
  if(sql.startsWith("SELECT code,name,data->>'siteId'"))return {rows:[{code:'E-77',name:'Joined Person',site:home}]};
  if(sql.startsWith("SELECT code FROM hr_records"))return {rows:args[0]?[{code:'E-77'}]:[]};
  if(sql.includes('FROM hr_employee_master_register WHERE id=$1'))return {rows:[{site:home,name:'Register Person',code:'CMLL00440'}]};
  if(sql.startsWith('SELECT COALESCE(MAX'))return {rows:[{next:5}]};
  if(sql.startsWith('INSERT INTO hr_records')){inserted={code:args[2],data:args[4]};return {rows:[{id:args[0],code:args[2],status:args[5]}]};}
  return {rows:[]};
 }};
 const service=createService({connect:async()=>db});
 const profile={actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}};
 const input={name:'New project',employeeId:emp,transferDate:'2026-11-24',fromSiteId:other,toSiteId:other,fromDesignation:'Operator',toDesignation:'Supervisor',fromManager:'A',toManager:'B'};
 await assert.rejects(service.save(profile,'employeeTransfers',{...input,toSiteId:home}),/different from the current location/);
 await service.save(profile,'employeeTransfers',input);
 assert.equal(inserted.code,'TR0005/24-11-2026/E-77');
 assert.equal(inserted.data.fromSiteId,home); // typed From location is replaced by the employee's site
 assert.equal(inserted.data.employeeName,'Joined Person');
 // Owner, 23 Nov 2026: an Employee Master register line can be transferred too ("reg:<id>").
 const line='00000000-0000-4000-8000-0000000000c3';
 await service.save(profile,'employeeTransfers',{...input,employeeId:'reg:'+line});
 assert.equal(inserted.data.employeeId,'');assert.equal(inserted.data.registerId,line);
 assert.equal(inserted.data.empCode,'CMLL00440');assert.equal(inserted.data.employeeName,'Register Person');
 assert.equal(inserted.data.fromSiteId,home);assert.equal(inserted.code,'TR0005/24-11-2026/CMLL00440');
 await assert.rejects(service.save(profile,'employeeTransfers',{...input,employeeId:''}),/Employee is required/);
});

test('approving a register-line transfer moves that line to the new site and designation',async()=>{
 const {applyTransfer}=await import('./employee-transfer-flow.mjs');
 const calls=[];
 const db={async query(sql,args){calls.push([sql,args]);if(sql.includes("kind='sites'"))return {rows:[{code:'NCL-JAYANT',name:'Jayant OB'}]};return {rows:[]};}};
 await applyTransfer(db,{id:'t1',data:{employeeId:'',registerId:'r1',toSiteId:'s2',toDesignation:'Supervisor',toManager:'CMLL00099 · P. Rao'}},'hr');
 const update=calls.find(([sql])=>sql.startsWith('UPDATE hr_employee_master_register'));
 assert.ok(update);assert.deepEqual(update[1].slice(0,3),['s2','NCL-JAYANT','Jayant OB']);
 assert.deepEqual(JSON.parse(update[1][3]),{designation:'Supervisor',reportingTo:'CMLL00099 · P. Rao'});assert.equal(update[1][4],'r1');
 assert.ok(!calls.some(([sql])=>sql.startsWith('UPDATE hr_records')));
});

test('a Sasti register transfer submits once through the configured five stages and leaves the posting unchanged',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const home='00000000-0000-4000-8000-000000000002';
 const far='00000000-0000-4000-8000-000000000003';
 const row={id,kind:'employeeTransfers',status:'DRAFT',version:1,data:{registerId:'r1',fromSiteId:home,toSiteId:far}};
 const writes=[];
 const db={release(){},async query(sql,args){
  if(sql.includes('FOR UPDATE'))return {rows:[row]};
  if(sql.includes("status IN ('ACTIVE','APPROVED')"))return {rows:[{id:args[0]}],rowCount:1};
  /* Site wise (28 Dec 2026): a line saved before holds Site HR and PM; Office HR is the common one of before, Regional HR the region's, the Directors all three. */
  if(sql.includes("kind='transferFlows'"))return {rows:[{code:'COMMON',data:{enabled:true,officeHr:'office',regionalHrHead:'regional',directors:'director'}},{code:'WCL-SASTI',data:{siteHr:'sitehr',pm:'pm'}}]};
  if(sql.includes("kind='sites'")){assert.equal(args[0],home);return {rows:[{id:home,code:'WCL-SASTI',name:'Sasti OC'}]};}
  if(/^(UPDATE|INSERT)/.test(sql))writes.push([sql,args]);
  return {rows:[]};
 }};
 const service=createService({connect:async()=>db});
 const submit=actor=>service.submit({actor,permissions:{hrDesktopAccess:['Employee Master']}},row.kind,id,1);
 /* Owner, 28 Dec 2026: the only approver of a later step who raises it is still refused; a Site HR's own submission is the Site HR step. */
 await assert.rejects(submit('pm'),e=>e.status===409&&/only approver at the PM/.test(e.message));
 assert.equal(writes.length,0);
 assert.deepEqual(await submit('requester'),{status:'PENDING'});
 assert.equal(writes.length,3);
 assert.match(writes[0][0],/INSERT INTO hr_approvals/);
 assert.deepEqual(JSON.parse(writes[0][1][5]).map(step=>step.approvers),[['sitehr'],['pm'],['office'],['viratsingh'],['mohitchadda','manishchadda','rahulchadda']]);
 assert.match(writes[1][0],/UPDATE hr_records SET status='PENDING'/);
 assert.equal(writes[1][1][1],id);
 assert.match(writes[2][0],/INSERT INTO hr_audit/);
 writes.length=0;
 assert.deepEqual(await submit('sitehr'),{status:'PENDING'});
 assert.deepEqual(JSON.parse(writes[0][1][5]).map(step=>step.approvers),[['pm'],['office'],['viratsingh'],['mohitchadda','manishchadda','rahulchadda']]);
 assert.equal(writes[0][1][3],'sitehr');
 row.status='INACTIVE';
 await assert.rejects(submit('requester'),/only drafts or rejected/);
 assert.equal(writes.length,3);
});

test('disabling a duplicate transfer retains its audit history and blocks further edits',async()=>{
 const id='00000000-0000-4000-8000-000000000013';
 const row={id,kind:'employeeTransfers',status:'DRAFT',version:1,data:{}};
 const profile={actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}};
 const writes=[];
 const db={release(){},async query(sql,args){
  if(sql.includes('FOR UPDATE'))return {rows:[row]};
  if(sql.startsWith("UPDATE hr_records SET status='INACTIVE'")){
   assert.deepEqual(args,['hr',id,row.kind,1]);
   row.status='INACTIVE';row.version++;
   return {rows:[row],rowCount:1};
  }
  if(sql.startsWith('INSERT'))writes.push(sql);
  return {rows:[]};
 }};
 const service=createService({connect:async()=>db});
 assert.equal((await service.deactivate(profile,row.kind,id,1)).status,'INACTIVE');
 assert.equal(writes.length,1);
 assert.match(writes[0],/INSERT INTO hr_audit/);
 await assert.rejects(service.save(profile,row.kind,{version:2},id),/Finalized requests/);
 row.status='APPROVED';
 await assert.rejects(service.deactivate(profile,row.kind,id,2),/Approved transfers/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeletion,deletableKinds} from './deletion.mjs';
const profile={actor:'hr',permissions:{hrDesktopAccess:['Holiday & Leave']}};
const id='11111111-1111-4111-8111-111111111111';
const siteId='22222222-2222-4222-8222-222222222222';
function fixture({status='ACTIVE',version=1,reference=false,approval=false,visible=true}={}){const queries=[];const db={release(){},async query(sql){queries.push(sql);if(sql.startsWith('SELECT r.*'))return {rows:visible?[{id,version,status,code:'H1',name:'Holiday',created_by:'hr',data:{siteId:'site'}}]:[]};if(sql.startsWith('SELECT r.code'))return {rowCount:reference?1:0,rows:reference?[{code:'DEPENDENT'}]:[]};if(sql.startsWith('SELECT 1 FROM hr_approvals'))return {rowCount:approval?1:0};return {rows:[],rowCount:0};}};return {queries,service:createDeletion({connect:async()=>db})};}
const input={records:[{id,version:1}]};
test('deletes only selected records and commits with audit',async()=>{const {service,queries}=fixture();assert.deepEqual(await service.deleteRecords(profile,'holidays',input),{deleted:1});assert.ok(queries.some(q=>q.startsWith('INSERT INTO hr_audit')));assert.ok(queries.some(q=>q.startsWith('DELETE FROM hr_records WHERE kind=')));assert.equal(queries.at(-1),'COMMIT');});
for(const [label,options] of [['stale',{version:2}],['pending',{status:'PENDING'}],['approved',{status:'APPROVED'}],['linked',{reference:true}],['approval history',{approval:true}],['outside scope',{visible:false}]])test('rolls back '+label+' without deleting',async()=>{const {service,queries}=fixture(options);await assert.rejects(service.deleteRecords(profile,'holidays',input));assert.equal(queries.at(-1),'ROLLBACK');assert.ok(!queries.some(q=>q.startsWith('DELETE')));});
test('rejects unauthorized, unsupported and duplicate selection before transaction',async()=>{const service=createDeletion({connect:()=>{throw Error('must not connect');}});await assert.rejects(service.deleteRecords({permissions:{}},'holidays',input),e=>e.status===403);await assert.rejects(service.deleteRecords(profile,'companies',input),e=>e.status===400);await assert.rejects(service.deleteRecords(profile,'holidays',{records:[...input.records,...input.records]}),e=>e.status===400);});
test('employee records support the same guarded bulk-delete workflow',()=>assert.ok(deletableKinds.includes('employees')));

for(const status of ['PENDING','APPROVED'])test(`a single ${status.toLowerCase()} OD can be permanently deleted with its approval history`,async()=>{
 const odUser={actor:'hr',permissions:{hrDesktopAccess:['Leave / OD / Gatepass','Employee Master']}};
 const {service,queries}=fixture({status,approval:true});
 assert.deepEqual(await service.deleteRecords(odUser,'outDutyRequests',input),{deleted:1});
 assert.ok(queries.some(query=>query.startsWith('DELETE FROM hr_approvals')));
 assert.ok(queries.some(query=>query.startsWith('INSERT INTO hr_audit')));
 assert.ok(queries.some(query=>query.startsWith('DELETE FROM hr_records WHERE kind=')));
 assert.equal(queries.at(-1),'COMMIT');
});

const leaveUser={actor:'another.user',permissions:{hrDesktopAccess:['Leave / OD / Gatepass','Employee Master']}};
/* Security audit, 8 Dec 2026, finding 5: these are HR logins. An employee login (Leave menu alone) is refused; see security-audit.test.mjs. */
test('an HR login can delete another requester’s draft within its existing scope',async()=>{
 const {service,queries}=fixture({status:'DRAFT'});
 assert.deepEqual(await service.deleteRecords(leaveUser,'leaveRequests',{...input,siteId}),{deleted:1});
 assert.ok(queries.some(query=>query.startsWith('INSERT INTO hr_audit')));
 assert.equal(queries.at(-1),'COMMIT');
});
test('bulk preview selects only in-scope leave drafts with no approval history',async()=>{
 const service=createDeletion({async query(sql,values){
  assert.match(sql,/r\.status='DRAFT'.*NOT EXISTS.*hr_approvals/);
  assert.match(sql,/scoped_employee/);
  assert.match(sql,/selected_site\.id::text=\$4/);
  assert.equal(values[0],'leaveRequests');
  assert.equal(values[3],siteId);
  return {rows:input.records};
 }});
 assert.deepEqual(await service.deletePreview(leaveUser,'leaveRequests',{siteId}),input);
});
for(const options of [{status:'PENDING'},{status:'APPROVED'},{status:'REJECTED'},{status:'DRAFT',approval:true},{status:'DRAFT',visible:false}]){
 test('leave deletion rolls back when blocked: '+JSON.stringify(options),async()=>{
  const {service,queries}=fixture(options);
  await assert.rejects(service.deleteRecords(leaveUser,'leaveRequests',{...input,siteId}));
  assert.equal(queries.at(-1),'ROLLBACK');
  assert.ok(!queries.some(query=>query.startsWith('DELETE')));
 });
}

test('all-leave preview includes every status within the existing site scope',async()=>{
 const service=createDeletion({async query(sql,values){
  assert.match(sql,/r\.kind='leaveRequests'/);
  assert.doesNotMatch(sql,/AND r\.status='DRAFT' AND NOT EXISTS/);
  assert.match(sql,/scoped_employee/);
  assert.match(sql,/selected_site\.id::text=\$3/);
  assert.equal(values[1],leaveUser.actor);
  assert.equal(values[2],siteId);
  return {rows:input.records};
 }});
 assert.deepEqual(await service.deleteLeavePreview(leaveUser,{siteId}),input);
});

test('all-leave purge removes approval history and every selected leave status with audit',async()=>{
 const queries=[];const db={release(){},async query(sql){queries.push(sql);if(sql.startsWith('SELECT r.*'))return {rows:[{id,version:1,status:'APPROVED',code:'LR-1',name:'Approved leave',data:{siteId:'site'}}]};if(sql.startsWith('SELECT r.code'))return {rowCount:0,rows:[]};return {rows:[],rowCount:0};}};
 const service=createDeletion({connect:async()=>db});
 assert.deepEqual(await service.deleteLeaveRecords(leaveUser,{...input,siteId,confirmation:'DELETE ALL LEAVE RECORDS'}),{deleted:1});
 assert.ok(queries.some(sql=>sql.includes("'PURGE_LEAVE'")));
 assert.ok(queries.some(sql=>sql.startsWith('DELETE FROM hr_approvals')));
 assert.ok(queries.some(sql=>sql.startsWith("DELETE FROM hr_records WHERE kind='leaveRequests'")));
 assert.equal(queries.at(-1),'COMMIT');
});

test('all-leave purge requires the exact destructive confirmation phrase',async()=>{
 const service=createDeletion({connect:()=>{throw Error('must not connect');}});
 await assert.rejects(service.deleteLeaveRecords(leaveUser,{...input,confirmation:'DELETE'}),/DELETE ALL LEAVE RECORDS/);
});
test('leave draft deletion without a selected site covers every draft in the existing login scope',async()=>{
 const preview=createDeletion({async query(sql,values){assert.match(sql,/r\.status='DRAFT'/);assert.doesNotMatch(sql,/selected_site\.id/);assert.equal(values[0],'leaveRequests');return {rows:input.records};}});
 assert.deepEqual(await preview.deletePreview(leaveUser,'leaveRequests',{}),input);
 const {service,queries}=fixture({status:'DRAFT'});
 assert.deepEqual(await service.deleteRecords(leaveUser,'leaveRequests',input),{deleted:1});
 assert.equal(queries.at(-1),'COMMIT');
});
test('all-status leave purge still requires an explicit selected site',async()=>{
 const service=createDeletion({connect:()=>{throw Error('must not connect');}});
 await assert.rejects(service.deleteLeavePreview(leaveUser,{}),/Select Site \/ Office/);
 await assert.rejects(service.deleteLeaveRecords(leaveUser,{...input,confirmation:'DELETE ALL LEAVE RECORDS'}),/Select Site \/ Office/);
});

test('site-wise OD preview and permanent purge include every status but only the selected site',async()=>{
 const odUser={actor:'hr',permissions:{hrDesktopAccess:['Leave / OD / Gatepass','Employee Master']}};
 const preview=createDeletion({async query(sql,values){assert.match(sql,/r\.kind='outDutyRequests'/);assert.match(sql,/selected_site\.id::text=\$3/);assert.equal(values[2],siteId);return {rows:input.records};}});
 assert.deepEqual(await preview.deleteOdPreview(odUser,{siteId}),input);
 const queries=[];const db={release(){},async query(sql){queries.push(sql);if(sql.startsWith('SELECT r.*'))return {rows:[{id,version:1,status:'APPROVED',code:'OD-1',name:'Site OD',data:{siteId}}]};return {rows:[],rowCount:0};}};
 const service=createDeletion({connect:async()=>db});
 assert.deepEqual(await service.deleteOdRecords(odUser,{...input,siteId,confirmation:'DELETE ALL OD RECORDS'}),{deleted:1});
 assert.ok(queries.some(sql=>sql.includes("'PURGE_OD'")));
 assert.ok(queries.some(sql=>sql.startsWith('DELETE FROM hr_approvals')));
 assert.ok(queries.some(sql=>sql.startsWith("DELETE FROM hr_records WHERE kind='outDutyRequests'")));
 assert.equal(queries.at(-1),'COMMIT');
});

test('site-wise OD purge requires a site and its exact confirmation phrase',async()=>{
 const odUser={actor:'hr',permissions:{hrDesktopAccess:['Leave / OD / Gatepass','Employee Master']}};
 const service=createDeletion({connect:()=>{throw Error('must not connect');}});
 await assert.rejects(service.deleteOdPreview(odUser,{}),/Select Site \/ Office/);
 await assert.rejects(service.deleteOdRecords(odUser,{...input,siteId,confirmation:'DELETE'}),/DELETE ALL OD RECORDS/);
});

test('site-wise allocation preview and permanent purge remove only the selected site',async()=>{
 const preview=createDeletion({async query(sql,values){assert.match(sql,/r\.kind='leaveAllocations'/);assert.match(sql,/selected_site\.id::text=\$3/);assert.equal(values[2],siteId);return {rows:input.records};}});
 assert.deepEqual(await preview.deleteAllocationPreview(profile,{siteId}),input);
 const queries=[];const db={release(){},async query(sql){queries.push(sql);if(sql.startsWith('SELECT r.*'))return {rows:[{id,version:1,status:'ACTIVE',code:'ALLOC-1',name:'Site allocation',data:{employeeId:'employee'}}]};return {rows:[],rowCount:0};}};
 const service=createDeletion({connect:async()=>db});
 assert.deepEqual(await service.deleteAllocationRecords(profile,{...input,siteId,confirmation:'DELETE ALL SITE ALLOCATIONS'}),{deleted:1});
 assert.ok(queries.some(sql=>sql.includes("'PURGE_SITE_ALLOCATIONS'")));
 assert.ok(queries.some(sql=>sql.startsWith("DELETE FROM hr_records WHERE kind='leaveAllocations'")));
 assert.equal(queries.at(-1),'COMMIT');
});

test('site-wise allocation purge requires a site and its exact confirmation phrase',async()=>{
 const service=createDeletion({connect:()=>{throw Error('must not connect');}});
 await assert.rejects(service.deleteAllocationPreview(profile,{}),/Select Site \/ Office/);
 await assert.rejects(service.deleteAllocationRecords(profile,{...input,siteId,confirmation:'DELETE'}),/DELETE ALL SITE ALLOCATIONS/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';

/* Owner, 21 Nov 2026: Completed Form lists every fully approved employee in the user's Pulse sites, whoever
   submitted or approved it; Employee Verify includes submitted site forms for HR. The general inbox stays personal. */
const siteId='40000000-0000-4000-8000-000000000001';
function fixture(){
 const calls=[];
 const db={async query(sql,args=[]){calls.push({sql,args});
  if(sql.startsWith("SELECT id::text,code,name FROM hr_records WHERE kind='sites'"))return {rows:[{id:siteId,code:'WCL-SASTI',name:'Sasti OB'}]};
  if(sql.includes("j.kind='trialJoinings'"))return {rows:[]};
  if(sql.startsWith("SELECT id FROM hr_records WHERE kind='sites'"))return {rows:[{id:siteId}],rowCount:1};
  if(sql.startsWith('SELECT a.*'))return {rows:[{id:'a1',kind:'employees',state:'APPROVED'}],rowCount:1};
  throw Error('Unexpected SQL: '+sql);
 }};
 return {service:createService(db),calls};
}
const profile={actor:'sitehr',permissions:{application:'HR',site:'Sasti',hrDesktopAccess:['Approval Management','Employee Master']}};
const listQuery=calls=>calls.find(call=>call.sql.startsWith('SELECT a.*'));

test('Completed Form lists every approved employee in the user sites, not only their own',async()=>{
 const {service,calls}=fixture();
 assert.deepEqual(await service.completedEmployees(profile),[{id:'a1',kind:'employees',state:'APPROVED'}]);
 const {sql,args}=listQuery(calls);
 assert.match(sql,/r\.kind='employees' AND a\.state='APPROVED'/);
 assert.doesNotMatch(sql,/a\.approvers \?|requested_by=/);
 assert.doesNotMatch(sql,/LIMIT/);
 assert.deepEqual(args,[[siteId]]);
});

test('Employee Verify lists all submitted pending and rejected forms in the HR login sites',async()=>{
 const {service,calls}=fixture();
 await service.employeeApprovals(profile);
 const {sql,args}=listQuery(calls);
 assert.match(sql,/r\.kind='employees' AND a\.state IN \('PENDING','REJECTED'\)/);
 assert.doesNotMatch(sql,/a\.approvers \?|requested_by=|LIMIT/);
 assert.deepEqual(args,[[siteId]]);
});

test('the general approval inbox is unchanged',async()=>{
 const {service,calls}=fixture();
 await service.approvals(profile);
 const {sql,args}=listQuery(calls);
 assert.match(sql,/WHERE \(a\.approvers \? \$1 OR a\.requested_by=\$1\) AND \(\$2::text\[\] IS NULL/);
 assert.doesNotMatch(sql,/r\.kind='employees'/);
 assert.deepEqual(args,['sitehr',[siteId]]);
});

test('HR can view submitted registers without gaining the approval inbox',async()=>{
 const {service}=fixture();
 const noApprovals={...profile,permissions:{...profile.permissions,hrDesktopAccess:['Employee Master']}};
 await assert.rejects(service.approvals(noApprovals),{status:403});
 for(const list of ['employeeApprovals','completedEmployees'])await service[list](noApprovals);
});


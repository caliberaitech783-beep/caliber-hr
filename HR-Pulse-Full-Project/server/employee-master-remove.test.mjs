// Owner, 23 Nov 2026: an employee is created, edited and deleted only in HR Pulse. A person who has left gets Status LEFT
// and a leaving date. Edit › Remove this line is closed since 21 Dec 2026: an employee is deleted only by the RHR with the
// owners' OTP (employee-delete.test.mjs). The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmployeeMasterRegister} from './employee-master-register.mjs';

const menus=['Master Configuration','Employee Master'];
const siteHr={actor:'sasti.hr',permissions:{hrDesktopAccess:menus,site:'WCL-SASTI'}};
const siteId='20000000-0000-4000-8000-000000000008',lineId='20000000-0000-4000-8000-000000000009';

test('the leaving date is saved with an edit, and only a date is taken',async()=>{
 const writes=[];
 const db={release(){},query:async(sql,params)=>{
  if(sql.includes('FOR UPDATE'))return {rows:[{version:3,site_id:siteId,site_code:'WCL-SASTI',site_name:'Sasti OB',name:'SAMPLE LEFT',employee_id:'CMLL7002'}]};
  if(sql.includes('UPDATE hr_employee_master_register'))writes.push(JSON.parse(params[1]));
  return {rowCount:0};
 }};
 const service=createEmployeeMasterRegister({connect:async()=>db,query:async()=>({rows:[{id:siteId}]})});
 assert.deepEqual(await service.updateEmployeeMasterRegister(siteHr,lineId,{version:3,changes:{status:'LEFT',leavingDate:'2026-11-20'}}),{saved:true});
 assert.deepEqual(writes,[{status:'LEFT',leavingDate:'2026-11-20'}]);
 await assert.rejects(service.updateEmployeeMasterRegister(siteHr,lineId,{version:3,changes:{leavingDate:'20/11/2026'}}),{status:400,message:'Leaving date must be a date.'});
 assert.deepEqual(await service.updateEmployeeMasterRegister(siteHr,lineId,{version:3,changes:{leavingDate:''}}),{saved:true},'a wrong date can be cleared');
});

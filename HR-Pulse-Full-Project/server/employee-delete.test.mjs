// Delete permanently in Employee Master (owner, 21 Dec 2026): only the RHR ask, the OTP goes to the owners, and the three
// old ways that deleted without any OTP are closed. The database scenario is employee-delete-postgres.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmployeeDelete,cleanDeleteReason,deleteOtpMessages,mayDeleteEmployee,EMPLOYEE_DELETE_RHR,EMPLOYEE_DELETE_OWNERS,DELETE_ONLY_HERE} from './employee-delete.mjs';
import {createEmployeeMasterRegister} from './employee-master-register.mjs';
import {createDeletion} from './deletion.mjs';
import {createService} from './service.mjs';
import {routeNeed} from './user-access-catalog.mjs';
import {createApi} from './app.mjs';

const menus=['Master Configuration','Employee Master','Approval Management'];
const login=actor=>({actor,name:actor,permissions:{application:'HR',site:'All Sites',hrDesktopAccess:menus}});
const lineId='20000000-0000-4000-8000-000000000009';

test('only Virat Singh and Vinod Pinjarkar may delete; the OTP goes to Manish Chadda, Mohit Chadda and Rohit Karade',async()=>{
 assert.deepEqual([...EMPLOYEE_DELETE_RHR],['viratsingh','vinodpinjarkar']);
 assert.deepEqual(EMPLOYEE_DELETE_OWNERS.map(owner=>owner.username),['manishchadda','mohitchadda','rohitkarade']);
 assert.deepEqual(['viratsingh','VinodPinjarkar ','manishchadda','rohitkarade','rahulchadda','head.office'].map(actor=>mayDeleteEmployee(login(actor))),[true,true,false,false,false,false]);
 assert.equal(mayDeleteEmployee({actor:'viratsingh',permissions:{application:'HR',hrDesktopAccess:['Calendar']}}),false,'not without the Employee Master menu');
 // Nothing is read for a login that may not delete: the database is never asked.
 const service=createEmployeeDelete({query:async()=>{throw new Error('must not query');},connect:async()=>{throw new Error('must not connect');}});
 for(const actor of ['manishchadda','head.office']){
  await assert.rejects(service.employeeDeletes(login(actor)),{status:403});
  for(const action of ['check','request','verify','cancel'])await assert.rejects(service.employeeDeleteAction(login(actor),{action,ids:[lineId],reason:'Duplicate line',batch:lineId,otp:'123456'}),{status:403});
 }
 await assert.rejects(service.employeeDeleteAction(login('viratsingh'),{action:'erase'}),{status:400,message:'This action is not known.'});
 await assert.rejects(service.employeeDeleteAction(login('viratsingh'),{action:'verify',batch:lineId,otp:'12345'}),{status:400,message:/6-digit OTP/});
 await assert.rejects(service.employeeDeleteAction(login('viratsingh'),{action:'check',ids:['not-an-id']}),{status:400});
});

test('the reason is written, and the message names every employee with the OTP in its last part',()=>{
 assert.equal(cleanDeleteReason('  Duplicate   line '),'Duplicate line');
 for(const bad of ['','ok','12345 678','x'.repeat(201)])assert.throws(()=>cleanDeleteReason(bad),{status:400});
 const rows=Array.from({length:30},(_,index)=>({employee_code:'CMLL'+(9000+index),employee_name:'Sample Person '+index,site_name:'Majri OB',designation:'Volvo Driver',status_text:'ACTIVE',what:'Employee Master line'}));
 const one=deleteOtpMessages({rows:rows.slice(0,1),otp:'482913',requestedBy:'Virat Singh',reason:'Duplicate line'});
 assert.equal(one.length,1);
 for(const words of ['PERMANENT DELETE','1 employee · asked by Virat Singh','Reason: Duplicate line','1. CMLL9000 · Sample Person 0','Majri OB · Volvo Driver · Status ACTIVE','Erased: Employee Master line','OTP: 482913','Valid for 15 minutes','cannot be undone'])assert.ok(one[0].includes(words),words);
 const many=deleteOtpMessages({rows,otp:'482913',requestedBy:'Virat Singh',reason:'Duplicate line',max:900});
 assert.ok(many.length>1&&many.every(part=>part.length<=4096));
 assert.deepEqual(many.map(part=>part.includes('OTP: 482913')),[...Array(many.length-1).fill(false),true]);
 assert.ok(many.at(-1).endsWith(`(part ${many.length} of ${many.length})`));
 for(const row of rows)assert.equal(many.filter(part=>part.includes(row.employee_code+' ·')).length,1,row.employee_code);
});

test('the three old ways that deleted an employee without any OTP are closed, for every login',async()=>{
 const never={query:async()=>{throw new Error('must not query');},connect:async()=>{throw new Error('must not connect');}};
 const closed={status:410,message:DELETE_ONLY_HERE};
 const register=createEmployeeMasterRegister(never);
 for(const actor of ['head.office','viratsingh','mohitchadda']){
  await assert.rejects(register.removeEmployeeMasterRegister(login(actor),lineId,{version:3,reason:'Duplicate line'}),closed);
  await assert.rejects(register.deleteAllEmployeeMasterBankDetails(login(actor),{confirmation:'DELETE ALL'}),closed);
  await assert.rejects(createService(never).permanentDeleteCompletedEmployee(login(actor),lineId),closed);
 }
 // The generic record delete still removes a draft joining form, never an employee.
 const rows=status=>[{id:lineId,kind:'employees',version:1,status,code:'CMLL7001',name:'Sample',data:{},created_by:'head.office'}],statements=[];
 const db=status=>({release(){},query:async sql=>{statements.push(sql.trim().split(/\s+/)[0]);return sql.startsWith('SELECT r.* FROM hr_records')?{rows:rows(status)}:{rows:[],rowCount:0};}});
 for(const status of ['ACTIVE','APPROVED','INACTIVE']){
  const connection=db(status);
  await assert.rejects(createDeletion({query:connection.query,connect:async()=>connection}).deleteRecords(login('head.office'),'employees',{records:[{id:lineId,version:1}]}),closed,status);
 }
 assert.equal(statements.includes('DELETE'),false);
 const draft=db('DRAFT');
 assert.deepEqual(await createDeletion({query:draft.query,connect:async()=>draft}).deleteRecords(login('head.office'),'employees',{records:[{id:lineId,version:1}]}),{deleted:1});
});

test('the edit form never offers Remove, and the list tells only the RHR that they may delete',async()=>{
 const siteId='20000000-0000-4000-8000-000000000008';
 const entry={name:'SAMPLE',version:3,siteCode:'WCL-SASTI',edit_data:{employeeId:'CMLL7001'}};
 const service=createEmployeeMasterRegister({query:async sql=>sql.includes("kind='sites'")?{rows:[{id:siteId,code:'WCL-SASTI'}]}:{rowCount:1,rows:[entry]}});
 assert.equal((await service.employeeMasterRegisterDetails(login('head.office'),lineId,true)).canRemove,false);
});

test('the delete route is not set in User Access, and it reaches the service only for a signed-in login',async()=>{
 assert.equal(routeNeed('POST','/api/employee-delete',{}),null,'the two names and the OTP are the control');
 const got=[];
 const server=createApi({query:async()=>({}),allowedOrigin:'https://hr.test',authenticate:async()=>login('viratsingh'),
  service:{employeeDeletes:async profile=>{got.push(['GET',profile.actor]);return {batches:[]};},employeeDeleteAction:async(profile,input)=>{got.push(['POST',profile.actor,input]);return {rows:[]};}}}).listen(0);
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/employee-delete`,headers={'Content-Type':'application/json',Authorization:'Bearer '+'a'.repeat(43)};
  assert.equal((await fetch(url,{headers})).status,200);
  assert.equal((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'check',ids:[lineId]})})).status,200);
  assert.deepEqual(got,[['GET','viratsingh'],['POST','viratsingh',{action:'check',ids:[lineId]}]]);
  assert.notEqual((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,200,'not without a sign-in');
 }finally{server.close();}
});

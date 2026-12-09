import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';
import {createDeletion} from './deletion.mjs';
import {selfOnly} from './modules.mjs';

/* Security audit of 8 December 2026. Each test sends the request the audit describes and expects it refused.
   An employee login has only the Leave / OD / Gatepass menu; an HR login has the other menus too. */
const employee={actor:'worker1',name:'Worker One',permissions:{application:'HR',leaveOnly:true,site:'WCL-SASTI',hrDesktopAccess:['Leave / OD / Gatepass']}};
const hr={actor:'sitehr',name:'Site HR',permissions:{application:'HR',site:'WCL-SASTI',hrDesktopAccess:['Leave / OD / Gatepass','Employee Master','Employee Onboarding','Master Configuration']}};
const id='00000000-0000-4000-8000-0000000000aa',siteId='00000000-0000-4000-8000-0000000000bb';
const neverDb={connect:async()=>assert.fail('must be refused before the database is opened'),query:async()=>assert.fail('must be refused before any query')};

test('an employee login is self-service; an HR login is not',()=>{
 assert.equal(selfOnly(employee),true);assert.equal(selfOnly({permissions:{hrDesktopAccess:['Leave / OD / Gatepass']}}),true);assert.equal(selfOnly(hr),false);
});

test('finding 5: an employee login cannot use Delete all for leave or OD',async()=>{
 const deletion=createDeletion(neverDb),input={siteId,confirmation:'DELETE ALL LEAVE RECORDS',records:[{id,version:1}]};
 await assert.rejects(deletion.deleteLeavePreview(employee,input),{status:403});
 await assert.rejects(deletion.deleteLeaveRecords(employee,input),{status:403});
 await assert.rejects(deletion.deleteOdPreview(employee,input),{status:403});
 await assert.rejects(deletion.deleteOdRecords(employee,{...input,confirmation:'DELETE ALL OD RECORDS'}),{status:403});
});

test('finding 5: an employee login deletes only its own request, and never a pending or approved one',async()=>{
 const run=async(row,profile=employee)=>{const sql=[];const db={release(){},async query(s){sql.push(s);if(s.startsWith('SELECT r.* FROM hr_records'))return {rows:[{id,version:1,kind:'outDutyRequests',code:'OD-1',name:'x',data:{},...row}],rowCount:1};if(s.startsWith('SELECT id FROM hr_records'))return {rows:[{id:siteId}]};return {rows:[],rowCount:0};}};
  const deletion=createDeletion({connect:async()=>db,query:db.query});
  try{await deletion.deleteRecords(profile,'outDutyRequests',{records:[{id,version:1}]});return {deleted:sql.some(s=>s.startsWith('DELETE FROM hr_records'))};}catch(e){return {status:e.status,deleted:sql.some(s=>s.startsWith('DELETE FROM hr_records'))};}};
 assert.deepEqual(await run({status:'DRAFT',created_by:'colleague'}),{status:403,deleted:false});
 assert.deepEqual(await run({status:'APPROVED',created_by:'worker1'}),{status:409,deleted:false});
 assert.deepEqual(await run({status:'DRAFT',created_by:'worker1'}),{deleted:true});
 assert.deepEqual(await run({status:'APPROVED',created_by:'colleague'},hr),{deleted:true},'HR keeps today\'s single OD delete');
});

function requestService(record){
 const sql=[];const db={release(){},async query(s){sql.push(s);if(s.startsWith('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE'))return {rows:[record],rowCount:1};return {rows:[],rowCount:0};}};
 return {sql,service:createService({connect:async()=>db,query:db.query})};
}
test('finding 8: an employee login cannot change or submit a colleague\'s request',async()=>{
 for(const kind of ['leaveRequests','outDutyRequests','gatePasses']){
  const record={id,kind,version:1,status:'DRAFT',created_by:'colleague',data:{employeeId:'e1'}};
  const {service,sql}=requestService(record);
  await assert.rejects(service.save(employee,kind,{version:1,employeeId:'e1'},id),{status:403,message:/raised yourself/},kind);
  await assert.rejects(service.submit(employee,kind,id,1),{status:403,message:/raised yourself/},kind);
  assert.equal(sql.some(s=>/^(UPDATE|INSERT INTO) hr_records/.test(s)),false);
 }
});
test('finding 8: an employee login cannot move its own request to another employee',async()=>{
 const {service}=requestService({id,kind:'leaveRequests',version:1,status:'DRAFT',created_by:'worker1',data:{employeeId:'e1'}});
 await assert.rejects(service.save(employee,'leaveRequests',{version:1,employeeId:'e2'},id),{status:403,message:/only for yourself/});
});

test('finding 14: an employee login cannot reserve an employee number or look one up by Aadhaar',async()=>{
 await assert.rejects(createService(neverDb).nextEmployeeCode(employee,{aadhaar:'234500000009',company:'CMLL'}),{status:403});
});

test('finding 7: only an HR login that issues letters may e-mail one, at most 30 an hour, each on record',async()=>{
 const writes=[];const service=createService({query:async(s,v)=>{writes.push([s,v]);return {rows:[]};}});
 assert.throws(()=>service.letterSender(employee),{status:403});
 assert.throws(()=>service.letterSender({actor:'pm',permissions:{hrDesktopAccess:['Approval Management']}}),{status:403});
 for(let n=0;n<30;n++)service.letterSender(hr);
 assert.throws(()=>service.letterSender(hr),{status:429});
 await service.letterSent(hr,{to:'a@b.in',fileName:'offer.pdf',code:'EMP-1',kind:'offer'});
 assert.deepEqual(writes.at(-1)[1],['sitehr',{to:'a@b.in',fileName:'offer.pdf',code:'EMP-1',kind:'offer'}]);assert.match(writes.at(-1)[0],/'EMAIL_LETTER'/);
});

/* ---- second release, 9 December 2026: findings 6, 10, 13 and 15 (15 is tested in dat-rectification / dat-deputation tests) ---- */
import {beforeNewOtp,beforeOtpCheck,wrongSoFar,OTP_MAX_WRONG,OTP_RESEND_SECONDS} from './otp-limits.mjs';
import {createAttendance} from './attendance.mjs';
import {createTelegram} from './telegram.mjs';

test('finding 6: one Resend a minute, wrong tries carried across Resend, the OTP closed after 15',()=>{
 const now=Date.parse('2026-12-09T10:00:00Z'),at=seconds=>new Date(now-seconds*1000).toISOString();
 assert.equal(beforeNewOtp(undefined,false,now),0,'the first OTP');
 assert.throws(()=>beforeNewOtp({requestedAt:at(20),wrongTotal:2},true,now),{status:429,message:/Wait 40 seconds/});
 assert.equal(beforeNewOtp({requestedAt:at(OTP_RESEND_SECONDS),wrongTotal:7},true,now),7,'after a minute, with the wrong tries kept');
 assert.equal(beforeNewOtp({requestedAt:at(5),wrongTotal:14},false,now),0,'an OTP of an earlier step neither waits nor counts');
 assert.throws(()=>beforeNewOtp({requestedAt:at(600),wrongTotal:OTP_MAX_WRONG},true,now),{status:429,message:/Director must approve it directly/});
 assert.throws(()=>beforeOtpCheck({wrongTotal:OTP_MAX_WRONG}),{status:429});
 assert.doesNotThrow(()=>beforeOtpCheck({wrongTotal:OTP_MAX_WRONG-1}));
 assert.equal(wrongSoFar({}),0,'an OTP saved before this release starts at zero');
});

test('finding 10: a site-limited login checks the calendar only of an employee at its own sites',async()=>{
 const mySite='11111111-1111-4111-8111-111111111111',otherSite='22222222-2222-4222-8222-222222222222';
 const run=async(profile,{mine,site=''})=>{const sql=[];
  const pool={async query(s,v){sql.push(s);
   if(s.startsWith("SELECT id FROM hr_records WHERE kind='sites'"))return {rows:[{id:mySite}]};
   if(s.startsWith("SELECT id::text FROM hr_records WHERE kind='sites'"))return {rows:[{id:v[0]}]};
   if(s.startsWith("SELECT 1 FROM hr_records e WHERE e.kind='employees'")){assert.deepEqual(v,['CMLL19648',[mySite]]);return {rows:mine?[{}]:[]};}
   return {rows:[]};}};
  const params=new URLSearchParams({code:'CMLL19648',from:'2026-12-01',to:'2026-12-05',site});
  try{await createAttendance(pool,{bridgeKey:'k'.repeat(40)}).attendanceApi(profile,'calendar-check','GET',{},params);return {reached:sql.some(s=>s.includes("AS source"))};}
  catch(e){return {status:e.status,message:e.message,reached:sql.some(s=>s.includes("AS source"))};}};
 const siteHr={actor:'sitehr',login:'sitehr',permissions:{application:'HR',site:'WCL-SASTI',hrDesktopAccess:['Employee Master','Attendance Management']}};
 const headOffice={actor:'ho',permissions:{application:'HR',site:'All Sites',hrDesktopAccess:['Employee Master','Attendance Management']}};
 const refused=await run(siteHr,{mine:false});
 assert.equal(refused.status,403);assert.match(refused.message,/No employee with this number is at a site assigned to your login/);assert.equal(refused.reached,false,'nothing of the employee is read');
 const otherSiteAsked=await run(siteHr,{mine:true,site:otherSite});
 assert.equal(otherSiteAsked.status,403);assert.equal(otherSiteAsked.reached,false);
 assert.equal((await run(siteHr,{mine:true})).reached,true,'its own employee: as before');
 assert.equal((await run(siteHr,{mine:true,site:mySite})).reached,true);
 assert.equal((await run(headOffice,{mine:false})).reached,true,'an all-sites login: as before');
});

test('finding 13: the switched-off joining OTP cannot be entered',async()=>{
 const sql=[];const db={release(){},async query(s){sql.push(s);return {rows:[],rowCount:0};}};
 const service=createTelegram({query:db.query,connect:async()=>db});
 await assert.rejects(service.telegramApi(hr,'joining-approval/verify','POST',{draftId:'d1',otp:'123456'}),{status:410,message:/switched off/});
 assert.equal(sql.some(s=>s.includes('FOR UPDATE')||s.startsWith('UPDATE')),false,'no saved OTP is read or changed');
});

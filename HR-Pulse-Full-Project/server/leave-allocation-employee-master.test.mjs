// Leave Allocation takes anyone in the Employee Master (owner, 6 Dec 2026: "YES NO BALANCE= ABSENT ... MAKE IT VERY SIMPLE
// IF A PERSON HAS 15 LEAVE BALANCE AND HE USES 12 THEN NO ABSENT TO HIM"). Pulse-II pays leave only from the PL balance
// kept in Leave Allocation. Until this change a balance could be saved only for a joining record (60 of them) and not
// for an Employee Master line (10,985 of them): all 98 lines HR uploaded on 20 Nov stayed drafts with
// "Employee: no active record matches", so nobody had a balance and every leave day would have been Absent.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importWithDrafts,resolveImportReferences} from './import-drafts.mjs';
import {createService} from './service.mjs';
import {registerEmployeeKinds} from './request-employees.mjs';
import {scopeSql} from './scope.mjs';

const lineId='66670000-0000-4000-8000-000000000001',secondLine='66670000-0000-4000-8000-000000000002';
const siteId='77770000-0000-4000-8000-000000000001',otherSite='77770000-0000-4000-8000-000000000002';
const typeId='88880000-0000-4000-8000-000000000001',periodId='99990000-0000-4000-8000-000000000001';
const line=(extra={})=>({id:lineId,name:'STAFF ONE',site_id:siteId,company_id:'',data:{employeeId:'CMPL06667',status:'ACTIVE'},...extra});
const allSites={actor:'hr',permissions:{hrDesktopAccess:['Master Configuration','Holiday & Leave']}};
const oneSite={actor:'sitehr',permissions:{hrDesktopAccess:['Master Configuration','Holiday & Leave'],site:'gauri pauni oc',adminLevel:'Site Admin'}};
const balance={name:'PL balance as on 1 Nov 2026',employeeId:lineId,leaveTypeId:typeId,periodId,allocated:15};

/** A database that holds Employee Master lines, the PL type, the 2026 leave period and no joining record. */
function database({lines=[line()],sites=[siteId]}={}){
 const calls=[];
 const query=async(sql,args=[])=>{
  calls.push([sql,args]);
  if(sql.startsWith('SELECT * FROM hr_records WHERE id=$1 AND kind=$2')){
   if(args[1]==='leaveTypes')return {rows:[{id:typeId,kind:'leaveTypes',code:'PL',data:{maxDaysPerPeriod:366}}],rowCount:1};
   if(args[1]==='leavePeriods')return {rows:[{id:periodId,kind:'leavePeriods',code:'LP-2026',data:{fromDate:'2026-01-01',toDate:'2026-12-31'}}],rowCount:1};
   return {rows:[],rowCount:0};
  }
  if(sql.includes('FROM hr_employee_master_register r')){const rows=lines.filter(row=>row.id===args[0]);return {rows,rowCount:rows.length};}
  if(sql.includes('FROM hr_employee_master_register'))return {rows:lines,rowCount:lines.length};
  if(sql.includes("kind='sites' AND (lower(code)=ANY($1)"))return {rows:sites.map(id=>({id})),rowCount:sites.length};
  if(sql.startsWith('INSERT INTO hr_records'))return {rows:[{id:args[0],kind:args[1],code:args[2],name:args[3],data:args[4],status:args[5],version:1}],rowCount:1};
  if(sql.includes('WHERE kind=$1 AND (lower(code)=lower($2)')){const id={leaveTypes:typeId,leavePeriods:periodId}[args[0]];return {rows:id?[{id}]:[],rowCount:id?1:0};}
  return {rows:[],rowCount:0};
 };
 return {calls,query,connect:async()=>({query,release(){}})};
}

test('Leave Allocation is one of the forms that take an Employee Master line',()=>{
 assert.deepEqual([...registerEmployeeKinds],['leaveRequests','outDutyRequests','leaveAllocations']);
});

test('a PL balance is saved for a person who is only an Employee Master line',async()=>{
 const db=database(),row=await createService(db).save(allSites,'leaveAllocations',balance);
 assert.equal(row.kind,'leaveAllocations');
 assert.equal(row.status,'ACTIVE');
 assert.equal(row.data.employeeId,lineId);
 assert.equal(row.data.name,'STAFF ONE');
 assert.equal(row.data.allocated,15);
 assert.ok(db.calls.some(([sql])=>sql.includes('FROM hr_employee_master_register r')&&sql.includes('FOR UPDATE OF r')),'the line is found and held while the balance is saved');
});

test('a person who left, or an id nobody holds, is still refused',async()=>{
 await assert.rejects(createService(database({lines:[line({data:{employeeId:'CMPL06667',status:'LEFT'}})]})).save(allSites,'leaveAllocations',balance),/Employee ID is not active/);
 await assert.rejects(createService(database({lines:[]})).save(allSites,'leaveAllocations',balance),/Employee ID is not active/);
});

test('a site HR saves balances for the people of the own site only',async()=>{
 const own=await createService(database()).save(oneSite,'leaveAllocations',balance);
 assert.equal(own.data.employeeId,lineId);
 await assert.rejects(createService(database({lines:[line({site_id:otherSite})]})).save(oneSite,'leaveAllocations',balance),error=>error.status===403&&/outside your assigned Pulse site/.test(error.message));
});

test('a site HR sees the balances kept against the Employee Master lines of the own site',()=>{
 assert.match(scopeSql('r','$1'),/r\.kind IN \('leaveRequests','outDutyRequests','leaveAllocations'\) AND EXISTS\(SELECT 1 FROM hr_employee_master_register request_employee/);
});

test('the Leave Allocation form lists the complete Employee Master, as the Leave form does',async()=>{
 const config=await createService(database()).config(allSites);
 const employee=kind=>config.modules[kind].fields.find(field=>field.key==='employeeId').reference;
 assert.equal(employee('leaveAllocations'),'requestEmployees');
 assert.equal(employee('leaveRequests'),'requestEmployees');
 assert.equal(employee('leaveEncashments'),'employees','encashment is unchanged');
});

test('Excel upload: the Employee column is matched by number against the Employee Master (CMLL6667 = CMPL06667)',async()=>{
 const resolved=await resolveImportReferences(database(),'leaveAllocations',{code:'A1',name:'PL balance',employeeId:'CMLL6667',leaveTypeId:'PL',periodId:'LP-2026',allocated:'15'});
 assert.equal(resolved.employeeId,lineId);
 assert.equal(resolved.leaveTypeId,typeId);
 assert.equal(resolved.periodId,periodId);
 assert.equal(resolved.siteId,undefined,'a balance carries no site of its own');
});

test('Excel upload: a blank Name is filled with the employee\'s ID and name; a typed Name is kept',async()=>{
 const row={code:'A1',employeeId:'6667',leaveTypeId:'PL',periodId:'LP-2026',allocated:'15'};
 assert.equal((await resolveImportReferences(database(),'leaveAllocations',{...row,name:'  '})).name,'CMPL06667 · STAFF ONE');
 assert.equal((await resolveImportReferences(database(),'leaveAllocations',row)).name,'CMPL06667 · STAFF ONE');
 assert.equal((await resolveImportReferences(database(),'leaveAllocations',{...row,name:'PL balance as on 1 Nov 2026'})).name,'PL balance as on 1 Nov 2026');
});

test('Excel upload: every row is saved, and the Employee Master is read once for the whole sheet',async()=>{
 const db=database({lines:[line(),line({id:secondLine,name:'STAFF TWO',data:{employeeId:'CMLL18726',status:'ACTIVE'}})]}),saved=[];
 const rows=[{name:'PL balance',employeeId:'6667',leaveTypeId:'PL',periodId:'LP-2026',allocated:15},{name:'PL balance',employeeId:'CMPL18726',leaveTypeId:'PL',periodId:'LP-2026',allocated:12},{name:'PL balance',employeeId:'CMLL 6667',leaveTypeId:'PL',periodId:'LP-2026',allocated:3}];
 const result=await importWithDrafts(db,allSites,'leaveAllocations',rows,async input=>{saved.push(input.employeeId);});
 assert.deepEqual(result,{imported:3,drafts:0,ready:3});
 assert.deepEqual(saved,[lineId,secondLine,lineId]);
 assert.equal(db.calls.filter(([sql])=>sql.includes('FROM hr_employee_master_register')).length,1);
});

test('Excel upload: a number nobody holds, or one two sites hold, stays a draft that says why',async()=>{
 const issues=async(lines,employeeId)=>{const db=database({lines});await importWithDrafts(db,allSites,'leaveAllocations',[{name:'PL balance',employeeId,leaveTypeId:'PL',periodId:'LP-2026',allocated:5}],async()=>{});return db.calls.filter(([sql])=>sql.startsWith('INSERT INTO hr_records')).map(([,args])=>args[4].__importIssue);};
 assert.deepEqual(await issues([line()],'CMLL99999'),['Employee ID: no active record matches CMLL99999']);
 assert.deepEqual(await issues([line(),line({id:secondLine,site_id:otherSite})],'CMLL6667'),['Employee ID: multiple records match CMLL6667; use the unique code']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmployeeMasterUpdate,lineChanges} from './employee-master-update.mjs';
import {readEmployeeMasterUpdateSheets} from './employee-master-update-sheet.mjs';

const admin = {actor:'hr-test',permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}};
const hours = [8,9,10,11,12];

test('the update workbook: columns by heading; Status and Region are not read', () => {
  // The layout of Majri OB's "502 Contract Employees" sheet (1 Dec 2026): a blank heading over the CMPL copy of the ID,
  // "24" where the email and status were never filled.
  const {entries,problems,sheets} = readEmployeeMasterUpdateSheets([{name:'Majri OB Contract',rows:[
    ['Serial No','EMPLOYEE ID','','A-FORM NO','NAME','REGION','SITE / OFFICE','DEPARTMENT','DESIGNATION','CATEGORY','REPORTING TO','CONTACT','EMAIL','STATUS','WORKING HOURS','SALARY SCHEME','SKILL'],
    [1,'CMLL17239','CMPL17239',2351,'AAKASH DWIVEDI','WCL','Majri OB','MAINTENANCE/TIPPER','TYRE HELPER','Contract','Sappa Lovaraju',8770329416,24,24,'12 hours','Non-HPC Salary',''],
    [2,'','','','NOBODY','WCL','Majri OB','','','','','','','','','',''],
    [],
  ]}]);
  assert.deepEqual(entries,[{sheet:'Majri OB Contract',row:2,employeeId:'CMLL17239',site:'Majri OB',values:{
    name:'AAKASH DWIVEDI',department:'MAINTENANCE/TIPPER',designation:'TYRE HELPER',category:'Contract',reportingTo:'Sappa Lovaraju',
    contact:'8770329416',email:'24',workingHours:'12 hours',aFormNo:'2351',salaryScheme:'Non-HPC Salary'}}]);
  assert.deepEqual(problems.map(line=>[line.row,line.reason]),[[3,'No Employee ID on this row']]);
  assert.deepEqual(sheets[0].ignored,['Serial No','REGION','STATUS']);
  assert.match(readEmployeeMasterUpdateSheets([{name:'Notes',rows:[['Remark'],['x']]}]).sheets[0].note,/No Employee ID heading/);
});

test('a blank or unreadable cell never overwrites; case and spacing are not a change', () => {
  const {changes,ignored} = lineChanges(
    {name:'Aakash  Dwivedi',department:'maintenance/tipper',designation:'HELPER',contact:'+91 87703 29416',email:'old@x.in',workingHours:'12 hours',aFormNo:''},
    {name:'AAKASH DWIVEDI',department:'MAINTENANCE/TIPPER',designation:'TYRE HELPER',contact:'24',email:'24',workingHours:'7 hours',aFormNo:'2351',category:''},hours);
  assert.deepEqual(changes.map(change=>[change.field,change.from,change.to]),[['designation','HELPER','TYRE HELPER'],['aFormNo','','2351']]);
  assert.equal(ignored.length,3);
  assert.match(ignored.join('|'),/Contact "24".*Email "24".*Working Hours "7 hours"/);
  assert.deepEqual(lineChanges({contact:'8770329416'},{contact:'08770329416',email:'a.b@gmail.com'},hours).changes.map(change=>change.field),['email']);
});

const line = (id,employeeId,name,site,data={},sources=[]) => ({id,name,site_code:site,employee_id:employeeId,data:{employeeId,name,...data},sources});
const register = [
  line('10000000-0000-4000-8000-000000000001','CMLL101','RAM KUMAR','WCL-MAJRI',{designation:'HELPER',workingHours:'12 hours'},[{label:'x',fields:[['A FORM NO','55']]}]),
  line('10000000-0000-4000-8000-000000000002','CMLL102','SITA DEVI','WCL-MAJRI',{designation:'CLERK'}),
  line('10000000-0000-4000-8000-000000000003','CMLL103','AT SASTI','WCL-SASTI'),
  line('10000000-0000-4000-8000-000000000004','CMLL104','ANOTHER PERSON','WCL-MAJRI'),
  line('10000000-0000-4000-8000-000000000005','CMLL105','TWIN ONE','WCL-MAJRI'),
  line('10000000-0000-4000-8000-000000000006','CMPL105','TWIN TWO','WCL-MAJRI'),
  line('10000000-0000-4000-8000-000000000007','CMLL108','NOT IN FILE','WCL-MAJRI',{status:'ACTIVE'}),
];
const joined = [{id:'20000000-0000-4000-8000-000000000001',name:'JOINED MAN',employee_id:'CMLL106'}];
const sites = [{id:'30000000-0000-4000-8000-000000000001',code:'WCL-MAJRI',name:'Majri OC'},{id:'30000000-0000-4000-8000-000000000002',code:'WCL-SASTI',name:'Sasti'}];
function database() {
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows:sites};
    if (sql.startsWith("SELECT data->>'employeeId' AS id")) return {rows:[...register.map(r=>({id:r.employee_id,source:'register'})),...joined.map(r=>({id:r.employee_id,source:'employees'})),{id:'CMLL109',source:'employeeCodes'}]};
    if (sql.includes('FROM hr_employee_master_register WHERE')) return {rows:register};
    if (sql.includes("FROM hr_records e WHERE e.kind='employees'")) return {rows:joined};
    return {rows:[],rowCount:1};
  }};
  return {statements,pool:{connect:async()=>db,query:async()=>({rows:[]})}};
}
const rows = [
  {employeeId:'CMPL101',site:'Majri OB',sheet:'S',row:2,values:{name:'RAM KUMAR',designation:'TYRE HELPER',aFormNo:'55',workingHours:'9 hours',email:'24'}},
  {employeeId:'CMLL102',site:'Majri OB',sheet:'S',row:3,values:{name:'SITA DEVI',designation:'clerk'}},
  {employeeId:'CMLL103',site:'Majri OB',sheet:'S',row:4,values:{name:'AT SASTI',designation:'X'}},
  {employeeId:'CMLL104',site:'Majri OB',sheet:'S',row:5,values:{name:'RAMESH YADAV',designation:'X'}},
  {employeeId:'CMLL105',site:'Majri OB',sheet:'S',row:6,values:{name:'TWIN ONE'}},
  {employeeId:'CMLL106',site:'Majri OB',sheet:'S',row:7,values:{name:'JOINED MAN'}},
  {employeeId:'CMLL107',site:'Majri OB',sheet:'S',row:8,values:{name:'NEW MAN',department:'HSD',workingHours:'12 hours'}},
  {employeeId:'CMLL107',site:'Majri OB',sheet:'S',row:9,values:{name:'New  Man',department:'hsd',workingHours:'12 hours'}},
  {employeeId:'CMLL109',site:'Majri OB',sheet:'S',row:10,values:{name:'RESERVED'}},
  {employeeId:'CMLL110',site:'Majri OB',sheet:'S',row:11,values:{name:'TWO A'}},
  {employeeId:'CMPL110',site:'Majri OB',sheet:'S',row:12,values:{name:'TWO B'}},
  {employeeId:'CMLL111',site:'Sasti OB',sheet:'S',row:13,values:{name:'WRONG SHEET SITE'}},
];

test('the preview matches by Employee ID, holds what it cannot place and writes nothing', async()=>{
  const {pool,statements} = database();
  const result = await createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{rows,siteCode:'WCL-MAJRI'});
  assert.equal(result.applied,false);
  assert.deepEqual([result.rows,result.people,result.duplicates,result.updated,result.added,result.same],[12,10,2,1,1,1]);
  assert.deepEqual(result.updatedList[0].changes.map(change=>[change.field,change.from,change.to]),[['designation','HELPER','TYRE HELPER'],['workingHours','12 hours','9 hours']]);
  assert.deepEqual(result.held,{twoValues:1,twoLines:1,otherSite:2,otherName:1,joined:1,notFound:1});
  assert.equal(result.lists.otherName[0].detail,'Employee Master: ANOTHER PERSON');
  assert.match(result.lists.otherSite.map(item=>item.detail).join('|'),/at Sasti OB.*Employee Transfer.*sheet says Sasti OB/);
  assert.equal(result.lists.twoValues[0].employeeId,'CMLL110');
  assert.match(result.lists.notFound[0].detail,/reserved/);
  assert.deepEqual(result.addedList,[{employeeId:'CMLL107',name:'NEW MAN',site:'Majri OB',department:'HSD',designation:''}]);
  assert.match(result.ignoredList[0].detail,/Email "24"/);
  assert.deepEqual(result.notInFileList,[{employeeId:'CMLL108',name:'NOT IN FILE',status:'ACTIVE'}]);
  assert.equal(statements.some(({sql})=>/^\s*(UPDATE|INSERT|DELETE|LOCK)/i.test(sql)),false);
  assert.equal(statements.at(-1).sql,'ROLLBACK');
});

test('apply writes the changed fields only, one audit line per line with before and after, in one transaction', async()=>{
  const {pool,statements} = database();
  const result = await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{rows,siteCode:'WCL-MAJRI',apply:true,file:'Majri.xlsx'});
  assert.equal(result.applied,true);
  assert(statements.some(({sql})=>sql.startsWith('LOCK TABLE')));
  const update = statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register'));
  const [patch] = JSON.parse(update.params[0]);
  assert.deepEqual(patch.patch,{designation:'TYRE HELPER',workingHours:'9 hours'});
  assert.deepEqual(patch.detail.before,{designation:'HELPER',workingHours:'12 hours'});
  assert.equal(patch.detail.file,'Majri.xlsx');
  assert(statements.some(({sql})=>sql.includes("SELECT $2,'UPDATE','employeeMasterRegister'")));
  const insert = statements.find(({sql})=>sql.includes('INSERT INTO hr_employee_master_register'));
  const [added] = JSON.parse(insert.params[0]);
  assert.deepEqual([added.data.employeeId,added.data.status,added.data.department,added.site_code],['CMLL107','ACTIVE','HSD','WCL-MAJRI']);
  assert(statements.some(({sql})=>sql.includes("'EXCEL_UPDATE'")));
  assert.equal(statements.at(-1).sql,'COMMIT');
});

test('no site chosen: existing lines anywhere in the login\'s sites update, nobody is added', async()=>{
  const {pool} = database();
  const result = await createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{rows:rows.slice(0,3).concat(rows[6])});
  // CMLL103 is at Sasti in Employee Master while the sheet says Majri: held, never moved.
  assert.deepEqual([result.updated,result.same,result.added,result.held.notFound,result.held.otherSite,result.notInFile],[1,1,0,1,1,0]);
});

test('bad input is refused', async()=>{
  const {pool} = database();
  const service = createEmployeeMasterUpdate(pool);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{rows:[]}),/1 to 15,000/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{rows:[{employeeId:'CMLL6665/1',values:{}}]}),/valid Employee ID/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{rows:[{employeeId:'CMLL1',values:{status:'LEFT'}}]}),/invalid value/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{rows:[{employeeId:'CMLL1',values:{}}],siteCode:'NCL-JAYANT'}),/assigned locations/);
  await assert.rejects(service.updateEmployeeMasterFromExcel({actor:'x',permissions:{hrDesktopAccess:['Employee Master']}},{rows:[{employeeId:'CMLL1',values:{}}]}),/access are required/);
});

// Owner, 2 Dec 2026: "add camp/non-camp column in employee master". The sheet's Camp / Local column is read and stored as
// the joining form stores it (Camp / NonCamp), so the Mess Master reaches salary.
test('Camp / Non-Camp is read from the sheet and stored as Camp or NonCamp', () => {
  const {entries,sheets} = readEmployeeMasterUpdateSheets([{name:'Majri',rows:[['EMPLOYEE ID','NAME','CAMP / LOCAL'],['CMLL101','RAM KUMAR','Local'],['CMLL102','SITA DEVI','Non-local']]}]);
  assert.deepEqual(entries.map(entry=>entry.values.accommodation),['Local','Non-local']);
  assert.deepEqual(sheets[0].used,['EMPLOYEE ID','NAME','CAMP / LOCAL']);
  assert.deepEqual(lineChanges({accommodation:''},{accommodation:'Local'},hours).changes.map(change=>[change.field,change.to]),[['accommodation','NonCamp']]);
  assert.deepEqual(lineChanges({accommodation:'NonCamp'},{accommodation:'non camp'},hours).changes,[],'the same value written another way is not a change');
  assert.deepEqual(lineChanges({accommodation:'NonCamp'},{accommodation:'CAMP'},hours).changes.map(change=>[change.from,change.to]),[['NonCamp','Camp']]);
  const bad = lineChanges({accommodation:'Camp'},{accommodation:'Hostel'},hours);
  assert.deepEqual(bad.changes,[]);
  assert.match(bad.ignored[0],/Camp \/ Non-Camp "Hostel"/);
});

// Owner, 2 Dec 2026: "add mess plan column in employee master".
test('Mess Plan is read from the sheet as a plan code of the Mess Master', () => {
  const {entries} = readEmployeeMasterUpdateSheets([{name:'Jayant',rows:[['EMPLOYEE ID','NAME','MESS PLAN'],['CMLL101','RAM KUMAR','d150']]}]);
  assert.equal(entries[0].values.messPlan,'d150');
  assert.deepEqual(lineChanges({messPlan:''},{messPlan:'d150'},hours).changes.map(change=>[change.field,change.to]),[['messPlan','D150']]);
  assert.deepEqual(lineChanges({messPlan:'D150'},{messPlan:'₹150 per day'},hours).changes,[]);
  const saved = {sites:[],plans:[{id:'P1',t:'day',r:90,label:'₹90 per day'}]};
  assert.deepEqual(lineChanges({},{messPlan:'p1'},hours,saved).changes.map(change=>change.to),['P1'],'the saved master names the plans');
  const bad = lineChanges({messPlan:'D113'},{messPlan:'Lunch'},hours);
  assert.deepEqual(bad.changes,[]);
  assert.match(bad.ignored[0],/Mess Plan "Lunch" is not a plan/);
});

// Owner, 3 Dec 2026: "specific import button for specific salary details". The Salary Details tab's Excel, read back.
test('Import Salary Details reads only the salary columns of the Salary Details download', () => {
  const {entries,sheets} = readEmployeeMasterUpdateSheets([{name:'Salary Details',rows:[
    ['SERIAL NO','EMPLOYEE ID','NAME','SITE / OFFICE','CAMP / NON-CAMP','MESS PLAN','SALARY SCHEME','SKILL','MONTHLY GROSS SALARY','NON-HPC FIXED SALARY','DESIGNATION'],
    [1,'CMLL101','RAM KUMAR','Majri OB','Camp','','NON-HPC','C – Skilled','18,500','18500','FITTER'],
  ]}],'salary');
  assert.deepEqual(entries[0].values,{name:'RAM KUMAR',salaryScheme:'NON-HPC',skill:'C – Skilled',monthlyGrossSalary:'18,500',fixedSalary:'18500',accommodation:'Camp',messPlan:''});
  assert.deepEqual(sheets[0].ignored,['SERIAL NO','DESIGNATION']);
});

test('salary values: shown forms are not a change; bad values are noted, never written', () => {
  const current = {salaryScheme:'NON-HPC',skill:'C – Skilled',monthlyGrossSalary:18500,fixedSalary:18500};
  assert.deepEqual(lineChanges(current,{salaryScheme:'Non HPC',skill:'C – Skilled',monthlyGrossSalary:'18,500',fixedSalary:'₹ 18500'},hours).changes,[]);
  const {changes,ignored} = lineChanges(current,{salaryScheme:'HPC',skill:'D – Highly Skilled',monthlyGrossSalary:'21000',fixedSalary:'abc'},hours);
  assert.deepEqual(changes.map(change=>[change.field,change.from,change.to]),[['salaryScheme','NON-HPC','HPC'],['skill','C – Skilled','D'],['monthlyGrossSalary','18500','21000']]);
  assert.match(ignored.join('|'),/Non-HPC Fixed Salary "abc" is not an amount/);
  assert.match(lineChanges({},{salaryScheme:'Contract',skill:'Driver'},hours).ignored.join('|'),/not HPC, NON-HPC or SITE_STAFF.*not a skill category/);
});

test('Import Salary Details changes salary fields only, never the name, and adds nobody', async()=>{
  const {pool,statements} = database();
  const salaryRows = [
    {employeeId:'CMLL101',site:'Majri OB',sheet:'Salary Details',row:2,values:{name:'RAM KUMAR',salaryScheme:'NON-HPC',monthlyGrossSalary:'18500',accommodation:'Camp'}},
    {employeeId:'CMLL102',site:'Majri OB',sheet:'Salary Details',row:3,values:{name:'Sita  Devi',salaryScheme:'HPC',skill:'B'}},
    {employeeId:'CMLL104',site:'Majri OB',sheet:'Salary Details',row:4,values:{name:'RAMESH YADAV',salaryScheme:'HPC'}},
    {employeeId:'CMLL106',site:'Majri OB',sheet:'Salary Details',row:5,values:{name:'JOINED MAN',salaryScheme:'HPC'}},
    {employeeId:'CMLL107',site:'Majri OB',sheet:'Salary Details',row:6,values:{name:'NEW MAN',salaryScheme:'HPC'}},
  ];
  const result = await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{section:'salary',rows:salaryRows,siteCode:'WCL-MAJRI',apply:true,file:'salary.xlsx'});
  assert.deepEqual([result.updated,result.added,result.held.otherName,result.held.joined,result.held.notFound],[2,0,1,1,1]);
  assert.match(result.lists.notFound[0].detail,/Not in Employee Master/);
  const update = statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register'));
  const patches = JSON.parse(update.params[0]);
  assert.deepEqual(patches.map(item=>item.patch),[{salaryScheme:'NON-HPC',monthlyGrossSalary:'18500',accommodation:'Camp'},{salaryScheme:'HPC',skill:'B'}]);
  assert.equal(patches[0].detail.source,'Import Salary Details from Excel');
  assert.equal(statements.some(({sql})=>sql.includes('INSERT INTO hr_employee_master_register')),false);
  // A salary file cannot send the fields of Update from Excel.
  await assert.rejects(createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{section:'salary',rows:[{employeeId:'CMLL101',values:{designation:'X'}}]}),/invalid value/);
  await assert.rejects(createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{section:'family',rows:[{employeeId:'CMLL101',values:{}}]}),/Import Bank Details/);
});

test('Import Salary Details takes SITE_STAFF as its own Salary Scheme',()=>{
  const {changes}=lineChanges({salaryScheme:'NON-HPC'},{salaryScheme:'site staff'},hours);
  assert.deepEqual(changes.map(change=>[change.field,change.from,change.to]),[['salaryScheme','NON-HPC','SITE_STAFF']]);
});

test('a contract sheet\'s "Non-HPC Salary" is read as NON-HPC', () => {
  assert.deepEqual(lineChanges({},{salaryScheme:'Non-HPC Salary'},hours).changes.map(change=>change.to),['NON-HPC']);
});

// Owner, 12 Dec 2026: "while uploading everything at once, all tabs need to be updated at once".
test('one file updates Joining & Personal, Job & Posting, Salary and Bank Details together', async()=>{
  const {pool,statements} = database();
  const result = await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{siteCode:'WCL-MAJRI',apply:true,file:'all.xlsx',rows:[
    {employeeId:'CMLL101',sheet:'S',row:2,values:{name:'RAM KUMAR',designation:'FITTER',salaryScheme:'HPC',skill:'B',accountNo:'40721809015',ifscCode:'sbin0000504',
      'source:DATEOFBIRTH':'01-01-1990','source:AADHAARNO':'1234 5678 9012','source:PANNO':'wrong'}},
    {employeeId:'CMLL107',sheet:'S',row:3,values:{name:'NEW MAN',accountNo:'123','source:GENDER':'Male'}},
  ]});
  assert.deepEqual([result.updated,result.added],[1,1]);
  assert.match(result.ignoredList[0].detail,/PAN No\. "wrong" is not a PAN/);
  const patch = JSON.parse(statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register')).params[0])[0].patch;
  assert.deepEqual(patch,{designation:'FITTER',salaryScheme:'HPC',skill:'B',accountNo:'40721809015',ifscCode:'SBIN0000504',
    sourceOverrides:{DATEOFBIRTH:'01-01-1990',AADHAARNO:'123456789012'}});
  const added = JSON.parse(statements.find(({sql})=>sql.includes('INSERT INTO hr_employee_master_register')).params[0])[0].data;
  assert.equal(added.accountNo,'123');
  assert.equal('source:GENDER' in added,false);
  assert.deepEqual(added.sources[0].fields.find(([label])=>label==='Gender'),['Gender','Male']);
});

test('what a download sends back unchanged changes nothing, and a bank file changes bank only', async()=>{
  const current = {accountNo:'99',ifscCode:'SBIN0000504',skill:'Workman','source:AADHAARNO':'XXXX 9012','source:PANNO':'N/A'};
  assert.deepEqual(lineChanges(current,{...current},hours),{changes:[],ignored:[]});
  const {pool,statements} = database();
  await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{section:'bank',apply:true,rows:[{employeeId:'CMLL101',sheet:'S',row:2,values:{name:'RAM KUMAR',bankName:'SBI','source:PAYMENTMODE':'BANK'}}]});
  const patch = JSON.parse(statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register')).params[0])[0];
  assert.deepEqual(patch.patch,{bankName:'SBI',sourceOverrides:{PAYMENTMODE:'BANK'}});
  assert.equal(patch.detail.source,'Import Bank Details from Excel');
  await assert.rejects(createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{section:'bank',rows:[{employeeId:'CMLL101',values:{designation:'X'}}]}),/invalid value/);
});

test('Update from Excel fills a driving licence that is not on record and never changes one that is',()=>{
  const hours=[8,12];
  const filled=lineChanges({'source:DLNUMBER':'','source:DLVALIDUPTO':''},{'source:DLNUMBER':'mh34 20110045678','source:DLVALIDUPTO':'14-08-2020'},hours);
  assert.deepEqual(filled.changes.map(change=>[change.field,change.to]),[['source:DLNUMBER','MH34 20110045678'],['source:DLVALIDUPTO','14-08-2020']],'an expired date is recorded as it is');
  const held=lineChanges({'source:DLNUMBER':'MH34 2011','source:DLVALIDUPTO':'14-08-2026'},{'source:DLNUMBER':'MH34 2026','source:DLVALIDUPTO':'20-12-2046'},hours);
  assert.deepEqual(held.changes,[]);
  assert.equal(held.ignored.length,2);assert.match(held.ignored.join(' '),/Update licence \(RHR's OTP\)/);
  assert.deepEqual(lineChanges({'source:DLNUMBER':'MH34-2011','source:DLVALIDUPTO':'2026-08-14'},{'source:DLNUMBER':'mh34 2011','source:DLVALIDUPTO':'14-08-2026'},hours),{changes:[],ignored:[]},'the same licence written another way is no change');
  assert.match(lineChanges({'source:DLVALIDUPTO':''},{'source:DLVALIDUPTO':'5/1/19'},hours).ignored[0],/not a date read without guessing/);
  assert.match(lineChanges({'source:DLNUMBER':''},{'source:DLNUMBER':'AB'},hours).ignored[0],/not a DL number/);
});

// The one Import (owner, 23 Dec 2026, Employee-Master-Import-Export-Preview.html point 4, "Yes, build it").
test('a heading no column reads is pointed by hand: to a column, or kept as a column of its own', () => {
  const sheet = [{name:'S',rows:[['EMP CODE','NAME','GATE PASS NO','WORKER TYPE','STATUS','SHOE SIZE','AADHAR NUMBER'],['CMLL101','Ram','GP-1','Contract','ACTIVE','8','']]}];
  const plain = readEmployeeMasterUpdateSheets(sheet);
  assert.deepEqual(plain.entries[0].values,{name:'Ram'});
  assert.deepEqual(plain.extra,[]);
  const column = (read,heading) => read.sheets[0].mapping.find(one=>one.heading===heading);
  assert.deepEqual(column(plain,'GATE PASS NO'),{heading:'GATE PASS NO',key:'GATEPASSNO',to:'',filled:1,known:false,canKeep:true});
  assert.deepEqual([column(plain,'STATUS').known,column(plain,'STATUS').to,column(plain,'STATUS').canKeep],[true,'',undefined],'Status is never changed by a file, and is no column to keep');
  assert.equal(column(plain,'AADHAR NUMBER').known,true);
  // Pointing never moves a heading HR Pulse reads by itself, never makes an Employee ID, and Status stays out.
  const read = readEmployeeMasterUpdateSheets(sheet,'',{GATEPASSNO:'other',WORKERTYPE:'category',STATUS:'other',SHOESIZE:'employeeId',NAME:'department',AADHARNUMBER:'other'});
  assert.deepEqual(read.entries[0].values,{name:'Ram',category:'Contract','source:GATEPASSNO':'GP-1'});
  assert.deepEqual(read.extra,[{key:'GATEPASSNO',label:'GATE PASS NO'}]);
  assert.deepEqual([column(read,'GATE PASS NO').to,column(read,'GATE PASS NO').how,column(read,'WORKER TYPE').to,column(read,'WORKER TYPE').how,column(read,'SHOE SIZE').to],['Other imported columns','other','Category','pointed','']);
  assert.deepEqual(readEmployeeMasterUpdateSheets(sheet,'bank',{GATEPASSNO:'other'}).extra,[],'a bank or salary file keeps no column');
});

test('a column kept as its own is saved as an Edit and as a workbook value of the line, so the column is listed', async()=>{
  const {pool,statements} = database();
  const service = createEmployeeMasterUpdate(pool,{approve:async()=>({})}), extra = [{key:'GATEPASSNO',label:'GATE PASS NO'}];
  const row = {employeeId:'CMLL101',sheet:'S',row:2,values:{name:'RAM KUMAR','source:GATEPASSNO':'GP-1'}};
  const result = await service.updateEmployeeMasterFromExcel(admin,{siteCode:'WCL-MAJRI',apply:true,full:true,file:'gate.xlsx',extra,rows:[row]});
  assert.deepEqual(result.updatedList[0].changes,[{field:'source:GATEPASSNO',label:'GATE PASS NO',from:'',to:'GP-1'}]);
  assert.deepEqual(result.newIds,[]);
  const updates = statements.filter(({sql})=>sql.includes('UPDATE hr_employee_master_register'));
  const [patch] = JSON.parse(updates[0].params[0]);
  assert.equal(patch.patch.sourceOverrides.GATEPASSNO,'GP-1');
  assert.deepEqual(patch.fresh,[{label:'gate.xlsx / Employee Master update',fields:[['GATE PASS NO','GP-1']]}]);
  assert(updates.some(({sql})=>sql.includes("'{sources}'")),'the heading joins the workbooks of the line');
  // A new person carries it among the workbook values.
  const added = await service.updateEmployeeMasterFromExcel(admin,{siteCode:'WCL-MAJRI',apply:true,extra,rows:[{employeeId:'CMLL120',sheet:'S',row:3,values:{name:'NEW ONE','source:GATEPASSNO':'GP-2'}}]});
  assert.deepEqual(added.newIds,['CMLL120']);
  const insert = statements.filter(({sql})=>sql.includes('INSERT INTO hr_employee_master_register')).at(-1);
  assert.deepEqual(JSON.parse(insert.params[0])[0].data.sources[0].fields.at(-1),['GATE PASS NO','GP-2']);
  // Refused: a column the update or a merged column already reads, a key that is not the heading's, a value with no column sent.
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{extra:[{key:'AADHARNUMBER',label:'AADHAR NUMBER'}],rows:[row]}),/cannot be kept as a column of its own/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{extra:[{key:'STATUS',label:'Status'}],rows:[row]}),/cannot be kept/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{extra:[{key:'GATEPASS',label:'GATE PASS NO'}],rows:[row]}),/cannot be kept/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{rows:[row]}),/invalid value/);
  await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{section:'bank',extra,rows:[row]}),/columns to keep are not valid/);
});

test('headings pointed by hand are read by every login that imports and saved by a head office login only', async()=>{
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{statements.push({sql,params});return {rows:[]};}};
  const pool = {connect:async()=>db,query:async sql=>({rows:sql.includes('hr_employee_master_headings')?[{key:'GATEPASSNO',heading:'GATE PASS NO',target:'other',by:'hr-test'}]:[]})};
  const service = createEmployeeMasterUpdate(pool);
  const siteLogin = {actor:'site-hr',permissions:{site:'majri',hrDesktopAccess:['Master Configuration','Employee Master']}};
  assert.deepEqual(await service.updateEmployeeMasterFromExcel(siteLogin,{headings:'read'}),{canPoint:false,headings:[{key:'GATEPASSNO',heading:'GATE PASS NO',target:'other',by:'hr-test'}]});
  await assert.rejects(service.updateEmployeeMasterFromExcel(siteLogin,{headings:[{heading:'GATE PASS NO',target:'other'}]}),{status:403});
  assert.equal(statements.length,0);
  const saved = await service.updateEmployeeMasterFromExcel(admin,{headings:[{heading:'Gate  Pass No',target:'other'},{heading:'WORKER TYPE',target:'category'},{heading:'OLD ONE',target:'skip'}]});
  assert.equal(saved.canPoint,true);
  const upserts = statements.filter(({sql})=>sql.includes('INSERT INTO hr_employee_master_headings')).map(({params})=>params);
  assert.deepEqual(upserts,[['GATEPASSNO','Gate Pass No','other','hr-test'],['WORKERTYPE','WORKER TYPE','category','hr-test']]);
  assert.deepEqual(statements.find(({sql})=>sql.startsWith('DELETE FROM hr_employee_master_headings')).params,['OLDONE']);
  assert(statements.some(({sql})=>sql.includes("'SET_IMPORT_HEADINGS'")));
  assert.equal(statements.at(-1).sql,'COMMIT');
  for (const bad of [[{heading:'X',target:'status'}],[{heading:'AADHAR NUMBER',target:'other'}],[{heading:'',target:'other'}],[],'yes'])
    await assert.rejects(service.updateEmployeeMasterFromExcel(admin,{headings:bad}),{status:400});
  await assert.rejects(service.updateEmployeeMasterFromExcel({actor:'x',permissions:{hrDesktopAccess:['Dashboard']}},{headings:'read'}),{status:403});
});

/* 26 Dec 2026, the Column Status file on the Excel import: "Excel lists only". */
test('the check lists the mandatory boxes each employee of the file will still be missing, and holds nobody for it', async()=>{
  const {pool} = database();
  // What the Employee Master lacks now, by the line's id; the file fills Designation and Working hours of CMLL101.
  const now = {'10000000-0000-4000-8000-000000000001':['designation','workingHours','uan'],'10000000-0000-4000-8000-000000000002':['caste']};
  const read = createEmployeeMasterUpdate(pool,{mandatory:async()=>id=>now[id]??null});
  const result = await read.updateEmployeeMasterFromExcel(admin,{rows,siteCode:'WCL-MAJRI'});
  assert.deepEqual([result.updated,result.added,result.same],[1,1,1],'nobody is held for it');
  const listed = Object.fromEntries(result.mandatoryList.map(line=>[line.employeeId,line.missing]));
  assert.deepEqual(listed.CMLL101,['UAN']);
  assert.deepEqual(listed.CMLL102,['Caste category'],'a line the file does not change is listed too');
  // A new person: every mandatory box the file does not bring (it brings Department and Working hours).
  assert.ok(listed.CMLL107.includes('Aadhaar number')&&listed.CMLL107.includes('Bank name'));
  assert.ok(!listed.CMLL107.includes('Department')&&!listed.CMLL107.includes('Working hours'));
  assert.equal(result.mandatory,result.mandatoryList.length);
  // Not read, or not offered: no list at all, never a guess.
  for(const none of [createEmployeeMasterUpdate(pool,{mandatory:async()=>null}),createEmployeeMasterUpdate(pool,{mandatory:async()=>{throw new Error('down');}}),createEmployeeMasterUpdate(pool)]){
    const got = await none.updateEmployeeMasterFromExcel(admin,{rows,siteCode:'WCL-MAJRI'});
    assert.equal(got.mandatory,undefined);assert.equal(got.mandatoryList,undefined);
  }
});

test('Director approval binds the checked rows, uploader and actual changes, then permits one import',async()=>{
  const {pool,statements}=database(),db=await pool.connect(),query=db.query;
  const messages=[];
  let batch,expired=false,connected=false;
  db.query=async(sql,args)=>{
    if(sql.includes('FROM hr_telegram_accounts'))return {rows:connected?args[0].map(actor=>({actor})):[]};
    if(sql.includes('INSERT INTO hr_telegram_outbox'))messages.push(args);
    if(sql.includes('INSERT INTO hr_excel_approvals')){
      batch={id:args[1],plan_hash:args[2],otp_hash:args[3],wrong:0};
      return {rows:[{expires_at:new Date(Date.now()+900000)}]};
    }
    if(sql.includes('FROM hr_excel_approvals')&&sql.includes('FOR UPDATE')){
      assert.match(sql,/wrong<5 AND expires_at>clock_timestamp/);
      return {rows:!expired&&batch.otp_hash&&batch.wrong<5&&batch.id===args[1]?[batch]:[]};
    }
    if(sql.includes('SET wrong=wrong+1'))return {rows:[{wrong:++batch.wrong}]};
    if(sql.includes('SET otp_hash=NULL'))batch.otp_hash=null;
    return query(sql,args);
  };
  const {updateEmployeeMasterFromExcel:run}=createEmployeeMasterUpdate(pool);
  const file={rows:rows.slice(0,1),file:'changes.xlsx'};
  const {planHash}=await run(admin,file);
  const ask={...file,planHash,requestOtp:true};
  await assert.rejects(run(admin,{...file,apply:true}),/Director OTP/);
  await assert.rejects(run(admin,ask),/No Director/);
  connected=true;
  const {approvalId}=await run(admin,ask);
  assert.deepEqual(messages.map(m=>m[1]).sort(),['manishchadda','mohitchadda','rohitkarade']);
  assert.ok(messages.every(m=>m[3]==='mt'&&m[2].includes('hr-test')&&m[2].includes('Designation')));
  const otp=messages[0][2].match(/OTP (\d{6})/)[1];
  const verify={...file,planHash,approvalId,otp,apply:true};
  await assert.rejects(run(admin,{...verify,rows:rows.slice(0,2)}),/Check the selected/);
  await assert.rejects(run({...admin,actor:'other'},verify),/Check the selected/);
  expired=true;
  await assert.rejects(run(admin,verify),/expired/);
  expired=false;
  await assert.rejects(run(admin,{...verify,otp:'000000'}),/4 attempts/);
  assert.equal(statements.some(s=>s.sql.includes('UPDATE hr_employee_master_register')),false);
  assert.equal((await run(admin,verify)).updated,1);
  await assert.rejects(run(admin,verify),/expired/);
  const replacement=await run(admin,ask);
  for(let i=0;i<5;i++)await assert.rejects(run(admin,{...verify,approvalId:replacement.approvalId,otp:'000000'}),/Director OTP/);
  assert.equal(batch.wrong,5);
  await assert.rejects(run(admin,{...verify,approvalId:replacement.approvalId,otp:messages.at(-1)[2].match(/OTP (\d{6})/)[1]}),/expired/);
});

// Owner, 30 Dec 2026 (Bank accounts): a bank on record is changed only under Bank accounts; the file still fills blank bank boxes.
test('a bank on record is not written over by a file: the cell is left with a note, a blank box is filled', async()=>{
  const one = register[0], before = one.data;
  one.data = {...before,bankName:'State Bank of India',accountNo:'39996200001',ifscCode:'SBIN0003360'};
  try {
    const {pool,statements} = database();
    const result = await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{siteCode:'WCL-MAJRI',apply:true,file:'bank.xlsx',rows:[
      {employeeId:'CMLL101',sheet:'S',row:2,values:{name:'RAM KUMAR',accountNo:'60512340098',ifscCode:'PUNB0413000',bankName:'state bank of india',branch:'Chainpur'}}]});
    assert.equal(result.updated,1);
    const note = result.ignoredList.find(item=>item.employeeId==='CMLL101').detail;
    assert.match(note,/"60512340098" not changed: a bank on record is changed under Bank accounts \(OTP\)/);
    assert.match(note,/"PUNB0413000" not changed/);
    const patch = JSON.parse(statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register')).params[0])[0].patch;
    assert.deepEqual(patch,{branch:'Chainpur'});
  } finally { one.data = before; }
});

// Owner, 30 Dec 2026: "add the second bank account in Employee Master import also".
test('second bank account: read from its four columns, never written on the line, added to Bank accounts as Inactive on Save', async()=>{
  const read = readEmployeeMasterUpdateSheets([{name:'S',rows:[
    ['Employee ID','Name','Bank Name','Account No','Second Bank Name','Second Account No','Second IFSC','Second Branch'],
    ['CMLL201','RAM','','','Canara Bank','1.10022E+11','cnrb0001234','Warora'],['CMLL203','MOHAN','','','','','','']],
    rawRows:[[],['CMLL201','RAM','','','Canara Bank',110022003300,'cnrb0001234','Warora'],[]]}]);
  assert.deepEqual(read.entries[0].values,{name:'RAM',secondBankName:'Canara Bank',secondAccountNo:'110022003300',secondIfsc:'cnrb0001234',secondBranch:'Warora'});
  assert.deepEqual(read.entries[1].values,{name:'MOHAN'});
  assert.deepEqual(read.sheets[0].ignored,[]);

  const bank = (accountNo)=>({accountNo,bankName:'State Bank of India',ifscCode:'SBIN0003360',branch:'Majri'});
  const lines = [line('10000000-0000-4000-8000-000000000201','CMLL201','RAM','WCL-MAJRI',bank('39996200001')),line('10000000-0000-4000-8000-000000000202','CMLL202','SITA','WCL-MAJRI',bank('30111222333')),
    line('10000000-0000-4000-8000-000000000203','CMLL203','MOHAN','WCL-MAJRI'),line('10000000-0000-4000-8000-000000000205','CMLL205','GITA','WCL-MAJRI',bank('555566667777')),
    line('10000000-0000-4000-8000-000000000206','CMLL206','HARI','WCL-MAJRI'),line('10000000-0000-4000-8000-000000000207','CMLL207','LATA','WCL-MAJRI'),line('10000000-0000-4000-8000-000000000208','CMLL208','VEER','WCL-MAJRI')];
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows:sites};
    if (sql.startsWith("SELECT data->>'employeeId' AS id")) return {rows:lines.map(r=>({id:r.employee_id,source:'register'}))};
    if (sql.includes('FROM hr_employee_master_register WHERE')) return {rows:lines};
    if (sql.includes('FROM hr_bank_accounts')) return {rows:[{person_key:'n:207',account_no:'999900001111',employee_code:'CMLL207',employee_name:'LATA'},{person_key:'n:999',account_no:'888800001111',employee_code:'CMLL999',employee_name:'SOMEBODY ELSE'}]};
    return {rows:[],rowCount:1};
  }};
  const pool = {connect:async()=>db,query:async()=>({rows:[]})};
  const second = (accountNo,more={})=>({secondBankName:'Canara Bank',secondAccountNo:accountNo,secondIfsc:'CNRB0001234',secondBranch:'Warora',...more});
  const file = [
    {employeeId:'CMLL201',sheet:'S',row:2,values:{name:'RAM',...second('1100 2200 3300')}},
    {employeeId:'CMLL202',sheet:'S',row:3,values:{name:'SITA',...second('39996200001')}},
    {employeeId:'CMLL203',sheet:'S',row:4,values:{name:'MOHAN',secondAccountNo:'110022005500'}},
    {employeeId:'CMLL204',sheet:'S',row:5,values:{name:'NEW MAN',...second('110022004400')}},
    {employeeId:'CMLL205',sheet:'S',row:6,values:{name:'GITA',...second('555566667777')}},
    {employeeId:'CMLL206',sheet:'S',row:7,values:{name:'HARI',...second('110022003300')}},
    {employeeId:'CMLL207',sheet:'S',row:8,values:{name:'LATA',...second('999900001111')}},
    {employeeId:'CMLL208',sheet:'S',row:9,values:{name:'VEER',...second('888800001111')}},
  ];
  const service = createEmployeeMasterUpdate(pool,{approve:async()=>({})});
  const preview = await service.updateEmployeeMasterFromExcel(admin,{rows:file,siteCode:'WCL-MAJRI'});
  assert.deepEqual([preview.updated,preview.added,preview.same,preview.secondAccounts],[1,1,6,2]);
  assert.deepEqual(preview.updatedList[0].changes,[{field:'secondBank',label:'Second bank account (Inactive)',from:'',to:'Canara Bank · a/c 110022003300 · CNRB0001234 · Warora'}]);
  assert.equal('second' in preview.updatedList[0],false);
  const why = Object.fromEntries(preview.ignoredList.map(item=>[item.employeeId,item.detail]));
  assert.match(why.CMLL202,/bank on record of CMLL201 RAM/);
  assert.match(why.CMLL203,/enter the Second bank name/);
  assert.match(why.CMLL205,/it is the bank on record of this employee/);
  assert.match(why.CMLL206,/another line of this file/);
  assert.match(why.CMLL208,/in the bank accounts of CMLL999 SOMEBODY ELSE/);
  assert.equal(why.CMLL207,undefined,'already in the employee\'s own list: nothing to do, nothing to say');
  assert.equal(statements.some(({sql})=>/^\s*(UPDATE|INSERT|DELETE|LOCK)/i.test(sql)),false);

  statements.length = 0;
  const done = await service.updateEmployeeMasterFromExcel(admin,{rows:file,siteCode:'WCL-MAJRI',apply:true,file:'Majri.xlsx'});
  assert.equal(done.secondAccounts,2);
  const added = statements.filter(({sql})=>sql.includes('INSERT INTO hr_bank_accounts'));
  assert.deepEqual(added.map(({params})=>[params[1],params[3],params[5],params[6],params[7],params[8],params[9]]),
    [['n:201','CMLL201','Canara Bank','110022003300','CNRB0001234','Warora','hr-test'],['n:204','CMLL204','Canara Bank','110022004400','CNRB0001234','Warora','hr-test']]);
  assert.equal(added[0].params[2],'10000000-0000-4000-8000-000000000201');
  assert.match(added[0].sql,/'IMPORT'/);
  // The line itself is not touched by it, and the account no. is never in the audit.
  assert.equal(statements.some(({sql})=>sql.includes('UPDATE hr_employee_master_register')),false);
  const audits = statements.filter(({sql})=>sql.includes("'BANK_ACCOUNT_ADDED'"));
  assert.equal(audits.length,2);assert.equal(audits[0].params[2].account,'••••3300');
  assert.equal(statements.filter(({sql})=>sql.includes('hr_audit')).some(({params})=>JSON.stringify(params).includes('110022003300')),false);
  const [newLine] = JSON.parse(statements.find(({sql})=>sql.includes('INSERT INTO hr_employee_master_register')).params[0]);
  assert.equal(JSON.stringify(newLine.data).includes('110022004400'),false,'the new line holds no second account either');
  assert.equal(statements.at(-1).sql,'COMMIT');
});

// A line of Employee Master listed with a joined employee (owner, 17 Dec 2026, Bansh Kumar Patel of Dudhichua OB East:
// the list showed CMPL18535 from his joining form, View and Edit the old Excel line's CMLL18535, and an Edit seemed to
// save nothing; he chose "Option 1"). View and Edit show what the list shows; Edit, Update from Excel and Import Bank
// Details save the joining form's details on the joining form; a blank of the form never hides the line's value.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmployeeMasterRegister,registerLines,nonBlank,mergedData,joinedLocks,displayEmployeeId,JOINED_WRITES} from './employee-master-register.mjs';
import {createEmployeeMasterUpdate} from './employee-master-update.mjs';

const menus = ['Master Configuration','Employee Master'];
const admin = {actor:'hr-test',permissions:{hrDesktopAccess:menus}};
const siteId = '20000000-0000-4000-8000-000000000031';
const lineId = '20000000-0000-4000-8000-000000000032';
const formId = '20000000-0000-4000-8000-000000000033';
const line = () => ({version:3,site_id:siteId,site_code:'NCL-DUDE',site_name:'Dudhichua OB East',name:'BANSH KUMAR PATEL',employee_id:'CMLL18535',
  data:{employeeId:'CMLL18535',name:'BANSH KUMAR PATEL',department:'Driver',designation:'WATER TANKER DRIVER',email:'old@example.com',weeklyOff:'',
    sources:[{label:'DUDHICHUA EAST OB / MANPOWER / row 240',fields:[['EMPLOYEE CODE','CMPL18535'],['NOMINEE NAME','Imported Nominee']]}]}});
const form = (version=4) => ({register_id:lineId,id:formId,code:'CMPL18535',status:'ACTIVE',version,data:{
  employeeId:'CMPL18535',name:'Bansh Kumar Patel',department:'Driver',designation:'Water tanker driver',category:'Driver',reportingTo:'IFTIKAR/ MANWAY INCHARGE',email:'',contact:'8085454164',
  status:'ACTIVE',leavingDate:'',joiningDate:'',salaryScheme:'HPC',skill:'',accommodation:'',messPlan:'',workingHours:'12 hours',
  aFormNo:'',bankName:'',ifscCode:'',accountNo:'',branch:'',officeData:{'Aadhaar No. *':'123412341234','Mobile *':'8085454164'}}});

test('a blank of the joining form never hides the line\'s value; CMPL is shown CMLL; what only the form\'s screens change', ()=>{
  assert.deepEqual(nonBlank({a:'',b:'x',c:null,d:undefined,e:0}),{b:'x',e:0});
  const shown = mergedData(line().data,form());
  assert.equal(shown.email,'old@example.com');
  assert.equal(shown.designation,'Water tanker driver');
  assert.equal(shown.employeeId,'CMPL18535');
  assert.equal(displayEmployeeId('CMPL18535'),'CMLL18535');
  assert.equal(displayEmployeeId('cmpl 18535'),'CMLL 18535');
  assert.equal(displayEmployeeId('TF/2026-27/0039'),'TF/2026-27/0039');
  assert.deepEqual(Object.keys(joinedLocks(form().data)).sort(),['employeeId','salaryScheme','siteCode','status']);
  // Every field Edit saves on the joining form is one the list shows from it.
  for (const field of Object.keys(JOINED_WRITES)) assert.ok(field in form().data,field);
  // The list lays only the form's filled details over the line.
  const sql = registerLines(true,true);
  assert.match(sql,/r\.data-'sources'\) \|\| \(CASE WHEN j\.data IS NULL THEN '\{\}'::jsonb ELSE COALESCE\(\(SELECT jsonb_object_agg/);
  assert.match(sql,/x\.value NOT IN \('""'::jsonb,'null'::jsonb\)/);
});

function registerPool({joined=form(),writes=[],joinedWrites=[]}={}) {
  const db = {release(){},query:async(sql,params)=>{
    if (sql.startsWith('WITH wanted')) { assert.deepEqual(params,[[lineId]]); return {rows:joined?[joined]:[]}; }
    if (sql.includes('FROM hr_employee_master_register') && sql.includes('FOR UPDATE')) return {rows:[line()]};
    if (sql.startsWith('SELECT id,code')) return {rows:[{id:siteId,code:'NCL-DUDE'}]};
    if (sql.includes('UPDATE hr_employee_master_register')) writes.push(params);
    return {rows:[],rowCount:0};
  }};
  const pool = {connect:async()=>db,query:async(sql,params)=>{
    if (sql.startsWith('WITH wanted')) return {rows:joined?[joined]:[]};
    if (sql.startsWith('SELECT id,code')) return {rows:[{id:siteId,code:'NCL-DUDE'}]};
    if (sql.includes('edit_data')) return {rowCount:1,rows:[{name:'BANSH KUMAR PATEL',version:3,siteCode:'NCL-DUDE',edit_data:line().data}]};
    if (sql.includes('FROM hr_employee_master_register')) return {rowCount:1,rows:[{name:'BANSH KUMAR PATEL',sources:line().data.sources,fields:(({sources:_,...rest})=>rest)(line().data)}]};
    return {rows:[]};
  }};
  const writeJoined = async(_db,profile,id,version,office,extra={})=>{joinedWrites.push({actor:profile.actor,id,version,office,...(Object.keys(extra).length?{extra}:{})});};
  return createEmployeeMasterRegister(pool,{writeJoined});
}

test('View and Edit show what the list shows: the joining form\'s details, the line\'s where the form has none', async()=>{
  const service = registerPool();
  const view = await service.employeeMasterRegisterDetails(admin,lineId);
  assert.equal(view.name,'Bansh Kumar Patel');
  assert.deepEqual([view.fields.employeeId,view.fields.designation,view.fields.email,view.fields.contact],['CMLL18535','Water tanker driver','old@example.com','8085454164']);
  assert.deepEqual(view.joined,{code:'CMLL18535',status:'ACTIVE'});
  assert.equal(view.fields.officeData,undefined);
  const edit = await service.employeeMasterRegisterDetails(admin,lineId,true);
  assert.equal(edit.name,'Bansh Kumar Patel');
  assert.equal(edit.fields.employeeId,'CMLL18535');
  assert.equal(edit.fields.email,'old@example.com');
  // Aadhaar and the rest of the joining form never leave the server in this dialog.
  assert.equal(edit.fields.officeData,undefined);
  assert.deepEqual(edit.joined,{code:'CMLL18535',status:'ACTIVE',version:4});
  // Owner, 18 Dec 2026 ("make everything editable in employee master"): only the Employee ID stays locked.
  assert.deepEqual(Object.keys(edit.locked).sort(),['employeeId']);
  // A line nobody joined on is as before.
  // 26 Dec 2026: Edit is told the mandatory boxes of the Column Status file, with the boxes of the window that hold each.
  assert.equal(edit.mandatory.length,27);
  assert.deepEqual(edit.mandatory.find(one=>one.label==='Designation'),{label:'Designation',keys:['designation'],also:[]});
  assert.ok(edit.mandatory.find(one=>one.label==='Mobile number').keys.includes('contact'));
  assert.ok(edit.mandatory.find(one=>one.label==='Accommodation type').also.includes('source:RESIDENT'));
  assert.ok(!edit.mandatory.some(one=>/PAN|Reference type/.test(one.label)));
  // Category is the skill: judged as one of the four, not by any word.
  assert.deepEqual(edit.mandatory.filter(one=>one.skill).map(one=>[one.label,one.keys]),[['Category',['category']]]);
  const plain = await registerPool({joined:null}).employeeMasterRegisterDetails(admin,lineId,true);
  assert.equal(plain.joined,undefined);
  assert.equal(plain.locked,undefined);
  assert.equal(plain.name,'BANSH KUMAR PATEL');
});

test('Edit saves the joining form\'s details on the joining form and the rest on the line', async()=>{
  const writes = [], joinedWrites = [];
  const service = registerPool({writes,joinedWrites});
  const saved = await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{designation:'Tipper driver',weeklyOff:'Monday',employeeId:'CMLL18535'}});
  assert.deepEqual(saved,{saved:true,joiningForm:['Designation *']});
  assert.deepEqual(joinedWrites,[{actor:'hr-test',id:formId,version:4,office:{'Designation *':'Tipper driver'}}]);
  assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(writes[0][1]),{weeklyOff:'Monday'});
  // Only the joining form changes: the line is not written.
  assert.deepEqual(await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{email:'bansh@example.com'}}),{saved:true,joiningForm:['Candidate E-mail *']});
  assert.equal(writes.length,1);
  // Camp / Non-Camp the form leaves blank is the line's.
  await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{accommodation:'Camp'}});
  assert.deepEqual(JSON.parse(writes[1][1]),{accommodation:'Camp'});
  assert.equal(joinedWrites.length,2);
});

// Owner, 18 Dec 2026: "still unable to edit site office make everything editable in employee master".
test('Edit saves salary, status and site of a joined employee on the joining form; only the Employee ID is refused', async()=>{
  const writes = [], joinedWrites = [];
  const service = registerPool({writes,joinedWrites});
  // The form holds the scheme: it is saved there as the joining form keeps it.
  assert.deepEqual(await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{salaryScheme:'NON-HPC'}}),
    {saved:true,joiningForm:['Salary Type','Salary Structure /Scheme']});
  assert.deepEqual(joinedWrites.at(-1).office,{'Salary Type':'NON','Salary Structure /Scheme':'Non-HPC (Fixed monthly salary)'});
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{salaryScheme:'Piece rate'}}),{status:400,message:/HPC, NON-HPC or Site Staff/});
  // Status and the leaving date close the form; the line keeps the date too.
  assert.deepEqual(await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{status:'left',leavingDate:'2026-12-18'}}),
    {saved:true,joiningForm:['status','leavingDate']});
  assert.deepEqual(joinedWrites.at(-1),{actor:'hr-test',id:formId,version:4,office:{},extra:{status:'LEFT',leavingDate:'2026-12-18'}});
  assert.deepEqual(JSON.parse(writes.at(-1)[1]),{leavingDate:'2026-12-18'});
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{status:'Gone'}}),{status:400,message:/ACTIVE or LEFT/});
  // A site move goes to the form, and the line moves as any line does (here the login has no such site).
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{siteCode:'NCL-JAYANT'}}),{status:403});
  assert.deepEqual(joinedWrites.at(-1).extra,{siteCode:'NCL-JAYANT'});
  const before = [writes.length,joinedWrites.length];
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{employeeId:'CMLL18536'}}),{status:409,message:/Employee Code/});
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:3,changes:{designation:'X'}}),{status:409,message:/joining form of this employee changed/});
  await assert.rejects(service.updateEmployeeMasterRegister(admin,lineId,{version:3,changes:{designation:'X'}}),{status:409});
  assert.deepEqual([writes.length,joinedWrites.length],before);
});

function updatePool({joined=form(),refuse=null}={}) {
  const statements = [], joinedWrites = [];
  const register = [{id:lineId,name:'BANSH KUMAR PATEL',site_code:'NCL-DUDE',employee_id:'CMLL18535',data:(({sources:_,...rest})=>rest)(line().data),sources:line().data.sources}];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.startsWith('WITH wanted')) return {rows:joined?[joined]:[]};
    if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows:[{id:siteId,code:'NCL-DUDE',name:'Dudhichua OB East'}]};
    if (sql.includes('FROM hr_employee_master_register WHERE')) return {rows:register};
    if (sql.includes("FROM hr_records e WHERE e.kind='employees'")) return {rows:[{id:formId,name:'Bansh Kumar Patel',employee_id:'CMPL18535'}]};
    return {rows:[],rowCount:1};
  }};
  const writeJoined = async(_db,_profile,id,version,office)=>{
    if (refuse) throw Object.assign(new Error(refuse),{status:400});
    joinedWrites.push({id,version,office});
  };
  return {statements,joinedWrites,service:createEmployeeMasterUpdate({connect:async()=>db,query:async()=>({rows:[]})},{writeJoined,approve:async()=>({})})};
}
const file = [{employeeId:'CMPL18535',site:'Dudhichua OB East',sheet:'S',row:2,values:{
  name:'BANSH KUMAR PATEL',designation:'TIPPER DRIVER',weeklyOff:'Monday',salaryScheme:'NON-HPC',email:'bansh@example.com',category:'DRIVER'}}];

test('Update from Excel: a line listed with a joined employee is compared with what the list shows and writes the joining form', async()=>{
  const {service,statements,joinedWrites} = updatePool();
  const result = await service.updateEmployeeMasterFromExcel(admin,{rows:file,apply:true,file:'Dude.xlsx'});
  // DRIVER is the list's Driver (no change); the salary cell is the joining form's.
  assert.deepEqual(joinedWrites,[{id:formId,version:4,office:{'Designation *':'TIPPER DRIVER','Candidate E-mail *':'bansh@example.com'}}]);
  const update = statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register'));
  const [patch] = JSON.parse(update.params[0]);
  assert.deepEqual(patch.patch,{weeklyOff:'Monday'});
  assert.deepEqual(patch.detail.fields,['weeklyOff']);
  assert.equal(result.updated,1);
  assert.equal(result.updatedList[0].joiningForm,true);
  assert.equal(result.updatedList[0].name,'Bansh Kumar Patel');
  assert.match(result.ignoredList[0].detail,/Salary Scheme "NON-HPC" not changed: joined through HR Pulse/);
  assert.equal(statements.at(-1).sql,'COMMIT');
});

test('Update from Excel: a value the joining form refuses is noted and the rest of the line is still saved', async()=>{
  const {service,statements,joinedWrites} = updatePool({refuse:'Designation: no active record matches TIPPER DRIVER'});
  const result = await service.updateEmployeeMasterFromExcel(admin,{rows:file,apply:true});
  assert.equal(joinedWrites.length,0);
  assert(statements.some(({sql})=>sql==='ROLLBACK TO SAVEPOINT joined_form'));
  assert(result.ignoredList.some(item=>/Designation, Email not changed on the joining form: Designation: no active record matches/.test(item.detail)));
  const [patch] = JSON.parse(statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register')).params[0]);
  assert.deepEqual(patch.patch,{weeklyOff:'Monday'});
  assert.equal(result.updated,1);
  // The preview runs the joining form's checks too, and writes nothing.
  const preview = await updatePool({refuse:'Designation: no active record matches TIPPER DRIVER'}).service.updateEmployeeMasterFromExcel(admin,{rows:file});
  assert.equal(preview.applied,false);
  assert(preview.ignoredList.some(item=>/not changed on the joining form/.test(item.detail)));
});

test('Update from Excel: a line nobody joined on is written as before', async()=>{
  const {service,statements,joinedWrites} = updatePool({joined:null});
  await service.updateEmployeeMasterFromExcel(admin,{rows:file,apply:true});
  assert.equal(joinedWrites.length,0);
  const [patch] = JSON.parse(statements.find(({sql})=>sql.includes('UPDATE hr_employee_master_register')).params[0]);
  assert.deepEqual(patch.patch,{designation:'TIPPER DRIVER',weeklyOff:'Monday',salaryScheme:'NON-HPC',email:'bansh@example.com',category:'DRIVER'});
});

test('Import Bank Details saves a joined employee\'s bank details on the joining form', async()=>{
  const writes = [], joinedWrites = [];
  const db = {release(){},query:async(sql,params)=>{
    if (sql.startsWith('WITH wanted')) return {rows:[form()]};
    if (sql.includes('FROM hr_employee_master_register')) return {rows:[{id:lineId,name:'BANSH KUMAR PATEL',employee_id:'CMLL18535'}]};
    if (sql.includes('UPDATE hr_employee_master_register')) writes.push(params);
    return {rows:[],rowCount:1};
  }};
  const service = createEmployeeMasterRegister({connect:async()=>db,query:async()=>({rows:[]})},{writeJoined:async(_db,_p,id,version,office)=>{joinedWrites.push({id,version,office});}});
  assert.deepEqual(await service.importEmployeeBankDetails(admin,[{employeeId:'CMPL18535',name:'Bansh Kumar Patel',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'12345678901',branch:'',aFormNo:''}]),{updated:1});
  assert.deepEqual(joinedWrites,[{id:formId,version:4,office:{'Bank Name':'SBI','IFSC Code':'SBIN0001234','New Account No':'12345678901'}}]);
  assert.equal(writes.length,0);
});

// Owner, 18 Dec 2026: "still unable to edit site office make everything editable in employee master". The whole service:
// a joined employee with no Excel line moves site, is marked LEFT and is opened again from Employee Master's Edit.
test('the service moves a joined employee to another site, closes the form and opens it again, each with its audit', async()=>{
  const {createService} = await import('./service.mjs');
  const head = {actor:'hr-head',name:'HR Head',permissions:{hrDesktopAccess:['Master Configuration','Employee Master','Employee Onboarding','Employee Management']}};
  const majri = '20000000-0000-4000-8000-0000000000a1', office = '20000000-0000-4000-8000-0000000000a2';
  const record = {id:formId,kind:'employees',code:'CMLL22675',name:'Shubham Kumar',status:'ACTIVE',version:5,data:{siteId:majri,officeData:{'Mobile *':'9000000001'}}};
  const statements = [];
  const query = async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes('FROM hr_employee_master_register')&&!sql.includes('FROM hr_records e')) return {rows:[],rowCount:0};
    if (sql.includes('FROM hr_records e')) return {rowCount:1,rows:[{id:formId,version:record.version,site_code:'WCL-MAJRI',
      data:{employeeId:record.code,name:record.name,status:record.status==='INACTIVE'?'LEFT':'ACTIVE',leavingDate:record.data.leavingDate??''}}]};
    if (sql.startsWith("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' FOR UPDATE")) return {rows:[structuredClone(record)]};
    if (sql.startsWith("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites'")) return {rows:params[0]==='CMLL-CO'?[{id:office,code:'CMLL-CO',name:'Nagpur Corporate Office'}]:[]};
    if (sql.startsWith("SELECT name FROM hr_records WHERE kind='sites'")) return {rows:[{name:'Majri OC'}]};
    if (sql.includes('AS next FROM hr_records')) return {rows:[{next:12}]};
    if (sql.startsWith("SELECT code FROM hr_records WHERE id::text=$1 AND kind='employees'")) return {rows:[{code:record.code}]};
    if (sql.startsWith('UPDATE hr_records SET data=data||$2::jsonb,status=$3')) {
      Object.assign(record.data,JSON.parse(params[1]));record.status=params[2];record.version++;
      return {rows:[structuredClone(record)],rowCount:1};
    }
    return {rows:[],rowCount:0};
  };
  const service = createService({query,connect:async()=>({query,release(){}})});
  const sent = name=>statements.filter(({sql})=>sql.includes(name));
  // The site: the form moves at once and the move is kept as an approved transfer.
  assert.deepEqual(await service.updateEmployeeMasterRegister(head,formId,{version:5,changes:{siteCode:'CMLL-CO'}}),{saved:true,joiningForm:['siteCode']});
  assert.deepEqual([record.data.siteId,record.data.transferredFromSiteId,record.version],[office,majri,6]);
  const transfer = sent("'employeeTransfers',$2,$3,$4,'APPROVED'")[0].params;
  assert.match(transfer[1],/^TR0012\/\d\d-\d\d-\d{4}\/CMLL22675$/);
  assert.deepEqual([transfer[3].fromSiteId,transfer[3].toSiteId,transfer[3].source,transfer[3].employeeId],[majri,office,'Employee Master edit',formId]);
  const audits = ()=>sent('INSERT INTO hr_audit').map(({params})=>params[4]);
  assert.deepEqual(audits().at(-1).fields,['site']);
  assert.deepEqual([audits().at(-1).site.from,audits().at(-1).site.to],['Majri OC','Nagpur Corporate Office']);
  await assert.rejects(service.updateEmployeeMasterRegister(head,formId,{version:6,changes:{siteCode:'NO-SUCH'}}),{status:403});
  // LEFT with the leaving date closes the form.
  await service.updateEmployeeMasterRegister(head,formId,{version:6,changes:{status:'LEFT',leavingDate:'2026-12-18'}});
  assert.deepEqual([record.status,record.data.leavingDate,audits().at(-1).fields],['INACTIVE','2026-12-18',['status','leavingDate']]);
  // A closed form takes no other change until it is opened again; ACTIVE opens it and clears the leaving date.
  await assert.rejects(service.updateEmployeeMasterRegister(head,formId,{version:7,changes:{siteCode:'CMLL-CO',contact:'9000000002'}}),{status:409,message:/closed \(LEFT\)/});
  await service.updateEmployeeMasterRegister(head,formId,{version:7,changes:{status:'ACTIVE'}});
  assert.deepEqual([record.status,record.data.leavingDate,record.version],['ACTIVE','',8]);
  await assert.rejects(service.updateEmployeeMasterRegister(head,formId,{version:8,changes:{leavingDate:'18/12/2026'}}),{status:400,message:/must be a date/});
});

// Owner, 23 Dec 2026, CMLL22921 (joining form only): the row showed no Monthly Gross Salary, Edit showed 25000.
test('the gross salary is read alike by the page, the download and Edit, and Edit saves it on the form that holds one', async()=>{
  const joining = {id:formId,site_code:'CMLL-CO',site_name:'Corporate',source:'joining',data:{employeeId:'CMLL22921',name:'Ashish',
    salaryScheme:'Non-HPC (Fixed monthly salary)',officeData:{'Monthly Gross Salary':'25000'}}};
  const office = {id:lineId,site_code:'CMLL-CO',site_name:'Corporate',source:'register',data:{employeeId:'CMLL22922',name:'Other',
    salaryScheme:'Standard Salary (Corporate / Head Office)',officeData:{'Monthly Gross Salary':'31,000'}}};
  const own = {id:siteId,site_code:'CMLL-CO',site_name:'Corporate',source:'register',data:{employeeId:'CMLL22923',name:'Own',monthlyGrossSalary:'18000',
    officeData:{'Monthly Gross Salary':'17000'}}};
  const rows = [joining,office,own];
  const list = createEmployeeMasterRegister({query:async sql=>sql.includes('page_rows')||sql.includes('employee_labels')
    ? {rows:[{total:3,rows,sites:[],labels:[]}]} : {rows}});
  const page = await list.employeeMasterRegister(admin,new URLSearchParams());
  // The form's gross on a joining-form-only line; a fixed salary only on a Non-HPC line; the line's own gross first.
  assert.deepEqual(page.rows.map(row=>[row.monthlyGrossSalary,row.fixedSalary]),[[25000,25000],[31000,null],[18000,null]]);
  assert.ok(page.rows.every(row=>row.officeData===undefined));
  const download = await list.employeeMasterRegister(admin,new URLSearchParams({export:'1'}));
  assert.deepEqual(download.rows.map(row=>[row.monthlyGrossSalary,row.fixedSalary]),[[25000,25000],[31000,null],[18000,null]]);

  // Edit of a line listed with a joined employee shows the form's gross where the line holds none…
  const held = form(); held.data.officeData['Monthly Gross Salary']='32000';
  const writes = [], joinedWrites = [];
  const service = registerPool({joined:held,writes,joinedWrites});
  const edit = await service.employeeMasterRegisterDetails(admin,lineId,true);
  assert.equal(edit.fields.monthlyGrossSalary,'32000');
  assert.equal(edit.fields.officeData,undefined);
  // …and a new gross is saved on the line and on the form.
  assert.deepEqual(await service.updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{monthlyGrossSalary:'₹34,000'}}),
    {saved:true,joiningForm:['Monthly Gross Salary']});
  assert.deepEqual(joinedWrites.at(-1).office,{'Monthly Gross Salary':'34000'});
  assert.ok(salaryOf(writes.at(-1))>0);
  // A form with no gross is not given one: the line alone keeps it.
  const plainWrites = [], plainJoined = [];
  await registerPool({writes:plainWrites,joinedWrites:plainJoined}).updateEmployeeMasterRegister(admin,lineId,{version:3,joinedVersion:4,changes:{monthlyGrossSalary:'34000'}});
  assert.equal(plainJoined.length,0);
  assert.ok(salaryOf(plainWrites.at(-1))>0);
});
const salaryOf = params => Number(String(JSON.parse(params[1]).monthlyGrossSalary).replace(/[^0-9.]/g,''));

test('the joining form\'s own words for a salary type are read as that type; an office scheme is still none', async()=>{
  const {salarySchemeCode,displaySalaryClassification} = await import('./salary-classification.mjs');
  assert.deepEqual(['HPC Rate (Govt daily wage)','HPC (Daily rate)','Non-HPC (Fixed monthly salary)','SITE_STAFF (Non-HPC, PH not paid)',
    'Standard Salary (Corporate / Head Office)','Standard Salary (Women)','Without Compliance'].map(salarySchemeCode),['HPC','HPC','FIX','FIX','','','']);
  assert.equal(displaySalaryClassification('Non-HPC (Fixed monthly salary)','').salaryScheme,'NON-HPC');
  assert.equal(displaySalaryClassification('HPC Rate (Govt daily wage)','1409').salaryScheme,'HPC');
  assert.equal(displaySalaryClassification('Standard Salary (Corporate / Head Office)','').salaryScheme,'Standard Salary (Corporate / Head Office)');
});

/* 26 Dec 2026: "add employee status column in Employee Master also". The page and the download carry the Dashboard's one reading:
   shown only; a person who left and a trial line have none; not read is said, never guessed. */
test('Employee Master carries the automatic Employee Status of the kept reading, on the page and in the download', async()=>{
  const line=(id,name,more={})=>({id,site_code:'WCL-MAJRI',site_name:'Majri OB',source:'register',data:{employeeId:'CMLL'+id,name,...more}});
  const rows=[line('1','Away'),line('2','Long away'),line('3','Here'),line('4','Gone',{status:'LEFT'}),line('5','New line'),{...line('6','On trial'),source:'trial'}];
  const pool={query:async sql=>sql.includes('page_rows')||sql.includes('employee_labels')?{rows:[{total:rows.length,rows,sites:[],labels:[]}]}:{rows}};
  const reading=new Map([['1',{status:'Leave',absent:42}],['2',{status:'Inactive',absent:120}],['3',{status:'Working',absent:2}],['4',{status:'Inactive',absent:200}],['6',{status:'Working',absent:0}]]);
  const read=createEmployeeMasterRegister(pool,{employeeStatus:async()=>reading});
  const expected=['Leave · 42 days','Inactive · 120 days','Working','','',''];
  const page=await read.employeeMasterRegister(admin,new URLSearchParams());
  assert.equal(page.employeeStatusRead,true);
  assert.deepEqual(page.rows.map(row=>row.employeeStatus),expected);
  const download=await read.employeeMasterRegister(admin,new URLSearchParams({export:'1'}));
  assert.equal(download.employeeStatusRead,true);
  assert.deepEqual(download.rows.map(row=>row.employeeStatus),expected);
  // Not read in time, or no reading at all: "Not read" on a working line, nothing on a person who left or a trial line.
  for(const none of [createEmployeeMasterRegister(pool,{employeeStatus:async()=>null}),createEmployeeMasterRegister(pool)]){
    const got=await none.employeeMasterRegister(admin,new URLSearchParams());
    assert.equal(got.employeeStatusRead,false);
    assert.deepEqual(got.rows.map(row=>row.employeeStatus),['Not read','Not read','Not read','','Not read','']);
  }
});

/* 26 Dec 2026: "add Leave / Inactive chip in Employee Master also". */
test('an Employee Status chip sends the ids of the kept reading to the list, and is refused when the status was not read', async()=>{
  const row={id:'1',site_code:'WCL-MAJRI',site_name:'Majri OB',source:'register',data:{employeeId:'CMLL1',name:'Away'}};
  const asked=[];
  const pool={query:async(sql,values)=>{asked.push({sql,values});return sql.includes('page_rows')||sql.includes('employee_labels')?{rows:[{total:1,rows:[row],sites:[],labels:[],away:{leave:1,inactive:0}}]}:{rows:[row]};}};
  const reading=new Map([['1',{status:'Leave',absent:42}],['2',{status:'Inactive',absent:120}],['3',{status:'Working',absent:0}]]);
  const read=createEmployeeMasterRegister(pool,{employeeStatus:async()=>reading});
  const page=await read.employeeMasterRegister(admin,new URLSearchParams({employeeStatus:'leave'}));
  assert.deepEqual(page.employeeStatuses,[{key:'Leave',label:'Employee Status: Leave',count:1},{key:'Inactive',label:'Employee Status: Inactive',count:0}]);
  const sent=asked.find(one=>one.sql.includes('page_rows')).values;
  assert.deepEqual(sent.slice(6),[['1'],['1'],['2']],'the chip pressed, then the ids of Leave and of Inactive');
  asked.length=0;
  await read.employeeMasterRegister(admin,new URLSearchParams({export:'1',employeeStatus:'Inactive'}));
  assert.deepEqual(asked[0].values.at(-1),['2']);assert.match(asked[0].sql,/id::text=ANY\(\$4::text\[\]\)/);
  // No chip pressed: nobody is narrowed; a word that is no chip is not a filter.
  asked.length=0;
  await read.employeeMasterRegister(admin,new URLSearchParams({employeeStatus:'Working'}));
  assert.equal(asked.find(one=>one.sql.includes('page_rows')).values[6],null);
  await assert.rejects(createEmployeeMasterRegister(pool,{employeeStatus:async()=>null}).employeeMasterRegister(admin,new URLSearchParams({employeeStatus:'Leave'})),{status:503});
  assert.equal((await createEmployeeMasterRegister(pool).employeeMasterRegister(admin,new URLSearchParams())).employeeStatuses,undefined);
});

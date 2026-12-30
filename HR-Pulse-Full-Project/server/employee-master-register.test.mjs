import {employeeRegisterLabels,LABELS_KEEP_MS} from './employee-register-page.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmployeeMasterRegister,reportBankDetails,employeeSourceFields,joiningDateText} from './employee-master-register.mjs';
import {displaySalaryClassification} from './salary-classification.mjs';
// "One employee number, one person" is checked with the register: this file is on the list the deploy runs.
import './employee-number.test.mjs';
import './employee-master-remove.test.mjs';
import './employee-master-update.test.mjs';
import './employee-status-correction.test.mjs';
import './employee-master-joined-edit.test.mjs';
import {applyMajriNonHpcSalaryMigration,MAJRI_NON_HPC_EMPLOYEE_NUMBERS,MAJRI_NON_HPC_MIGRATION} from './majri-non-hpc-migration.mjs';

const menus = ['Master Configuration','Employee Master'];
const admin = {actor:'hr-test',permissions:{hrDesktopAccess:menus}};

test('Employee Master displays old SITE_STAFF spellings as Site Staff',()=>{
  for(const value of ['SITE_STAFF','Site_Staff','Site Staff']) assert.equal(displaySalaryClassification(value,'C').salaryScheme,'Site Staff');
});
const employee = {
  key:'a'.repeat(64),siteCode:'WCL-SASTI',name:'Test Employee',employeeId:'E123',
  department:'',designation:'',category:'',reportingTo:'',contact:'',email:'',status:'',
  sources:[{label:'Test workbook',fields:[['Employee Name','Test Employee']]}],
};
const siteId = '20000000-0000-4000-8000-000000000008';

test('Employee Master has one Joining Date column from every spelling of it',()=>{
  assert.equal(joiningDateText('2019-05-01'),'01-05-2019');
  assert.equal(joiningDateText('1/5/2019'),'01-05-2019');
  assert.equal(joiningDateText('01.05.2019'),'01-05-2019');
  assert.equal(joiningDateText('1-May-2019'),'01-05-2019');
  assert.equal(joiningDateText('5/1/19'),'5/1/19');
  assert.equal(joiningDateText('31-02-2019'),'31-02-2019');
  const fields=rows=>({sources:[{label:'Workbook',fields:rows}]});
  assert.deepEqual(employeeSourceFields(fields([['DATE OF JOINING','2019-05-01'],['DOJ','01/05/2019']])).sourceValues,{JOININGDATE:'01-05-2019'});
  assert.deepEqual(employeeSourceFields(fields([['DOJ','01/05/2019'],['Joining Date *','02-05-2019']])).sourceValues,{JOININGDATE:'01-05-2019 · 02-05-2019'});
  // The joining form's date is live and wins.
  assert.deepEqual(employeeSourceFields({...fields([['DOJ','01/05/2019']]),officeData:{'Joining Date *':'2026-11-20'}}).sourceValues,{JOININGDATE:'20-11-2026'});
  assert.deepEqual(employeeSourceFields({joiningDate:'2026-11-21'}).sourceValues,{JOININGDATE:'21-11-2026'});
  // An Edit saved under the old column key still applies.
  assert.deepEqual(employeeSourceFields({...fields([['DOJ','01/05/2019']]),sourceOverrides:{DATEOFJOINING:'03-05-2019'}}).sourceValues,{JOININGDATE:'03-05-2019'});
});

test('Majri Non-HPC migration contains exactly the workbook employees and changes only a blank salary scheme',async()=>{
  assert.equal(MAJRI_NON_HPC_EMPLOYEE_NUMBERS.length,336);
  assert.equal(new Set(MAJRI_NON_HPC_EMPLOYEE_NUMBERS).size,336);
  const calls=[];
  const db={release(){calls.push(['release']);},query:async(sql,params)=>{
    calls.push([sql,params]);
    if(sql.startsWith('SELECT 1 FROM hr_audit'))return {rowCount:0,rows:[]};
    if(sql.includes('WITH targets AS')){
      assert.deepEqual(params[0],MAJRI_NON_HPC_EMPLOYEE_NUMBERS);
      assert.match(sql,/site_code='WCL-MAJRI'/);
      assert.match(sql,/data->>'salaryScheme'/);
      assert.match(sql,/data->>'salaryType'/);
      assert.match(sql,/jsonb_typeof\(r\.data->'sources'\)='array'/);
      assert.match(sql,/jsonb_typeof\(source->'fields'\)='array'/);
      assert.match(sql,/NOT EXISTS \(\s*SELECT 1 FROM hr_records e/);
      assert.match(sql,/jsonb_set\(r\.data,'\{salaryScheme\}'/);
      assert.match(sql,/'migration',\$3::text/);
      assert.doesNotMatch(sql,/monthlyGrossSalary|fixedSalary|skill/);
      return {rowCount:336,rows:[]};
    }
    return {rowCount:1,rows:[]};
  }};
  const result=await applyMajriNonHpcSalaryMigration({connect:async()=>db});
  assert.deepEqual(result,{applied:true,updated:336});
  assert.ok(calls.some(([sql,params])=>String(sql).startsWith('INSERT INTO hr_audit')&&params[0]===MAJRI_NON_HPC_MIGRATION&&params[2]===336));
  assert.ok(calls.some(([sql])=>String(sql).startsWith('INSERT INTO hr_audit')&&String(sql).includes("'migration',$1::text")));
  assert.equal(calls.at(-2)[0],'COMMIT');
  assert.deepEqual(calls.at(-1),['release']);
});

test('Majri Non-HPC migration is one-time and leaves an already migrated database unchanged',async()=>{
  const calls=[];
  const db={release(){},query:async(sql)=>{
    calls.push(sql);
    if(sql.startsWith('SELECT 1 FROM hr_audit'))return {rowCount:1,rows:[{exists:1}]};
    return {rowCount:1,rows:[]};
  }};
  assert.deepEqual(await applyMajriNonHpcSalaryMigration({connect:async()=>db}),{applied:false,updated:0});
  assert.ok(!calls.some(sql=>sql.includes('WITH targets AS')));
  assert.equal(calls.at(-1),'COMMIT');
});

test('register requires both HR menus and restricts the rows and details to the user site', async()=>{
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    if ((sql.includes("kind='sites'")&&!sql.startsWith('WITH '))) return {rows:[{id:siteId}]};
    assert.match(sql,/hr_employee_master_register/);
    assert.match(sql,/site_id=ANY/);
    assert.deepEqual(sql.includes('WHERE id=$1')?params[1]:params[0],[siteId]);
    return sql.includes('count(*)')?{rows:[{total:0,rows:[],sites:[]}]}:{rows:[],rowCount:0};
  }});
  const scoped = {actor:'hr-test',permissions:{hrDesktopAccess:menus,site:'WCL-SASTI'}};
  await assert.rejects(service.employeeMasterRegister({permissions:{hrDesktopAccess:['Employee Master']}},new URLSearchParams()),{status:403});
  await assert.rejects(service.importEmployeeMasterRegister(scoped,[employee]),{status:403});
  assert.equal((await service.employeeMasterRegister(scoped,new URLSearchParams())).canImport,false);
  await assert.rejects(service.employeeMasterRegisterDetails(scoped,siteId),{status:404});
});

test('import writes to the separate register and can be safely retried', async()=>{
  const stored = new Map();
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push(sql);
    if (sql.startsWith('SELECT id, code')) return {rows:[{id:siteId,code:'WCL-SASTI'}]};
    if (sql.includes('INSERT INTO hr_employee_master_register')) {
      assert.match(sql,/ON CONFLICT \(import_key\) DO NOTHING/);
      let rowCount = 0;
      for (const row of JSON.parse(params[1])) {
        if (stored.has(row.import_key)) continue;
        stored.set(row.import_key,row);
        rowCount++;
      }
      return {rowCount};
    }
    return {rowCount:0};
  }};
  const service = createEmployeeMasterRegister({connect:async()=>db});
  const imported = {...employee,employeeId:'cmpl-001a',reportingTo:'CMPL-002'};
  assert.deepEqual(await service.importEmployeeMasterRegister(admin,[imported]),{inserted:1,alreadyImported:0,numberOnAnotherLine:0,notAdded:[]});
  assert.deepEqual(await service.importEmployeeMasterRegister(admin,[imported]),{inserted:0,alreadyImported:1,numberOnAnotherLine:0,notAdded:[]});
  assert.equal(stored.get(employee.key).site_id,siteId);
  assert.equal(stored.get(employee.key).data.employeeId,'CMLL-001a');
  assert.equal(stored.get(employee.key).data.reportingTo,'CMPL-002');
  assert.equal(stored.get(employee.key).data.sources[0].label,'Test workbook');
  assert.equal(statements.filter(sql=>sql==='COMMIT').length,2);
  assert.ok(statements.every(sql=>!/(INSERT INTO|UPDATE|DELETE FROM) hr_records/.test(sql)));
});

test('details correct only the employee ID fields copied from the workbook',async()=>{
  const fields = [
    ['Employee Code','CMPL001'],['EMPLOYEE ID','cmpl-002a'],['EMP ID','CMLL003'],
    ['Employee ID','OTHER-CMPL004'],['Company Code','CMPL'],['Reports To Employee Code','CMPL005'],
  ];
  const service = createEmployeeMasterRegister({
    query:async()=>({rowCount:1,rows:[{name:'Test Employee',sources:[{label:'Workbook',fields}]}]}),
  });
  const result = await service.employeeMasterRegisterDetails(admin,siteId);
  assert.deepEqual(result.sources[0].fields,[
    ['Employee Code','CMLL001'],['EMPLOYEE ID','CMLL-002a'],...fields.slice(2),
  ]);
  assert.equal(fields[0][1],'CMPL001');
});

test('Import Excel reads only the fields a line is told apart by, never every saved field of every line',async()=>{
  // Owner, 12 Dec 2026: choosing a file showed "Unable to complete the request"; the whole register was read first.
  const queries = [];
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    queries.push({sql,params});
    return {rows:[
      {site_name:'Sasti OB',site_code:'WCL-SASTI',source:'register',name:'Test Operator',employeeId:'CMLL7',department:'Mining',designation:null,category:null,reportingTo:null,contact:'9000000000',email:null,status:'ACTIVE'},
    ]};
  }});
  const result = await service.employeeMasterRegister(admin,new URLSearchParams({export:'1',joined:'0',identity:'1'}));
  assert.equal(queries.length,1);
  const select = queries[0].sql.slice(queries[0].sql.lastIndexOf(') SELECT '));
  assert.match(select,/jsonb_to_record\(l\.data\)/);
  // The saved fields themselves are not sent: no data column, no sources.
  assert.doesNotMatch(select,/SELECT[^]*\bl\.data\b[^]*FROM \(/);
  assert.match(queries[0].sql,/LEFT JOIN live/);
  assert.doesNotMatch(queries[0].sql,/UNION ALL/);
  assert.deepEqual(result,{complete:true,rows:[
    {name:'Test Operator',employeeId:'CMLL7',department:'Mining',designation:'',category:'',reportingTo:'',contact:'9000000000',email:'',status:'ACTIVE',site:'Sasti OB'},
  ]});
});

test('export returns every normalized and source column for the full filtered register within the assigned sites',async()=>{
  const queries = [];
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    if ((sql.includes("kind='sites'")&&!sql.startsWith('WITH '))) return {rows:[{id:siteId}]};
    if (/hr_bank_accounts|FROM hr_separations/.test(sql)) return {rows:[]}; // the count of bank accounts and the separation marks are reads of their own
    queries.push({sql,params});
    return {rows:Array.from({length:51},(_,index)=>({
      id:String(index),site_name:'Sasti OB',site_code:'WCL-SASTI',data:{employeeId:`CMLL${index}`,name:'Test Operator',officeData:{Qualification:'ITI'},sources:[{label:'Sheet',fields:[['Bank Name','SBI'],['IFSC','SBIN0001234'],['A/C No.','00123'],['Bank Branch','Sasti'],['Father Name','Parent']]}]},
    }))};
  }});
  const scoped = {actor:'hr-test',permissions:{hrDesktopAccess:menus,site:'WCL-SASTI'}};
  const result = await service.employeeMasterRegister(scoped,new URLSearchParams({export:'1',site:'WCL-SASTI',search:'Operator'}));
  assert.equal(queries.length,1);
  assert.deepEqual(queries[0].params,[[siteId],'WCL-SASTI','operator']);
  assert.match(queries[0].sql,/site_id=ANY\(\$1\)/);
  assert.match(queries[0].sql,/\bdata\b/);
  assert.doesNotMatch(queries[0].sql,/ORDER BY lower\(name\),id LIMIT/i);
  assert.match(queries[0].sql,/r\.data \|\| \(CASE WHEN j\.data IS NULL/);
  assert.match(queries[0].sql,/WITH live AS MATERIALIZED/);
  assert.equal(result.rows.length,51);
  assert.equal(result.rows.at(-1).region,'WCL');
  assert.deepEqual(
    {bankName:result.rows[0].bankName,ifscCode:result.rows[0].ifscCode,accountNo:result.rows[0].accountNo,branch:result.rows[0].branch},
    {bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Sasti'},
  );
  assert.equal(result.rows[0].sources,undefined);
  assert.ok(result.sourceColumns.length>100);
  // One column for one detail (owner, 23 Dec 2026): FATHER NAME is read into Father / Spouse Name, on the Personal tab.
  assert.ok(!result.sourceColumns.some(column=>column.key==='FATHERNAME'||column.key==='FATHERSNAME'));
  assert.deepEqual(result.sourceColumns.find(column=>column.key==='FATHERSPOUSENAME'),{key:'FATHERSPOUSENAME',label:'Father / Spouse Name',tab:'Joining & Personal Details'});
  assert.equal(result.sourceColumns.find(column=>column.key==='UAN').tab,'Statutory & Licence');
  assert.ok(result.sourceColumns.some(column=>column.key==='NOMINEENAME'));
  assert.deepEqual(result.rows[0].sourceValues,{FATHERSPOUSENAME:'Parent',QUALIFICATION:'ITI'});
});

test('report exposes only the requested bank detail fields and accepts their common workbook headings',()=>{
  const details=reportBankDetails({sources:[{fields:[
    ['A-Form No','AF-009'],['Name of Bank','State Bank of India'],['IFSC Code','SBIN0001234'],['Bank Account Number','0012345'],['Branch Name','Nagpur'],
    ['UAN','not a bank report column'],
  ]}]});
  assert.deepEqual(details,{aFormNo:'AF-009',bankName:'State Bank of India',ifscCode:'SBIN0001234',accountNo:'0012345',branch:'Nagpur'});
});

test('Bank Details import links by Employee ID and updates only its five detail fields',async()=>{
  const writes=[];const db={release(){},query:async(sql,params)=>{
    if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[]};
    if(sql.startsWith('SELECT id,name'))return {rows:[{id:'line-1',name:'Test Employee',employee_id:'CMLL123'}]};
    if(sql.startsWith('UPDATE hr_employee_master_register')){writes.push(JSON.parse(params[1]));return {rowCount:1};}
    return {rowCount:1,rows:[]};
  }};
  const service=createEmployeeMasterRegister({connect:async()=>db});
  const result=await service.importEmployeeBankDetails(admin,[{employeeId:'CMPL123',aFormNo:'AF-009',name:'Test Employee',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Nagpur'}]);
  assert.deepEqual(result,{updated:1});
  assert.deepEqual(writes,[{aFormNo:'AF-009',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Nagpur'}]);
});

// Bank Details › Delete all is closed since 21 Dec 2026 (employee-delete.test.mjs): an employee is deleted only with the owners' OTP.

test('editing a register entry preserves site scope and rejects stale saves',async()=>{
  const writes = [];
  const employeeId = '20000000-0000-4000-8000-000000000009';
  const scoped = {actor:'hr-test',permissions:{hrDesktopAccess:menus,site:'WCL-SASTI'}};
  const db = {release(){},query:async(sql,params)=>{
    if (sql.includes('FOR UPDATE')) {
      assert.deepEqual(params,[employeeId,[siteId]]);
      return {rows:[{version:3,site_id:siteId,site_code:'WCL-SASTI',site_name:'Sasti OB',data:{sources:[{fields:[['Nominee Name','Old Nominee']]}]}}]};
    }
    if (sql.startsWith('SELECT id,code')) return {rows:[{id:siteId,code:'WCL-SASTI'}]};
    if (sql.includes('UPDATE hr_employee_master_register')) writes.push(params);
    return {rowCount:0};
  }};
  const service = createEmployeeMasterRegister({connect:async()=>db,query:async()=>({rows:[{id:siteId}]})});
  await assert.rejects(service.updateEmployeeMasterRegister(scoped,employeeId,{version:2,changes:{name:'New name'}}),{status:409});
  await assert.rejects(service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{siteCode:'NCL-DUDE'}}),{status:403});
  await assert.rejects(service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{sources:[]}}),{status:400});
  assert.equal(writes.length,0);
  assert.deepEqual(await service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{employeeId:'CMPL-04',aFormNo:'AF-009',contact:'123'},sourceChanges:{NOMINEENAME:'New Nominee'}}),{saved:true});
  assert.deepEqual(writes,[[employeeId,'{"employeeId":"CMLL-04","aFormNo":"AF-009","contact":"123","sourceOverrides":{"NOMINEENAME":"New Nominee"}}',siteId,'WCL-SASTI','Sasti OB']]);
  // Camp / Non-Camp (owner, 2 Dec 2026): stored as the joining form stores it; anything else is refused.
  await assert.rejects(service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{accommodation:'Hostel'}}),{status:400,message:/Non-Camp must be/});
  assert.deepEqual(await service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{accommodation:'Non-Camp'}}),{saved:true});
  assert.equal(writes[1][1],'{"accommodation":"NonCamp"}');
  // Mess Plan (owner, 2 Dec 2026): a plan code of the Mess Master, read from the code or its words.
  await assert.rejects(service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{messPlan:'D999'}}),{status:400,message:/Mess Plan must be/});
  assert.deepEqual(await service.updateEmployeeMasterRegister(scoped,employeeId,{version:3,changes:{messPlan:'₹500 per month (fixed)'}}),{saved:true});
  assert.equal(writes[2][1],'{"messPlan":"M500"}');
});

test('Edit returns every source column with its current override while preserving the imported value',async()=>{
  const data={employeeId:'CMLL123',name:'Test Employee',sources:[{label:'Sheet',fields:[['Nominee Name','Imported Nominee'],['Pancard Number','ABCDE1234F']]}],sourceOverrides:{NOMINEENAME:'Corrected Nominee'}};
  const service=createEmployeeMasterRegister({query:async(sql)=>sql.startsWith('SELECT id,code')?{rows:[{id:siteId,code:'WCL-SASTI'}]}:{rowCount:1,rows:[{name:'Test Employee',version:2,siteCode:'WCL-SASTI',edit_data:data}]}});
  const result=await service.employeeMasterRegisterDetails(admin,siteId,true);
  assert.deepEqual(result.fields,{employeeId:'CMLL123',name:'Test Employee'});
  assert.ok(result.sourceColumns.length>100);
  assert.ok(result.sourceColumns.some(column=>column.key==='NOMINEENAME'));
  // PANCARD NUMBER is read into the one PAN No. column; an Edit of it is saved under PANNO.
  assert.ok(result.sourceColumns.some(column=>column.key==='PANNO')&&!result.sourceColumns.some(column=>column.key==='PANCARDNUMBER'));
  assert.deepEqual(result.sourceValues,{NOMINEENAME:'Corrected Nominee',PANNO:'ABCDE1234F'});
});

test('Edit returns the complete Employee Master schema even when this employee source has no extra columns',async()=>{
  const data={employeeId:'CMLL124',name:'Sparse Employee',sources:[{label:'Small Sheet',fields:[['Employee ID','CMLL124']]}]};
  const service=createEmployeeMasterRegister({query:async(sql)=>sql.startsWith('SELECT id,code')?{rows:[{id:siteId,code:'WCL-SASTI'}]}:{rowCount:1,rows:[{name:'Sparse Employee',version:1,siteCode:'WCL-SASTI',edit_data:data}]}});
  const result=await service.employeeMasterRegisterDetails(admin,siteId,true);
  assert.ok(result.sourceColumns.length>100);
  assert.ok(result.sourceColumns.some(column=>column.key==='NOMINEENAME'));
  assert.ok(result.sourceColumns.some(column=>column.key==='COLUMN44'));
  assert.deepEqual(result.sourceValues,{});
});

test('Majri OB uses saved salary fields, joining data and recognized payroll categories',async()=>{
  const fromRegister = (id,data,joining_pay)=>({
    id,data,joining_pay,site_code:'WCL-MAJRI',site_name:'Majri OB',source:'register',
  });
  const rows = [
    fromRegister('1',{category:'SKILLED',monthlyGrossSalary:'25,500',fixedSalary:'27,000'}),
    fromRegister('2',{category:'SEMI SKILLED'},{scheme:'NON',skill:'1443',monthlyGrossSalary:'32000'}),
    fromRegister('3',{category:'Contract',sources:[{fields:[['Salary Scheme','HPC'],['Skill Category','1341']]}]},{scheme:'NON',skill:'1443'}),
    fromRegister('4',{category:'Contract',sources:[{fields:[['Monthly Gross Salary','₹28,250.50'],['Fixed Salary','30000']]}]}),
  ];
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    assert.equal(params[1],'WCL-MAJRI');
    assert.match(sql,/e.data->>'siteId'=p.site_id::text/);
    assert.match(sql,/HAVING count\(\*\)=1/);
    return {rows:[{total:rows.length,rows,sites:[],labels:['Monthly Gross Salary','Fixed Salary']}]};
  }});
  const result = await service.employeeMasterRegister(admin,new URLSearchParams({site:'WCL-MAJRI'}));
  assert.deepEqual(result.rows.map(({salaryScheme,skill})=>[salaryScheme,skill]),[
    ['HPC','C – Skilled'],['NON-HPC','D – Highly Skilled'],['HPC','A – Unskilled'],['',''],
  ]);
  assert.deepEqual(result.rows.map(({monthlyGrossSalary,fixedSalary})=>[monthlyGrossSalary,fixedSalary]),[[25500,null],[32000,32000],[null,null],[28250.5,null]]);
  assert.ok(result.sourceColumns.length>100);
});

test('Employee Master fills missing classification using saved payroll values for the page and site',async()=>{
  const rows = [
    {id:'1',site_name:'Majri OB',site_code:'WCL-MAJRI',data:{employeeId:'CMLL0042',category:'Contract'}},
    {id:'2',site_name:'Majri OB',site_code:'WCL-MAJRI',data:{employeeId:'CMLL43',category:'Skilled'}},
    {id:'3',site_name:'Majri OB',site_code:'WCL-MAJRI',data:{employeeId:'CMLL44',category:'Contract'}},
  ];
  const service = createEmployeeMasterRegister({query:async()=>({rows:[{total:3,rows,sites:[]}]})},{
    readPayrollClassification:async(grant,site,numbers)=>{
      assert.equal(grant,'test-grant');
      assert.equal(site,'Majri OB');
      assert.deepEqual(numbers,['42','44']);
      return new Map([['42',{scheme:'FIX',skill:'B'}]]);
    },
  });
  const result = await service.employeeMasterRegister(admin,new URLSearchParams({site:'WCL-MAJRI'}),'test-grant');
  assert.deepEqual(result.rows.map(({salaryScheme,skill})=>[salaryScheme,skill]),[
    ['NON-HPC','B – Semi-Skilled'],['HPC','C – Skilled'],['',''],
  ]);
});

test('Employee Master lists the employees who joined through HR Pulse with the imported lines, one line per number',async()=>{
  const queries = [];
  const joiner = {id:'j1',site_name:'Majri OB',site_code:'WCL-MAJRI',source:'joining',data:{employeeId:'CMLL22501',name:'New Joiner',designation:'Tipper Driver',workingHours:'12 hours',bankName:'SBI'}};
  const imported = {id:'r1',site_name:'Majri OB',site_code:'WCL-MAJRI',source:'register',data:{employeeId:'CMLL101',name:'Imported One',sources:[{label:'Sheet',fields:[]}]}};
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    if (/hr_bank_accounts|FROM hr_separations/.test(sql)) return {rows:[]}; // the count of bank accounts and the separation marks are reads of their own
    queries.push({sql,params});
    if (sql.includes('count(*)')) return {rows:[{total:2,rows:[imported,joiner],sites:[{site_code:'NAGPUR-CO',site_name:'Nagpur CO',source:'joining'},{site_code:'WCL-MAJRI',site_name:'Majri',source:'joining'},{site_code:'WCL-MAJRI',site_name:'Majri OB',source:'register'}]}]};
    return {rows:[imported,joiner]};
  }});
  const result = await service.employeeMasterRegister(admin,new URLSearchParams());
  assert.equal(result.total,2);
  assert.deepEqual(result.rows.map(row=>[row.id,row.employeeId,row.site,row.region,row.source]),[['r1','CMLL101','Majri OB','WCL',undefined],['j1','CMLL22501','Majri OB','WCL','joining']]);
  assert.deepEqual(result.sites,[{code:'WCL-MAJRI',label:'Majri OB'},{code:'NAGPUR-CO',label:'Nagpur CO'}]);
  assert.equal(queries.filter(q=>q.sql.includes('count(*) FROM matching')).length,1,'page, count and site choices share one database read');
  assert.equal(queries.length,2,'and the column names are one read of their own');
  assert.doesNotMatch(queries[0].sql,/jsonb_array_elements\(r\.data->'sources'\) AS workbook/,'the page no longer unpacks every saved field');
  for (const {sql} of queries) {
    assert.match(sql,/^WITH live AS MATERIALIZED/);
    assert.match(sql,/imported AS MATERIALIZED/);
    assert.match(sql,/UNION ALL/);
    // Read from the joining record, never copied: only people whose form is done, and not one an imported line holds.
    assert.match(sql,/e\.kind='employees' AND e\.status IN \('ACTIVE','APPROVED','INACTIVE'\)/);
    assert.match(sql,/NOT EXISTS \(SELECT 1 FROM hr_employee_master_register/);
    assert.doesNotMatch(sql,/Aadhaar|PAN No/);
    assert.doesNotMatch(sql,/^\s*(INSERT|UPDATE|DELETE)/im);
  }
  // The register's own Excel import asks for imported lines only, but still reads a matching live employee to overlay
  // any Update Existing Employee changes instead of exporting a stale copy.
  queries.length = 0;
  await service.employeeMasterRegister(admin,new URLSearchParams({export:'1',joined:'0'}));
  assert.equal(queries.length,1);
  assert.match(queries[0].sql,/LEFT JOIN live/);
  assert.doesNotMatch(queries[0].sql,/UNION ALL/);
});

// Owner, 18 Dec 2026 (CMLL22675, Shubham Kumar: Edit said "This employee joined through HR Pulse…"): "give this edit
// option enabled in employee master", then "still unable to edit site office make everything editable in employee
// master". A joined employee with no Excel line is edited here, saved on the joining form; only the Employee ID is locked.
test('a joined employee with no Excel line is viewed with work details only and edited on the joining form',async()=>{
  const id = '20000000-0000-4000-8000-000000000001';
  const fields = {employeeId:'CMPL22501',name:'New Joiner',designation:'Tipper Driver',workingHours:'12 hours',bankName:'SBI',accountNo:'00123',ifscCode:'SBIN0001234',branch:'Majri',aFormNo:'AF-1',
    salaryScheme:'HPC',officeData:{'Aadhaar No. *':'123412341234'}};
  const form = {id,name:'New Joiner',code:'CMPL22501',status:'ACTIVE',version:7,site_code:'WCL-MAJRI',fields:{...fields,status:'ACTIVE'},data:{...fields,status:'ACTIVE'}};
  const joinedWrites = [], statements = [];
  const query = async(sql)=>{
    statements.push(sql);
    if (sql.startsWith('SELECT code,name')) return {rows:[{code:'WCL-MAJRI',name:'Majri OC'},{code:'CMLL-CO',name:'Nagpur Corporate Office'}]};
    if (sql.includes('FROM hr_employee_master_register')&&!sql.includes('FROM hr_records e')) return {rows:[],rowCount:0};
    if (sql.includes('FROM hr_records e')) { assert.match(sql,/e\.id=\$1/); return {rowCount:1,rows:[form]}; }
    return {rows:[],rowCount:0};
  };
  const service = createEmployeeMasterRegister({query,connect:async()=>({query,release(){}})},
    {writeJoined:async(_db,profile,formId,version,office,extra={})=>{joinedWrites.push({actor:profile.actor,formId,version,office,extra});}});
  assert.deepEqual(await service.employeeMasterRegisterDetails(admin,id),{name:'New Joiner',source:'joining',sources:[],
    fields:{employeeId:'CMLL22501',name:'New Joiner',designation:'Tipper Driver',workingHours:'12 hours',salaryScheme:'HPC',status:'ACTIVE'}});
  const edit = await service.employeeMasterRegisterDetails(admin,id,true);
  assert.equal(edit.version,7);
  assert.equal(edit.source,'joining');
  assert.equal(edit.siteCode,'WCL-MAJRI');
  assert.equal(edit.canRemove,false);
  assert.deepEqual(edit.joined,{code:'CMLL22501',status:'ACTIVE',version:7});
  assert.equal(edit.fields.employeeId,'CMLL22501');
  assert.equal(edit.fields.accountNo,'00123');
  // Aadhaar and the rest of the joining form never leave the server.
  assert.equal(edit.fields.officeData,undefined);
  // 30 Dec 2026: the bank on record is read only too; it is changed under Bank accounts.
  assert.deepEqual(Object.keys(edit.locked).sort(),['accountNo','bankName','branch','employeeId','fixedSalary','ifscCode']);
  // Every active site of the login, not only the seven mines.
  assert.deepEqual(edit.sites,[{code:'WCL-MAJRI',label:'Majri OB'},{code:'CMLL-CO',label:'Nagpur Corporate Office'}]);

  // What the dialog sends back unchanged is no change; the rest goes to the joining form.
  assert.deepEqual(await service.updateEmployeeMasterRegister(admin,id,{version:7,joinedVersion:7,changes:{designation:'Dumper Operator',contact:'9876543210',employeeId:'CMLL22501',
    salaryScheme:'Site Staff',skill:'C – Skilled',monthlyGrossSalary:'₹30,000',weeklyOff:'Monday',accommodation:'Non-Camp',status:'LEFT',leavingDate:'2026-12-18',siteCode:'CMLL-CO'}}),
    {saved:true,joiningForm:['Designation *','Mobile *','Salary Type','Salary Structure /Scheme','Skill Category','Monthly Gross Salary','Weekly Off','Accommodation Category','siteCode','status','leavingDate']});
  assert.deepEqual(joinedWrites,[{actor:'hr-test',formId:id,version:7,
    office:{'Designation *':'Dumper Operator','Mobile *':'9876543210','Salary Type':'SITE_STAFF','Salary Structure /Scheme':'SITE_STAFF (Non-HPC, PH not paid)','Skill Category':'1409',
      'Monthly Gross Salary':'30000','Weekly Off':'Monday','Accommodation Category':'NonCamp'},
    extra:{siteCode:'CMLL-CO',status:'LEFT',leavingDate:'2026-12-18'}}]);
  assert.equal(statements.at(-1),'COMMIT');
  assert(!statements.some(sql=>sql.includes('UPDATE hr_employee_master_register')));
  const refuse = (input,expected)=>assert.rejects(service.updateEmployeeMasterRegister(admin,id,{version:7,...input}),expected);
  await refuse({changes:{employeeId:'CMLL22502'}},{status:409,message:/Employee Code/});
  await refuse({changes:{fixedSalary:'30000'}},{status:409,message:/Monthly Gross Salary/});
  await refuse({changes:{name:'New Joiner'},sourceChanges:{NOMINEENAME:'X'}},{status:409,message:/no Excel line/});
  await refuse({changes:{skill:'Z'}},{status:400,message:/A, B, C or D/});
  await refuse({changes:{status:'Gone'}},{status:400,message:/ACTIVE or LEFT/});
  await refuse({changes:{salaryScheme:'Piece rate'}},{status:400,message:/HPC, NON-HPC or Site Staff/});
  await refuse({changes:{designation:'Tipper Driver'}},{status:400,message:'Make a change before saving.'});
  await assert.rejects(service.updateEmployeeMasterRegister(admin,id,{version:6,changes:{designation:'X'}}),{status:409,message:/joining form of this employee changed/});
  assert.equal(joinedWrites.length,1);
  assert.equal(statements.at(-1),'ROLLBACK');
});

test('column names are read apart from the page, kept ten minutes and never block it again',async()=>{
  let reads=0,answer=async()=>({rows:[{labels:['OLD']}]});
  const pool={query:(sql,values)=>{reads++;return answer(sql,values);}};
  let time=1_000_000;const now=()=>time;
  const ask=(scope=null)=>employeeRegisterLabels(pool,{lines:'WITH lines AS ()',scope},now);
  assert.deepEqual(await Promise.all([ask(),ask()]),[['OLD'],['OLD']]);
  assert.equal(reads,1,'two pages at once share one read');
  time+=LABELS_KEEP_MS-1;assert.deepEqual(await ask(),['OLD']);assert.equal(reads,1);
  let finish;answer=()=>new Promise(resolve=>{finish=resolve;});
  time+=1;assert.deepEqual(await ask(),['OLD'],'an old list is given at once while the new one is read');
  assert.equal(reads,2);
  finish({rows:[{labels:['NEW']}]});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await ask(),['NEW']);assert.equal(reads,2);
  answer=async()=>({rows:[{labels:['SITE']}]});
  assert.deepEqual(await ask(['b','a']),['SITE'],'another login scope has its own list');
  assert.deepEqual(await ask(['a','b']),['SITE']);assert.equal(reads,3);
});

test('a failed read of the column names does not fail the page, and is tried again',async t=>{
  const logged=t.mock.method(console,'error',()=>{});
  let fail=true;
  const pool={query:async()=>{if(fail)throw Object.assign(new Error('canceling statement due to statement timeout'),{code:'57014'});return {rows:[{labels:['A']}]};}};
  const ask=()=>employeeRegisterLabels(pool,{lines:'WITH lines AS ()',scope:null});
  assert.deepEqual(await ask(),[]);
  assert.equal(logged.mock.callCount(),1);
  fail=false;assert.deepEqual(await ask(),['A']);
});

test('Employee Master status chips: each Status of the site and search with its count, and the chosen one filters the page and Print/Export',async()=>{
  const queries = [];
  const row = {id:'r1',site_name:'Majri OB',site_code:'WCL-MAJRI',source:'register',data:{employeeId:'CMLL101',name:'Imported One',status:'Authorised'}};
  const service = createEmployeeMasterRegister({query:async(sql,params)=>{
    if (/hr_bank_accounts|FROM hr_separations/.test(sql)) return {rows:[]}; // the count of bank accounts and the separation marks are reads of their own
    queries.push({sql,params});
    if (sql.includes('count(*) FROM matching')) return {rows:[{total:1,rows:[row],sites:[],statuses:[
      {key:'WORKING',label:'ACTIV',count:'8100'},{key:'SUSPENDED',label:'Suspended',count:'12'},{key:'NOTSET',label:'',count:'3'},
    ]}]};
    return {rows:[row]};
  }});
  const page = await service.employeeMasterRegister(admin,new URLSearchParams({status:' working '}));
  const pageRead = queries.find(q=>q.sql.includes('count(*) FROM matching'));
  assert.equal(pageRead.params[5],'WORKING','the chosen status is the sixth value of the page read');
  // The chips are groups (owner, 23 Dec 2026): Active, ACTIV, PRESENT, AUTHORISED and LEAVE are one chip, Working.
  assert.match(pageRead.sql,/IN \('ACTIVE','ACTIV','PRESENT','AUTHORISED','AUTHORIZED','LEAVE'[^)]*\) THEN 'WORKING'/);
  assert.match(pageRead.sql,/AND \(\$6='' OR \(CASE[\s\S]*?END\)=\$6\)/);
  assert.match(pageRead.sql,/AS statuses/);
  assert.deepEqual(page.statuses,[{key:'WORKING',label:'Working',count:8100},{key:'SUSPENDED',label:'Suspended',count:12},{key:'NOTSET',label:'Status not set',count:3}]);
  // No status chosen: the page read is as before, with '' for the status.
  queries.length = 0;
  const all = await service.employeeMasterRegister(admin,new URLSearchParams());
  assert.equal(queries.find(q=>q.sql.includes('count(*) FROM matching')).params[5],'');
  assert.equal(all.total,1);
  // Print/Export (export=1) follows the chip; without one its values stay [scope, site, search].
  queries.length = 0;
  await service.employeeMasterRegister(admin,new URLSearchParams({export:'1',status:'notset'}));
  assert.deepEqual(queries.at(-1).params,[null,'','','NOTSET']);
  assert.match(queries.at(-1).sql,/END\)=\$4/);
  queries.length = 0;
  await service.employeeMasterRegister(admin,new URLSearchParams({export:'1'}));
  assert.deepEqual(queries.at(-1).params,[null,'','']);
  assert.doesNotMatch(queries.at(-1).sql,/=\$4/);
});

test('Employee Master: the headings of one detail are one column, and an Edit of it is the value from then on',async()=>{
  const {mergeSourceValues,mergeSourceColumns,statusGroup}=await import('./employee-master-columns.mjs');
  const date=value=>String(value).replace(/\//g,'-');
  const shown=mergeSourceValues({AADHARNO:'4521 8830 1234',AADHARNUMBER:'452188301234',DOB:'14/06/1988',DATEOFBIRTH:'14-06-1988',
    UANNO:'101',UAN:'202',VILL:'Barwani',PS:'Morwa',MOBILENUMBER:'9826011111',REMARK:'kept'},{},date);
  // The same number written two ways is one value; two different numbers are both shown and counted.
  assert.deepEqual(shown.values,{DATEOFBIRTH:'14-06-1988',AADHAARNO:'4521 8830 1234',PERMANENTADDRESS:'Barwani, PS Morwa',UAN:'202 · 101',REMARK:'kept'});
  assert.deepEqual(shown.multi,{UAN:2});
  // A workbook's mobile fills the line's own Contact where it is blank; it has no column of its own.
  assert.deepEqual(shown.fallback,{contact:'9826011111'});
  assert.deepEqual(mergeSourceValues({UANNO:'101',UAN:'303'},{UAN:'303'}).values,{UAN:'303'});
  assert.deepEqual(mergeSourceValues({UANNO:'101'},{UAN:''}).values,{},'a cleared Edit shows blank');
  const columns=mergeSourceColumns([{key:'AADHARNO',label:'AADHAR NO'},{key:'REMARK',label:'REMARK'},{key:'MOBILENUMBER',label:'MOBILE NUMBER'}]);
  assert.ok(columns.some(column=>column.key==='AADHAARNO'&&column.tab==='Joining & Personal Details'));
  assert.ok(columns.some(column=>column.key==='DLNUMBER'&&column.tab==='Statutory & Licence'));
  assert.deepEqual(columns.at(-1),{key:'REMARK',label:'REMARK'});
  assert.ok(!columns.some(column=>['AADHARNO','MOBILE','MOBILENUMBER'].includes(column.key)));
  assert.deepEqual(['Activ','PRESENT','authorised','Leave','LEFT','Trial – under approval','','Prepared','Suspended'].map(statusGroup),
    ['WORKING','WORKING','WORKING','WORKING','LEFT','TRIAL','NOTSET','NOTSET','SUSPENDED']);
});

/* Owner, 30 Dec 2026: "add a column of Employee Master for the number of accounts". The list's accounts, and the bank on record
   when the list does not hold it yet; a trial line has none; not read is said, never guessed. */
test('Employee Master counts the bank accounts of each line: the list, and the bank on record the list does not hold yet',async()=>{
  const line=(id,data)=>({id,site_name:'Majri OB',site_code:'WCL-MAJRI',source:'register',data});
  const rows=[
    line('1',{employeeId:'CMLL0101',name:'Two Listed',accountNo:'39996200001'}),
    line('2',{employeeId:'CMLL102',name:'Never Opened',accountNo:'1234 5678-901'}),
    line('3',{employeeId:'CMLL103',name:'No Bank'}),
    line('4',{employeeId:'CMPL104',name:'Changed By Another Road',accountNo:'777700001111'}),
    line('5',{employeeId:'',name:'No Number',sources:[{fields:[['Account No','555500001111']]}]}),
    {...line('6',{employeeId:'TF/2026-27/014',name:'Trial Person'}),source:'trial'},
  ];
  let asked;
  const pool={query:async(sql,params)=>{
    if(/hr_bank_accounts/.test(sql)){asked=params[0];assert.match(sql,/status='LISTED'/);
      return {rows:[{person_key:'n:101',numbers:['39996200001','25480100009876']},{person_key:'n:104',numbers:['111100002222']}]};}
    return {rows:[{total:rows.length,rows,sites:[]}]};
  }};
  const result=await createEmployeeMasterRegister(pool).employeeMasterRegister(admin,new URLSearchParams({site:'WCL-MAJRI'}));
  assert.deepEqual(asked,['n:101','n:102','n:103','n:104','id:5']);
  assert.deepEqual(result.rows.map(row=>row.bankAccounts),['2','1','0','2','1','']);
  assert.equal(result.bankAccountsRead,true);
  // The download reads the lines themselves.
  const whole={query:async(sql,params)=>/hr_bank_accounts/.test(sql)?pool.query(sql,params):{rows}};
  const download=await createEmployeeMasterRegister(whole).employeeMasterRegister(admin,new URLSearchParams({site:'WCL-MAJRI',export:'1'}));
  assert.deepEqual(download.rows.map(row=>row.bankAccounts),['2','1','0','2','1','']);
  const failing={query:async sql=>{if(/hr_bank_accounts/.test(sql))throw new Error('down');return {rows:[{total:rows.length,rows,sites:[]}]};}};
  const error=console.error;console.error=()=>{};
  try{
    const got=await createEmployeeMasterRegister(failing).employeeMasterRegister(admin,new URLSearchParams({site:'WCL-MAJRI'}));
    assert.equal(got.bankAccountsRead,false);
    assert.deepEqual(got.rows.map(row=>row.bankAccounts),['Not read','Not read','Not read','Not read','Not read','']);
  }finally{console.error=error;}
});

// Employee Separation (30 Dec 2026): the highlight on the list. A done separation marks only a line that is LEFT, an open one only a working line.
test('Employee Master marks a person whose separation is approved (F&F pending) or done, and never the reason', async () => {
  const row=(id,employeeId,status)=>({id,site_name:'Majri OC',site_code:'WCL-MAJRI',source:'register',data:{employeeId,name:id,status}});
  const rows=[row('a','CMPL1','ACTIVE'),row('b','CMLL2','LEFT'),row('c','CMLL3','ACTIVE'),row('d','CMLL4','ACTIVE')];
  const mark=(number,status)=>({number,sepNo:1,addedAt:'2026-12-01T00:00:00Z',status,exitDate:'2026-12-17'});
  const pool={query:async(sql)=>/FROM hr_separations/.test(sql)?{rows:[mark('1','APPROVED'),mark('2','CLOSED'),mark('3','CLOSED')]}:/hr_bank_accounts/.test(sql)?{rows:[]}:{rows:[{total:4,rows,sites:[]}]}};
  const list=await createEmployeeMasterRegister(pool).employeeMasterRegister({permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}},new URLSearchParams());
  assert.deepEqual(list.rows.map(one=>one.separation?.words||''),['Exit 17-12-2026 · F&F pending','Separated · exit 17-12-2026','','']);
});

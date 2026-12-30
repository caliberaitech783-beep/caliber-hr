import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';
import {trialJoiningStatuses} from './trial-joining-status.mjs';

test('joining status matches persisted form numbers across browser and server trial IDs',async()=>{
 const result=await trialJoiningStatuses({query:async(sql,args)=>{
  assert.deepEqual(args,[['TF/2026-27/0001']]);
  assert.match(sql,/kind='trialJoinings'/);
  return {rows:[{name:'TF/2026-27/0001',data:{formNo:'TF/2026-27/0001',employeeCode:'EMP-1',employeeId:'employee-id'}}]};
 }},['TF/2026-27/0001']);
 assert.deepEqual(result.get('TF/2026-27/0001'),{employeeCode:'EMP-1',employeeId:'employee-id'});
 assert.equal((await trialJoiningStatuses({query(){assert.fail('No query for empty queue');}},[])).size,0);
});

const profile={actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}};
const id='00000000-0000-4000-8000-000000000001';
const trial={id,site:'Jayant OB East',formNo:'TF/2026-27/226',stage:'done',result:'PASS',post:'Driver',aadhaar:'234500000000',
 history:['pm','ohr','rhr','director'].map(role=>({role,action:'Approved'}))};
const employee={code:'EMP-1',name:'Sample Candidate',joiningDate:'2026-11-12',category:'Permanent',companyId:id,
 __officeData:{
  'Joining Category *':'NCL','Employee Code':'EMP-1','Full Name as per Aadhar':'Sample Candidate','Full Name *':'Sample Candidate',
  'Father / Spouse Name *':'Sample Parent','Mobile *':'9876543210','Aadhaar No. *':trial.aadhaar,
  'Marital Status':'Single','Identification mark':'Mole on left hand','PAN No.':'ABCDE1234F','Present Address':'Sample Address','Reference Type':'Supervisor','Reference Name':'Sample Referrer',
  'Emergency Contact Name':'Sample Contact','Emergency Contact Number':'9876543211','Department *':'Driver','Sub-department *':'Heavy Vehicles',
  'Designation *':'Tipper Driver','Employee Category':'Driver','Reporting To':'Site Manager','Joining Date *':'2026-11-12','Shift *':'General','Working Hours *':'12 hours',
  'Employment Type':'Permanent','Salary Type':'HPC','Site / Project':'Jayant OB East','PT State':'Madhya Pradesh','Skill Category':'1341',
  'A-Form No.':'A-1','Driving Licence No.':'DL123','DL Issue Date':'2020-01-01','DL Valid Upto':'2030-01-01','Mess Plan':'NO',
  'Trial Form No.':trial.formNo,'Candidate photo':'photo.jpg','Aadhaar (masked display)':'aadhaar.pdf','Bank proof / cancelled cheque':'passbook.jpg','Driving licence':'licence.pdf',
 }};

test('only a completed trial in the matching post can use direct employee save',async()=>{
 const service=createService({connect:()=>assert.fail('invalid clearances must fail before saving')});
 await assert.rejects(service.saveTrialEmployee(profile,{employee,trial:{...trial,result:'FAIL'}}),{status:400});
 await assert.rejects(service.saveTrialEmployee(profile,{employee,trial:{...trial,formNo:'TF/2026-27/26'}}),{status:400});
 await assert.rejects(service.saveTrialEmployee(profile,{employee,trial:{...trial,history:trial.history.slice(0,2)}}),{status:400});
 await assert.rejects(service.saveTrialEmployee(profile,{employee:{...employee,__officeData:{...employee.__officeData,'Employee Category':'Staff'}},trial}),{status:400});
 await assert.rejects(service.saveTrialEmployee(profile,{employee:{...employee,__officeData:{...employee.__officeData,'Aadhaar No. *':'234500000001'}},trial}),{status:400});
 await assert.rejects(service.saveTrialEmployee({actor:'other',permissions:{hrDesktopAccess:['Employee Directory']}},{employee,trial}),{status:403});
});

test('a passed trial creates an active employee once without creating an approval',async()=>{
 let linked, active=false, employees=0;
 const db={release(){},async query(sql,params){
  if(sql.startsWith("SELECT code,name FROM hr_records WHERE kind='sites'"))return {rows:[{code:'NCL-JAYANT'}]};
  if(sql.includes("kind='joiningHierarchies'"))return {rows:[{code:'NCL-JAYANT',data:{group:'NCL',steps:[{label:'HR Manager',approvers:['hr']}]}}]};
  if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)||sql.includes('pg_advisory_xact_lock')||sql.includes('INSERT INTO hr_audit')) return {rows:[]};
  if(sql.startsWith("SELECT id,data FROM hr_records WHERE kind='trialForms'"))return {rows:[{id,data:{site:trial.site,stage:'CLEARED',history:trial.history,fields:{Result:'PASS','Aadhaar no.':trial.aadhaar,'If PASS – recommended for':'Driver'}}}]};
  if (sql.includes("data->>'employeeCode'")) return {rows:[]}; // no number was given at the trial (trial-employee-id.mjs)
  if (sql.includes("WHERE t.kind='trialJoinings'")) return {rows:linked?[linked]:[]};
  if(sql.startsWith("SELECT id FROM hr_records WHERE kind=$1")&&params[0]==='sites'){
   assert.equal(params[1],'NCL-JAYANT');
   return {rows:[{id}],rowCount:1};
  }
  if (sql.startsWith('SELECT * FROM hr_records')) return {rows:[{id,kind:'companies',data:{}}],rowCount:1};
  if (sql.startsWith('INSERT INTO hr_records')&&params[1]==='employees') {
   employees++;
   return {rows:[{id:params[0],code:params[2],data:params[4]}]};
  }
  if (sql.includes("SET status='ACTIVE'")&&sql.includes('trialJoiningId')) {active=true;return {rows:[]};}
  if (sql.includes("'trialJoinings'")) {
   assert.equal(active,true);
   linked={data:{...params[3],siteId:params[3].siteId||''},created_by:params[4],status:'ACTIVE'};
   return {rows:[]};
  }
  if (sql.startsWith('SELECT kind,code,status FROM hr_records')) return {rows:[]}; // Working Hour Master (working-hours.mjs)
  // No earlier rejection of this Aadhaar (candidate-block-rules.mjs, owner 30 Dec 2026): the site, the trial forms, the joining forms.
  if (sql.startsWith("SELECT name,code FROM hr_records WHERE kind='sites'")) return {rows:[{name:'Jayant OB',code:'NCL-JAYANT'}]};
  if (sql.includes("t.data->'lastDecision' AS last")||sql.includes("e.data->'candidateRejections' AS rejections")) return {rows:[]};
  if (sql.includes("r.kind='employees' AND r.code=$1")) return {rows:[]}; // no form holds the code yet (employee-number.mjs)
  assert.fail('Unexpected query: '+sql);
 }};
 const service=createService({connect:async()=>db});
 assert.deepEqual(await service.saveTrialEmployee(profile,{employee,trial}),{imported:1,submitted:0,status:'ACTIVE'});
 assert.equal(linked.data.employeeCode,'EMP-1');
 assert.equal(linked.data.siteId,id);
 assert.deepEqual(await service.saveTrialEmployee(profile,{employee,trial}),{imported:1,submitted:0,status:'ACTIVE'});
 const colleague={actor:'colleague',permissions:{application:'HR',hrDesktopAccess:['Employee Master'],hrTrialAssignments:[]}};
 await assert.rejects(service.saveTrialEmployee(colleague,{employee,trial:{...trial,id:'00000000-0000-4000-8000-000000000002'}}),{status:409});
 await assert.rejects(service.saveTrialEmployee(profile,{employee:{...employee,code:'EMP-2'},trial}),{status:409});
 assert.equal(employees,1);
});

test('joining requests fail before an employee record is written when mandatory data is missing',async()=>{
 const db={release(){},async query(sql){
  // Reading Working Hour Master (working-hours.mjs) is not a write.
  assert.ok(['BEGIN','ROLLBACK'].includes(sql)||sql.startsWith('SELECT kind,code,status FROM hr_records'),'Unexpected write: '+sql);
 }};
 const service=createService({connect:async()=>db});
 const incomplete={...employee,__officeData:{...employee.__officeData,'Mess Plan':' '}};
 await assert.rejects(service.importEmployees(profile,[incomplete],true),/Mess Plan is required/);
 const incompleteTrial={...employee,__officeData:{...employee.__officeData,'Driving licence':''}};
 await assert.rejects(service.saveTrialEmployee(profile,{employee:incompleteTrial,trial}),/Driving licence is required/);
});

/* 26 Dec 2026, the Column Status file on the joining form: "PAN and Reference type optional". The file's other mandatory boxes are
   listed on the screen and never stop Submit. */
test('a joining is not stopped for a blank PAN, nor for the boxes that are only listed',async()=>{
 const {missingJoiningField,requiredEmployeeDetail}=await import('./joining-required.mjs');
 const office={...employee.__officeData};
 assert.equal(missingJoiningField(office),undefined);
 for(const label of ['PAN No.','Date of Birth','UAN','Caste/category','District','State','Pincode','Accommodation Type','Local / Non-local']){
  assert.equal(missingJoiningField({...office,[label]:''}),undefined,label);assert.equal(requiredEmployeeDetail(label),false,label);
 }
 for(const value of ['', '  ', 'N/A', 'Others','Not set'])assert.equal(missingJoiningField({...office,'Reference Type':value}),'Reference Type');
 for(const value of ['Regional HR Manager','Supervisor','Driver','Site manager'])assert.equal(missingJoiningField({...office,'Reference Type':value}),undefined);
 assert.equal(requiredEmployeeDetail('Reference Type'),true);
 assert.equal(missingJoiningField({...office,'Reference Name':''}),'Reference Name');
});

test('joining requires marital status and Aadhaar number for each entered family row',async()=>{
 const {missingJoiningField}=await import('./joining-required.mjs');
 const office={...employee.__officeData};
 delete office['Marital Status'];assert.equal(missingJoiningField(office),'Marital Status');
 office['Marital Status']='Married';office['Family Member Name']=' |  | Parent Three';
 assert.equal(missingJoiningField(office),'Aadhaar Number 3');
 office['Aadhaar Number']=' |  | 234500000003';assert.equal(missingJoiningField(office),undefined);
 office.Relationship='Father |  | Mother';assert.equal(missingJoiningField(office),'Aadhaar Number 1');
});

test('identification mark is optional for Corporate and HO but required for site joining',async()=>{
 const {missingJoiningField}=await import('./joining-required.mjs');
 const office={...employee.__officeData,'Identification mark':''};
 assert.equal(missingJoiningField(office),'Identification mark');
 for(const category of ['CORPORATE','HO'])assert.equal(missingJoiningField({...office,'Joining Category *':category,'A-Form No.':'','Driving licence':'','Driving Licence No.':'','DL Issue Date':'','DL Valid Upto':'','Employee Category':'Staff'}),undefined);
});

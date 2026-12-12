import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';

/* PUT records/employees/:id writes a draft with only the fields of the employee form, so on an approved employee it took
   away both the ACTIVE status and the joining record (officeData). Update Existing Employee › Import used it. */
const employeeId='20000000-0000-4000-8000-000000000001',companyId='30000000-0000-4000-8000-000000000001',siteId='40000000-0000-4000-8000-000000000001';
const profile={actor:'hr',permissions:{application:'HR',hrDesktopAccess:['Employee Master']}};
function fixture(status){
 const record={id:employeeId,kind:'employees',code:'E1',name:'Original',status,version:4,data:{code:'E1',name:'Original',companyId,siteId,joiningDate:'2026-10-01',category:'Permanent',
  officeData:{'Employee Code':'E1','Full Name *':'Original','Site *':'Jayant OB','Bank Account No':'00123456789'}}};
 const calls=[];
 const db={release(){},async query(sql,args=[]){calls.push({sql,args});
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[],rowCount:0};
  if(sql.startsWith('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE'))return {rows:[record],rowCount:1};
  if(sql.startsWith('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 AND status'))return {rows:[{id:args[0],data:{}}],rowCount:1};
  if(sql.startsWith('UPDATE hr_records'))return {rows:[{...record,version:5}],rowCount:1};
  if(sql.startsWith('INSERT INTO hr_audit'))return {rows:[],rowCount:1};
  if(sql.startsWith("SELECT id FROM hr_records WHERE kind='sites'"))return {rows:[],rowCount:0};
  throw Error('Unexpected SQL: '+sql);
 }};
 const writes=()=>calls.filter(call=>call.sql.startsWith('UPDATE hr_records'));
 return {service:createService({connect:async()=>db}),record,writes};
}
/* What the import sent: the saved data, the sheet's cells laid over officeData, and the version. */
const importBody=(record,cells)=>({...record.data,code:record.code,name:record.name,officeData:{...record.data.officeData,...cells},version:record.version});

test('PUT cannot turn an approved employee back into a draft or drop the joining record',async()=>{
 for(const status of ['ACTIVE','APPROVED']){
  const {service,record,writes}=fixture(status);
  await assert.rejects(service.save(profile,'employees',importBody(record,{'Mobile *':'9999999999'}),employeeId),error=>error.status===409&&/Update Existing Employee/.test(error.message));
  assert.equal(writes().length,0,status+' employee was written');
 }
});

test('PUT still saves a draft employee',async()=>{
 const {service,record,writes}=fixture('DRAFT');
 await service.save(profile,'employees',importBody(record,{'Mobile *':'9999999999'}),employeeId);
 assert.equal(writes().length,1);
});

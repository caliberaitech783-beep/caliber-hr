// Employee Verify › Review › Resubmit (owner, 16 Dec 2026: "I need here the option of resubmit"), on a real database.
// The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createService} from './service.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const login=actor=>({actor,name:actor.toUpperCase(),permissions:{application:'HR',hrDesktopAccess:['Approval Management','Employee Master']}});
const sitehr=login('sitehr'),otherhr=login('otherhr'),pm=login('site.pm');
const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
const officeData={
 'Joining Category *':'NCL','Employee Code':'S2001','Full Name as per Aadhar':'Ravi Kumar','Full Name *':'Ravi Kumar',
 'Father / Spouse Name *':'Mohan Kumar','Mobile *':'9876543210','Aadhaar No. *':'234500000019','Date of Birth':'1995-02-25',
 'Site *':'Jayant OB','Department *':'Operations','Sub-department *':'Mining','Designation *':'Helper','Joining Date *':'2026-12-01',
 'Shift *':'General','Reference Name':'Old Reference',
};

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function resubmitScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  const site=(await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code='NCL-JAYANT'")).rows[0];
  const company=(await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='companies' AND status='ACTIVE' LIMIT 1")).rows[0];
  const route={code:'NCL-JAYANT',group:'NCL',enabled:true,steps:[{stage:1,label:'HR Manager',approvers:['sitehr']},{stage:1,label:'Project Manager',approvers:['site.pm']},{stage:2,label:'Office HR — either one',approvers:['office.hr']}]};
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'joiningHierarchies','NCL-JAYANT','Jayant',$2,'ACTIVE','t','t') ON CONFLICT(kind,code) DO UPDATE SET data=$2,status='ACTIVE'",[id(700),JSON.stringify(route)]);
  const service=createService(pool);
  const data={code:'S2001',name:'Ravi Kumar',joiningDate:'2026-12-01',category:'Permanent',companyId:company.id,siteId:site.id,officeData};
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employees','S2001','Ravi Kumar',$2,'PENDING','sitehr','sitehr')",[id(1),JSON.stringify(data)]);
  const steps=[{stage:1,label:'Project Manager',approvers:['site.pm']}];
  await pool.query("INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,stage,state,requested_by,approval_steps) VALUES($1,$2,$3,$4,0,'PENDING','sitehr',$5)",[id(101),id(1),JSON.stringify(['site.pm']),JSON.stringify({code:'S2001',name:'Ravi Kumar',data}),JSON.stringify(steps)]);
  const approvals=async()=>(await pool.query('SELECT * FROM hr_approvals WHERE record_id=$1 ORDER BY created_at,id',[id(1)])).rows;
  const record=async()=>(await pool.query('SELECT * FROM hr_records WHERE id=$1',[id(1)])).rows[0];

  // While it waits for approval, only the login that submitted it may resubmit.
  await assert.rejects(service.resubmitEmployee(otherhr,id(101),{version:1,officeData:{'Reference Name':'X'}}),{status:403});
  await assert.rejects(service.resubmitEmployee(sitehr,id(101),{version:7,officeData:{'Reference Name':'X'}}),{status:409});
  await assert.rejects(service.resubmitEmployee(sitehr,id(101),{version:1,officeData:{'Employee Code':'S9999'}}),/Employee code and status cannot be edited/);
  await assert.rejects(service.resubmitEmployee(sitehr,id(101),{version:1,officeData:{'Full Name *':' '}}),/Full Name is required/);
  const done=await service.resubmitEmployee(sitehr,id(101),{version:1,officeData:{'Full Name *':'Ravi Kumar Yadav','Reference Name':'New Reference','Mobile *':'9876543210'}});
  assert.deepEqual(done,{status:'PENDING',changed:['Full Name *','Reference Name']},'a value sent back as it was is no change');
  let rows=await approvals();
  assert.deepEqual(rows.map(r=>r.state),['RESUBMITTED','PENDING']);
  assert.equal(rows[0].history.at(-1).decision,'RESUBMITTED');
  assert.equal(rows[1].requested_by,'sitehr');
  assert.equal(rows[1].record_snapshot.name,'Ravi Kumar Yadav');
  assert.equal(rows[1].record_snapshot.data.officeData['Reference Name'],'New Reference');
  const saved=await record();
  assert.deepEqual([saved.status,saved.name,saved.data.officeData['Full Name *'],saved.data.officeData['Reference Name'],saved.data.officeData['Father / Spouse Name *']],['PENDING','Ravi Kumar Yadav','Ravi Kumar Yadav','New Reference','Mohan Kumar']);
  await assert.rejects(service.resubmitEmployee(sitehr,id(101),{version:rows[0].version}),/Only a form waiting for approval or a rejected form/);
  // Employee Verify lists the new approval, never the one closed by the resubmit.
  assert.deepEqual((await service.employeeApprovals(sitehr)).map(r=>r.state),['PENDING']);

  // Rejected: only the original requester may correct it.
  await service.decide(pm,rows[1].id,{version:rows[1].version,decision:'REJECTED',comments:'Wrong reference'});
  rows=await approvals();
  assert.equal((await record()).status,'REJECTED');
  await assert.rejects(service.resubmitEmployee(otherhr,rows[1].id,{version:rows[1].version}),{status:403});
  await service.resubmitEmployee(sitehr,rows[1].id,{version:rows[1].version,officeData:{'Reference Name':'Right Reference'}});
  rows=await approvals();
  assert.deepEqual(rows.map(r=>r.state),['RESUBMITTED','RESUBMITTED','PENDING']);
  assert.equal(rows[2].requested_by,'sitehr');
  const after=await service.employeeApprovals(sitehr);
  assert.deepEqual(after.map(row=>row.state),['PENDING']);
  assert.deepEqual(after[0].rejections.map(h=>h.comments),['Wrong reference']);
  assert.equal((await record()).data.officeData['Reference Name'],'Right Reference');
  await assert.rejects(service.resubmitEmployee(otherhr,rows[1].id,{version:rows[1].version}),{status:409});
  const audit=(await pool.query("SELECT actor,action FROM hr_audit WHERE record_id=$1 AND action IN ('RESUBMIT','RESUBMIT_EDIT') ORDER BY id",[id(1)])).rows;
  assert.deepEqual(audit.map(a=>a.actor+' '+a.action),['sitehr RESUBMIT_EDIT','sitehr RESUBMIT','sitehr RESUBMIT_EDIT','sitehr RESUBMIT']);
  const colleague=login('colleague');
  colleague.permissions.site='NCL-JAYANT';
  assert.equal((await service.employeeApprovals(colleague)).length,1);
  assert.equal((await service.approvals(colleague)).length,0);
  assert.equal((await service.completedEmployees(colleague)).length,0);
  colleague.permissions.site='WCL-SASTI';
  assert.equal((await service.employeeApprovals(colleague)).length,0);
  await settle();
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('Resubmit: save the review form\'s changes and send the form for approval again',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS resubmit_test CASCADE; CREATE SCHEMA resubmit_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=resubmit_test'});
  try{await resubmitScenario(pool);}finally{await pool.end();}
});

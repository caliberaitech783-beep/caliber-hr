// Owner, 12 Dec 2026: a Driver Trainer's PASS gives no permanent Employee ID. The candidate is listed in Employee Master
// under the trial form number; payroll and the other lookups do not see them. A form given a number earlier keeps it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {keepTrialEmployeeId,checkTrialEmployeeId} from './trial-employee-id.mjs';
import {registerLines} from './employee-master-register.mjs';

const saved=code=>({query:async sql=>{assert.match(sql,/^SELECT data->>'employeeCode'/,'nothing is reserved');return {rows:code?[{code}]:[]};}});
const record=(result,aadhaar='2345 6789 0123',formNo='TF/2026-27/0001')=>({formNo,site:'Sasti OB',company:'CMLL',
 fields:{Result:result,'Name of candidate':'Ramesh Kumar','Aadhaar no.':aadhaar}});

test('a PASS gives no Employee ID, whatever the browser sends',async()=>{
 const passed={...record('PASS'),employeeCode:'CMLL99999'};
 assert.equal(await keepTrialEmployeeId(saved(),passed),'');
 assert.equal(passed.employeeCode,undefined);
 assert.equal(passed.siteCode,'WCL-SASTI');
});

test('a form given a number before the rule keeps it, and a FAIL has none',async()=>{
 const old=record('PASS');
 assert.equal(await keepTrialEmployeeId(saved('CMLL22501'),old),'CMLL22501');
 assert.equal(old.employeeCode,'CMLL22501');
 const failed={...record('FAIL'),employeeCode:'CMLL22501',siteCode:'WCL-SASTI'};
 assert.equal(await keepTrialEmployeeId(saved('CMLL22501'),failed),'');
 assert.equal(failed.employeeCode,undefined);
});

test('the joining form keeps the number the trial was given',async()=>{
 const db={query:async()=>({rows:[{code:'CMLL22501'}]})};
 await checkTrialEmployeeId(db,'TF/2026-27/0001','CMPL22501');
 await assert.rejects(checkTrialEmployeeId(db,'TF/2026-27/0001','CMLL22999'),/CMLL22501/);
});

test('only the Employee Master page lists trial candidates',()=>{
 assert.ok(!registerLines(true).includes("'trialForms'"),'payroll, loans, leave and the rest do not see them');
 const listed=registerLines(true,false,true);
 assert.match(listed,/t\.kind='trialForms' AND t\.status='ACTIVE' AND t\.data->'fields'->>'Result'='PASS'/);
 assert.match(listed,/Trial – under approval/);
});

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
 assert.match(listed,/kind='trialForms' AND status='ACTIVE'/);
 assert.match(listed,/t\.data->'fields'->>'Result'='PASS'/);
 assert.match(listed,/Trial – under approval/);
});

// Owner, 12 Dec 2026: Employee Master showed "Unable to complete the request" for everyone once every passed trial
// was listed; the list ran past the database's 5 seconds.
test('the trial candidates are read in a way that stays quick',()=>{
 const listed=registerLines(true,true,true);
 assert.match(listed,/data - ARRAY\['attachments','history','docs'\]/,'a form is read once, without its documents');
 assert.match(listed,/t\.code NOT IN \(SELECT name FROM trial_joined\)/,'the joined trials are listed once');
 assert.ok(!/NOT EXISTS \(SELECT 1 FROM hr_records j/.test(listed),'not looked up again for each candidate');
 assert.match(listed,/t\.number='' OR \(t\.number NOT IN \(SELECT employee_number FROM live\)/,'the register is asked only about a candidate who holds a number');
});

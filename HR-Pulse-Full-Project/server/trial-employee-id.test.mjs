// Owner, 11 Dec 2026: a Driver Trainer's PASS gives the candidate their Employee ID and lists them in Employee Master
// as "Trial – under approval"; Pulse-II, payroll and the other lookups do not see them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {giveTrialEmployeeId,checkTrialEmployeeId} from './trial-employee-id.mjs';
import {registerLines} from './employee-master-register.mjs';

// The numbers in hr_records, and nothing else.
function store(){
 const codes=[];
 return {codes,async query(sql,params=[]){
  if(sql.includes("kind='companies'"))return {rows:[{code:'CMLL',name:'Caliber'}]};
  if(sql.includes('pg_advisory_xact_lock'))return {rows:[]};
  if(sql.startsWith("SELECT code FROM hr_records WHERE kind='employeeCodes'"))return {rows:codes.filter(c=>c.data.aadhaar===params[0])};
  if(sql.startsWith('UPDATE hr_records SET data=data||')){codes.find(c=>c.code===params[0]).data.trialFormNo=params[1];return {rows:[]};}
  if(sql.startsWith("DELETE FROM hr_records r WHERE r.kind='employeeCodes'")){assert.match(sql,/trialFormNo/,'a trial number is never released by age');return {rows:[]};}
  if(sql.startsWith("SELECT data->>'employeeId' AS id"))return {rows:codes.map(c=>({id:c.code,source:'employeeCodes'}))};
  if(sql.startsWith('INSERT INTO hr_records')){codes.push({code:params[0],data:params[2]});return {rows:[]};}
  if(sql.startsWith('SELECT')&&sql.includes("kind='employees'"))return {rows:[]};
  assert.fail('Unexpected query: '+sql);
 }};
}
const record=(result,aadhaar='2345 6789 0123',formNo='TF/2026-27/0001')=>({formNo,site:'Sasti OB',company:'CMLL',
 fields:{Result:result,'Name of candidate':'Ramesh Kumar','Aadhaar no.':aadhaar}});

test('a PASS gives one number to one Aadhaar and keeps it for the trial',async()=>{
 const db=store(),first=record('PASS');
 assert.equal(await giveTrialEmployeeId(db,first,'trainer'),'CMLL22501');
 assert.equal(first.employeeCode,'CMLL22501');
 assert.equal(first.siteCode,'WCL-SASTI');
 assert.equal(db.codes[0].data.trialFormNo,'TF/2026-27/0001');
 assert.equal(await giveTrialEmployeeId(db,record('PASS'),'trainer'),'CMLL22501');
 assert.equal(await giveTrialEmployeeId(db,record('PASS','345678901234','TF/2026-27/0002'),'trainer'),'CMLL22502');
});

test('a FAIL, or a form with no Aadhaar, gets no number',async()=>{
 const db={query:()=>assert.fail('nothing is read or reserved')};
 const failed={...record('FAIL'),employeeCode:'CMLL22501',siteCode:'WCL-SASTI'};
 assert.equal(await giveTrialEmployeeId(db,failed,'trainer'),'');
 assert.equal(failed.employeeCode,undefined);
 assert.equal(await giveTrialEmployeeId(db,record('PASS',''),'trainer'),'');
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {employeesWithAadhaar,lineHoldsAadhaar} from './aadhaar-lookup.mjs';
import {createTelegram} from './telegram.mjs';

const aadhaar='123456789012';
const joined=[{code:'CMLL22501',name:'Asha',status:'ACTIVE',site:'Sasti OC',office:{'Aadhaar No. *':'1234 5678 9012','Bank Account No.':'9999'}}];
const lines=[
 {name:'Ravi',site_name:'Majri OC',data:{employeeId:'CMPL100',status:'LEFT',sources:[{fields:[['AADHAR NUMBER','1234-5678-9012']]}]}},
 {name:'Asha',site_name:'Sasti OC',data:{employeeId:'CMPL22501',officeData:{'Aadhaar No. *':aadhaar}}},
 /* the same 12 digits as a bank account only, and as somebody's name column */
 {name:'Other',site_name:'Majri OC',data:{employeeId:'CMLL200',sources:[{fields:[['ACCOUNT NO',aadhaar],['EMPLOYEE AADHAR NAME','Other']]}]}},
];
const pool={query:async sql=>({rows:sql.includes('FROM hr_employee_master_register')?lines:sql.includes("kind='employees'")?joined:[]})};

test('joined employees and Employee Master lines are found by their Aadhaar fields only, one line a number',async()=>{
 assert.deepEqual(await employeesWithAadhaar(pool,aadhaar),[
  {code:'CMLL22501',name:'Asha',site:'Sasti OC',status:'ACTIVE'},
  {code:'CMPL100',name:'Ravi',site:'Majri OC',status:'LEFT'},
 ]);
 assert.equal(lineHoldsAadhaar(lines[2].data,aadhaar),false);
});
test('the record being filled is not reported to itself',async()=>{
 assert.deepEqual((await employeesWithAadhaar(pool,aadhaar,{excludeCode:'CMPL22501'})).map(item=>item.code),['CMPL100']);
});
test('the history answer names the employee and never the Aadhaar or bank details',async()=>{
 const out=await createTelegram(pool).telegramApi({actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}},'trial-history','POST',{aadhaar});
 assert.equal(out.employees.length,2);assert.deepEqual(out.matches,[]);
 assert.ok(!JSON.stringify(out).includes(aadhaar));assert.ok(!JSON.stringify(out).includes('9999'));
});
test('a previous trial also says the remarks and who conducted it',async()=>{
 const trial={code:'TF/1',kind:'trialForms',data:{site:'Sasti OB',trialBy:'driver trainer',fields:{Result:'PASS','Examiner name':'Rakesh Singh','Examiner remarks':'Smooth handling'}}};
 const out=await createTelegram({query:async sql=>({rows:sql.includes("t.kind='trialForms'")?[trial]:[]})}).telegramApi({actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}},'trial-history','POST',{aadhaar});
 assert.equal(out.matches[0].remarks,'Smooth handling');assert.equal(out.matches[0].conductedBy,'Rakesh Singh');assert.equal(out.employees,undefined);
});

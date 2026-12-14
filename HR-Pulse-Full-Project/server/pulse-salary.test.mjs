import test from 'node:test';
import assert from 'node:assert/strict';
import {createPulseSalary,PULSE_SALARY_ROUTE} from './pulse-salary.mjs';

const payroll={actor:'Office.HR',permissions:{hrDesktopAccess:['Payroll Management']}};
const made=(response,calls=[])=>createPulseSalary({key:()=>'k',request:async(url,options)=>{calls.push({url:String(url),options});return response;}});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

test('a read goes to the same salary route of Pulse-II, with the key and the login',async()=>{
 const calls=[];
 const answer=await made(json({sites:[]}),calls).pulseSalaryApi(payroll,'/adjustments','GET',new URLSearchParams({site:'Majri OC',month:'2026-12','bad name':'x'}));
 assert.deepEqual(answer,{sites:[]});
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/salary-processing/api/salary/adjustments?site=Majri+OC&month=2026-12');
 assert.equal(calls[0].options.method,'GET');assert.equal(calls[0].options.body,undefined);
 assert.equal(calls[0].options.headers['X-HR-Pulse-Key'],'k');assert.equal(calls[0].options.headers['X-HR-Pulse-Login'],'office.hr');
});

test('a change sends the body as it is',async()=>{
 const calls=[];
 await made(json({saved:1}),calls).pulseSalaryApi(payroll,'/other-adjustments/bulk','POST',new URLSearchParams(),{site:'Majri OC',lines:[{employeeId:'CMPL1'}]});
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/salary-processing/api/salary/other-adjustments/bulk');
 assert.deepEqual(JSON.parse(calls[0].options.body),{site:'Majri OC',lines:[{employeeId:'CMPL1'}]});
 assert.equal(calls[0].options.headers['Content-Type'],'application/json');
});

test('only Payroll Management logins, only salary routes, only when connected',async()=>{
 const calls=[],api=made(json({}),calls).pulseSalaryApi;
 await assert.rejects(api({actor:'x',permissions:{hrDesktopAccess:['Employee Master']}},'','GET',new URLSearchParams()),{status:403});
 await assert.rejects(api(payroll,'/../requests','GET',new URLSearchParams()),{status:404});
 await assert.rejects(api(payroll,'','DELETE',new URLSearchParams()),{status:404});
 await assert.rejects(createPulseSalary({key:()=>'',request:async()=>json({})}).pulseSalaryApi(payroll,'','GET',new URLSearchParams()),{status:503});
 assert.equal(calls.length,0);
 assert.ok(PULSE_SALARY_ROUTE.test('/api/pulse-salary'));assert.ok(PULSE_SALARY_ROUTE.test('/api/pulse-salary/review/otp/verify'));
 assert.ok(!PULSE_SALARY_ROUTE.test('/api/pulse-salary/a/b/c/d'));assert.ok(!PULSE_SALARY_ROUTE.test('/api/pulse-salary/A'));
});

test('Pulse-II\'s refusals keep their words; the key\'s 401 never signs the person out',async()=>{
 await assert.rejects(made(json({error:'Open Pulse-II once and sign in, then come back and press Refresh.'},403)).pulseSalaryApi(payroll,'','GET',new URLSearchParams()),{status:403,message:/Open Pulse-II once/});
 await assert.rejects(made(json({error:'HR Pulse key required.'},401)).pulseSalaryApi(payroll,'','GET',new URLSearchParams()),{status:503});
 await assert.rejects(made(json({error:'Not found.'},404)).pulseSalaryApi(payroll,'','GET',new URLSearchParams()),{status:503});
 await assert.rejects(made(json({error:'boom'},500)).pulseSalaryApi(payroll,'','GET',new URLSearchParams()),{status:502});
 const refused=await made(json({error:'2 imported rows have a problem. Nothing was saved.',problems:[{line:1}]},400)).pulseSalaryApi(payroll,'/other-adjustments/bulk','POST',new URLSearchParams(),{}).catch(e=>e);
 assert.equal(refused.status,400);assert.deepEqual(refused.problems,[{line:1}]);
});

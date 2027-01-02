import test from 'node:test';
import assert from 'node:assert/strict';
import {createPulsePayroll,PULSE_PAYROLL_ROUTE} from './pulse-payroll.mjs';
import {keyOf,routeNeed} from './user-access-catalog.mjs';

const payroll={actor:'Office.HR',permissions:{hrDesktopAccess:['Payroll Management']}};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const made=(response,calls=[])=>createPulsePayroll({key:()=>'k',request:async(url,options)=>{calls.push({url:String(url),options});return response;}}).pulsePayrollApi;
const none=new URLSearchParams();

test('a read goes to the same route of Pulse-II, with the key and the login',async()=>{
 const calls=[];
 assert.deepEqual(await made(json({sites:[]}),calls)(payroll,'/payroll-dashboard/site',new URLSearchParams({site:'Majri OC',month:'2026-12',list:'days','bad name':'x'})),{sites:[]});
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/payroll-dashboard/api/payroll-dashboard/site?site=Majri+OC&month=2026-12&list=days');
 assert.equal(calls[0].options.method,undefined);
 assert.equal(calls[0].options.headers['X-HR-Pulse-Key'],'k');assert.equal(calls[0].options.headers['X-HR-Pulse-Login'],'office.hr');
});

test('the reads of the four Sr Nos and nothing else; only Payroll Management logins; only when connected',async()=>{
 for(const route of ['payroll-dashboard/status','payroll-dashboard/day-people','payroll-dashboard/exceptions/site','payroll-dashboard/ot-difference/sites','salary/tracker','salary/tracker/site'])assert.ok(PULSE_PAYROLL_ROUTE.test('/api/pulse-payroll/'+route),route);
 for(const route of ['','salary','salary/review','salary/tracker/site/x','payroll-dashboard','payroll-dashboard/../salary','final-roster/lock'])assert.ok(!PULSE_PAYROLL_ROUTE.test('/api/pulse-payroll/'+route),route);
 const calls=[],api=made(json({}),calls);
 await assert.rejects(api({actor:'x',permissions:{hrDesktopAccess:['Dashboard']}},'/salary/tracker',none),{status:403});
 await assert.rejects(api(payroll,'/salary/review',none),{status:404});
 await assert.rejects(createPulsePayroll({key:()=>'',request:async()=>json({})}).pulsePayrollApi(payroll,'/salary/tracker',none),{status:503});
 assert.equal(calls.length,0);
});

test('Pulse-II\'s refusals keep their words; the key\'s 401 never signs the person out',async()=>{
 const refused=(body,status)=>made(json(body,status))(payroll,'/payroll-dashboard/sheet',none);
 await assert.rejects(refused({error:'Open Pulse-II once and sign in, then come back and press Refresh.'},403),{status:403,message:/Open Pulse-II once/});
 await assert.rejects(refused({error:'HR Pulse key required.'},401),{status:503});
 await assert.rejects(refused({error:'Not found.'},404),{status:503});
 await assert.rejects(refused({error:'This salary sheet is not of this site and month.'},404),{status:404,message:/not of this site/});
 await assert.rejects(refused({error:'boom'},500),{status:502});
 await assert.rejects(createPulsePayroll({key:()=>'k',request:async()=>{throw new Error('away');}}).pulsePayrollApi(payroll,'/salary/tracker',none),{status:503,message:/did not answer/});
});

test('User Access: the page\'s own line decides, not Salary Processing\'s',()=>{
 assert.deepEqual(routeNeed('GET','/api/pulse-payroll/payroll-dashboard/status',{}).keys,[keyOf('Payroll Management','Payroll Dashboard')]);
});

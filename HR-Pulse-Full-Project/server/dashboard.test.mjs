// Dashboard (dashboard.mjs): its two addresses, and how the Payroll tab asks Pulse-II. The people below are made up.
// The tabs themselves are checked on a real database in dashboard-postgres.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApi} from './app.mjs';
import {createPayrollReader} from './dashboard.mjs';
import {isoDate,employeeNumber,groupOf,keeper,monthsBack,nextMonth} from './dashboard-data.mjs';

test('the Dashboard\'s two addresses need a sign-in and hand the query to the service',async()=>{
  const seen=[],grant='g'.repeat(43);
  const service={noteWorking(){},dashboard:async(profile,params)=>{seen.push(['tab',profile.actor,params.get('tab'),params.get('month')]);return {sections:[]};},
    dashboardList:async(profile,params)=>{seen.push(['list',profile.actor,params.get('list')]);return {rows:[]};}};
  const server=createApi({query:async()=>({}),service,authenticate:async token=>token===grant?{actor:'majri.hr',name:'Majri HR',permissions:{application:'HR'}}:null}).listen(0);
  try{
    const base='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+grant};
    assert.equal((await fetch(base+'/api/dashboard?tab=people')).status,401);
    assert.deepEqual(await (await fetch(base+'/api/dashboard?tab=people&month=2026-12',{headers})).json(),{sections:[]});
    assert.deepEqual(await (await fetch(base+'/api/dashboard/list?list='+encodeURIComponent('{"k":"people"}'),{headers})).json(),{rows:[]});
    assert.equal((await fetch(base+'/api/dashboard',{method:'POST',headers,body:'{}'})).status,405);
    assert.deepEqual(seen,[['tab','majri.hr','people','2026-12'],['list','majri.hr','{"k":"people"}']]);
  }finally{server.close();}
});

test('the Payroll tab asks Pulse-II with the shared key and the login of the person working',async()=>{
  const calls=[],key='k'.repeat(40),profile={actor:'Office.HR'};
  const reply=(status,body)=>async(url,options)=>{calls.push([String(url),options.headers['X-HR-Pulse-Key'],options.headers['X-HR-Pulse-Login'],options.method||'GET']);return {status,ok:status>=200&&status<300,json:async()=>body};};
  const read=createPayrollReader({request:reply(200,{sites:[]}),key:()=>key,origin:'https://pulse-ii.test'});
  assert.deepEqual(await read(profile,'payroll-dashboard','/api/payroll-dashboard/status',{month:'2026-11',site:''}),{sites:[]});
  assert.deepEqual(calls[0],['https://pulse-ii.test/api/integrations/hr/payroll-dashboard/api/payroll-dashboard/status?month=2026-11',key,'office.hr','GET']);
  await assert.rejects(createPayrollReader({request:reply(200,{}),key:()=>''})(profile,'payroll-dashboard','/x'),{status:503});
  await assert.rejects(createPayrollReader({request:reply(401,{error:'HR Pulse key required.'}),key:()=>key})(profile,'payroll-dashboard','/x'),{status:503,message:/shared key/});
  await assert.rejects(createPayrollReader({request:reply(404,{error:'Not found.'}),key:()=>key})(profile,'payroll-dashboard','/x'),{status:503,message:/next release/});
  await assert.rejects(createPayrollReader({request:reply(403,{error:'Open Pulse-II once and sign in, then come back and press Refresh.'}),key:()=>key})(profile,'payroll-dashboard','/x'),{status:403,message:/Open Pulse-II once/});
  await assert.rejects(createPayrollReader({request:async()=>{throw new Error('away');},key:()=>key})(profile,'payroll-dashboard','/x'),{status:502});
});

test('dates, numbers and kinds of work are read as the Employee Master writes them',()=>{
  assert.deepEqual(['2026-12-14','14-12-2026','14/12/26','5.3.1999','14-Dec-2026','46370','','soon','32-13-2026'].map(isoDate),['2026-12-14','2026-12-14','2026-12-14','1999-03-05','2026-12-14','2026-12-14','','','']);
  assert.deepEqual(['CMPL123','cmll 0123','123','CM-123','ABC'].map(employeeNumber),['123','123','123','','']);
  assert.deepEqual([['Dumper Driver',''],['Excavator Operator',''],['','Helper'],['Clerk','']].map(([designation,category])=>groupOf({designation,category})),['Drivers','Operators','Helpers','Other staff']);
  assert.deepEqual([monthsBack('2026-02',3),nextMonth('2026-12')],[['2025-12','2026-01','2026-02'],'2027-01']);
});

test('a reading is kept for everybody, given at once while it is read again, and never kept when it failed',async()=>{
  let at=0,reads=0;const keep=keeper(()=>at),read=async()=>++reads;
  assert.deepEqual([await keep('a',100,read),await keep('a',100,read)],[1,1]);
  at=200;
  assert.equal(await keep('a',100,read),1);
  await new Promise(done=>setTimeout(done,5));
  assert.equal(await keep('a',100,read),2);
  await assert.rejects(keep('b',100,async()=>{throw new Error('away');}));
  assert.equal(await keep('b',100,async()=>'now'),'now');
});

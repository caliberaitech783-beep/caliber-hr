import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApi } from './app.mjs';

async function withApi(query, check,options={}) {
  const server = createApi({ query,...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await check(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
test('readiness checks database and allows only the HR frontend origin', async () => {
  let queries = 0;
  await withApi(async sql => { assert.equal(sql, 'SELECT 1'); queries++; }, async url => {
    const response = await fetch(`${url}/api/ready`, { headers: { Origin: 'https://hrpulse.cmll.in' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://hrpulse.cmll.in');
    assert.equal((await response.json()).database, 'connected');
    assert.equal(queries, 1);
    const blocked = await fetch(`${url}/api/ready`, { headers: { Origin: 'https://untrusted.example' } });
    assert.equal(blocked.status, 403);
    assert.equal(queries, 1);
  });
});

test('readiness includes the startup Employee Master smoke result without rerunning its report',async()=>{
  let queries=0;
  const startupChecks={employeeMaster:{status:'ok',durationMs:42}};
  await withApi(async sql=>{assert.equal(sql,'SELECT 1');queries++;},async url=>{
    const result=await (await fetch(`${url}/api/ready`)).json();
    assert.deepEqual(result.checks,startupChecks);assert.equal(queries,1);
  },{startupChecks});
});
test('database failures produce unavailable status without disclosing credentials', async () => {
  await withApi(async () => { throw new Error('secret-connection-string'); }, async url => {
    const response = await fetch(`${url}/api/ready`);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: 'unavailable', database: 'unavailable' });
  });
});
test('liveness does not need the database and API rejects writes', async () => {
  await withApi(() => { throw new Error('must not query'); }, async url => {
    assert.equal((await fetch(`${url}/api/health`)).status, 200);
    assert.equal((await fetch(`${url}/api/ready`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${url}/api/employees`)).status, 404);
  });
});

test('all asset import routes exist and require authentication', async () => {
  await withApi(() => { throw new Error('must not query'); }, async url => {
    for (const kind of ['assets','assetCategories','assetEmployees','assetAllocationLog','assetExitClearances']) {
      const response = await fetch(`${url}/api/import/${kind}`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({records:[]})});
      assert.equal(response.status,401,kind);
    }
    assert.equal((await fetch(`${url}/api/import/unknown`,{method:'POST'})).status,404);
  });
});

test('Aadhaar scan requires authentication before any paid request',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/aadhaar/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  assert.equal((await fetch(url+'/api/documents/read',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 });
});

test('manual attendance deletion travels through the browser-supported attendance POST route',async()=>{
 let seen;
 await withSignedInApi({attendanceApi:async(_profile,route,method,input)=>{seen={route,method,input};return {deleted:4,employees:2,days:2,files:['manual.xlsx']};}},async url=>{
  const response=await fetch(url+'/api/attendance/dat/rectification/manual/delete',{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify({site:'Majri OC',from:'2026-11-01',to:'2026-11-02'})});
  assert.equal(response.status,200);
  assert.equal((await response.json()).deleted,4);
  assert.deepEqual(seen,{route:'dat/rectification/manual/delete',method:'POST',input:{site:'Majri OC',from:'2026-11-01',to:'2026-11-02'}});
 });
});

test('trial employee direct save requires Pulse authentication',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/import/trial-employee',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 });
});

/* Compressed answers and the attendance read times (owner, 28 Nov 2026: a 20-day roster ran out of time on a site's line). */
import {request} from 'node:http';
import {gunzipSync} from 'node:zlib';
import {clearReads,recentReads} from './read-times.mjs';
/** A raw call: fetch would quietly decompress, and the test must see what really travels. */
const raw=(url,headers={})=>new Promise((resolve,reject)=>{
  const call=request(url,{headers},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));});
  call.on('error',reject);call.end();
});
const bigRegister={rows:Array.from({length:400},(_,i)=>({id:'e'+i,code:'CMLL'+(20000+i),name:'EMPLOYEE '+i,days:[{date:'2026-11-01',status:'P',in:'07:41',out:'18:51'}]}))};
async function withSignedInApi(service,check){
  const server=createApi({query:async()=>{},authenticate:async()=>({actor:'vinod'}),service});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{await check(`http://127.0.0.1:${server.address().port}`);}
  finally{await new Promise(resolve=>server.close(resolve));}
}
const grant={Authorization:'Bearer '+'a'.repeat(43)};

test('a large answer travels compressed when the caller accepts it, and unchanged when it does not',async()=>{
  await withSignedInApi({attendanceApi:async()=>bigRegister},async url=>{
    const plain=await raw(url+'/api/attendance/register?site=Majri+OC&from=2026-11-01&to=2026-11-01',grant);
    assert.equal(plain.status,200);assert.equal(plain.headers['content-encoding'],undefined);
    assert.deepEqual(JSON.parse(plain.body.toString()),bigRegister);
    const zipped=await raw(url+'/api/attendance/register?site=Majri+OC&from=2026-11-01&to=2026-11-01',{...grant,'Accept-Encoding':'gzip, deflate, br'});
    assert.equal(zipped.headers['content-encoding'],'gzip');
    assert.equal(Number(zipped.headers['content-length']),zipped.body.length);
    assert.match(zipped.headers.vary,/Accept-Encoding/);
    assert.deepEqual(JSON.parse(gunzipSync(zipped.body).toString()),bigRegister,'the same answer after decompression');
    assert.ok(zipped.body.length*5<plain.body.length,`compressed ${zipped.body.length} bytes against ${plain.body.length}`);
    assert.match(zipped.headers['server-timing'],/^app;dur=\d+$/);
    // What the browser does: the answer arrives as before.
    assert.deepEqual(await (await fetch(url+'/api/attendance/register?site=Majri+OC',{headers:grant})).json(),bigRegister);
  });
});

test('a small answer and an error are not compressed',async()=>{
  await withSignedInApi({attendanceApi:async()=>{throw Object.assign(new Error('Choose a site.'),{status:400});}},async url=>{
    const health=await raw(url+'/api/health',{'Accept-Encoding':'gzip'});
    assert.equal(health.headers['content-encoding'],undefined);assert.equal(JSON.parse(health.body.toString()).status,'ok');
    const refused=await raw(url+'/api/attendance/register',{...grant,'Accept-Encoding':'gzip'});
    assert.equal(refused.status,400);assert.equal(refused.headers['content-encoding'],undefined);
    assert.deepEqual(JSON.parse(refused.body.toString()),{error:'Choose a site.'});
  });
});

test('attendance requests are timed with their size; bridge PC calls and other pages are not',async()=>{
  clearReads();
  await withSignedInApi({attendanceApi:async()=>bigRegister,attendanceBridge:async()=>({ok:true}),lookups:async()=>[]},async url=>{
    await raw(url+'/api/attendance/register?site=Majri+OC&from=2026-11-01&to=2026-11-20',{...grant,'Accept-Encoding':'gzip'});
    await raw(url+'/api/attendance/fetch/0f8fad5b-d9cb-469f-a165-70867728950e',grant);
    await raw(url+'/api/attendance/bridge/jobs',{'x-bridge-key':'k'});
    await raw(url+'/api/lookups',grant);
    await raw(url+'/api/attendance/register?site=Majri+OC');
  });
  const {kept,routes,latest}=recentReads();
  assert.equal(kept,3);
  const read=latest.find(r=>r.days===20);
  assert.deepEqual([read.route,read.site,read.from,read.to,read.method,read.status,read.by],['register','Majri OC','2026-11-01','2026-11-20','GET',200,'vinod']);
  assert.ok(read.bytes>20000&&read.sent<read.bytes/5&&read.ms>=0,'the size as JSON and as sent');
  assert.ok(latest.some(r=>r.route==='fetch/:id'),'an id in the path is not kept');
  assert.ok(latest.some(r=>r.status===401&&r.by===''),'a refused request is kept too');
  assert.deepEqual(routes.map(r=>r.route).sort(),['fetch/:id','register']);
  clearReads();
});

// The route must also be in the list of known paths read before sign-in, or the live page gets "Not found" (15 Dec 2026).
test('HR Analytics answers through the API: sign-in first, then the tab',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/hr-analytics?tab=overview')).status,401);
 });
 let seen;
 await withSignedInApi({hrAnalytics:async(profile,params)=>{seen={actor:profile.actor,tab:params.get('tab'),months:params.get('months')};return {tab:'overview'};}},async url=>{
  const response=await fetch(url+'/api/hr-analytics?tab=overview&months=6',{headers:grant});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{tab:'overview'});
  assert.deepEqual(seen,{actor:'vinod',tab:'overview',months:'6'});
 });
});

// Task Management (tasks.mjs, 15 Dec 2026): known before sign-in, then the page and an action reach the service.
test('Task Management answers through the API: sign-in first, then the page and an action',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/tasks')).status,401);
 });
 const seen=[];
 await withSignedInApi({tasks:async profile=>{seen.push(['read',profile.actor]);return {tasks:[]};},taskAction:async(profile,input)=>{seen.push([input.action,profile.actor]);return {ok:true};}},async url=>{
  assert.deepEqual(await (await fetch(url+'/api/tasks',{headers:grant})).json(),{tasks:[]});
  const posted=await fetch(url+'/api/tasks',{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify({action:'start',id:'x'})});
  assert.equal(posted.status,200);
 });
 assert.deepEqual(seen,[['read','vinod'],['start','vinod']]);
});

// User Access (user-access.mjs, 18 Dec 2026): known before sign-in; the login's access is applied, then the gate
// refuses a request before the page's own code runs.
test('User Access answers through the API, and its gate refuses before the page code runs',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/user-access')).status,401);
 });
 let reached=0;
 const refuse=(profile,method,path)=>{if(path==='/api/loans'&&method==='POST')throw Object.assign(new Error('Your access to Payroll Management › Loan and Advances is View only.'),{status:403});};
 await withSignedInApi({userAccessApply:async profile=>({...profile,userAccess:{role:'Site HR',cells:{}}}),userAccessGate:refuse,
   userAccess:async profile=>({canWrite:false,role:profile.userAccess.role}),userAccessAction:async(profile,input)=>({saved:input.action}),
   loans:async()=>{reached++;return {};},loanAction:async()=>{reached++;return {};}},async url=>{
  const page=await fetch(url+'/api/user-access',{headers:grant});
  assert.equal(page.status,200);
  assert.deepEqual(await page.json(),{canWrite:false,role:'Site HR'});
  const save=await fetch(url+'/api/user-access',{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify({action:'settings'})});
  assert.deepEqual(await save.json(),{saved:'settings'});
  const refused=await fetch(url+'/api/loans',{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify({})});
  assert.equal(refused.status,403);
  assert.match((await refused.json()).error,/View only/);
  assert.equal(reached,0);
 });
});

// Punches fetched from eSSL by themselves (essl-punches.mjs): the program has no Pulse sign-in, only the eSSL key.
test('the eSSL punch post reaches its service without a sign-in, by POST only',async()=>{
 let seen;
 const service={esslPunchFeed:async(key,input)=>{seen={key,punches:input.punches.length};return {ok:true,added:1};}};
 await withApi(()=>{throw Error('must not query');},async url=>{
  const post=await fetch(url+'/api/integrations/essl/punches',{method:'POST',headers:{'Content-Type':'application/json','X-ESSL-Key':'the-key'},body:JSON.stringify({punches:[{serial:'A1'}]})});
  assert.equal(post.status,200);
  assert.deepEqual(await post.json(),{ok:true,added:1});
  assert.deepEqual(seen,{key:'the-key',punches:1});
  assert.equal((await fetch(url+'/api/integrations/essl/punches')).status,405);
 },{service});
});

// Employee Master › Probation Evaluation (probation.mjs, 23 Dec 2026): known before sign-in, then the read and the save reach the service.
test('Probation Evaluation answers through the API: sign-in first, then the register and a save',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/probation')).status,401);
 });
 const seen=[];
 await withSignedInApi({probation:async(profile,params)=>{seen.push([profile.actor,params.get('find')]);return {evaluations:[]};},
  probationAction:async(profile,input)=>{seen.push([profile.actor,input.action]);return {saved:true};}},async url=>{
  assert.deepEqual(await (await fetch(url+'/api/probation?find=CMLL1001',{headers:grant})).json(),{evaluations:[]});
  const response=await fetch(url+'/api/probation',{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify({action:'save',fields:{}})});
  assert.deepEqual([response.status,await response.json()],[200,{saved:true}]);
  assert.deepEqual(seen,[['vinod','CMLL1001'],['vinod','save']]);
 });
});

// Employee Master › Official Correspondence (letters.mjs, 2 Jan 2027).
test('Official Correspondence answers through the API: sign-in first, then the history, the check and a save',async()=>{
 await withApi(()=>{throw Error('must not query');},async url=>{
  assert.equal((await fetch(url+'/api/hr-letters')).status,401);
  assert.equal((await fetch(url+'/api/hr-letters/check',{method:'POST'})).status,401);
 });
 const seen=[];
 await withSignedInApi({letters:async(_p,params)=>{seen.push(params.get('view'));return {letters:[]};},letterCheck:async(_p,input)=>{seen.push(input.ids.length);return {people:{}};},letterAction:async(_p,input)=>{seen.push(input.action);return {saved:true};}},async url=>{
  const post=(path,body)=>fetch(url+path,{method:'POST',headers:{...grant,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await fetch(url+'/api/hr-letters?view=person',{headers:grant})).status,200);
  assert.equal((await post('/api/hr-letters/check',{ids:['1']})).status,200);
  assert.equal((await post('/api/hr-letters',{action:'reply'})).status,200);
  assert.deepEqual(seen,['person',1,'reply']);
 });
});

test('Employee Master refuses direct edit and the former bank upload even for an old client',async()=>{
  await withSignedInApi({},async url=>{
    for (const [path,method] of [['employee-master-register/10000000-0000-4000-8000-000000000001','PATCH'],['employee-master-bank-details','POST']]) {
      const response=await fetch(url+'/api/'+path,{method,headers:{...grant,'Content-Type':'application/json'},body:'{}'});
      assert.equal(response.status,403);
      assert.match((await response.json()).error,/OTP/);
    }
  });
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApi} from './app.mjs';
import {createService} from './service.mjs';
import {validate,canRead,canWrite} from './modules.mjs';
import {assignedSites,siteAccessMessage} from './scope.mjs';
test('Pulse site assignments are normalized and unknown scope formats fail closed',()=>{
 assert.equal(assignedSites({permissions:{site:'All Sites'}}),null);
 assert.deepEqual(assignedSites({permissions:{site:' Site A '}}),['site a']);
 assert.deepEqual(assignedSites({permissions:{site:'Nagpur | Chandrapur'}}),['nagpur','chandrapur']);
 assert.deepEqual(assignedSites({permissions:{adminLevel:'Site',site:''}}),[]);
 assert.equal(assignedSites({role:'super',permissions:{adminLevel:'Admin',site:'Head Office'}}),null,'a Pulse Super Admin at Admin level has every site, whatever location is on the record');
 assert.equal(assignedSites({role:'super',permissions:{adminLevel:'Super Admin',site:'Dhoptala OB'}}),null);
 assert.deepEqual(assignedSites({role:'normal',permissions:{adminLevel:'Admin',site:'Dhoptala OB'}}),['dhoptala ob'],'only the Pulse Super Admin profile');
 assert.deepEqual(assignedSites({role:'super',permissions:{adminLevel:'Site',site:'Dhoptala OB'}}),['dhoptala ob'],'site-level admins stay limited');
 assert.match(siteAccessMessage({login:'pm1',permissions:{site:'Nagpur | Chandrapur'}}),/pm1 has: nagpur, chandrapur/);
 assert.throws(()=>assignedSites({permissions:{site:{unexpected:true}}}),e=>e.status===403);
});
const profile=(menus,actor='operator')=>({actor,permissions:{application:'HR',hrDesktopAccess:menus}});
test('directory access cannot write and onboarding can create employee drafts',()=>{
 assert.equal(canRead(profile(['Employee Directory']),'employees'),true);
 assert.equal(canWrite(profile(['Employee Directory']),'employees'),false);
 assert.equal(canWrite(profile(['Employee Onboarding']),'employees'),true);
 assert.equal(canWrite(profile(['Dashboard']),'employees'),false);
});
test('Administration can configure employee workflows without receiving unrelated master access',()=>{
 assert.equal(canRead(profile(['Administration']),'workflows'),true);
 assert.equal(canWrite(profile(['Administration']),'approvalRules'),true);
 assert.equal(canRead(profile(['Administration']),'companies'),false);
});
test('each desktop privilege is enforced independently',()=>{
 const employee=profile(['Employee Master']);
 assert.equal(canRead(employee,'calendarEvents'),false);
 assert.equal(canRead(employee,'assets'),false);
 assert.equal(canRead(employee,'jobPostings'),false);
 assert.equal(canRead(profile(['Calendar']),'calendarEvents'),true);
 assert.equal(canRead(profile(['Asset Management']),'assets'),true);
 assert.equal(canRead(profile(['Recruitment Management']),'jobPostings'),true);
 const mobileOnly={actor:'mobile-only',permissions:{application:'HR',hrMobileAccess:['Calendar','Asset Management']}};
 assert.equal(canRead(mobileOnly,'calendarEvents'),false);
 assert.equal(canRead(mobileOnly,'assets'),false);
});
test('validates real dates, whitelists fields and normalizes approver identities',()=>{
 assert.throws(()=>validate('holidays',{code:'H',name:'Holiday',date:'2026-02-30'}));
 assert.throws(()=>validate('leaveRequests',{code:'L',name:'Leave',employeeId:'x',policyId:'y',fromDate:'2026-12-02',toDate:'2026-12-01'}));
 assert.deepEqual(validate('workflows',{code:'W',name:'Flow',approvers:' Alice, BOB ',status:'APPROVED'}),{code:'W',name:'Flow',approvers:'alice,bob'});
 assert.throws(()=>validate('workflows',{code:'W',name:'Flow',approvers:'Alice,alice'}));
});
test('unauthenticated and revoked grants cannot reach records; client profile is ignored',async()=>{
 let calls=0;const server=createApi({query:async()=>{},authenticate:async token=>token==='a'.repeat(43)?profile(['Employee Directory']):null,service:{save:async user=>{calls++;assert.equal(user.actor,'operator');throw Object.assign(new Error('Forbidden'),{status:403});}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 try{
  for(const token of ['', 'b'.repeat(43)])assert.equal((await fetch(base+'/api/records/employees',{headers:{Authorization:'Bearer '+token}})).status,401);
  assert.equal(calls,0);
  const response=await fetch(base+'/api/records/employees',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(43),'Content-Type':'application/json'},body:JSON.stringify({profile:{actor:'admin'},code:'E1',name:'Example'})});
  assert.equal(response.status,403);assert.equal(calls,1);
  const preflight=await fetch(base+'/api/records/employees',{method:'OPTIONS',headers:{Origin:'https://hrpulse.cmll.in'}});assert.equal(preflight.status,204);assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('self-approval and stale versions are blocked inside a rolled-back transaction',async()=>{
 const statements=[];let releases=0;const db={query:async(sql)=>{statements.push(sql);return {rows:[{state:'PENDING',version:2,requested_by:'operator',approvers:['operator'],stage:0}],rowCount:1};},release:()=>releases++};
 const service=createService({connect:async()=>db});const user=profile(['Approval Management']);
 await assert.rejects(service.decide(user,'00000000-0000-4000-8000-000000000001',{version:2,decision:'APPROVED'}),e=>e.status===403);
 await assert.rejects(service.decide(user,'00000000-0000-4000-8000-000000000001',{version:1,decision:'APPROVED'}),e=>e.status===409);
 assert.equal(statements.filter(x=>x==='ROLLBACK').length,2);assert.equal(releases,2);assert.equal(statements.some(x=>x.startsWith('UPDATE')),false);
});
test('permission denial never executes a database write',async()=>{
 let writes=0;const db={query:async sql=>{if(!['BEGIN','ROLLBACK'].includes(sql))writes++;return{};},release:()=>{}};
 await assert.rejects(createService({connect:async()=>db}).save(profile(['Employee Directory']),'employees',{code:'E',name:'Name'}),e=>e.status===403);assert.equal(writes,0);
});
test('lookup endpoints expose only reference types needed by permitted forms, never leave reasons',async()=>{
 let kinds;const service=createService({query:async(sql,values)=>{if(sql.includes('r.kind=ANY($1)'))kinds=values[0];return{rows:[]};}});
 await service.lookups(profile(['Dashboard']));assert.deepEqual(kinds,[]);
 await service.lookups(profile(['Holiday & Leave']));assert.ok(kinds.includes('employees'));assert.ok(!kinds.includes('leaveRequests'));
 await service.lookups(profile(['Master Configuration']));assert.ok(!kinds.includes('leaveRequests'));
});
test('site-filtered leave lists match direct, joined, register and legacy OB/OC site identities',async()=>{
 let countSql='',countValues=[];
 const db={query:async(sql,values=[])=>{
  if(sql.startsWith('SELECT count(*)')){countSql=sql;countValues=values;return {rows:[{count:0}]};}
  if(sql.startsWith('SELECT r.*'))return {rows:[]};
  return {rows:[]};
 }};
 const site='11111111-1111-4111-8111-111111111111';
 await createService(db).list(profile(['Holiday & Leave']),'leaveRequests',new URLSearchParams({siteId:site}));
 assert.match(countSql,/unnest\(ARRAY\[r\.data->>'siteId'/);
 assert.match(countSql,/e\.kind='employees'.*e\.id::text=r\.data->>'employeeId'/);
 assert.match(countSql,/hr_employee_master_register request_employee.*request_employee\.id::text=r\.data->>'employeeId'/);
 assert.match(countSql,/candidate_site\.id::text=request_site\.value/);
 assert.match(countSql,/selected_site\.code,selected_site\.name/);
 assert.match(countSql,/replace\(.*' ob ',' oc '/);
 assert.match(countSql,/r\.data->>'site'/);
 assert.match(countSql,/imported_joined_employee\.code.*hr_employee_number/);
 assert.match(countSql,/imported_register_employee\.data->>'employeeId'.*hr_employee_number/);
 assert.match(countSql,/r\.data->>'empCode'/);
 assert.ok(countValues.includes(site));
});

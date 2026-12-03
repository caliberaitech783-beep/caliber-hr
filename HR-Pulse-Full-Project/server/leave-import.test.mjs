import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importWithDrafts,repairImportDraftRows,resolveImportReferences,scheduleImportDraftRepair} from './import-drafts.mjs';
import {createService} from './service.mjs';
import {validate} from './modules.mjs';
const profile={actor:'hr',permissions:{hrDesktopAccess:['Master Configuration','Holiday & Leave']}};
const kinds=['holidays','leaveTypes','leavePolicies','leavePeriods','leaveAllocations','leaveRequests','leaveEncashments','leaveBlocks'];
test('all eight tabs preserve unmatched values in isolated drafts',async()=>{for(const kind of kinds){const inserts=[];const db={query:async(sql,args)=>{if(sql.startsWith('INSERT INTO hr_records'))inserts.push(args);return {rows:[],rowCount:0};}};const result=await importWithDrafts(db,profile,kind,[{code:'CSV1',name:'CSV Name',employeeId:'MISSING',allocated:'1.5'}],async()=>{throw Object.assign(Error('Needs setup'),{status:400});});assert.equal(result.drafts,1);assert.equal(inserts[0][4].name,'CSV Name');assert.equal(inserts[0][4].__importDraft,'true');if(kind==='leaveAllocations'){assert.equal(inserts[0][4].employeeId,'MISSING');assert.equal(inserts[0][4].allocated,'1.5');}}});
test('valid imports use normal validation, database failures are not turned into drafts',async()=>{const queries=[];const db={query:async sql=>{queries.push(sql);return {rows:[],rowCount:0};}};assert.equal((await importWithDrafts(db,profile,'holidays',[{code:'H',name:'H'}],async()=>{})).drafts,0);await assert.rejects(importWithDrafts(db,profile,'holidays',[{code:'H',name:'H'}],async()=>{throw Object.assign(Error('duplicate'),{code:'23505'});}));assert.ok(!queries.some(q=>q.startsWith('INSERT')));});
test('import drafts cannot be submitted even when they have request-shaped data',async()=>{const db={query:async sql=>({rows:sql.startsWith('SELECT *')?[{data:{__importDraft:'true'},status:'DRAFT',version:1}]:[]}),release(){}};await assert.rejects(createService({connect:async()=>db}).submit(profile,'leaveRequests','11111111-1111-4111-8111-111111111111',1),/Resolve the imported draft/);});
test('leave import requires write permission before opening a transaction',async()=>{const service=createService({connect:async()=>{throw Error('must not connect');}});await assert.rejects(service.importMasters({permissions:{hrDesktopAccess:[]}},'leaveTypes',[{}]),e=>e.status===403);});

test('database startup keeps Paid Leave active as PL for selectors and imports',()=>{
 const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
 assert.match(schema,/['"]leaveTypes['"],['"]PL['"],['"]Paid Leave['"]/);
 assert.match(schema,/"isPaid":"Yes"/);
 assert.match(schema,/ON CONFLICT\(kind,code\) DO UPDATE SET[\s\S]*?status='ACTIVE'/);
});

test('Excel leave imports skip a missing reason without weakening manual request validation',async()=>{
 const resolved=await resolveImportReferences({query:async()=>({rows:[],rowCount:0})},'leaveRequests',{code:'LR1',name:'   '});
 assert.equal(resolved.name,'Imported leave');
 assert.throws(()=>validate('leaveRequests',{code:'LR1',name:'',employeeId:'employee',policyId:'policy',fromDate:'2026-11-01',toDate:'2026-11-01'}),/Reason.*required/);
});

test('leave drafts resolve an active Employee Master register line and derive its site instead of rejecting an unmatched location label',async()=>{
 const registerId='66670000-0000-4000-8000-000000000001',siteId='77770000-0000-4000-8000-000000000001',calls=[];
 const db={query:async(sql,args=[])=>{calls.push([sql,args]);
  if(sql.includes("kind='employees' AND status IN"))return {rows:[]};
  if(sql.includes('FROM hr_employee_master_register'))return {rows:[{id:registerId,name:'SUMANT KUMAR',site_id:siteId,data:{employeeId:'CMPL06667',status:'ACTIVE'}}]};
  if(args[0]?.includes?.('dhoptala ob 2nd'))return {rows:[],rowCount:0};
  if(sql.includes('WHERE kind=$1'))return {rows:[{id:'policy-1'}],rowCount:1};
  return {rows:[],rowCount:0};
 }};
 const resolved=await resolveImportReferences(db,'leaveRequests',{employeeId:'CMLL6667',siteId:'Dhoptala OB 2nd',policyId:'PL',code:'LR1',name:'Leave',fromDate:'2026-10-31',toDate:'2026-11-03'});
 assert.equal(resolved.employeeId,registerId);assert.equal(resolved.siteId,siteId);assert.equal(resolved.policyId,'policy-1');
 assert.ok(calls.some(([sql])=>sql.includes('FROM hr_employee_master_register')),'the complete Employee Master is read');
});

test('leave import rejects a location that resolves to a different active site than the employee',async()=>{
 const db={query:async(sql,args=[])=>{
  if(sql.includes("kind='employees' AND status IN"))return {rows:[]};
  if(sql.includes('FROM hr_employee_master_register'))return {rows:[{id:'employee-1',name:'DILIP SINGH',site_id:'site-1',data:{employeeId:'CMLL17845',status:'ACTIVE'}}]};
  if(args[0]?.includes?.('another site'))return {rows:[{id:'site-2'}],rowCount:1};
  return {rows:[],rowCount:0};
 }};
 await assert.rejects(resolveImportReferences(db,'leaveRequests',{employeeId:'CMLL17845',siteId:'Another Site'}),/does not match the employee's Site \/ Office/);
});

test('leave draft employee matching refuses inactive and duplicate Employee Master lines',async()=>{
 const db=rows=>({query:async sql=>sql.includes("kind='employees' AND status IN")?{rows:[]}:sql.includes('FROM hr_employee_master_register')?{rows}:{rows:[],rowCount:0}});
 await assert.rejects(resolveImportReferences(db([{id:'left',name:'Sumant',site_id:'s1',data:{employeeId:'CMLL6667',status:'LEFT'}}]),'leaveRequests',{employeeId:'CMLL6667'}),/no active record/);
 await assert.rejects(resolveImportReferences(db([
  {id:'one',name:'Sumant',site_id:'s1',data:{employeeId:'CMLL6667',status:'ACTIVE'}},
  {id:'two',name:'Sumant',site_id:'s2',data:{employeeId:'CMPL06667',status:'ACTIVE'}}
 ]),'leaveRequests',{employeeId:'6667'}),/multiple records/);
});

test('every imported OB location resolves to its active OC site without guessing duplicates',async()=>{
 const siteId='11111111-1111-4111-8111-111111111111',queries=[];
 const db={query:async(sql,args=[])=>{queries.push([sql,args]);return {rows:args[0]==='sites'&&args[1]?.includes('gauri pauni oc')?[{id:siteId}]:[],rowCount:0};}};
 const resolved=await resolveImportReferences(db,'leaveRequests',{siteId:'  GAURI   PAUNI OB  '});
 assert.equal(resolved.siteId,siteId);
 assert.deepEqual(queries[0][1][1],['gauri pauni ob','gauri pauni oc']);
 const duplicateDb={query:async()=>({rows:[{id:'ob-site'},{id:'oc-site'}]})};
 await assert.rejects(resolveImportReferences(duplicateDb,'leaveRequests',{siteId:'ANY NEW MINE OB'}),/multiple records/);
});

test('existing imported drafts repair in place while unresolved drafts keep their issue',async()=>{
 const fixed={id:'fixed',data:{__importDraft:'true',__importIssue:'old'}},blocked={id:'blocked',data:{__importDraft:'true',__importIssue:'still blocked'}};
 const rows=await repairImportDraftRows([fixed,blocked],async row=>{if(row.id==='blocked')throw Error('not ready');return {...row,version:2,data:{employeeId:'employee-id'}};});
 assert.deepEqual(rows[0].data,{employeeId:'employee-id'});assert.equal(rows[0].version,2);
 assert.equal(rows[1].data.__importIssue,'still blocked');
});

test('leave list schedules imported draft repair without delaying or mutating its response rows',async()=>{
 const source={id:'draft',data:{__importDraft:'true',__importIssue:'old'}},jobs=[];let repaired=false;
 scheduleImportDraftRepair([source],async row=>{repaired=true;row.data.__importIssue='fixed';return row;},job=>jobs.push(job));
 assert.equal(repaired,false);assert.equal(source.data.__importIssue,'old');assert.equal(jobs.length,1);
 await jobs[0]();
 assert.equal(repaired,true);assert.equal(source.data.__importIssue,'old');
});

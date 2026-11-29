import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergeRequestEmployees,registerRequestEmployee,requestEmployeeLookups} from './request-employees.mjs';

test('site request choices include the whole register and preserve existing leave-history IDs',()=>{
  const existing=[{id:'joined',code:'CMPL-0012',name:'Existing',site_id:'site-a',kind:'employees'}];
  const imported=[
    {id:'alias',name:'Existing',site_id:'site-a',data:{employeeId:'CMLL12'}},
    ...Array.from({length:120},(_,i)=>({id:'r'+i,name:'Employee '+i,site_id:'site-a',data:{employeeId:'CMLL'+(100+i),status:i%2?'':'PRESENT'}})),
    {id:'former',name:'Former',site_id:'site-a',data:{employeeId:'CMLL999',status:'LEFT'}},
  ];
  const rows=mergeRequestEmployees(existing,imported);
  assert.equal(rows.length,121);
  assert(rows.some(row=>row.id==='joined'));
  assert(!rows.some(row=>['alias','former'].includes(row.id)));
  assert(rows.every(row=>row.kind==='requestEmployees'&&row.site_id==='site-a'));
  assert.equal(existing[0].kind,'employees');
});

test('request lookup binds the assigned sites and supports an empty assignment',async()=>{
  for(const scope of [[],['site-a'],null]){
    const db={query:async(sql,values)=>{
      assert.match(sql,/site_id=ANY\(\$1\)/);
      assert.match(sql,/hr_employee_register_visible/);
      assert.deepEqual(values,[scope]);return {rows:[]};
    }};
    assert.deepEqual(await requestEmployeeLookups(db,scope,[]),[]);
  }
});

test('imported request employee resolves current posting without creating a joining record',async()=>{
  const db={query:async(sql,values)=>{
    assert.match(sql,/^SELECT/);assert.match(sql,/FOR UPDATE OF r/);assert.deepEqual(values,['register-id']);
    return {rows:[{id:'register-id',name:'Test Person',site_id:'site-a',company_id:'company',
      data:{employeeId:'CMLL123',department:'Workshop',designation:'Mechanic',reportingTo:'Manager'}}]};
  }};
  const result=await registerRequestEmployee(db,'register-id',{lock:true});
  assert.equal(result.id,'register-id');assert.equal(result.status,'ACTIVE');
  assert.equal(result.data.siteId,'site-a');assert.equal(result.data.companyId,'company');
  assert.equal(result.data.designationTitle,'Mechanic');assert.equal(result.data.reportingManagerName,'Manager');
});

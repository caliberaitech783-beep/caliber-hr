import assert from 'node:assert/strict';
import {test} from 'node:test';
import {requestSiteFilterSql,setRequestSiteColumnReady} from './request-site-filter.mjs';
import {requestKinds} from './request-site-setup.mjs';

test('site filter uses stored request sites once the column is ready, with the full test only for rows without them',()=>{
  setRequestSiteColumnReady(false);
  const full=requestSiteFilterSql('r','$4');
  assert.doesNotMatch(full,/request_site_ids/);
  assert.match(full,/selected_site\.id::text=\$4/);
  setRequestSiteColumnReady(true);
  try{
    const fast=requestSiteFilterSql('r','$4');
    assert.match(fast,/^\(CASE WHEN r\.request_site_ids IS NOT NULL THEN \$4=ANY\(r\.request_site_ids::text\[\]\) ELSE EXISTS/);
    assert.ok(fast.includes(full),'rows without stored sites keep the full test');
  }finally{setRequestSiteColumnReady(false);}
});

test('an employee reference without a number never matches by number',()=>{
  const sql=requestSiteFilterSql('r','$1');
  assert.ok(sql.includes("<>'' AND EXISTS(SELECT 1 FROM hr_records imported_joined_employee"));
  assert.ok(sql.includes("<>'' AND EXISTS(SELECT 1 FROM hr_employee_master_register imported_register_employee"));
});

test('site filter refuses unsafe aliases and parameters',()=>{
  assert.throws(()=>requestSiteFilterSql('r;drop','$1'));
  assert.throws(()=>requestSiteFilterSql('r','1'));
});

test('precomputes sites for leave allocations as well as leave and OD requests',()=>{
  assert.deepEqual(requestKinds,['leaveRequests','outDutyRequests','leaveAllocations']);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ensureEmployeeRegisterQuery,verifyEmployeeRegisterQuery} from './employee-register-setup.mjs';

test('normal restarts reuse the valid function and index without rebuilding or changing timeouts',async()=>{
  const calls=[];let released=false;
  await ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{calls.push(query.text);return {rows:[{predicate_ready:true,index_ready:true}]};},
    release:()=>{released=true;},
  })});
  assert.equal(calls.length,1);assert(released);
});

test('an interrupted index is repaired outside a transaction and client settings are restored',async()=>{
  const calls=[];let checks=0,released;
  await ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{
      calls.push(query);
      if(query.text.includes('to_regprocedure'))return {rows:[{predicate_ready:true,index_ready:++checks===3}]};
      if(query.text.includes('current_setting'))return {rows:[{statement_timeout:'5s',lock_timeout:'0'}]};
      return {rows:[]};
    },release:broken=>{released=broken;},
  })});
  assert.equal(released,false);
  assert(calls.some(q=>q.text.startsWith('DROP INDEX CONCURRENTLY')));
  assert(calls.some(q=>q.text.startsWith('CREATE INDEX CONCURRENTLY')));
  assert(!calls.some(q=>/^BEGIN/.test(q.text)));
  assert.deepEqual(calls.at(-1).values,['5s','0']);
});

test('failed migrations propagate and still unlock and reset the connection',async()=>{
  const calls=[];let released;
  await assert.rejects(ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{
      calls.push(query);
      if(query.text.includes('to_regprocedure'))return {rows:[{predicate_ready:false,index_ready:false}]};
      if(query.text.includes('current_setting'))return {rows:[{statement_timeout:'5s',lock_timeout:'0'}]};
      if(query.text.startsWith('CREATE INDEX CONCURRENTLY'))throw new Error('Index creation failed');
      return {rows:[]};
    },release:broken=>{released=broken;},
  })}),/Index creation failed/);
  assert(calls.some(q=>q.text.includes('pg_advisory_unlock')));
  assert.deepEqual(calls.at(-1).values,['5s','0']);assert.equal(released,false);
});

test('release readiness executes the complete Employee Master query and exposes no employee data',async()=>{
  let queries=0;
  const result=await verifyEmployeeRegisterQuery({query:async sql=>{
    queries++;assert.match(sql,/count\(\*\)/);assert.match(sql,/page_details/);
    return {rows:[{total:0,rows:[],sites:[]}]};
  }});
  assert.equal(queries,1);assert.deepEqual(Object.keys(result),['status','durationMs']);assert.equal(result.status,'ok');
  await assert.rejects(verifyEmployeeRegisterQuery({query:async()=>{throw Object.assign(new Error('Query timed out'),{code:'57014'});}}),{code:'57014'});
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {ensureEmployeeRegisterQuery,verifyEmployeeRegisterQuery,predicateBody} from './employee-register-setup.mjs';

const source=predicateBody(await readFile(new URL('./employee-register-query-schema.sql',import.meta.url),'utf8'));

test('normal restarts reuse the valid function and index without rebuilding or changing timeouts',async()=>{
  const calls=[];let released=false;
  await ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{calls.push(query.text);return {rows:[{predicate_ready:true,index_ready:true,source:'\r\n'+source.replace(/ /g,'\n  ')}]};},
    release:()=>{released=true;},
  })});
  assert.equal(calls.length,1);assert(released);
});

test('a rule that differs from the schema file is replaced and its index rebuilt (30 Dec 2026: Gauri Pauni Joining Form lines shown)',async()=>{
  assert.doesNotMatch(source,/GOURI POUNI/);
  const calls=[];let replaced=false;
  await ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{
      calls.push(query.text);
      if(query.text.includes('to_regprocedure'))return {rows:[{predicate_ready:true,index_ready:true,source:replaced?source:source+" AND NOT (site_code='WCL-GAURI')"}]};
      if(query.text.includes('current_setting'))return {rows:[{statement_timeout:'5s',lock_timeout:'0'}]};
      if(query.text.includes('CREATE OR REPLACE FUNCTION'))replaced=true;
      return {rows:[]};
    },release:()=>{},
  })});
  const at=start=>calls.findIndex(text=>text.includes(start));
  assert(at('CREATE OR REPLACE FUNCTION')>0&&at('CREATE OR REPLACE FUNCTION')<at('DROP INDEX CONCURRENTLY')&&at('DROP INDEX CONCURRENTLY')<at('CREATE INDEX CONCURRENTLY'));
});

test('an interrupted index is repaired outside a transaction and client settings are restored',async()=>{
  const calls=[];let checks=0,released;
  await ensureEmployeeRegisterQuery({connect:async()=>({
    query:async query=>{
      calls.push(query);
      if(query.text.includes('to_regprocedure'))return {rows:[{predicate_ready:true,index_ready:++checks===3,source}]};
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
  const queries=[];
  const result=await verifyEmployeeRegisterQuery({query:async sql=>{
    queries.push(sql);
    return {rows:[{total:0,rows:[],sites:[],labels:[]}]};
  }});
  // The page and then the column names, which are so already read when the first person opens the page.
  assert.equal(queries.length,2);assert.match(queries[0],/count\(\*\)/);assert.match(queries[0],/page_details/);assert.match(queries[1],/employee_labels/);assert.deepEqual(Object.keys(result),['status','durationMs']);assert.equal(result.status,'ok');
  await assert.rejects(verifyEmployeeRegisterQuery({query:async()=>{throw Object.assign(new Error('Query timed out'),{code:'57014'});}}),{code:'57014'});
});

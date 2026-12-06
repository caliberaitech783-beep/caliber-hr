import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {
  applyEmployeeStatusCorrection,
  EMPLOYEE_STATUS_CORRECTION,
  EMPLOYEE_STATUS_NAME,
  EMPLOYEE_STATUS_NUMBER,
} from './employee-status-correction.mjs';

function database({done=false,registerUpdated=1,joinedUpdated=0}={}){
  const calls=[];
  const db={release(){calls.push(['RELEASE']);},async query(sql,params=[]){
    calls.push([sql,params]);
    if(sql.startsWith("SELECT COALESCE((detail->>'updated')"))return {rowCount:done?1:0,rows:done?[{updated:'1'}]:[]};
    if(sql.includes('UPDATE hr_employee_master_register'))return {rowCount:registerUpdated,rows:Array.from({length:registerUpdated},(_,i)=>({record_id:'register-'+i}))};
    if(sql.includes('UPDATE hr_records'))return {rowCount:joinedUpdated,rows:Array.from({length:joinedUpdated},(_,i)=>({record_id:'joined-'+i}))};
    return {rowCount:1,rows:[]};
  }};
  return {pool:{connect:async()=>db},calls};
}

test('corrects only Bansh Kumar Patel 18535 to ACTIVE, clears leaving date and audits it once',async()=>{
  const {pool,calls}=database();
  assert.deepEqual(await applyEmployeeStatusCorrection(pool),{applied:true,updated:1});
  const update=calls.find(([sql])=>sql.includes('WITH updated AS'));
  assert.ok(update);
  assert.deepEqual(update[1],[EMPLOYEE_STATUS_NUMBER,EMPLOYEE_STATUS_NAME,EMPLOYEE_STATUS_CORRECTION]);
  assert.match(update[0],/jsonb_build_object\('status','ACTIVE','leavingDate',''\)/);
  assert.match(update[0],/regexp_replace\(COALESCE\(data->>'employeeId'/);
  assert.match(update[0],/upper\(btrim\(regexp_replace\(name/);
  const joined=calls.find(([sql])=>sql.includes('UPDATE hr_records'));
  assert.ok(joined);
  assert.match(joined[0],/SET status='ACTIVE'/);
  assert.deepEqual(joined[1],[EMPLOYEE_STATUS_NUMBER,EMPLOYEE_STATUS_NAME,EMPLOYEE_STATUS_CORRECTION]);
  assert.ok(calls.some(([sql,params])=>sql.startsWith('INSERT INTO hr_audit')&&params[0]===EMPLOYEE_STATUS_CORRECTION&&params[3]===1));
  assert.equal(calls.at(-2)[0],'COMMIT');
  assert.equal(calls.at(-1)[0],'RELEASE');
});

test('also corrects an INACTIVE joining record because it overrides the register row on screen',async()=>{
  const {pool}=database({registerUpdated:0,joinedUpdated:1});
  assert.deepEqual(await applyEmployeeStatusCorrection(pool),{applied:true,updated:1});
});

test('does not repeat the employee status correction after its migration audit exists',async()=>{
  const {pool,calls}=database({done:true});
  assert.deepEqual(await applyEmployeeStatusCorrection(pool),{applied:false,updated:1});
  assert.ok(!calls.some(([sql])=>sql.includes('WITH updated AS')));
  assert.equal(calls.at(-2)[0],'COMMIT');
  assert.equal(calls.at(-1)[0],'RELEASE');
});

test('API startup applies the correction before serving and reports its result in readiness',()=>{
  const index=readFileSync(new URL('./index.mjs',import.meta.url),'utf8');
  assert.match(index,/await applyEmployeeStatusCorrection\(pool\)/);
  assert.match(index,/employee18535:\{status:'ok',\.\.\.employeeStatusCorrection\}/);
  assert.ok(index.indexOf('await applyEmployeeStatusCorrection(pool)')<index.indexOf('server.listen('));
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {createRosterCopy} from './roster-copy.mjs';

const KEY='k'.repeat(40);
const total=rows=>rows.reduce((sum,row)=>(sum+BigInt('0x'+createHash('sha256').update(row).digest('hex')))%(1n<<256n),0n).toString(16);
const answer=messages=>async()=>new Response(messages.map(message=>JSON.stringify(message)+'\n').join(''));
const columns=[['id','bigint'],['net','numeric(14,2)'],['saved_at','timestamp with time zone']];

// A database that only remembers what it was asked; the real one is used in the next test.
function fake({live=false}={}){
 const sql=[];
 return {sql,connect:async()=>({end:async()=>{},query:async text=>{
  sql.push(text);
  if(text.includes('pg_try_advisory'))return {rows:[{mine:true}]};
  if(text.startsWith('SELECT live'))return {rows:[{live}]};
  return {rows:[]};
 }})};
}

test('without the shared key, or switched off, nothing is asked and nothing is touched',async()=>{
 for(const options of [{key:()=>''},{key:()=>KEY,off:()=>true}]){
  const db=fake(),copy=createRosterCopy({connect:db.connect,request:()=>assert.fail('asked'),log:()=>{},...options});
  assert.equal((await copy.run()).status,'off');
  assert.equal(db.sql.length,0);
 }
});

test('after the switch the records in HR are never overwritten',async()=>{
 const db=fake({live:true}),copy=createRosterCopy({connect:db.connect,key:()=>KEY,request:()=>assert.fail('asked'),log:()=>{}});
 assert.equal((await copy.run()).status,'live');
 assert.equal(db.sql.at(-1),'ROLLBACK');
});

test('only the listed tables and known column types are made; a cut-off or wrong answer keeps nothing',async()=>{
 const cases=[
  [[{table:'hr_requests',columns}],/does not keep/],
  [[{table:'mis_salary_runs',columns:[['id','bigint); DROP TABLE x; --']]}],/cannot keep/],
  [[{table:'mis_salary_runs',columns:[['bad"name','text']]}],/cannot keep/],
  [[{row:'{}'}],/before its table/],
  [[{table:'mis_salary_runs',columns},{row:'{"id":1}'}],/cut off/],
  [[{table:'mis_salary_runs',columns},{done:true,tables:{}}],/does not match/],
  [[{table:'mis_salary_runs',columns},{done:true,tables:{mis_salary_runs:{rows:1,sum:'1'}}}],/not equal/]
 ];
 for(const [messages,expected] of cases){
  const db=fake(),copy=createRosterCopy({connect:db.connect,key:()=>KEY,request:answer(messages),log:()=>{}});
  const status=await copy.run();
  assert.equal(status.status,'error');
  assert.match(status.problem,expected);
  assert.equal(db.sql.at(-1),'ROLLBACK');
  assert.equal(db.sql.includes('COMMIT'),false);
 }
});

test('a database message, which can carry a record’s value, is not shown',async()=>{
 const copy=createRosterCopy({connect:async()=>({end:async()=>{},query:async()=>{throw Object.assign(new Error('invalid input "98765 rupees"'),{code:'22P02'});}}),key:()=>KEY,log:()=>{}});
 const status=await copy.run();
 assert.equal(status.problem,'The copy could not be made (22P02).');
});

test('a copy that is given up ends the request, so Pulse-II is not left sending',async()=>{
 let signal;
 const copy=createRosterCopy({connect:fake().connect,key:()=>KEY,log:()=>{},request:async(url,options)=>{signal=options.signal;return answer([{table:'hr_requests',columns}])();}});
 assert.equal((await copy.run()).status,'error');
 assert.equal(signal.aborted,true);
});

// CI runs this only against its disposable PostgreSQL service, never production.
test('a real database keeps a copy that is equal, and keeps the last good one when the next is not',{
 skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:60000,
},async()=>{
 assert.equal(process.env.PGDATABASE,'hr_query_test');
 const {default:pg}=await import('pg');
 const connect=async()=>{const client=new pg.Client();await client.connect();return client;};
 const admin=await connect();
 try{
  await admin.query('DROP TABLE IF EXISTS roster_mis_salary_runs, roster_copy_state');
  // Exactly as PostgreSQL itself writes the record, in UTC.
  await admin.query("SET TimeZone='UTC'");
  const rows=(await admin.query("SELECT to_jsonb(t)::text AS row FROM (VALUES(9007199254740993::bigint,12345678901.25::numeric(14,2),'2026-12-01 10:00:00.123456+05:30'::timestamptz),(2,NULL,NULL)) t(id,net,saved_at)")).rows.map(item=>item.row);
  const good=[{table:'mis_salary_runs',columns},...rows.map(row=>({row})),{done:true,tables:{mis_salary_runs:{rows:2,sum:total(rows)}}}];
  let messages=good;
  const copy=createRosterCopy({connect,key:()=>KEY,request:()=>answer(messages)(),log:()=>{}});
  assert.deepEqual([(await copy.run()).status,(await copy.run()).status],['ok','ok']);
  const kept=async()=>(await admin.query('SELECT id::text,net::text FROM roster_mis_salary_runs ORDER BY id')).rows;
  const expected=[{id:'2',net:null},{id:'9007199254740993',net:'12345678901.25'}];
  assert.deepEqual(await kept(),expected);
  messages=[good[0],good[1],good.at(-1)];
  assert.equal((await copy.run()).status,'error');
  assert.deepEqual(await kept(),expected);
 }finally{await admin.query('DROP TABLE IF EXISTS roster_mis_salary_runs, roster_copy_state');await admin.end();}
});

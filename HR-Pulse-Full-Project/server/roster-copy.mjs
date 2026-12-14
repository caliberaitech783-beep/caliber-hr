/* HR's own copy of the Final Attendance Roster, Salary Processing and Other Income & Deductions records (owner,
   12 Dec 2026: these three in HR's database). Pulse-II still works them out and keeps the real tables; once an hour this
   server reads them from Pulse-II with the shared key and keeps them in the schema "roster" of HR's database. One way only.
   A copy is kept only when every record read back equals what Pulse-II sent; otherwise the last good copy stays.
   Nothing else in HR Pulse reads or writes that schema. The records hold salaries and bank details: never logged. */
import {createHash} from 'node:crypto';

const MIS_ORIGIN='https://pulse-ll.cmll.in';
// The only tables this server will make, whatever it is sent.
export const RECORD_TABLES=new Set([
 'mis_final_roster_months','mis_roster_punch_sanctions','mis_roster_day_corrections','mis_roster_staff_ot',
 'mis_roster_ot_edits','mis_final_roster_unlock_otps','mis_public_holidays','mis_ph_master_requests',
 'mis_salary_master','mis_salary_master_log','mis_salary_designation_rules','mis_salary_rule_log','mis_salary_runs',
 'mis_salary_reruns','mis_salary_arrears','mis_salary_trail','mis_salary_holds','mis_salary_otps','mis_salary_finance',
 'mis_salary_bank_files','mis_salary_payments','mis_salary_notices','mis_salary_hr_loan_sync','mis_salary_adjustments'
]);
const NAME=/^[a-z_][a-z0-9_]{0,62}$/;
const TYPE=/^(bigint|integer|smallint|boolean|text|jsonb|json|date|real|double precision|bytea|uuid|interval|numeric(\(\d+(,\d+)?\))?|character varying(\(\d+\))?|character\(\d+\)|time(stamp)?(\(\d\))? with(out)? time zone)(\[\])?$/;
// A message of this module is safe to show: it never carries a value of a record (a database's own message can).
const problem=message=>Object.assign(new Error(message),{safe:true});
const addToSum=(sum,text)=>(sum+BigInt('0x'+createHash('sha256').update(text).digest('hex')))%(1n<<256n);

async function* lines(body){
 const decoder=new TextDecoder();
 let held='';
 for await(const chunk of body){
  held+=decoder.decode(chunk,{stream:true});
  let from=0,end;
  while((end=held.indexOf('\n',from))>=0){yield held.slice(from,end);from=end+1;}
  held=held.slice(from);
 }
}

// Reads the whole answer into new tables of the schema "roster", inside the caller's transaction.
async function fill(client,body){
 const made=new Set();
 let table='',waiting=[],size=0,totals=null;
 const insert=async()=>{
  if(!waiting.length)return;
  await client.query(`INSERT INTO roster."${table}" SELECT * FROM jsonb_populate_recordset(NULL::roster."${table}",$1::jsonb)`,['['+waiting.join(',')+']']);
  waiting=[];size=0;
 };
 for await(const line of lines(body)){
  let message;
  try{message=JSON.parse(line);}catch{throw problem('Pulse-II sent something that is not a record.');}
  if(totals)throw problem('Pulse-II sent more after the end.');
  if(typeof message.row==='string'){
   if(!table)throw problem('Pulse-II sent a record before its table.');
   waiting.push(message.row);size+=message.row.length;
   if(waiting.length>=500||size>=4_000_000)await insert();
  }else if(message.table){
   await insert();
   table=String(message.table);
   const columns=Array.isArray(message.columns)?message.columns:[];
   if(!RECORD_TABLES.has(table)||made.has(table))throw problem('Pulse-II sent a table HR does not keep.');
   if(!columns.length||!columns.every(([name,type])=>NAME.test(name)&&TYPE.test(type)))throw problem(`Pulse-II sent a column HR cannot keep, in ${table}.`);
   made.add(table);
   await client.query(`DROP TABLE IF EXISTS roster."${table}"`);
   await client.query(`CREATE TABLE roster."${table}" (${columns.map(([name,type])=>`"${name}" ${type}`).join(',')})`);
  }else if(message.done){await insert();totals=message.tables||{};}
  else throw problem('Pulse-II sent something that is not a record.');
 }
 // Without the last line the answer was cut off: nothing of it is kept.
 if(!totals)throw problem('The copy from Pulse-II was cut off.');
 if(!made.size||Object.keys(totals).length!==made.size||!Object.keys(totals).every(name=>made.has(name)))throw problem('The list of tables from Pulse-II does not match.');
 return totals;
}

async function compare(client,totals){
 const counts={};
 for(const [table,expected] of Object.entries(totals)){
  let count=0,sum=0n;
  await client.query(`DECLARE record_check NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS row FROM roster."${table}" t`);
  for(;;){
   const {rows}=await client.query('FETCH 500 FROM record_check');
   if(!rows.length)break;
   for(const {row} of rows){count++;sum=addToSum(sum,row);}
  }
  await client.query('CLOSE record_check');
  if(count!==expected.rows||sum.toString(16)!==expected.sum)throw problem(`${table} is not equal to Pulse-II's.`);
  counts[table]=count;
 }
 return counts;
}

// connect(): a database connection of its own (the API's pool gives up after a few seconds).
export function createRosterCopy({connect,request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN,off=()=>process.env.ROSTER_COPY==='off',log=console.log}){
 const status={status:'waiting'};
 const set=next=>{for(const name of Object.keys(status))delete status[name];Object.assign(status,next);return status;};
 let running=false;
 async function copy(){
  const secret=key();
  if(off()||!secret)return set({status:'off'});
  const client=await connect();
  // Ends the request when this copy is given up, so that Pulse-II stops sending and can send again.
  const stop=new AbortController();
  try{
   await client.query('BEGIN');
   await client.query("SET LOCAL TimeZone='UTC'");
   await client.query("SET LOCAL statement_timeout='120s'");
   // A second server, or an overlapping run, leaves it to the first.
   if(!(await client.query("SELECT pg_try_advisory_xact_lock(hashtext('roster-record-copy')) AS mine")).rows[0].mine){await client.query('ROLLBACK');return status;}
   // Made only when missing: a login may be allowed to use the schema and not to create one.
   if(!(await client.query("SELECT 1 FROM pg_namespace WHERE nspname='roster'")).rows.length)await client.query('CREATE SCHEMA roster');
   await client.query('CREATE TABLE IF NOT EXISTS roster.copy_state(id INTEGER PRIMARY KEY CHECK(id=1),live BOOLEAN NOT NULL DEFAULT FALSE,copied_at TIMESTAMPTZ,rows JSONB)');
   // After the switch these are the real records: a copy would overwrite them.
   if((await client.query('SELECT live FROM roster.copy_state WHERE id=1')).rows[0]?.live){await client.query('ROLLBACK');return set({status:'live'});}
   const response=await request(new URL('/api/integrations/hr/record-copy',origin),{headers:{'X-HR-Pulse-Key':secret,Accept:'application/x-ndjson'},redirect:'error',signal:AbortSignal.any([stop.signal,AbortSignal.timeout(600_000)])});
   if(!response.ok||!response.body)throw problem(response.status===404?'Pulse-II does not have this connection yet.':response.status===401?'The shared key does not match.':`Pulse-II answered ${response.status}.`);
   const counts=await compare(client,await fill(client,response.body));
   await client.query('INSERT INTO roster.copy_state(id,copied_at,rows) VALUES(1,NOW(),$1::jsonb) ON CONFLICT(id) DO UPDATE SET copied_at=NOW(),rows=EXCLUDED.rows',[JSON.stringify(counts)]);
   await client.query('COMMIT');
   log(`Record copy kept: ${Object.keys(counts).length} tables equal.`);
   return set({status:'ok',at:new Date().toISOString(),tables:Object.keys(counts).length});
  }catch(error){
   await client.query('ROLLBACK').catch(()=>{});
   throw error;
  }finally{stop.abort();await client.end().catch(()=>{});}
 }
 async function run(){
  if(running)return status;
  running=true;
  try{return await copy();}
  catch(error){
   const reason=error?.safe?error.message:error?.code==='42501'?'HR’s database login may not create the "roster" schema.':`The copy could not be made (${error?.code||error?.name||'error'}).`;
   log(`Record copy failed: ${reason}`);
   return set({status:'error',at:new Date().toISOString(),problem:reason});
  }finally{running=false;}
 }
 return {run,status};
}

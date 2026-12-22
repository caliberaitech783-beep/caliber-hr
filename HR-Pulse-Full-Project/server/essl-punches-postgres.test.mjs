// Punches fetched from eSSL by themselves (essl-punches.mjs) on a real database: taken in where the .DAT import keeps its
// punches, each once; a machine not in the Machine Master and a locked day make a punch wait. Made-up machines.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createEsslPunches} from './essl-punches.mjs';
import {createBiometricLive} from './biometric-live.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const admin={actor:'head.office',name:'Head Office',role:'super',permissions:{application:'HR',adminLevel:'Super Admin'}};

/** The whole check, on a pool whose search_path is an empty schema. Exported for a local database. */
export async function esslPunchScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  await pool.query(await schema('attendance-schema.sql'));
  const site=async code=>(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0];
  const majri=await site('WCL-MAJRI'),sasti=await site('WCL-SASTI');
  assert.ok(majri&&sasti,'the seeded sites');
  await pool.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name,serial_no) VALUES($1,$2,1,'Main gate','MAJ001'),($3,$4,1,'Gate','SAS001'),($5,$4,2,'Office','')`,
    [majri.id+':1',majri.id,sasti.id+':1',sasti.id,sasti.id+':2']);

  let clock=new Date('2026-12-22T06:00:00Z'); // 11:30 in India
  const KEY='k'.repeat(40),essl=createEsslPunches(pool,{now:()=>new Date(clock),esslKey:()=>KEY});
  const post=punches=>essl.esslPunchFeed(KEY,{punches});
  const p=(serial,userId,at,direction)=>({serial,userId,at,direction});
  const held=async()=>(await pool.query(`SELECT device_serial AS machine,biometric_id AS id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,punch_type AS key,import_id FROM hr_dat_punches ORDER BY punched_at,biometric_id`)).rows;

  // A day's punches of a machine of the Machine Master are kept as a .DAT file's are.
  let out=await post([p('MAJ001','101','2026-12-20 08:00:05','in'),p('maj001','101','2026-12-20 20:02:00','out'),p('NEW777','55','2026-12-20 09:00:00','in'),
    p('MAJ001','101','2026-11-30 08:00:00','in'),p('MAJ001','102','2026-12-20 08:10:00','')]);
  assert.equal(out.received,5);assert.equal(out.added,2);
  assert.deepEqual(out.waiting,{machine:1,locked:0});
  assert.deepEqual(out.skipped,{'before 2026-12-01':1,'no In / Out key':1});
  let rows=await held();
  assert.deepEqual(rows.map(row=>[row.machine,row.id,row.at,row.key]),[[majri.id+':1','101','2026-12-20 08:00:05','0'],[majri.id+':1','101','2026-12-20 20:02:00','1']]);
  const file=(await pool.query(`SELECT id,file_name,imported_by,site_name,received,added,to_char(from_day,'YYYY-MM-DD') AS from_day,to_char(to_day,'YYYY-MM-DD') AS to_day,finished FROM hr_dat_imports`)).rows;
  assert.equal(file.length,1);
  assert.deepEqual({...file[0],id:undefined},{id:undefined,file_name:'eSSL auto fetch 2026-12',imported_by:'eSSL',site_name:majri.name,received:2,added:2,from_day:'2026-12-20',to_day:'2026-12-20',finished:true});
  assert.equal(String(rows[0].import_id),String(file[0].id));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE action='ESSL_PUNCH_FETCH_STARTED'")).rows[0].n,1);

  // Sent again (HR Pulse's answer was lost): nothing is kept twice.
  out=await post([p('MAJ001','101','2026-12-20 08:00:05','in'),p('MAJ001','101','2026-12-20 20:02:00','out')]);
  assert.equal(out.added,0);assert.equal((await held()).length,2);

  // A punch a .DAT file already brought is kept once.
  await pool.query(`INSERT INTO hr_dat_punches(device_serial,biometric_id,punched_at,punch_type) VALUES($1,'103','2026-12-20 07:55:00','0')`,[majri.id+':1']);
  out=await post([p('MAJ001','103','2026-12-20 07:55:00','in'),p('MAJ001','103','2026-12-20 19:58:00','out')]);
  assert.equal(out.added,1);assert.equal((await held()).filter(row=>row.id==='103').length,2);

  // A locked day never changes: its punch waits, and is taken in only after the unlock.
  await pool.query("INSERT INTO hr_dat_locks(site_id,day,locked_by) VALUES($1,'2026-12-21','office.hr')",[majri.id]);
  out=await post([p('MAJ001','101','2026-12-21 08:01:00','in'),p('MAJ001','101','2026-12-22 08:03:00','in')]);
  assert.equal(out.added,1,'only the day that is not locked');assert.deepEqual(out.waiting,{machine:1,locked:1});
  assert.equal((await held()).some(row=>row.at.startsWith('2026-12-21')),false);
  await pool.query("DELETE FROM hr_dat_locks WHERE site_id=$1",[majri.id]);
  out=await post([]);
  assert.equal(out.added,1);assert.deepEqual(out.waiting,{machine:1,locked:0});
  assert.equal((await held()).some(row=>row.at==='2026-12-21 08:01:00'),true);
  // The Manual Biometric lock holds a punch back the same way.
  await pool.query(`INSERT INTO hr_manual_biometric_days(site,day,register,punches,people,saved_by) VALUES($1,'2026-12-19','{}',0,0,'office.hr')`,[sasti.name]);
  out=await post([p('SAS001','7','2026-12-19 08:00:00','in')]);
  assert.equal(out.added,0);assert.deepEqual(out.waiting,{machine:1,locked:1});

  // The machine eSSL has is entered in the Machine Master: its waiting punch comes in under that machine and site.
  const live=createBiometricLive(pool,{now:()=>new Date(clock),log:()=>{},esslKey:()=>KEY,queue:async()=>{},punchSummary:essl.esslPunchSummary});
  let seen=(await live.biometricLive(admin,'','GET',new URLSearchParams(),{})).punchFeed;
  assert.equal(seen.stale,false);assert.deepEqual(seen.waiting,{machine:1,locked:1,serials:[{serial:'new777',punches:1}]});assert.equal(seen.lastPunch,'2026-12-22T08:03:00+05:30');
  await pool.query("UPDATE hr_dat_machines SET serial_no='New777' WHERE machine_key=$1",[sasti.id+':2']);
  out=await post([]);
  assert.equal(out.added,1);assert.deepEqual(out.waiting,{machine:0,locked:1});
  rows=await held();
  assert.equal(rows.find(row=>row.id==='55').machine,sasti.id+':2');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_dat_imports')).rows[0].n,2,'one line a machine and month');

  // An Inactive machine takes no punch, as it takes no file.
  await pool.query("UPDATE hr_dat_machines SET active=false WHERE machine_key=$1",[sasti.id+':1']);
  out=await post([p('SAS001','8','2026-12-22 08:00:00','in')]);
  assert.equal(out.added,0);assert.deepEqual(out.waiting,{machine:2,locked:0},'the Manual-locked punch of that machine now waits for the machine first');

  // The punches stop coming: the page says so after half an hour.
  clock=new Date(clock.getTime()+31*60_000);
  seen=await essl.esslPunchSummary();
  assert.equal(seen.stale,true);assert.equal(seen.added,6);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('Punches from eSSL: kept once, a machine not in the Machine Master and a locked day wait',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS essl_punch_test CASCADE; CREATE SCHEMA essl_punch_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=essl_punch_test'});
  try{await esslPunchScenario(pool);}finally{await pool.end();}
});

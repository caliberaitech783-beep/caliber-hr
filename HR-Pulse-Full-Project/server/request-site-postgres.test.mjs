import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {requestSiteFilterSql,setRequestSiteColumnReady} from './request-site-filter.mjs';
import {ensureRequestSiteColumn,backfillRequestSites} from './request-site-setup.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const record=(pool,{n,kind,code,name=code,data,status='ACTIVE'})=>pool.query(
  'INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
  [id(n),kind,code,name,JSON.stringify(data),status,'test']);
const leavesAt=async(pool,site)=>(await pool.query(
  `SELECT r.code FROM hr_records r WHERE r.kind='leaveRequests' AND ${requestSiteFilterSql('r','$1')} ORDER BY r.code`,[site])).rows.map(r=>r.code);

/** The whole check, on a pool whose search_path is an empty schema of its own (CI: PostgreSQL 17); the tables are
 * the parts of hr_records and the Employee Master register the site rules read. Exported for a local test database. */
export async function requestSiteScenario(pool,{volume=0}={}){
  setRequestSiteColumnReady(false);
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
      data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE INDEX hr_records_kind_status ON hr_records(kind,status);
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
      site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now())`);
  // The real hr_employee_number and the Employee Master change triggers, as production has them.
  await pool.query(await schema('employee-changes-schema.sql'));
  const sites={jayant:id(1),majri:id(2),temp:id(3)};
  await record(pool,{n:1,kind:'sites',code:'JAYANT',name:'Jayant OB',data:{}});
  await record(pool,{n:2,kind:'sites',code:'MAJRI',name:'Majri OC',data:{}});
  await record(pool,{n:3,kind:'sites',code:'TEMPSITE',name:'Temporary Site',data:{}});
  await record(pool,{n:10,kind:'employees',code:'CMLL17987',name:'Parag',data:{siteId:sites.jayant}});
  await record(pool,{n:11,kind:'employees',code:'TEMP-A',name:'No number',data:{siteId:sites.temp}});
  await pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
    VALUES($1,'k1',$2,'MAJRI','Majri OC','Jainendra',$3,'test')`,[id(20),sites.majri,JSON.stringify({employeeId:'CMLL19310'})]);
  // Saved before the column exists, like the leave already in production.
  const leaves=[
    ['L1-joined-employee',{employeeId:id(10)}],
    ['L2-register-number',{empCode:'CMLL 0019310'}],
    ['L3-site-name-oc-ob',{site:'jayant oc'}],
    ['L4-site-id',{siteId:sites.majri}],
    ['L5-site-code-lower',{site:'majri'}],
    ['L6-register-line-id',{employeeId:id(20)}],
    ['L7-unknown-employee-id',{employeeId:id(99)}],
    ['L8-no-site',{reason:'x'}],
  ];
  for(const [i,[code,data]] of leaves.entries())await record(pool,{n:100+i,kind:'leaveRequests',code,data,status:'APPROVED'});
  await record(pool,{n:190,kind:'leaveAllocations',code:'A1-register-line',data:{employeeId:id(20)},status:'ACTIVE'});
  const expected={
    [sites.jayant]:['L1-joined-employee','L3-site-name-oc-ob'],
    [sites.majri]:['L2-register-number','L4-site-id','L5-site-code-lower','L6-register-line-id'],
    // A leave whose employee reference has no number used to match every site with an employee code without one.
    [sites.temp]:[],
  };
  for(const [site,codes] of Object.entries(expected))assert.deepEqual(await leavesAt(pool,site),codes,'full test '+site);

  const setup=await ensureRequestSiteColumn(pool,{log:{error(){}}});
  assert.equal(setup.status,'ok');
  // Column in place, rows not filled yet: every row still answers through the full test.
  for(const [site,codes] of Object.entries(expected))assert.deepEqual(await leavesAt(pool,site),codes,'before fill '+site);
  assert.equal(await backfillRequestSites(pool,{batch:3}),leaves.length+1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_records WHERE kind='leaveRequests' AND request_site_ids IS NULL")).rows[0].n,0);
  assert.deepEqual(await storedSites(pool,'A1-register-line'),[sites.majri]);
  for(const [site,codes] of Object.entries(expected))assert.deepEqual(await leavesAt(pool,site),codes,'stored '+site);
  assert.equal(await backfillRequestSites(pool),0);

  // New and changed requests are tagged by the trigger; a status change keeps the stored sites.
  await record(pool,{n:200,kind:'leaveRequests',code:'L9-new',data:{employeeId:id(10)},status:'DRAFT'});
  const stored=code=>storedSites(pool,code);
  assert.deepEqual(await stored('L9-new'),[sites.jayant]);
  await pool.query("UPDATE hr_records SET data=$1 WHERE code='L9-new'",[JSON.stringify({siteId:sites.majri})]);
  assert.deepEqual(await stored('L9-new'),[sites.majri]);
  await pool.query("UPDATE hr_records SET request_site_ids=NULL WHERE code='L9-new'");
  await pool.query("UPDATE hr_records SET status='APPROVED' WHERE code='L9-new'");
  assert.deepEqual(await stored('L9-new'),[sites.majri],'a row left without sites is filled on its next save');
  await record(pool,{n:201,kind:'leaveAllocations',code:'A2-new',data:{employeeId:id(10)},status:'ACTIVE'});
  assert.deepEqual(await stored('A2-new'),[sites.jayant]);
  // Other kinds are not tagged.
  assert.equal(await stored('CMLL17987'),null);
  // A second start changes nothing.
  assert.equal((await ensureRequestSiteColumn(pool,{log:{error(){}}})).status,'ok');

  if(volume){
    // Production-sized: thousands of employees and leave rows; one site page (count + rows) inside the API limit.
    // The test data goes in on its own connection without the 5-second limit: one statement tags thousands of rows,
    // which HR never does (every save and import is row by row). The timed page below uses the ordinary pool.
    // Both limits are lifted for it: the database's statement_timeout and the driver's own query_timeout.
    const client=await pool.connect();
    const load=(text,values)=>client.query({text,values,query_timeout:110000});
    try{
      await load('SET statement_timeout=0');
      await load(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
        SELECT gen_random_uuid(),'employees','CMLL'||(800000000+g),'E'||g,jsonb_build_object('siteId',CASE WHEN g%2=0 THEN $1 ELSE $2 END),'ACTIVE','t','t'
        FROM generate_series(1,$3::int) g`,[sites.jayant,sites.majri,volume]);
      await load('ANALYZE hr_records');
      await load(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
        SELECT gen_random_uuid(),'leaveRequests','LV'||g,'LV'||g,jsonb_build_object('empCode','CMLL'||(800000000+g%$1::int+1)),'APPROVED','t','t'
        FROM generate_series(1,$2::int) g`,[volume,volume*2]);
      await load('ANALYZE hr_records');
      await load('RESET statement_timeout');
    }finally{client.release();}
    const started=performance.now();
    const filter="r.kind='leaveRequests' AND "+requestSiteFilterSql('r','$1');
    const {rows:[{count}]}=await pool.query(`SELECT count(*)::int AS count FROM hr_records r WHERE ${filter}`,[sites.jayant]);
    await pool.query(`SELECT r.* FROM hr_records r WHERE ${filter} ORDER BY r.updated_at DESC,r.id LIMIT 50`,[sites.jayant]);
    const ms=performance.now()-started;
    assert.equal(count,volume+2);
    assert.ok(ms<1500,`site page took ${Math.round(ms)} ms`);
  }
  setRequestSiteColumnReady(false);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('leave/OD requests keep their sites and a site page stays within the API timeout',{
  skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000,
},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  // Its own schema: employee-register-postgres.test.mjs makes a smaller hr_records in the same database.
  const admin=new pg.Pool({max:1});
  await admin.query('DROP SCHEMA IF EXISTS request_site_test CASCADE; CREATE SCHEMA request_site_test');await admin.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=request_site_test'});
  try{await requestSiteScenario(pool,{volume:9000});}finally{await pool.end();}
});

const storedSites=async(pool,code)=>(await pool.query('SELECT request_site_ids::text[] AS s FROM hr_records WHERE code=$1',[code])).rows[0].s;

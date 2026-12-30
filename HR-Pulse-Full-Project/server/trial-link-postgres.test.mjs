// A cleared trial candidate who joined through the normal joining form is linked to the trial by Aadhaar
// (owner, 29 Dec 2026), on a real database. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {linkJoinedTrials} from './trial-joining.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function trialLinkScenario(pool){
  const schema=await readFile(new URL('./schema.sql',import.meta.url),'utf8');
  await pool.query(schema.match(/CREATE TABLE IF NOT EXISTS hr_records[^;]+;/)[0]);
  await pool.query(schema.match(/CREATE TABLE IF NOT EXISTS hr_audit[^;]+;/)[0]);
  const trial=(n,formNo,aadhaar,extra={},at='2026-12-16')=>pool.query(
    "INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by,created_at) VALUES($1,'trialForms',$2,$3,$4,$5,'hr','hr',$6)",
    [id(n),formNo,'Candidate '+n,{formNo,site:'Dudhichua OB East',stage:'CLEARED',fields:{Result:'PASS','Aadhaar no.':aadhaar,'Post applied for':'Driver'},...extra},extra.status||'ACTIVE',at]);
  const employee=(n,code,aadhaar,status='APPROVED',at='2026-12-21',data={})=>pool.query(
    "INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by,created_at) VALUES($1,'employees',$2,$3,$4,$5,'hr','hr',$6)",
    [id(n),code,'Employee '+n,{siteId:id(900),officeData:{'Aadhaar No. *':aadhaar},...data},status,at]);
  await trial(1,'TF/2026-27/276','2345 0000 0011');await employee(101,'CMLL23010','234500000011');      // joined the normal way
  await trial(2,'TF/2026-27/277','234500000022');await employee(102,'CMLL23011','234500000022','PENDING'); // joining not approved yet
  await trial(3,'TF/2026-27/278','234500000033');await employee(103,'CMLL09000','234500000033','ACTIVE','2026-01-05'); // an employee from before the trial
  await trial(4,'TF/2026-27/279','234500000044');await employee(104,'CMLL23012','234500000044');await employee(105,'CMLL23013','234500000044'); // two employees, one Aadhaar
  await trial(5,'TF/2026-27/280','234500000055',{stage:'DIRECTOR'});await employee(106,'CMLL23014','234500000055'); // not cleared
  await trial(6,'TF/2026-27/281','');await employee(107,'CMLL23015','');                                   // no Aadhaar on either
  await trial(7,'TF/2026-27/282','234500000077');await employee(108,'CMLL23016','234500000077','ACTIVE','2026-12-21',{trialJoiningId:id(7)});
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'trialJoinings',$2,'TF/2026-27/282',$3,'ACTIVE','hr','hr')",
    [id(207),id(7),{formNo:'TF/2026-27/282',employeeId:id(108),employeeCode:'CMLL23016'}]);                // joined by Open Step 2
  await trial(8,'TF/2026-27/283','234500000088');await trial(9,'TF/2026-27/284','234500000088');await employee(109,'CMLL23017','234500000088'); // two trials, one Aadhaar
  await trial(10,'TF/2026-27/285','234500000099');await employee(110,'CMLL23018','234500000099','INACTIVE'); // left

  assert.deepEqual(await linkJoinedTrials(pool),[{formNo:'TF/2026-27/276',employeeCode:'CMLL23010'}]);
  const links=(await pool.query("SELECT code,name,data,created_by FROM hr_records WHERE kind='trialJoinings' ORDER BY name")).rows;
  assert.deepEqual(links.map(row=>row.name),['TF/2026-27/276','TF/2026-27/282']);
  assert.equal(links[0].code,id(1));assert.equal(links[0].created_by,'system');
  assert.deepEqual(links[0].data,{id:id(1),formNo:'TF/2026-27/276',site:'Dudhichua OB East',post:'Driver',employeeId:id(101),employeeCode:'CMLL23010',siteId:id(900),linkedBy:'Aadhaar match'});
  const audit=(await pool.query("SELECT actor,action,kind,record_id::text AS id,detail FROM hr_audit")).rows;
  assert.deepEqual(audit,[{actor:'system',action:'JOIN_FROM_TRIAL',kind:'employees',id:id(101),detail:{trialFormNo:'TF/2026-27/276',post:'Driver',employeeCode:'CMLL23010',source:'Aadhaar match'}}]);
  // A second run links nobody again; an approval that comes later is taken by the next run.
  assert.deepEqual(await linkJoinedTrials(pool),[]);
  await pool.query("UPDATE hr_records SET status='ACTIVE' WHERE id=$1",[id(102)]);
  assert.deepEqual(await linkJoinedTrials(pool),[{formNo:'TF/2026-27/277',employeeCode:'CMLL23011'}]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_records WHERE kind='trialJoinings'")).rows[0].n,3);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('A cleared trial is linked by Aadhaar to the employee who joined through the normal joining form',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:60000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS trial_link_test CASCADE; CREATE SCHEMA trial_link_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=trial_link_test'});
  try{await trialLinkScenario(pool);}finally{await pool.end();}
});

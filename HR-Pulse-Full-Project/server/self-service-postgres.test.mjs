import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createService} from './service.mjs';
import {createEmployeeDocuments} from './employee-documents.mjs';
import {readFile} from 'node:fs/promises';

/* Security audit of 8 December 2026, finding 4, on a real PostgreSQL (CI's disposable service, never production):
   an employee login reads only its own employee line and its own requests; an HR login reads the site as before. */
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const params=text=>new URLSearchParams(text);
test('an employee login reads only its own employee line, requests and documents',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:60000},async()=>{
 assert.equal(process.env.PGDATABASE,'hr_query_test');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({max:5,options:'-c search_path=self_service_test,public'});
 try{
  await pool.query('DROP SCHEMA IF EXISTS self_service_test CASCADE;CREATE SCHEMA self_service_test');
  /* the tables the lists read, as schema.sql has them */
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_approvals(id uuid PRIMARY KEY,record_id uuid NOT NULL REFERENCES hr_records(id),approvers jsonb NOT NULL,
     record_snapshot jsonb NOT NULL,stage integer NOT NULL DEFAULT 0,state text NOT NULL DEFAULT 'PENDING',requested_by text NOT NULL,
     history jsonb NOT NULL DEFAULT '[]',approval_steps jsonb,version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now())`);
  const registerSql=await readFile(new URL('./employee-register-query-schema.sql',import.meta.url),'utf8');
  await pool.query(registerSql.slice(0,registerSql.indexOf('CREATE INDEX CONCURRENTLY')));   /* hr_employee_register_visible, without its index */
  const record=(n,kind,code,name,data,status='ACTIVE',by='sitehr')=>pool.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id(n),kind,code,name,JSON.stringify(data),status,by]);
  await record(1,'sites','WCL-SASTI','Sasti OC',{});
  const office=number=>({'Aadhaar No. *':'2345 0000 '+number,'PAN No.':'ABCDE'+number+'F','Bank Account No.':'5010'+number,'Monthly Gross':'40000'});
  await record(10,'employees','EMP-10','Worker One',{siteId:id(1),joiningDate:'2026-01-01',officeData:office('0010'),__officeData:office('0010')});
  await record(11,'employees','EMP-11','Worker Two',{siteId:id(1),joiningDate:'2026-01-01',officeData:office('0011'),actor:'worker2'});
  await record(20,'leaveRequests','LR-20','own, raised by me',{employeeId:id(10),fromDate:'2026-12-01',toDate:'2026-12-02'},'DRAFT','worker1');
  await record(21,'leaveRequests','LR-21','mine, raised by HR',{employeeId:id(10),fromDate:'2026-12-03',toDate:'2026-12-03'},'APPROVED','sitehr');
  await record(22,'leaveRequests','LR-22','a colleague, family reason',{employeeId:id(11),fromDate:'2026-12-04',toDate:'2026-12-04'},'APPROVED','sitehr');
  await record(30,'outDutyRequests','OD-30','a colleague OD',{employeeId:id(11),fromDate:'2026-12-04',toDate:'2026-12-04'},'APPROVED','sitehr');
  await record(40,'gatePasses','GP-40','a colleague gate pass',{employeeId:id(11),date:'2026-12-04'},'DRAFT','worker2');

  const employee={actor:'worker1',name:'Worker One',permissions:{application:'HR',leaveOnly:true,site:'WCL-SASTI',hrDesktopAccess:['Leave / OD / Gatepass']}};
  const hr={actor:'sitehr',name:'Site HR',permissions:{application:'HR',site:'WCL-SASTI',hrDesktopAccess:['Leave / OD / Gatepass','Employee Master']}};
  const service=createService(pool),codes=async(profile,kind,query='page=1')=>(await service.list(profile,kind,params(query))).rows.map(row=>row.code).sort();

  /* the employees list */
  const own=await service.list(employee,'employees',params('page=1'));
  assert.deepEqual(own.rows.map(row=>row.code),['EMP-10']);assert.equal(own.total,1);
  assert.deepEqual(Object.keys(own.rows[0].data).sort(),['joiningDate','siteId'],'no Aadhaar, PAN, bank account or salary, even its own');
  assert.equal(JSON.stringify(own).includes('2345'),false);
  assert.deepEqual(await codes(employee,'employees','page=1&search=0011'),[],'no search by Aadhaar');
  assert.deepEqual(await codes(hr,'employees'),['EMP-10','EMP-11']);
  assert.deepEqual(await codes(hr,'employees','page=1&search=0011'),['EMP-11'],'HR keeps the Aadhaar search');
  assert.ok((await service.list(hr,'employees',params('page=1'))).rows[0].data.officeData,'HR keeps the whole record');

  /* the request lists */
  assert.deepEqual(await codes(employee,'leaveRequests'),['LR-20','LR-21'],'raised by me, and raised for me by HR');
  assert.deepEqual(await codes(employee,'outDutyRequests'),[]);
  assert.deepEqual(await codes(employee,'gatePasses'),[]);
  assert.deepEqual(await codes(hr,'leaveRequests'),['LR-20','LR-21','LR-22']);
  assert.deepEqual(await codes(hr,'outDutyRequests'),['OD-30']);

  /* the mapped Pulse username finds the line when the Pulse name is spelled differently */
  const second={...employee,actor:'worker2',name:'W. Two'};
  assert.deepEqual(await codes(second,'employees'),['EMP-11']);
  assert.deepEqual(await codes(second,'leaveRequests'),['LR-22']);
  assert.deepEqual(await codes(second,'gatePasses'),['GP-40']);
  /* a login that matches no line sees no one */
  assert.deepEqual(await codes({...employee,actor:'nobody',name:''},'employees'),[]);

  /* uploaded documents */
  const documents=createEmployeeDocuments(pool);
  await assert.rejects(documents.employeeDocuments(employee,params('employeeCode=EMP-11&documentType=Aadhaar'),undefined),{status:403,message:/only your own/});
  await assert.rejects(documents.employeeDocuments(employee,params('employeeCode=EMP-10&documentType=Aadhaar'),undefined),{status:404},'its own: allowed, and there is no such document');
  await assert.rejects(documents.employeeDocuments(hr,params('employeeCode=EMP-11&documentType=Aadhaar'),undefined),{status:404},'HR: allowed as before');
 }finally{await pool.query('DROP SCHEMA IF EXISTS self_service_test CASCADE').catch(()=>{});await pool.end();}
});

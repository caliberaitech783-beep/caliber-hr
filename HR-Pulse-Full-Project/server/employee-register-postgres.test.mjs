import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ensureEmployeeRegisterQuery,verifyEmployeeRegisterQuery} from './employee-register-setup.mjs';
import {createEmployeeMasterRegister} from './employee-master-register.mjs';

// CI runs this only against its disposable PostgreSQL service, never production.
test('fresh database migration and 10,000-employee register stay within the API timeout',{
  skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:90000,
},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000});
  const admin={permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}};
  const service=createEmployeeMasterRegister(pool);
  const siteA='10000000-0000-4000-8000-000000000001',siteB='10000000-0000-4000-8000-000000000002';
  try {
    await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text,code text,name text,data jsonb,status text);
      CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,site_id uuid,site_code text,site_name text,name text,data jsonb)`);
    await ensureEmployeeRegisterQuery(pool);
    assert.equal((await verifyEmployeeRegisterQuery(pool)).status,'ok');
    await pool.query(`INSERT INTO hr_records VALUES
      ($1,'sites','SITE-A','Site A','{}','ACTIVE'),($2,'sites','SITE-B','Site B','{}','ACTIVE')`,[siteA,siteB]);
    await pool.query(`INSERT INTO hr_employee_master_register
      SELECT gen_random_uuid(),CASE WHEN n<=5000 THEN $1::uuid ELSE $2::uuid END,
        CASE WHEN n<=5000 THEN 'SITE-A' ELSE 'SITE-B' END,
        CASE WHEN n<=5000 THEN 'Site A' ELSE 'Site B' END,
        'Employee '||lpad(n::text,5,'0'),
        jsonb_build_object('employeeId','CMLL'||n,'name','Employee '||lpad(n::text,5,'0'),
          'department','Workshop','designation','Mechanic','sources',jsonb_build_array(
            jsonb_build_object('label','Test workbook','fields',jsonb_build_array(jsonb_build_array('Details',repeat('x',2000))))))
      FROM generate_series(1,10000) n`,[siteA,siteB]);
    await pool.query(`INSERT INTO hr_records VALUES
      (gen_random_uuid(),'employees','CMPL00001','Duplicate joining',jsonb_build_object('siteId',$1::text),'ACTIVE'),
      (gen_random_uuid(),'employees','CMLL20001','New Joiner',jsonb_build_object('siteId',$1::text),'ACTIVE')`,[siteA]);
    await pool.query('ANALYZE hr_records; ANALYZE hr_employee_master_register');
    const page=await service.employeeMasterRegister(admin,new URLSearchParams());
    assert.equal(page.total,10001);assert.equal(page.rows.length,50);assert.equal(page.sites.length,2);
    const next=await service.employeeMasterRegister(admin,new URLSearchParams('page=2'));
    assert(!next.rows.some(r=>page.rows.some(p=>p.id===r.id)));
    const last=await service.employeeMasterRegister(admin,new URLSearchParams('page=201'));
    assert.equal(last.rows.length,1);assert.equal(last.rows[0].employeeId,'CMLL20001');assert.equal(last.rows[0].source,'joining');
    const scoped=await service.employeeMasterRegister({...admin,permissions:{...admin.permissions,site:'SITE-A'}},new URLSearchParams());
    assert.equal(scoped.total,5001);assert.deepEqual(scoped.sites,[{code:'SITE-A',label:'Site A'}]);
    const search=await service.employeeMasterRegister(admin,new URLSearchParams('search=Employee+01000'));
    assert.equal(search.total,1);assert.equal(search.rows[0].employeeId,'CMLL1000');
    const empty=await service.employeeMasterRegister(admin,new URLSearchParams('search=no-such-employee'));
    assert.equal(empty.total,0);assert.deepEqual(empty.rows,[]);assert.deepEqual(empty.sites,page.sites);
    const exported=await service.employeeMasterRegister(admin,new URLSearchParams('export=1'));
    assert.equal(exported.rows.length,10001);
    const imported=await service.employeeMasterRegister(admin,new URLSearchParams('joined=0'));
    assert.equal(imported.total,10000);
    const source=label=>({sources:[{label,fields:[]}]});
    for(const [site,name,data,visible] of [
      ['NCL-DUDE','0',{employeeId:'',department:'0',designation:'0',contact:'0',...source('DUDHICHUA EAST OB / SOFTWARE DATA / row 1212')},false],
      ['NCL-DUDE','Former',source('DUDHICHUA EAST OB / LEFT EMPLOYEE / row 10'),false],
      ['NCL-DUDE','Mixed',{sources:[{label:'DUDHICHUA EAST OB / LEFT EMPLOYEE / row 10'},{label:'Current workbook'}]},true],
      ['WCL-GAURI','Joining only',source('GOURI POUNI OB 2ND / Joining Form / row 10'),false],
      ['WCL-GAURI','Current',{sources:[]},true],
    ]){
      const result=await pool.query('SELECT hr_employee_register_visible($1,$2,$3::jsonb) AS visible',[site,name,JSON.stringify(data)]);
      assert.equal(result.rows[0].visible,visible);
    }
    await ensureEmployeeRegisterQuery(pool); // Ordinary restart keeps the index.
    const checked=await verifyEmployeeRegisterQuery(pool);
    assert.equal(checked.status,'ok');
    console.log(`Employee Master: 10,001 employees, full query ${checked.durationMs}ms under the 5s API limit`);
  } finally {await pool.end();}
});

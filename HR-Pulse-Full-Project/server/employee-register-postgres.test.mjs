import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ensureEmployeeRegisterQuery,verifyEmployeeRegisterQuery} from './employee-register-setup.mjs';
import {createEmployeeMasterRegister} from './employee-master-register.mjs';
import {createWorkingHoursImport} from './working-hours-import.mjs';
import {createEmployeeMasterUpdate} from './employee-master-update.mjs';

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
    await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text,code text,name text,data jsonb,status text,updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,site_id uuid,site_code text,site_name text,name text,data jsonb)`);
    // The number of bank accounts (30 Dec 2026) is read from the Bank accounts list, by the employee number.
    await pool.query(`CREATE TABLE hr_bank_accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),person_key text NOT NULL,account_no text NOT NULL,status text NOT NULL DEFAULT 'LISTED');
      INSERT INTO hr_bank_accounts(person_key,account_no,status) VALUES('n:1000','39996200001','LISTED'),('n:1000','25480100009876','LISTED'),('n:1000','111122223333','REMOVED')`);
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
    // Column names come from every line the login sees, whatever is searched.
    for(const result of [page,scoped])assert(result.sourceColumns.some(column=>column.key==='DETAILS'));
    const search=await service.employeeMasterRegister(admin,new URLSearchParams('search=Employee+01000'));
    assert.equal(search.total,1);assert.equal(search.rows[0].employeeId,'CMLL1000');
    assert.equal(search.bankAccountsRead,true);assert.equal(search.rows[0].bankAccounts,'2','the listed accounts, never a removed one');
    assert.equal(page.bankAccountsRead,true);assert.ok(page.rows.every(row=>row.bankAccounts==='0'),'no account in the list and no bank on record');
    // Smart Search (21 Dec 2026): any word order, dashes and capitals do not count, the site too, and the statement stays quick.
    const started=Date.now();
    for(const typed of ['01000 MECHANIC employee','site-a cmll-1000 01000','workshop (Employee01000)'])
      assert.deepEqual((await service.employeeMasterRegister(admin,new URLSearchParams({search:typed}))).rows.map(row=>row.employeeId),['CMLL1000'],typed);
    assert.ok(Date.now()-started<6000,`three searches took ${Date.now()-started} ms`);console.log('three searches',Date.now()-started,'ms');
    const empty=await service.employeeMasterRegister(admin,new URLSearchParams('search=no-such-employee'));
    assert.equal(empty.total,0);assert.deepEqual(empty.rows,[]);assert.deepEqual(empty.sites,page.sites);
    // The Employee Status chips (26 Dec 2026), on the real statements: counted for the site and search, and a chip lists its people.
    const [leaveId,inactiveId]=[page.rows[0].id,page.rows[1].id];
    const chips=createEmployeeMasterRegister(pool,{employeeStatus:async()=>new Map([[leaveId,{status:'Leave',absent:40}],[inactiveId,{status:'Inactive',absent:95}],[page.rows[2].id,{status:'Working',absent:1}]])});
    const counted=await chips.employeeMasterRegister(admin,new URLSearchParams());
    assert.equal(counted.total,10001);assert.deepEqual(counted.employeeStatuses.map(entry=>[entry.key,entry.count]),[['Leave',1],['Inactive',1]]);
    assert.equal(page.employeeStatuses,undefined,'not read: no chips');
    const onLeave=await chips.employeeMasterRegister(admin,new URLSearchParams('employeeStatus=Leave'));
    assert.equal(onLeave.total,1);assert.deepEqual(onLeave.rows.map(row=>[row.id,row.employeeStatus]),[[leaveId,'Leave · 40 days']]);
    assert.deepEqual(onLeave.employeeStatuses.map(entry=>entry.count),[1,1],'the chips count whatever chip is pressed');
    assert.deepEqual((await chips.employeeMasterRegister(admin,new URLSearchParams('export=1&employeeStatus=Inactive'))).rows.map(row=>row.id),[inactiveId]);
    assert.equal((await chips.employeeMasterRegister(admin,new URLSearchParams('employeeStatus=Leave&search=no-such-employee'))).total,0);
    await assert.rejects(service.employeeMasterRegister(admin,new URLSearchParams('employeeStatus=Leave')),{status:503});
    const exported=await service.employeeMasterRegister(admin,new URLSearchParams('export=1'));
    assert.equal(exported.rows.length,10001);
    // What Import Excel asks before reading a file: the same lines as the full read, their identity fields only.
    const identity=await service.employeeMasterRegister(admin,new URLSearchParams('export=1&joined=0&identity=1'));
    assert.equal(identity.rows.length,10000);
    const one=identity.rows.find(row=>row.employeeId==='CMLL1000');
    assert.deepEqual(one,{name:'Employee 01000',employeeId:'CMLL1000',department:'Workshop',designation:'Mechanic',category:'',reportingTo:'',contact:'',email:'',status:'',site:'Site A'});
    const whole=(await service.employeeMasterRegister(admin,new URLSearchParams('export=1&joined=0'))).rows.find(row=>row.employeeId==='CMLL1000');
    for(const key of ['name','employeeId','department','designation','site'])assert.equal(one[key],whole[key]);
    const imported=await service.employeeMasterRegister(admin,new URLSearchParams('joined=0'));
    assert.equal(imported.total,10000);
    // A candidate whose trial was passed is listed on this page only, until the trial gets a joining form.
    await pool.query(`INSERT INTO hr_records VALUES(gen_random_uuid(),'trialForms','TF-1','Trial Candidate',
      '{"employeeCode":"CMLL30001","siteCode":"SITE-A","fields":{"Result":"PASS"}}','ACTIVE')`);
    const find=(extra='')=>service.employeeMasterRegister(admin,new URLSearchParams('search=Trial+Candidate'+extra));
    const trial=await find();
    assert.equal(trial.total,1);assert.equal(trial.rows[0].source,'trial');assert.equal(trial.rows[0].employeeId,'CMLL30001');
    assert.equal(trial.rows[0].status,'Trial – under approval');assert.equal(trial.rows[0].site,'Site A');
    assert.equal((await find('&joined=0')).total,0);
    await pool.query("INSERT INTO hr_records VALUES(gen_random_uuid(),'trialJoinings','TJ-1','TF-1','{}','ACTIVE')");
    assert.equal((await find()).total,0);
    // Without a number the form number stands for the Employee ID; the form's documents never reach the page.
    await pool.query(`INSERT INTO hr_records VALUES(gen_random_uuid(),'trialForms','TF-2','Trial Candidate',
      '{"siteCode":"SITE-A","stage":"CLEARED","fields":{"Result":"PASS","Post applied for":"Driver"},"attachments":[{"name":"licence.pdf"}],"history":[{"role":"pm"}]}','ACTIVE')`);
    // A number an employee already holds is that employee, not a second line; a failed trial is not listed.
    await pool.query(`INSERT INTO hr_records VALUES(gen_random_uuid(),'trialForms','TF-3','Trial Candidate',
      '{"employeeCode":"CMLL1000","siteCode":"SITE-A","fields":{"Result":"PASS"}}','ACTIVE')`);
    await pool.query(`INSERT INTO hr_records VALUES(gen_random_uuid(),'trialForms','TF-4','Trial Candidate',
      '{"siteCode":"SITE-A","fields":{"Result":"FAIL"}}','ACTIVE')`);
    const byForm=await find();
    assert.equal(byForm.total,1);assert.equal(byForm.rows[0].employeeId,'TF-2');assert.equal(byForm.rows[0].department,'Driver');
    assert.equal(byForm.rows[0].status,'Trial – cleared, joining pending');assert.equal(byForm.rows[0].site,'Site A');
    assert.equal(byForm.rows[0].attachments,undefined);assert.equal(byForm.rows[0].history,undefined);
    // Many passed trials: the whole page still answers well inside the database's 5 seconds.
    await pool.query(`INSERT INTO hr_records SELECT gen_random_uuid(),'trialForms','TFM-'||n,'Many Trials '||n,
      jsonb_build_object('siteCode','SITE-A','fields',jsonb_build_object('Result','PASS'),'attachments',jsonb_build_array(repeat('x',20000))),'ACTIVE'
      FROM generate_series(1,3000) n`);
    await pool.query(`INSERT INTO hr_records SELECT gen_random_uuid(),'trialJoinings','TJM-'||n,'TFM-'||n,'{}','ACTIVE' FROM generate_series(1,1500) n`);
    const manyStarted=performance.now();
    const many=await service.employeeMasterRegister(admin,new URLSearchParams('search=Many+Trials'));
    assert.equal(many.total,1500);
    assert.ok(performance.now()-manyStarted<4000,'the page with 3000 passed trials took '+Math.round(performance.now()-manyStarted)+' ms');
    await pool.query("DELETE FROM hr_records WHERE kind IN ('trialForms','trialJoinings')");
    // A line listed with a joined employee (owner, 17 Dec 2026, "Option 1"): Employee 00001 (CMLL1, Workshop) and the
    // joining form CMPL00001 "Duplicate joining", which has no department. The list, View and Edit show the same:
    // the form's name, the line's department (a blank of the form hides nothing), the ID as CMLL.
    // Edit reads the version of the line and of the joining form, as the real tables (schema.sql) have them.
    await pool.query('ALTER TABLE hr_records ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1');
    await pool.query('ALTER TABLE hr_employee_master_register ADD COLUMN IF NOT EXISTS version integer DEFAULT 1');
    const merged=await service.employeeMasterRegister(admin,new URLSearchParams('search=Duplicate+joining'));
    assert.equal(merged.total,1);
    assert.deepEqual([merged.rows[0].employeeId,merged.rows[0].department,merged.rows[0].designation,merged.rows[0].source],['CMLL00001','Workshop','Mechanic',undefined]);
    assert.equal((await service.employeeMasterRegister(admin,new URLSearchParams('search=CMLL00001'))).total,1);
    const mergedView=await service.employeeMasterRegisterDetails(admin,merged.rows[0].id);
    assert.deepEqual([mergedView.name,mergedView.fields.employeeId,mergedView.fields.department],['Duplicate joining','CMLL00001','Workshop']);
    assert.deepEqual(mergedView.joined,{code:'CMLL00001',status:'ACTIVE'});
    const mergedEdit=await service.employeeMasterRegisterDetails(admin,merged.rows[0].id,true);
    assert.deepEqual(mergedEdit.joined,{code:'CMLL00001',status:'ACTIVE',version:1});
    assert.deepEqual(Object.keys(mergedEdit.locked).sort(),['employeeId']);
    assert.equal(mergedEdit.fields.officeData,undefined);
    const alone=(await service.employeeMasterRegister(admin,new URLSearchParams('search=Employee+00002'))).rows[0];
    assert.equal((await service.employeeMasterRegisterDetails(admin,alone.id,true)).joined,undefined);
    const source=label=>({sources:[{label,fields:[]}]});
    for(const [site,name,data,visible] of [
      ['NCL-DUDE','0',{employeeId:'',department:'0',designation:'0',contact:'0',...source('DUDHICHUA EAST OB / SOFTWARE DATA / row 1212')},false],
      ['NCL-DUDE','Former',source('DUDHICHUA EAST OB / LEFT EMPLOYEE / row 10'),false],
      ['NCL-DUDE','Mixed',{sources:[{label:'DUDHICHUA EAST OB / LEFT EMPLOYEE / row 10'},{label:'Current workbook'}]},true],
      // Shown since 30 Dec 2026: such a person punches on the site's machines and HR must be able to open the line.
      ['WCL-GAURI','Joining only',source('GOURI POUNI OB 2ND / Joining Form / row 10'),true],
      ['WCL-GAURI','Current',{sources:[]},true],
    ]){
      const result=await pool.query('SELECT hr_employee_register_visible($1,$2,$3::jsonb) AS visible',[site,name,JSON.stringify(data)]);
      assert.equal(result.rows[0].visible,visible);
    }
    const indexOid=async()=>(await pool.query("SELECT to_regclass('hr_employee_register_visible_number')::oid AS oid")).rows[0].oid;
    const indexBefore=await indexOid();
    await ensureEmployeeRegisterQuery(pool); // Ordinary restart keeps the index.
    assert.equal(await indexOid(),indexBefore);
    // A database that still holds an older rule (the Gauri Pauni Joining Form lines hidden, up to 30 Dec 2026):
    // the next start replaces the rule and rebuilds the index, which kept the entries of the old rule.
    await pool.query(`CREATE OR REPLACE FUNCTION hr_employee_register_visible(site_code text,name text,data jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
      AS $old$ SELECT NOT (site_code='WCL-GAURI' AND EXISTS (SELECT 1 FROM jsonb_array_elements(data->'sources') AS source
        HAVING bool_and(COALESCE(source->>'label','') ~ '^GOURI POUNI OB 2ND / Joining Form / row [0-9]+$'))) $old$`);
    const joiningOnly=['WCL-GAURI','Joining only',JSON.stringify(source('GOURI POUNI OB 2ND / Joining Form / row 10'))];
    const shown=async()=>(await pool.query('SELECT hr_employee_register_visible($1,$2,$3::jsonb) AS visible',joiningOnly)).rows[0].visible;
    assert.equal(await shown(),false);
    await ensureEmployeeRegisterQuery(pool);
    assert.equal(await shown(),true);
    assert.notEqual(await indexOid(),indexBefore);
    const rebuilt=await indexOid();
    await ensureEmployeeRegisterQuery(pool);
    assert.equal(await indexOid(),rebuilt);
    const checked=await verifyEmployeeRegisterQuery(pool);
    assert.equal(checked.status,'ok');
    await pool.query(`ALTER TABLE hr_employee_master_register ADD COLUMN IF NOT EXISTS version integer DEFAULT 1,
      ADD COLUMN import_key text UNIQUE,ADD COLUMN created_by text;
      CREATE TABLE hr_audit(actor text,action text,kind text,detail jsonb)`);
    const importer=createWorkingHoursImport(pool,{approve:async()=>({})});
    const input={siteCode:'SITE-A',rows:[
      {employeeId:'CMPL01000',name:'Excel name spelling',hours:12,details:{department:'Must not overwrite'}},
      {employeeId:'CMLL50001',name:'New Excel Employee',hours:8,details:{department:'Workshop',designation:'Mechanic'}},
      {employeeId:'CMPL050001',name:'New Excel Employee',hours:'8 hours'},
    ]};
    const before=(await pool.query("SELECT data FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL1000'")).rows[0].data;
    const preview=await importer.importEmployeeWorkingHours(admin,input);
    assert.equal(preview.added,1);assert.equal(preview.updated,1);assert.equal(preview.duplicates,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL50001'")).rows[0].n,0);
    const applied=await importer.importEmployeeWorkingHours(admin,{...input,apply:true});
    assert.equal(applied.added,1);assert.equal(applied.updated,1);
    const updated=(await pool.query("SELECT data FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL1000'")).rows[0].data;
    assert.deepEqual(updated,{...before,workingHours:'12 hours'});
    const repeat=await importer.importEmployeeWorkingHours(admin,{...input,apply:true});
    assert.equal(repeat.added,0);assert.equal(repeat.updated,0);assert.equal(repeat.same,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL50001'")).rows[0].n,1);
    const conflict=await importer.importEmployeeWorkingHours(admin,{siteCode:'SITE-A',apply:true,rows:[
      {employeeId:'CMLL50002',name:'Conflict',hours:8},{employeeId:'CMPL50002',name:'Conflict',hours:12},
    ]});
    assert.equal(conflict.held.twoHours,1);assert.equal(conflict.added,0);
    await assert.rejects(importer.importEmployeeWorkingHours({...admin,permissions:{...admin.permissions,site:'SITE-B'}},{...input,apply:true}),{status:403});
    const concurrent={siteCode:'SITE-A',apply:true,rows:[{employeeId:'CMLL50007',name:'Concurrent Import',hours:8}]};
    const both=await Promise.all([importer.importEmployeeWorkingHours(admin,concurrent),importer.importEmployeeWorkingHours(admin,concurrent)]);
    assert.equal(both.reduce((n,result)=>n+result.added,0),1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL50007'")).rows[0].n,1);
    /* The one Import (owner, 23 Dec 2026): a heading pointed by hand is remembered for every login; a column kept as
       its own is saved on the line, shows at once as a column of the register, and holds one value when it is changed. */
    await pool.query(`ALTER TABLE hr_audit ADD COLUMN record_id uuid;
      CREATE TABLE hr_employee_master_headings(heading_key text PRIMARY KEY,heading text NOT NULL,target text NOT NULL,set_by text NOT NULL,set_at timestamptz NOT NULL DEFAULT now())`);
    const {readFile}=await import('node:fs/promises');
    const schema=await readFile(new URL('./schema.sql',import.meta.url),'utf8');
    await pool.query(schema.match(/CREATE TABLE IF NOT EXISTS hr_excel_approvals[^;]+;/)[0]);
    await pool.query(`CREATE TABLE hr_telegram_accounts(actor text,cmll_hr_connected boolean,mt_hr_enabled boolean);
      INSERT INTO hr_telegram_accounts VALUES ('manishchadda',true,true);
      CREATE TABLE hr_telegram_outbox(event_key text,actor text,message text,bot text,markup jsonb,files jsonb,UNIQUE(event_key,actor))`);
    const updater=createEmployeeMasterUpdate(pool),hr={...admin,actor:'hr-test'};
    assert.deepEqual((await updater.updateEmployeeMasterFromExcel(hr,{headings:[{heading:'GATE PASS NO',target:'other'},{heading:'WORKER TYPE',target:'category'}]})).headings.map(line=>[line.key,line.target]),[['GATEPASSNO','other'],['WORKERTYPE','category']]);
    await updater.updateEmployeeMasterFromExcel(hr,{headings:[{heading:'Worker type',target:'skip'},{heading:'Gate pass no',target:'other'}]});
    assert.deepEqual(await updater.updateEmployeeMasterFromExcel({...hr,permissions:{...hr.permissions,site:'SITE-A'}},{headings:'read'}),{canPoint:false,headings:[{key:'GATEPASSNO',heading:'Gate pass no',target:'other',by:'hr-test'}]});
    const gate=value=>({extra:[{key:'GATEPASSNO',label:'GATE PASS NO'}],file:'gate.xlsx',full:true,rows:[{employeeId:'CMLL2000',sheet:'S',row:2,values:{'source:GATEPASSNO':value,'source:AADHAARNO':'452188301234'}}]});
    const lineOf=async()=>(await service.employeeMasterRegister(admin,new URLSearchParams('search=Employee+02000'))).rows.find(row=>row.employeeId==='CMLL2000');
    async function approveGate(value){
      const input=gate(value),run=options=>updater.updateEmployeeMasterFromExcel(hr,{...input,...options});
      const {planHash}=await run({});
      await assert.rejects(run({apply:true}),/Director OTP/);
      await pool.query("UPDATE hr_excel_approvals SET requested_at=now()-interval '2 minutes'");
      const {approvalId}=await run({planHash,requestOtp:true});
      const {rows:[message]}=await pool.query("SELECT message FROM hr_telegram_outbox WHERE event_key=$1 AND actor='manishchadda' AND bot='mt'",['excel-otp:'+approvalId+':0']);
      const otp=message.message.match(/OTP ([0-9]{6})/)[1];
      await assert.rejects(run({planHash,approvalId,otp:'000000',apply:true}),/4 attempts/);
      const result=await run({planHash,approvalId,otp,apply:true});
      assert.equal((await pool.query('SELECT otp_hash FROM hr_excel_approvals WHERE id=$1',[approvalId])).rows[0].otp_hash,null);
      return result;
    }
    assert.equal((await updater.updateEmployeeMasterFromExcel(hr,gate('GP-1'))).updated,1);
    assert.equal((await lineOf()).sourceValues.GATEPASSNO,undefined,'the check writes nothing');
    assert.equal((await service.employeeMasterRegister(admin,new URLSearchParams())).sourceColumns.some(column=>column.key==='GATEPASSNO'),false);
    assert.equal((await approveGate('GP-1')).updated,1);
    const columnsNow=(await service.employeeMasterRegister(admin,new URLSearchParams())).sourceColumns;
    assert.deepEqual(columnsNow.filter(column=>column.key==='GATEPASSNO'),[{key:'GATEPASSNO',label:'GATE PASS NO'}],'the new column is listed at once');
    assert.deepEqual([(await lineOf()).sourceValues.GATEPASSNO,(await lineOf()).sourceValues.AADHAARNO],['GP-1','452188301234']);
    assert.equal((await approveGate('GP-2')).updatedList[0].changes[0].from,'GP-1');
    assert.equal((await lineOf()).sourceValues.GATEPASSNO,'GP-2','one value, the last one');
    assert.equal((await pool.query("SELECT jsonb_array_length(data->'sources') AS n FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL2000'")).rows[0].n,2);
    await pool.query('DROP TABLE hr_telegram_outbox,hr_telegram_accounts,hr_excel_approvals');
    const again=await updater.updateEmployeeMasterFromExcel(hr,{...gate('GP-2'),apply:true});
    assert.deepEqual([again.updated,again.same],[0,1]);
    console.log('Employee Master import: headings remembered, a kept column saved, listed and changed passed');
    await pool.query(`CREATE FUNCTION fail_import_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Test audit failure'; END $$;
      CREATE TRIGGER fail_import_audit BEFORE INSERT ON hr_audit FOR EACH ROW EXECUTE FUNCTION fail_import_audit()`);
    await assert.rejects(importer.importEmployeeWorkingHours(admin,{siteCode:'SITE-A',apply:true,rows:[
      {employeeId:'CMLL1000',hours:8},{employeeId:'CMLL50008',name:'Must Roll Back',hours:8},
    ]}),/Test audit failure/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL50008'")).rows[0].n,0);
    assert.equal((await pool.query("SELECT data->>'workingHours' AS hours FROM hr_employee_master_register WHERE data->>'employeeId'='CMLL1000'")).rows[0].hours,'12 hours');
    console.log('Working Hours Excel: ID updates, additions, duplicate replay, conflicting hours, site rights, concurrent imports and full rollback passed');
    console.log(`Employee Master: 10,001 employees, full query ${checked.durationMs}ms under the 5s API limit`);
  } finally {await pool.end();}
});

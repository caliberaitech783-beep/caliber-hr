// Delete permanently in Employee Master (employee-delete.mjs) on a real database. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createEmployeeDelete, EMPLOYEE_DELETE_MAX, DELETE_OTP_TRIES} from './employee-delete.mjs';
import {reserveEmployeeCode} from './employee-code.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const MENUS=['Dashboard','Employee Master','Master Configuration'];
const login=(actor,name,site)=>({actor,name,role:'super',permissions:{application:'HR',adminLevel:site?'Site Admin':'Super Admin',...(site?{site}:{}),hrDesktopAccess:MENUS}});
const virat=login('viratsingh','Virat Singh'),vinod=login('vinodpinjarkar','Vinod Pinjarkar'),headOffice=login('head.office','Head Office'),viratAtSasti=login('viratsingh','Virat Singh','WCL-SASTI');
const OWNERS=['manishchadda','mohitchadda','rohitkarade'];

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function employeeDeleteScenario(pool,{auditTrail=true}={}){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  await pool.query((await schema('employee-register-query-schema.sql')).split(/CREATE INDEX/)[0]);
  // employee-changes-schema.sql makes the change list's two triggers once for a database, by their names. In the
  // deployment's test database other tests' schemas already have them, so this schema's tables get theirs here.
  await pool.query(`DO $do$ BEGIN
   IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='hr_register_changes' AND tgrelid='hr_employee_master_register'::regclass) THEN
    CREATE TRIGGER hr_register_changes AFTER INSERT OR UPDATE OR DELETE ON hr_employee_master_register FOR EACH ROW EXECUTE FUNCTION hr_note_register_change(); END IF;
   IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='hr_joined_employee_changes' AND tgrelid='hr_records'::regclass) THEN
    CREATE TRIGGER hr_joined_employee_changes AFTER INSERT OR UPDATE OR DELETE ON hr_records FOR EACH ROW EXECUTE FUNCTION hr_note_employee_change(); END IF;
  END $do$`);
  // The Audit Trail's safety net and its lock on audit lines are in place when an employee is deleted on the live server.
  if(auditTrail)await pool.query(await schema('audit-trail-schema.sql'));
  const site=async code=>(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0];
  const majri=await site('WCL-MAJRI'),sasti=await site('WCL-SASTI');
  assert.ok(majri&&sasti,'the seeded sites');
  let clock=Date.now();
  const now=()=>clock,minutes=n=>{clock+=n*60_000;};
  const record=(n,kind,code,name,data,status='ACTIVE')=>pool.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id(n),kind,code,name,JSON.stringify(data),status,'test']);
  const line=(n,where,name,data)=>pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,'test')`,
    [id(n),'k'+n,where.id,where===majri?'WCL-MAJRI':'WCL-SASTI',where.name,name,JSON.stringify(data)]);
  const one=async(sql,params)=>(await pool.query(sql,params)).rows[0];
  const exists=async(table,n)=>Boolean(await one(`SELECT 1 AS ok FROM ${table} WHERE id=$1`,[id(n)]));

  // Majri, from the workbook: a clean line, a person with a loan (and the same number entered twice, at Sasti too),
  // a person holding a laptop, a person being transferred, and a line listed with its joining form.
  await line(301,majri,'Alpha Driver',{employeeId:'CMPL9001',status:'ACTIVE',designation:'Volvo Driver',sources:[{label:'Sheet / row 2',fields:[['NAME','Alpha Driver']]}]});
  await line(302,majri,'Beta Loan',{employeeId:'CMLL9002',status:'ACTIVE',designation:'Helper'});
  await line(303,sasti,'Beta Loan',{employeeId:'CMPL9002',status:'ACTIVE',designation:'Helper'});
  await line(305,majri,'Delta Laptop',{employeeId:'CMLL9005',status:'ACTIVE',designation:'Supervisor'});
  await line(306,majri,'Gamma Moving',{employeeId:'CMLL9006',status:'ACTIVE',designation:'Fitter'});
  await line(304,majri,'Echo Both',{employeeId:'CMLL9004',status:'ACTIVE',designation:'Electrician'});
  await line(307,sasti,'Foxtrot Sasti',{employeeId:'CMLL9007',status:'LEFT',designation:'Welder'});
  await line(308,majri,'Hotel Late',{employeeId:'CMLL9008',status:'ACTIVE',designation:'Helper'});
  await record(403,'employees','CMLL9004','Echo Both',{siteId:majri.id,officeData:{'Designation *':'Electrician','Aadhaar No.':'111122223333'}});
  // Joined through HR Pulse only: one clean with its approval history, one with a payslip month in HR Pulse payroll.
  await record(401,'employees','CMLL22601','Juliet Joined',{siteId:majri.id,officeData:{'Designation *':'Dozer Operator','PAN No.':'ABCDE1234F'}});
  await pool.query(`INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,state,requested_by) VALUES($1,$2,'[]','{}','APPROVED','site.hr')`,[id(901),id(401)]);
  await record(402,'employees','CMLL22600','Kilo Payslip',{siteId:majri.id,officeData:{}});
  await pool.query(`INSERT INTO hr_payroll_period(employee_id,month,inputs) VALUES($1,'2026-11','{}')`,[id(402)]);
  // What is open.
  await pool.query(`INSERT INTO hr_loans(id,employee_number,employee_id,loan_type,sanction_date,issue_date,amount,start_month,instalments,emi,first_part,added_by)
    VALUES($1,'9002','CMLL9002','Loan','2026-11-01','2026-11-01',30000,'2026-12',10,3000,3000,'test')`,[id(801)]);
  await pool.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,added_by) VALUES($1,$2,'2026-12',3000,'Payroll','test')`,[id(802),id(801)]);
  await pool.query(`INSERT INTO hr_asset_categories(id,name,prefix,data) VALUES($1,'Laptop','LAP','{}')`,[id(810)]);
  await pool.query(`INSERT INTO hr_asset_register(id,tag,category_id,site_id,status,data,holder_number) VALUES($1,'LAP-0007',$2,$3,'Assigned','{}','9005')`,[id(811),id(810),majri.id]);
  await record(820,'employeeTransfers','TR-0001','Gamma Moving',{registerId:id(306),toSiteId:sasti.id},'PENDING');
  // A licence change of Alpha waits for the RHR's OTP: it has nobody to be saved on once Alpha is deleted.
  await pool.query(`INSERT INTO hr_licence_updates(id,person_key,person_id,register_id,employee_code,employee_name,site_id,site_name,new_no,new_till,status,expires_at,requested_by)
    VALUES($1,'n:9001',$2::text,$2::uuid,'CMPL9001','Alpha Driver',$3,'Majri OB','MH34 NEW1','2031-01-01','WAITING',now(),'someone')`,[id(830),id(301),majri.id]);

  const sent=[];let onBot=new Set(OWNERS);
  const service=createEmployeeDelete(pool,{now,notify:async(_db,key,usernames,message)=>{sent.push({key,usernames,message});},connected:async()=>onBot});
  const act=(profile,input)=>service.employeeDeleteAction(profile,input);
  const otpOf=()=>sent.findLast(one=>/OTP: \d{6}/.test(one.message)).message.match(/OTP: (\d{6})/)[1];
  const wrongOtp=right=>right==='000000'?'111111':'000000';

  // Only the two named RHR: a head office login of every site is refused on every action.
  for(const input of [{action:'check',ids:[id(301)]},{action:'request',ids:[id(301)],reason:'Duplicate line'},{action:'verify',batch:id(1),otp:'123456'},{action:'cancel',batch:id(1)}])
    await assert.rejects(act(headOffice,input),{status:403,message:/Only the RHR/});
  await assert.rejects(service.employeeDeletes(headOffice),{status:403});

  // The check names what is erased, or what is still open.
  const everyone=[301,302,303,304,305,306,401,402].map(id);
  const looked=await act(virat,{action:'check',ids:everyone});
  const byCode=Object.fromEntries(looked.rows.map(row=>[row.code+'@'+row.site,row]));
  assert.deepEqual(looked.rows.filter(row=>row.ok).map(row=>[row.code,row.site,row.what]),[['CMLL9001','Majri OB','Employee Master line'],['CMLL9002','Majri OB','Employee Master line'],['CMLL9002','Sasti OB','Employee Master line'],
    ['CMLL9004','Majri OB','Employee Master line and joining form'],['CMLL22601','Majri OB','joining form']]);
  assert.equal(byCode['CMLL9002@Majri OB'].ok,true,'while the Sasti line keeps the number, the Majri line is only a second line of the same person');
  assert.match(byCode['CMLL9005@Majri OB'].reason,/1 company asset not returned \(LAP-0007\)/);
  assert.match(byCode['CMLL9006@Majri OB'].reason,/a transfer in progress \(TR-0001\)/);
  assert.match(byCode['CMLL22600@Majri OB'].reason,/HR Pulse payroll holds 1 salary month/);
  assert.deepEqual(looked.sentTo.map(owner=>owner.name),['Manish Chadda','Mohit Chadda','Rohit Karade']);
  assert.equal(looked.rows.some(row=>'target' in row),false);
  await assert.rejects(act(virat,{action:'check',ids:Array.from({length:EMPLOYEE_DELETE_MAX+1},(_,index)=>id(5000+index))}),/at most/);
  // A login of Sasti only cannot delete a Majri employee.
  assert.equal((await act(viratAtSasti,{action:'check',ids:[id(301)]})).rows[0].reason,'This site is not assigned to your login.');

  // One OTP for the ticked employees that can be deleted; the others are named and left out.
  await assert.rejects(act(virat,{action:'request',ids:everyone,reason:'no'}),/Write why/);
  const asked=await act(virat,{action:'request',ids:[301,303,304,305,401,308].map(id),reason:'Duplicate line'});
  assert.deepEqual(asked.batch.rows.map(row=>row.code).sort(),['CMLL22601','CMLL9001','CMLL9002','CMLL9004','CMLL9008']);
  assert.deepEqual(asked.refused.map(row=>row.code),['CMLL9005']);
  assert.deepEqual([sent.length,sent[0].usernames,sent[0].key],[1,OWNERS,'employee-delete-otp:'+asked.batch.id]);
  for(const words of ['PERMANENT DELETE','5 employees · asked by Virat Singh','Reason: Duplicate line','CMLL9001 · Alpha Driver','CMLL22601 · Juliet Joined','Erased: Employee Master line and joining form','cannot be undone'])assert.ok(sent[0].message.includes(words),words);
  assert.equal((await one('SELECT otp_hash FROM hr_employee_delete_batches WHERE id=$1',[asked.batch.id])).otp_hash.length,64,'only a hash of the OTP is kept');
  assert.deepEqual((await service.employeeDeletes(virat)).batches.map(batch=>[batch.id,batch.rows.length]),[[asked.batch.id,5]]);
  assert.deepEqual((await service.employeeDeletes(vinod)).batches,[],'the other RHR does not see it');
  await assert.rejects(act(virat,{action:'request',ids:[id(302)],reason:'Duplicate line'}),{status:429});

  // A wrong OTP stays counted; the other RHR cannot enter it.
  const otp=otpOf();
  await assert.rejects(act(virat,{action:'verify',batch:asked.batch.id,otp:wrongOtp(otp)}),{status:400,message:`Wrong OTP. ${DELETE_OTP_TRIES-1} attempts left.`});
  assert.equal((await one('SELECT wrong FROM hr_employee_delete_batches WHERE id=$1',[asked.batch.id])).wrong,1);
  await assert.rejects(act(vinod,{action:'verify',batch:asked.batch.id,otp}),{status:403});
  assert.equal(await exists('hr_employee_master_register',301),true,'nothing is deleted before the right OTP');

  // Between the OTP and its entry Hotel got a loan waiting for approval: named and kept, the rest deleted.
  await pool.query(`INSERT INTO hr_loans(id,employee_number,employee_id,loan_type,sanction_date,issue_date,amount,start_month,instalments,emi,first_part,added_by,approval_status)
    VALUES($1,'9008','CMLL9008','Advance','2026-12-01','2026-12-01',5000,'2027-01',1,5000,5000,'test','RHR')`,[id(803)]);
  const changesBefore=(await one('SELECT count(*)::int AS n FROM hr_employee_changes')).n;
  const done=await act(virat,{action:'verify',batch:asked.batch.id,otp});
  assert.deepEqual(done.deleted.map(row=>[row.code,row.erased.join(' + ')]).sort(),[['CMLL22601','joining form'],['CMLL9001','Employee Master line'],['CMLL9002','Employee Master line'],['CMLL9004','Employee Master line + joining form']]);
  assert.deepEqual(done.refused.map(row=>[row.code,/1 loan or advance waiting for approval/.test(row.reason)]),[['CMLL9008',true]]);
  assert.deepEqual(await Promise.all([301,303,304,308,302].map(n=>exists('hr_employee_master_register',n))),[false,false,false,true,true]);
  assert.deepEqual(await Promise.all([401,403,402].map(n=>exists('hr_records',n))),[false,false,true]);
  assert.equal(await exists('hr_approvals',901),false,'the approval history of the joining form goes with it');
  assert.equal((await one('SELECT status FROM hr_licence_updates WHERE id=$1',[id(830)])).status,'REMOVED');
  assert.equal((await one('SELECT count(*)::int AS n FROM hr_loans')).n,2,'loans are never erased');
  // Pulse-II is told within a minute through the change list.
  assert.ok((await one('SELECT count(*)::int AS n FROM hr_employee_changes')).n>=changesBefore+4);
  // The numbers nobody holds any more are retired; 9002 is still held by the Majri line.
  assert.deepEqual((await pool.query("SELECT code FROM hr_records WHERE kind='employeeCodes' AND data->>'retired'='true' ORDER BY code")).rows.map(row=>row.code),['CMLL22601','CMLL9001','CMLL9004']);
  // A new joiner never gets a deleted employee's number: 22601 was the highest ever issued, and would be the next again.
  const db=await pool.connect();
  try{await db.query('BEGIN');assert.equal((await reserveEmployeeCode(db,{aadhaar:'999988887777',actor:'test'})).code,'CMLL22602');await db.query('ROLLBACK');}finally{db.release();}
  // The owners are told what their OTP did.
  assert.deepEqual([sent.at(-1).key,sent.at(-1).usernames],['employee-delete-done:'+asked.batch.id,OWNERS]);
  assert.match(sent.at(-1).message,/Deleted from Employee Master with your OTP[\s\S]*CMLL9001 · Alpha Driver[\s\S]*Not deleted:[\s\S]*CMLL9008 Hotel Late/);
  // The Audit Trail keeps who, why and the line itself; never the joining form's identity numbers.
  const audit=(await pool.query("SELECT action,detail FROM hr_audit WHERE kind='employeeDelete' ORDER BY id")).rows;
  assert.deepEqual(audit.map(row=>row.action),['EMPLOYEE_DELETE_OTP_REQUEST','EMPLOYEE_DELETED','EMPLOYEE_DELETED','EMPLOYEE_DELETED','EMPLOYEE_DELETED','EMPLOYEE_DELETE_OTP_ACCEPTED']);
  const alpha=audit.find(row=>row.detail.code==='CMLL9001').detail;
  assert.deepEqual([alpha.reason,alpha.requestedBy,alpha.otpSentTo,alpha.erased,alpha.numberRetired,alpha.line.designation],['Duplicate line','viratsingh',OWNERS,['Employee Master line'],true,'Volvo Driver']);
  assert.equal(JSON.stringify(audit).includes('111122223333')||JSON.stringify(audit).includes('ABCDE1234F'),false);
  if(auditTrail)assert.equal((await one("SELECT count(*)::int AS n FROM hr_audit_changes WHERE op='DELETE' AND tbl IN ('hr_employee_master_register','hr_records')")).n>=5,true,'the safety net keeps each deleted row as it was');
  // Single use.
  await assert.rejects(act(virat,{action:'verify',batch:asked.batch.id,otp}),{status:409,message:'This OTP was already used.'});
  assert.deepEqual((await service.employeeDeletes(virat)).batches,[]);

  // Cancel stops the OTP; an expired OTP and five wrong tries close it too. Nobody is deleted by any of them.
  minutes(2);
  const second=await act(vinod,{action:'request',ids:[id(307)],reason:'Other: entered by mistake'});
  await assert.rejects(act(virat,{action:'cancel',batch:second.batch.id}),{status:403});
  assert.deepEqual(await act(vinod,{action:'cancel',batch:second.batch.id}),{cancelled:true});
  await assert.rejects(act(vinod,{action:'verify',batch:second.batch.id,otp:otpOf()}),{status:409,message:/closed/});
  minutes(2);
  const third=await act(vinod,{action:'request',ids:[id(307)],reason:'Wrong entry'});
  minutes(16);
  await assert.rejects(act(vinod,{action:'verify',batch:third.batch.id,otp:otpOf()}),{status:410});
  const fourth=await act(vinod,{action:'request',ids:[id(307)],reason:'Wrong entry'}),right=otpOf();
  for(let attempt=1;attempt<DELETE_OTP_TRIES;attempt++)await assert.rejects(act(vinod,{action:'verify',batch:fourth.batch.id,otp:wrongOtp(right)}),{status:400});
  await assert.rejects(act(vinod,{action:'verify',batch:fourth.batch.id,otp:wrongOtp(right)}),{status:423});
  await assert.rejects(act(vinod,{action:'verify',batch:fourth.batch.id,otp:right}),{status:409},'the right OTP no longer works after five wrong tries');
  assert.equal(await exists('hr_employee_master_register',307),true);

  // Nobody of the three on the bot: nothing is sent, and it is said. Then the last duplicate line goes, loan or not… it cannot: the loan is the person's.
  minutes(2);onBot=new Set();
  await assert.rejects(act(vinod,{action:'request',ids:[id(307)],reason:'Wrong entry'}),{status:409,message:/None of Manish Chadda/});
  onBot=new Set(['rohitkarade']);
  const loanNow=await act(virat,{action:'check',ids:[id(302)]});
  assert.match(loanNow.rows[0].reason,/1 loan or advance with ₹27,000 still to recover/,'now that no other line keeps number 9002, the loan stops the delete');
  const fifth=await act(vinod,{action:'request',ids:[id(307),id(302)],reason:'Wrong entry'});
  assert.deepEqual([fifth.batch.rows.map(row=>row.code),fifth.batch.notOnBot,fifth.refused.map(row=>row.code)],[['CMLL9007'],['Manish Chadda','Mohit Chadda'],['CMLL9002']]);
  assert.deepEqual((await act(vinod,{action:'verify',batch:fifth.batch.id,otp:otpOf()})).deleted.map(row=>row.code),['CMLL9007']);
  assert.equal(await exists('hr_employee_master_register',307),false);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('an employee is deleted from Employee Master only after the owners\' OTP',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS employee_delete_test CASCADE; CREATE SCHEMA employee_delete_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=employee_delete_test'});
  try{await employeeDeleteScenario(pool);}finally{await pool.end();}
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createSalaryIncrements, readIncrementArrear, recordPayrollArrear} from './salary-increments.mjs';

/* Salary Increment (owner, 9 Dec 2026) on a real PostgreSQL (CI's disposable service, never production): Office HR saves
   a site's Non-HPC increment with arrears, RHR and a Director approve it, and the Employee Master gross, the HR Pulse
   payroll arrear and Pulse-II's feed follow; an HPC increment becomes a Salary Head Master entry. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = actor => ({actor, permissions: {hrDesktopAccess: ['Payroll Management']}});

/** Runs the whole flow on a pool (pg.Pool, or anything with query / connect). Exported for a local run on PGlite. */
export async function incrementScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE hr_salary_structure(employee_id uuid NOT NULL,month text NOT NULL,amounts jsonb NOT NULL,reason text NOT NULL DEFAULT '',actor text NOT NULL,PRIMARY KEY(employee_id,month));
    CREATE TABLE hr_payroll_period(employee_id uuid NOT NULL,month text NOT NULL,inputs jsonb NOT NULL DEFAULT '{}',slip jsonb,settlement jsonb,version integer NOT NULL DEFAULT 1,PRIMARY KEY(employee_id,month))`);
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const heads = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS hr_salary_heads'), schema.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS hr_salary_head_employee_one'));
  await pool.query(heads.replace(/CREATE UNIQUE INDEX[^;]*;/g, ''));
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8');
  await pool.query(changes.slice(changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number'), changes.indexOf('$fn$;', changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number')) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  const start = attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_salary_increment_no');
  await pool.query(attendance.slice(start, attendance.indexOf('\n', attendance.indexOf('hr_salary_increments_arrear')) + 1));

  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites','WCL-MAJRI','Majri OC','{}','ACTIVE','t','t')", [id(1)]);
  const line = (n, name, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
    VALUES($1,$2,$3,'WCL-MAJRI','Majri OC',$4,$5,'t')`, [id(n), 'k' + n, id(1), name, JSON.stringify({status: 'ACTIVE', ...data})]);
  await line(10, 'Sumant Kumar', {employeeId: 'CMLL6667', salaryScheme: 'NON-HPC', monthlyGrossSalary: '30000', designation: 'Clerk'});
  await line(11, 'Ram Lal', {employeeId: 'CMLL7001', salaryScheme: 'NON-HPC', monthlyGrossSalary: '18000'});
  await line(12, 'Left Man', {employeeId: 'CMLL7002', salaryScheme: 'NON-HPC', monthlyGrossSalary: '20000', status: 'LEFT'});
  await line(13, 'Driver One', {employeeId: 'CMLL7003', salaryScheme: 'HPC', skill: 'C'});
  await pool.query(`INSERT INTO hr_salary_head_entries(id,scope,site_id,site,category,scheme,effective_from,heads,remark,added_by)
    VALUES($1,'site',$2,'Majri OC','C','HPC','2026-10-01','{"BASIC":"1409"}','','t')`, [id(50), id(1)]);

  const service = createSalaryIncrements(pool, {today: () => '2026-12-09', syncKey: 'k'.repeat(40)});
  const form = {site: id(1), salaryType: 'NON', skill: 'ALL', incType: 'percent', value: 3, effectiveDate: '2026-12-01', arrearFrom: '2026-10-01', remark: 'Annual increment 2026'};
  const preview = await service.salaryIncrementAction(P('sitehr'), {...form, action: 'preview'});
  assert.deepEqual(preview.lines.map(l => [l.employeeId, l.ok, l.newAmount, l.arrearAmount]), [['CMLL7001', true, 18540, 1080], ['CMLL6667', true, 30900, 1800]]);
  assert.equal(preview.totals.arrear, 2880);

  const saved = await service.salaryIncrementAction(P('sitehr'), {...form, action: 'save'});
  assert.equal(saved.no, 'INC/26-27/000001');
  assert.equal(saved.employees, 2);
  await assert.rejects(service.salaryIncrementAction(P('sitehr'), {...form, action: 'save'}), /Already has an increment/);

  const rhrList = await service.salaryIncrements(P('viratsingh'), new URLSearchParams('view=approval'));
  assert.equal(rhrList.role, 'RHR');
  assert.equal(rhrList.increments.length, 2);
  const ids = rhrList.increments.map(r => r.id);
  assert.equal((await service.salaryIncrementAction(P('viratsingh'), {action: 'approve', ids})).status, 'DIRECTOR');
  const done = await service.salaryIncrementAction(P('mohitchadda'), {action: 'approve', ids});
  assert.equal(done.status, 'APPROVED');
  assert.equal(done.applied, 2);
  const gross = (await pool.query(`SELECT data->>'monthlyGrossSalary' AS g FROM hr_employee_master_register WHERE id=$1`, [id(10)])).rows[0].g;
  assert.equal(gross, '30900');
  assert.deepEqual((await readIncrementArrear(pool, 'CMPL06667', '2026-12')).amount, 1800);
  assert.deepEqual((await readIncrementArrear(pool, 'CMLL6667', '2027-01')).amount, 0);
  const feed = await service.misIncrementArrears('k'.repeat(40), {month: '2026-12'});
  assert.deepEqual(feed.arrears.map(a => [a.number, a.amount]), [['6667', 1800], ['7001', 1080]]);

  // Paid once (owner, 9 Dec 2026): Pulse-II's sheet takes 7001's arrear, HR Pulse's payslip 6667's; the other then leaves it out.
  const KEY = 'k'.repeat(40), idOf = number => feed.arrears.find(a => a.number === number).id;
  const claim = (calcNo, ids) => service.misIncrementArrearClaim(KEY, {action: 'claim', calcNo, month: '2026-12', ids});
  await assert.rejects(service.misIncrementArrearClaim('wrong'.repeat(9), {action: 'claim', calcNo: 'SC-0001', month: '2026-12', ids: [idOf('7001')]}), e => e.status === 401);
  await assert.rejects(claim('SC-0001', ['7001']), e => e.status === 400);
  assert.deepEqual(await claim('Majri OC 2026-12 FIX', [idOf('7001')]), {month: '2026-12', calcNo: 'Majri OC 2026-12 FIX', taken: [idOf('7001')], refused: []});
  assert.deepEqual((await claim('Majri OC 2026-12 FIX', [idOf('7001')])).taken, [idOf('7001')]);
  assert.equal((await readIncrementArrear(pool, 'CMLL7001', '2026-12')).amount, 0);
  // Another sheet cannot take a line one sheet holds.
  assert.equal((await claim('Majri OC 2026-12 HPC', [idOf('7001')])).refused[0].reason, 'taken by Pulse-II sheet Majri OC 2026-12 FIX');
  const slipArrear = await readIncrementArrear(pool, 'CMLL6667', '2026-12');
  await recordPayrollArrear(pool, slipArrear, 'PSL/2026-12/CMLL6667');
  await recordPayrollArrear(pool, slipArrear, 'PSL/2026-12/CMLL6667');
  assert.deepEqual((await service.misIncrementArrears(KEY, {month: '2026-12'})).arrears.map(a => [a.number, a.calcNo]), [['7001', 'Majri OC 2026-12 FIX']]);
  // All or none: one line paid in HR Pulse refuses the claim, and the other line is not taken either.
  await service.misIncrementArrearClaim(KEY, {action: 'release', calcNo: 'Majri OC 2026-12 FIX', month: '2026-12', keep: []});
  const both = await claim('Majri OC 2026-12 FIX', [idOf('6667'), idOf('7001')]);
  assert.deepEqual([both.taken, both.refused.map(r => [r.number, r.reason])], [[], [['6667', 'paid in HR Pulse payslip PSL/2026-12/CMLL6667']]]);
  assert.equal((await readIncrementArrear(pool, 'CMLL7001', '2026-12')).amount, 1080);
  // A save keeps only the lines on the sheet; a person dropped from it is free again.
  await claim('Majri OC 2026-12 FIX', [idOf('7001')]);
  assert.equal((await service.misIncrementArrearClaim(KEY, {action: 'release', calcNo: 'Majri OC 2026-12 FIX', month: '2026-12', keep: [idOf('7001')]})).released, 0);
  assert.equal((await service.misIncrementArrearClaim(KEY, {action: 'release', calcNo: 'Majri OC 2026-12 FIX', month: '2026-12', ids: [idOf('7001')]})).released, 1);
  const open = await readIncrementArrear(pool, 'CMLL7001', '2026-12');
  assert.equal(open.amount, 1080);
  await claim('Majri OC 2026-12 FIX', [idOf('7001')]);
  await assert.rejects(recordPayrollArrear(pool, open, 'PSL/2026-12/CMLL7001'), e => e.status === 409 && /Pulse-II salary sheet/.test(e.message));
  const paidList = await service.salaryIncrements(P('sitehr'), new URLSearchParams('view=register'));
  assert.deepEqual(paidList.increments.filter(r => r.arrearAmount).map(r => [r.employeeNumber, r.paidIn, r.paidRef]).sort(),
    [['6667', 'HR', 'PSL/2026-12/CMLL6667'], ['7001', 'MIS', 'Majri OC 2026-12 FIX']]);

  // HPC: ₹30 a day on BASIC becomes the person's own Salary Head Master entry from the effective date.
  const hpc = await service.salaryIncrementAction(P('sitehr'), {employee: 'CMLL7003', salaryType: 'HPC', incType: 'amount', value: 30, effectiveDate: '2027-01-01', action: 'save'});
  const hpcIds = (await service.salaryIncrements(P('sitehr'), new URLSearchParams('view=register&status=RHR'))).increments.map(r => r.id);
  assert.equal(hpc.employees, 1);
  await service.salaryIncrementAction(P('rohitkarade'), {action: 'approve', ids: hpcIds});
  await service.salaryIncrementAction(P('manishchadda'), {action: 'approve', ids: hpcIds});
  const entry = (await pool.query("SELECT heads,to_char(effective_from,'YYYY-MM-DD') AS f FROM hr_salary_head_entries WHERE scope='employee' AND employee_number='7003'")).rows[0];
  assert.deepEqual([entry.heads.BASIC, entry.f], ['1439', '2027-01-01']);

  const person = await service.salaryIncrements(P('sitehr'), new URLSearchParams('view=employee&employee=CMLL6667'));
  assert.equal(person.people[0].current, 30900);
  assert.equal(person.increments[0].status, 'APPROVED');
  const history = await service.salaryIncrements(P('sitehr'), new URLSearchParams('view=history'));
  assert.ok(history.history.some(h => h.action === 'SUBMIT') && history.history.some(h => h.action === 'APPLY'));
}

test('salary increment on PostgreSQL: save, RHR, Director, Employee Master gross, arrears and HPC heads', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=salary_increment_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS salary_increment_test CASCADE;CREATE SCHEMA salary_increment_test');
    await incrementScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS salary_increment_test CASCADE').catch(() => {});
    await pool.end();
  }
});

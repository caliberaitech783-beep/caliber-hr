import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createGratuity, readSettlementGratuity, settlementGratuity, recordSettlementGratuity, nominatedNumbers} from './gratuity.mjs';

/* Gratuity (owner, 23 Dec 2026) on a real PostgreSQL (CI's disposable service, never production): who is eligible at a
   site, Form F, a claim through Office HR → RHR → Director, the settlement that pays it, a forfeited claim a Director
   releases in part, "to check", a draft, the Telegram taps and the 20-day reminder. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = actor => ({actor, permissions: {hrDesktopAccess: ['Payroll Management']}});
const APPROVER = actor => ({actor, permissions: {hrDesktopAccess: []}});
const q = text => new URLSearchParams(text);

/** Runs the whole flow on a pool (pg.Pool, or anything with query / connect). Exported for a local run on PGlite. */
export async function gratuityScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE hr_salary_structure(employee_id uuid NOT NULL,month text NOT NULL,amounts jsonb NOT NULL,reason text NOT NULL DEFAULT '',actor text NOT NULL,PRIMARY KEY(employee_id,month));
    CREATE TABLE hr_telegram_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_key text NOT NULL,actor text NOT NULL,message text NOT NULL,
     bot text NOT NULL,markup jsonb,files jsonb,UNIQUE(event_key,actor))`);
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const heads = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS hr_salary_heads'), schema.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS hr_salary_head_employee_one'));
  await pool.query(heads.replace(/CREATE UNIQUE INDEX[^;]*;/g, ''));
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8');
  await pool.query(changes.slice(changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number'), changes.indexOf('$fn$;', changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number')) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  await pool.query(attendance.slice(attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_gratuity_claim_no')));

  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites','WCL-MAJRI','Majri OC','{}','ACTIVE','t','t')", [id(1)]);
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'loanFlows','WCL-MAJRI','Loan approvers',$2,'ACTIVE','t','t')`,
    [id(2), JSON.stringify({officeHr: ['officehr'], rhr: ['viratsingh'], directors: ['mohitchadda', 'manishchadda']})]);
  const line = (n, name, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
    VALUES($1,$2,$3,'WCL-MAJRI','Majri OC',$4,$5,'t')`, [id(n), 'k' + n, id(1), name, JSON.stringify({status: 'ACTIVE', ...data})]);
  await line(10, 'Prakash Meshram', {employeeId: 'CMPL6012', salaryScheme: 'HPC', skill: 'C', designation: 'Tipper Driver', joiningDate: '2012-08-06', status: 'LEFT', leavingDate: '2026-11-15',
    accountNo: '30211234471', bankName: 'SBI', sources: [{fields: [['NOMINEE NAME', 'Sunita Meshram']]}]});
  await line(11, 'Deepak Kumar', {employeeId: 'CMLL14110', salaryScheme: 'NON-HPC', skill: 'B', designation: 'Mechanic', sources: [{fields: [['DATE OF JOINING', '18/02/2019']]}]});
  await line(12, 'Santosh Uike', {employeeId: 'CMLL18165', salaryScheme: 'HPC', skill: 'D', designation: 'Excavator Operator', joiningDate: '2022-03-20', status: 'LEFT', leavingDate: '2026-12-20'});
  await line(13, 'Anil Bawane', {employeeId: 'CMLL7733', salaryScheme: 'SITE_STAFF', skill: 'B', designation: 'Supervisor', joiningDate: '2019-06-01', status: 'LEFT', leavingDate: '2026-11-20'});
  await line(14, 'Rohit Pendor', {employeeId: 'CMLL21379', salaryScheme: 'HPC', skill: 'C', designation: 'Drill Helper', joiningDate: '2025-04-14', status: 'LEFT', leavingDate: '2026-12-01'});
  await line(15, 'No Date', {employeeId: 'CMLL30001', salaryScheme: 'HPC', skill: 'C', sources: [{fields: [['DOJ', '5/1/19'], ['DATE OF JOINING', '01-06-2019']]}]});
  await pool.query(`INSERT INTO hr_salary_head_entries(id,scope,site_id,site,category,scheme,effective_from,heads,remark,added_by)
    VALUES($1,'site',$2,'Majri OC','C','HPC','2026-10-01','{"BASIC":"1409"}','','t')`, [id(50), id(1)]);

  const closed = [];
  const service = createGratuity(pool, {today: () => '2026-12-23', closeMessages: async (_pool, input) => { closed.push(input); }});
  const refused = async (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });

  /* Who is eligible */
  const site = await service.gratuity(P('sitehr'), q(`view=site&site=${id(1)}`));
  const of = code => site.people.find(p => p.employeeId === code);
  assert.equal(site.people.length, 6);
  assert.deepEqual([of('CMLL6012').position, of('CMLL6012').service, of('CMLL6012').basic, of('CMLL6012').amount, of('CMLL6012').left], ['ELIGIBLE', '14 y 3 m 10 d', 36634, 295890, true]);
  assert.deepEqual([of('CMLL14110').joiningDate, of('CMLL14110').position, of('CMLL14110').basic, of('CMLL14110').amount], ['2019-02-18', 'ELIGIBLE', 35750, 165000]);
  assert.deepEqual([of('CMLL18165').position, of('CMLL18165').basic, of('CMLL18165').amount], ['CHECK', 0, 0]);
  assert.deepEqual([of('CMLL21379').position, of('CMLL21379').eligibleFrom], ['NOT_YET', '2030-04-14']);
  assert.deepEqual([of('CMLL30001').position, of('CMLL30001').joiningDate], ['NO_DATE', '']);
  assert.ok(of('CMLL30001').joiningWritten.includes('5/1/19'));
  assert.equal(site.people.some(p => p.nominated), false);
  await refused(service.gratuity(APPROVER('nobody'), q(`view=site&site=${id(1)}`)), /Payroll Management/, 403);
  await refused(service.gratuity(P('sitehr'), q('view=site&site=x')), /Choose a site/);

  /* One person: the Basic, the bank masked, the workbook's nominee offered */
  const one = await service.gratuity(P('sitehr'), q('view=person&employee=CMLL6012'));
  assert.deepEqual([one.person.basic, one.person.joiningDate, one.person.bank, one.nomination, one.claim], [36634, '2012-08-06', 'SBI · XXXX4471', null, null]);
  assert.match(one.person.basicNote, /₹1,409 a day × 26/);
  assert.deepEqual(one.offered.map(n => [n.name, n.share]), [['Sunita Meshram', 100]]);
  assert.equal(JSON.stringify(one).includes('30211234471'), false);

  /* Form F */
  const nominee = (name, share, relation = 'Wife') => ({name, relation, dob: '1984-03-11', address: 'Ward 4, Majri', share});
  await refused(service.gratuityAction(P('sitehr'), {action: 'nomination', employeeId: 'CMLL6012', nominees: [nominee('Sunita Meshram', 60), nominee('Aman Meshram', 30, 'Son')]}), /add up to 90%/);
  const saved = await service.gratuityAction(P('sitehr'), {action: 'nomination', employeeId: 'cmpl06012', nominees: [nominee('Sunita Meshram', 100)], witness1: 'Ramesh', witness2: 'Sunil'});
  assert.deepEqual([saved.saved, saved.employeeId, saved.nominees], [true, 'CMLL6012', 1]);
  const again = await service.gratuity(P('sitehr'), q('view=person&employee=CMLL6012'));
  assert.deepEqual([again.nomination.nominees[0].name, again.nomination.version, again.nomination.nominatedOn], ['Sunita Meshram', 1, '2026-12-23']);
  await refused(service.gratuityAction(P('sitehr'), {action: 'nomination', employeeId: 'CMLL6012', version: 0, nominees: [nominee('Sunita Meshram', 100)]}), /changed meanwhile/, 409);
  await service.gratuityAction(P('sitehr'), {action: 'nomination', employeeId: 'CMLL6012', version: 1, nominees: [nominee('Sunita Meshram', 70), nominee('Aman Meshram', 30, 'Son')]});
  assert.deepEqual([...await nominatedNumbers(pool)], ['6012']);
  assert.equal((await service.gratuity(P('sitehr'), q(`view=site&site=${id(1)}`))).people.find(p => p.employeeId === 'CMLL6012').nominated, true);

  /* A claim: Site HR → Office HR → RHR → Director */
  const claimOf = (extra = {}) => ({action: 'claim', employeeId: 'CMLL6012', lastDay: '2026-11-15', reason: 'Retirement / superannuation', breakDays: 0, basic: 36634, payee: 'The employee', ...extra});
  const raised = await service.gratuityAction(P('sitehr'), claimOf());
  assert.deepEqual([raised.status, raised.amount, raised.no, raised.waitingFor, raised.approvers], ['OFFICE_HR', 295890, 'GRT/26-27/0001', 'Office HR', ['officehr']]);
  await refused(service.gratuityAction(P('sitehr'), claimOf()), /already has gratuity claim GRT\/26-27\/0001/, 409);
  const asked = (await pool.query("SELECT actor,message,markup FROM hr_telegram_outbox WHERE event_key LIKE $1", [`gratuity:${raised.id}:ask:OFFICE_HR:%`])).rows;
  assert.deepEqual(asked.map(r => r.actor), ['officehr']);
  assert.match(asked[0].message, /OFFICE HR APPROVAL[\s\S]*Prakash Meshram \(CMLL6012\) · Majri OC[\s\S]*Gratuity ₹2,95,890/);
  assert.equal(asked[0].markup.inline_keyboard[0][0].callback_data, `gr:a:${raised.id}:O:1`);
  await refused(service.gratuityAction(APPROVER('viratsingh'), {action: 'approve', id: raised.id}), /waiting for Office HR/, 403);
  await refused(service.gratuityAction(APPROVER('officehr'), {action: 'approve', id: raised.id, release: 100}), /Only a Director/, 403);
  assert.equal((await service.gratuityAction(APPROVER('officehr'), {action: 'approve', id: raised.id})).status, 'RHR');
  // An approver without Payroll Management reads the claims waiting for them.
  const waiting = await service.gratuity(APPROVER('viratsingh'), q(''));
  assert.deepEqual([waiting.approverOnly, waiting.claims.length, waiting.claims[0].canDecide, waiting.claims[0].statusText], [true, 1, true, 'Waiting for RHR']);
  await refused(service.gratuity(APPROVER('nobody'), q('')), /Payroll Management/, 403);
  await refused(service.gratuityAction(APPROVER('viratsingh'), {action: 'reject', id: raised.id, remark: 'no'}), /why it is rejected/);
  assert.equal((await service.gratuityAction(APPROVER('viratsingh'), {action: 'approve', id: raised.id})).status, 'DIRECTOR');
  const final = await service.gratuityAction(APPROVER('mohitchadda'), {action: 'approve', id: raised.id});
  assert.deepEqual([final.status, final.amount], ['APPROVED', 295890]);
  await refused(service.gratuityAction(APPROVER('manishchadda'), {action: 'approve', id: raised.id}), /approved, to be paid/, 409);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(closed.length, 3);
  assert.match(closed[2].note, /Approved by mohitchadda \(Director\)[\s\S]*Final: ₹2,95,890 to be paid/);

  /* Full & final settlement pays the approved claim, once */
  const forSettlement = await readSettlementGratuity(pool, 'CMPL6012');
  assert.deepEqual([forSettlement.status, forSettlement.amount, forSettlement.no], ['APPROVED', 295890, 'GRT/26-27/0001']);
  assert.equal(settlementGratuity(forSettlement, 0), 295890);
  await recordSettlementGratuity(pool, forSettlement, '2026-11', 'payroll', '2026-12-23');
  const paid = await readSettlementGratuity(pool, 'CMLL6012');
  assert.equal(paid.status, 'PAID');
  assert.throws(() => settlementGratuity(paid, 100), /already paid/);
  assert.equal(await readSettlementGratuity(pool, 'CMLL99999'), null);
  const claimList = await service.gratuity(P('sitehr'), q(''));
  assert.deepEqual([claimList.claims[0].status, claimList.claims[0].paidOn, claimList.claims[0].paidRef, claimList.sites.length > 0], ['PAID', '2026-12-23', 'Full & final settlement of 2026-11', true]);
  assert.equal(claimList.claims[0].approval.trail.length, 4);

  /* Misconduct: forfeited; raised by Office HR it starts at the RHR; the Director releases a part with a reason */
  const forfeit = await service.gratuityAction(P('officehr'), claimOf({employeeId: 'CMLL7733', lastDay: '2026-11-20', reason: 'Termination for misconduct', basic: 35750}));
  assert.deepEqual([forfeit.status, forfeit.amount, forfeit.worked, forfeit.forfeited], ['RHR', 0, 144375, true]);
  await service.gratuityAction(APPROVER('viratsingh'), {action: 'approve', id: forfeit.id});
  await refused(service.gratuityAction(APPROVER('mohitchadda'), {action: 'approve', id: forfeit.id, release: 200000}), /Release: from ₹0/);
  await refused(service.gratuityAction(APPROVER('mohitchadda'), {action: 'approve', id: forfeit.id, release: 50000}), /why the forfeited gratuity is released/);
  const released = await service.gratuityAction(APPROVER('mohitchadda'), {action: 'approve', id: forfeit.id, release: 50000, remark: 'Seven years of clean service before this'});
  assert.deepEqual([released.status, released.amount], ['APPROVED', 50000]);
  await refused(service.gratuityAction(P('sitehr'), {action: 'paid', id: forfeit.id, paidOn: '2026-12-24', ref: 'UTR1'}), /today or earlier/);
  await refused(service.gratuityAction(P('sitehr'), {action: 'paid', id: forfeit.id, paidOn: '2026-12-23', ref: ''}), /UTR/);
  assert.deepEqual(await service.gratuityAction(P('sitehr'), {action: 'paid', id: forfeit.id, paidOn: '2026-12-23', ref: 'UTR889912'}), {paid: true, no: 'GRT/26-27/0002', amount: 50000});
  await refused(service.gratuityAction(P('sitehr'), {action: 'cancel', id: forfeit.id, reason: 'Wrong entry'}), /is not cancelled/, 409);

  /* To check (4 years 240 days+): a Basic nobody could work out is typed with a reason; decided on Telegram */
  await refused(service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL18165', lastDay: '2026-12-20', reason: 'Resignation', basic: 37518})), /where the figure comes from/);
  const check = await service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL18165', lastDay: '2026-12-20', reason: 'Resignation', basic: 37518, basicReason: 'BASIC 1,443 a day x 26'}));
  assert.deepEqual([check.status, check.toCheck, check.amount], ['OFFICE_HR', true, 108225]);
  assert.match((await service.gratuityTap('sitehr', `gr:a:${check.id}:O:1`)).text, /You are not listed at that step/);
  assert.match((await service.gratuityTap('officehr', `gr:r:${check.id}:O:1`)).text, /Reject the Gratuity ₹1,08,225 of Santosh Uike\?/);
  assert.match((await service.gratuityTap('officehr', `gr:b:${check.id}:O:1`)).text, /Not rejected/);
  assert.match((await service.gratuityTap('officehr', `gr:a:${check.id}:O:1`)).text, /approved\. Sent to RHR/);
  assert.match((await service.gratuityTap('officehr', `gr:a:${check.id}:O:1`)).text, /Already decided: Approved by officehr/);
  assert.match((await service.gratuityTap('viratsingh', 'gr:x')).text, /Unknown action/);

  /* The 20-day reminder goes once to the RHR */
  // A fixed date, 25 days before this scenario's own today (2026-12-23): counted from the real clock it failed from 29 Dec 2026.
  await pool.query("UPDATE hr_gratuity_claims SET sent_at='2026-11-28T06:00:00Z' WHERE id=$1", [check.id]);
  assert.equal((await service.gratuity(P('sitehr'), q(''))).claims.find(c => c.id === check.id).late, true);
  assert.equal((await service.gratuityReminders()).told, 1);
  assert.equal((await service.gratuityReminders()).told, 0);
  const late = (await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key LIKE $1", [`gratuity:${check.id}:LATE:%`])).rows;
  assert.deepEqual(late.map(r => r.actor), ['viratsingh']);
  assert.match(late[0].message, /OLDER THAN 20 DAYS/);
  assert.match((await service.gratuityTap('viratsingh', `gr:R:${check.id}:R:2`)).text, /rejected/);
  // A rejected claim does not stop a new one.
  assert.equal((await service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL18165', lastDay: '2026-12-20', reason: 'Resignation', basic: 37518, basicReason: 'BASIC 1,443 a day x 26'}))).no, 'GRT/26-27/0004');

  /* Refused, and a draft */
  await refused(service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL21379', lastDay: '2026-12-01', basic: 36634})), /Not eligible: 1 y 7 m 18 d[\s\S]*Eligible from 14-04-2030/, 409);
  await refused(service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL30001', basic: 36634})), /date of joining of No Date is not on record/, 409);
  await refused(service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL14110', lastDay: '2026-12-23', reason: 'Resignation', basic: 35750})), /still ACTIVE in Employee Master/, 409);
  const draft = await service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL14110', lastDay: '2026-12-23', reason: 'Resignation', basic: 35750, send: false}));
  assert.deepEqual([draft.status, draft.amount], ['DRAFT', 165000]);
  const redraft = await service.gratuityAction(P('sitehr'), claimOf({employeeId: 'CMLL14110', lastDay: '2026-12-31', reason: 'Resignation', basic: 35750, send: false}));
  assert.deepEqual([redraft.id, redraft.no], [draft.id, draft.no]);
  await refused(service.gratuityAction(P('sitehr'), {action: 'send', id: draft.id}), /still ACTIVE/, 409);
  await refused(service.gratuityAction(P('sitehr'), {action: 'cancel', id: draft.id, reason: 'x'}), /why the claim is cancelled/);
  assert.equal((await service.gratuityAction(P('sitehr'), {action: 'cancel', id: draft.id, reason: 'He is staying on'})).cancelled, true);
  await refused(service.gratuityAction(P('sitehr'), {action: 'dance'}), /Unknown gratuity action/);
  await refused(service.gratuityAction(APPROVER('nobody'), claimOf()), /Payroll Management/, 403);

  const audit = (await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='gratuity' GROUP BY 1")).rows;
  const count = action => audit.find(a => a.action === action)?.n || 0;
  assert.deepEqual([count('NOMINATION'), count('ADD'), count('EDIT_DRAFT'), count('APPROVE'), count('REJECT'), count('PAID'), count('CANCEL')], [2, 5, 1, 6, 1, 2, 1]);
}

test('gratuity on PostgreSQL: eligibility, Form F, claim, Office HR → RHR → Director, settlement, forfeiture', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=gratuity_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS gratuity_test CASCADE;CREATE SCHEMA gratuity_test');
    await gratuityScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS gratuity_test CASCADE').catch(() => {});
    await pool.end();
  }
});

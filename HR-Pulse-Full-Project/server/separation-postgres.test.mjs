import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createSeparations} from './separation.mjs';
import {seedUserAccess} from './user-access.mjs';
import {keyOf} from './user-access-catalog.mjs';
import {separationMarks, separationApproved} from './separation-marks.mjs';

/* Employee Separation (owner, 30 Dec 2026) on a real PostgreSQL (CI's disposable service, never production): an Excel and a
   joined employee through the five steps, the exit date, the F&F with loan, gratuity and asset, inactive after it, return,
   cancel, POSH kept confidential, and what is refused. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HR = (actor, site) => ({actor, permissions: {hrDesktopAccess: ['Employee Master'], ...(site ? {site} : {})}});
const ON = actor => ({actor, permissions: {hrDesktopAccess: []}});
const q = text => new URLSearchParams(text);

/** Runs the whole flow on a pool (pg.Pool, or anything with query / connect). Exported for a local run on PGlite. */
export async function separationScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE hr_dat_otp_routes(site_id uuid,office_hr jsonb);
    CREATE TABLE hr_payroll_period(employee_id uuid NOT NULL,month text NOT NULL,inputs jsonb,slip jsonb,settlement jsonb,version integer);
    CREATE TABLE hr_asset_register(id uuid PRIMARY KEY,tag text NOT NULL,holder_number text,data jsonb NOT NULL DEFAULT '{}');
    CREATE TABLE hr_telegram_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_key text NOT NULL,actor text NOT NULL,message text NOT NULL,
     bot text NOT NULL,markup jsonb,files jsonb,UNIQUE(event_key,actor))`);
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8');
  await pool.query(changes.slice(changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number'), changes.indexOf('$fn$;', changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number')) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  await pool.query(attendance.slice(attendance.indexOf('CREATE TABLE IF NOT EXISTS hr_loans('), attendance.indexOf('CREATE TABLE IF NOT EXISTS hr_salary_hold_feed')));
  await pool.query(attendance.slice(attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_gratuity_claim_no')));

  for (const [n, code, name] of [[1, 'WCL-MAJRI', 'Majri OC'], [2, 'WCL-SASTI', 'Sasti OC']])
    await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites',$2,$3,'{}','ACTIVE','t','t')", [id(n), code, name]);
  const line = {siteHr: ['majri-hr'], pm: ['majri-pm'], officeHr: ['officehr'], rhr: ['viratsingh'], directors: ['mohitchadda', 'rahulchadda']};
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'transferFlows','WCL-MAJRI','x',$2,'ACTIVE','t','t')", [id(5), JSON.stringify(line)]);
  const person = (n, name, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,'WCL-MAJRI','Majri OC',$4,$5,'t')`,
    [id(n), 'k' + n, id(1), name, JSON.stringify({status: 'ACTIVE', ...data})]);
  await person(10, 'Ramesh Kumar', {employeeId: 'CMPL1001', designation: 'Dumper Operator', joiningDate: '15-05-2018', leavingDate: ''});
  await person(11, 'Asha Devi', {employeeId: 'CMLL1002', designation: 'Clerk'});
  await person(12, 'Gone Person', {employeeId: 'CMLL1003', status: 'LEFT'});
  // A joined employee: a joining form with no Excel line.
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employees','CMLL22501','Sunil Rao',$2,'ACTIVE','t','t')", [id(20), JSON.stringify({siteId: id(1), officeData: {'Joining Date *': '2026-06-01'}})]);
  await pool.query(`INSERT INTO hr_loans(id,employee_number,employee_id,loan_type,sanction_date,issue_date,amount,start_month,instalments,emi,first_part,added_by) VALUES($1,'1001','CMLL1001','Loan','2026-01-01','2026-01-01',5000,'2026-02',5,1000,1000,'t')`, [id(30)]);
  await pool.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,added_by) VALUES($1,$2,'2026-02',2000,'Payroll','t')`, [id(31), id(30)]);
  await pool.query("INSERT INTO hr_asset_register(id,tag,holder_number) VALUES($1,'LAP-7','1001')", [id(40)]);

  const closed = [];
  const service = createSeparations(pool, {today: () => '2026-12-30', closeMessages: async (_p, input) => { closed.push(input); }});
  const refused = (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });
  const outbox = async actor => (await pool.query('SELECT event_key,message,markup FROM hr_telegram_outbox WHERE actor=$1 ORDER BY id', [actor])).rows;
  const majri = HR('majri-hr', 'WCL-MAJRI'), junior = HR('majri-jr', 'WCL-MAJRI'), sasti = HR('sasti-hr', 'WCL-SASTI');
  const act = (profile, body) => service.separationAction(profile, body), one = async (profile, sep) => (await service.separations(profile, q('id=' + sep)));
  const form = {docType: 'Resignation', docDetail: 'Better job', separationDate: '2026-12-01', acceptanceDate: '2026-12-02', notice: '15', reason: 'Joined elsewhere'};
  const master = async n => (await pool.query('SELECT data,version FROM hr_employee_master_register WHERE id=$1', [id(n)])).rows[0];

  /* Lookup */
  assert.deepEqual((await service.separations(majri, q('find=ramesh'))).people.map(p => p.employeeId), ['CMLL1001']);
  assert.deepEqual((await service.separations(majri, q('find=22501'))).people.map(p => p.name), ['Sunil Rao']);
  assert.deepEqual((await service.separations(sasti, q('find=ramesh'))).people, []);
  const found = await service.separations(junior, q('employee=1001'));
  assert.equal(found.person.joiningDate, '2018-05-15'); assert.equal(found.steps.length, 5); assert.equal(found.open, null);
  await refused(service.separations(sasti, q('employee=1001')), /outside your sites/, 404);
  await refused(act(ON('majri-pm'), {action: 'save', employeeId: '1001', form}), /not assigned/, 403);
  await refused(act(majri, {action: 'save', employeeId: '1003', form}), /already LEFT/, 409);
  await refused(act(junior, {action: 'save', submit: true, employeeId: '1001', form: {...form, reason: ''}}), /Enter the reason/, 400);

  /* Draft, submit by a junior: the Site HR first, then every step; Telegram only to the next step */
  const draft = (await act(junior, {action: 'save', employeeId: '1001', form})).separation;
  assert.equal(draft.no, 'SEP/' + new Date().getUTCFullYear() + '/0001'); assert.equal(draft.expected, '2026-12-17'); assert.equal(draft.exitDate, '');
  await refused(act(majri, {action: 'save', employeeId: '1001', form}), /already has separation/, 409);
  const sent = (await act(junior, {action: 'save', submit: true, id: draft.id, version: draft.version, employeeId: '1001', form})).separation;
  assert.deepEqual([sent.waitingStep, sent.waitingWith], ['siteHr', ['majri-hr']]);
  assert.match((await outbox('majri-hr'))[0].message, /SITE HR APPROVAL[\s\S]*Last working day: 17-12-2026/);
  await refused(act(ON('majri-pm'), {action: 'decide', id: sent.id, decision: 'approve'}), /waiting for Site HR/, 403);
  await refused(act(majri, {action: 'decide', id: sent.id, decision: 'return', remark: ''}), /comment/, 400);
  const back = (await act(majri, {action: 'decide', id: sent.id, decision: 'return', remark: 'Correct the date'})).separation;
  assert.equal(back.status, 'RETURNED');
  await act(junior, {action: 'save', submit: true, id: sent.id, employeeId: '1001', form});
  await act(majri, {action: 'decide', id: sent.id, decision: 'approve'});
  const key = (await outbox('majri-pm')).at(-1);
  assert.equal(closed.at(-1).except, key.event_key, 'the next step keeps its buttons');
  // The approver without Employee Master sees only what is on the route.
  const mine = await service.separations(ON('majri-pm'), q(''));
  assert.deepEqual([mine.approverOnly, mine.separations.length, mine.separations[0].canDecide], [true, 1, true]);
  assert.equal((await service.separations(ON('stranger'), q(''))).separations.length, 0);
  await refused(one(ON('stranger'), sent.id), /No such/, 404);
  // The PM by Telegram; a second tap on the old message changes nothing.
  const tapData = key.markup.inline_keyboard[0][0].callback_data;
  assert.match((await service.separationTap('majri-pm', tapData)).text, /approved\. Sent to Office HR/);
  assert.match((await service.separationTap('majri-pm', tapData)).text, /Already decided: Approved by majri-pm/);
  // The line saved anew while it waits: the new Office HR decides, the old one no longer.
  await pool.query("UPDATE hr_records SET data=data||'{\"officeHr\":[\"officehr2\"]}' WHERE kind='transferFlows'");
  await refused(act(ON('officehr'), {action: 'decide', id: sent.id, decision: 'approve'}), /officehr2/, 403);
  await act(ON('officehr2'), {action: 'decide', id: sent.id, decision: 'approve'});
  await act(ON('viratsingh'), {action: 'decide', id: sent.id, decision: 'approve'});
  assert.equal((await master(10)).data.leavingDate, '');
  await refused(act(majri, {action: 'exit', done: true, id: sent.id, exit: {}}), /still in approval/, 409);
  const approved = (await act(ON('mohitchadda'), {action: 'decide', id: sent.id, decision: 'approve'})).separation;
  assert.deepEqual([approved.status, approved.exitDate], ['APPROVED', '2026-12-17']);
  // The exit date is on Employee Master; the employee is still ACTIVE until the F&F.
  assert.deepEqual([(await master(10)).data.leavingDate, (await master(10)).data.status], ['2026-12-17', 'ACTIVE']);
  assert.equal((await separationMarks(pool, ['1001'])).get('1001').words, 'Exit 17-12-2026 · F&F pending');
  assert.equal(await separationApproved(pool, '1001'), '2026-12-17');

  /* F&F: what is left is named; the loan, the gratuity claim and the asset are the registers' own */
  let view = await one(majri, sent.id);
  assert.deepEqual([view.facts.assets, view.facts.loanPending, view.canFill], [['LAP-7'], 3000, true]);
  assert.match(view.facts.gratuityDue, /raise the gratuity claim/);
  await pool.query(`INSERT INTO hr_gratuity_claims(id,employee_number,employee_id,joining_date,last_day,reason,basic,years,service,worked,amount,payee,status,added_by)
    VALUES($1,'1001','CMLL1001','2018-05-15','2026-12-17','Resignation',26000,9,'8 y 7 m',135000,135000,'Employee','DIRECTOR','t')`, [id(50)]);
  const exit = {dues: Object.fromEntries(['Store', 'Accounts', 'IT', 'Camp / Mess'].map(k => [k, {state: 'Cleared', by: 'x'}])), items: Object.fromEntries(['ID card', 'PPE', 'Mobile', 'SIM', 'Laptop'].map(k => [k, {state: 'Returned'}])),
    pay: {salary: '12000'}, cut: {loan: '3000'}, paidOn: '2026-12-29', paidRef: 'UTR1', interviewOn: '2026-12-16'};
  await refused(act(sasti, {action: 'exit', id: sent.id, exit}), /No such/, 404);
  await refused(act(majri, {action: 'exit', id: sent.id, exit: {...exit, pay: {salary: '-5'}}}), /in rupees/, 400);
  await act(majri, {action: 'exit', id: sent.id, exit});
  await refused(act(majri, {action: 'exit', done: true, id: sent.id, exit}), /LAP-7.*Gratuity claim .* is waiting/, 409);
  await pool.query("UPDATE hr_asset_register SET holder_number=NULL");
  await pool.query("UPDATE hr_gratuity_claims SET status='APPROVED'");
  const done = await act(majri, {action: 'exit', done: true, id: sent.id, exit});
  assert.equal(done.closed, true);
  assert.deepEqual(done.separation.settlement, {pay: 147000, cut: 3000, dues: 0, net: 144000, gratuity: 135000});
  const gone = await master(10);
  assert.deepEqual([gone.data.status, gone.data.leavingDate, gone.data.sourceOverrides.REASONFORLEAVING], ['LEFT', '2026-12-17', 'Resigned']);
  assert.equal((await pool.query("SELECT status||' '||paid_ref AS s FROM hr_gratuity_claims")).rows[0].s, `PAID Full & final settlement of ${draft.no}`);
  assert.deepEqual((await pool.query("SELECT amount::int AS a,source FROM hr_loan_recoveries WHERE id<>$1", [id(31)])).rows, [{a: 3000, source: 'Full & final settlement'}]);
  assert.equal((await separationMarks(pool, ['1001'])).get('1001').status, 'CLOSED');
  await refused(act(majri, {action: 'exit', id: sent.id, exit}), /cannot be changed/, 409);

  /* A joined employee: raised by the Site HR (that step is done), cancelled after approval, then done again */
  const joinedForm = {...form, acceptanceDate: '2026-12-10', notice: '0'};
  let s = (await act(majri, {action: 'save', submit: true, employeeId: '22501', form: joinedForm})).separation;
  assert.equal(s.waitingStep, 'pm');
  const all = async sep => { for (const who of ['majri-pm', 'officehr2', 'viratsingh', 'rahulchadda']) await act(ON(who), {action: 'decide', id: sep, decision: 'approve'}); };
  await all(s.id);
  const formOf = async () => (await pool.query('SELECT status,data FROM hr_records WHERE id=$1', [id(20)])).rows[0];
  assert.deepEqual([(await formOf()).status, (await formOf()).data.leavingDate], ['ACTIVE', '2026-12-10']);
  await refused(act(majri, {action: 'cancel', id: s.id, reason: 'Withdrawn by him'}), /Regional HR or a Director/, 403);
  await act(ON('viratsingh'), {action: 'cancel', id: s.id, reason: 'Withdrawn by him'});
  assert.equal((await formOf()).data.leavingDate, '');
  s = (await act(majri, {action: 'save', submit: true, employeeId: '22501', form: joinedForm})).separation;
  await all(s.id);
  await act(majri, {action: 'exit', done: true, id: s.id, exit: {...exit, cut: {}}});
  assert.deepEqual([(await formOf()).status, (await formOf()).data.leavingDate, (await formOf()).data.officeData['Reason for Exit'], (await formOf()).data.officeData['Joining Date *']], ['INACTIVE', '2026-12-10', 'Resigned', '2026-06-01']);

  /* POSH: another HR of the site sees neither the type nor the reason; nor do the audit and Telegram */
  const posh = (await act(junior, {action: 'save', submit: true, employeeId: '1002', form: {docType: 'POSH separation', docDetail: 'Terminated after the inquiry', separationDate: '2026-12-20', lastDay: '2026-12-20', reason: 'IC report 4'}})).separation;
  const other = HR('payroll', 'WCL-MAJRI'), seen = (await service.separations(other, q(''))).separations.find(x => x.id === posh.id);
  assert.deepEqual([seen.form.docType, seen.form.reason, seen.secret], ['Confidential', 'Confidential', true]);
  assert.equal((await one(ON('mohitchadda'), posh.id)).separation.form.reason, 'IC report 4');
  await act(majri, {action: 'decide', id: posh.id, decision: 'reject', remark: 'IC report missing'});
  const words = JSON.stringify([(await pool.query('SELECT detail FROM hr_audit')).rows, (await pool.query('SELECT message FROM hr_telegram_outbox')).rows]);
  assert.doesNotMatch(words, /POSH|IC report|inquiry/i);
  assert.equal((await master(11)).data.leavingDate, undefined);

  assert.equal((await service.separations(junior, q('view=route'))).sites[0].route.officeHr[0], 'officehr2');
  const d2 = (await act(junior, {action: 'save', employeeId: '1002', form})).separation;
  assert.equal((await act(junior, {action: 'cancel', id: d2.id})).deleted, true);
}

/** The one-time opening of the page to the roles already kept (user-access.mjs). */
export async function separationRolesScenario(pool) {
  await pool.query(`CREATE TABLE hr_schema_marks(name text PRIMARY KEY,done_at timestamptz NOT NULL DEFAULT now());CREATE TABLE IF NOT EXISTS hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(await readFile(new URL('./user-access-schema.sql', import.meta.url), 'utf8'));
  const key = keyOf('Employee Master', 'Employee Separation'), other = keyOf('Employee Master', 'Employee Transfer');
  const add = (name, access) => pool.query('INSERT INTO hr_user_access_roles(name,access) VALUES($1,$2)', [name, JSON.stringify(access)]);
  await add('Site HR', {[other]: {lv: 1}}); await add('Own role', {}); await add('Head', {[key]: {lv: 2, del: true, exp: true, imp: true}});
  await pool.query('UPDATE hr_user_access_settings SET seeded=true');
  await seedUserAccess(pool);
  const roles = async () => Object.fromEntries((await pool.query('SELECT name,access,version FROM hr_user_access_roles')).rows.map(r => [r.name, r]));
  let now = await roles();
  assert.deepEqual([now['Site HR'].access, now['Site HR'].version], [{[other]: {lv: 1}, [key]: {lv: 2, del: false, exp: true, imp: false}}, 2]);
  assert.equal(now['Own role'].access[key].lv, 2);
  assert.deepEqual([now.Head.access[key].del, now.Head.version], [true, 1], 'a role that already edits is not touched');
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE action='SET_ACCESS_ROLE'")).rows[0].n, 2);
  // A manager closes it for one role: the next start leaves that alone.
  await pool.query("UPDATE hr_user_access_roles SET access=access||jsonb_build_object($1::text,'{\"lv\":0}'::jsonb) WHERE name='Own role'", [key]);
  await seedUserAccess(pool);
  now = await roles();
  assert.equal(now['Own role'].access[key].lv, 0);
}

test('employee separation on PostgreSQL: approvals, exit date, F&F, inactive', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=separation_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS separation_test CASCADE;CREATE SCHEMA separation_test');
    await separationScenario(pool);
    await separationRolesScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS separation_test CASCADE').catch(() => {});
    await pool.end();
  }
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createProbation} from './probation.mjs';
import {HR_STATUS} from './probation-rules.mjs';

/* Probation Evaluation (owner, 23 Dec 2026) on a real PostgreSQL (CI's disposable service, never production): the
   Employee Master lookup, a draft, a submit, the HOD and HR on the same form, closing, the next evaluation after an
   extension, and what is refused. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HR = (actor, site) => ({actor, permissions: {hrDesktopAccess: ['Employee Master'], ...(site ? {site} : {})}});
const q = text => new URLSearchParams(text);

/** Runs the whole flow on a pool (pg.Pool, or anything with query / connect). Exported for a local run on PGlite. */
export async function probationScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now())`);
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8');
  await pool.query(changes.slice(changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number'), changes.indexOf('$fn$;', changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number')) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  await pool.query(attendance.slice(attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_probation_form_no')));

  for (const [n, code, name] of [[1, 'WCL-MAJRI', 'Majri OC'], [2, 'WCL-SASTI', 'Sasti OC']])
    await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites',$2,$3,'{}','ACTIVE','t','t')", [id(n), code, name]);
  const line = (n, site, name, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,'t')`, [id(n), 'k' + n, id(site), site === 1 ? 'WCL-MAJRI' : 'WCL-SASTI', site === 1 ? 'Majri OC' : 'Sasti OC', name, JSON.stringify({status: 'ACTIVE', ...data})]);
  await line(10, 1, 'Ramesh Kumar', {employeeId: 'CMPL1001', designation: 'Dumper Operator', department: 'Operations', joiningDate: '2026-05-25', reportingTo: 'S. K. Mishra'});
  await line(11, 1, 'S. K. Mishra', {employeeId: 'CMLL201', designation: 'Site Supervisor'});
  await line(12, 2, 'P. Nayak', {employeeId: 'CMLL102', designation: 'Head – Logistics'});
  await line(13, 1, 'Gone Person', {employeeId: 'CMLL1005', status: 'LEFT'});
  await line(14, 1, 'No Date', {employeeId: 'CMLL1006', designation: 'Helper'});
  await line(15, 1, 'Twice', {employeeId: 'CMLL1007'});
  await line(16, 1, 'Twice Again', {employeeId: 'CMLL1007'});

  const service = createProbation(pool, {today: () => '2026-12-23'});
  const refused = async (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });
  const majri = HR('majri-hr', 'WCL-MAJRI'), sasti = HR('sasti-hr', 'WCL-SASTI'), head = HR('ho-hr');
  const save = (profile, input) => service.probationAction(profile, {action: 'save', ...input});

  /* Lookup: the employee at the login's sites; an approver anywhere, name and designation only */
  const found = await service.probation(majri, q('find=cmll1001&kind=employee'));
  assert.deepEqual(found.person, {employeeId: 'CMLL1001', name: 'Ramesh Kumar', site: 'Majri OC', department: 'Operations', designation: 'Dumper Operator', status: 'ACTIVE', left: false,
    joiningDate: '2026-05-25', reportingTo: 'S. K. Mishra'});
  assert.deepEqual([found.extensions, found.open], [[], null]);
  await refused(service.probation(sasti, q('find=CMLL1001&kind=employee')), /not in Employee Master, or is outside your sites/, 404);
  await refused(service.probation(majri, q('find=CMLL1007&kind=employee')), /more than one line/, 409);
  assert.deepEqual((await service.probation(majri, q('find=CMLL102&kind=hod'))).person, {employeeId: 'CMLL102', name: 'P. Nayak', designation: 'Head – Logistics'});
  assert.equal((await service.probation(majri, q('find=CMLL999&kind=hr'))).found, false);
  assert.match((await service.probation(majri, q('find=CMLL1007&kind=hr'))).reason, /different names/);

  /* Draft: not checked; Employee Master's details win over what was typed */
  const draft = (await save(majri, {submit: false, fields: {employeeId: 'cmpl1001', employeeName: 'Typed Wrong', location: 'Elsewhere', dateOfJoining: '2020-01-01', progressInWork: '4', junk: 'x'}})).evaluation;
  assert.deepEqual([draft.no, draft.status, draft.name, draft.site, draft.total, draft.finalStatus, draft.version], ['PE/26-27/0001', 'DRAFT', 'Ramesh Kumar', 'Majri OC', 4, 'Draft', 1]);
  assert.deepEqual([draft.fields.employeeName, draft.fields.location, draft.fields.dateOfJoining, draft.fields.employeeId, 'junk' in draft.fields], ['Ramesh Kumar', 'Majri OC', '2026-05-25', 'CMLL1001', false]);
  assert.equal((await service.probation(majri, q('find=CMLL1001&kind=employee'))).open.no, 'PE/26-27/0001');
  await refused(save(majri, {submit: false, fields: {employeeId: 'CMLL1001'}}), /already in progress \(PE\/26-27\/0001\)/, 409);
  await refused(save(majri, {submit: false, fields: {employeeId: 'CMLL1005'}}), /is LEFT in Employee Master/, 409);
  await refused(save(sasti, {id: draft.id, version: 1, submit: false, fields: {employeeId: 'CMLL1001'}}), /not in Employee Master, or is outside your sites/, 404);

  /* Submit: every rule holds; the server works out the score, the dates and the stage */
  const fields = {...draft.fields, probationMonths: '6', appraiserEmpId: 'CMLL201', appraiserName: 'S. K. Mishra', extendedEarlier: 'No', disciplinary: 'None', training: 'Completed',
    progressInWork: '3', abilityToLearn: '3', initiativeDisplayed: '2', communicationSkill: '2', behaviourConduct: '3', punctualityRegularity: '2',
    remarks: 'Needs more time on the dumper.', recommendation: 'Extend', extensionPeriod: '3'};
  await refused(save(majri, {id: draft.id, version: 1, submit: true, fields}), /Select the reason for extension\./);
  fields.extensionReason = 'Needs more time to assess';
  await refused(save(majri, {id: draft.id, version: 7, submit: true, fields}), /changed by someone else/, 409);
  const open = (await save(majri, {id: draft.id, version: 1, submit: true, fields})).evaluation;
  assert.deepEqual([open.status, open.total, open.recommendation, open.finalDecision, open.finalStatus, open.dueDate, open.submittedBy, open.version],
    ['OPEN', 15, 'Extend', '', 'Pending HOD approval', '2026-11-24', 'majri-hr', 2]);
  await refused(save(majri, {id: open.id, version: 2, submit: false, fields}), /already submitted/, 409);
  await refused(save(majri, {id: open.id, version: 2, submit: true, fields: {...fields, employeeId: 'CMLL1006'}}), /employee of a saved evaluation cannot be changed/, 409);
  await refused(service.probationAction(majri, {action: 'delete', id: open.id}), /Only a draft can be deleted/, 409);

  /* The HOD, then HR, on the same form; "Verified" closes it */
  const hod = {...fields, hodEmpId: 'CMLL102', hodName: 'P. Nayak', hodDecision: 'Approved', hodDate: '2026-12-23'};
  const ready = (await save(head, {id: open.id, version: 2, submit: true, fields: hod})).evaluation;
  assert.deepEqual([ready.status, ready.finalDecision, ready.finalStatus, ready.effectiveDate, ready.savedBy, ready.submittedBy], ['OPEN', 'Extend', 'Ready for HR', '2026-11-25', 'ho-hr', 'majri-hr']);
  await refused(save(head, {id: open.id, version: 3, submit: true, fields: {...hod, hrStatus: HR_STATUS[0]}}), /Enter the letter ref\. no\./);
  const closed = (await save(head, {id: open.id, version: 3, submit: true, fields: {...hod, hrStatus: HR_STATUS[0], letterRef: 'HR/EXT/014', hrName: 'M. Behera'}})).evaluation;
  assert.deepEqual([closed.status, closed.statusText, closed.version], ['CLOSED', 'Closed', 4]);
  await refused(save(head, {id: open.id, version: 4, submit: true, fields: hod}), /verified by HR and closed/, 409);

  /* The next evaluation of the same person knows of the extension */
  const again = await service.probation(majri, q('find=CMLL1001&kind=employee'));
  assert.deepEqual([again.extensions, again.open], [[{from: '2026-11-25', to: '2027-02-24'}], null]);
  const second = (await save(majri, {submit: false, fields: {employeeId: 'CMLL1001'}})).evaluation;
  assert.equal(second.no, 'PE/26-27/0002');
  // A person with no date of joining in Employee Master keeps the typed one.
  const typed = (await save(majri, {submit: false, fields: {employeeId: 'CMLL1006', dateOfJoining: '2026-07-01'}})).evaluation;
  assert.equal(typed.fields.dateOfJoining, '2026-07-01');

  /* The register: the login's sites; one evaluation with its boxes; a draft is deleted */
  assert.deepEqual((await service.probation(majri, q(''))).evaluations.map(e => e.no).sort(), ['PE/26-27/0001', 'PE/26-27/0002', 'PE/26-27/0003']);
  assert.deepEqual((await service.probation(sasti, q(''))).evaluations, []);
  assert.equal((await service.probation(head, q(''))).evaluations.length, 3);
  const one = (await service.probation(majri, q('id=' + open.id))).evaluation;
  assert.deepEqual([one.no, one.fields.letterRef, one.fields.hodName], ['PE/26-27/0001', 'HR/EXT/014', 'P. Nayak']);
  await refused(service.probation(sasti, q('id=' + open.id)), /No such probation evaluation/, 404);
  await refused(service.probationAction(sasti, {action: 'delete', id: second.id}), /No such probation evaluation/, 404);
  assert.deepEqual(await service.probationAction(majri, {action: 'delete', id: second.id}), {deleted: true, no: 'PE/26-27/0002'});
  await refused(service.probationAction(majri, {action: 'dance'}), /Unknown action/);

  const audit = (await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='probation' GROUP BY 1")).rows;
  const count = action => audit.find(a => a.action === action)?.n || 0;
  assert.deepEqual([count('SAVE_DRAFT'), count('SUBMIT'), count('UPDATE'), count('CLOSE'), count('DELETE_DRAFT')], [3, 1, 1, 1, 1]);
}

test('probation evaluation on PostgreSQL: lookup, draft, submit, HOD and HR on the same form, closing, the next one', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=probation_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS probation_test CASCADE;CREATE SCHEMA probation_test');
    await probationScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS probation_test CASCADE').catch(() => {});
    await pool.end();
  }
});

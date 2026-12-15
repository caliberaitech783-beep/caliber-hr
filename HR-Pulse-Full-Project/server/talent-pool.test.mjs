import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attendanceOf, buildPool, createTalentPool, maskAadhaar, maskMobile} from './talent-pool.mjs';

// Talent Pool and Fit Analyzer (owner, 15 Dec 2026: "Build it as shown").
const TODAY = '2026-12-15';
const MAJRI = '30000000-0000-4000-8000-000000000001', SASTI = '30000000-0000-4000-8000-000000000002';
const SITES = [{id: MAJRI, code: 'WCL-MAJRI', name: 'Majri OB'}, {id: SASTI, code: 'WCL-SASTI', name: 'Sasti OB'}];
const head = {actor: 'ho-hr', permissions: {hrDesktopAccess: ['Employee Master', 'Approval Management']}};
const majriHr = {actor: 'majri-hr', permissions: {hrDesktopAccess: ['Employee Master'], site: 'WCL-MAJRI'}};
const trial = (id, fields, extra = {}) => ({id: `10000000-0000-4000-8000-00000000000${id}`, code: `TF/2026-27/00${id}`, name: fields['Name of candidate'], status: 'ACTIVE',
  updated_at: new Date('2026-12-01T06:00:00Z'), data: {site: 'Majri OB', siteId: MAJRI, stage: 'PART1', fields}, ...extra});
const employee = (id, extra) => ({id: `20000000-0000-4000-8000-00000000000${id}`, siteId: MAJRI, site: 'Majri OB', code: 'CMLL' + id, number: String(id), name: 'Emp ' + id,
  gone: false, department: 'Driver', designation: 'Tipper Driver', category: '', joined: '2020-01-01', left: '', bank: true, mobile: '9876543210',
  aadhaar: '', pan: '', dlNo: '', dlTill: '', medTill: '', dob: '1990-01-01', exit: '', ...extra});

test('Aadhaar and mobile never leave the server in full', () => {
  assert.equal(maskAadhaar('1234 5678 9012'), 'XXXX XXXX 9012');
  assert.equal(maskAadhaar('123'), '');
  assert.equal(maskMobile('+91 98765 43210'), '98•••••210');
});

test('attendance of earlier service needs 20 locked days, half days count half', () => {
  assert.equal(attendanceOf({counted: 19, full_days: 19, half_days: 0}), null);
  assert.deepEqual(attendanceOf({counted: 100, full_days: 80, half_days: 10}), {pct: 85, days: 100});
});

test('the pool: trials not joined, ex-employees, walk-ins; nobody working now; one Aadhaar one line', () => {
  const lines = buildPool({
    sites: SITES,
    trials: [
      trial(1, {'Name of candidate': 'Ravi', 'Aadhaar no.': '111122223333', 'Vehicle / equipment for trial': 'Dumper/Tipper', Result: 'PASS', 'DL class details': 'HMV', 'Total experience (years)': '6', 'Mobile no.': '9000000001'}, {data: {site: 'Majri OB', siteId: MAJRI, stage: 'APPROVAL', pendingRole: 'rhr', fields: {'Name of candidate': 'Ravi', 'Aadhaar no.': '111122223333', 'Vehicle / equipment for trial': 'Dumper/Tipper', Result: 'PASS', 'DL class details': 'HMV', 'Total experience (years)': '6'}}}),
      trial(2, {'Name of candidate': 'Joined One', 'Aadhaar no.': '222233334444'}),
      trial(3, {'Name of candidate': 'Works Now', 'Aadhaar no.': '333344445555'}),
      trial(4, {'Name of candidate': 'Old Driver', 'Aadhaar no.': '444455556666', Result: 'FAIL', 'Vehicle / equipment for trial': 'Excavator', 'Re-trial allowed after (date)': '10/01/2027'}),
      trial(5, {'Name of candidate': 'Refused', 'Aadhaar no.': '555566667777'}, {status: 'REJECTED', data: {site: 'Sasti OB', stage: 'REJECTED', lastDecision: {reviewer: 'director'}, history: [{role: 'director', decision: 'reject'}], fields: {'Name of candidate': 'Refused', 'Aadhaar no.': '555566667777'}}}),
    ],
    joinedTrials: ['TF/2026-27/002'],
    people: [employee(7, {aadhaar: '333344445555'}), employee(8, {gone: true, left: '2025-03-01', aadhaar: '444455556666', exit: 'Resigned'})],
    poolRows: [{id: '40000000-0000-4000-8000-000000000001', aadhaar: '555566667777', name: 'Refused again', mobile: '9000000005', source: 'walkin', site: 'Sasti OB', site_id: SASTI, jobs: [], licence_classes: [], docs: {}, added_at: new Date('2026-12-10T05:00:00Z')}],
  });
  const byName = Object.fromEntries(lines.map(line => [line.name, line]));
  assert.deepEqual(Object.keys(byName).sort(), ['Emp 8', 'Ravi', 'Refused', 'Refused again']);
  assert.equal(byName.Ravi.source, 'trial');
  assert.deepEqual(byName.Ravi.jobs, ['Dumper / Tipper']);
  assert.deepEqual(byName.Ravi.licence.classes, ['HMV']);
  assert.equal(byName.Ravi.years, 6);
  assert.equal(byName.Ravi.trial.stage, 'With Regional HR');
  assert.equal(byName.Ravi.aadhaar, 'XXXX XXXX 3333');
  assert.equal(byName['Emp 8'].source, 'ex', 'the ex-employee carries the failed trial of the same Aadhaar');
  assert.equal(byName['Emp 8'].trial.result, 'FAIL');
  assert.equal(byName['Emp 8'].retrialFrom, '2027-01-10');
  assert.equal(byName['Emp 8'].service.reason, 'Resigned');
  assert.equal(byName.Refused.directorRejected, true);
  assert.equal(byName.Refused.siteId, SASTI, 'the site is found by its name');
  assert.equal(byName['Refused again'].directorRejected, true, 'a Director rejection follows the Aadhaar into the pool');
});

function database({poolRows = [], rules = null, trialAadhaar = null} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes("kind='sites' AND (lower(code)")) return {rows: SITES.filter(s => params[0].includes(s.code.toLowerCase())).map(s => ({id: s.id}))};
    if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows: SITES};
    if (sql.includes("kind='trialForms'") && sql.includes('LIMIT 1')) return {rows: trialAadhaar ? [{code: 'TF/2026-27/009'}] : []};
    if (sql.includes("kind='trialForms'") || sql.includes("kind='trialJoinings'")) return {rows: []};
    if (sql.includes('FROM hr_talent_people WHERE aadhaar')) return {rows: []};
    if (sql.includes('FROM hr_talent_people')) return {rows: poolRows};
    if (sql.includes('FROM hr_talent_rules')) return {rows: rules ? [rules] : []};
    if (sql.includes("nextval('hr_talent_opening_no')")) return {rows: [{n: 7}]};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const writes = statements => statements.filter(({sql}) => /^\s*(INSERT|UPDATE)/i.test(sql));
const service = (pool, people = []) => createTalentPool(pool, {today: () => TODAY, readPeople: async () => ({sites: SITES, people, byId: new Map()})});
const walkin = (extra = {}) => ({action: 'add', source: 'walkin', name: 'Sunil Yadav', aadhaar: '9999 8888 7777', mobile: '9123456780', siteId: MAJRI, jobs: ['Excavator'], post: 'Operator', years: '4', ...extra});

test('a PM or a login without Employee Management cannot open the pool', async () => {
  const {pool} = database();
  await assert.rejects(service(pool).talentPool({actor: 'pm', assignedRole: 'Project Manager', permissions: {hrDesktopAccess: ['Employee Master']}}, new URLSearchParams()), {status: 403});
  await assert.rejects(service(pool).talentPool({actor: 'x', permissions: {hrDesktopAccess: ['Payroll Management']}}, new URLSearchParams()), {status: 403});
});

test('a site login sees only its own sites, and nobody gets the full Aadhaar', async () => {
  const rows = [
    {id: '40000000-0000-4000-8000-000000000001', aadhaar: '123412341234', name: 'At Majri', mobile: '9000000001', source: 'walkin', site: 'Majri OB', site_id: MAJRI, jobs: [], licence_classes: [], near_sites: ['Majri OB'], docs: {}, added_at: new Date('2026-12-10T05:00:00Z')},
    {id: '40000000-0000-4000-8000-000000000002', aadhaar: '567856785678', name: 'At Sasti', mobile: '9000000002', source: 'referral', referred_by: 'CMLL12', site: 'Sasti OB', site_id: SASTI, jobs: [], licence_classes: [], near_sites: [], docs: {}, added_at: new Date('2026-12-10T05:00:00Z')},
  ];
  const {pool} = database({poolRows: rows});
  const result = await service(pool).talentPool(majriHr, new URLSearchParams());
  assert.deepEqual(result.people.map(p => p.name), ['At Majri']);
  assert.equal(result.canEditRules, false);
  assert.deepEqual(result.sites.map(s => s.name), ['Majri OB']);
  const text = JSON.stringify(result);
  assert.ok(!text.includes('123412341234') && !text.includes('9000000001'), 'no full Aadhaar or mobile in the answer');
  assert.equal(result.people[0].aadhaar, 'XXXX XXXX 1234');
});

test('a walk-in is checked, kept once per Aadhaar and audited', async () => {
  const refused = async (input, pattern, people = []) => { const {pool} = database(); await assert.rejects(service(pool, people).talentPoolAction(majriHr, walkin(input)), pattern); };
  await refused({aadhaar: '1234'}, /12-digit Aadhaar/);
  await refused({mobile: '12345'}, /10-digit mobile/);
  await refused({siteId: SASTI}, /site of yours/);
  await refused({source: 'referral', referredBy: 'someone'}, /Employee ID of the employee who referred/);
  await refused({jobs: ['Helicopter']}, /Jobs: choose/);
  await refused({}, /is Emp 3 \(CMLL3, Majri OB\) in Employee Master/, [employee(3, {aadhaar: '999988887777'})]);
  { const {pool} = database({trialAadhaar: true}); await assert.rejects(service(pool).talentPoolAction(majriHr, walkin()), /trial candidate TF\/2026-27\/009/); }
  const {pool, statements} = database();
  const result = await service(pool).talentPoolAction(majriHr, walkin());
  assert.equal(result.added, true);
  const [insert, audit] = writes(statements);
  assert.match(insert.sql, /INSERT INTO hr_talent_people/);
  assert.equal(insert.params[1], '999988887777');
  assert.deepEqual(insert.params[6], ['Majri OB'], 'local to the site added at, when not given');
  assert.match(audit.sql, /INSERT INTO hr_audit/);
  assert.equal(audit.params[1], 'ADD');
  assert.equal(audit.params[3].aadhaar, 'XXXX XXXX 7777', 'the audit keeps the masked Aadhaar');
});

test('an opening gets a number and is audited', async () => {
  const {pool, statements} = database();
  const result = await service(pool).talentPoolAction(majriHr, {action: 'opening', siteId: MAJRI, job: 'Dumper / Tipper', minYears: 3, posts: 4, salaryType: 'HPC'});
  assert.equal(result.code, 'OP/26-27/0007');
  assert.equal(writes(statements)[0].params[6], 'HMV', 'the job\'s licence by default');
  const bad = database();
  await assert.rejects(service(bad.pool).talentPoolAction(majriHr, {action: 'opening', siteId: MAJRI, job: 'Dumper / Tipper', minYears: 3, posts: 0}), /Posts/);
});

test('only a head office login saves the weights, with the version and an audit line', async () => {
  const weights = {licence: 30, exp: 30, trial: 10, service: 10, local: 10, docs: 10};
  const site = database();
  await assert.rejects(service(site.pool).talentPoolAction(majriHr, {action: 'weights', weights, version: 0}), {status: 403});
  const stale = database({rules: {weights, version: 3}});
  await assert.rejects(service(stale.pool).talentPoolAction(head, {action: 'weights', weights, version: 2}), {status: 409});
  const {pool, statements} = database({rules: {weights, version: 3}});
  const result = await service(pool).talentPoolAction(head, {action: 'weights', weights: {...weights, docs: 20}, version: 3});
  assert.equal(result.version, 4);
  assert.equal(writes(statements).at(-1).params[1], 'SET_WEIGHTS');
});

test('not suitable needs a reason; removing and closing need a reason', async () => {
  const {pool} = database();
  await assert.rejects(service(pool).talentPoolAction(majriHr, {action: 'notSuitable', key: 'pool:40000000-0000-4000-8000-000000000001', reason: 'no'}), /why this person is not suitable/);
  await assert.rejects(service(pool).talentPoolAction(majriHr, {action: 'remove', id: '40000000-0000-4000-8000-000000000001', reason: ''}), /reason/);
  await assert.rejects(service(pool).talentPoolAction(majriHr, {action: 'shortlist', key: 'bad key'}), /Choose the person/);
});

test('the tables are never in the start-up purge and the route is wired', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  const purge = schema.slice(schema.indexOf('TRUNCATE TABLE'), schema.indexOf(';', schema.indexOf('TRUNCATE TABLE')));
  for (const table of ['hr_talent_people', 'hr_talent_openings', 'hr_talent_marks', 'hr_talent_rules']) {
    assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS ' + table), table);
    assert.ok(!purge.includes(table), table + ' must not be purged');
  }
  const app = readFileSync(new URL('./app.mjs', import.meta.url), 'utf8');
  assert.match(app, /talentPool=path==='\/api\/talent-pool'/);
  assert.match(app, /!talentPool&&/);
});

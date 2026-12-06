import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseFormula, readValue, evaluateHeads, cleanHead, cleanHeadValues, checkComplete, personHeads, entryNo, headCode} from './salary-head-rules.mjs';
import {createSalaryHeads, checkDates, personSkill} from './salary-heads.mjs';
import {attachSalaryHeads} from './mis-salary-details.mjs';

const SITE = '30000000-0000-4000-8000-000000000001', OTHER = '30000000-0000-4000-8000-000000000002';
const HEADS = [
  {code: 'BASIC', name: 'Basic', type: 'Earning', per: 'day', order: 1, active: true},
  {code: 'GOVBASIC', name: 'Govt Basic', type: 'Earning', per: 'day', order: 2, active: true},
  {code: 'FOODALLOWANCE', name: 'Food Allowance', type: 'Earning', per: 'day', order: 3, active: true},
  {code: 'HRA', name: 'HRA', type: 'Earning', per: 'month', order: 4, active: false},
];
const TODAY = '2026-12-02';
const head = {actor: 'ho-admin', permissions: {hrDesktopAccess: ['Master Configuration']}};
const siteLogin = {actor: 'site-hr', permissions: {hrDesktopAccess: ['Master Configuration'], site: 'Dudhichua East OB'}};

test('formulas: words, numbers, + - * / ( ) and ROUND / MIN / MAX only', () => {
  assert.deepEqual(evaluateHeads({BASIC: '1409', GOVBASIC: 'BASIC', HRA: 'ROUND(BASIC * 5 / 100)', CAP: 'MIN(BASIC, 1000) + MAX(2, -3)'}).values,
    {BASIC: 1409, GOVBASIC: 1409, HRA: 70, CAP: 1002});
  assert.equal(evaluateHeads({A: '10', B: '(A + 2) * -3'}).values.B, -36);
  assert.equal(evaluateHeads({A: '10', B: '=a/4'}).values.B, 2.5);
  assert.throws(() => parseFormula('BASIC +'), /ends too early/);
  assert.throws(() => parseFormula('(BASIC'), /not closed/);
  assert.throws(() => parseFormula('EXEC(1)'), /not a formula function/);
  assert.throws(() => parseFormula('BASIC; 1'), /cannot be read/);
  assert.throws(() => readValue('process.exit()', 'X'), /cannot be read|out of place/);
  const {errors} = evaluateHeads({A: 'B + 1', B: 'A + 1', C: 'MISSING', D: '1/0', E: '5'});
  assert.match(errors.A, /uses itself/);
  assert.match(errors.C, /MISSING has no value/);
  assert.match(errors.D, /divides by zero/);
  assert.equal(errors.E, undefined);
});

test('heads: code as Word for Formula, checked', () => {
  assert.equal(headCode('Food allowance'), 'FOODALLOWANCE');
  assert.equal(headCode('round'), '');
  assert.deepEqual(cleanHead({code: 'hra', name: ' House  Rent ', type: 'Earning', per: 'month'}), {code: 'HRA', name: 'House Rent', type: 'Earning', per: 'month', remark: ''});
  assert.throws(() => cleanHead({code: '1A', name: 'X1', type: 'Earning', per: 'day'}), /Word for Formula/);
  assert.throws(() => cleanHead({code: 'HRA', name: 'HRA', type: 'Bonus', per: 'day'}), /Earning, Deduction or Reference/);
});

test('values: only heads of the master, switched on, at least one, formulas complete', () => {
  assert.deepEqual(cleanHeadValues({BASIC: '1,409', GOVBASIC: 'basic', FOODALLOWANCE: ''}, HEADS), {BASIC: '1409', GOVBASIC: 'BASIC'});
  assert.throws(() => cleanHeadValues({PF: '12'}, HEADS), /not on the Salary Head Master/);
  assert.throws(() => cleanHeadValues({HRA: '12'}, HEADS), /switched off/);
  assert.throws(() => cleanHeadValues({BASIC: ''}, HEADS), /at least one head/);
  assert.throws(() => cleanHeadValues({BASIC: '123456789'}, HEADS), /at most|cannot be read|out of place/);
  assert.throws(() => checkComplete({GOVBASIC: 'BASIC'}), /GOVBASIC: BASIC has no value/);
});

test('dates: effective within 400 days back and 180 ahead, arrear from the effective date to today', () => {
  assert.deepEqual(checkDates({effectiveFrom: '2026-10-01', arrearFrom: '2026-10-01'}, TODAY), {effectiveFrom: '2026-10-01', arrearFrom: '2026-10-01', remark: ''});
  assert.throws(() => checkDates({effectiveFrom: '2025-10-01'}, TODAY), /400 days back/);
  assert.throws(() => checkDates({effectiveFrom: '2027-07-01'}, TODAY), /180 days ahead/);
  assert.throws(() => checkDates({effectiveFrom: '2026-10-01', arrearFrom: '2026-09-01'}, TODAY), /cannot be before/);
  assert.throws(() => checkDates({effectiveFrom: '2026-10-01', arrearFrom: '2026-12-05'}, TODAY), /after today/);
});

test('a person takes the latest site set of their category and their own heads over it', () => {
  const site = [
    {id: 's1', effectiveFrom: '2026-04-01', heads: {BASIC: '1387', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}},
    {id: 's2', effectiveFrom: '2026-10-01', heads: {BASIC: '1409', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}},
    {id: 's3', effectiveFrom: '2027-04-01', heads: {BASIC: '1450', GOVBASIC: 'BASIC'}},
  ];
  const own = [{id: 'e1', effectiveFrom: '2026-11-01', heads: {FOODALLOWANCE: '0', BASIC: 'GOVBASIC + 0'}}];
  assert.deepEqual(personHeads(site, [], '2026-09-30').values, {BASIC: 1387, GOVBASIC: 1387, FOODALLOWANCE: 150});
  assert.deepEqual(personHeads(site, [], TODAY).values, {BASIC: 1409, GOVBASIC: 1409, FOODALLOWANCE: 150});
  const mine = personHeads(site, own, TODAY);
  assert.match(mine.errors.BASIC, /uses itself/); // BASIC → GOVBASIC → BASIC
  const fine = personHeads(site, [{id: 'e1', effectiveFrom: '2026-11-01', heads: {FOODALLOWANCE: '0'}}], TODAY);
  assert.deepEqual(fine.values, {BASIC: 1409, GOVBASIC: 1409, FOODALLOWANCE: 0});
  assert.deepEqual(fine.from, {BASIC: 'site', GOVBASIC: 'site', FOODALLOWANCE: 'employee'});
  assert.equal(personHeads([], [], TODAY), null);
  assert.equal(entryNo(17, '2026-11-04T10:00:00Z'), 'SHM/26-27/000017');
  assert.equal(entryNo(3, '2027-02-01T10:00:00Z'), 'SHM/26-27/000003');
});

test('skill: the joining record first, else Employee Master skill or category', () => {
  assert.deepEqual(personSkill({category: 'SKILLED'}, {'Salary Type': 'HPC', 'Skill Category': '1409'}), {skill: 'C', scheme: 'HPC'});
  assert.deepEqual(personSkill({category: 'SKILLED'}, {'Salary Type': 'Non-HPC'}), {skill: '', scheme: 'FIX'});
  assert.deepEqual(personSkill({category: 'SEMI SKILLED'}, undefined), {skill: 'B', scheme: 'HPC'});
  assert.deepEqual(personSkill({category: 'Contract'}, {}), {skill: '', scheme: ''});
});

function database({heads = HEADS, sites = [{id: SITE, name: 'Dudhichua East OB'}], lines = [], same = null, entries = []} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes('FROM lines')) return {rows: lines};
    if (sql.includes('FROM hr_salary_heads')) return {rows: heads};
    if (sql.includes("kind='sites'") && sql.includes('id::text=$1')) return {rows: sites.filter(s => s.id === params[0] && (!params[1] || params[1].includes(s.id)))};
    if (sql.includes("kind='sites'") && sql.includes('lower(code)=ANY')) return {rows: sites.filter(s => params[0].includes(s.name.toLowerCase()))};
    if (sql.includes("kind='sites'")) return {rows: sites};
    if (sql.includes('FROM lines')) return {rows: lines};
    if (sql.includes("kind='employees'")) return {rows: []};
    if (sql.includes('SELECT entry_no FROM hr_salary_head_entries')) return {rows: same ? [same] : []};
    if (sql.includes('FROM hr_salary_head_entries')) return {rows: entries};
    if (sql.includes('RETURNING entry_no')) return {rows: [{entry_no: 41}]};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const writes = statements => statements.filter(({sql}) => /^\s*(INSERT|UPDATE|DELETE)/i.test(sql));
const service = pool => createSalaryHeads(pool, {today: () => TODAY});
const siteEntry = (extra = {}) => ({action: 'site', siteId: SITE, category: 'c', effectiveFrom: '2026-10-01', arrearFrom: '2026-10-01',
  heads: {BASIC: '1409', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}, remark: 'VDA Oct 2026', ...extra});

test('a site set is saved for the site and category, audited', async () => {
  const {pool, statements} = database();
  const saved = await service(pool).saveSalaryHeads(siteLogin, siteEntry());
  assert.equal(saved.saved, true);
  assert.match(saved.entryNo, /^SHM\/26-27\/000041$/);
  const [insert, audit] = writes(statements);
  assert.match(insert.sql, /INSERT INTO hr_salary_head_entries/);
  assert.deepEqual(insert.params.slice(1), [SITE, 'Dudhichua East OB', 'C', '2026-10-01', '2026-10-01', JSON.stringify({BASIC: '1409', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}), 'VDA Oct 2026', 'site-hr']);
  assert.match(audit.sql, /'salaryHeads'/);
  assert.equal(audit.params[1], 'ADD_SITE');
});

test('a site set is refused outside the login, twice on one date, or with a broken formula', async () => {
  await assert.rejects(service(database().pool).saveSalaryHeads(siteLogin, siteEntry({siteId: OTHER})), /site of your login/);
  await assert.rejects(service(database({same: {entry_no: 3}}).pool).saveSalaryHeads(siteLogin, siteEntry()), /already has an entry from 2026-10-01/);
  await assert.rejects(service(database().pool).saveSalaryHeads(siteLogin, siteEntry({heads: {GOVBASIC: 'BASIC'}})), /BASIC has no value/);
  await assert.rejects(service(database().pool).saveSalaryHeads(siteLogin, siteEntry({category: 'E'})), /skill category/);
  await assert.rejects(service(database().pool).saveSalaryHeads({actor: 'x', permissions: {hrDesktopAccess: ['Payroll Management']}}, siteEntry()), /Master Configuration/);
});

test('only head office adds heads; a new head goes to the end', async () => {
  await assert.rejects(service(database().pool).saveSalaryHeads(siteLogin, {action: 'head', isNew: true, code: 'PF', name: 'PF', type: 'Deduction', per: 'month'}), /head office/);
  const {pool, statements} = database({heads: []});
  const out = await service(pool).saveSalaryHeads(head, {action: 'head', isNew: true, code: 'pf', name: 'Provident Fund', type: 'Deduction', per: 'month'});
  assert.equal(out.saved, true);
  const insert = writes(statements).find(s => /INSERT INTO hr_salary_heads/.test(s.sql));
  assert.deepEqual(insert.params, ['PF', 'Provident Fund', 'Deduction', 'month', '', 'ho-admin']);
  await assert.rejects(service(database().pool).saveSalaryHeads(head, {action: 'head', isNew: true, code: 'BASIC', name: 'Basic', type: 'Earning', per: 'day'}), /already a head/);
});

test('an employee entry is saved over their site set; a person who left or is on two lines is refused', async () => {
  const line = (extra = {}) => ({id: 'r1', site_id: SITE, site_name: 'Dudhichua East OB', name: 'PRINCE KUMAR', data: {employeeId: 'CMPL19451', category: 'SKILLED', status: 'ACTIVE', ...extra}});
  const site = [{id: 's2', number: 7, scope: 'site', siteId: SITE, category: 'C', effectiveFrom: '2026-10-01', addedAt: '2026-10-02T00:00:00Z', heads: {BASIC: '1409', GOVBASIC: 'BASIC'}}];
  const {pool, statements} = database({lines: [line()], entries: site});
  const saved = await service(pool).saveSalaryHeads(siteLogin, {action: 'employee', employeeId: 'CMLL19451', effectiveFrom: '2026-10-01', heads: {FOODALLOWANCE: 'BASIC / 10'}});
  assert.equal(saved.name, 'PRINCE KUMAR');
  const insert = writes(statements).find(s => /INSERT INTO hr_salary_head_entries/.test(s.sql));
  assert.deepEqual(insert.params.slice(1, 9), [SITE, 'Dudhichua East OB', 'C', '19451', 'CMPL19451', 'PRINCE KUMAR', '2026-10-01', null]);
  await assert.rejects(service(database({lines: [line({status: 'LEFT'})]}).pool).saveSalaryHeads(siteLogin, {action: 'employee', employeeId: '19451', effectiveFrom: '2026-10-01', heads: {BASIC: '1'}}), /has left/);
  await assert.rejects(service(database({lines: [line(), line()]}).pool).saveSalaryHeads(siteLogin, {action: 'employee', employeeId: '19451', effectiveFrom: '2026-10-01', heads: {BASIC: '1'}}), /more than one line/);
  // No site set for category C: a formula on BASIC has nothing under it.
  await assert.rejects(service(database({lines: [line()]}).pool).saveSalaryHeads(siteLogin, {action: 'employee', employeeId: '19451', effectiveFrom: '2026-10-01', heads: {FOODALLOWANCE: 'BASIC / 10'}}), /BASIC has no value/);
});

test('import: check lists the lines and the held ones, apply saves all or nothing', async () => {
  const lines = [{row: 2, site: 'dudhichua east ob', category: 'C', effectiveFrom: '2026-10-01', heads: {BASIC: '1409'}},
    {row: 3, site: 'Nowhere', category: 'C', effectiveFrom: '2026-10-01', heads: {BASIC: '1409'}},
    {row: 4, site: 'Dudhichua East OB', category: 'C', effectiveFrom: '2026-10-01', heads: {BASIC: '1409'}}];
  const checked = await service(database().pool).saveSalaryHeads(head, {action: 'importCheck', file: 'rates.xlsx', lines});
  assert.equal(checked.lines.length, 1);
  assert.deepEqual(checked.held.map(h => [h.row, /not a site|twice/.test(h.reason)]), [[3, true], [4, true]]);
  await assert.rejects(service(database().pool).saveSalaryHeads(head, {action: 'importApply', file: 'rates.xlsx', lines}), /2 lines cannot be imported/);
  const {pool, statements} = database();
  assert.deepEqual(await service(pool).saveSalaryHeads(head, {action: 'importApply', file: 'rates.xlsx', lines: lines.slice(0, 1)}), {imported: 1});
  assert.equal(writes(statements).filter(s => /INSERT INTO hr_salary_head_entries/.test(s.sql)).length, 1);
});

test('Pulse-II feed: an HPC person gets the heads of their site and category; two sites or no skill gets none', () => {
  const entries = [
    {scope: 'site', siteId: SITE, category: 'C', effectiveFrom: '2026-10-01', entryNo: 'SHM/26-27/000007', site: 'Dudhichua East OB', heads: {BASIC: '1409', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}},
    {scope: 'employee', employeeNumber: '19451', effectiveFrom: '2026-11-01', entryNo: 'SHM/26-27/000009', heads: {FOODALLOWANCE: '0'}},
  ];
  const people = [{number: '19451', scheme: 'HPC', skill: 'C'}, {number: '2', scheme: 'HPC', skill: 'C'}, {number: '3', scheme: 'FIX', skill: ''}, {number: '4', scheme: 'HPC', skill: 'C'}];
  const register = [{employee_id: 'CMPL2', site_id: SITE}, {employee_id: 'CMPL3', site_id: SITE}, {employee_id: 'CMLL4', site_id: SITE}, {employee_id: 'CMLL4', site_id: OTHER}];
  const count = attachSalaryHeads(people, register, [{code: 'CMLL19451', site_id: SITE}], HEADS, entries, TODAY);
  assert.equal(count, 2);
  assert.deepEqual(people[0].salaryHeads.map(h => [h.code, h.value]), [['BASIC', 1409], ['GOVBASIC', 1409], ['FOODALLOWANCE', 0]]);
  assert.match(people[0].salaryHeadsRule, /Dudhichua East OB · category C from 2026-10-01 \(SHM\/26-27\/000007\) \+ own entry/);
  assert.deepEqual(people[1].salaryHeads.map(h => h.value), [1409, 1409, 150]);
  assert.equal(people[2].salaryHeads, undefined);
  assert.equal(people[3].salaryHeads, undefined);
});

test('tables are made at start-up and never purged', () => {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_salary_heads\(/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_salary_head_entries\(/);
  assert.match(schema, /\('BASIC','Basic','Earning','day',1,'system'\)/);
  for (const file of ['./schema.sql', './attendance-schema.sql', './index.mjs']) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8'), /(DROP\s+TABLE|TRUNCATE)[^;]*hr_salary_head/i);
  }
});

test('payroll: heads replace the structure; per day × paid days, per month by paid days, Reference never paid', async () => {
  const {calculatePayroll, headsForMonth, readSalaryHeads} = await import('./payroll.mjs');
  const heads = {lines: [
    {code: 'BASIC', name: 'Basic', type: 'Earning', per: 'day', value: 1409},
    {code: 'GOVBASIC', name: 'Govt Basic', type: 'Reference', per: 'day', value: 1409},
    {code: 'FOODALLOWANCE', name: 'Food Allowance', type: 'Earning', per: 'day', value: 150},
    {code: 'HRA', name: 'HRA', type: 'Earning', per: 'month', value: 3000},
    {code: 'CANTEEN', name: 'Canteen', type: 'Deduction', per: 'month', value: 200},
    {code: 'UNIFORM', name: 'Uniform', type: 'Deduction', per: 'day', value: 2.5},
  ]};
  const s = calculatePayroll({basic: 20000, hra: 5000, fixedAllowance: 1000}, {paidDays: 26}, '2026-11', 0, 0, null, heads);
  assert.deepEqual(s.earnings, {basic: 36634, head_FOODALLOWANCE: 3900, head_HRA: 2600, allowance: 0, overtime: 0, bonus: 0, incentive: 0}); // OT paid again (6 Dec 2026): an Overtime line, 0 without hours
  assert.equal(s.deductions.head_CANTEEN, 200);
  assert.equal(s.deductions.head_UNIFORM, 65);
  assert.equal(s.gross, 43134);
  assert.equal(s.net, 43134 - 265);
  // No paid day: no per month deduction either.
  assert.deepEqual(headsForMonth(heads, 0, 30).deductions, {});
  // Without heads the structure is used exactly as before.
  assert.equal(calculatePayroll({basic: 30000, hra: 0, fixedAllowance: 0}, {paidDays: 15}, '2026-11').earnings.basic, 15000);

  const entries = [{id: 's', number: 7, scope: 'site', siteId: SITE, category: 'C', effectiveFrom: '2026-10-01', addedAt: '2026-10-02T00:00:00Z', site: 'Dudhichua East OB',
    heads: {BASIC: '1409', GOVBASIC: 'BASIC', FOODALLOWANCE: '150'}}];
  const db = entries => ({query: async sql => {
    if (sql.includes('hr_employee_master_register')) return {rows: [{data: {employeeId: 'CMPL19451', category: 'SKILLED'}}]};
    if (sql.includes('FROM hr_salary_heads')) return {rows: [HEADS[0], {...HEADS[1], type: 'Reference'}, HEADS[2]]};
    if (sql.includes('FROM hr_salary_head_entries')) return {rows: entries};
    return {rows: []};
  }});
  const employee = {code: 'CMLL19451', site_id: SITE, office: {}};
  const read = await readSalaryHeads(db(entries), employee, '2026-11');
  assert.deepEqual(read.lines.map(l => [l.code, l.type, l.value]), [['BASIC', 'Earning', 1409], ['GOVBASIC', 'Reference', 1409], ['FOODALLOWANCE', 'Earning', 150]]);
  assert.match(read.rule, /Dudhichua East OB · category C from 2026-10-01/);
  // An entry from later in the month applies from the next month.
  assert.equal(await readSalaryHeads(db([{...entries[0], effectiveFrom: '2026-11-15'}]), employee, '2026-11'), null);
  // Non-HPC: none.
  assert.equal(await readSalaryHeads(db(entries), {...employee, office: {'Salary Type': 'Non-HPC'}}, '2026-11'), null);
  // A broken formula is reported, not paid.
  assert.match((await readSalaryHeads(db([{...entries[0], heads: {BASIC: 'GOVBASIC', GOVBASIC: 'BASIC'}}]), employee, '2026-11')).error, /uses itself/);
});

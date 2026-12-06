// Loan and advance deductions in Pulse-II's Salary Processing (owner, 1 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMisLoans,loanDues,PULSE_II_SOURCE} from './mis-loan-dues.mjs';
import {dueForMonth} from './loans.mjs';

const KEY = 'k'.repeat(40);
const L1 = '60000000-0000-4000-8000-000000000001', L2 = '60000000-0000-4000-8000-000000000002', L3 = '60000000-0000-4000-8000-000000000003';
const advance = {id: L1, number: '3306', employeeId: 'CMPL3306', name: 'RUPESH', type: 'Salary Advance', purpose: '', amount: 130000, startMonth: '2025-03', instalments: 26,
  emi: 5000, firstPart: 5000, plan: [{from: '2025-03', emi: 5000}], foreclosure: null, cancelledAt: null};
const loan = {id: L2, number: '3306', employeeId: 'CMPL3306', name: 'RUPESH', type: 'Loan', purpose: 'Medical', amount: 50000, startMonth: '2026-11', instalments: 10,
  emi: 5000, firstPart: 5000, plan: [{from: '2026-11', emi: 5000}], foreclosure: null, cancelledAt: null};
const later = {...loan, id: L3, number: '41', employeeId: 'CMPL41', name: 'ASHWIN', startMonth: '2026-12', plan: [{from: '2026-12', emi: 10000}], emi: 10000, amount: 150000};
const opening = Array.from({length: 20}, (_, i) => ({id: 'o' + i, loanId: L1, month: `20${25 + Math.floor((i + 2) / 12)}-${String((i + 2) % 12 + 1).padStart(2, '0')}`, amount: 5000, source: 'Opening (import)'}));

test('the month\'s dues by employee number: salary advance and loan apart, a loan not started yet left out', () => {
  const people = loanDues([advance, loan, later], opening, '2026-11');
  assert.deepEqual(people.map(p => [p.number, p.salaryAdvance, p.loanAdvance, p.lines.length]), [['3306', 5000, 5000, 2]]);
  assert.deepEqual(people[0].lines.map(l => [l.loanId, l.amount, l.pending]), [[L1, 5000, 30000], [L2, 5000, 50000]]);
  assert.deepEqual(loanDues([advance, loan, later], opening, '2026-12').map(p => p.number), ['41', '3306']);
});

test('what Pulse-II recorded for the month does not change the sheet; HR Pulse payroll sees it as taken', () => {
  const recorded = [...opening, {id: 'p', loanId: L1, month: '2026-11', amount: 5000, source: PULSE_II_SOURCE}];
  assert.equal(loanDues([advance], recorded, '2026-11')[0].salaryAdvance, 5000);
  // HR Pulse payroll of the same month deducts nothing more.
  assert.equal(dueForMonth(advance, recorded, '2026-11'), 0);
  // Next month the balance is lower.
  assert.equal(loanDues([advance], recorded, '2026-12')[0].lines[0].pending, 25000);
});

function database({loans = [], recoveries = []} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (/FROM hr_loans l WHERE l.id=\$1/.test(sql)) return {rows: loans.filter(l => l.id === params[0])};
    if (/FROM hr_loans l/.test(sql)) return {rows: loans};
    if (/FROM hr_loan_recoveries WHERE loan_id=\$1/.test(sql)) return {rows: recoveries.filter(r => r.loanId === params[0])};
    if (/FROM hr_loan_recoveries/.test(sql)) return {rows: recoveries};
    if (/^\s*UPDATE hr_loan_recoveries/.test(sql)) return {rows: [{loan_id: L1, amount: 5000}]};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const service = pool => createMisLoans(pool, {syncKey: KEY});

test('only Pulse-II\'s key reads the dues, for a month', async () => {
  const {pool} = database({loans: [advance], recoveries: opening});
  await assert.rejects(service(pool).misLoanDues('wrong', {month: '2026-11'}), /Invalid Pulse-II sync key/);
  await assert.rejects(createMisLoans(pool, {syncKey: ''}).misLoanDues(KEY, {month: '2026-11'}), /not configured/);
  await assert.rejects(service(pool).misLoanDues(KEY, {month: 'Nov'}), /YYYY-MM/);
  const dues = await service(pool).misLoanDues(KEY, {month: '2026-11'});
  assert.deepEqual(dues.people.map(p => [p.employeeId, p.salaryAdvance]), [['CMPL3306', 5000]]);
  const missing = {query: async () => { throw Object.assign(new Error('no table'), {code: '42P01'}); }};
  assert.deepEqual((await createMisLoans(missing, {syncKey: KEY}).misLoanDues(KEY, {month: '2026-11'})).people, []);
});

test('approval records each loan once, at most the pending; wrong lines are reported, not saved', async () => {
  const {pool, statements} = database({loans: [advance, loan], recoveries: [...opening, {id: 'x', loanId: L2, month: '2026-11', amount: 5000, source: PULSE_II_SOURCE}]});
  const result = await service(pool).misLoanRecoveries(KEY, {action: 'record', run: 'run-7', calcNo: 'SC-0007', site: 'Majri OB', month: '2026-11', lines: [
    {number: 'CMPL3306', loanId: L1, amount: 40000}, {number: '3306', loanId: L2, amount: 5000}, {number: 'CMPL99', loanId: L1, amount: 5000}, {number: '1', loanId: 'nope', amount: 1}]});
  assert.equal(result.recorded, 1);
  assert.equal(result.already, 1);
  assert.deepEqual(result.capped, [{loanId: L1, number: 'CMPL3306', deducted: 40000, recorded: 30000}]);
  assert.deepEqual(result.skipped.map(s => s.reason), ['The loan belongs to CMPL3306, not CMPL99', 'Not a loan line (loan id, employee number and amount are needed)']);
  const insert = statements.find(s => /INSERT INTO hr_loan_recoveries/.test(s.sql));
  assert.deepEqual(insert.params.slice(1, 6), [L1, '2026-11', 30000, PULSE_II_SOURCE, 'run-7']);
  assert.ok(statements.some(s => s.sql === 'COMMIT'));
});

test('reopening the approved salary takes back what that run recorded', async () => {
  const {pool, statements} = database();
  const result = await service(pool).misLoanRecoveries(KEY, {action: 'withdraw', run: 'run-7', calcNo: 'SC-0007', month: '2026-11', lines: []});
  assert.equal(result.withdrawn, 1);
  const update = statements.find(s => /^\s*UPDATE hr_loan_recoveries/.test(s.sql));
  assert.deepEqual(update.params.slice(2), [PULSE_II_SOURCE, '2026-11', 'run-7', null]);
  await assert.rejects(service(pool).misLoanRecoveries(KEY, {action: 'delete', run: 'r', month: '2026-11', lines: []}), /record or withdraw/);
  await assert.rejects(service(pool).misLoanRecoveries(KEY, {action: 'record', run: 'r', month: '2026-11', lines: []}), /1 to 5000/);
});

test('one Pulse-II recovery per loan and month is kept by the database too', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  assert.match(schema, /hr_loan_recoveries_pulse_ii ON hr_loan_recoveries\(loan_id,month\) WHERE source='Pulse-II salary' AND removed_at IS NULL/);
});

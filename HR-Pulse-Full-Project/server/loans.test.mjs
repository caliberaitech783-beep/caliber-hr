// Loan and Advances (owner, 1 Dec 2026): salary advance over 2 months, loan foreclosure, EMI change for the remaining months.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addMonth,checkLoanForm,checkSkip,createLoans,dueForMonth,emiAt,loanSchedule,readLoanRecovery,recordPayrollRecovery,skipOtpHash} from './loans.mjs';

const TODAY = '2026-12-01';
const loan = (extra = {}) => ({id: 'l1', type: 'Loan', amount: 120000, startMonth: '2026-07', emi: 10000, firstPart: 10000, plan: [{from: '2026-07', emi: 10000}],
  foreclosure: null, cancelledAt: null, issueDate: '2026-06-20', ...extra});
const paid = (months, amount = 10000, source = 'Payroll') => months.map((month, i) => ({id: 'r' + i, month, amount, source, removedAt: null}));
const form = (extra = {}) => ({type: 'Loan', purpose: 'Medical', sanctionDate: '2026-11-25', issueDate: '2026-11-28', amount: 120000, startMonth: '2026-12', instalments: 12, ...extra});

test('months add across years', () => {
  assert.equal(addMonth('2026-12', 1), '2027-01');
  assert.equal(addMonth('2026-01', -1), '2025-12');
  assert.equal(addMonth('2026-07', 11), '2027-06');
});

test('a new loan gets amount ÷ instalments, a typed EMI sets the count; a salary advance is 1 or 2 months', () => {
  assert.deepEqual([checkLoanForm(form(), TODAY).emi, checkLoanForm(form(), TODAY).instalments], [10000, 12]);
  const odd = checkLoanForm(form({amount: 100, instalments: 3}), TODAY);
  assert.deepEqual([odd.emi, odd.instalments], [33.34, 3]);
  const typed = checkLoanForm(form({emi: 15000}), TODAY);
  assert.deepEqual([typed.emi, typed.instalments], [15000, 8]);
  const one = checkLoanForm(form({type: 'Salary Advance', amount: 15000, months: 1}), TODAY);
  assert.deepEqual([one.firstPart, one.instalments], [15000, 1]);
  const two = checkLoanForm(form({type: 'Salary Advance', amount: 15000, months: 2, firstPart: 9000}), TODAY);
  assert.deepEqual([two.firstPart, two.instalments], [9000, 2]);
  const refused = (extra, pattern) => assert.throws(() => checkLoanForm(form(extra), TODAY), pattern);
  refused({type: 'Gift'}, /Loan, Advance or Salary Advance/);
  refused({amount: 0}, /amount in rupees/);
  refused({amount: 10.555}, /amount in rupees/);
  refused({issueDate: '2026-11-20'}, /before the sanction date/);
  refused({startMonth: '2026-10'}, /before the month of issue/);
  refused({instalments: 0}, /number of instalments/);
  refused({instalments: 121}, /number of instalments/);
  refused({emi: 130000}, /at most/);
  refused({type: 'Salary Advance', amount: 15000, months: 0}, /1 month, in 2 months, or in more months/);
  // More months (owner, 1 Dec 2026, the loan report's advances): an EMI like a loan.
  const many = checkLoanForm(form({type: 'Salary Advance', amount: 50000, months: 'N', instalments: 10}), TODAY);
  assert.deepEqual([many.instalments, many.emi, many.firstPart], [10, 5000, 5000]);
  refused({type: 'Salary Advance', amount: 15000, months: 2, firstPart: 15000}, /less than/);
  refused({type: 'Salary Advance', amount: 15000, months: 2}, /first month's part/);
  refused({sanctionDate: '2027-02-01', issueDate: '2027-02-01', startMonth: '2027-02'}, /at most next month/);
});

test('a salary advance split over 2 months: the part, then the rest; a missed month carries on', () => {
  const sa = loan({type: 'Salary Advance', amount: 15000, startMonth: '2026-12', firstPart: 9000, plan: []});
  assert.equal(dueForMonth(sa, [], '2026-11'), 0);
  assert.equal(dueForMonth(sa, [], '2026-12'), 9000);
  assert.equal(dueForMonth(sa, paid(['2026-12'], 9000), '2027-01'), 6000);
  assert.equal(dueForMonth(sa, paid(['2026-12'], 9000), '2027-02'), 6000);
  assert.equal(dueForMonth(sa, [...paid(['2026-12'], 9000), {id: 'x', month: '2027-01', amount: 6000, source: 'Payroll'}], '2027-02'), 0);
  const s = loanSchedule(sa, [], '2026-12');
  assert.deepEqual(s.lines.map(l => [l.month, l.amount, l.status]), [['2026-12', 9000, 'Due'], ['2027-01', 6000, 'Due']]);
  assert.equal(s.endMonth, '2027-01');
  // Recovered in one month.
  const whole = loan({type: 'Salary Advance', amount: 15000, startMonth: '2026-12', firstPart: 15000, plan: []});
  assert.deepEqual(loanSchedule(whole, [], '2026-12').lines.map(l => [l.month, l.amount]), [['2026-12', 15000]]);
});

test('a loan takes its EMI; a manual recovery in the month counts toward it; the last EMI is what is left', () => {
  const l = loan();
  assert.equal(dueForMonth(l, [], '2026-06'), 0);
  assert.equal(dueForMonth(l, [], '2026-07'), 10000);
  assert.equal(dueForMonth(l, [{id: 'c', month: '2026-07', amount: 3000, source: 'Cash'}], '2026-07'), 7000);
  assert.equal(dueForMonth(l, paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'], 10500), '2027-06'), 4500);
  assert.equal(dueForMonth({...l, cancelledAt: '2026-12-01'}, [], '2026-07'), 0);
  const removed = [{id: 'x', month: '2026-07', amount: 10000, source: 'Cash', removedAt: '2026-08-01'}];
  assert.equal(dueForMonth(l, removed, '2026-08'), 10000);
});

test('EMI change: 12 × ₹10,000, 5 recovered, then ₹5,000 from December runs the ₹70,000 pending to 14 more months', () => {
  const l = loan({plan: [{from: '2026-07', emi: 10000}, {from: '2026-12', emi: 5000, reason: 'Employee request'}]});
  const recs = paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(emiAt(l, '2026-11'), 10000);
  assert.equal(emiAt(l, '2026-12'), 5000);
  assert.equal(dueForMonth(l, recs, '2026-12'), 5000);
  const s = loanSchedule(l, recs, '2026-12');
  assert.equal(s.recovered, 50000);
  assert.equal(s.pending, 70000);
  assert.equal(s.remainingCount, 14);
  assert.equal(s.endMonth, '2028-01');
  assert.deepEqual(s.lines.slice(0, 6).map(l => [l.month, l.amount, l.status]),
    [['2026-07', 10000, 'Recovered'], ['2026-08', 10000, 'Recovered'], ['2026-09', 10000, 'Recovered'], ['2026-10', 10000, 'Recovered'], ['2026-11', 10000, 'Recovered'], ['2026-12', 5000, 'Due']]);
  assert.equal(s.lines.at(-1).balance, 0);
  // A later change of the same month wins.
  assert.equal(emiAt({...l, plan: [...l.plan, {from: '2026-12', emi: 7000}]}, '2027-03'), 7000);
});

test('foreclosure by salary takes the whole pending in its month; a missed month before it still shows as not recovered', () => {
  const l = loan({foreclosure: {month: '2026-12', mode: 'Salary deduction', amount: 70000}});
  const recs = paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(dueForMonth(l, recs, '2026-11'), 0);
  assert.equal(dueForMonth(l, recs, '2026-12'), 70000);
  const s = loanSchedule(l, recs, '2026-12');
  assert.deepEqual(s.lines.slice(-1).map(x => [x.month, x.amount, x.status, x.balance]), [['2026-12', 70000, 'Foreclosure', 0]]);
  assert.equal(s.status, 'Active');
  const closed = loanSchedule(l, [...recs, {id: 'f', month: '2026-12', amount: 70000, source: 'Cash'}], '2026-12');
  assert.equal(closed.status, 'Foreclosed');
  assert.equal(closed.next, null);
  const gap = loanSchedule(loan(), paid(['2026-07', '2026-08']), '2026-12');
  assert.deepEqual(gap.lines.filter(x => x.status === 'Not recovered').map(x => x.month), ['2026-09', '2026-10']);
  assert.equal(gap.lines.find(x => x.status === 'Due').month, '2026-11');
});

test('payroll reads the loans by employee number and records what finalize deducts', async () => {
  const asked = [];
  const db = {query: async (sql, params) => {
    asked.push({sql, params});
    if (/FROM hr_loans l/.test(sql)) return {rows: [loan(), loan({id: 'l2', type: 'Salary Advance', amount: 15000, startMonth: '2026-12', firstPart: 9000, plan: []})]};
    if (/FROM hr_loan_recoveries/.test(sql)) return {rows: paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']).map(r => ({...r, loanId: 'l1'}))};
    return {rows: []};
  }};
  const r = await readLoanRecovery(db, 'CMPL0812', '2026-12', {lock: true});
  assert.equal(asked[0].params[0], '812');
  assert.match(asked[0].sql, /cancelled_at IS NULL[\s\S]*FOR UPDATE OF l/);
  assert.deepEqual(r.lines.map(l => [l.id, l.amount]), [['l1', 10000], ['l2', 9000]]);
  assert.equal(r.amount, 19000);
  assert.deepEqual(await readLoanRecovery(db, 'CMLL6665/1A', '2026-12'), {amount: 0, lines: []});
  const missing = {query: async () => { throw Object.assign(new Error('no table'), {code: '42P01'}); }};
  assert.deepEqual(await readLoanRecovery(missing, 'CMLL812', '2026-12'), {amount: 0, lines: []});
  const writes = [];
  await recordPayrollRecovery({query: async (sql, params) => { writes.push({sql, params}); return {rows: []}; }}, r, '2026-12', 'PSL/2026-12/CMLL812', 'payroll-head');
  const inserts = writes.filter(w => /INSERT INTO hr_loan_recoveries/.test(w.sql));
  assert.deepEqual(inserts.map(w => [w.params[1], w.params[2], w.params[3]]), [['l1', '2026-12', 10000], ['l2', '2026-12', 9000]]);
  assert.equal(writes.filter(w => /hr_audit/.test(w.sql)).length, 2);
});

const admin = {actor: 'payroll-head', permissions: {hrDesktopAccess: ['Payroll Management']}};
function database({lines = [], stored = null, recoveries = []} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes('FROM lines')) return {rows: lines};
    if (sql.includes('FROM hr_loans l') && sql.includes('FOR UPDATE')) return {rows: stored ? [stored] : []};
    if (sql.includes('FROM hr_loan_recoveries')) return {rows: recoveries.map(r => ({...r, loanId: stored?.id}))};
    if (sql.includes('FROM hr_records')) return {rows: []};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const writes = statements => statements.filter(({sql}) => /^\s*(INSERT|UPDATE)/i.test(sql));
const ID = '60000000-0000-4000-8000-000000000001';
const service = pool => createLoans(pool, {today: () => TODAY});

test('only Payroll Management opens it; a new loan of an Employee Master line is saved and audited', async () => {
  await assert.rejects(service(database().pool).loans({actor: 'x', permissions: {hrDesktopAccess: ['Employee Master']}}, new URLSearchParams()), /Payroll Management/);
  const line = {id: 'r1', site_id: '30000000-0000-4000-8000-000000000001', site_name: 'Majri OB', name: 'RAVI', data: {employeeId: 'CMLL101', designation: 'FITTER', status: 'ACTIVE'}};
  const {pool, statements} = database({lines: [line]});
  const added = await service(pool).addLoan(admin, {employeeId: 'CMPL0101', ...form()});
  assert.equal(added.amount, 120000);
  const insert = writes(statements).find(s => /INSERT INTO hr_loans/.test(s.sql));
  assert.equal(insert.params[1], '101');
  assert.equal(insert.params[8], 'Loan');
  assert.equal(JSON.parse(insert.params[17])[0].emi, 10000);
  assert.ok(writes(statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === added.id));
  const left = database({lines: [{...line, data: {...line.data, status: 'LEFT'}}]});
  await assert.rejects(service(left.pool).addLoan(admin, {employeeId: 'CMLL101', ...form()}), /has left/);
  const two = database({lines: [line, {...line, id: 'r2'}]});
  await assert.rejects(service(two.pool).addLoan(admin, {employeeId: 'CMLL101', ...form()}), /more than one line/);
});

test('EMI change starts after the last recovery, needs a reason, and is kept as plan history', async () => {
  const stored = {...loan({id: ID}), plan: [{from: '2026-07', emi: 10000}]};
  const recs = paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  const {pool, statements} = database({stored, recoveries: recs});
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'emi', from: '2026-11', emi: 5000, reason: 'Employee request'}), /from 2026-12 or later/);
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'emi', from: '2026-12', emi: 5000, reason: ''}), /why the EMI/);
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'emi', from: '2026-12', emi: 80000, reason: 'Employee request'}), /at most the pending/);
  const done = await service(pool).loanAction(admin, ID, {action: 'emi', from: '2026-12', emi: 5000, reason: 'Employee request'});
  assert.deepEqual([done.months, done.endMonth], [14, '2028-01']);
  const update = writes(statements).find(s => /UPDATE hr_loans SET plan/.test(s.sql));
  assert.deepEqual(JSON.parse(update.params[1]).map(p => [p.from, p.emi]), [['2026-07', 10000], ['2026-12', 5000]]);
  assert.ok(writes(statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === 'EMI_CHANGE'));
  const sa = database({stored: {...stored, type: 'Salary Advance'}});
  await assert.rejects(service(sa.pool).loanAction(admin, ID, {action: 'emi', from: '2026-12', emi: 5000, reason: 'Employee request'}), /1 or 2 months has no EMI/);
});

test('foreclosure by cash records the pending at once; by salary leaves it to payroll; undo removes the cash line', async () => {
  const stored = loan({id: ID});
  const recs = paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  const cash = database({stored, recoveries: recs});
  await assert.rejects(service(cash.pool).loanAction(admin, ID, {action: 'foreclose', month: '2026-12', mode: 'Cash', ref: ''}), /receipt number or UTR/);
  await assert.rejects(service(cash.pool).loanAction(admin, ID, {action: 'foreclose', month: '2026-11', mode: 'Cash', ref: 'R-1'}), /2026-12 or later/);
  const done = await service(cash.pool).loanAction(admin, ID, {action: 'foreclose', month: '2026-12', mode: 'Cash', ref: 'R-1'});
  assert.equal(done.amount, 70000);
  const line = writes(cash.statements).find(s => /INSERT INTO hr_loan_recoveries/.test(s.sql));
  assert.deepEqual([line.params[2], line.params[3], line.params[4], line.params[5]], ['2026-12', 70000, 'Cash', 'R-1']);
  const salary = database({stored, recoveries: recs});
  await service(salary.pool).loanAction(admin, ID, {action: 'foreclose', month: '2026-12', mode: 'Salary deduction', ref: ''});
  assert.equal(writes(salary.statements).some(s => /INSERT INTO hr_loan_recoveries/.test(s.sql)), false);
  const set = {...stored, foreclosure: {month: '2026-12', mode: 'Cash', ref: 'R-1', amount: 70000, recoveryId: 'f1'}};
  const undo = database({stored: set, recoveries: recs});
  await service(undo.pool).loanAction(admin, ID, {action: 'undoForeclose', reason: 'Cheque bounced'});
  assert.ok(writes(undo.statements).some(s => /UPDATE hr_loan_recoveries SET removed_by/.test(s.sql) && s.params[0] === 'f1'));
  assert.ok(writes(undo.statements).some(s => /UPDATE hr_loans SET foreclosure=NULL/.test(s.sql)));
  const taken = database({stored: {...stored, foreclosure: {month: '2026-12', mode: 'Salary deduction', amount: 70000}},
    recoveries: [...recs, {id: 'p', month: '2026-12', amount: 70000, source: 'Payroll', removedAt: null}]});
  await assert.rejects(service(taken.pool).loanAction(admin, ID, {action: 'undoForeclose', reason: 'Changed mind'}), /already deducted/);
});

test('a manual recovery is at most the pending; payroll lines cannot be removed; a loan with recoveries cannot be cancelled', async () => {
  const stored = loan({id: ID});
  const recs = paid(['2026-07']);
  const {pool, statements} = database({stored, recoveries: recs});
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'recover', month: '2026-12', amount: 120000, mode: 'Cash'}), /at most the pending/);
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'recover', month: '2026-12', amount: 1000, mode: 'Barter'}), /how it was recovered/);
  const done = await service(pool).loanAction(admin, ID, {action: 'recover', month: '2026-12', amount: 10000, mode: 'Salary outside HR Pulse', note: 'Pulse-II Nov'});
  assert.equal(done.pending, 100000);
  assert.ok(writes(statements).some(s => /INSERT INTO hr_loan_recoveries/.test(s.sql)));
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'removeRecovery', recoveryId: 'r0', reason: 'Wrong entry'}), /made by payroll stays/);
  await assert.rejects(service(pool).loanAction(admin, ID, {action: 'cancel', reason: 'Wrong entry'}), /cannot be cancelled/);
  const fresh = database({stored});
  await service(fresh.pool).loanAction(admin, ID, {action: 'cancel', reason: 'Wrong entry'});
  assert.ok(writes(fresh.statements).some(s => /UPDATE hr_loans SET cancelled_by/.test(s.sql)));
  await assert.rejects(service(database().pool).loanAction(admin, ID, {action: 'cancel', reason: 'Wrong entry'}), /not in your sites/);
});

test('the tables are made at start-up and kept out of the purge', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_loans\(/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_loan_recoveries\(/);
  assert.match(schema, /ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS skips jsonb/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS hr_loan_skip_requests\(/);
  for (const purge of schema.match(/TRUNCATE[^;]*;/gi) || []) assert.doesNotMatch(purge, /hr_loan/);
});

// Edit (owner, 1 Dec 2026: "add edit option for saved loan entries").
const saved = (extra = {}) => ({...loan({id: ID}), purpose: 'Medical', sanctionDate: '2026-06-15', remarks: '', instalments: 12, ...extra});
const asForm = (l, extra = {}) => ({action: 'edit', type: l.type, purpose: l.purpose, sanctionDate: l.sanctionDate, issueDate: l.issueDate, amount: l.amount,
  startMonth: l.startMonth, instalments: l.instalments, emi: l.emi, remarks: l.remarks, reason: 'Typed wrong', ...extra});
test('edit before any recovery changes the money and starts the EMI plan again; the audit keeps before and after', async () => {
  const stored = saved({startMonth: '2026-12', issueDate: '2026-11-28', sanctionDate: '2026-11-25', plan: [{from: '2026-12', emi: 10000}, {from: '2027-03', emi: 5000}]});
  const {pool, statements} = database({stored});
  await assert.rejects(service(pool).loanAction(admin, ID, asForm(stored, {reason: ''})), /why it is edited/);
  await assert.rejects(service(pool).loanAction(admin, ID, asForm(stored)), /Nothing was changed/);
  const done = await service(pool).loanAction(admin, ID, asForm(stored, {amount: 60000, emi: '', instalments: 6}));
  assert.deepEqual(done.changed, ['amount', 'instalments']);
  const update = writes(statements).find(s => /UPDATE hr_loans SET loan_type/.test(s.sql));
  assert.deepEqual([update.params[5], update.params[7], update.params[8]], [60000, 6, 10000]);
  assert.deepEqual(JSON.parse(update.params[10]).map(p => [p.from, p.emi]), [['2026-12', 10000]]);
  const audit = writes(statements).find(s => /hr_audit/.test(s.sql) && s.params[1] === 'EDIT');
  assert.deepEqual([audit.params[3].before.amount, audit.params[3].after.amount, audit.params[3].reason], [120000, 60000, 'Typed wrong']);
  // A salary advance can be turned into a 2-month split.
  const sa = saved({type: 'Salary Advance', amount: 15000, emi: 15000, firstPart: 15000, instalments: 1, startMonth: '2026-12', issueDate: '2026-11-28', sanctionDate: '2026-11-25', plan: []});
  const s2 = database({stored: sa});
  const split = await service(s2.pool).loanAction(admin, ID, {...asForm(sa), months: 2, firstPart: 9000});
  assert.deepEqual(split.changed.sort(), ['emi', 'firstPart', 'instalments']);
});
test('after a recovery or with a foreclosure set, only purpose, dates and remarks are edited; the plan is kept', async () => {
  const stored = saved({plan: [{from: '2026-07', emi: 10000}, {from: '2026-12', emi: 5000}]});
  const recs = paid(['2026-07', '2026-08']);
  const {pool, statements} = database({stored, recoveries: recs});
  await assert.rejects(service(pool).loanAction(admin, ID, asForm(stored, {amount: 100000})), /already recovered[\s\S]*Change EMI or Foreclose/);
  // A cash recovery in the issue month, before the first deduction: the issue date cannot move past it.
  const early = saved({startMonth: '2026-09'});
  const e = database({stored: early, recoveries: [{id: 'c', month: '2026-07', amount: 5000, source: 'Cash', removedAt: null}]});
  await assert.rejects(service(e.pool).loanAction(admin, ID, asForm(early, {issueDate: '2026-08-02', sanctionDate: '2026-08-01'})), /after the first recovery \(2026-07\)/);
  const done = await service(pool).loanAction(admin, ID, asForm(stored, {purpose: 'House repair', remarks: 'Per letter 12'}));
  assert.deepEqual(done.changed, ['purpose', 'remarks']);
  const update = writes(statements).find(s => /UPDATE hr_loans SET loan_type/.test(s.sql));
  assert.deepEqual(JSON.parse(update.params[10]).map(p => [p.from, p.emi]), [['2026-07', 10000], ['2026-12', 5000]]);
  const fc = database({stored: saved({foreclosure: {month: '2026-12', mode: 'Salary deduction', amount: 120000}})});
  await assert.rejects(service(fc.pool).loanAction(admin, ID, asForm(saved(), {amount: 90000})), /foreclosure is set/);
  const cancelled = database({stored: saved({cancelledAt: '2026-12-01T00:00:00Z'})});
  await assert.rejects(service(cancelled.pool).loanAction(admin, ID, asForm(saved(), {purpose: 'X'})), /is cancelled/);
});

// Loan skip (6 Dec 2026): "if any loan is going on and the user needs to not deduct the loan for coming month or 2 than it
// should be done after director's OTP".
const fiveMonths = () => paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
test('a skipped month deducts nothing and the end moves out; a removed skip and a foreclosure deduct', () => {
  const recs = fiveMonths();
  const skipped = loan({skips: [{month: '2026-12'}, {month: '2027-01'}, {month: '2027-03', removedAt: '2026-12-02T00:00:00Z'}]});
  assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-03'].map(m => dueForMonth(skipped, recs, m)), [0, 0, 10000, 10000]);
  const s = loanSchedule(skipped, recs, '2026-12');
  assert.deepEqual(s.lines.filter(l => l.status === 'Skipped').map(l => l.month), ['2026-12', '2027-01']);
  assert.equal(s.next.month, '2027-02');
  assert.equal(loanSchedule(loan(), recs, '2026-12').endMonth, '2027-06');
  assert.equal(s.endMonth, '2027-08');
  assert.equal(s.lines[s.lines.length - 1].balance, 0);
  assert.equal(dueForMonth({...skipped, foreclosure: {month: '2026-12'}}, recs, '2026-12'), 70000, 'a foreclosure is never skipped');
  // A salary advance of 2 months whose first month is skipped starts the month after.
  const sa = loan({type: 'Salary Advance', amount: 15000, startMonth: '2026-12', firstPart: 9000, instalments: 2, plan: [], skips: [{month: '2026-12'}]});
  assert.deepEqual([dueForMonth(sa, [], '2026-12'), dueForMonth(sa, [], '2027-01'), dueForMonth(sa, paid(['2027-01'], 9000), '2027-02')], [0, 9000, 6000]);
  assert.deepEqual(loanSchedule(sa, [], '2026-12').lines.map(l => [l.month, l.amount, l.status]), [['2026-12', 0, 'Skipped'], ['2027-01', 9000, 'Due'], ['2027-02', 6000, 'Due']]);
});

test('a skip is 1 or 2 months still to come that have a deduction, from last month to six months ahead', () => {
  const recs = fiveMonths();
  assert.throws(() => checkSkip(loan(), recs, [], '2026-12'), /1 or 2 months/);
  assert.throws(() => checkSkip(loan(), recs, ['2026-12', '2027-01', '2027-02'], '2026-12'), /1 or 2 months/);
  assert.throws(() => checkSkip(loan(), recs, ['2026-11'], '2026-12'), /already recovered/);
  assert.throws(() => checkSkip(loan(), recs, ['2027-07'], '2026-12'), /2026-11 to 2027-06 only/);
  assert.throws(() => checkSkip(loan({amount: 80000}), recs, ['2027-04'], '2026-12'), /Nothing is due in 2027-04/);
  assert.throws(() => checkSkip(loan({skips: [{month: '2026-12'}]}), recs, ['2026-12'], '2026-12'), /already skipped/);
  assert.throws(() => checkSkip(loan({foreclosure: {month: '2027-01'}}), recs, ['2026-12'], '2026-12'), /foreclosed/);
  // Last month is still open (its payroll is run this month).
  assert.deepEqual(checkSkip(loan(), recs.slice(0, 4), ['2026-11'], '2026-12').months, ['2026-11']);
  const ok = checkSkip(loan(), recs, ['2027-01', '2026-12'], '2026-12');
  assert.deepEqual([ok.months, ok.pending, ok.endBefore, ok.endAfter], [['2026-12', '2027-01'], 70000, '2027-06', '2027-08']);
});

test("skip OTP: sent to the three Directors on CMLLHRBOT, kept only as a hash, replaces an open one, audited", async () => {
  const stored = loan({id: ID, employeeId: 'CMLL101', name: 'RAVI', site: 'Majri OB'});
  const {pool, statements} = database({stored, recoveries: fiveMonths()});
  const sent = [];
  const svc = createLoans(pool, {today: () => TODAY, otpCode: () => '123456', notify: async (_db, key, to, message) => sent.push({key, to, message})});
  await assert.rejects(svc.loanAction(admin, ID, {action: 'skipOtp', months: ['2026-12'], reason: ''}), /why the deduction is skipped/);
  const r = await svc.loanAction(admin, ID, {action: 'skipOtp', months: ['2026-12', '2027-01'], reason: 'Medical emergency'});
  assert.deepEqual([r.months, r.endAfter], [['2026-12', '2027-01'], '2027-08']);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['mohitchadda', 'manishchadda', 'rahulchadda']);
  assert.match(sent[0].message, /CMLL101 RAVI \(Majri OB\)/);
  assert.match(sent[0].message, /OTP: 123456 \(valid 15 min\)/);
  assert.match(sent[0].message, /Reason: Medical emergency/);
  const insert = writes(statements).find(s => /INSERT INTO hr_loan_skip_requests/.test(s.sql));
  assert.equal(insert.params[4], skipOtpHash(r.requestId, '123456'));
  assert.ok(!insert.params.includes('123456'), 'the OTP itself is never stored');
  const order = writes(statements).map(s => s.sql);
  assert.ok(order.findIndex(s => /SET status='REPLACED'/.test(s)) < order.findIndex(s => /INSERT INTO hr_loan_skip_requests/.test(s)));
  assert.ok(writes(statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === 'SKIP_OTP_REQUEST'));
});

const RID = '70000000-0000-4000-8000-000000000001';
const skipRequest = (extra = {}) => ({id: RID, months: ['2026-12'], reason: 'Medical emergency', otp_hash: skipOtpHash(RID, '123456'),
  expires_at: new Date(Date.now() + 60_000).toISOString(), attempts: 0, status: 'PENDING', requested_by: admin.actor, ...extra});
function skipDb(request, stored = loan({id: ID}), recoveries = fiveMonths()) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes('FROM hr_loan_skip_requests WHERE id')) return {rows: request ? [request] : []};
    if (sql.includes('FROM hr_loans l') && sql.includes('FOR UPDATE')) return {rows: [stored]};
    if (sql.includes('FROM hr_loan_recoveries')) return {rows: recoveries.map(r => ({...r, loanId: stored.id}))};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const enter = (pool, otp = '123456') => service(pool).loanAction(admin, ID, {action: 'skipVerify', requestId: RID, otp});

test('skip OTP entry: a wrong OTP counts a try; only the asking login, in time, with the newest OTP; the right one applies it', async () => {
  const wrong = skipDb(skipRequest());
  await assert.rejects(enter(wrong.pool, '111111'), /Wrong OTP \(4 attempts left\)/);
  assert.ok(wrong.statements.some(s => /SET attempts=attempts\+1/.test(s.sql)));
  assert.ok(wrong.statements.some(s => s.sql === 'COMMIT'), 'the wrong try is kept');
  assert.equal(wrong.statements.some(s => /UPDATE hr_loans SET skips/.test(s.sql)), false);
  await assert.rejects(enter(skipDb(skipRequest({requested_by: 'someone.else'})).pool), /Only the login that requested/);
  await assert.rejects(enter(skipDb(skipRequest({expires_at: '2026-01-01T00:00:00Z'})).pool), /expired/);
  await assert.rejects(enter(skipDb(skipRequest({status: 'REPLACED'})).pool), /newer OTP/);
  await assert.rejects(enter(skipDb(skipRequest({attempts: 5})).pool), /Too many wrong attempts/);
  await assert.rejects(enter(skipDb(null).pool), /Request the OTP first/);
  // The loan changed after the OTP was asked: December was recovered, so it can no longer be skipped.
  await assert.rejects(enter(skipDb(skipRequest(), loan({id: ID}), paid(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])).pool), /already recovered/);
  const ok = skipDb(skipRequest());
  const done = await enter(ok.pool);
  assert.deepEqual([done.months, done.endMonth], [['2026-12'], '2027-07']);
  const update = ok.statements.find(s => /UPDATE hr_loans SET skips/.test(s.sql));
  assert.deepEqual(JSON.parse(update.params[1]).map(s => [s.month, s.reason, s.approvedBy]), [['2026-12', 'Medical emergency', "Directors' OTP"]]);
  assert.ok(ok.statements.some(s => /SET status='APPROVED',otp_hash=NULL/.test(s.sql)));
  assert.ok(ok.statements.some(s => /hr_audit/.test(s.sql) && /SKIP_MONTHS/.test(s.sql)));
});

test('a skip not yet passed can be deducted again with a reason; a passed one stays', async () => {
  const un = database({stored: loan({id: ID, skips: [{month: '2027-01', reason: 'Medical', by: 'a', at: 't'}]}), recoveries: fiveMonths()});
  await assert.rejects(service(un.pool).loanAction(admin, ID, {action: 'undoSkip', month: '2027-01', reason: ''}), /deducted again/);
  await service(un.pool).loanAction(admin, ID, {action: 'undoSkip', month: '2027-01', reason: 'Employee asked'});
  const update = writes(un.statements).find(s => /UPDATE hr_loans SET skips/.test(s.sql));
  assert.ok(JSON.parse(update.params[1])[0].removedAt);
  assert.ok(writes(un.statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === 'UNDO_SKIP'));
  const past = database({stored: loan({id: ID, skips: [{month: '2026-10'}]}), recoveries: paid(['2026-07', '2026-08', '2026-09'])});
  await assert.rejects(service(past.pool).loanAction(admin, ID, {action: 'undoSkip', month: '2026-10', reason: 'Employee asked'}), /has passed/);
  await assert.rejects(service(un.pool).loanAction(admin, ID, {action: 'undoSkip', month: '2027-05', reason: 'Employee asked'}), /not skipped/);
});

test('Start saves the first deduction month and audit without recording a recovery', async () => {
  const stored = loan({id: ID});
  const {pool, statements} = database({stored});
  assert.deepEqual(await service(pool).loanAction(admin, ID, {action:'start',month:'2026-12'}), {started:true,month:'2026-12'});
  const update = writes(statements).find(s => /UPDATE hr_loans SET start_month/.test(s.sql));
  assert.equal(update.params[1], '2026-12');
  const plan = JSON.parse(update.params[2]);
  assert.ok(plan[0].startedAt);
  const started = {...stored,startMonth:update.params[1],plan};
  assert.equal(dueForMonth(started, [], '2026-11'), 0);
  assert.equal(dueForMonth(started, [], '2026-12'), 10000);
  assert.equal(loanSchedule(started, [], '2026-12').status, 'Active');
  assert.ok(writes(statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === 'START_EMI'));
  assert.equal(writes(statements).some(s => /INSERT INTO hr_loan_recoveries/.test(s.sql)), false);
  await assert.rejects(service(pool).loanAction(admin, ID, {action:'start',month:'2026-05'}), /issue month/);
  await assert.rejects(service(database({stored,recoveries:paid(['2026-07'])}).pool).loanAction(admin, ID, {action:'start',month:'2026-12'}), /already started/);
  await assert.rejects(service(database({stored:{...stored,plan:[{startedAt:'saved'}]}}).pool).loanAction(admin, ID, {action:'start',month:'2026-12'}), /already started/);
});

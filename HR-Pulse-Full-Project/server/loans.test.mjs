// Loan and Advances (owner, 1 Dec 2026): salary advance over 2 months, loan foreclosure, EMI change for the remaining months.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addMonth,checkLoanForm,createLoans,currentSites,dueForMonth,emiAt,loanSchedule,readLoanRecovery,recordPayrollRecovery} from './loans.mjs';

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
// Approval Master › Loan of the site (loan-flow.mjs): Office HR → RHR → Director.
const FLOW = {officeHr: ['officehr'], rhr: ['rhr1'], directors: ['dir1', 'dir2']};
function database({lines = [], stored = null, recoveries = [], flow = FLOW} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes('FROM lines')) return {rows: lines};
    if (sql.includes('FROM hr_loans l') && sql.includes('FOR UPDATE')) return {rows: stored ? [stored] : []};
    if (sql.includes('FROM hr_loan_recoveries')) return {rows: recoveries.map(r => ({...r, loanId: stored?.id}))};
    if (sql.includes("kind='sites'") && sql.includes('code,name')) return {rows: [{id: '30000000-0000-4000-8000-000000000001', code: 'WCL-MAJRI', name: 'Majri OB'}]};
    if (sql.includes("kind='loanFlows'")) return {rows: flow ? [{data: flow}] : []};
    if (sql.includes('hr_dat_otp_routes')) return {rows: []};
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

// Loan and Advances rebuild (owner, 15 Dec 2026): a loan counts under the person's current site in Employee Master.
const MAJRI = '30000000-0000-4000-8000-000000000001', SASTI = '30000000-0000-4000-8000-000000000002';
test('the current site: one live register line wins; a line that left counts only alone; two live sites keep the loan site', async () => {
  const rows = [
    {number: '101', siteId: MAJRI, site: 'Majri OB', status: 'LEFT', pri: 0}, {number: '101', siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE', pri: 0},
    {number: '202', siteId: MAJRI, site: 'Majri OB', status: 'LEFT', pri: 0},
    {number: '303', siteId: MAJRI, site: 'Majri OB', status: 'ACTIVE', pri: 0}, {number: '303', siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE', pri: 0},
    {number: '404', siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE', pri: 1},
    {number: '505', siteId: MAJRI, site: 'Majri OB', status: 'ACTIVE', pri: 0}, {number: '505', siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE', pri: 1}];
  const asked = [];
  const db = {query: async (sql, params) => { asked.push({sql, params}); return {rows}; }};
  const found = await currentSites(db, ['101', '202', '303', '404', '505', '606', '101'], new Map([['303', MAJRI]]));
  assert.deepEqual(asked[0].params[0], ['101', '202', '303', '404', '505', '606']);
  assert.match(asked[0].sql, /hr_employee_register_visible/);
  assert.deepEqual(found.get('101'), {siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE'});
  assert.deepEqual(found.get('202'), {siteId: MAJRI, site: 'Majri OB', status: 'LEFT'});
  assert.equal(found.get('303').siteId, MAJRI);
  assert.equal(found.get('404').siteId, SASTI);
  assert.equal(found.get('505').siteId, MAJRI, 'the register line is read before a person joined in HR Pulse');
  assert.equal(found.has('606'), false);
  assert.equal((await currentSites({query: async () => { throw new Error('canceling statement due to statement timeout'); }}, ['101'])).size, 0);
});

test('the list shows each loan at its current site; a login of the new site sees and changes a moved person\'s loan', async () => {
  const stored = {...loan({id: ID}), employeeId: 'CMLL101', name: 'RAVI', site: 'Majri OB', number: '101', siteId: MAJRI, recoveries: undefined};
  const other = {...stored, id: '60000000-0000-4000-8000-000000000009', employeeId: 'CMLL707', name: 'ELSEWHERE', number: '707', siteId: '30000000-0000-4000-8000-000000000003'};
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes("kind='sites' AND (lower(code)")) return {rows: [{id: SASTI}]};
    if (sql.includes('hr_employee_master_register r')) return {rows: [{number: '101', siteId: SASTI, site: 'Sasti OB', status: 'ACTIVE', pri: 0}]};
    if (sql.includes('FROM hr_loans l') && sql.includes('FOR UPDATE')) return {rows: [stored]};
    if (sql.includes('FROM hr_loans l')) return {rows: [stored, other]};
    if (sql.includes('FROM hr_loan_recoveries')) return {rows: []};
    return {rows: [], rowCount: 1};
  }};
  const pool = {connect: async () => db, query: db.query};
  const sasti = {actor: 'sasti-hr', permissions: {hrDesktopAccess: ['Payroll Management'], site: ['Sasti OB']}};
  const list = await service(pool).loans(sasti, new URLSearchParams());
  assert.equal(list.salaryMonth, '2026-11');
  assert.deepEqual(list.loans.map(l => [l.name, l.site, l.currentSite]), [['RAVI', 'Majri OB', 'Sasti OB']]);
  assert.equal('siteId' in list.loans[0] || 'number' in list.loans[0], false);
  const done = await service(pool).loanAction(sasti, ID, {action: 'emi', from: '2026-12', emi: 5000, reason: 'Employee request'});
  assert.equal(done.changed, true);
  const elsewhere = {...db, query: async (sql, params) => sql.includes('FOR UPDATE') ? {rows: [other]} : db.query(sql, params)};
  await assert.rejects(service({connect: async () => elsewhere, query: elsewhere.query}).loanAction(sasti, other.id, {action: 'cancel', reason: 'Wrong entry'}), /not in your sites/);
});

test('the list sends what last month\'s salary sheet takes and has not recorded, even after cash taken this month', async () => {
  const stored = {...loan({id: ID}), number: '101', siteId: MAJRI};
  const recs = [...paid(['2026-07', '2026-08', '2026-09', '2026-10']).map(r => ({...r, loanId: ID})), {id: 'c', loanId: ID, month: '2026-12', amount: 5000, source: 'Cash', ref: 'R', note: '', addedBy: 'hr', addedAt: '2026-12-14T06:00:00Z'}];
  const db = {release() {}, query: async sql => sql.includes('FROM hr_loans l') ? {rows: [stored]} : sql.includes('FROM hr_loan_recoveries') ? {rows: recs} : {rows: []}};
  const list = await createLoans({connect: async () => db, query: db.query}, {today: () => '2026-12-15'}).loans(admin, new URLSearchParams());
  assert.equal(list.loans[0].inSalarySheet, 10000);
});

/* Approval Master › Loan (owner, 15 Dec 2026: "office HR to RHR to Director"). */
const outbox = statements => statements.filter(s => /INSERT INTO hr_telegram_outbox/.test(s.sql)).map(s => s.params[1]);
const waitingLoan = (status, extra = {}) => saved({approvalStatus: status, addedBy: 'officehr', approval: {route: FLOW, raisedBy: 'officehr', trail: [{step: 'OFFICE_HR', action: 'Raised by Office HR', by: 'officehr', at: '2026-12-15T05:00:00Z'}]}, ...extra});
const line101 = {id: 'r1', site_id: '30000000-0000-4000-8000-000000000001', site_name: 'Majri OB', name: 'RAVI', data: {employeeId: 'CMLL101', designation: 'FITTER', status: 'ACTIVE'}};

test('a new entry waits for Office HR, or goes straight to the RHR when the site Office HR saves it; only the next step is told', async () => {
  const other = database({lines: [line101]});
  const a = await service(other.pool).addLoan(admin, {employeeId: 'CMLL101', ...form()});
  assert.deepEqual([a.approvalStatus, a.waitingFor, a.approvers], ['OFFICE_HR', 'Office HR', ['officehr']]);
  const insert = writes(other.statements).find(s => /INSERT INTO hr_loans/.test(s.sql));
  assert.equal(insert.params[20], 'OFFICE_HR');
  assert.deepEqual(JSON.parse(insert.params[21]).route, FLOW);
  assert.deepEqual(outbox(other.statements), ['officehr']);
  const office = database({lines: [line101]});
  const b = await service(office.pool).addLoan({...admin, actor: 'OfficeHR'}, {employeeId: 'CMLL101', ...form()});
  assert.equal(b.approvalStatus, 'RHR');
  assert.deepEqual(outbox(office.statements), ['rhr1']);
  // A site whose route is not complete cannot send a loan.
  const none = database({lines: [line101], flow: {officeHr: [], rhr: ['rhr1'], directors: ['dir1']}});
  await assert.rejects(service(none.pool).addLoan(admin, {employeeId: 'CMLL101', ...form()}), /Approval Master › Loan first \(Office HR missing\)/);
});

test('RHR then Director approve; nobody else, not the raiser; a reject needs a reason', async () => {
  const rhr = database({stored: waitingLoan('RHR')});
  const director = {actor: 'dir1', permissions: {hrDesktopAccess: []}};
  await assert.rejects(service(rhr.pool).loanAction(director, ID, {action: 'approve'}), /waiting for RHR/);
  await assert.rejects(service(rhr.pool).loanAction({actor: 'rhr1'}, ID, {action: 'reject', remark: 'no'}), /why it is rejected/);
  const r = await service(rhr.pool).loanAction({actor: 'rhr1'}, ID, {action: 'approve', remark: 'ok'});
  assert.equal(r.status, 'DIRECTOR');
  const update = writes(rhr.statements).find(s => /SET approval_status/.test(s.sql));
  assert.equal(update.params[1], 'DIRECTOR');
  assert.deepEqual(JSON.parse(update.params[2]).trail.at(-1).by, 'rhr1');
  assert.deepEqual(outbox(rhr.statements).sort(), ['dir1', 'dir2']);
  const top = database({stored: waitingLoan('DIRECTOR')});
  const d = await service(top.pool).loanAction(director, ID, {action: 'approve'});
  assert.deepEqual([d.status, d.statusText], ['APPROVED', 'Approved']);
  assert.ok(writes(top.statements).some(s => /hr_audit/.test(s.sql) && s.params[1] === 'APPROVE'));
  // The one who raised it never approves it, even when listed at the step.
  const own = database({stored: waitingLoan('DIRECTOR', {approval: {route: {...FLOW, directors: ['officehr', 'dir1']}, raisedBy: 'officehr', trail: []}})});
  await assert.rejects(service(own.pool).loanAction({actor: 'officehr'}, ID, {action: 'approve'}), /You raised this/);
  const no = database({stored: waitingLoan('RHR')});
  const rej = await service(no.pool).loanAction({actor: 'rhr1'}, ID, {action: 'reject', remark: 'Too many loans running'});
  assert.equal(rej.status, 'REJECTED');
  assert.deepEqual(outbox(no.statements), ['officehr']);
  const done = database({stored: saved({approvalStatus: 'APPROVED'})});
  await assert.rejects(service(done.pool).loanAction({actor: 'rhr1'}, ID, {action: 'approve'}), /already approved/);
});

test('nothing is deducted or recovered before the Director approves; an amount edit sends it again', async () => {
  assert.equal(dueForMonth(waitingLoan('DIRECTOR'), [], '2026-07'), 0);
  assert.equal(dueForMonth(saved({approvalStatus: 'APPROVED'}), [], '2026-07'), 10000);
  assert.equal(dueForMonth(saved(), [], '2026-07'), 10000);
  assert.equal(loanSchedule(waitingLoan('RHR'), [], '2026-12').status, 'Waiting for RHR');
  const pending = database({stored: waitingLoan('RHR')});
  await assert.rejects(service(pending.pool).loanAction(admin, ID, {action: 'recover', month: '2026-12', amount: 100, mode: 'Cash'}), /not approved yet \(Waiting for RHR\)/);
  await assert.rejects(service(pending.pool).loanAction(admin, ID, {action: 'emi', from: '2026-12', emi: 5000, reason: 'Employee request'}), /not approved yet/);
  const approved = saved({approvalStatus: 'APPROVED', startMonth: '2026-12', issueDate: '2026-11-28', sanctionDate: '2026-11-25', plan: [{from: '2026-12', emi: 10000}]});
  const edit = database({stored: approved});
  const r = await service(edit.pool).loanAction(admin, ID, asForm(approved, {amount: 60000, emi: '', instalments: 6}));
  assert.equal(r.approvalStatus, 'OFFICE_HR');
  const again = writes(edit.statements).find(s => /SET approval_status/.test(s.sql));
  assert.equal(again.params[1], 'OFFICE_HR');
  // Purpose only: stays approved.
  const words = database({stored: approved});
  const w = await service(words.pool).loanAction(admin, ID, asForm(approved, {purpose: 'House repair'}));
  assert.equal(w.approvalStatus, undefined);
  assert.equal(writes(words.statements).some(s => /SET approval_status/.test(s.sql)), false);
});

test('an approver without Payroll Management lists only the entries waiting for them', async () => {
  const mine = {...waitingLoan('DIRECTOR'), number: '101', siteId: null}, other = {...saved({id: 'x2', approvalStatus: 'APPROVED'}), number: '102', siteId: null};
  const db = {release() {}, query: async sql => sql.includes('FROM hr_loans l') ? {rows: [mine, other]} : {rows: []}};
  const pool = {connect: async () => db, query: db.query};
  const list = await createLoans(pool, {today: () => TODAY}).loans({actor: 'dir2', permissions: {hrDesktopAccess: []}}, new URLSearchParams());
  assert.deepEqual([list.approverOnly, list.loans.map(l => [l.id, l.canDecide])], [true, [[ID, true]]]);
  await assert.rejects(createLoans(pool, {today: () => TODAY}).loans({actor: 'nobody', permissions: {hrDesktopAccess: []}}, new URLSearchParams()), /Payroll Management/);
});

/* Telegram buttons (owner, 15 Dec 2026: "add telegram approve buttons for loan approval too"). */
const markups = statements => statements.filter(s => /INSERT INTO hr_telegram_outbox/.test(s.sql)).map(s => s.params[4] && JSON.parse(s.params[4]));
const tapping = (stored, closed = []) => {
  const base = database({stored});
  const query = async (sql, params) => sql.includes('FROM hr_loans l') && !sql.includes('FOR UPDATE') ? {rows: stored ? [stored] : []} : base.pool.query(sql, params);
  const loans = createLoans({connect: base.pool.connect, query}, {today: () => TODAY, closeMessages: async (_pool, input) => { closed.push(input); }});
  return {loans, statements: base.statements, closed};
};
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('a step message carries Approve / Reject of that step and round; a tap decides by the same rules and closes the messages', async () => {
  const other = database({lines: [line101]});
  await service(other.pool).addLoan(admin, {employeeId: 'CMLL101', ...form()});
  const [markup] = markups(other.statements);
  assert.match(markup.inline_keyboard[0][0].callback_data, /^ln:a:[0-9a-f-]{36}:O:1$/);
  assert.match(markup.inline_keyboard[0][1].callback_data, /^ln:r:[0-9a-f-]{36}:O:1$/);
  assert.ok(markup.inline_keyboard[0].every(b => b.callback_data.length <= 64));
  assert.equal(markup.inline_keyboard[1][0].text, 'Open Loan and Advances');
  const key = other.statements.find(s => /INSERT INTO hr_telegram_outbox/.test(s.sql)).params[0];
  assert.match(key, /^loan:[0-9a-f-]{36}:ask:OFFICE_HR:\d+$/);

  // RHR taps Approve: decided as in HR Pulse, the Directors get their buttons, the RHR messages are closed.
  const rhr = tapping(waitingLoan('RHR'));
  const r = await rhr.loans.loanTap('RHR1', `ln:a:${ID}:R:1`);
  assert.match(r.text, /approved\. Sent to Director/);
  assert.equal(writes(rhr.statements).find(s => /SET approval_status/.test(s.sql)).params[1], 'DIRECTOR');
  assert.ok(markups(rhr.statements).every(m => m.inline_keyboard[0][0].callback_data === `ln:a:${ID}:D:2`));
  await settle();
  assert.equal(rhr.closed[0].like, `loan:${ID}:ask:RHR:%`);
  assert.match(rhr.closed[0].note, /^✅ Approved by rhr1 \(RHR\) .*Sent to Director\./);

  // Reject asks once more; Back puts the buttons back; Yes, reject saves the reason.
  const no = tapping(waitingLoan('RHR'));
  const ask = await no.loans.loanTap('rhr1', `ln:r:${ID}:R:1`);
  assert.equal(ask.markup.inline_keyboard[0][0].callback_data, `ln:R:${ID}:R:1`);
  assert.equal(writes(no.statements).some(s => /SET approval_status/.test(s.sql)), false);
  assert.equal((await no.loans.loanTap('rhr1', `ln:b:${ID}:R:1`)).markup.inline_keyboard[0][0].callback_data, `ln:a:${ID}:R:1`);
  assert.match((await no.loans.loanTap('rhr1', `ln:R:${ID}:R:1`)).text, /rejected/);
  const update = writes(no.statements).find(s => /SET approval_status/.test(s.sql));
  assert.equal(update.params[1], 'REJECTED');
  assert.equal(JSON.parse(update.params[2]).trail.at(-1).remark, 'Rejected on Telegram');

  // Somebody not at the step is refused with HR Pulse's words; an old message (step or round of before) changes nothing.
  const wrong = tapping(waitingLoan('RHR'));
  assert.match((await wrong.loans.loanTap('dir1', `ln:a:${ID}:R:1`)).text, /not listed at that step/);
  assert.match((await wrong.loans.loanTap('rhr1', `ln:a:${ID}:O:1`)).text, /^Already decided/);
  assert.match((await wrong.loans.loanTap('rhr1', `ln:a:${ID}:R:0`)).text, /^Already decided/);
  assert.equal(writes(wrong.statements).some(s => /SET approval_status/.test(s.sql)), false);
  assert.match((await wrong.loans.loanTap('rhr1', 'ln:a:bad')).text, /Unknown action/);
  // The Director's tap is final.
  const top = tapping(waitingLoan('DIRECTOR'));
  assert.match((await top.loans.loanTap('dir2', `ln:a:${ID}:D:1`)).text, /Final: it is deducted/);
});

test('an edit that sends the loan again, and a cancel, close the earlier messages', async () => {
  const approved = saved({approvalStatus: 'APPROVED', startMonth: '2026-12', issueDate: '2026-11-28', sanctionDate: '2026-11-25', plan: [{from: '2026-12', emi: 10000}]});
  const edit = tapping(approved);
  await edit.loans.loanAction(admin, ID, asForm(approved, {amount: 60000, emi: '', instalments: 6}));
  await settle();
  const sent = edit.statements.find(s => /INSERT INTO hr_telegram_outbox/.test(s.sql)).params[0];
  assert.deepEqual([edit.closed[0].like, edit.closed[0].except], [`loan:${ID}:ask:%`, sent]);
  assert.match(edit.closed[0].note, /sent for approval again/);
  const cancel = tapping(waitingLoan('RHR'));
  await cancel.loans.loanAction(admin, ID, {action: 'cancel', reason: 'Entered twice'});
  await settle();
  assert.match(cancel.closed[0].note, /^🚫 Cancelled by payroll-head/);
});

test('delete removes a line with nothing recovered for good; the audit keeps it; its approval messages are closed', async () => {
  const recovered = database({stored: loan({id: ID}), recoveries: paid(['2026-07'], 10000, 'Cash')});
  await assert.rejects(service(recovered.pool).loanAction(admin, ID, {action: 'delete', reason: 'Entered twice'}), /cannot be deleted/);
  assert.equal(recovered.statements.some(s => /^\s*DELETE/i.test(s.sql)), false);
  const stored = {...loan({id: ID}), number: '17820', siteId: '30000000-0000-4000-8000-000000000001'};
  const nothing = database({stored});
  await assert.rejects(service(nothing.pool).loanAction(admin, ID, {action: 'delete', reason: 'no'}), /why it is deleted/);
  const closed = [];
  const fresh = database({stored, recoveries: [{id: 'old', month: '2026-08', amount: 500, source: 'Opening (import)', removedAt: '2026-12-02T00:00:00Z'}]});
  const done = await createLoans(fresh.pool, {today: () => TODAY, closeMessages: async (_pool, input) => { closed.push(input); }})
    .loanAction(admin, ID, {action: 'delete', reason: 'Entered twice'});
  assert.deepEqual(done, {deleted: true});
  const deletes = fresh.statements.filter(s => /^\s*DELETE/i.test(s.sql));
  assert.deepEqual(deletes.map(s => [s.sql, s.params[0]]), [['DELETE FROM hr_loan_recoveries WHERE loan_id=$1', ID], ['DELETE FROM hr_loans WHERE id=$1', ID]]);
  const audit = fresh.statements.find(s => /INSERT INTO hr_audit/.test(s.sql));
  assert.equal(audit.params[1], 'DELETE');
  assert.equal(audit.params[3].reason, 'Entered twice');
  assert.equal(audit.params[3].loan.amount, 120000);
  assert.equal(audit.params[3].recoveries.length, 1);
  await settle();
  assert.match(closed[0].note, /^🗑️ Deleted by payroll-head/);
  await assert.rejects(service(database().pool).loanAction(admin, ID, {action: 'delete', reason: 'Entered twice'}), /not in your sites/);
  const cancelled = database({stored: {...stored, cancelledAt: '2026-12-01T00:00:00Z'}});
  await assert.rejects(service(cancelled.pool).loanAction(admin, ID, {action: 'delete', reason: 'Entered twice'}), /is cancelled/);
});

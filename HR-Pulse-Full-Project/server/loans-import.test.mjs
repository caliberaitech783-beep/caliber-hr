// Loan and Advances › Import from Excel (owner, 1 Dec 2026: "add import from excel for old loan entries").
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLoanImport,loanTypeOf,monthOf,openingRecoveries,readLoanLine,rupeesOf,OPENING_SOURCE} from './loans-import.mjs';
import {dueForMonth,loanSchedule} from './loans.mjs';

const TODAY = '2026-12-01';
const sheet = (extra = {}) => ({line: 2, employeeId: 'CMLL101', employeeName: '', type: 'Loan', purpose: 'Medical', sanctionDate: '2026-06-15', issueDate: '2026-06-20',
  amount: '1,20,000', instalments: '12', emi: '', startMonth: 'Jul 2026', firstPart: '', recovered: '50000', instalmentsRecovered: '', nextDue: '', remarks: '', ...extra});

test('amounts, months and types are read as HR types them', () => {
  assert.deepEqual(['120000', '1,20,000', '₹1,20,000.50', 'Rs. 500', '', 'ten'].map(rupeesOf), [120000, 120000, 120000.5, 500, 0, NaN]);
  assert.deepEqual(['2026-07', '2026-07-01', 'Jul 2026', 'July-2026', "Jul'26", '07-2026', '7/2026', '01-07-2026', '2026-13', 'soon'].map(monthOf),
    ['2026-07', '2026-07', '2026-07', '2026-07', '2026-07', '2026-07', '2026-07', '2026-07', '', '']);
  assert.deepEqual(['', 'loan', 'ADVANCE', 'Salary Advance', 'salary-advance', 'gift'].map(loanTypeOf), ['Loan', 'Loan', 'Advance', 'Salary Advance', 'Salary Advance', '']);
});

test('what was already recovered becomes opening recoveries at the EMI, from the first month', () => {
  const r = readLoanLine(sheet(), TODAY);
  assert.equal(r.form.emi, 10000);
  assert.deepEqual(r.opening, ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(month => ({month, amount: 10000})));
  // Payroll then carries on from December with ₹70,000 pending.
  const recs = r.opening.map((o, i) => ({id: 'o' + i, ...o, source: OPENING_SOURCE}));
  const loan = {...r.form, plan: [{from: r.form.startMonth, emi: r.form.emi}], foreclosure: null, cancelledAt: null};
  assert.equal(dueForMonth(loan, recs, '2026-12'), 10000);
  assert.equal(loanSchedule(loan, recs, '2026-12').pending, 70000);
  assert.deepEqual(openingRecoveries({...r.form}, 25000).map(o => o.amount), [10000, 10000, 5000]);
  const sa = readLoanLine(sheet({type: 'Salary Advance', amount: '15000', instalments: '', firstPart: '9000', startMonth: 'Nov 2026', recovered: '9000', issueDate: '2026-11-01', sanctionDate: '2026-11-01'}), TODAY);
  assert.deepEqual([sa.form.firstPart, sa.form.instalments], [9000, 2]);
  assert.deepEqual(sa.opening, [{month: '2026-11', amount: 9000}]);
});

test('the old tracker\'s CSV: Next due less Instalments deducted gives the first deduction month', () => {
  const r = readLoanLine(sheet({startMonth: '', nextDue: '2026-12', instalmentsRecovered: '5', emi: '10000', instalments: '12'}), TODAY);
  assert.equal(r.form.startMonth, '2026-07');
  // A tracker salary advance: Total instalments 2 and its Instalment is the first part.
  const sa = readLoanLine(sheet({type: 'Salary Advance', amount: '15000', instalments: '2', emi: '7500', startMonth: '2026-12', recovered: '0', issueDate: '2026-11-28', sanctionDate: '2026-11-28'}), TODAY);
  assert.deepEqual([sa.form.firstPart, sa.form.instalments], [7500, 2]);
});

test('a line that cannot be read says why', () => {
  const held = (extra, pattern) => assert.match(readLoanLine(sheet(extra), TODAY).reason, pattern);
  held({employeeId: ''}, /No Employee ID/);
  held({employeeId: 'CMLL6665/1'}, /not a CMPL \/ CMLL number/);
  held({employeeId: 'KSR9341'}, /not a CMPL \/ CMLL number/);
  held({type: 'Gift'}, /must be Loan, Advance or Salary Advance/);
  held({amount: 'lots'}, /Amount is not an amount/);
  held({issueDate: '31-02-2026', sanctionDate: ''}, /not a date/);
  held({startMonth: ''}, /No first deduction month/);
  held({startMonth: 'someday'}, /is not a month/);
  held({recovered: '130000'}, /more than the amount/);
  held({recovered: '90000'}, /runs to 2027-03, after this month/);
  held({instalments: '0'}, /number of instalments/);
});

const admin = {actor: 'payroll-head', permissions: {hrDesktopAccess: ['Payroll Management']}};
const person = (employeeId, name, extra = {}) => ({number: employeeId.replace(/\D/g, '').replace(/^0+/, ''), site_id: '30000000-0000-4000-8000-000000000001',
  site_name: 'Majri OB', name, data: {employeeId, name, designation: 'FITTER', status: 'ACTIVE', ...extra}});
const savedLoan = (extra = {}) => ({id: '50000000-0000-4000-8000-000000000001', employee_number: '101', site_id: '30000000-0000-4000-8000-000000000001',
  type: 'Loan', amount: 120000, sanctionDate: '2026-06-15', issueDate: '2026-06-20', startMonth: '2026-07', instalments: 12, emi: 10000, firstPart: 10000,
  plan: [{from: '2026-07', emi: 10000}], foreclosure: null, ...extra});
function database({people = [], loans = [], recoveries = []} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes('FROM lines')) return {rows: people};
    if (sql.includes('FROM hr_loans')) return {rows: loans};
    if (sql.includes('FROM hr_loan_recoveries')) return {rows: recoveries};
    if (sql.includes('FROM hr_records')) return {rows: []};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const service = pool => createLoanImport(pool, {today: () => TODAY});

test('check places each line in Employee Master and holds what cannot be imported; nothing is written', async () => {
  const {pool, statements} = database({people: [person('CMLL101', 'RAVI SHARMA'), person('CMLL102', 'LEFT ONE', {status: 'LEFT'}), person('CMLL103', 'A'), person('CMLL103', 'B')],
    loans: [savedLoan({type: 'Advance', amount: 5000, instalments: 1, emi: 5000, firstPart: 5000})]});
  const {lines} = await service(pool).importLoans(admin, {lines: [
    sheet({employeeId: 'CMPL0101'}), sheet({line: 3}), sheet({line: 4, employeeId: 'CMLL102'}), sheet({line: 5, employeeId: 'CMLL103'}), sheet({line: 6, employeeId: 'CMLL999'}),
    sheet({line: 7, employeeName: 'SOMEONE ELSE'}), sheet({line: 8, type: 'Advance', amount: '5000', instalments: '1', recovered: ''}), sheet({line: 9, type: 'Gift'})]});
  assert.deepEqual(lines.map(l => [l.line, l.ok]), [[2, true], [3, false], [4, false], [5, false], [6, false], [7, false], [8, true], [9, false]]);
  assert.deepEqual([lines[0].employeeCode, lines[0].employeeName, lines[0].pending, lines[0].endMonth], ['CMLL101', 'RAVI SHARMA', 70000, '2027-06']);
  assert.match(lines[1].reason, /earlier line of the file/);
  assert.match(lines[2].reason, /has left/);
  assert.match(lines[3].reason, /more than one line/);
  assert.match(lines[4].reason, /not in Employee Master/);
  assert.match(lines[5].reason, /SOMEONE ELSE/);
  // A loan already saved is overwritten, not added again (owner, 4 Dec 2026).
  assert.deepEqual([lines[0].action, lines[6].action], ['New', 'Unchanged']);
  assert.equal(lines.some(l => '_save' in l), false);
  assert.equal(statements.some(s => /^\s*INSERT/i.test(s.sql)), false);
});

test('apply saves each loan with its opening recoveries and audit, all or nothing', async () => {
  const {pool, statements} = database({people: [person('CMLL101', 'RAVI SHARMA')]});
  const done = await service(pool).importLoans(admin, {apply: true, file: 'old-loans.xlsx', lines: [sheet()]});
  assert.deepEqual(done, {imported: 1, overwritten: 0, unchanged: 0, recovered: 50000, amount: 120000});
  const loan = statements.find(s => /INSERT INTO hr_loans/.test(s.sql));
  assert.deepEqual([loan.params[1], loan.params[8], loan.params[12], loan.params[13], loan.params[15]], ['101', 'Loan', 120000, '2026-07', 10000]);
  const opening = statements.filter(s => /INSERT INTO hr_loan_recoveries/.test(s.sql));
  assert.deepEqual(opening.map(s => [s.params[2], s.params[3], s.params[4]]), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(m => [m, 10000, OPENING_SOURCE]));
  const audit = statements.find(s => /hr_audit/.test(s.sql));
  assert.deepEqual([audit.params[2].file, audit.params[2].recovered], ['old-loans.xlsx', 50000]);
  assert.ok(statements.some(s => s.sql === 'COMMIT'));
  // One held line stops the whole file.
  const held = database({people: [person('CMLL101', 'RAVI SHARMA')]});
  await assert.rejects(service(held.pool).importLoans(admin, {apply: true, lines: [sheet(), sheet({line: 3, employeeId: 'CMLL999'})]}), /Line 3: .*nothing was imported/);
  assert.equal(held.statements.some(s => /INSERT INTO hr_loans/.test(s.sql)), false);
  assert.ok(held.statements.some(s => s.sql === 'ROLLBACK'));
});

test('only Payroll Management imports, 1 to 500 lines', async () => {
  const {pool} = database();
  await assert.rejects(service(pool).importLoans({actor: 'x', permissions: {hrDesktopAccess: ['Employee Master']}}, {lines: [sheet()]}), /Payroll Management/);
  await assert.rejects(service(pool).importLoans(admin, {lines: []}), /1 to 500/);
  await assert.rejects(service(pool).importLoans(admin, {lines: Array.from({length: 501}, (_, i) => sheet({line: i + 2}))}), /1 to 500/);
});

// The loan report (owner, 1 Dec 2026: "identify this file and update the loan and salary advance ... make it correct date
// fetch in salary after processing"): one column per month with what was deducted; Nov 26 not deducted yet.
const report = (extra = {}) => ({line: 2, employeeId: 'CMPL3306', employeeName: 'RUPESH SURENDRA UPADHYAY - CMPL3306', type: 'SALARY ADVANCE', purpose: '',
  sanctionDate: '2025-03-13', issueDate: '', amount: '130000', instalments: '26', emi: '5000', startMonth: '2025-03-30', firstPart: '', recovered: '',
  instalmentsRecovered: '', nextDue: '', remarks: '', sheetStatus: 'ACTIVE',
  months: Object.fromEntries(Array.from({length: 20}, (_, i) => [addMonthTest('2025-03', i), '5000'])), ...extra});
const addMonthTest = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return `${y}-${String(m).padStart(2, '0')}`; };

test('the loan report: month columns are the recoveries, the first deducted month starts it, and the next salary month is November', () => {
  const r = readLoanLine(report(), TODAY);
  assert.equal(r.wanted.employeeName, 'RUPESH SURENDRA UPADHYAY');
  assert.deepEqual([r.form.type, r.form.instalments, r.form.emi, r.form.startMonth], ['Salary Advance', 26, 5000, '2025-03']);
  assert.equal(r.opening.length, 20);
  assert.deepEqual([r.opening[0], r.opening.at(-1)], [{month: '2025-03', amount: 5000}, {month: '2026-10', amount: 5000}]);
  assert.equal(r.recovered, 100000);
  // After the import, payroll of November 2026 (processed in December) takes the next instalment.
  const loan = {...r.form, plan: [{from: r.form.startMonth, emi: r.form.emi}], foreclosure: null, cancelledAt: null};
  const recs = r.opening.map((o, i) => ({id: 'o' + i, ...o, source: OPENING_SOURCE}));
  assert.equal(dueForMonth(loan, recs, '2026-11'), 5000);
  const s = loanSchedule(loan, recs, '2026-12');
  assert.deepEqual([s.next.month, s.next.amount, s.pending, s.endMonth], ['2026-11', 5000, 30000, '2027-04']);
  // The sheet's start date is wrong on many lines: the month columns win, and say so.
  const moved = readLoanLine(report({startMonth: '2026-01-31', months: {'2025-01': '7000', '2025-02': '7000'}, amount: '21000', instalments: '3', emi: '7000', sanctionDate: '2025-01-15'}), TODAY);
  assert.equal(moved.form.startMonth, '2025-01');
  assert.match(moved.notes.join(), /First deduction 2025-01 from the month columns \(the sheet's start date says 2026-01\)/);
});

test('the loan report: not started yet, cleared, over-recovered, typed twice and inactive', () => {
  // Sanctioned in October, nothing deducted: the November salary; sanctioned in November: December.
  assert.equal(readLoanLine(report({sanctionDate: '2026-10-01', startMonth: '', months: {}}), TODAY).form.startMonth, '2026-11');
  assert.equal(readLoanLine(report({sanctionDate: '2026-11-17', startMonth: '', months: {}}), TODAY).form.startMonth, '2026-12');
  // An old advance never deducted waits for the open month, not its sanction month.
  assert.equal(readLoanLine(report({sanctionDate: '2026-04-15', startMonth: '', months: {}}), TODAY).form.startMonth, '2026-11');
  assert.equal(readLoanLine(report({amount: '100000'}), TODAY).reason, 'Fully recovered: nothing pending');
  assert.match(readLoanLine(report({amount: '100000.70', emi: '3846.18'}), TODAY).reason, /Fully recovered \(0\.7 left from rounding\)/);
  assert.match(readLoanLine(report({amount: '90000'}), TODAY).reason, /Recovered 100000, 10000 more than the amount 90000: refund or adjust it by hand/);
  assert.equal(readLoanLine(report({employeeId: 'CMPLCMPL3306'}), TODAY).wanted.employeeCode, 'CMPL3306');
  assert.match(readLoanLine(report({employeeId: 'KSR9341'}), TODAY).reason, /not a CMPL \/ CMLL number/);
  assert.deepEqual(readLoanLine(report({sheetStatus: 'INACTIVE'}), TODAY).notes, ['INACTIVE in the sheet']);
  // A deduction typed in December or later is left to payroll.
  const ahead = readLoanLine(report({months: {...report().months, '2026-12': '5000'}}), TODAY);
  assert.equal(ahead.recovered, 100000);
  assert.match(ahead.notes.join(), /Months from 2026-12 in the sheet are left to payroll/);
});

test('another spelling of the name is a note; a name with no word in common is held', async () => {
  const {pool} = database({people: [person('CMPL3306', 'VRUKSHANT GHONGE')]});
  const {lines} = await service(pool).importLoans(admin, {lines: [report({employeeName: 'OP VRUKSHANT GHONGE'}), report({line: 3, employeeName: 'SOMEONE ELSE', amount: '140000'})]});
  assert.deepEqual([lines[0].ok, lines[0].note, lines[0].nextMonth, lines[0].nextAmount], [true, 'Name in the sheet: OP VRUKSHANT GHONGE', '2026-11', 5000]);
  assert.equal(lines[1].ok, false);
  assert.match(lines[1].reason, /SOMEONE ELSE/);
});

// Overwrite (owner, 4 Dec 2026: "don't do duplicate or multiple if it is present just overwrite it").
const opening = (month, amount, extra = {}) => ({id: `6000000${month.replace('-', '')}-0000-4000-8000-000000000000`.slice(0, 36), loanId: savedLoan().id, month, amount, source: OPENING_SOURCE, ...extra});

test('a saved loan of the same person, type and issue date is overwritten: payroll months stay, the rest is the sheet', async () => {
  // Saved on 1 Dec with July to September recovered; payroll has since taken October; HR recorded cash for August by hand.
  const recoveries = [opening('2026-07', 10000), opening('2026-08', 10000), opening('2026-09', 10000),
    {...opening('2026-10', 10000), id: '70000000-0000-4000-8000-000000000001', source: 'Payroll'}, {...opening('2026-08', 2000), id: '70000000-0000-4000-8000-000000000002', source: 'Cash'}];
  const {pool, statements} = database({people: [person('CMLL101', 'RAVI SHARMA')], loans: [savedLoan({amount: 100000, plan: [{from: '2026-07', emi: 10000}, {from: '2026-09', emi: 8000}]})], recoveries});
  // The sheet: ₹1,20,000 with July to November at ₹10,000 (the file's October is payroll's, so it is not added again).
  const line = sheet({recovered: '50000'});
  const {lines} = await service(pool).importLoans(admin, {lines: [line]});
  assert.deepEqual([lines[0].ok, lines[0].action, lines[0].recovered, lines[0].pending], [true, 'Overwrite', 50000, 70000]);
  assert.match(lines[0].change, /amount 100000 → 120000/);
  assert.match(lines[0].change, /EMI changes replaced/);
  assert.match(lines[0].note, /Payroll already recovered 2026-10: kept/);
  const done = await service(pool).importLoans(admin, {apply: true, file: 'loan.xlsx', lines: [line]});
  assert.deepEqual(done, {imported: 0, overwritten: 1, unchanged: 0, recovered: 50000, amount: 120000});
  assert.equal(statements.some(s => /INSERT INTO hr_loans/.test(s.sql)), false);
  const update = statements.find(s => /UPDATE hr_loans SET/.test(s.sql));
  assert.deepEqual([update.params[0], update.params[4], update.params[5], update.params[7], JSON.parse(update.params[9]).length], [savedLoan().id, 120000, '2026-07', 10000, 1]);
  const removed = statements.find(s => /UPDATE hr_loan_recoveries SET removed_by/.test(s.sql));
  assert.equal(removed.params[0].length, 4);
  assert.ok(!removed.params[0].includes('70000000-0000-4000-8000-000000000001'));
  assert.match(removed.params[2], /Overwritten by Excel import \(loan\.xlsx\)/);
  const added = statements.filter(s => /INSERT INTO hr_loan_recoveries/.test(s.sql)).map(s => s.params[2]);
  assert.deepEqual(added, ['2026-07', '2026-08', '2026-09', '2026-11']);
  assert.ok(statements.some(s => /'IMPORT_OVERWRITE'/.test(s.sql)));
  assert.ok(statements.some(s => /FROM hr_loans .* FOR UPDATE/s.test(s.sql)));
});

test('the same file again changes nothing; a cleared line closes the saved loan; a foreclosure is held', async () => {
  const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  const same = database({people: [person('CMLL101', 'RAVI SHARMA')], loans: [savedLoan()], recoveries: months.map(m => opening(m, 10000))});
  const again = await service(same.pool).importLoans(admin, {apply: true, lines: [sheet()]});
  assert.deepEqual([again.unchanged, again.overwritten, again.imported], [1, 0, 0]);
  assert.equal(same.statements.some(s => /^\s*(INSERT|UPDATE)/i.test(s.sql)), false);
  // The loan report says the advance is cleared: the saved line takes the last months and closes.
  const cleared = report({employeeId: 'CMLL101', employeeName: '', amount: '100000'});
  const saved = savedLoan({type: 'Salary Advance', amount: 100000, sanctionDate: '2025-03-13', issueDate: '2025-03-13', startMonth: '2025-03', instalments: 26, emi: 5000, firstPart: 5000});
  const full = database({people: [person('CMLL101', 'RAVI SHARMA')], loans: [saved], recoveries: [opening('2025-03', 5000)]});
  const {lines} = await service(full.pool).importLoans(admin, {lines: [cleared]});
  assert.deepEqual([lines[0].ok, lines[0].action, lines[0].pending], [true, 'Overwrite', 0]);
  // Without a saved loan, a cleared line is still not imported.
  const none = database({people: [person('CMLL101', 'RAVI SHARMA')]});
  assert.equal((await service(none.pool).importLoans(admin, {lines: [cleared]})).lines[0].reason, 'Fully recovered: nothing pending');
  const fc = database({people: [person('CMLL101', 'RAVI SHARMA')], loans: [savedLoan({foreclosure: {month: '2026-12', mode: 'Salary deduction'}})]});
  assert.match((await service(fc.pool).importLoans(admin, {lines: [sheet()]})).lines[0].reason, /set to be foreclosed/);
});

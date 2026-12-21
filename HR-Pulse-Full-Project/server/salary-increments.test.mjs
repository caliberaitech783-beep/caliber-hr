import test from 'node:test';
import assert from 'node:assert/strict';
import {checkForm, lineFor, arrearMonths, arrearOf, newAmount, incrementRole, salaryTypeOf, requestNo, createSalaryIncrements, noticeText} from './salary-increments.mjs';
import {calculatePayroll} from './payroll.mjs';

const today = '2026-12-09';
const form = extra => checkForm({salaryType: 'NON', incType: 'percent', value: 3, effectiveDate: '2026-12-09', ...extra}, today);
const person = extra => ({number: '6667', employeeId: 'CMLL6667', name: 'Sumant Kumar', siteId: 's1', site: 'Majri OC', designation: 'Clerk', status: 'ACTIVE',
  salaryType: 'NON', skill: '', current: 30000, ...extra});

test('salary increment: the form is checked and the arrear pay month defaults to the effective month', () => {
  assert.throws(() => form({salaryType: 'X'}), /Salary Type/);
  assert.throws(() => form({value: 0}), /more than 0/);
  assert.throws(() => form({value: 150}), /more than 100%/);
  assert.throws(() => form({effectiveDate: ''}), /effective date/);
  assert.throws(() => form({arrearFrom: '2026-12-01'}), /before the month of the effective date/);
  assert.throws(() => form({arrearFrom: '2026-10-01', arrearMonth: '2026-11'}), /effective month or later/);
  const f = form({arrearFrom: '2026-10-01'});
  assert.equal(f.effectiveMonth, '2026-12');
  assert.equal(f.arrearMonth, '2026-12');
  assert.equal(form({}).arrearMonth, '');
});

test('salary increment: % of gross, fixed amount and new gross', () => {
  assert.equal(newAmount(30000, 'percent', 3), 30900);
  assert.equal(newAmount(30000, 'amount', 1500), 31500);
  assert.equal(newAmount(30000, 'newValue', 32000), 32000);
  assert.equal(newAmount(1409, 'amount', 30), 1439);
});

test('salary increment: arrears by calendar days up to the month before the effective month', () => {
  assert.deepEqual(arrearMonths('2026-10-16', '2026-12'), [{month: '2026-10', days: 16, of: 31}, {month: '2026-11', days: 30, of: 30}]);
  assert.deepEqual(arrearMonths('', '2026-12'), []);
  // ₹900 a month: 16/31 of October + November.
  assert.equal(arrearOf({unit: 'month', oldAmount: 30000, newAmount: 30900, arrearFrom: '2026-10-16', effectiveMonth: '2026-12'}).amount, 1364.52);
  // HPC: ₹30 a day × 26 days for two whole months.
  assert.equal(arrearOf({unit: 'day', oldAmount: 1409, newAmount: 1439, arrearFrom: '2026-10-01', effectiveMonth: '2026-12'}).amount, 1560);
});

test('salary increment: one line, with PF / ESI on the arrear, or the reason it cannot be taken', () => {
  const line = lineFor(person(), form({arrearFrom: '2026-10-01'}));
  assert.equal(line.ok, true);
  assert.equal(line.newAmount, 30900);
  assert.equal(line.increaseMonth, 900);
  assert.equal(line.arrearAmount, 1800);
  assert.equal(line.pfArrear, 216);
  assert.equal(line.esiArrear, 0, 'no ESI above ₹21,000');
  const low = lineFor(person({current: 18000}), form({arrearFrom: '2026-11-01'}));
  assert.equal(low.esiArrear, Math.ceil(540 * 0.0075));
  const crossing = lineFor(person({current: 20800}), form({}));
  assert.match(crossing.esiNote, /crosses ₹21,000/);
  assert.equal(lineFor(person({status: 'LEFT'}), form({})).reason, 'Has left');
  assert.match(lineFor(person({salaryType: 'HPC'}), form({})).reason, /Salary type is HPC/);
  assert.match(lineFor(person({current: 0}), form({})).reason, /No monthly gross/);
  assert.match(lineFor(person(), form({incType: 'newValue', value: 29000})).reason, /not more than/);
  // Owner, 21 Dec 2026: a fixed amount above 100% of the present salary is refused, as a % above 100 is.
  const cur = person().current;
  assert.equal(lineFor(person(), form({incType: 'amount', value: cur})).ok, true);
  assert.match(lineFor(person(), form({incType: 'amount', value: cur + 1})).reason, /more than 100%/);
  const typed = lineFor(person(), form({arrearFrom: '2026-10-01'}), {arrearTyped: '1500'});
  assert.equal(typed.arrearAmount, 1500);
  assert.equal(typed.arrearTyped, true);
  const hpc = lineFor(person({salaryType: 'HPC', current: 1409, skill: 'C'}), checkForm({salaryType: 'HPC', incType: 'amount', value: 30, effectiveDate: '2026-12-01', arrearFrom: '2026-11-01'}, today));
  assert.equal(hpc.unit, 'day');
  assert.equal(hpc.increaseMonth, 780);
  assert.equal(hpc.arrearAmount, 780);
});

test('salary increment: roles, salary types, numbers and the Telegram text', () => {
  assert.equal(incrementRole('VinodPinjarkar'), 'RHR');
  assert.equal(incrementRole('mohitchadda'), 'Director');
  assert.equal(incrementRole('sitehr1'), 'Office HR');
  assert.equal(salaryTypeOf({salaryScheme: 'HPC', skill: 'C'}), 'HPC');
  assert.equal(salaryTypeOf({salaryScheme: 'NON-HPC'}), 'NON');
  assert.equal(salaryTypeOf({salaryScheme: 'SITE_STAFF'}), 'SITE_STAFF');
  assert.equal(salaryTypeOf({category: 'SKILLED'}), 'HPC');
  assert.equal(salaryTypeOf({}), '');
  assert.equal(requestNo(17, '2026-12-09T05:00:00Z'), 'INC/26-27/000017');
  assert.match(noticeText('RHR', {no: 'INC/26-27/000001', site: 'Majri OC', salaryType: 'NON', count: 2, increaseMonth: 1800, arrear: 3600, effectiveDate: '2026-12-09', by: 'sitehr'}),
    /RHR APPROVAL[\s\S]*2 employees · increase ₹1,800 a month · arrears ₹3,600[\s\S]*Effective 09-12-2026/);
});

test('payroll: an approved increment arrear is an earning only in a month that has one', () => {
  const salary = {basic: 20000, hra: 5000, fixedAllowance: 5000};
  const without = calculatePayroll(salary, {paidDays: 31}, '2026-12');
  assert.equal(without.earnings.incrementArrear, undefined);
  const withArrear = calculatePayroll(salary, {paidDays: 31}, '2026-12', 0, 0, null, null, 0, 1800);
  assert.equal(withArrear.earnings.incrementArrear, 1800);
  assert.equal(withArrear.gross, without.gross + 1800);
});

/* ---- the route, with a small stand-in for PostgreSQL ---- */
const PAYROLL = {permissions: {hrDesktopAccess: ['Payroll Management']}};
function fakePool(lines) {
  const writes = [];
  const db = {
    async query(sql, params = []) {
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ROLLBACK TO)/.test(sql)) return {rows: []};
      if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows: []};
      if (sql.includes('FROM hr_salary_increments i WHERE i.id=ANY')) return {rows: lines.filter(l => params[0].includes(l.id))};
      if (sql.startsWith('UPDATE hr_salary_increments')) { const l = lines.find(x => x.id === params[0]); if (l && params[1] && typeof params[1] === 'string' && !params[1].startsWith('{')) l.status = params[1]; writes.push(['increment', params]); return {rows: [], rowCount: 1}; }
      if (sql.includes('FROM hr_employee_master_register WHERE site_id')) return {rows: [{id: 'r1', data: {monthlyGrossSalary: '30000'}}]};
      if (sql.startsWith('UPDATE hr_employee_master_register')) { writes.push(['register', JSON.parse(params[1])]); return {rows: [], rowCount: 1}; }
      if (sql.includes("FROM hr_records WHERE kind='employees'")) return {rows: []};
      if (sql.includes('INSERT INTO hr_audit')) { writes.push(['audit', params[1]]); return {rows: []}; }
      if (sql.includes('hr_telegram')) return {rows: []};
      return {rows: []};
    },
    release() {},
  };
  return {pool: {...db, connect: async () => db}, writes};
}
const line = extra => ({id: '11111111-1111-1111-1111-111111111111', requestId: 'r', requestNo: 1, employeeNumber: '6667', employeeId: 'CMLL6667', name: 'Sumant Kumar', siteId: 's1',
  site: 'Majri OC', designation: '', skill: '', salaryType: 'NON', incType: 'percent', incValue: 3, unit: 'month', oldAmount: 30000, newAmount: 30900,
  effectiveDate: '2026-12-01', effectiveMonth: '2026-12', arrearFrom: '', arrearMonth: '', arrearAmount: 0, arrearTyped: false, pfArrear: 0, esiArrear: 0, esiNote: '',
  remark: '', status: 'RHR', trail: [], createdBy: 'sitehr', createdAt: '2026-12-09T05:00:00Z', appliedAt: null, applied: null, version: 1, ...extra});
const ids = ['11111111-1111-1111-1111-111111111111'];

test('salary increment route: only RHR and Directors approve; an RHR never passes their own request', async () => {
  const {pool} = fakePool([line()]);
  const service = createSalaryIncrements(pool, {today: () => today});
  await assert.rejects(service.salaryIncrementAction({...PAYROLL, actor: 'sitehr'}, {action: 'approve', ids}), /Only the RHR and the Directors/);
  await assert.rejects(service.salaryIncrementAction({...PAYROLL, actor: 'mohitchadda'}, {action: 'approve', ids}), /not waiting for Director/);
  const own = fakePool([line({createdBy: 'viratsingh'})]);
  await assert.rejects(createSalaryIncrements(own.pool, {today: () => today}).salaryIncrementAction({...PAYROLL, actor: 'viratsingh'}, {action: 'approve', ids}), /another RHR/);
  await assert.rejects(service.salaryIncrementAction({...PAYROLL, actor: 'viratsingh'}, {action: 'reject', ids, remark: 'no'}), /why it is rejected/);
  await assert.rejects(service.salaryIncrementAction({permissions: {hrDesktopAccess: []}, actor: 'viratsingh'}, {action: 'approve', ids}), /Payroll Management/);
  const passed = await service.salaryIncrementAction({...PAYROLL, actor: 'viratsingh'}, {action: 'approve', ids});
  assert.equal(passed.status, 'DIRECTOR');
});

test("salary increment route: the Director's approval changes the Employee Master gross once the effective date has come", async () => {
  const {pool, writes} = fakePool([line({status: 'DIRECTOR'})]);
  const result = await createSalaryIncrements(pool, {today: () => today}).salaryIncrementAction({...PAYROLL, actor: 'mohitchadda'}, {action: 'approve', ids});
  assert.equal(result.status, 'APPROVED');
  assert.equal(result.applied, 1);
  assert.deepEqual(writes.find(w => w[0] === 'register')[1], {monthlyGrossSalary: '30900', fixedSalary: '30900'});
  const later = fakePool([line({status: 'DIRECTOR', effectiveDate: '2027-01-01', effectiveMonth: '2027-01'})]);
  const waiting = await createSalaryIncrements(later.pool, {today: () => today}).salaryIncrementAction({...PAYROLL, actor: 'mohitchadda'}, {action: 'approve', ids});
  assert.equal(waiting.applied, 0, 'a later effective date waits for the timer');
  assert.equal(later.writes.some(w => w[0] === 'register'), false);
});

test('salary increment: Pulse-II reads the arrears only with its key', async () => {
  const {pool} = fakePool([]);
  const key = 'k'.repeat(40);
  const service = createSalaryIncrements(pool, {today: () => today, syncKey: key});
  await assert.rejects(service.misIncrementArrears('wrong', {month: '2026-12'}), /Invalid/);
  await assert.rejects(service.misIncrementArrears(key, {month: 'Dec'}), /YYYY-MM/);
  assert.deepEqual((await service.misIncrementArrears(key, {month: '2026-12'})).arrears, []);
});

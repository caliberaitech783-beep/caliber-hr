import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lpcLine,lpcSplit,lpcRate,lpcHeads,lpcSalary,LPC_DAYS_MAX} from './lpc-salary.mjs';
import {calculatePayroll} from './payroll.mjs';

test('the owner\'s example: ₹30,000 at ₹1,409 is 21 LPC days and ₹411 ex-gratia', () => {
  const line = lpcLine({fixedSalary: 30000, rate: 1409, month: '2026-11', payableDays: 30});
  assert.equal(line.earning, 30000);
  assert.equal(line.unitDays, 21.29);
  assert.equal(line.lpcDays, 21);
  assert.equal(line.basic, 29589);
  assert.equal(line.incentive, 411);
  assert.equal(line.epf, 3000, 'EARNED BASIC above ₹25,000: PF fixed at ₹3,000');
});

test('sheet 1 (Majri OB, Sep 2026): ₹18,500 at GOVBASIC ₹1,354 is 13 days, ₹17,602 + ₹898', () => {
  const line = lpcLine({fixedSalary: 18500, rate: 1354, month: '2026-09', payableDays: 30});
  assert.deepEqual([line.lpcDays, line.basic, line.incentive], [13, 17602, 898]);
  assert.equal(line.epf, 2112, 'PF 12% of the EARNED BASIC, not of ₹18,500');
});

test('at or above the rate a day, LPC days are the paid days, never more than 26', () => {
  const line = lpcLine({fixedSalary: 45000, rate: 1443, month: '2026-11', payableDays: 30});
  assert.equal(line.unitDays, null);
  assert.equal(line.lpcDays, LPC_DAYS_MAX);
  assert.equal(line.basic, 37518);
  assert.equal(line.incentive, 7482);
  const short = lpcLine({fixedSalary: 45000, rate: 1443, month: '2026-11', payableDays: 20});
  assert.deepEqual([short.earning, short.lpcDays, short.basic, short.incentive], [30000, 20, 28860, 1140]);
});

test('below the rate, absent days lower the earned salary first, then the LPC days', () => {
  const line = lpcLine({fixedSalary: 30000, rate: 1409, month: '2026-11', payableDays: 20});
  assert.deepEqual([line.earning, line.lpcDays, line.basic, line.incentive], [20000, 14, 19726, 274]);
});

test('no skill category: no LPC, the earned salary is the basic', () => {
  const line = lpcLine({fixedSalary: 30000, rate: lpcRate('', '2026-11'), month: '2026-11', payableDays: 30});
  assert.equal(line.lpcDays, null);
  assert.equal(line.basic, 30000);
  assert.equal(line.incentive, 0);
});

test('HPC rates from 1 Oct 2026 and the slip lines', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map(s => lpcRate(s, '2026-11')), [1341, 1375, 1409, 1443]);
  const heads = lpcHeads(lpcLine({fixedSalary: 30000, rate: 1409, month: '2026-11', payableDays: 30}), {present: 26, wo: 4});
  const of = name => heads.find(h => h.head === name)?.value;
  assert.equal(of('LPC DAYS'), 21);
  assert.equal(of('CALCULATEPAIDDAYS'), 21);
  assert.equal(of('EARNED BASIC'), 29589);
  assert.equal(of('PERFORMANCE INCENTIVE'), 411);
  assert.equal(of('GROSS EARNING'), 30000);
});

test('lpcSplit never gives a basic above the earned salary', () => {
  const s = lpcSplit({earning: 1000, perDay: 2000, rate: 1409, paidDays: 0.5});
  assert.ok(s.basic <= 1000 && s.incentive >= 0);
});

test('Payroll Processing: a Non-HPC structure is split into EARNED BASIC and Performance incentive, gross unchanged', () => {
  const structure = {basic: 20000, hra: 6000, fixedAllowance: 4000};
  const plain = calculatePayroll(structure, {paidDays: 30}, '2026-11');
  const split = calculatePayroll(structure, {paidDays: 30}, '2026-11', 0, 0, null, null, 0, {rate: 1409, skill: 'C'});
  assert.equal(split.gross, plain.gross);
  assert.deepEqual(split.earnings.basic, 29589);
  assert.deepEqual(split.earnings.performanceIncentive, 411);
  assert.equal(split.earnings.hra, undefined);
  assert.deepEqual([split.lpc.lpcDays, split.lpc.rate, split.lpc.epf], [21, 1409, 3000]);
  assert.equal(plain.lpc, undefined, 'without the LPC rule the slip is as before');
});

const PAYROLL = {actor: 'hr', permissions: {hrDesktopAccess: ['Payroll Management']}};
test('the page: a Non-HPC person of the site with the locked Final Report; HPC and unset left out and counted', async () => {
  const days = Array.from({length: 30}, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const row = (code, day, status) => ({day, status, employee_code: code, name: 'N' + code, designation: 'Fitter', holiday: false});
  const final = [...days.map(d => row('CMLL101', d, d === '2026-11-05' ? 'A' : 'P')), ...days.map(d => row('CMLL102', d, 'P')), ...days.map(d => row('CMLL103', d, 'P'))];
  const db = {query: async (sql, args) => {
    if (/FROM hr_records WHERE kind='sites'/.test(sql)) return {rows: [{id: 'site-1', code: 'WCL-MAJ', name: 'Majri OC'}]};
    if (/FROM hr_dat_final/.test(sql)) return {rows: final};
    if (/FROM hr_employee_master_register/.test(sql)) return {rows: [
      {employee_id: 'CMLL101', site_id: 'site-1', salary_scheme: 'NON-HPC', salary_skill: 'C', fixed_salary: '30000'},
      {employee_id: 'CMLL102', site_id: 'site-1', salary_scheme: 'HPC', salary_skill: 'B'}]};
    if (/kind='employees'/.test(sql)) return {rows: []};
    if (/hr_salary_head_entries/.test(sql)) return {rows: []};
    throw new Error('unexpected ' + sql);
  }};
  const out = await lpcSalary(db, PAYROLL, new URLSearchParams({site: 'site-1', month: '2026-11'}));
  assert.deepEqual(out.others, {hpc: 1, notSet: 1});
  assert.equal(out.people.length, 1);
  const p = out.people[0];
  assert.deepEqual([p.code, p.scheme, p.skill, p.rate, p.payableDays, p.earning, p.lpcDays, p.basic, p.incentive], ['CMLL101', 'Non-HPC', 'C', 1409, 29, 29000, 20, 28180, 820]);
  assert.equal(p.days[4], 'A');
  await assert.rejects(lpcSalary(db, {actor: 'x', permissions: {hrDesktopAccess: []}}, new URLSearchParams({site: 'site-1', month: '2026-11'})), /Payroll Management/);
});

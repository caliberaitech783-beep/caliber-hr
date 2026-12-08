import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lpcLine,lpcSplit,lpcRate,lpcHeads,lpcSalary,slipLpc,slipHpc,LPC_DAYS_MAX} from './lpc-salary.mjs';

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

test('Non-HPC (the owner note): gross ÷ rate, the whole days are A-Basic (at most 26), the rest B-Other allowance, EPF on A-Basic; payslip as issued', () => {
  const nonHpc = slipLpc({days: 30, paidDays: 30, gross: 30000, net: 26400, deductions: {pf: 1800}}, 1409);
  assert.deepEqual([nonHpc.unitDays, nonHpc.lpcDays, nonHpc.basic, nonHpc.incentive, nonHpc.epf, nonHpc.slipPf, nonHpc.gross, nonHpc.net],
    [21.29, 21, 29589, 411, 3000, 1800, 30000, 26400]);
  const small = slipLpc({days: 30, paidDays: 30, gross: 18500}, 1354); // the ERP sheet: 13.66 → 13
  assert.deepEqual([small.lpcDays, small.basic, small.incentive, small.epf], [13, 17602, 898, 2112]);
  const high = slipLpc({days: 30, paidDays: 26, gross: 40534, net: 38000}, 1409); // 28.77 days: 26 is A-Basic
  assert.deepEqual([high.unitDays, high.lpcDays, high.basic, high.incentive], [28.77, 26, 36634, 3900]);
  const capped = slipLpc({days: 31, paidDays: 31, gross: 60000}, 1409);
  assert.equal(capped.lpcDays, LPC_DAYS_MAX);
  const none = slipLpc({days: 30, paidDays: 30, gross: 30000}, 0);
  assert.deepEqual([none.lpcDays, none.basic, none.incentive], [null, 30000, 0]);
});

test('HPC (the owner note): basic days at most 26, the days above them split off the basic as Other allowance; the rest as on the payslip', () => {
  // 30 paid days at BASIC ₹1,409 and FOOD ALLOWANCE ₹150 a day: 26 + 4.
  const over = slipHpc({days: 30, paidDays: 30, earnings: {basic: 42270, head_FOODALLOWANCE: 4500}, gross: 46770, net: 41700});
  assert.deepEqual([over.basicDays, over.extraDays, over.slipBasic, over.basic, over.otherAllowance, over.otherEarnings, over.gross, over.net],
    [26, 4, 42270, 36634, 5636, 4500, 46770, 41700]);
  assert.equal(over.basic + over.otherAllowance + over.otherEarnings, over.gross);
  // 26 days or fewer: kept as it is.
  const within = slipHpc({days: 30, paidDays: 24.5, earnings: {basic: 34521}, gross: 34521, net: 30000});
  assert.deepEqual([within.basicDays, within.extraDays, within.basic, within.otherAllowance], [24.5, 0, 34521, 0]);
});

const PAYROLL = {actor: 'hr', permissions: {hrDesktopAccess: ['Payroll Management']}};
test('the page reads the finalized payslips of the site and month, HPC and Non-HPC apart, and changes nothing', async () => {
  const slip = (code, gross, paidDays, extra = {}) => ({employee: {code, name: 'N' + code, designation: 'Fitter'}, days: 30, paidDays, gross, net: gross - 1000, ...extra});
  const writes = [];
  const db = {query: async (sql, args) => {
    if (!/^\s*SELECT/i.test(sql)) writes.push(sql);
    if (/FROM hr_records WHERE kind='sites'/.test(sql)) return {rows: [{id: 'site-1', code: 'WCL-MAJ', name: 'Majri OC'}]};
    if (/p\.slip IS NOT NULL/.test(sql)) { assert.deepEqual(args, ['site-1', '2026-11']); return {rows: [
      {code: 'CMLL101', name: 'N101', slip: slip('CMLL101', 30000, 30), office: {'Salary Type': 'NON', 'Skill Category': '1409'}},
      {code: 'CMLL102', name: 'N102', slip: slip('CMLL102', 46770, 30, {earnings: {basic: 42270, head_FOODALLOWANCE: 4500}}), office: {'Salary Type': 'HPC'}},
      {code: 'CMLL103', name: 'N103', slip: slip('CMLL103', 18000, 30), office: {'Salary Type': 'SITE_STAFF'}},
      {code: 'CMLL104', name: 'N104', slip: slip('CMLL104', 25000, 30), office: {}}]}; }
    if (/p\.slip IS NULL/.test(sql)) return {rows: [{n: 2}]};
    if (/FROM hr_employee_master_register/.test(sql)) return {rows: [{number: '103', data: {skill: 'A'}}]};
    if (/hr_salary_head_entries/.test(sql)) return {rows: []};
    throw new Error('unexpected ' + sql);
  }};
  const out = await lpcSalary(db, PAYROLL, new URLSearchParams({site: 'site-1', month: '2026-11'}));
  assert.deepEqual(writes, []);
  assert.deepEqual(out.others, {notSet: 1, open: 2});
  assert.deepEqual(out.hpc.map(p => [p.code, p.scheme, p.basicDays, p.extraDays, p.basic, p.otherAllowance, p.otherEarnings, p.gross]),
    [['CMLL102', 'HPC', 26, 4, 36634, 5636, 4500, 46770]]);
  assert.equal(out.hpc[0].heads.find(h => h.head === 'OTHER ALLOWANCE').value, 5636);
  assert.deepEqual(out.nonHpc.map(p => [p.code, p.scheme, p.skill, p.rate, p.lpcDays, p.basic, p.incentive, p.gross]),
    [['CMLL101', 'Non-HPC', 'C', 1409, 21, 29589, 411, 30000], ['CMLL103', 'Site Staff', 'A', 1341, 13, 17433, 567, 18000]]);
  assert.equal(out.nonHpc[0].heads.find(h => h.head === 'LPC DAYS').value, 21);
  await assert.rejects(lpcSalary(db, {actor: 'x', permissions: {hrDesktopAccess: []}}, new URLSearchParams({site: 'site-1', month: '2026-11'})), /Payroll Management/);
});

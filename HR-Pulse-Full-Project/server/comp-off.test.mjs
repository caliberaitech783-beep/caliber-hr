// C-Off (owner, 2 Dec 2026): earned on the person's weekly off, taken within 60 days, C on the roster, paid as present.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weeklyOffValue, weeklyOffDay} from './weekly-off.mjs';
import {earnedCredits, creditBalance, balanceTotals, checkCompOffForm, compOffMark, expiresOn, earnedBy} from './comp-off-rules.mjs';
import {finalCode, finalTotals} from './dat-rectification.mjs';
import {attendanceDays} from './payroll.mjs';
import {buildRegister} from './attendance-register.mjs';
import {leaveOdFeed} from './mis-leave-od.mjs';
import {createCompOff, selfOnly, hrApprover, approverTitle} from './comp-off.mjs';

test('Weekly Off is any day of the week; blank is Sunday at an office and none at a site', () => {
  assert.equal(weeklyOffValue('wed'), 'Wednesday');
  assert.equal(weeklyOffValue(' SUNDAY '), 'Sunday');
  assert.equal(weeklyOffValue('Thurs'), 'Thursday');
  assert.equal(weeklyOffValue(''), '');
  assert.equal(weeklyOffValue('Holiday'), null);
  assert.equal(weeklyOffValue('W'), null);
  assert.equal(weeklyOffDay('Wednesday'), 3);
  assert.equal(weeklyOffDay('', true), 0);
  assert.equal(weeklyOffDay('', false), null);
  assert.equal(weeklyOffDay('Friday', true), 5, 'the person\'s own day wins over the office Sunday');
});

test('a weekly off worked earns a C-off (P one, HD half); other days earn nothing', () => {
  // Wednesdays of Oct–Nov 2026: 7, 14, 21, 28 Oct; 4, 11 Nov.
  const attendance = new Map([
    ['2026-10-07', {status: 'P', source: 'Biometric (DAT) P'}], ['2026-10-14', {status: 'A'}], ['2026-10-21', {status: 'HD', source: 'Biometric (DAT) HD'}],
    ['2026-10-22', {status: 'P'}], ['2026-11-11', {status: 'P*', source: 'Final Report (locked) P*'}], ['2026-11-04', {status: 'WO'}]]);
  const credits = earnedCredits({weekday: 3, from: '2026-10-01', to: '2026-11-30', attendance});
  assert.deepEqual(credits.map(c => [c.worked, c.days, c.expires]), [['2026-11-11', 1, '2027-01-10'], ['2026-10-21', 0.5, '2026-12-20'], ['2026-10-07', 1, '2026-12-06']]);
  assert.deepEqual(earnedCredits({weekday: null, from: '2026-10-01', to: '2026-11-30', attendance}), [], 'no weekly off: no C-off');
  assert.equal(expiresOn('2026-09-30'), '2026-11-29');
  assert.equal(earnedBy('MP'), 0);
});

test('the balance: approved forms use, waiting forms reserve, after 60 days it lapses', () => {
  const credits = [
    {worked: '2026-11-25', days: 1, expires: '2027-01-24'}, {worked: '2026-11-11', days: 1, expires: '2027-01-10'},
    {worked: '2026-10-07', days: 1, expires: '2026-12-06'}, {worked: '2026-09-30', days: 1, expires: '2026-11-29'}];
  const forms = [{workedDay: '2026-10-07', part: 1, status: 'APPROVED'}, {workedDay: '2026-11-25', part: 0.5, status: 'PENDING'},
    {workedDay: '2026-11-11', part: 1, status: 'REJECTED'}];
  const balance = creditBalance(credits, forms, '2026-12-02');
  assert.deepEqual(balance.map(c => [c.state, c.left]), [['available', 0.5], ['available', 1], ['used', 0], ['lapsed', 1]]);
  assert.deepEqual(balanceTotals(balance), {available: 1.5, waiting: 0.5, taken: 1, lapsed: 1});
});

test('the form: in advance, inside 60 days, on a working day, no clash, no more than left', () => {
  const credit = {worked: '2026-10-21', days: 1, expires: '2026-12-20', left: 1};
  const ok = {workedDay: '2026-10-21', offDay: '2026-12-04', part: 1, workDone: 'Dump shifting at night', noOvertime: true};
  const ctx = {credit, weekday: 3, today: '2026-12-02'};
  assert.deepEqual(checkCompOffForm(ok, ctx), {workedDay: '2026-10-21', offDay: '2026-12-04', part: 1, workDone: 'Dump shifting at night'});
  const refused = (change, extra = {}) => assert.throws(() => checkCompOffForm({...ok, ...change}, {...ctx, ...extra}));
  refused({}, {credit: undefined});
  refused({offDay: '2026-12-01'});                          // before today
  refused({offDay: '2026-12-21'});                          // after the 60 days
  refused({offDay: '2026-12-09'});                          // a Wednesday, the weekly off
  refused({}, {holiday: 'Christmas'});
  refused({}, {clash: 'a leave'});
  refused({part: 1}, {credit: {...credit, left: 0.5}});
  refused({noOvertime: false});
  refused({workDone: 'ok'});
  refused({part: 2});
  assert.equal(checkCompOffForm({...ok, part: 0.5}, {...ctx, credit: {...credit, left: 0.5}}).part, 0.5);
});

test('C and HC: the register mark, the Final Report and the payslip pay them as present', () => {
  assert.equal(compOffMark({part: 1}), 'C');
  assert.equal(compOffMark({part: 0.5}), 'HC');
  assert.equal(compOffMark(null), '');
  assert.equal(finalCode('A', 'C'), 'C');
  assert.equal(finalCode('HD', 'HC'), 'P', 'half day worked + half day C-off is a full day');
  assert.equal(finalCode('A', 'HC'), 'HC');
  assert.equal(finalCode('P', 'WO'), 'P', 'a weekly off worked stays P (and earns the C-off)');
  const totals = finalTotals(['C', 'HC', 'P', 'WO']);
  assert.equal(totals.present, 2.5);
  assert.equal(totals.absent, 0.5);
  const slip = attendanceDays('2026-11', [{day: '2026-11-02', status: 'C'}, {day: '2026-11-03', status: 'HC'}, {day: '2026-11-04', status: 'WO'}]);
  assert.equal(slip.paidDays, 2.5);
  assert.equal(slip.counts.present, 1);
  assert.equal(slip.counts.half, 1);
});

test('the register: weekly off from Employee Master, C on a C-off day, half day + HC is P', () => {
  const employees = [{id: 'r1', code: 'CMPL4410', name: 'Ramesh', siteType: '', designation: 'Supervisor', weeklyOff: 'Wednesday'}];
  const {rows} = buildRegister({from: '2026-11-16', to: '2026-11-19', today: '2026-11-20', employees,
    compOffs: [{number: '4410', date: '2026-11-16', part: 1}, {number: '4410', date: '2026-11-17', part: 0.5}]});
  assert.deepEqual(rows[0].days.map(d => d.status), ['C', 'HC', 'WO', 'A']);
  assert.equal(rows[0].summary.C, 1);
});

test('Pulse-II gets an approved C-off as paid leave of type C-Off, paid as working', () => {
  const feed = leaveOdFeed([{id: 'c1', employee_code: 'CMPL4410', number: '4410', from_date: '2026-12-04', to_date: '2026-12-04', half_day: '',
    leave_type: 'C-Off (compensatory off)', is_paid: 'Yes', site: 'Majri OB', as_working: true, approved: true}], [], []);
  assert.equal(feed.leaves.length, 1);
  assert.equal(feed.leaves[0].compOff, true);
  assert.equal(feed.leaves[0].paid, 'Yes');
  assert.equal(feed.leaves[0].asWorking, true);
});

test('who may do what: leave-only logins see their own; Site HR / Office HR approve; a PM cannot', async () => {
  const leaveOnly = {actor: 'ramesh', name: 'Ramesh', permissions: {leaveOnly: true, hrDesktopAccess: ['Leave / OD / Gatepass']}};
  const hr = {actor: 'sitehr', name: 'Site HR', permissions: {hrDesktopAccess: ['Leave / OD / Gatepass', 'Employee Master']}};
  const pm = {actor: 'pm1', name: 'PM', role: 'PM', permissions: {role: 'PM', hrDesktopAccess: ['Leave / OD / Gatepass', 'Approval Management']}};
  assert.equal(selfOnly(leaveOnly), true);
  assert.equal(hrApprover(leaveOnly), false);
  assert.equal(selfOnly(hr), false);
  assert.equal(hrApprover(hr), true);
  assert.equal(approverTitle('CMLL-HO'), 'Office HR');
  assert.equal(approverTitle('WCL-MAJRI'), 'Site HR');
  const pool = {query: async () => ({rows: []}), connect: async () => { throw new Error('not used'); }};
  const api = createCompOff(pool, {today: () => '2026-12-02'}).compOffApi;
  await assert.rejects(api({actor: 'x', permissions: {hrDesktopAccess: ['Payroll Management']}}, 'GET', new URLSearchParams(), {}), /Leave \/ OD \/ Gatepass access/);
  await assert.rejects(api(leaveOnly, 'GET', new URLSearchParams('find=Suresh'), {}), /Only HR/);
  await assert.rejects(api(hr, 'POST', new URLSearchParams(), {action: 'approve', id: 'bad'}), /Choose a C-off form/);
  await assert.rejects(api(leaveOnly, 'POST', new URLSearchParams(), {action: 'approve', id: '00000000-0000-0000-0000-000000000000'}), /Only Site HR or Office HR/);
});

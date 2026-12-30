import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DOC_TYPES, POSH, NO_NOTICE, cleanForm, cleanExit, noticeEnd, exitDateOf, shortDays, formProblems, exitProblems, totals, waitingAt} from './separation-rules.mjs';
import {buildSteps, separationNotice} from './separation.mjs';

const today = '2026-12-30';
const form = (over = {}) => cleanForm({docType: 'Resignation', docDetail: 'Better job', separationDate: '2026-12-01', acceptanceDate: '2026-12-02', notice: '15', reason: 'New job', ...over});
const route = {siteHr: ['sitehr'], pm: ['pm1'], officeHr: ['officehr'], rhr: ['viratsingh'], directors: ['mohitchadda', 'rahulchadda']};

test('the doc types hold POSH separation, with no notice asked', () => {
  assert.ok(Object.hasOwn(DOC_TYPES, 'POSH separation'));
  assert.equal(Object.keys(DOC_TYPES).length, 13);
  assert.ok(NO_NOTICE.includes(POSH));
  assert.deepEqual(formProblems(form({docType: POSH, acceptanceDate: '', notice: '', lastDay: '2026-12-20'}), {today}), {});
});
test('the exit date is worked out: acceptance + notice, or the earlier last working day with the shortfall', () => {
  assert.equal(noticeEnd(form()), '2026-12-17');
  assert.equal(exitDateOf(form()), '2026-12-17');
  assert.equal(form({acceptanceDate: '2027-01-31', notice: '30'}).lastDay, '2027-03-02');
  const early = form({lastDay: '2026-12-10'});
  assert.equal(shortDays(early), 7);
  assert.match(formProblems(early, {today}).shortfall, /recovered or waived/);
  assert.equal(form({lastDay: '2026-12-20', shortfall: 'Waived'}).shortfall, '');
});
test('what stops Submit', () => {
  const p = formProblems(cleanForm({docType: 'Nothing'}), {today});
  assert.deepEqual(Object.keys(p).sort(), ['acceptanceDate', 'docType', 'lastDay', 'notice', 'reason', 'separationDate']);
  assert.match(formProblems(form({acceptanceDate: '2026-11-30'}), {today}).acceptanceDate, /on or after/);
  assert.match(formProblems(form(), {today, joiningDate: '2027-01-01'}).lastDay, /before the joining date/);
  assert.match(formProblems(form({docType: 'Absconding', lastDay: '2027-01-05'}), {today}).lastDay, /after today/);
});
test('the route: own submission is the Site HR step, a sole later approver is refused, an office has no Site HR or PM', () => {
  assert.equal(waitingAt(buildSteps(route, 'WCL-MAJRI', 'Majri', 'junior')), 0);
  assert.equal(waitingAt(buildSteps(route, 'WCL-MAJRI', 'Majri', 'SiteHR')), 1);
  assert.throws(() => buildSteps(route, 'WCL-MAJRI', 'Majri', 'pm1'), /only approver at the PM step/);
  assert.deepEqual(buildSteps(route, 'WCL-MAJRI', 'Majri', 'mohitchadda')[4].approvers, ['rahulchadda']);
  assert.throws(() => buildSteps({...route, pm: []}, 'WCL-MAJRI', 'Majri', 'x'), /Set PM for Majri/);
  const office = buildSteps({officeHr: ['cohr'], directors: ['mohitchadda']}, 'CMLL-CO', 'Nagpur', 'cohr');
  assert.deepEqual(office.map(s => s.skip || ''), ['office', 'office', 'raised', '', '']);
  assert.deepEqual(office[3].approvers, ['vinodpinjarkar', 'viratsingh']);
});
const full = over => cleanExit({dues: Object.fromEntries(['Store', 'Accounts', 'IT', 'Camp / Mess'].map(k => [k, {state: 'Cleared'}])), items: Object.fromEntries(['ID card', 'PPE', 'Mobile', 'SIM', 'Laptop'].map(k => [k, {state: 'Not issued'}])),
  pay: {salary: '10000.50'}, cut: {}, paidOn: '2026-12-29', interviewOn: '2026-12-16', ...over});
test('the F&F: what is left to finish, and the net', () => {
  const none = {assets: [], loanPending: 0, gratuity: null};
  assert.deepEqual(exitProblems(form(), full(), none, today), []);
  assert.match(exitProblems(form(), full(), none, '2026-12-10')[0], /last working day is 17-12-2026/);
  assert.match(exitProblems(form(), full(), {...none, assets: ['LAP-1']}, today)[0], /LAP-1/);
  assert.match(exitProblems(form(), full(), {...none, gratuity: {no: 'G1', status: 'RHR', statusText: 'Waiting for RHR'}}, today)[0], /G1 is waiting/);
  assert.match(exitProblems(form(), full(), {...none, loanPending: 500}, today)[0], /₹500 is pending/);
  assert.deepEqual(exitProblems(form(), full({note: 'Written off by Director'}), {...none, loanPending: 500}, today), []);
  assert.match(exitProblems(form(), full({cut: {loan: '600'}}), {...none, loanPending: 500}, today)[0], /only ₹500/);
  assert.equal(exitProblems(form(), cleanExit({}), none, today).length, 4);
  assert.deepEqual(totals(full({items: {Laptop: {state: 'Lost or damaged', amount: '4000'}}, cut: {notice: '1000'}}), 20000), {pay: 30000.5, cut: 1000, dues: 4000, net: 25000.5});
});
test('Telegram never says a POSH separation or its reason', () => {
  const row = {no: 'SEP/2026/0001', name: 'A', employeeId: 'CMLL1', site: 'Majri', designation: '', step: 0, steps: [{key: 'siteHr'}], exitDate: '', form: form({docType: POSH, docDetail: 'Terminated after the inquiry', lastDay: '2026-12-20', reason: 'secret words'})};
  const said = separationNotice('ask', row, 'x', 'secret remark');
  assert.doesNotMatch(said, /POSH|secret|inquiry/i);
  assert.match(separationNotice('ask', {...row, form: form()}, 'x'), /Resignation · Better job[\s\S]*Reason: New job/);
});

// Final muster approval (Site HR → RHR) and salary from the approved muster (owner, 29 Nov 2026). Run through dat-import.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMusterApproval, musterApprovers, musterMarkup, musterNotice, musterPeople, musterTap, parseMusterCallback, waitingFor} from './muster-approval.mjs';
import {planMusterSalary} from './payroll.mjs';

const SITE = {id: '11111111-1111-4111-8111-111111111111', name: 'Majri OC'};

test('approvers: the site HR Manager, then the fixed Regional HR; the offices use office HR and their HR Manager', () => {
  assert.deepEqual(musterApprovers('WCL-MAJRI', [{label: 'HR Manager', approvers: [' SiteHR ']}]), {siteHr: ['sitehr'], rhr: ['viratsingh'], rhrName: 'Virat Singh (WCL)'});
  assert.deepEqual(musterApprovers('NCL-DUDE', []).rhr, ['vinodpinjarkar']);
  assert.deepEqual(musterApprovers('WCL-MAJRI', []).siteHr, []);
  assert.deepEqual(musterApprovers('CMLL-HO', []), {siteHr: ['monikawadhai'], rhr: ['viratsingh'], rhrName: 'Chandrapur HO HR Manager'});
  assert.equal(musterApprovers('XYZ', []), null);
  // Nobody gives both approvals.
  assert.deepEqual(waitingFor({status: 'RHR', site_hr_by: 'viratsingh'}, {siteHr: [], rhr: ['viratsingh']}).actors, []);
  assert.equal(waitingFor({status: 'APPROVED'}, {siteHr: ['a'], rhr: ['b']}), null);
});

test('muster people: paid days = present (half day ½) + leave + OD + PH + WO; absent, MP, DO and HM are not paid', () => {
  const rows = ['P', 'P*', 'HD', 'L', 'CO', 'OD', 'PH', 'WO', 'A', 'MP', 'DO', 'HM']
    .map(status => ({person_key: '1207', employee_code: 'CMPL1207', name: 'Santosh', designation: '', department: '', status}));
  const [p] = musterPeople(rows);
  assert.equal(p.paidDays, 2.5 + 2 + 1 + 1 + 1);
  assert.equal(p.totals.check, 2);
});

/** A small in-memory database for the muster routes. */
function fakeDb({locked = 30, hierarchy = [{label: 'HR Manager', approvers: ['sitehr']}]} = {}) {
  const state = {row: null, audit: [], sent: []};
  const final = [{person_key: '1', employee_code: 'CMPL1', name: 'A', designation: '', department: '', status: 'P'}];
  const db = {state, async query(sql, args = []) {
    if (/pg_advisory/.test(sql)) return {rows: []};
    if (/SELECT code FROM hr_records/.test(sql)) return {rows: [{code: 'WCL-MAJRI'}]};
    if (/SELECT id,name FROM hr_records/.test(sql)) return {rows: args[0] === SITE.id ? [SITE] : []};
    if (/INSERT INTO hr_audit/.test(sql)) { state.audit.push([args[0], args[1]]); return {rows: []}; }
    if (/joiningHierarchies/.test(sql)) return {rows: [{data: {steps: hierarchy}}]};
    if (/hr_dat_locks/.test(sql)) return {rows: [{n: locked}]};
    if (/FROM hr_dat_final/.test(sql)) return {rows: final};
    if (/SELECT \* FROM hr_muster_approvals/.test(sql)) return {rows: state.row ? [state.row] : []};
    if (/INSERT INTO hr_muster_approvals/.test(sql)) { state.row = {status: args[2], people: JSON.parse(args[3]), submitted_by: args[4], site_hr_by: args[5]}; return {rows: []}; }
    if (/SET status='REJECTED'/.test(sql)) { Object.assign(state.row, {status: 'REJECTED', rejected_by: args[2], reason: args[3]}); return {rows: []}; }
    if (/SET status='RHR'/.test(sql)) { Object.assign(state.row, {status: 'RHR', site_hr_by: args[2]}); return {rows: []}; }
    if (/SET status='APPROVED'/.test(sql)) { Object.assign(state.row, {status: 'APPROVED', rhr_by: args[2]}); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const muster = createMusterApproval(db, {findSite: async () => SITE, tx: fn => fn(db), audit: async (_db, actor, action) => state.audit.push([actor, action]),
    notify: async (_db, key, to, message, bot, markup) => state.sent.push({key, to, message, bot, markup})});
  // The "Sent to … on Telegram." line is kept apart, so the results below stay short.
  const call = async (actor, route, input) => { const {notice, ...out} = await muster({actor}, route, 'POST', {site: 'Majri OC', month: '2026-11', ...input}, new URLSearchParams());
    state.notices = [...(state.notices || []), notice]; return out; };
  const tap = (actor, data) => musterTap(db, {data, actor, notify: async (_db, key, to, message, bot, markup) => state.sent.push({key, to, message, bot, markup})});
  return {state, call, muster, tap};
}

test('a muster is submitted only when every day of the month is locked, then Site HR and RHR approve in turn', async () => {
  await assert.rejects(fakeDb({locked: 29}).call('hrexec', 'dat/muster/submit'), /29 of 30 days are locked/);
  await assert.rejects(fakeDb({hierarchy: []}).call('hrexec', 'dat/muster/submit'), /Set the Site HR/);
  const {state, call} = fakeDb();
  assert.deepEqual(await call('hrexec', 'dat/muster/submit'), {status: 'SITE_HR', employees: 1});
  await assert.rejects(call('hrexec', 'dat/muster/submit'), /already waiting for approval/);
  await assert.rejects(call('viratsingh', 'dat/muster/decide', {decision: 'approve'}), {status: 403});
  assert.deepEqual(await call('sitehr', 'dat/muster/decide', {decision: 'approve'}), {status: 'RHR'});
  await assert.rejects(call('sitehr', 'dat/muster/decide', {decision: 'approve'}), {status: 403});
  assert.deepEqual(await call('viratsingh', 'dat/muster/decide', {decision: 'approve'}), {status: 'APPROVED'});
  await assert.rejects(call('viratsingh', 'dat/muster/decide', {decision: 'approve'}), /not waiting/);
  assert.deepEqual(state.audit.map(a => a[1]), ['SUBMIT_MUSTER', 'APPROVE_MUSTER', 'APPROVE_MUSTER']);
  // Telegram: Site HR, then Regional HR, then the result to the submitter and Site HR; never the person who acted.
  assert.deepEqual(state.sent.map(m => m.to), [['sitehr'], ['viratsingh'], ['hrexec', 'sitehr']]);
  assert.match(state.sent[0].message, /FINAL MUSTER · Majri OC[\s\S]*November 2026[\s\S]*Waiting for your approval \(Site HR\)/);
  assert.match(state.sent[2].message, /Salary can be generated/);
  assert.deepEqual(state.notices, ['Sent to Site HR on Telegram.', 'Sent to Regional HR on Telegram.', 'Sent to Site HR on Telegram.']);
});

test('Site HR submitting is the Site HR step; a rejection needs a reason and can be submitted again', async () => {
  const {state, call} = fakeDb();
  assert.deepEqual(await call('sitehr', 'dat/muster/submit'), {status: 'RHR', employees: 1});
  await assert.rejects(call('viratsingh', 'dat/muster/decide', {decision: 'reject', reason: ''}), /Write why/);
  assert.deepEqual(await call('viratsingh', 'dat/muster/decide', {decision: 'reject', reason: 'Check leave of 5 Nov'}), {status: 'REJECTED'});
  assert.equal(state.row.reason, 'Check leave of 5 Nov');
  // Site HR submitted, so Regional HR is told first; the rejection goes back to Site HR with the reason.
  assert.deepEqual(state.sent.map(m => m.to), [['viratsingh'], ['sitehr']]);
  assert.match(state.sent[1].message, /Reason: Check leave of 5 Nov/);
  assert.deepEqual(await call('hrexec', 'dat/muster/submit'), {status: 'SITE_HR', employees: 1});
});

test('salary plan: paid days from the muster; no structure, not in payroll, two holders, settlement and other site are held', () => {
  const people = [['CMLL0001', 26], ['CMPL2', 30], ['CMPL3', 20], ['CMPL4', 25], ['CMPL5', 31], ['CMPL6', 28], ['CMPL7', 24], ['CMPL8', 22], ['CMPL9', 21]]
    .map(([code, paidDays]) => ({code, name: code, paidDays}));
  const employees = [['e1', 'CMPL1'], ['e2', 'CMPL2'], ['e4', 'CMPL4'], ['e5a', 'CMPL5'], ['e5b', 'CMLL5'], ['e6', 'CMPL6'], ['e7', 'CMPL7'], ['e8', 'CMPL8'], ['e9', 'CMPL9']]
    .map(([id, code]) => ({id, code, name: code}));
  const plan = planMusterSalary({people, employees, site: SITE, month: '2026-11',
    structures: new Set(['e1', 'e2', 'e5a', 'e5b', 'e6', 'e7', 'e8', 'e9']),
    periods: new Map([['e2', {slip: {net: 1}}], ['e7', {inputs: {paidDays: 24, muster: {siteId: SITE.id}}}], ['e8', {inputs: {paidDays: 22, muster: {siteId: 'other', siteName: 'Sasti OC'}}}],
      ['e9', {inputs: {paidDays: 18, muster: {siteId: SITE.id}}}]]),
    exits: new Map([['e6', '2026-10']])});
  assert.deepEqual(plan.generate.map(g => [g.employeeId, g.paidDays]), [['e1', 26], ['e9', 21]]);
  assert.deepEqual(plan.finalized.map(g => g.employeeId), ['e2']);
  assert.deepEqual(plan.unchanged.map(g => g.employeeId), ['e7']);
  assert.deepEqual(plan.held.map(h => [h.code, h.reason.split(':')[0].split(' ').slice(0, 3).join(' ')]), [
    ['CMPL3', 'Not in Payroll'], ['CMPL4', 'No salary structure'], ['CMPL5', 'Employee ID held'], ['CMPL6', 'Payroll closed by'], ['CMPL8', 'Paid days already']]);
});

test('a muster notice never goes to the sender, and says so when nobody is left', () => {
  const approvers = {siteHr: ['sitehr'], rhr: ['viratsingh'], rhrName: 'Virat Singh (WCL)'}, people = [{paidDays: 26}];
  assert.deepEqual(musterNotice({event: 'submitted', site: 'Majri OC', month: '2026-11', people, actor: 'sitehr', row: {status: 'SITE_HR'}, approvers}).to, []);
  assert.deepEqual(musterNotice({event: 'approved', site: 'Majri OC', month: '2026-11', people, actor: 'viratsingh', row: {submitted_by: 'viratsingh', site_hr_by: 'sitehr'}, approvers}).to, ['sitehr']);
  assert.deepEqual(musterNotice({event: 'site-hr-approved', site: 'Majri OC', month: '2026-11', people, actor: 'sitehr', row: {submitted_by: 'x', site_hr_by: 'sitehr'}, approvers}).to, ['viratsingh']);
});

test('Telegram buttons: only on the waiting notice, and each carries the step it was sent for', async () => {
  const markup = musterMarkup(SITE.id, '2026-11', 'SITE_HR'), [approve, reject] = markup.inline_keyboard[0];
  assert.ok(Buffer.byteLength(approve.callback_data) <= 64);
  assert.deepEqual(parseMusterCallback(approve.callback_data), {approve: true, status: 'SITE_HR', siteId: SITE.id, month: '2026-11'});
  assert.equal(parseMusterCallback(reject.callback_data).approve, false);
  for (const bad of ['mu:a:x:' + SITE.id + ':2026-11', 'mu:a:s:not-a-uuid:2026-11', 'mu:a:s:' + SITE.id + ':2026-13', 'ja:x']) assert.equal(parseMusterCallback(bad), null);
  const {state, call} = fakeDb();
  await call('hrexec', 'dat/muster/submit');
  await call('sitehr', 'dat/muster/decide', {decision: 'approve'});
  await call('viratsingh', 'dat/muster/decide', {decision: 'approve'});
  assert.deepEqual(state.sent.map(m => [m.bot, m.markup?.inline_keyboard[0][0].callback_data.split(':')[2] || null]), [['leave', 's'], ['leave', 'r'], ['leave', null]]);
});

test('a tap on Approve / Reject decides as in HR Pulse; a wrong person, an old button or an unlinked account changes nothing', async () => {
  const {state, call, tap} = fakeDb();
  await call('hrexec', 'dat/muster/submit');
  const [siteHrApprove] = musterMarkup(SITE.id, '2026-11', 'SITE_HR').inline_keyboard[0];
  assert.equal(await tap(null, siteHrApprove.callback_data), 'Connect your HR Pulse login to this bot first.');
  assert.match(await tap('viratsingh', siteHrApprove.callback_data), /waiting for Site HR/);
  assert.equal(await tap('sitehr', 'mu:a:s:22222222-2222-4222-8222-222222222222:2026-11'), 'This site was not found.');
  assert.equal(state.row.status, 'SITE_HR');
  assert.equal(await tap('sitehr', siteHrApprove.callback_data), 'Approved ✅ – sent to Regional HR.');
  assert.equal(state.row.status, 'RHR');
  // The same Site HR button again: the muster has moved on.
  assert.match(await tap('sitehr', siteHrApprove.callback_data), /already moved on/);
  const [, rhrReject] = musterMarkup(SITE.id, '2026-11', 'RHR').inline_keyboard[0];
  assert.equal(await tap('viratsingh', rhrReject.callback_data), 'Rejected ❌ – sent back to the submitter.');
  assert.deepEqual([state.row.status, state.row.reason], ['REJECTED', 'Rejected on Telegram by viratsingh']);
  assert.deepEqual(state.sent.at(-1).to, ['hrexec', 'sitehr']);
  assert.deepEqual(state.audit.slice(-2).map(a => a[1]), ['APPROVE_MUSTER', 'REJECT_MUSTER']);
});

test('bulk finalize: only an approved muster; each line uses its own reviewed deductions and version', async () => {
  const {payroll} = await import('./payroll.mjs');
  const E1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', E2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', E3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', E4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const muster = {siteId: SITE.id, siteName: SITE.name};
  const state = {status: 'APPROVED', updates: [], audit: []};
  const periods = [
    {employee_id: E1, code: 'CMPL1', name: 'A', version: 2, slip: null, inputs: {paidDays: 15, muster}},
    {employee_id: E2, code: 'CMPL2', name: 'B', version: 5, slip: null, inputs: {paidDays: 30, muster}},
    {employee_id: E3, code: 'CMPL3', name: 'C', version: 1, slip: {net: 9}, inputs: {paidDays: 30, muster}},
    {employee_id: E4, code: 'CMPL4', name: 'D', version: 1, slip: null, inputs: {paidDays: 1, muster}}];
  const db = {async query(sql, args = []) {
    if (/FROM hr_muster_approvals a JOIN hr_records s/.test(sql)) return {rows: state.status ? [{status: state.status, id: SITE.id, name: SITE.name}] : []};
    if (/FROM hr_payroll_period p/.test(sql)) return {rows: args[3] ? periods.filter(p => args[3].includes(p.employee_id)) : periods};
    if (/FROM hr_salary_structure/.test(sql)) return {rows: [E1, E2, E3, E4].map(id => ({employee_id: id, month: '2026-01', amounts: {basic: 30000, hra: 0, fixedAllowance: 0}}))};
    if (/settlement IS NOT NULL/.test(sql)) return {rows: []};
    if (/AS designation/.test(sql)) return {rows: args[0].map(id => ({id, designation: 'Shift Incharge', bank_name: 'State Bank of India', account_no: '30123456789', ifsc: 'SBIN0001234', branch: 'Chandrapur'}))};
    if (/UPDATE hr_payroll_period SET inputs=\$3,slip=\$4/.test(sql)) { state.updates.push({id: args[0], inputs: args[2], slip: args[3]}); return {rows: []}; }
    if (/INSERT INTO hr_audit/.test(sql)) { state.audit.push(sql.match(/'([A-Z_]+)'/)[1]); return {rows: []}; }
    // Telegram: each employee's Pulse login, the site's Site HR and Regional HR, and the outbox.
    if (/pulseUsername/.test(sql)) return {rows: args[0].map(id => ({id, login: id === E1 ? 'asha' : ''}))};
    if (/SELECT code FROM hr_records WHERE kind='sites'/.test(sql)) return {rows: [{code: 'WCL-MAJRI'}]};
    if (/joiningHierarchies/.test(sql)) return {rows: [{data: {steps: [{label: 'HR Manager', approvers: ['sitehr', 'payroll']}]}}]};
    if (/INSERT INTO hr_telegram_outbox/.test(sql)) { state.sent.push({key: args[0], actor: args[1], message: args[2]}); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  state.sent = [];
  const profile = {actor: 'payroll', permissions: {hrDesktopAccess: ['Payroll Management']}};
  const list = await payroll(db, profile, 'GET', new URLSearchParams({finalize: '1', site: SITE.id, month: '2026-11'}), {});
  // Each open line carries its designation and bank for the preview, the account masked.
  assert.deepEqual([list.open[0].designation, list.open[0].bank], ['Shift Incharge', {name: 'State Bank of India', accountNo: 'XXXXXXX6789', ifsc: 'SBIN0001234', branch: 'Chandrapur'}]);
  assert.deepEqual(list.open.map(o => [o.code, o.preview.gross, o.version]), [['CMPL1', 15000, 2], ['CMPL2', 30000, 5], ['CMPL4', 1000, 1]]);
  assert.deepEqual(list.finalized.map(f => f.code), ['CMPL3']);
  const line = (employeeId, version, pf = 1800, extra = {}) => ({employeeId, version, pf, esic: 0, pt: 200, tds: 0, ...extra});
  const out = await payroll(db, profile, 'POST', new URLSearchParams(), {action: 'finalize-muster', site: SITE.id, month: '2026-11',
    lines: [line(E1, 2), line(E2, 4), line(E3, 1), line(E4, 1, 1800, {tds: 5000})]});
  assert.deepEqual(out.finalized.map(f => [f.code, f.net]), [['CMPL1', 13000]]);
  assert.deepEqual(out.held.map(h => [h.code, h.reason]), [['CMPL2', 'Payroll changed after the table was read. Show the table again.'], ['CMPL3', 'Already finalized.'], ['CMPL4', 'Deductions exceed earnings.']]);
  assert.equal(state.updates.length, 1);
  assert.deepEqual([state.updates[0].inputs.statutoryReviewed, state.updates[0].inputs.pf, state.updates[0].slip.net, state.updates[0].slip.structureMonth], [true, 1800, 13000, '2026-01']);
  // The payslip keeps the designation and the account it was paid to.
  assert.deepEqual(state.updates[0].slip.employee, {name: 'A', code: 'CMPL1', designation: 'Shift Incharge', bank: {name: 'State Bank of India', accountNo: '30123456789', ifsc: 'SBIN0001234', branch: 'Chandrapur'}});
  assert.deepEqual(state.audit, ['FINALIZE_MUSTER_PAYSLIPS']);
  // Telegram: the employee's own message (no bank detail), then one summary to Site HR and Regional HR; never the finalizer.
  assert.deepEqual(state.sent.map(m => m.actor), ['asha', 'sitehr', 'viratsingh']);
  assert.match(state.sent[0].message, /PAYSLIP[\s\S]*November 2026[\s\S]*Paid days: 15 \/ 30[\s\S]*Net pay: Rs\. 13,000\.00/);
  assert.doesNotMatch(state.sent[0].message, /SBIN|6789|Bank/);
  assert.match(state.sent[1].message, /PAYSLIPS FINALIZED[\s\S]*Majri OC[\s\S]*Payslips: 1 · Total net pay: Rs\. 13,000\.00[\s\S]*Finalized by: payroll/);
  assert.equal(state.sent[1].key, state.sent[2].key);
  assert.equal(out.notice, 'Sent on Telegram to 1 of 1 employee and Site HR and Regional HR.');
  // A missing deduction is never finalized.
  const missing = await payroll(db, profile, 'POST', new URLSearchParams(), {action: 'finalize-muster', site: SITE.id, month: '2026-11', lines: [{employeeId: E1, version: 2, pf: 1800, esic: 0, pt: 200}]});
  assert.match(missing.held[0].reason, /valid amount for tds/);
  state.status = 'RHR';
  await assert.rejects(payroll(db, profile, 'POST', new URLSearchParams(), {action: 'finalize-muster', site: SITE.id, month: '2026-11', lines: [line(E1, 2)]}), /only after Site HR and Regional HR approve/);
});

test('payslips PDF: one page per finalized payslip of the muster, from the stored slip; none finalized is refused', async () => {
  const {payroll, payslipSection} = await import('./payroll.mjs');
  const muster = {siteId: SITE.id, siteName: SITE.name};
  const slip = (name, code, net) => ({employee: {name, code}, month: '2026-11', structureMonth: '2026-01', paidDays: 26, days: 30,
    earnings: {basic: 26000, hra: 0}, deductions: {pf: 1800, pt: 200}, gross: 26000, withheld: 2000, net});
  let periods = [
    {employee_id: 'e1', code: 'CMPL1', name: 'Asha', version: 3, inputs: {muster}, slip: slip('Asha', 'CMPL1', 24000)},
    {employee_id: 'e2', code: 'CMPL2', name: 'Bala', version: 2, inputs: {muster}, slip: null},
    {employee_id: 'e3', code: 'CMPL3', name: 'Chetan', version: 4, inputs: {muster}, slip: {...slip('Chetan', 'CMPL3', 23500), employee: {name: 'Chetan', code: 'CMPL3', designation: 'Clerk', bank: {name: 'Bank of India', accountNo: '1234 5678 9012', ifsc: 'BKID0001', branch: 'Majri'}}}}];
  const audit = [], detailReads = [];
  const db = {async query(sql, args = []) {
    if (/FROM hr_muster_approvals a JOIN hr_records s/.test(sql)) return {rows: [{status: 'APPROVED', id: SITE.id, name: SITE.name}]};
    if (/FROM hr_payroll_period p/.test(sql)) return {rows: periods};
    if (/AS designation/.test(sql)) { detailReads.push(args[0]); return {rows: args[0].map(id => ({id, designation: 'Now ' + id, bank_name: 'Current Bank', account_no: '999988887777', ifsc: 'HDFC0000001', branch: ''}))}; }
    if (/INSERT INTO hr_audit/.test(sql)) { audit.push([sql.match(/'([A-Z_]+)'/)[1], args[1]]); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const profile = {actor: 'payroll', permissions: {hrDesktopAccess: ['Payroll Management']}};
  const params = new URLSearchParams({payslips: '1', site: SITE.id, month: '2026-11'});
  const out = await payroll(db, profile, 'GET', params, {});
  assert.equal(out.fileName, 'Payslips-Majri-OC-2026-11.pdf');
  assert.equal(out.payslips, 2);
  const pdf = Buffer.from(out.pdfBase64, 'base64').toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.match(pdf, /\/Count 2 /);
  assert.match(pdf, /Asha - CMPL1/);
  assert.match(pdf, /Chetan - CMPL3/);
  assert.doesNotMatch(pdf, /Bala/);
  // Designation and bank: kept on Chetan's slip; Asha's older slip is printed with her current record. Account masked.
  assert.deepEqual(detailReads, [['e1']]);
  for (const shown of ['Clerk', 'Bank of India - Majri', 'XXXXXXXX9012', 'Now e1', 'XXXXXXXX7777', 'Current Bank'])
    assert.ok(pdf.includes(`(${shown}) Tj`), shown);
  assert.doesNotMatch(pdf, /999988887777|123456789012/);
  assert.match(pdf, /\/Im1 Do/);
  // Company name and address under the logo, on every page.
  assert.equal((pdf.match(/\(Caliber Mining and Logistics Ltd\) Tj/g) || []).length, 2);
  assert.equal((pdf.match(/\(CIN No.: L74999MH2014PLC255811\) Tj/g) || []).length, 2);
  assert.match(pdf, /Regd. Office: MIDC Chandrapur Industrial Area/);
  assert.match(pdf, /Corp. Office: 1101, Naniks Ashtavinayak Park Avenue/);
  assert.deepEqual(audit, [['DOWNLOAD_MUSTER_PAYSLIPS', {site: 'Majri OC', month: '2026-11', payslips: 2}]]);
  const section = payslipSection(slip('Asha', 'CMPL1', 24000), 'Majri OC');
  assert.deepEqual(section.rows.map(r => r[0]), ['Designation', 'Bank', 'Account no', 'IFSC', 'Paid days', 'Earnings', 'Basic salary', 'House rent allowance', 'Gross pay', 'Deductions', 'Employee PF', 'Professional tax', 'Total deductions', 'Net pay']);
  assert.deepEqual(section.rows.at(-1), ['Net pay', 'Rs. 24,000.00']);
  periods = periods.map(p => ({...p, slip: null}));
  await assert.rejects(payroll(db, profile, 'GET', params, {}), /No payslip of this muster is finalized yet/);
});

test('payslip PDF logo: the Caliber PNGs are read with transparency and drawn on every page', async () => {
  const {readPng, buildPdf} = await import('./pdf.mjs');
  const {payslipLogos} = await import('./payroll.mjs');
  const {deflateSync, inflateSync} = await import('node:zlib');
  const [mark, word] = payslipLogos().map(l => readPng(l.png));
  assert.deepEqual([mark.width, mark.height, Boolean(mark.alpha)], [92, 66, true]);
  assert.deepEqual([word.width, word.height], [292, 57]);
  // A 2 × 2 RGB image: row 1 unfiltered, row 2 "Up" (each byte + the one above).
  const chunk = (type, body) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); return b; };
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const raw = Buffer.from([0, 10, 20, 30, 40, 50, 60, 2, 1, 1, 1, 2, 2, 2]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const tiny = readPng(png);
  assert.deepEqual([...inflateSync(tiny.rgb)], [10, 20, 30, 40, 50, 60, 11, 21, 31, 42, 52, 62]);
  assert.equal(tiny.alpha, null);
  assert.throws(() => readPng(Buffer.from('not a png at all, really not one')), /Not a PNG/);
  const pdf = buildPdf({sections: [1, 2].map(n => ({title: 'P' + n, columns: [{label: 'A', width: 1}], rows: [['x']]})), logos: payslipLogos()}).toString('latin1');
  assert.match(pdf, /\/Count 2 /);
  assert.equal((pdf.match(/\/Im1 Do/g) || []).length, 2);
  assert.equal((pdf.match(/\/Im2 Do/g) || []).length, 2);
  assert.equal((pdf.match(/\/SMask \d+ 0 R/g) || []).length, 2);
  // Without logos the PDF has no image at all (the trial PDFs are unchanged).
  assert.doesNotMatch(buildPdf({title: 'T', columns: [{label: 'A', width: 1}], rows: [['x']]}).toString('latin1'), /XObject/);
});

test('one-employee payslip: designation and bank as kept in the slip, or the current record for an older slip; account masked', async () => {
  const {slipToShow} = await import('./payroll.mjs');
  const reads = [];
  const db = {async query(sql, args) { reads.push(args[0]); return {rows: [{id: 'e1', designation: 'Clerk', bank_name: 'Bank of India', account_no: '555566667777', ifsc: 'BKID0001', branch: ''}]}; }};
  const base = {month: '2026-11', net: 1};
  const kept = await slipToShow(db, 'e1', {...base, employee: {name: 'A', code: 'C1', designation: 'Driver Trainer', bank: {name: 'SBI', accountNo: '30123456789', ifsc: 'SBIN0001', branch: 'Majri'}}});
  assert.deepEqual(kept.employee, {name: 'A', code: 'C1', designation: 'Driver Trainer', bank: {name: 'SBI', accountNo: 'XXXXXXX6789', ifsc: 'SBIN0001', branch: 'Majri'}});
  assert.deepEqual(reads, []);
  const older = await slipToShow(db, 'e1', {...base, employee: {name: 'A', code: 'C1'}});
  assert.deepEqual(older.employee, {name: 'A', code: 'C1', designation: 'Clerk', bank: {name: 'Bank of India', accountNo: 'XXXXXXXX7777', ifsc: 'BKID0001', branch: ''}});
  assert.deepEqual(reads, [['e1']]);
});

test('a payslip finalized by hand tells only its employee; an employee without a Pulse login is counted, not told', async () => {
  const {notifyPayslips} = await import('./payroll.mjs');
  const sent = [];
  const db = {async query(sql, args) {
    if (/pulseUsername/.test(sql)) return {rows: [{id: 'e1', login: 'payroll'}, {id: 'e2', login: ''}]};
    if (/INSERT INTO hr_telegram_outbox/.test(sql)) { sent.push(args[1]); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const slip = {paidDays: 30, days: 30, net: 1000};
  // e1's login is the person finalizing: never told; e2 has no login.
  assert.equal(await notifyPayslips(db, 'payroll', {site: null, month: '2026-11', slips: [{employeeId: 'e1', slip}, {employeeId: 'e2', slip}]}),
    'Sent on Telegram to 0 of 2 employees. 1 employee has no Pulse login to tell.');
  assert.deepEqual(sent, []);
  assert.equal(await notifyPayslips(db, 'hrexec', {site: null, month: '2026-11', slips: [{employeeId: 'e1', slip}]}), 'Sent on Telegram to 1 of 1 employee.');
  assert.deepEqual(sent, ['payroll']);
});

test('payslips Excel: one row per finalized payslip with every earning and deduction, a total row, account masked', async () => {
  const {payroll, payslipExcel} = await import('./payroll.mjs');
  const muster = {siteId: SITE.id, siteName: SITE.name};
  const slip = (name, code, net, extra = {}) => ({employee: {name, code, designation: 'Clerk', bank: {name: 'SBI', accountNo: '30123456789', ifsc: 'SBIN0001', branch: 'Majri'}},
    month: '2026-11', structureMonth: '2026-01', paidDays: 26, days: 30, earnings: {basic: 26000, hra: 1000, ...extra}, deductions: {pf: 1800, pt: 200}, gross: 27000 + (extra.bonus || 0), withheld: 2000, net});
  const periods = [
    {employee_id: 'e1', code: 'CMPL1', name: 'Asha', version: 3, inputs: {muster}, slip: slip('Asha', 'CMPL1', 25000)},
    {employee_id: 'e2', code: 'CMPL2', name: 'Bala', version: 2, inputs: {muster}, slip: null},
    {employee_id: 'e3', code: 'CMPL3', name: 'Chetan', version: 4, inputs: {muster}, slip: slip('Chetan', 'CMPL3', 25500, {bonus: 500})}];
  const audit = [];
  const db = {async query(sql, args = []) {
    if (/FROM hr_muster_approvals a JOIN hr_records s/.test(sql)) return {rows: [{status: 'APPROVED', id: SITE.id, name: SITE.name}]};
    if (/FROM hr_payroll_period p/.test(sql)) return {rows: periods};
    if (/INSERT INTO hr_audit/.test(sql)) { audit.push(sql.match(/'([A-Z_]+)'/)[1]); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const profile = {actor: 'payroll', permissions: {hrDesktopAccess: ['Payroll Management']}};
  const out = await payroll(db, profile, 'GET', new URLSearchParams({payslipsExcel: '1', site: SITE.id, month: '2026-11'}), {});
  assert.equal(out.fileName, 'Payslips-Majri-OC-2026-11.xlsx');
  assert.equal(out.payslips, 2);
  assert.deepEqual(out.columns, ['Sr. No.', 'Employee ID', 'Name', 'Designation', 'Site', 'Month', 'Bank', 'Branch', 'Account no', 'IFSC', 'Paid days', 'Days in month',
    'Basic salary', 'House rent allowance', 'Bonus', 'Gross pay', 'Employee PF', 'Professional tax', 'Total deductions', 'Net pay']);
  assert.deepEqual(out.rows.map(r => [r['Employee ID'], r['Account no'], r.Bonus, r['Net pay']]), [['CMPL1', 'XXXXXXX6789', 0, 25000], ['CMPL3', 'XXXXXXX6789', 500, 25500], ['', '', 500, 50500]]);
  assert.equal(out.rows.at(-1).Name, 'Total');
  assert.equal(out.rows.at(-1)['Gross pay'], 54500);
  assert.ok(!JSON.stringify(out.rows).includes('30123456789'));
  assert.deepEqual(audit, ['DOWNLOAD_MUSTER_PAYSLIPS_EXCEL']);
  // Every row has a value for every column.
  for (const row of payslipExcel([periods[0].slip], 'Majri OC', '2026-11').rows) assert.deepEqual(Object.keys(row).sort(), payslipExcel([periods[0].slip], 'Majri OC', '2026-11').columns.slice().sort());
});

test('one-employee payslip Excel: the site export columns, one row, account masked; not before finalizing', async () => {
  const {payroll} = await import('./payroll.mjs');
  const E = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', audit = [];
  let period = {employee_id: E, month: '2026-11', inputs: {}, version: 3, slip: {employee: {name: 'Asha', code: 'CMPL1', designation: 'Clerk', bank: {name: 'SBI', accountNo: '30123456789', ifsc: 'SBIN0001', branch: 'Majri'}},
    month: '2026-11', structureMonth: '2026-01', paidDays: 26, days: 30, earnings: {basic: 26000}, deductions: {pf: 1800}, gross: 26000, withheld: 1800, net: 24200}};
  const db = {async query(sql, args = []) {
    if (/SELECT id,name,code,status FROM hr_records/.test(sql)) return {rows: [{id: E, name: 'Asha', code: 'CMPL1', status: 'ACTIVE'}]};
    if (/FROM hr_salary_structure WHERE employee_id=\$1/.test(sql)) return {rows: [{month: '2026-01', amounts: {basic: 30000, hra: 0, fixedAllowance: 0}, reason: ''}]};
    if (/SELECT \* FROM hr_payroll_period WHERE employee_id=\$1 AND month=\$2/.test(sql)) return {rows: period ? [period] : []};
    if (/settlement IS NOT NULL/.test(sql)) return {rows: []};
    if (/SELECT s.name FROM hr_records e JOIN hr_records s/.test(sql)) return {rows: [{name: 'Majri OC'}]};
    if (/INSERT INTO hr_audit/.test(sql)) { audit.push([sql.match(/'([A-Z_]+)'/)[1], args[1]]); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const profile = {actor: 'payroll', permissions: {hrDesktopAccess: ['Payroll Management']}};
  const params = new URLSearchParams({employee: E, month: '2026-11', excel: '1'});
  const out = await payroll(db, profile, 'GET', params, {});
  assert.equal(out.fileName, 'Payslip-CMPL1-2026-11.xlsx');
  assert.deepEqual(out.columns, ['Sr. No.', 'Employee ID', 'Name', 'Designation', 'Site', 'Month', 'Bank', 'Branch', 'Account no', 'IFSC', 'Paid days', 'Days in month',
    'Basic salary', 'Gross pay', 'Employee PF', 'Total deductions', 'Net pay']);
  assert.equal(out.rows.length, 1);
  assert.deepEqual([out.rows[0].Site, out.rows[0]['Account no'], out.rows[0]['Net pay']], ['Majri OC', 'XXXXXXX6789', 24200]);
  assert.deepEqual(audit, [['DOWNLOAD_PAYSLIP_EXCEL', E]]);
  period = {...period, slip: null};
  await assert.rejects(payroll(db, profile, 'GET', params, {}), /available when monthly payroll is finalized/);
});

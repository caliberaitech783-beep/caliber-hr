// OT edit per day / per duty (owner, 6 Dec 2026): Site HR raises, the RHR approves; OT is paid again.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOtChanges, otHours, otReason, tripDutyId, RHR_LOGINS, otRequester} from './ot-changes.mjs';
import {OT_PAID} from './payroll.mjs';

const duty = (site, day, shift, id) => JSON.stringify([JSON.stringify([site, day, shift]), id]);
const siteHr = {actor: 'sitehr', name: 'Site HR', permissions: {hrDesktopAccess: ['Attendance Management']}};
const rhr = {actor: 'vinodpinjarkar', name: 'Vinod Pinjarkar', permissions: {hrDesktopAccess: ['Approval Management']}};
const pm = {actor: 'pm1', assignedRole: 'Project Manager', permissions: {hrDesktopAccess: ['Attendance Management']}};

/** A pool that answers the queries of ot-changes.mjs from memory. */
function fakePool({finalized = false} = {}) {
  const changes = new Map(), audit = [], outbox = [], sql = [];
  const db = {
    async query(text, params = []) {
      sql.push(text);
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text) || /pg_advisory_xact_lock/.test(text)) return {rows: [], rowCount: 0};
      if (/joiningHierarchies/.test(text)) return {rows: [], rowCount: 0};
      if (/FROM hr_records WHERE kind='sites'.*lower\(regexp_replace/s.test(text)) return {rows: [{id: '11111111-1111-1111-1111-111111111111', name: 'Jayant OB East', code: 'NCL-JAYANT'}], rowCount: 1};
      if (/FROM hr_records WHERE kind='sites'/.test(text)) return {rows: [], rowCount: 0};
      if (/INSERT INTO hr_ot_changes/.test(text)) {
        const [id, kind, dutyId, siteId, site, siteCode, day, shift, number, employeeId, name, designation, computedHours, hours, attendance, reason, requestedBy] = params;
        if ([...changes.values()].some(c => c.dutyId === dutyId && c.status === 'PENDING')) throw Object.assign(new Error('dup'), {code: '23505'});
        changes.set(id, {id, kind, dutyId, siteId, site, siteCode, day, shift, number, employeeId, name, designation, computedHours, hours, attendance, reason, status: 'PENDING', requestedBy, decidedBy: '', decisionNote: ''});
        return {rows: [], rowCount: 1};
      }
      if (/FROM hr_ot_changes o WHERE o.id=\$1/.test(text)) { const c = changes.get(params[0]); return {rows: c ? [{...c}] : [], rowCount: c ? 1 : 0}; }
      if (/FROM hr_payroll_period/.test(text)) return {rows: finalized ? [{}] : [], rowCount: finalized ? 1 : 0};
      if (/SET status='REPLACED'/.test(text)) { for (const c of changes.values()) if (c.dutyId === params[0] && c.status === 'APPROVED') c.status = 'REPLACED'; return {rows: [], rowCount: 0}; }
      if (/UPDATE hr_ot_changes SET status=\$2/.test(text)) { const c = changes.get(params[0]); Object.assign(c, {status: params[1], decidedBy: params[2], decisionNote: params[3]}); return {rows: [], rowCount: 1}; }
      if (/INSERT INTO hr_audit/.test(text)) { audit.push(params); return {rows: [], rowCount: 1}; }
      if (/INSERT INTO hr_telegram_outbox/.test(text)) { outbox.push({event: params[0], actor: params[1], message: params[2]}); return {rows: [], rowCount: 1}; }
      if (/FROM hr_ot_changes o WHERE/.test(text)) return {rows: [...changes.values()], rowCount: changes.size};
      return {rows: [], rowCount: 0};
    },
    release() {},
  };
  return {pool: {...db, connect: async () => db}, changes, audit, outbox, sql};
}
const tripRequest = (extra = {}) => ({action: 'request', kind: 'TRIP', dutyId: duty('jayant ob east', '2026-12-04', 'S2', 'CMPL8812'), site: 'Jayant OB East',
  day: '2026-12-04', shift: 'S2', employeeId: 'CMPL8812', name: 'Ram Kumar', computedHours: 0, hours: 4, reason: 'Stayed for breakdown recovery', ...extra});
const today = () => '2026-12-06';

test('OT is paid again (owner, 6 Dec 2026)', () => assert.equal(OT_PAID, true));

test('OT hours, reason and trip duty ids are checked', () => {
  assert.equal(otHours(4), 4);
  assert.equal(otHours('7.5'), 7.5);
  assert.equal(otHours(0), 0);
  for (const bad of [-1, 16.5, 2.25, 'x', null, '']) assert.throws(() => otHours(bad), /0 to 16/);
  assert.throws(() => otReason('ok'), /reason/);
  assert.equal(otReason('  Breakdown   recovery '), 'Breakdown recovery');
  const id = duty('jayant ob east', '2026-12-04', 'S2', 'CMPL8812');
  assert.deepEqual(tripDutyId(id, {day: '2026-12-04', employeeId: 'cmpl8812'}), {id, siteKey: 'jayant ob east', shift: 'S2'});
  assert.throws(() => tripDutyId(id, {day: '2026-12-05', employeeId: 'CMPL8812'}), /does not match/);
  assert.throws(() => tripDutyId(id, {day: '2026-12-04', employeeId: 'CMPL1'}), /does not match/);
  assert.throws(() => tripDutyId('nonsense', {day: '2026-12-04', employeeId: 'CMPL8812'}), /Choose a trip card duty/);
});

test('who raises and who approves', () => {
  assert.equal(otRequester(siteHr), true);
  assert.equal(otRequester(pm), false, 'a PM does not raise OT changes');
  assert.ok(RHR_LOGINS.includes('vinodpinjarkar') && RHR_LOGINS.includes('viratsingh'));
});

test('Site HR raises a trip card OT change; the RHR is told; a second waiting change of the duty is refused', async () => {
  const {pool, changes, audit, outbox} = fakePool();
  const api = createOtChanges(pool, {today});
  const result = await api(siteHr, 'POST', tripRequest(), new URLSearchParams());
  assert.equal(result.requested, true);
  const saved = changes.get(result.id);
  assert.equal(saved.status, 'PENDING');
  assert.equal(saved.hours, 4);
  assert.equal(saved.computedHours, 0);
  assert.equal(audit.length, 1);
  assert.ok(outbox.some(m => m.actor === 'vinodpinjarkar' && /OT CHANGE/.test(m.message)), 'the NCL RHR is told on Telegram');
  await assert.rejects(api(siteHr, 'POST', tripRequest({hours: 8}), new URLSearchParams()), /already has an OT change waiting/);
});

test('a change is refused for a future day, an old day, bad hours or a PM', async () => {
  const {pool} = fakePool();
  const api = createOtChanges(pool, {today});
  await assert.rejects(api(siteHr, 'POST', tripRequest({day: '2026-12-07', dutyId: duty('jayant ob east', '2026-12-07', 'S2', 'CMPL8812')}), new URLSearchParams()), /passed or is today/);
  await assert.rejects(api(siteHr, 'POST', tripRequest({day: '2026-09-01', dutyId: duty('jayant ob east', '2026-09-01', 'S2', 'CMPL8812')}), new URLSearchParams()), /last 62 days/);
  await assert.rejects(api(siteHr, 'POST', tripRequest({hours: 20}), new URLSearchParams()), /0 to 16/);
  await assert.rejects(api(pm, 'POST', tripRequest(), new URLSearchParams()), /Attendance Management is required|Site HR raises/);
});

test('only the RHR approves; the raiser cannot; an approved change replaces the one before', async () => {
  const {pool, changes, outbox} = fakePool();
  const api = createOtChanges(pool, {today});
  const first = await api(siteHr, 'POST', tripRequest(), new URLSearchParams());
  await assert.rejects(api(siteHr, 'POST', {action: 'approve', id: first.id}, new URLSearchParams()), /Only the RHR/);
  await assert.rejects(api(rhr, 'POST', {action: 'reject', id: first.id, reason: 'no'}, new URLSearchParams()), /why it is rejected/);
  assert.deepEqual(await api(rhr, 'POST', {action: 'approve', id: first.id}, new URLSearchParams()), {done: true, status: 'APPROVED'});
  assert.ok(outbox.some(m => m.actor === 'sitehr' && /APPROVED/.test(m.message)), 'the raiser hears the result');
  await assert.rejects(api(rhr, 'POST', {action: 'approve', id: first.id}, new URLSearchParams()), /already approved/);
  const second = await api(siteHr, 'POST', tripRequest({hours: 8}), new URLSearchParams());
  await api(rhr, 'POST', {action: 'approve', id: second.id}, new URLSearchParams());
  assert.equal(changes.get(first.id).status, 'REPLACED');
  assert.equal(changes.get(second.id).status, 'APPROVED');
});

test('an RHR cannot approve an OT change they raised themselves', async () => {
  const {pool} = fakePool();
  const api = createOtChanges(pool, {today});
  const rhrWithAttendance = {...rhr, permissions: {hrDesktopAccess: ['Attendance Management']}};
  const own = await api(rhrWithAttendance, 'POST', tripRequest(), new URLSearchParams());
  await assert.rejects(api(rhrWithAttendance, 'POST', {action: 'approve', id: own.id}, new URLSearchParams()), /another RHR approves/);
});

test('a finalized payroll month refuses the approval; the raiser can withdraw a waiting change', async () => {
  const {pool, changes} = fakePool({finalized: true});
  const api = createOtChanges(pool, {today});
  const one = await api(siteHr, 'POST', tripRequest(), new URLSearchParams());
  await assert.rejects(api(rhr, 'POST', {action: 'approve', id: one.id}, new URLSearchParams()), /payroll .* is finalized/);
  await assert.rejects(api({...siteHr, actor: 'otherhr'}, 'POST', {action: 'cancel', id: one.id}, new URLSearchParams()), /Only the person who raised/);
  await api(siteHr, 'POST', {action: 'cancel', id: one.id}, new URLSearchParams());
  assert.equal(changes.get(one.id).status, 'CANCELLED');
});

test('the list says who may raise and who may approve', async () => {
  const {pool} = fakePool();
  const api = createOtChanges(pool, {today});
  await api(siteHr, 'POST', tripRequest(), new URLSearchParams());
  const forHr = await api(siteHr, 'GET', null, new URLSearchParams({from: '2026-12-01', to: '2026-12-06'}));
  assert.equal(forHr.canRequest, true);
  assert.equal(forHr.canApprove, false);
  assert.equal(forHr.changes[0].mine, true);
  const forRhr = await api(rhr, 'GET', null, new URLSearchParams());
  assert.equal(forRhr.canApprove, true);
  assert.equal(forRhr.canRequest, false);
  await assert.rejects(api({actor: 'nobody', permissions: {hrDesktopAccess: []}}, 'GET', null, new URLSearchParams()), /Attendance Management is required/);
});

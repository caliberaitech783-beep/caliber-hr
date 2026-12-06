// Leave requests › Cancel approved leave (owner, 2 Dec 2026: "REMOVE ALL LEAVE ENTRIES", "Majri leaves too").
import test from 'node:test';
import assert from 'node:assert/strict';
import {cancelApprovedLeave} from './leave-cancel.mjs';

const MAJRI = '30000000-0000-4000-8000-000000000001', JAYANT = '30000000-0000-4000-8000-000000000002';
const A = '40000000-0000-4000-8000-000000000001', B = '40000000-0000-4000-8000-000000000002';
const profile = {actor: 'site.hr'};

function setup(records) {
  const updates = [], audits = [], approvals = [], locks = [];
  const db = {query: async (sql, params) => {
    if (sql.includes('FOR UPDATE')) { locks.push(params[0]); return {rows: []}; }
    if (sql.includes("r.status='APPROVED'")) return {rows: records.filter(r => r.status === 'APPROVED' && (params[0] === null || params[0].includes(r.data.siteId)))
      .map(r => ({...r, site_name: r.data.siteId === MAJRI ? 'Majri OB' : 'Jayant OB', employee_code: r.data.empCode || '', employee_name: r.data.employeeName || ''}))};
    if (sql.includes('r.id::text=ANY($1)')) return {rows: records.filter(r => params[0].includes(r.id))};
    if (sql.startsWith('UPDATE hr_records')) { updates.push(params); return {rows: []}; }
    if (sql.startsWith('UPDATE hr_approvals')) { approvals.push(params[0]); return {rows: []}; }
    if (sql.startsWith('INSERT INTO hr_audit')) { audits.push(params); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  return {db, updates, audits, approvals, locks, run: (body, scope = [MAJRI]) => cancelApprovedLeave({pool: db, transaction: fn => fn(db), profile, scope, body})};
}
const leave = (id, extra = {}) => ({id, code: 'LR-' + id.slice(-1), version: 3, status: 'APPROVED',
  data: {siteId: MAJRI, empCode: 'CMLL1457', employeeName: 'RAJEEV RATAN SINGH', fromDate: '2026-11-01', toDate: '2026-11-15', days: 15, name: 'Approved leave (Excel import)', importedFrom: 'Majri.xlsx'}, ...extra});

test('lists only the approved leave of the login\'s sites', async () => {
  const {run} = setup([leave(A), leave(B, {data: {...leave(B).data, siteId: JAYANT}}), leave('40000000-0000-4000-8000-000000000003', {status: 'CANCELLED'})]);
  const listed = await run({list: true});
  assert.deepEqual(listed.leaves.map(l => l.id), [A]);
  assert.deepEqual(listed.leaves[0], {id: A, version: 3, code: 'LR-1', employeeCode: 'CMLL1457', employeeName: 'RAJEEV RATAN SINGH', site: 'Majri OB',
    fromDate: '2026-11-01', toDate: '2026-11-15', days: 15, reason: 'Approved leave (Excel import)', importedFrom: 'Majri.xlsx'});
  assert.equal((await run({list: true}, null)).leaves.length, 2);
});

test('cancels the chosen leaves together with the reason, keeps them, and writes the audit', async () => {
  const {run, updates, audits, approvals, locks} = setup([leave(A), leave(B)]);
  const result = await run({apply: true, reason: '  Imported by  mistake ', leaves: [{id: A, version: 3}, {id: B, version: 3}]});
  assert.deepEqual(result, {cancelled: 2, codes: ['LR-1', 'LR-2']});
  assert.deepEqual(locks, [[A, B]]);
  assert.equal(updates.length, 2);
  const saved = JSON.parse(updates[0][0]);
  assert.equal(saved.cancelReason, 'Imported by mistake');
  assert.equal(saved.cancelledBy, 'site.hr');
  assert.ok(saved.cancelledAt);
  assert.deepEqual(approvals, [A, B]);
  assert.equal(audits[0][1], 'CANCEL_APPROVED');
  assert.equal(audits[0][4].reason, 'Imported by mistake');
  assert.equal(audits[0][4].employee, 'CMLL1457');
  assert.equal(audits[0][4].before, 'APPROVED');
});

test('nothing is cancelled when one chosen leave changed, is no longer approved, or is at another site', async () => {
  const cases = [
    [[leave(A), leave(B, {version: 4})], /LR-2 changed/, 409],
    [[leave(A), leave(B, {status: 'CANCELLED'})], /LR-2 is cancelled, not approved/, 409],
    [[leave(A), leave(B, {data: {...leave(B).data, siteId: JAYANT}})], /not at a site of this login/, 403],
    [[leave(A)], /no longer exists/, 409],
  ];
  for (const [records, message, status] of cases) {
    const {run, updates, audits} = setup(records);
    await assert.rejects(run({apply: true, reason: 'Wrong entry', leaves: [{id: A, version: 3}, {id: B, version: 3}]}), error => message.test(error.message) && error.status === status);
    assert.equal(updates.length, 0);
    assert.equal(audits.length, 0);
  }
});

test('a reason and real leave ids are needed', async () => {
  const {run} = setup([leave(A)]);
  await assert.rejects(run({apply: true, reason: 'no', leaves: [{id: A, version: 3}]}), /5 letters at least/);
  await assert.rejects(run({apply: true, reason: 'Wrong entry', leaves: []}), /Cancel 1–2000 leaves/);
  await assert.rejects(run({apply: true, reason: 'Wrong entry', leaves: [{id: 'x', version: 3}]}), /Choose the leaves again/);
});

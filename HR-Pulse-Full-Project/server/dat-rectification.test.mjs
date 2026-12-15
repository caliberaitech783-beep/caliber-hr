import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER_CHANGE_REMARK} from './dat-rules.mjs';
import {buildRectification, checkChanges, cleanChanges, cleanManual, compareDay, createRectification, finalCode, finalReportCode, finalTotals, manualKind, manualSiteMismatch, otpMessage, punchLinkConflicts, rectificationRead, splitMessage, unlockMessage} from './dat-rectification.mjs';

test('a large Rectification read gets its own bounded database timeout and always releases the connection', async () => {
  const calls = [];
  const client = {query: async config => { calls.push(config); return {rows: []}; }, release: () => calls.push('release')};
  const result = await rectificationRead({connect: async () => client}, async db => {
    await db.query('SELECT $1::int AS n', [7]);
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(calls.slice(0, 4).map(call => call.text), ['BEGIN READ ONLY', "SET LOCAL statement_timeout = '85000ms'", 'SELECT $1::int AS n', 'COMMIT']);
  assert.deepEqual(calls[2].values, [7]);
  assert.ok(calls.slice(0, 4).every(call => call.query_timeout === 85_000));
  assert.equal(calls.at(-1), 'release');
});

test('a failed Rectification read rolls back and releases its connection', async () => {
  const calls = [];
  const client = {query: async config => { calls.push(config.text); return {rows: []}; }, release: () => calls.push('release')};
  await assert.rejects(rectificationRead({connect: async () => client}, async () => { throw new Error('failed read'); }), /failed read/);
  assert.deepEqual(calls, ['BEGIN READ ONLY', "SET LOCAL statement_timeout = '85000ms'", 'ROLLBACK', 'release']);
});

test('a manual attendance workbook clearly belonging to another site is rejected', () => {
  const counts = [{site_id: 'majri', site_name: 'Majri OC', matches: 518}, {site_id: 'dhoptala', site_name: 'Dhoptala OC (2nd)', matches: 2}];
  assert.deepEqual(manualSiteMismatch('dhoptala', counts), {id: 'majri', name: 'Majri OC', count: 518});
  assert.equal(manualSiteMismatch('majri', counts), null);
  assert.equal(manualSiteMismatch('dhoptala', [{site_id: 'majri', site_name: 'Majri OC', matches: 2}]), null, 'two transferred or stale lines do not identify a workbook');
  assert.equal(manualSiteMismatch('dhoptala', [{site_id: 'majri', site_name: 'Majri OC', matches: 6}, {site_id: 'sasti', site_name: 'Sasti OC', matches: 5}]), null, 'a mixed workbook is not guessed to be one site');
});

test('MP, HD, DO, HM or A with a manual P can be edited to P*; nothing else', () => {
  assert.deepEqual(compareDay({status: 'P', punches: 2, mark: 'P'}), {kind: 'ok', remark: '', final: 'P'});
  assert.deepEqual(compareDay({status: 'MP', punches: 1, mark: 'P'}), {kind: 'editable', remark: 'Missing punch', final: 'MP'});
  assert.deepEqual(compareDay({status: 'HD', punches: 2, mark: 'P'}), {kind: 'editable', remark: 'Half day in bio', final: 'HD'});
  assert.deepEqual(compareDay({status: 'DO', punches: 0, mark: 'P'}), {kind: 'editable', remark: 'Device outage', final: 'DO'});
  assert.deepEqual(compareDay({status: 'HM', punches: 2, mark: 'p'}), {kind: 'editable', remark: 'Working hours missing', final: 'HM'});
  for (const status of ['MP', 'HD', 'DO', 'HM', 'A'])
    assert.deepEqual(compareDay({status, punches: 1, mark: 'P', edit: {remark: 'Out not pressed'}}), {kind: 'corrected', remark: 'Out not pressed', final: 'P*'}, status);
  // Owner, 14 Dec 2026: A to P too, with the same manual P, remark and Directors' OTP.
  assert.deepEqual(compareDay({status: 'A', punches: 0, mark: 'P'}), {kind: 'editable', remark: 'Absent in bio', final: 'A'});
  // Manual A (and anything but P): never edited.
  for (const [status, mark] of [['A', 'A'], ['A', ''], ['A', 'HD'], ['MP', 'A'], ['DO', 'A'], ['HM', 'A'], ['HD', 'A'], ['MP', ''], ['MP', 'HD'], ['DO', 'HD'], ['P', 'A']]) {
    const day = compareDay({status, punches: 1, mark, edit: {remark: 'x'}});
    assert.ok(!['editable', 'corrected'].includes(day.kind), status + mark);
    assert.equal(day.final, status);
  }
  assert.equal(compareDay({status: 'A', punches: 0, mark: 'A'}).kind, 'ok');
  assert.equal(compareDay({status: 'A', punches: 2, mark: 'HD'}).remark, 'Short hours in bio, no edit');
  assert.equal(compareDay({status: 'P', punches: 2, mark: 'a'}).remark, 'Present in bio, manual A, no edit');
  assert.deepEqual(['P', ' pp', 'HD', 'Ab', 'PL', '-', '', 'ZZ'].map(manualKind), ['present', 'present', 'half', 'absent', 'leave', 'blank', 'blank', 'other']);
});

test('final code: leave, OD and holiday fill a day biometric does not show as worked', () => {
  assert.deepEqual([['A', 'PL'], ['A', 'H'], ['MP', 'OD'], ['P', 'H'], ['P*', 'PL'], ['A', ''], ['A', 'L']].map(([c, k]) => finalCode(c, k)), ['PL', 'PH', 'OD', 'P', 'P*', 'A', 'L']);
  assert.deepEqual(['P', 'P*', 'HD', 'MP', 'A', 'DO', 'HM', 'L', 'OD', 'PH', 'WO', ''].map(finalReportCode), ['P', 'P*', 'HD', 'A', 'A', 'A', 'A', 'L', 'OD', 'PH', 'WO', '']);
  assert.deepEqual(finalTotals(['P', 'P*', 'HD', 'MP', 'A', 'PL', 'L', 'OD', 'PH', 'DO', 'HM', '']), {present: 2.5, leave: 1, unpaidLeave: 1, od: 1, vtc: 0, ph: 1, wo: 0, absent: 4.5, check: 0});
  // VTC training (an approved OD request of duty type VTC training): its own mark, never counted as OD (owner, 1 Dec 2026).
  assert.deepEqual([finalCode('A', 'VTC'), finalCode('P', 'VTC'), finalReportCode('VTC')], ['VTC', 'P', 'VTC']);
  assert.deepEqual(finalTotals(['VTC', 'OD']), {present: 0, leave: 0, unpaidLeave: 0, od: 1, vtc: 1, ph: 0, wo: 0, absent: 0, check: 0});
});

const day = (date, status, punches = 0) => ({date, status, tone: '', minutes: 0, calc: [], punches: Array.from({length: punches}, () => ({time: '09:00 AM', kind: 'In'}))});
const D = ['2026-11-01', '2026-11-02'];
const register = {dates: D, machines: [{days: ['2026-11-01']}], people: [
  {biometricId: '1207', code: 'CMPL1207', name: 'Santosh', designation: 'SHIFT INCHARGE', department: 'MINING', days: [day(D[0], 'MP', 1), day(D[1], 'P', 2)]},
  {biometricId: '50', code: 'CMPL50', name: 'Driver', designation: 'TIPPER DRIVER', department: 'DRIVER', days: [day(D[0], 'MP', 1), day(D[1], 'P', 2)]}]};
const mark = (empId, d, m, extra = {}) => ({empId, aForm: '', name: 'N ' + empId, designation: 'CLERK', day: d, mark: m, ...extra});

test('the Excel is matched by employee number; drivers are left out; an Excel line with no punch is listed', () => {
  const manual = [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P'), mark('CMPL50', D[0], 'P'), mark('CMPL1408', D[0], 'P'), mark('CMPL1408', D[1], 'P'),
    mark('CMPL77', D[0], 'P', {designation: 'DUMPER OPERATOR'}), mark('CMPL88', D[0], 'P')];
  const people = buildRectification({register, manual, edits: [], locked: new Set(), master: new Map([['88', {code: 'CMPL88', name: 'X', designation: 'DRIVER', department: ''}]])});
  assert.deepEqual(people.map(p => p.code), ['CMPL1408', 'CMPL1207']);
  // No punch of CMPL1408 in these dates: no biometric ID to keep a change by, so even DO with a manual P is no edit.
  assert.deepEqual(people[0].days.map(d => [d.bio, d.kind, d.editable]), [['A', 'none', false], ['DO', 'none', false]]);
  assert.equal(people[0].days[1].remark, 'Device outage, no punch in these dates, no edit');
  assert.deepEqual(people[1].days.map(d => [d.kind, d.editable, d.final]), [['editable', true, 'MP'], ['ok', false, 'P']]);
  const edited = buildRectification({register, manual, edits: [{biometricId: '1207', day: D[0], remark: 'ok', by: 'hr'}], locked: new Set([D[0]])}).find(p => p.code === 'CMPL1207').days[0];
  assert.deepEqual([edited.kind, edited.final, edited.editable, edited.locked, edited.correctedBy], ['corrected', 'P*', true, true, 'hr'], "a locked day can still go into a Directors' OTP request");
});

test('a person with punches in the dates: an A with a manual P goes to P* by the OTP, on a locked day too, and back to A', () => {
  const reg = {dates: D, machines: [{days: D}], people: [{...register.people[0], days: [day(D[0], 'A'), day(D[1], 'P', 2)]}]};
  const manual = [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P')];
  const build = (edits, marks = manual) => buildRectification({register: reg, manual: marks, edits, locked: new Set([D[0]])});
  const asked = [{biometricId: '1207', date: D[0], to: 'P', remark: 'Present per site register'}];
  assert.deepEqual(checkChanges(build([]), asked).map(c => [c.bio, c.to, c.locked]), [['A', 'P', true]]);
  const [done] = build([{biometricId: '1207', day: D[0], remark: 'Present per site register', by: 'hr'}]);
  assert.deepEqual([done.days[0].kind, done.days[0].final], ['corrected', 'P*']);
  assert.equal(checkChanges([done], [{...asked[0], to: 'MP', remark: ''}])[0].bio, 'A');
  assert.throws(() => checkChanges(build([], [mark('CMLL1207', D[0], 'A')]), asked), /can no longer be changed to P/);
});

test('an NCL site is matched by A-Form No. when the employee number does not match', () => {
  const ncl = {...register, people: [{...register.people[0], biometricId: '9', code: 'CMPL1207'}]};
  const people = buildRectification({register: ncl, manual: [mark('T-5', D[0], 'P', {aForm: '9'})], edits: [], locked: new Set(), aForm: true});
  assert.equal(people.length, 1);
  assert.equal(people[0].days[0].kind, 'editable');
});

test('the uploaded marks are cleaned: dates outside the range and repeated IDs are left out', () => {
  const {rows, duplicates} = cleanManual([{id: 'cmpl1', marks: {[D[0]]: 'p', '2026-12-01': 'P', [D[1]]: ''}}, {id: 'CMLL0001', marks: {[D[0]]: 'A'}}], D[0], D[1]);
  assert.deepEqual(rows.map(r => [r.empId, r.day, r.mark]), [['CMPL1', D[0], 'P']]);
  assert.deepEqual(duplicates, ['CMLL0001']);
  assert.throws(() => cleanManual([{id: '1', marks: {}}], D[0], D[1]), /no attendance between 01-11-2026 and 02-11-2026/);
});

test('Biometric Exception Master: a listed day is never a mismatch or an edit; leave and holidays still show', () => {
  const ex = date => ({...day(date, 'P'), tone: 'green', exception: true, calc: ['On the Biometric Exception Master: no punch needed → P']});
  const listed = {dates: D, machines: [{days: D}], people: [
    {biometricId: 'EX-CMLL4100', code: 'CMLL4100', name: 'Ravi', designation: 'MANAGER', department: 'ADMIN', days: [ex(D[0]), ex(D[1])]},
    {biometricId: '77', code: 'CMLL77', name: 'Asha', designation: 'CLERK', department: 'HR', days: [day(D[0], 'P', 2), day(D[1], 'A')]}]};
  const calendar = new Map([['4100', new Map([[D[1], 'L']])], ['77', new Map([[D[1], 'L']])]]);
  const people = buildRectification({register: listed, manual: [mark('CMLL4100', D[0], 'A')], edits: [], locked: new Set(), calendar});
  const ravi = people.find(p => p.code === 'CMLL4100');
  assert.deepEqual(ravi.days.map(d => [d.bio, d.kind, d.editable, d.final, d.exception]), [['P', 'ok', false, 'P', true], ['P', 'ok', false, 'L', true]]);
  assert.equal(ravi.days[0].remark, 'Biometric exception: present, no punch needed');
  assert.deepEqual(people.find(p => p.code === 'CMLL77').days.map(d => [d.bio, d.final]), [['P', 'P'], ['A', 'L']], 'everyone else as before');
});

/* Edit needs a Director's OTP (owner, 29 Nov 2026): Office HR selects the changes and the Directors, one OTP on CMLLHRBOT. */
test('OTP changes are cleaned: one per employee and day, P needs a remark, dates in the range', () => {
  const rows = cleanChanges([{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}, {biometricId: '1207', date: D[0], to: 'P', remark: 'Out not pressed'}, {biometricId: '9', date: D[1], to: 'MP', remark: 'ignored'}], D[0], D[1]);
  assert.deepEqual(rows, [{biometricId: '1207', date: D[0], to: 'P', remark: 'Out not pressed'}, {biometricId: '9', date: D[1], to: 'MP', remark: ''}]);
  assert.throws(() => cleanChanges([], D[0], D[1]), /Select at least one change/);
  assert.throws(() => cleanChanges([{biometricId: '1', date: D[0], to: 'P', remark: ''}], D[0], D[1]), /Write a remark for 1 on 01-11-2026/);
  assert.throws(() => cleanChanges([{biometricId: '1', date: '2026-12-01', to: 'P', remark: 'abc'}], D[0], D[1]), /outside the chosen dates/);
  assert.throws(() => cleanChanges([{biometricId: '1', date: D[0], to: 'A', remark: 'abc'}], D[0], D[1]), /changed to P only/);
});

test('one Directors OTP accepts every selected rectification case without a 500-case cutoff', () => {
  const selected = Array.from({length: 1603}, (_, i) => ({biometricId: String(i + 1), date: D[i % 2], to: 'P', remark: 'Biometric machine was not working'}));
  assert.equal(cleanChanges(selected, D[0], D[1]).length, 1603);
});

test('only a missing punch (to P) or a P* (back to MP) can go into an OTP request', () => {
  const people = buildRectification({register, manual: [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P')], edits: [], locked: new Set()});
  assert.equal(checkChanges(people, [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}])[0].name, 'Santosh');
  assert.throws(() => checkChanges(people, [{biometricId: '1207', date: D[1], to: 'P', remark: 'abc'}]), /CMPL1207 Santosh on 02-11-2026 can no longer be changed/);
  assert.throws(() => checkChanges(people, [{biometricId: '1207', date: D[0], to: 'MP', remark: ''}]), /can no longer be changed to MP/);
  // HD and DO with a manual P go in too; the change carries the bio status for the CMLLHRBOT message.
  const other = {...register, people: [{...register.people[0], days: [day(D[0], 'HD', 2), day(D[1], 'DO')]}]};
  const both = buildRectification({register: other, manual: [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P')], edits: [], locked: new Set()});
  assert.deepEqual(checkChanges(both, [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}, {biometricId: '1207', date: D[1], to: 'P', remark: 'abc'}]).map(r => r.bio), ['HD', 'DO']);
  assert.match(otpMessage({site: 'Majri OC', from: D[0], to: D[1], rows: [{code: 'CMPL1207', name: 'Santosh', date: D[0], to: 'P', remark: 'abc', bio: 'HD'}, {code: 'CMPL1207', name: 'Santosh', date: D[1], to: 'MP', remark: '', bio: 'DO'}], otp: '1', requestedBy: 'x'}),
    /01-11-2026: HD → P \(abc\)\n.*\n {3}02-11-2026: P\* → DO \(correction taken back\)/);
});

test('the CMLLHRBOT message lists every employee and date under one OTP; long lists are split between changes', () => {
  const rows = Array.from({length: 60}, (_, i) => ({biometricId: String(i), code: 'CMLL' + (100 + (i % 10)), name: 'Person ' + (i % 10), date: D[i % 2], to: i === 0 ? 'MP' : 'P', remark: 'Punch missed, present per site register', locked: i === 1}));
  const text = otpMessage({site: 'Majri OC', from: D[0], to: D[1], rows, otp: '123456', requestedBy: 'Damini'});
  assert.match(text, /Site: Majri OC\nDates: 01-11-2026 to 02-11-2026\nRequested by: Damini \(Office HR\)\nChanges: 60 days, 10 employees/);
  assert.equal(text.match(/OTP: 123456/g).length, 1);
  assert.match(text, /1\. CMLL100 Person 0\n {3}01-11-2026: P\* → MP/);
  assert.match(text, /2\. CMLL101 Person 1\n {3}02-11-2026: MP → P \(Punch missed, present per site register\) · locked day/);
  const parts = splitMessage(text, 1500);
  assert.ok(parts.length > 1 && parts.every(p => p.length <= 1500));
  assert.equal(parts.join('\n'), text);
  assert.ok(parts.slice(1).every(p => /^\d+\. /.test(p)), 'never splits inside a change');
});

/** A small in-memory database with the rectification tables. */
function fakeDb() {
  const s = {manual: [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P')].map(m => ({emp_id: m.empId, a_form: '', name: m.name, designation: m.designation, day: m.day, mark: m.mark, file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'})),
    edits: [], locks: [], final: [], requests: []};
  const query = async (sql, p = []) => {
    if (/pg_advisory/.test(sql)) return {rows: []};
    if (/DELETE FROM hr_dat_locks/.test(sql)) { const gone = s.locks.filter(d => p[1].includes(d)); s.locks = s.locks.filter(d => !p[1].includes(d)); return {rows: gone.map(day => ({day, locked_by: 'hr'}))}; }
    if (/DELETE FROM hr_dat_manual/.test(sql)) { const gone = s.manual.filter(row => row.day >= p[1] && row.day <= p[2]); s.manual = s.manual.filter(row => row.day < p[1] || row.day > p[2]); return {rows: gone}; }
    if (/FROM hr_dat_manual/.test(sql)) return {rows: s.manual};
    if (/FROM hr_dat_punches p/.test(sql)) return {rows: []};
    if (/FROM hr_dat_corrections/.test(sql)) return {rows: s.edits.map(e => ({biometric_id: e.id, day: e.day, remark: e.remark, edited_by: e.by, edited_at: e.at || '2026-11-29T10:31:00Z'}))};
    if (/FROM hr_dat_locks/.test(sql)) return {rows: s.locks.map(day => ({day, locked_by: 'hr', locked_at: '2026-11-29'}))};
    if (/INSERT INTO hr_dat_corrections/.test(sql)) { s.edits = s.edits.filter(e => !(e.id === p[1] && e.day === p[2])); s.edits.push({id: p[1], day: p[2], remark: p[3], by: p[4]}); return {rows: []}; }
    if (/DELETE FROM hr_dat_corrections/.test(sql)) { s.edits = s.edits.filter(e => !(e.id === p[1] && e.day === p[2])); return {rows: []}; }
    if (/UPDATE hr_dat_final/.test(sql)) { s.final.push({day: p[1], key: p[2], status: p[3], remark: p[4]}); return {rows: []}; }
    if (/SET status='REPLACED'/.test(sql)) { s.requests.filter(r => r.status === 'PENDING' && r.action === p[1]).forEach(r => { r.status = 'REPLACED'; }); return {rows: []}; }
    if (/INSERT INTO hr_dat_edit_requests/.test(sql)) { s.requests.push({id: p[0], site_id: p[1], from_day: p[2], to_day: p[3], changes: JSON.parse(p[4]), directors: JSON.parse(p[5]), otp_hash: p[6], expires_at: p[7], attempts: 0, status: 'PENDING', requested_by: p[8], requested_name: p[9], action: p[10], requested_at: '2026-11-29T08:00:00Z'}); return {rows: []}; }
    if (/AS day,person_key,(employee_code,)?status,remark FROM hr_dat_final/.test(sql)) return {rows: s.kept || []};
    // The Final Report's read of locked days.
    if (/AS day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark\s+FROM hr_dat_final/.test(sql)) return {rows: s.kept || []};
    if (/INSERT INTO hr_dat_final/.test(sql)) { p[1].forEach((d, i) => s.final.push({day: d, key: p[2][i], code: p[3][i], status: p[7][i], remark: p[11][i], inserted: true})); return {rows: []}; }
    if (/DELETE FROM hr_dat_final WHERE .*person_key=/.test(sql)) { (s.removed ||= []).push([p[1], p[2]]); return {rows: [], rowCount: 1}; }
    if (/DELETE FROM hr_dat_final/.test(sql)) { const before = s.final.length; s.final = s.final.filter(f => !p[1].includes(f.day)); return {rows: [], rowCount: before - s.final.length}; }
    if (/attempts=attempts\+1/.test(sql)) { s.requests.find(r => r.id === p[0]).attempts++; return {rows: []}; }
    if (/SET status='CANCELLED'/.test(sql)) { const r = s.requests.find(q => q.id === p[0] && q.status === 'PENDING'); if (!r) return {rows: []}; Object.assign(r, {status: 'CANCELLED', otp_hash: null}); return {rows: [{action: r.action}]}; }
    if (/SET status='APPROVED'/.test(sql)) { Object.assign(s.requests.find(r => r.id === p[0]), {status: 'APPROVED', otp_hash: null, approved_by: p[1], approved_at: '2026-11-29T10:30:00Z'}); return {rows: []}; }
    if (/FROM hr_dat_edit_requests\s+WHERE site_id=\$1 AND status='APPROVED'/.test(sql)) return {rows: s.requests.filter(r => r.status === 'APPROVED' && (r.action || 'CHANGES') === 'CHANGES')};
    if (/FROM hr_dat_edit_requests\s+WHERE site_id=\$1 AND status='PENDING'/.test(sql)) return {rows: s.requests.filter(r => r.status === 'PENDING' && r.action === p[1]).slice(-1)};
    if (/FROM hr_dat_edit_requests WHERE id=\$1/.test(sql)) return {rows: s.requests.filter(r => r.id === p[0])};
    if (/requested_at>now..-make_interval/.test(sql)) return {rows: (s.justAsked === 'race' ? (s.asks = (s.asks || 0) + 1) > 1 : s.justAsked) ? [{}] : []};
    throw new Error('Unexpected query: ' + sql);
  };
  return {s, pool: {query}};
}
function rect(db, sent, extra = {}) {
  return createRectification(db.pool, {findSite: async () => ({id: 'site-1', name: 'Majri OC'}), validDay: d => /^\d{4}-\d{2}-\d{2}$/.test(d), datRegister: async () => register,
    matchIds: async () => new Map(), usesAForm: () => false, tx: fn => fn(db.pool), audit: async (_db, actor, action, detail) => sent.audit.push({actor, action, detail}),
    loadHrCalendar: async () => ({rows: []}), today: () => '2026-11-29', maxDays: 31, ...extra,
    officeHr: async (_db, site) => site === 'Majri OC' ? ['damini'] : [],
    directors: [{name: 'Mohit Chadda', username: 'mohitchadda'}, {name: 'Manish Chadda', username: 'manishchadda'}, {name: 'Rahul Chadda', username: 'rahulchadda'}],
    notify: async (_db, key, to, message) => sent.messages.push({key, to, message})});
}

test('raw DAT punches that were calculated Absent are reported as link conflicts', async () => {
  const db = {query: async (sql, params) => {
    assert.match(sql, /FROM hr_dat_punches p/);
    assert.deepEqual(params, [['22449'], '2026-11-01', '2026-11-30']);
    return {rows: [
      {number: '22449', day: '2026-11-30', biometric_id: '22449', device_serial: 'CEXJ230861482', machine_site_id: 'other-site', machine_name: 'General'},
      {number: '22449', day: '2026-11-30', biometric_id: '22449', device_serial: 'CEXJ230861482', machine_site_id: 'other-site', machine_name: 'General'}
    ]};
  }};
  const conflicts = await punchLinkConflicts(db, {id: 'dhoptala', name: 'Dhoptala OB 2nd'}, '2026-11-01', '2026-11-30',
    [{emp_id: 'CMLL22449', name: 'Employee 22449', day: '2026-11-30'}],
    [{code: 'CMLL22449', days: [{date: '2026-11-30', final: 'A'}]}]);
  assert.deepEqual(conflicts, [{employeeId: 'CMLL22449', name: 'Employee 22449', date: '2026-11-30', biometricIds: ['22449'], machines: ['General'], wrongSite: true,
    reason: "Punched on a machine of another site: check the machine's site in Biometric machines, or the employee's site"}]);
  assert.deepEqual(await punchLinkConflicts(db, {id: 'ncl', name: 'Dudhichua OB East'}, '2026-11-01', '2026-11-30', [], []), []);
});

test('each held line says why: this site (Unknown IDs), another site by name, or a machine with no site', async () => {
  const db = {query: async () => ({rows: [
    {number: '1137', day: '2026-11-23', biometric_id: '1137', device_serial: 'M1', machine_site_id: 'majri', machine_name: 'Majri gate', machine_site_name: 'Majri OC'},
    {number: '1139', day: '2026-11-13', biometric_id: '01139', device_serial: 'S1', machine_site_id: 'sasti', machine_name: 'Sasti gate', machine_site_name: 'Sasti OC'},
    {number: '1139', day: '2026-11-14', biometric_id: '1139', device_serial: 'X1', machine_site_id: '', machine_name: '', machine_site_name: ''}]})};
  const manual = [{emp_id: 'CMLL1137', name: 'A', day: '2026-11-23'}, {emp_id: 'CMLL1139', name: 'B', day: '2026-11-13'}, {emp_id: 'CMLL1139', name: 'B', day: '2026-11-14'}];
  const people = [{code: 'CMLL1137', days: [{date: '2026-11-23', final: 'A'}]}, {code: 'CMLL1139', days: [{date: '2026-11-13', final: 'A'}, {date: '2026-11-14', final: 'A'}]}];
  const [mine, other, none] = await punchLinkConflicts(db, {id: 'majri', name: 'Majri OC'}, '2026-11-01', '2026-11-30', manual, people);
  assert.equal(mine.wrongSite, false);
  assert.match(mine.reason, /this site's machine.*Unknown IDs for machine ID 1137/);
  assert.equal(other.wrongSite, true);
  assert.match(other.reason, /machine of Sasti OC/);
  assert.deepEqual(none.machines, ['X1']);
  assert.match(none.reason, /machine with no site/);
});

test('Lock attendance refuses an A when the employee has raw DAT punches', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, profile = {actor: 'damini', name: 'Damini'}, original = db.pool.query;
  db.pool.query = async (sql, p = []) => /FROM hr_dat_punches p/.test(sql)
    ? {rows: [{number: '1207', day: D[0], biometric_id: '1207', device_serial: 'wrong', machine_site_id: 'other-site', machine_name: 'Wrong site machine'}]}
    : original(sql, p);
  const api = rect(db, sent, {datRegister: async () => ({...register, people: []})});
  await assert.rejects(api(profile, 'dat/rectification/lock', 'POST', {site: 'Majri OC', from: D[0], to: D[1]}),
    e => e.status === 409 && /raw DAT punches but is calculated Absent/.test(e.message));
  assert.deepEqual(db.s.locks, []);
  assert.deepEqual(sent.audit, []);
});
const otpOf = message => message.match(/OTP: (\d{6})/)[1];
const notThis = otp => otp === '111111' ? '222222' : '111111';

test('a wrong manual attendance upload can be deleted without deleting biometric or rectification data', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent), profile = {actor: 'damini', name: 'Damini'};
  db.s.edits.push({id: '1207', day: D[0], remark: 'Approved correction', by: 'damini'});
  const done = await api(profile, 'dat/rectification/manual/delete', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.deepEqual(done, {deleted: 2, employees: 1, days: 2, files: ['x.xlsx']});
  assert.deepEqual(db.s.manual, []);
  assert.deepEqual(db.s.edits, [{id: '1207', day: D[0], remark: 'Approved correction', by: 'damini'}], 'approved rectifications are preserved');
  assert.deepEqual(sent.audit, [{actor: 'damini', action: 'DELETE_MANUAL_ATTENDANCE', detail: {site: 'Majri OC', from: D[0], to: D[1], files: ['x.xlsx'], employees: 1, days: 2, rows: 2}}]);

  const locked = fakeDb(), lockedSent = {messages: [], audit: []}, lockedApi = rect(locked, lockedSent); locked.s.locks.push(D[0]);
  await assert.rejects(lockedApi(profile, 'dat/rectification/manual/delete', 'POST', {site: 'Majri OC', from: D[0], to: D[1]}), /Unlock those dates before deleting/);
  assert.equal(locked.s.manual.length, 2);
  assert.deepEqual(lockedSent.audit, []);
});

test('a waiting OTP request is cancelled by the Office HR: the OTP stops working at once and nothing changes', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent);
  const officeHr = {actor: 'damini', name: 'Damini'}, other = {actor: 'sitehr', name: 'Site HR'};
  const asked = await api(officeHr, 'dat/rectification/otp', 'POST', {site: 'Majri OC', from: D[0], to: D[1], directors: ['mohitchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'Out punch missed'}]});
  const otp = otpOf(sent.messages[0].message);
  await assert.rejects(api(other, 'dat/rectification/cancel', 'POST', {site: 'Majri OC', id: asked.id}), e => e.status === 403);
  assert.deepEqual(await api(officeHr, 'dat/rectification/cancel', 'POST', {site: 'Majri OC', id: asked.id}), {cancelled: true});
  await assert.rejects(api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), e => e.status === 409 && /was cancelled/.test(e.message));
  await assert.rejects(api(officeHr, 'dat/rectification/cancel', 'POST', {site: 'Majri OC', id: asked.id}), e => e.status === 409 && /no longer waiting/.test(e.message));
  assert.equal(db.s.edits.length, 0);
});

test('Edit is locked; only the site Office HR asks, one OTP for the selection, and the OTP applies it, also on a locked day', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent);
  const officeHr = {actor: 'damini', name: 'Damini'}, other = {actor: 'sitehr', name: 'Site HR'};
  const params = new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]});
  await assert.rejects(api(officeHr, 'dat/rectification/edit', 'POST', {site: 'Majri OC', biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}), e => e.status === 403 && /Edit is locked/.test(e.message));
  const view = await api(other, 'dat/rectification', 'GET', null, params);
  assert.deepEqual([view.approval.canRequest, view.approval.officeHr, view.approval.directors.length, view.approval.pending], [false, ['damini'], 3, null]);
  const ask = {site: 'Majri OC', from: D[0], to: D[1], directors: ['mohitchadda', 'RahulChadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'Out punch missed'}]};
  await assert.rejects(api(other, 'dat/rectification/otp', 'POST', ask), e => e.status === 403 && /Only the Office HR of Majri OC/.test(e.message));
  await assert.rejects(api(officeHr, 'dat/rectification/otp', 'POST', {...ask, directors: []}), /Choose at least one Director/);

  db.s.locks.push(D[0]);   // a locked day is still changed, with the OTP
  const asked = await api(officeHr, 'dat/rectification/otp', 'POST', ask);
  assert.deepEqual([asked.count, asked.employees, asked.sentTo], [1, 1, ['Mohit Chadda', 'Rahul Chadda']]);
  assert.equal(sent.messages.length, 1);
  assert.deepEqual(sent.messages[0].to, ['mohitchadda', 'rahulchadda']);
  assert.match(sent.messages[0].message, /CMPL1207 Santosh\n {3}01-11-2026: MP → P \(Out punch missed\) · locked day/);
  assert.equal(db.s.edits.length, 0, 'nothing changes before the OTP');
  const otp = otpOf(sent.messages[0].message);
  const pending = (await api(officeHr, 'dat/rectification', 'GET', null, params)).approval;
  assert.deepEqual([pending.canRequest, pending.pending.id, pending.pending.count, pending.pending.directors], [true, asked.id, 1, ['Mohit Chadda', 'Rahul Chadda']]);

  await assert.rejects(api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp: notThis(otp)}), /Wrong OTP \(4 attempts left\)/);
  await assert.rejects(api(other, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), e => e.status === 403);
  const done = await api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp});
  assert.deepEqual([done.applied, done.locked], [1, 1]);
  assert.deepEqual(db.s.edits, [{id: '1207', day: D[0], remark: 'Out punch missed', by: "damini (Directors' OTP)"}]);
  assert.deepEqual(db.s.final, [{day: D[0], key: '1207', status: 'P*', remark: 'Out punch missed'}], 'the locked final status follows');
  await assert.rejects(api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), /already made with this OTP/);
  assert.deepEqual(sent.audit.map(a => a.action), ['RECTIFICATION_OTP_REQUEST', 'RECTIFICATION_OTP_APPLIED']);
  // Owner, 15 Dec 2026: the P* carries its request for the download: who asked, when, the Directors, who entered the OTP, when.
  const fixed = (await api(officeHr, 'dat/rectification', 'GET', null, params)).people.find(p => p.biometricId === '1207').days.find(d => d.date === D[0]);
  assert.equal(fixed.kind, 'corrected');
  assert.equal(fixed.correctedAt, '2026-11-29T10:31:00.000Z');
  assert.deepEqual(fixed.correction, {requestedBy: fixed.correction.requestedBy, requestedAt: '2026-11-29T08:00:00.000Z', directors: ['Mohit Chadda', 'Rahul Chadda'], approvedBy: 'damini', approvedAt: '2026-11-29T10:30:00.000Z'});
  assert.ok(fixed.correction.requestedBy);

  // A new request replaces the open one: its OTP stops working.
  const first = await api(officeHr, 'dat/rectification/otp', 'POST', {...ask, changes: [{biometricId: '1207', date: D[0], to: 'MP', remark: ''}]});
  const firstOtp = otpOf(sent.messages.at(-1).message);
  await api(officeHr, 'dat/rectification/otp', 'POST', {...ask, changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'New remark'}]});
  await assert.rejects(api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: first.id, otp: firstOtp}), /newer OTP was requested/);
});

test('five wrong OTPs close the request', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent), hr = {actor: 'damini', name: 'Damini'};
  const asked = await api(hr, 'dat/rectification/otp', 'POST', {site: 'Majri OC', from: D[0], to: D[1], directors: ['manishchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}]});
  const otp = otpOf(sent.messages[0].message);
  for (let i = 0; i < 5; i++) await assert.rejects(api(hr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp: notThis(otp)}), /Wrong OTP/);
  await assert.rejects(api(hr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), e => e.status === 429);
  assert.equal(db.s.edits.length, 0);
});

test('Final Report excludes unlocked dates missing from the manual sheet and from totals', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent);
  db.s.manual = db.s.manual.filter(r => r.day === D[0]);
  const out = await api({actor: 'hr', name: 'HR'}, 'dat/final', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  assert.deepEqual(out.dates, [D[0]]);
  assert.deepEqual(out.manualMissing, [D[1]]);
  assert.equal(out.people.every(p => p.days.length === 1), true);
  assert.equal(out.people.find(p => p.code === 'CMPL1207').totals.present, 0, 'the present second day is excluded from totals with its missing manual mark');
});

/* Owner, 15 Dec 2026: the Final Report's download names each P*'s Directors' OTP request. */
test('Final Report gives each P* the Directors\' OTP request that made it', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent), hr = {actor: 'damini', name: 'Damini'};
  const asked = await api(hr, 'dat/rectification/otp', 'POST', {site: 'Majri OC', from: D[0], to: D[1], directors: ['mohitchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'Out punch missed'}]});
  await api(hr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp: otpOf(sent.messages[0].message)});
  const out = await api(hr, 'dat/final', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  const days = out.people.find(p => p.key === '1207').days;
  assert.equal(days[0].code, 'P*');
  assert.deepEqual({...days[0].correction, requestedBy: ''}, {by: "damini (Directors' OTP)", at: '2026-11-29T10:31:00.000Z', requestedBy: '', requestedAt: '2026-11-29T08:00:00.000Z',
    directors: ['Mohit Chadda'], approvedBy: 'damini', approvedAt: '2026-11-29T10:30:00.000Z'});
  assert.equal(days[1].correction, undefined, 'a day that is not P* carries none');
});

test('the site route of Approval Master > Rectification OTP decides who asks and which Directors may get the OTP', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  const api = rect(db, sent, {otpRoute: async () => ({officeHr: ['sanketdeshkar'], directors: [{name: 'Manish Chadda', username: 'manishchadda'}]})});
  const view = await api({actor: 'sanketdeshkar'}, 'dat/rectification', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  assert.deepEqual([view.approval.canRequest, view.approval.officeHr, view.approval.directors.map(d => d.username)], [true, ['sanketdeshkar'], ['manishchadda']]);
  const ask = {site: 'Majri OC', from: D[0], to: D[1], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'Out punch missed'}]};
  await assert.rejects(api({actor: 'damini'}, 'dat/rectification/otp', 'POST', {...ask, directors: ['manishchadda']}), e => e.status === 403);
  await assert.rejects(api({actor: 'sanketdeshkar'}, 'dat/rectification/otp', 'POST', {...ask, directors: ['mohitchadda']}), /Choose at least one Director/);
  const asked = await api({actor: 'sanketdeshkar', name: 'Sanket'}, 'dat/rectification/otp', 'POST', {...ask, directors: ['mohitchadda', 'manishchadda']});
  assert.deepEqual([asked.sentTo, sent.messages[0].to], [['Manish Chadda'], ['manishchadda']]);
  const none = rect(fakeDb(), sent, {otpRoute: async () => ({officeHr: [], directors: []})});
  await assert.rejects(none({actor: 'sanketdeshkar'}, 'dat/rectification/otp', 'POST', {...ask, directors: ['manishchadda']}), /Approval Master › Rectification OTP first/);
});

/* Unlock (owner, 29 Nov 2026): a locked day opens again only with a Director's OTP. */
test("a locked day is opened again only with the Directors' OTP the site's Office HR asked for", async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent);
  const officeHr = {actor: 'damini', name: 'Damini'}, other = {actor: 'sitehr', name: 'Site HR'};
  const ask = {site: 'Majri OC', from: D[0], to: D[1], reason: 'Manual sheet of 1 Nov was wrong', directors: ['manishchadda']};
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/otp', 'POST', ask), e => e.status === 409 && /None of these dates is locked/.test(e.message));
  db.s.locks.push(D[0]); db.s.final.push({day: D[0], key: '1207', status: 'MP', remark: ''});
  await assert.rejects(api(other, 'dat/rectification/unlock/otp', 'POST', ask), e => e.status === 403);
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/otp', 'POST', {...ask, reason: ''}), /Write why/);
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/otp', 'POST', {...ask, directors: []}), /Choose at least one Director/);

  // A pending changes request is not replaced by an unlock request.
  const change = await api(officeHr, 'dat/rectification/otp', 'POST', {site: 'Majri OC', from: D[0], to: D[1], directors: ['mohitchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}]});
  const asked = await api(officeHr, 'dat/rectification/unlock/otp', 'POST', ask);
  assert.deepEqual([asked.days, asked.sentTo], [[D[0]], ['Manish Chadda']]);
  const message = sent.messages.at(-1);
  assert.deepEqual(message.to, ['manishchadda']);
  assert.match(message.message, /UNLOCK BIOMETRIC ATTENDANCE\n\nSite: Majri OC\nLocked days: 1 \(01-11-2026\)\nLocked by: hr\nRequested by: Damini \(Office HR\)\nReason: Manual sheet of 1 Nov was wrong/);
  const view = (await api(officeHr, 'dat/rectification', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}))).approval;
  assert.deepEqual([view.pending.id, view.unlockPending.id, view.unlockPending.days], [change.id, asked.id, [D[0]]]);
  assert.deepEqual(db.s.locks, [D[0]], 'nothing opens before the OTP');

  const otp = otpOf(message.message);
  await assert.rejects(api(officeHr, 'dat/rectification/otp/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), /Request the OTP first/, 'an unlock OTP never applies changes');
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/verify', 'POST', {site: 'Majri OC', id: change.id, otp}), /Request the OTP first/, 'a changes OTP never unlocks');
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/verify', 'POST', {site: 'Majri OC', id: asked.id, otp: notThis(otp)}), /Wrong OTP \(4 attempts left\)/);
  await assert.rejects(api(other, 'dat/rectification/unlock/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), e => e.status === 403);
  const done = await api(officeHr, 'dat/rectification/unlock/verify', 'POST', {site: 'Majri OC', id: asked.id, otp});
  assert.deepEqual(done.unlocked, [D[0]]);
  assert.deepEqual([db.s.locks, db.s.final], [[], []]);
  await assert.rejects(api(officeHr, 'dat/rectification/unlock/verify', 'POST', {site: 'Majri OC', id: asked.id, otp}), /already unlocked/);
  const audit = sent.audit.find(a => a.action === 'UNLOCK_ATTENDANCE');
  assert.deepEqual([audit.actor, audit.detail.days, audit.detail.reason, audit.detail.lockedBy, audit.detail.finalRows], ['damini', [D[0]], 'Manual sheet of 1 Nov was wrong', ['hr'], 1]);
  assert.equal(db.s.requests.find(r => r.id === change.id).status, 'PENDING', 'the changes request is still open');
});

test('the unlock message names a long range by its ends', () => {
  const days = Array.from({length: 40}, (_, i) => `2026-10-${String((i % 30) + 1).padStart(2, '0')}`);
  assert.match(unlockMessage({site: 'S', days, reason: 'r', otp: '123456', requestedBy: 'x'}), /Locked days: 40 \(01-10-2026 to /);
});

test('an Excel line with no punch gets its approved OD from the HR calendar (CMLL19648, owner 3 Dec 2026)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, asked = [];
  db.s.manual.push(...[D[0], D[1]].map(day => ({emp_id: 'CMPL19648', a_form: '', name: 'SARBESWAR PALAI', designation: 'MIS REPORTER', day, mark: 'P',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'})));
  const api = rect(db, sent, {loadHrCalendar: async (_pool, codes) => {
    asked.push(...codes);
    return {rows: [{code: 'CMLL19648', days: [D[0], D[1]].map(date => ({date, calendar: 'OD'}))}]};
  }});
  const out = await api({actor: 'hr', name: 'HR'}, 'dat/rectification', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  assert.ok(asked.includes('19648'), 'the Excel-only number is read from the HR calendar');
  const palai = out.people.find(p => p.key === 'X:CMPL19648');
  assert.deepEqual(palai.days.map(d => d.final), ['OD', 'OD']);
});

test('Refresh locked days turns a locked A into the approved OD, and nothing else (CMLL19648, owner 3 Dec 2026)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual.push(...[D[0], D[1]].map(day => ({emp_id: 'CMPL19648', a_form: '', name: 'SARBESWAR PALAI', designation: 'MIS REPORTER', day, mark: 'P',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'})));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [D[0], D[1]].flatMap(day => [{day, person_key: 'X:CMPL19648', status: 'A', remark: 'Marked red, no edit'},
    {day, person_key: register.people[0].biometricId, status: 'P', remark: ''}]);
  const api = rect(db, sent, {loadHrCalendar: async () => ({rows: [{code: 'CMLL19648', days: [D[0], D[1]].map(date => ({date, calendar: 'OD'}))},
    {code: register.people[0].code, days: [D[0], D[1]].map(date => ({date, calendar: 'PL'}))}]})});
  const body = {site: 'Majri OC', from: D[0], to: D[1]};
  await assert.rejects(api({actor: 'someone', name: 'X'}, 'dat/final/refresh', 'POST', body), /Only the Office HR of Majri OC or an HR administrator/);
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', body);
  assert.equal(out.updated, 2);
  assert.deepEqual(out.employees, [{code: 'CMPL19648', name: 'SARBESWAR PALAI', days: [{date: D[0], from: 'A', to: 'OD'}, {date: D[1], from: 'A', to: 'OD'}]}]);
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['X:CMPL19648', D[0], 'OD'], ['X:CMPL19648', D[1], 'OD']], 'the locked P of the punched person stays');
  assert.match(db.s.final[0].remark, /Marked red, no edit · HR calendar refresh: OD/);
  assert.equal(sent.audit.at(-1).action, 'REFRESH_LOCKED_ATTENDANCE');
  // Run again: nothing left to change once stored. With no locked day it says so.
  db.s.locks = [];
  await assert.rejects(api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', body), /No locked day/);
});

test('a public holiday inside approved paid leave is PL in Rectification, and Refresh turns a locked PH of it into PL (owner, 5 Dec 2026)', async () => {
  // Rectification: the HR calendar gives PL for the holiday inside the leave (attendance-register.mjs), so the final is PL.
  const noPunch = {...register, people: [{...register.people[0], days: [day(D[0], 'A'), day(D[1], 'A')]}]};
  const [p] = buildRectification({register: noPunch, manual: [], edits: [], locked: new Set(), calendar: new Map([['1207', new Map([[D[0], 'PL'], [D[1], 'H']])]])});
  assert.deepEqual(p.days.map(d => d.final), ['PL', 'PH'], 'a holiday outside the leave stays PH');
  // A day locked as PH before the rule: Refresh makes it PL; a PH outside the leave stays.
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.locks = [D[0], D[1]];
  db.s.kept = [{day: D[0], person_key: '1207', status: 'PH', remark: 'Diwali'}, {day: D[1], person_key: '1207', status: 'PH', remark: 'Diwali'}];
  const api = rect(db, sent, {datRegister: async () => noPunch,
    loadHrCalendar: async () => ({rows: [{code: 'CMPL1207', days: [{date: D[0], calendar: 'PL'}, {date: D[1], calendar: 'H'}]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 1);
  assert.deepEqual(out.employees, [{code: 'CMPL1207', name: 'Santosh', days: [{date: D[0], from: 'PH', to: 'PL'}]}]);
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['1207', D[0], 'PL']]);
  assert.equal(db.s.final[0].remark, 'Diwali · Public holiday inside paid leave counted as PL (was PH)');
  assert.equal(sent.audit.at(-1).action, 'REFRESH_LOCKED_ATTENDANCE');
});

test('Refresh locked days turns every OUT-only A into P, but not an unmatched IN (all-site rule)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.locks = [D[0], D[1]];
  db.s.kept = [
    {day: D[0], person_key: '1207', status: 'A', remark: 'Old locked result with stale biometric status'},
    {day: D[1], person_key: '1207', status: 'A', remark: 'Single IN remains absent while locked'}
  ];
  const outOnlyRegister = {...register, people: [{...register.people[0], days: [
    {...day(D[0], 'P'), punches: [{time: '06:46 PM', kind: 'Out'}, {time: '06:46 PM', kind: 'Out'}], calc: ['Unmatched OUT punch counts as present at every site → P']},
    {...day(D[1], 'MP'), punches: [{time: '08:00 AM', kind: 'In'}], calc: ['→ MP']}
  ]}]};
  const api = rect(db, sent, {datRegister: async () => outOnlyRegister});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 1);
  assert.deepEqual(out.employees, [{code: 'CMPL1207', name: 'Santosh', days: [{date: D[0], from: 'A', to: 'P'}]}]);
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['1207', D[0], 'P']]);
  assert.match(db.s.final[0].remark, /Unmatched OUT punch counted present \(was A\)/);
  assert.equal(sent.audit.at(-1).action, 'REFRESH_LOCKED_ATTENDANCE');
});

const outOnlyDay = date => ({...day(date, 'P'), punches: [{time: '06:46 PM', kind: 'Out'}], calc: ['Unmatched OUT punch counts as present at every site → P']});

test('manual A wins over an OUT-only day; a manual P or no mark keeps it P (owner, 4 Dec 2026)', () => {
  const reg = {dates: D, machines: [{days: D}], people: [{...register.people[0], days: [outOnlyDay(D[0]), outOnlyDay(D[1])]}]};
  const [p] = buildRectification({register: reg, manual: [mark('CMLL1207', D[0], 'A'), mark('CMLL1207', D[1], 'P')], edits: [], locked: new Set()});
  assert.deepEqual(p.days.map(d => [d.final, d.manualAWins, d.kind]), [['A', true, 'mismatch'], ['P', false, 'ok']]);
  assert.equal(p.days[0].remark, 'Only unmatched OUT punch in bio, manual A wins');
  // Approved leave still fills the manual-A day.
  const [l] = buildRectification({register: reg, manual: [mark('CMLL1207', D[0], 'A')], edits: [], locked: new Set(), calendar: new Map([['1207', new Map([[D[0], 'L']])]])});
  assert.equal(l.days[0].final, 'L');
  // A normal duty with a manual A is unchanged (bio P wins there, as before).
  const [n] = buildRectification({register: {...reg, people: [{...register.people[0], days: [day(D[0], 'P', 2)]}]}, manual: [mark('CMLL1207', D[0], 'A')], edits: [], locked: new Set()});
  assert.deepEqual([n.days[0].final, n.days[0].manualAWins], ['P', false]);
});

test('the lock check does not count a manual-A-wins day as a broken punch link', async () => {
  const db = {query: async () => ({rows: [{number: '1207', day: D[0], biometric_id: '1207', device_serial: 'X', machine_site_id: 's1', machine_name: 'M'}]})};
  const manual = [{emp_id: 'CMLL1207', name: 'Santosh', day: D[0]}];
  const person = final => [{code: 'CMLL1207', days: [{date: D[0], final, manualAWins: final === 'A'}]}];
  assert.deepEqual(await punchLinkConflicts(db, {id: 's1', name: 'Majri OC'}, D[0], D[0], manual, person('A')), []);
  assert.equal((await punchLinkConflicts(db, {id: 's1', name: 'Majri OC'}, D[0], D[0], manual, [{code: 'CMLL1207', days: [{date: D[0], final: 'A'}]}])).length, 1, 'any other A with punches still blocks');
});

test('Refresh locked days puts back A where an OUT-only P was refreshed over a manual A, and never makes such a day P', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: 'A',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [
    {day: D[0], person_key: '1207', status: 'P', remark: 'Bio A, manual A · Unmatched OUT punch counted present (was A)'},
    {day: D[1], person_key: '1207', status: 'A', remark: 'Bio A, manual A'}
  ];
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [outOnlyDay(D[0]), outOnlyDay(D[1])]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 1);
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'P', to: 'A'}]);
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['1207', D[0], 'A']]);
  assert.match(db.s.final[0].remark, /Manual A wins over unmatched OUT punch \(was P\)$/);
});

// Hard rule (owner, 5 Dec 2026): a single punch of 1–30 Nov 2026 is P; dat-rules.mjs marks such a day singlePunch.
const singleDay = (date, kind = 'In') => ({...day(date, 'P'), singlePunch: true, punches: [{time: '08:00 AM', kind}],
  calc: [kind === 'Out' ? 'Unmatched OUT punch counts as present at every site → P' : 'Single punch counts as present (hard rule for 1–30 Nov 2026) → P']});

test('a single punch of November 2026 is P whatever the manual sheet says, and is not put up for an OTP', () => {
  const reg = {dates: D, machines: [{days: D}], people: [{...register.people[0], days: [singleDay(D[0]), singleDay(D[1], 'Out')]}]};
  for (const marks of [['A', 'A'], ['P', 'P'], ['', '']]) {
    const [p] = buildRectification({register: reg, manual: marks.map((m, i) => mark('CMLL1207', D[i], m)).filter(m => m.mark), edits: [], locked: new Set()});
    assert.deepEqual(p.days.map(d => [d.final, d.kind, d.editable, d.singlePunch, d.manualAWins]), [['P', 'ok', false, true, false], ['P', 'ok', false, true, false]], marks.join());
    assert.equal(p.days[0].remark, 'Single punch counted present (hard rule for 1–30 Nov 2026)');
  }
  // A day corrected to P* through the Directors' OTP before the rule keeps its P* audit mark.
  const [c] = buildRectification({register: reg, manual: [mark('CMLL1207', D[0], 'P')], edits: [{biometricId: '1207', day: D[0], remark: 'Out not pressed', by: 'hr'}], locked: new Set()});
  assert.deepEqual([c.days[0].final, c.days[0].kind, c.days[0].correctedBy], ['P*', 'corrected', 'hr']);
  // Approved leave of the day does not replace a day present.
  const [l] = buildRectification({register: reg, manual: [], edits: [], locked: new Set(), calendar: new Map([['1207', new Map([[D[0], 'PL']])]])});
  assert.equal(l.days[0].final, 'P');
});

test('Refresh locked days makes a locked single-punch MP or A of November 2026 P, also over a manual A', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: 'A',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [
    {day: D[0], person_key: '1207', status: 'MP', remark: 'Missing punch, manual A, no edit'},
    // A single OUT that the refresh of 4 Dec put back to A because the manual sheet said A.
    {day: D[1], person_key: '1207', status: 'A', remark: 'Unmatched OUT punch counted present (was A) · Manual A wins over unmatched OUT punch (was P)'}
  ];
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [singleDay(D[0]), singleDay(D[1], 'Out')]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 2);
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'MP', to: 'P'}, {date: D[1], from: 'A', to: 'P'}]);
  assert.deepEqual(db.s.final.map(f => f.status), ['P', 'P']);
  assert.match(db.s.final[0].remark, /Single punch counted present \(hard rule for 1–30 Nov 2026\) \(was MP\)$/);
  // A second run changes nothing: a locked P made by the rule is not taken back by the manual A.
  db.s.kept = db.s.final.map(f => ({day: f.day, person_key: f.key, status: f.status, remark: f.remark}));
  const again = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(again.updated, 0);
});

test('HM is P up to 30 Nov 2026 unless the manual sheet says A; from 1 Dec it stays HM (owner, 4 Dec 2026)', () => {
  const N = ['2026-11-29', '2026-11-30', '2026-12-01'];
  const reg = {dates: N, machines: [{days: N}], people: [{...register.people[0], days: N.map(d => day(d, 'HM', 2))}]};
  const rate = marks => buildRectification({register: reg, manual: N.map((d, i) => mark('CMLL1207', d, marks[i])), edits: [], locked: new Set()})[0].days;
  assert.deepEqual(rate(['P', 'P', 'P']).map(d => [d.final, d.hmPresent, d.editable]), [['P', true, false], ['P', true, false], ['HM', false, true]]);
  assert.deepEqual(rate(['A', '', 'A']).map(d => d.final), ['HM', 'P', 'HM'], 'manual A wins; no manual mark is P');
  assert.match(rate(['P', 'P', 'P'])[0].remark, /counted present up to 30 Nov 2026/);
  // A day already corrected to P* keeps P*.
  const fixed = buildRectification({register: reg, manual: N.map(d => mark('CMLL1207', d, 'P')), edits: [{biometricId: '1207', day: N[0], remark: 'ok', by: 'hr'}], locked: new Set()})[0].days[0];
  assert.equal(fixed.final, 'P*');
});

test('Refresh turns a locked HM (shown A) of November into P, not one with a manual A', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: d === D[0] ? 'P' : 'A',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [D[0], D[1]].map(d => ({day: d, person_key: '1207', status: 'HM', remark: 'Working hours missing'}));
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [day(D[0], 'HM', 2), day(D[1], 'HM', 2)]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'HM', to: 'P'}]);
  assert.match(db.s.final[0].remark, /Working hours missing counted present up to 30 Nov \(was HM\)/);
});

test('Refresh puts back A on a startup-backfill P even when the rules engine does not call the day OUT-only (CMLL20241, 11 Nov)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: d === D[0] ? 'A' : 'P',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [
    // The OUT closed the night duty of the day before: the engine gives A, the startup SQL had made it P.
    {day: D[0], person_key: '1207', status: 'P', remark: 'Bio A, manual A · Unmatched OUT punch counted present (was A)'},
    // Manual P: a backfilled P stays.
    {day: D[1], person_key: '1207', status: 'P', remark: 'Unmatched OUT punch counted present (was MP)'}
  ];
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [day(D[0], 'A'), day(D[1], 'MP', 1)]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'P', to: 'A'}]);
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['1207', D[0], 'A']]);
});

// Hard rule (owner, 5 Dec 2026): a day P by first In → last Out (dat-rules.mjs Rule 11) carries firstLast.
const firstLastDay = date => ({...day(date, 'P', 3), tone: 'orange', firstLast: true, calc: ['1 Nov 07:11 AM → 07:14 PM = 12:03 (first punch → last punch of the day)']});

test('Refresh locked days turns a locked A or HD that is P by first In → last Out into P (hard rule, owner 5 Dec 2026)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: d === D[0] ? 'A' : 'P',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [
    {day: D[0], person_key: '1207', status: 'A', remark: 'Short hours in bio, no edit'},
    {day: D[1], person_key: '1207', status: 'HD', remark: 'Half day in bio, manual P, no edit'}
  ];
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [firstLastDay(D[0]), firstLastDay(D[1])]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 2);
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'A', to: 'P'}, {date: D[1], from: 'HD', to: 'P'}], 'a normal duty with In and Out is P even with a manual A');
  assert.deepEqual(db.s.final.map(f => [f.key, f.day, f.status]), [['1207', D[0], 'P'], ['1207', D[1], 'P']]);
  assert.match(db.s.final[0].remark, /^Short hours in bio, no edit · First In → last Out counted present, hard rule from 1 Nov 2026 \(was A\)$/);
});

test('Refresh leaves a P* correction and a single In (MP) as they were locked; two Outs 12 h apart are a duty, P over a manual A', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'SHIFT INCHARGE', day: d, mark: 'A',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [{day: D[0], person_key: '1207', status: 'P*', remark: 'Out not pressed'}, {day: D[1], person_key: '1207', status: 'MP', remark: 'Missing punch, manual A, no edit'}];
  const refresh = days => rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days}]})})({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal((await refresh([firstLastDay(D[0]), day(D[1], 'MP', 1)])).updated, 0);
  // 07:11 AM Out, 07:14 PM Out: a duty (first punch → last punch), not an unmatched OUT, so the manual A does not win.
  const twoOuts = {...firstLastDay(D[1]), punches: [{time: '07:11 AM', kind: 'Out'}, {time: '07:14 PM', kind: 'Out'}], duties: [{inTime: '07:11 AM', outTime: '07:14 PM'}]};
  const out = await refresh([firstLastDay(D[0]), twoOuts]);
  assert.deepEqual(out.employees[0].days, [{date: D[1], from: 'MP', to: 'P'}]);
  assert.deepEqual(db.s.final.map(f => [f.day, f.status]), [[D[1], 'P']], 'only the MP row is written; the P* row is not touched');
  // A single unmatched OUT with a manual A is still A (owner, 4 Dec 2026).
  const [lone] = buildRectification({register: {...register, people: [{...register.people[0], days: [{...outOnlyDay(D[0]), duties: []}]}]}, manual: [mark('CMLL1207', D[0], 'A')], edits: [], locked: new Set()});
  assert.deepEqual([lone.days[0].final, lone.days[0].manualAWins], ['A', true]);
});

test('only In punches of November 2026 (owner, 5 Dec 2026): P with its own remark, never an OTP case, manual A does not win', () => {
  const inOnly = date => ({...day(date, 'P'), singlePunch: true, inOnly: true, punches: [{time: '08:00 AM', kind: 'In'}, {time: '08:40 AM', kind: 'In'}],
    calc: ['Only In punches on the day count as present (hard rule for 1–30 Nov 2026) → P']});
  const reg = {dates: D, machines: [{days: D}], people: [{...register.people[0], days: [inOnly(D[0]), singleDay(D[1])]}]};
  const [p] = buildRectification({register: reg, manual: [mark('CMLL1207', D[0], 'A'), mark('CMLL1207', D[1], 'A')], edits: [], locked: new Set()});
  assert.deepEqual(p.days.map(d => [d.final, d.kind, d.editable, d.inOnly]), [['P', 'ok', false, true], ['P', 'ok', false, false]]);
  assert.equal(p.days[0].remark, 'Only In punches counted present (hard rule for 1–30 Nov 2026)');
  assert.equal(p.days[1].remark, 'Single punch counted present (hard rule for 1–30 Nov 2026)');
});

// 7 Dec 2026: one OTP request a minute for the same person, site and kind of request, as every Pulse-II OTP.
test('a second OTP request within a minute is refused, and nothing is sent', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent), hr = {actor: 'damini', name: 'Damini'};
  const body = {site: 'Majri OC', from: D[0], to: D[1], directors: ['manishchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}]};
  await api(hr, 'dat/rectification/otp', 'POST', body);
  db.s.justAsked = true;
  await assert.rejects(api(hr, 'dat/rectification/otp', 'POST', body), e => e.status === 429 && /less than a minute ago/.test(e.message));
  assert.equal(sent.messages.length, 1);
});

// Security audit, 8 Dec 2026, finding 15: two presses at the same moment both passed the check made before the site's lock.
test('two OTP requests at the same moment: the second is refused under the site\'s lock, and nothing more is sent', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []}, api = rect(db, sent), hr = {actor: 'damini', name: 'Damini'};
  const body = {site: 'Majri OC', from: D[0], to: D[1], directors: ['manishchadda'], changes: [{biometricId: '1207', date: D[0], to: 'P', remark: 'abc'}]};
  db.s.justAsked = 'race';   /* the first check (before the lock) finds nothing; the check under the lock finds the other press */
  await assert.rejects(api(hr, 'dat/rectification/otp', 'POST', body), e => e.status === 429 && /less than a minute ago/.test(e.message));
  assert.equal(sent.messages.length, 0);
});

test('working at another site (step D): Refresh makes a locked A of the entry dates P at home, adds a missing line, and takes the line out at the work site', async () => {
  const entry = [{site: 'Jayant OB', machineId: '738', from: D[0], to: D[0]}];
  const home = {...register, people: [
    {biometricId: '1207', code: 'CMPL1207', name: 'Santosh', designation: 'CLERK', department: 'MINING', deputed: entry, days: [day(D[0], 'P', 2), day(D[1], 'P', 2)]},
    {biometricId: '9', code: 'CMPL9', name: 'Ravi', designation: 'CLERK', department: 'MINING', deputed: entry, days: [day(D[0], 'P', 2), day(D[1], 'A')]}]};
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.locks = [D[0], D[1]];
  db.s.kept = [{day: D[0], person_key: 'X:CMLL1207', employee_code: 'CMLL1207', status: 'A', remark: 'No punch'},
    {day: D[1], person_key: 'X:CMLL1207', employee_code: 'CMLL1207', status: 'A', remark: 'No punch'}];
  const api = rect(db, sent, {datRegister: async () => home});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.equal(out.updated, 2);
  // Only the date of the entry changes; the line is found by the employee number, whatever its key.
  assert.deepEqual(db.s.final.filter(f => !f.inserted).map(f => [f.key, f.day, f.status]), [['X:CMLL1207', D[0], 'P']]);
  assert.equal(db.s.final[0].remark, 'No punch · Working at Jayant OB: punches there counted (was A)');
  assert.deepEqual(db.s.final.filter(f => f.inserted).map(f => [f.key, f.code, f.day, f.status]), [['9', 'CMPL9', D[0], 'P']]);
  assert.match(db.s.final.find(f => f.inserted).remark, /Working at Jayant OB: punches there counted/);

  // Work site: the deputed person's own locked line of the entry date is taken out; another date, another person and a leave stay.
  const work = fakeDb(), sentW = {messages: [], audit: []};
  work.s.locks = [D[0], D[1]];
  work.s.kept = [{day: D[0], person_key: '77', employee_code: 'CMPL77', status: 'P', remark: ''},
    {day: D[1], person_key: '77', employee_code: 'CMPL77', status: 'P', remark: ''},
    {day: D[0], person_key: '88', employee_code: 'CMPL88', status: 'A', remark: ''}];
  const away = {...register, people: [], deputedOut: [{code: 'CMPL77', name: 'Mohan', homeSite: 'Sasti OC', machineId: '77', from: D[0], to: D[0], punches: 2}]};
  const outW = await rect(work, sentW, {datRegister: async () => away})({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.deepEqual(work.s.removed, [[D[0], '77']]);
  assert.deepEqual(outW.employees, [{code: 'CMPL77', name: 'Mohan', days: [{date: D[0], from: 'P', to: 'moved to Sasti OC'}]}]);
  assert.deepEqual(work.s.final, []);
});

test('from 1 Dec 2026 an OUT-only day is MP: P* by the OTP with a manual P, A with a manual A, and each MP says which kind it is', () => {
  const dates = ['2026-12-05'], days = kinds => [{...day(dates[0], 'MP'), punches: kinds.map(kind => ({time: '06:46 PM', kind})), duties: [], ...(kinds.length === 1 ? {onePunch: kinds[0]} : {})}];
  const build = (kinds, m) => buildRectification({register: {dates, machines: [{days: dates}], people: [{...register.people[0], days: days(kinds)}]}, manual: [mark('CMLL1207', dates[0], m)], edits: [], locked: new Set()})[0].days[0];
  const seen = d => [d.kind, d.final, d.remark, d.onePunch || '', d.manualAWins];
  assert.deepEqual(seen(build(['Out'], 'P')), ['editable', 'MP', 'Single punch: only Out', 'Out', false]);
  assert.deepEqual(seen(build(['In'], 'P')), ['editable', 'MP', 'Single punch: only In', 'In', false]);
  assert.deepEqual(seen(build(['Out', 'In'], 'P')), ['editable', 'MP', 'Multiple punches without a pair', '', false]);
  assert.deepEqual(seen(build(['Out'], 'A')), ['mismatch', 'A', 'Only unmatched OUT punch in bio, manual A wins', 'Out', true], 'a deliberate A, so the lock is not stopped');
});

test('Rectification defensively moves an old A with one normalized press to pink single-punch MP, while zero-punch A stays Absent', () => {
  const dates = ['2026-12-08'];
  const press = (at, key, kind) => ({at, key, time: at.slice(11, 16), kind});
  const build = bio => buildRectification({register: {dates, machines: [{days: dates}], people: [{...register.people[0], days: [bio]}]},
    manual: [mark('CMLL1207', dates[0], 'P')], edits: [], locked: new Set()})[0].days[0];
  const single = build({...day(dates[0], 'A'), punches: [press('2026-12-08 07:55:00', '0', 'In'), press('2026-12-08 07:55:30', '0', 'In')], duties: []});
  assert.deepEqual([single.bio, single.onePunch, single.kind, single.remark, single.final], ['MP', 'In', 'editable', 'Single punch: only In', 'MP']);
  const absent = build({...day(dates[0], 'A'), punches: [], duties: []});
  assert.deepEqual([absent.bio, absent.onePunch || '', absent.kind, absent.remark, absent.final], ['A', '', 'editable', 'Absent in bio', 'A']);
});

test('Refresh locked days turns a locked MP night that the night-worker rule now makes P into P; a plain P night stays as locked (15 Dec 2026)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [D[0], D[1]].map(d => ({emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'TYRE HELPER', day: d, mark: 'P',
    file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}));
  db.s.locks = [D[0], D[1]];
  db.s.kept = [{day: D[0], person_key: '1207', status: 'MP', remark: 'Single punch: only In'}, {day: D[1], person_key: '1207', status: 'MP', remark: 'Single punch: only In'}];
  const night = date => ({...day(date, 'P', 2), calc: ['5 Dec 07:37 PM → 6 Dec 07:30 AM = 11:53']});
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [{...night(D[0]), nightKept: true}, night(D[1])]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[1]});
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'MP', to: 'P'}]);
  assert.deepEqual(db.s.final.map(f => [f.day, f.status]), [[D[0], 'P']], 'only the night the rule kept is written');
  assert.match(db.s.final[0].remark, /^Single punch: only In · Night duty counted present, night worker with a wrong key \(15 Dec 2026\) \(was MP\)$/);
});

/* Owner, 15 Dec 2026: a roster change day (dat-rules.mjs Rule 12) is named in its remark and marked on the Final Report. */
test('roster change day: P with its remark, kept when locked, marked on the Final Report', async () => {
  const rc = date => ({...day(date, 'P', 2), tone: 'roster', rosterChange: true, minutes: 420, calc: ['Roster change: night duty ended 2 Nov 08:00 AM, day shift In 01:00 PM, by 01:00 PM (4 h concession) → P']});
  const reg = {dates: D, machines: [{days: D}], people: [{...register.people[0], days: [rc(D[0]), rc(D[1])]}]};
  const [p] = buildRectification({register: reg, manual: [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'A')], edits: [], locked: new Set()});
  assert.deepEqual([p.days[0].final, p.days[0].kind, p.days[0].remark, p.days[0].rosterChange], ['P', 'ok', ROSTER_CHANGE_REMARK, true]);
  assert.notEqual(p.days[1].remark, ROSTER_CHANGE_REMARK, 'a manual A keeps its own mismatch remark');
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.locks = [D[1]];
  db.s.kept = [{day: D[1], person_key: '1207', status: 'P', remark: ROSTER_CHANGE_REMARK}];
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [rc(D[0]), rc(D[1])]}]})});
  const out = await api({actor: 'hr', name: 'HR'}, 'dat/final', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  const days = out.people.find(x => x.code === 'CMPL1207').days;
  assert.deepEqual(days.map(d => [d.code, Boolean(d.rosterChange)]), [['P', true], ['P', true]], 'unlocked and locked alike');
  assert.equal(out.people.find(x => x.code === 'CMPL1207').totals.present, 2);
});

/* Owner, 15 Dec 2026: "locked dino ko bhi jamuni dikhao": a day locked before the roster change remark is marked by its punches. */
test('Final Report marks a roster change day locked before the rule, and stands when the punches cannot be read', async () => {
  const rc = date => ({...day(date, 'P', 2), tone: 'roster', rosterChange: true, minutes: 420, calc: []});
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.locks = [D[0], D[1]];
  db.s.kept = [{day: D[0], person_key: '1207', status: 'P', remark: ''}, {day: D[1], person_key: '1207', status: 'A', remark: 'Short hours in bio, no edit'}];
  const read = datRegister => rect(db, sent, {datRegister})({actor: 'hr', name: 'HR'}, 'dat/final', 'GET', null, new URLSearchParams({site: 'Majri OC', from: D[0], to: D[1]}));
  const out = await read(async () => ({...register, people: [{...register.people[0], days: [rc(D[0]), rc(D[1])]}]}));
  const days = out.people.find(x => x.key === '1207').days;
  assert.deepEqual(days.map(d => [d.code, d.remark, Boolean(d.rosterChange)]), [['P', '', true], ['A', 'Short hours in bio, no edit', false]], 'only a locked P is marked; code and remark stay as locked');
  const down = await read(async () => { throw new Error('DAT read failed'); });
  assert.deepEqual(down.people.find(x => x.key === '1207').days.map(d => [d.code, Boolean(d.rosterChange)]), [['P', false], ['A', false]], 'every date locked: the page still opens');
});

test('Refresh locked days writes a locked MP night of a roster change pressed with a wrong key as P, with its own remark (15 Dec 2026)', async () => {
  const db = fakeDb(), sent = {messages: [], audit: []};
  db.s.manual = [{emp_id: 'CMLL1207', a_form: '', name: 'Santosh', designation: 'TYRE HELPER', day: D[0], mark: 'P', file_name: 'x.xlsx', uploaded_by: 'hr', uploaded_at: '2026-11-29'}];
  db.s.locks = [D[0]];
  db.s.kept = [{day: D[0], person_key: '1207', status: 'MP', remark: 'Single punch: only In'}];
  const night = {...day(D[0], 'P', 2), nightKept: true, changeoverNight: true, calc: ['1 Nov 08:00 PM → 2 Nov 08:00 AM = 12:00']};
  const api = rect(db, sent, {datRegister: async () => ({...register, people: [{...register.people[0], days: [night]}]})});
  const out = await api({actor: 'damini', name: 'Damini'}, 'dat/final/refresh', 'POST', {site: 'Majri OC', from: D[0], to: D[0]});
  assert.deepEqual(out.employees[0].days, [{date: D[0], from: 'MP', to: 'P'}]);
  assert.match(db.s.final[0].remark, /^Single punch: only In · Night duty counted present, roster change with a wrong key \(15 Dec 2026\) \(was MP\)$/);
});

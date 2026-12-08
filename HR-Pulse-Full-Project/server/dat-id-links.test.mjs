import {test} from 'node:test';
import assert from 'node:assert/strict';
import {idCandidates, matchIds} from './dat-import.mjs';
import {createRectification, linkMessage} from './dat-rectification.mjs';

/* Link to employee (owner, 6 Dec 2026): a machine user ID on more than one Employee Master line is linked to one of
   them for a site with a Director's OTP. Gauri Pauni OB 2nd, Nov 2026: 16242, 16047, 17065 and 18726 had punches but
   were Unknown IDs, so the Final Report showed them A on every day. */

const GAURI = {id: '44444444-4444-4444-8444-444444444444', name: 'Gauri Pauni OB 2nd'};
const ANKIT = {registerId: 'aaaaaaaa-0000-4000-8000-000000016242', code: 'CMLL16242', name: 'ANKIT KUMAR PATEL', site: 'Gauri Pauni OB 2nd', designation: 'HELPER', department: 'HSD', workingHours: '12', status: 'ACTIVE'};
const OTHER = {registerId: 'bbbbbbbb-0000-4000-8000-000000016242', code: 'CMPL16242', name: 'SOMEONE ELSE', site: 'Sasti OB', designation: 'DRIVER', department: 'DRIVER', workingHours: '8', status: 'ACTIVE'};
const row = (id, l, matches) => ({biometric_id: id, employee_id: l.registerId, code: l.code, name: l.name, designation: l.designation, department: l.department, working_hours: l.workingHours, matches});

test('an ID on two Employee Master lines stays unknown until it is linked; the link counts only for its site and while its line is still there', async () => {
  const links = [];
  const db = {query: async (sql, params) => {
    if (/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql)) return {rows: params[0].flatMap(id => id === '16242' ? [row(id, OTHER, 2), row(id, ANKIT, 2)]
      : id === '2050' ? [{...row(id, ANKIT, 1), code: 'CMLL2050'}] : [{biometric_id: id, employee_id: null, matches: 1}])};
    if (/FROM hr_dat_id_links/.test(sql)) return {rows: links.filter(l => l.site_id === params[0] && params[1].includes(l.match_key))};
    throw new Error('Unexpected query: ' + sql);
  }};
  let m = await matchIds(db, GAURI, ['16242', '2050', '555']);
  assert.deepEqual([m.get('16242').matches, m.get('2050').matches, m.get('555').matches], [2, 1, 0]);

  links.push({site_id: GAURI.id, match_key: '16242', register_id: ANKIT.registerId});
  m = await matchIds(db, GAURI, ['16242']);
  assert.deepEqual([m.get('16242').matches, m.get('16242').employeeCode, m.get('16242').linked], [1, 'CMLL16242', true]);
  // Another site's machines are not linked by Gauri Pauni's link.
  m = await matchIds(db, {id: 'other-site', name: 'Majri OC'}, ['16242']);
  assert.equal(m.get('16242').matches, 2);
  // A link to a line that is no longer one of the ID's lines is not used.
  links[0].register_id = 'cccccccc-0000-4000-8000-000000000000';
  m = await matchIds(db, GAURI, ['16242']);
  assert.equal(m.get('16242').matches, 2);
});

test('the candidates of an ID are read the way matchIds compares it (employee number at WCL sites)', async () => {
  const seen = [];
  const db = {query: async (sql, params) => { seen.push([sql, params]); return {rows: [{id: ANKIT.registerId, site_name: ANKIT.site, name: ANKIT.name, code: ANKIT.code, designation: 'HELPER', department: 'HSD', working_hours: '12', status: 'ACTIVE'}]}; }};
  const found = await idCandidates(db, GAURI, 'CMLL016242');
  assert.equal(found.key, '16242');
  assert.deepEqual(seen[0][1], ['16242']);
  assert.match(seen[0][0], /hr_employee_number\(e.data->>'employeeId'\)=\$1/);
  assert.deepEqual(found.lines, [ANKIT]);
});

test('the CMLLHRBOT message names every line and the one chosen', () => {
  const text = linkMessage({site: GAURI.name, biometricId: '16242', lines: [ANKIT, OTHER], chosen: ANKIT, otp: '123456', requestedBy: 'Damini'});
  assert.match(text, /Machine user ID: 16242/);
  assert.match(text, /1\. CMLL16242 ANKIT KUMAR PATEL · Gauri Pauni OB 2nd · HELPER {2}← link to this/);
  assert.match(text, /2\. CMPL16242 SOMEONE ELSE · Sasti OB · DRIVER\n/);
  assert.match(text, /OTP: 123456 \(valid 15 min\)/);
});

/** The tables the link flow uses, in memory. */
function linkDb() {
  const s = {requests: [], links: []};
  const query = async (sql, p = []) => {
    if (/pg_advisory/.test(sql)) return {rows: []};
    if (/SET status='REPLACED'/.test(sql)) { s.requests.filter(r => r.site_id === p[0] && r.status === 'PENDING' && r.action === 'LINK' && r.changes.key === p[1]).forEach(r => { r.status = 'REPLACED'; }); return {rows: []}; }
    if (/INSERT INTO hr_dat_edit_requests/.test(sql)) { s.requests.push({id: p[0], site_id: p[1], changes: JSON.parse(p[4]), directors: JSON.parse(p[5]), otp_hash: p[6], expires_at: p[7], attempts: 0, status: 'PENDING', requested_by: p[8], requested_name: p[9], action: p[10]}); return {rows: []}; }
    if (/FROM hr_dat_edit_requests\s+WHERE site_id=\$1 AND status='PENDING' AND action='LINK'/.test(sql)) return {rows: s.requests.filter(r => r.site_id === p[0] && r.status === 'PENDING' && r.action === 'LINK' && r.changes.key === p[1]).slice(-1)};
    if (/FROM hr_dat_edit_requests WHERE id=\$1/.test(sql)) return {rows: s.requests.filter(r => r.id === p[0])};
    if (/attempts=attempts\+1/.test(sql)) { s.requests.find(r => r.id === p[0]).attempts++; return {rows: []}; }
    if (/SET status='APPROVED'/.test(sql)) { Object.assign(s.requests.find(r => r.id === p[0]), {status: 'APPROVED', otp_hash: null}); return {rows: []}; }
    if (/FROM hr_dat_id_links/.test(sql)) return {rows: s.links.filter(l => l.site_id === p[0] && l.match_key === p[1])};
    if (/INSERT INTO hr_dat_id_links/.test(sql)) { s.links = s.links.filter(l => !(l.site_id === p[0] && l.match_key === p[1]));
      s.links.push({site_id: p[0], match_key: p[1], biometric_id: p[2], register_id: p[3], employee_code: p[4], name: p[5], request_id: p[6], linked_by: p[7]}); return {rows: []}; }
    if (/requested_at>now..-make_interval/.test(sql)) return {rows: s.justAsked ? [{}] : []};
    throw new Error('Unexpected query: ' + sql);
  };
  return {s, pool: {query}};
}
function api(db, sent, lines, extra = {}) {
  return createRectification(db.pool, {findSite: async () => GAURI, validDay: d => /^\d{4}-\d{2}-\d{2}$/.test(d), datRegister: async () => ({}),
    matchIds: async () => new Map(), usesAForm: () => false, tx: fn => fn(db.pool), audit: async (_db, actor, action, detail) => sent.audit.push({actor, action, detail}),
    loadHrCalendar: async () => ({rows: []}), today: () => '2026-12-06', maxDays: 31,
    idCandidates: async (_db, _site, id) => ({key: id.replace(/\D/g, '').replace(/^0+/, ''), lines: lines()}),
    officeHr: async () => ['damini'], canManage: profile => profile.actor === 'admin',
    directors: [{name: 'Mohit Chadda', username: 'mohitchadda'}, {name: 'Rahul Chadda', username: 'rahulchadda'}],
    notify: async (_db, key, to, message) => sent.messages.push({key, to, message}), ...extra});
}
const otpOf = message => message.match(/OTP: (\d{6})/)[1];
const notThis = otp => otp === '111111' ? '222222' : '111111';

test("Link to employee: Office HR or an HR administrator asks, the Directors' OTP saves the link, nothing before it", async () => {
  const db = linkDb(), sent = {messages: [], audit: []};
  let lines = [ANKIT, OTHER];
  const call = api(db, sent, () => lines);
  const admin = {actor: 'admin', name: 'Admin'}, officeHr = {actor: 'damini', name: 'Damini'}, siteHr = {actor: 'sitehr', name: 'Site HR'};
  const view = await call(siteHr, 'dat/rectification/link', 'GET', null, new URLSearchParams({site: GAURI.name, id: '16242'}));
  assert.deepEqual([view.key, view.lines.length, view.link, view.approval.canRequest, view.approval.pending], ['16242', 2, null, false, null]);
  assert.equal((await call(admin, 'dat/rectification/link', 'GET', null, new URLSearchParams({site: GAURI.name, id: '16242'}))).approval.canRequest, true);

  const ask = {site: GAURI.name, biometricId: '16242', registerId: ANKIT.registerId, directors: ['mohitchadda']};
  await assert.rejects(call(siteHr, 'dat/rectification/link/otp', 'POST', ask), e => e.status === 403 && /Office HR of Gauri Pauni OB 2nd or an HR administrator/.test(e.message));
  await assert.rejects(call(admin, 'dat/rectification/link/otp', 'POST', {...ask, directors: []}), /Choose at least one Director/);
  await assert.rejects(call(admin, 'dat/rectification/link/otp', 'POST', {...ask, registerId: 'not-a-line'}), /Choose the Employee Master line/);

  const asked = await call(admin, 'dat/rectification/link/otp', 'POST', ask);
  assert.deepEqual([asked.sentTo, asked.code, sent.messages[0].to], [['Mohit Chadda'], 'CMLL16242', ['mohitchadda']]);
  assert.deepEqual(db.s.links, [], 'nothing is linked before the OTP');
  const otp = otpOf(sent.messages[0].message);
  await assert.rejects(call(admin, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: asked.id, otp: notThis(otp)}), /Wrong OTP \(4 attempts left\)/);
  await assert.rejects(call(siteHr, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: asked.id, otp}), e => e.status === 403);
  const done = await call(officeHr, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: asked.id, otp});
  assert.deepEqual(done, {biometricId: '16242', code: 'CMLL16242', name: 'ANKIT KUMAR PATEL'});
  assert.deepEqual(db.s.links.map(l => [l.site_id, l.match_key, l.register_id, l.employee_code, l.linked_by]),
    [[GAURI.id, '16242', ANKIT.registerId, 'CMLL16242', "damini (Directors' OTP)"]]);
  await assert.rejects(call(admin, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: asked.id, otp}), /already linked with this OTP/);
  assert.deepEqual(sent.audit.map(a => a.action), ['DAT_ID_LINK_OTP_REQUEST', 'DAT_ID_LINKED']);
  const linked = await call(siteHr, 'dat/rectification/link', 'GET', null, new URLSearchParams({site: GAURI.name, id: '16242'}));
  assert.equal(linked.link.code, 'CMLL16242');

  // A new request replaces the open one of the same ID: its OTP stops working.
  const first = await call(admin, 'dat/rectification/link/otp', 'POST', {...ask, registerId: OTHER.registerId});
  const firstOtp = otpOf(sent.messages.at(-1).message);
  await call(admin, 'dat/rectification/link/otp', 'POST', ask);
  await assert.rejects(call(admin, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: first.id, otp: firstOtp}), /newer OTP was requested/);

  // The chosen line gone from Employee Master before the OTP is entered: nothing is linked.
  const again = await call(admin, 'dat/rectification/link/otp', 'POST', {...ask, registerId: OTHER.registerId});
  lines = [ANKIT, {...OTHER, registerId: 'dddddddd-0000-4000-8000-000000016242'}];
  await assert.rejects(call(admin, 'dat/rectification/link/verify', 'POST', {site: GAURI.name, id: again.id, otp: otpOf(sent.messages.at(-1).message)}), e => e.status === 409 && /changed after the OTP/.test(e.message));
  assert.equal(db.s.links[0].employee_code, 'CMLL16242');
});

test('an ID on one Employee Master line, or on none, cannot be linked', async () => {
  const db = linkDb(), sent = {messages: [], audit: []}, admin = {actor: 'admin', name: 'Admin'};
  const ask = {site: GAURI.name, biometricId: '16242', registerId: ANKIT.registerId, directors: ['mohitchadda']};
  await assert.rejects(api(db, sent, () => [ANKIT])(admin, 'dat/rectification/link/otp', 'POST', ask), e => e.status === 409 && /needs no link/.test(e.message));
  await assert.rejects(api(db, sent, () => [])(admin, 'dat/rectification/link/otp', 'POST', ask), e => e.status === 409 && /not in Employee Master/.test(e.message));
  await assert.rejects(api(db, sent, () => [ANKIT, OTHER])(admin, 'dat/rectification/link/otp', 'POST', {...ask, biometricId: 'bad id!'}), /Choose a machine user ID/);
  assert.equal(sent.messages.length, 0);
});

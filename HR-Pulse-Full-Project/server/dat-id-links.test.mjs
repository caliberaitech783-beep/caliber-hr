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
    if (/FROM hr_dat_id_maps/.test(sql)) return {rows: []};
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
  assert.deepEqual(seen[0][1], [['16242'], ['16242']]);
  assert.match(seen[0][0], /hr_employee_number\(e.data->>'employeeId'\)=ANY\(\$2/);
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

/* Machine ID map (owner, 16 Dec 2026, Majri OB): the file's lines are checked, one Directors' OTP saves them all. */
const MAJRI = {id: '55555555-5555-4555-8555-555555555555', name: 'Majri OC'};
const LINES = [
  {id: 'r-16979', number: '16979', code: 'CMLL16979', name: 'ARSH SIDDIQI', designation: 'AUTO ELECTRICIAN HELPER', status: 'ACTIVE'},
  {id: 'r-21808', number: '21808', code: 'CMLL21808', name: 'NIJAMUDDEEN', designation: 'ELECTRICIAN', status: 'ACTIVE'},
  {id: 'r-22636', number: '22636', code: 'CMLL22636', name: 'VIKASH DWIVEDI', designation: 'Tyre Helper', status: 'LEFT'}];
function mapDb() {
  const s = {requests: [], maps: [], lines: LINES.map(l => ({...l}))};
  const query = async (sql, p = []) => {
    if (/pg_advisory/.test(sql)) return {rows: []};
    if (/requested_at>now..-make_interval/.test(sql)) return {rows: []};
    if (/AS live FROM hr_dat_id_maps m/.test(sql)) return {rows: s.maps.filter(m => m.site_id === p[0]).map(m => ({...m, live: s.lines.some(l => l.id === m.register_id)}))};
    if (/FROM hr_employee_master_register e WHERE e.site_id=\$1::uuid AND hr_employee_number/.test(sql)) return {rows: p[0] === MAJRI.id ? s.lines.filter(l => p[1].includes(l.number)) : []};
    if (/'line' AS what/.test(sql)) return {rows: p[0].includes('22829') ? [{number: '22829', what: 'form', status: 'PENDING', site: 'Majri OC'}] : []};
    if (/SET status='REPLACED'/.test(sql)) { s.requests.filter(r => r.site_id === p[0] && r.status === 'PENDING' && r.action === 'MAP').forEach(r => { r.status = 'REPLACED'; }); return {rows: []}; }
    if (/INSERT INTO hr_dat_edit_requests/.test(sql)) { s.requests.push({id: p[0], site_id: p[1], changes: JSON.parse(p[4]), directors: JSON.parse(p[5]), otp_hash: p[6], expires_at: p[7], attempts: 0, status: 'PENDING', requested_by: p[8], requested_name: p[9], action: p[10]}); return {rows: []}; }
    if (/status='PENDING' AND action='MAP'/.test(sql)) return {rows: s.requests.filter(r => r.site_id === p[0] && r.status === 'PENDING' && r.action === 'MAP').slice(-1)};
    if (/FROM hr_dat_edit_requests WHERE id=\$1/.test(sql)) return {rows: s.requests.filter(r => r.id === p[0])};
    if (/attempts=attempts\+1/.test(sql)) { s.requests.find(r => r.id === p[0]).attempts++; return {rows: []}; }
    if (/SET status='APPROVED'/.test(sql)) { Object.assign(s.requests.find(r => r.id === p[0]), {status: 'APPROVED', otp_hash: null}); return {rows: []}; }
    if (/INSERT INTO hr_dat_id_maps/.test(sql)) { s.maps = s.maps.filter(m => !(m.site_id === p[0] && m.match_key === p[1]));
      s.maps.push({site_id: p[0], match_key: p[1], biometric_id: p[2], register_id: p[3], employee_code: p[4], name: p[5], request_id: p[6], mapped_by: p[7], mapped_at: '2026-12-16T10:00:00Z'}); return {rows: []}; }
    if (/DELETE FROM hr_dat_id_maps/.test(sql)) { s.maps = s.maps.filter(m => !(m.site_id === p[0] && p[1].includes(m.match_key))); return {rows: []}; }
    throw new Error('Unexpected query: ' + sql);
  };
  return {s, pool: {query}};
}
// The machine ID is read as its Employee ID number (WCL): 2329 is somebody else's number, 9832 the rejoiner's old line.
const READ_AS = {'2329': [{registerId: 'r-2329', code: 'CMLL2329', name: 'OTHER PERSON', site: 'Sasti OC', status: 'ACTIVE'}],
  '9832': [{registerId: 'r-9832', code: 'CMPL9832', name: 'NIJAMUDDEEN', site: 'Majri OC', status: 'LEFT'}], '16979': [{registerId: 'r-16979', code: 'CMLL16979', name: 'ARSH SIDDIQI', site: 'Majri OC', status: 'ACTIVE'}]};
function mapApi(db, sent) {
  return createRectification(db.pool, {findSite: async () => MAJRI, validDay: () => true, datRegister: async () => ({}), matchIds: async () => new Map(),
    usesAForm: () => false, tx: fn => fn(db.pool), audit: async (_db, actor, action, detail) => sent.audit.push({actor, action, detail}),
    loadHrCalendar: async () => ({rows: []}), today: () => '2026-12-16', maxDays: 31,
    idCandidates: async (_db, _site, id) => { const key = id.replace(/\D/g, '').replace(/^0+/, ''); return {key, lines: READ_AS[key] || []}; },
    officeHr: async () => ['damini'], canManage: profile => profile.actor === 'admin',
    directors: [{name: 'Mohit Chadda', username: 'mohitchadda'}, {name: 'Rahul Chadda', username: 'rahulchadda'}],
    notify: async (_db, key, to, message) => sent.messages.push({key, to, message})});
}

test('Machine ID map: every line is checked, whom the ID is read as now is shown, and nothing is saved before the OTP', async () => {
  const db = mapDb(), sent = {messages: [], audit: []}, call = mapApi(db, sent), officeHr = {actor: 'damini', name: 'Damini'};
  const out = await call(officeHr, 'dat/rectification/map/check', 'POST', {site: MAJRI.name, lines: [
    {row: 2, biometricId: '2329', employeeId: 'CMLL16979'}, {row: 9, biometricId: 'CMPL9832', employeeId: 'CMLL21808'},
    {row: 10, biometricId: 'CMPL15303', employeeId: 'CMLL22636'}, {row: 11, biometricId: '4444', employeeId: 'CMLL99999'},
    {row: 12, biometricId: '16979', employeeId: 'CMLL16979'}, {row: 13, biometricId: '2329', employeeId: 'CMLL21808'}, {row: 14, biometricId: 'CMPL2613', employeeId: 'CMLL22829'}]});
  const by = Object.fromEntries(out.lines.map(l => [l.row, l]));
  assert.deepEqual([by[2].state, by[2].code, by[2].readAs[0].code], ['error', 'CMLL16979', 'CMLL2329'], 'the same machine ID for two people stops both lines');
  assert.match(by[13].problem, /in the list twice, for CMLL16979 and CMLL21808/);
  assert.deepEqual([by[9].state, by[9].key, by[9].readAs[0].status], ['new', '9832', 'LEFT']);
  assert.match(by[10].problem, /CMLL22636 VIKASH DWIVEDI is LEFT/);
  assert.match(by[11].problem, /CMLL99999 is not in Employee Master at Majri OC/);
  assert.match(by[14].problem, /CMLL22829 has a joining form waiting for the Directors' approval/, 'a new ID still on a joining form is named as that, not as unknown');
  assert.match(by[12].problem, /16979 already counts as CMLL16979: nothing to do/);
  assert.deepEqual(db.s.maps, []);
  assert.equal(out.approval.canRequest, true);
  await assert.rejects(call({actor: 'sitehr'}, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, lines: [{biometricId: '2329', employeeId: 'CMLL16979'}], directors: ['mohitchadda']}), e => e.status === 403);
  await assert.rejects(call(officeHr, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, lines: [{biometricId: '15303', employeeId: 'CMLL22636'}], directors: ['mohitchadda']}), e => e.status === 409 && /Fix these lines first/.test(e.message));
});

test("Machine ID map: one Directors' OTP saves every line, a wrong OTP saves nothing, and taking a map away needs the OTP too", async () => {
  const db = mapDb(), sent = {messages: [], audit: []}, call = mapApi(db, sent), officeHr = {actor: 'damini', name: 'Damini'};
  const lines = [{biometricId: '2329', employeeId: 'CMLL16979'}, {biometricId: 'CMPL9832', employeeId: 'CMLL21808'}];
  const asked = await call(officeHr, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, lines, directors: ['mohitchadda', 'rahulchadda']});
  assert.deepEqual([asked.sentTo, asked.add.map(a => `${a.biometricId}>${a.code}`)], [['Mohit Chadda', 'Rahul Chadda'], ['2329>CMLL16979', 'CMPL9832>CMLL21808']]);
  const message = sent.messages[0].message;
  assert.match(message, /1\. 2329 → CMLL16979 ARSH SIDDIQI \(read now as CMLL2329 OTHER PERSON · Sasti OC\)/);
  assert.match(message, /2\. CMPL9832 → CMLL21808 NIJAMUDDEEN \(read now as CMPL9832 NIJAMUDDEEN\)/);
  assert.deepEqual(db.s.maps, [], 'nothing is mapped before the OTP');
  const otp = otpOf(message);
  await assert.rejects(call(officeHr, 'dat/rectification/map/verify', 'POST', {site: MAJRI.name, id: asked.id, otp: notThis(otp)}), /Wrong OTP \(4 attempts left\)/);
  assert.deepEqual(db.s.maps, []);
  const done = await call(officeHr, 'dat/rectification/map/verify', 'POST', {site: MAJRI.name, id: asked.id, otp});
  assert.deepEqual([done.added, done.removed], [2, 0]);
  assert.deepEqual(db.s.maps.map(m => [m.site_id, m.match_key, m.register_id, m.employee_code, m.mapped_by]),
    [[MAJRI.id, '2329', 'r-16979', 'CMLL16979', "damini (Directors' OTP)"], [MAJRI.id, '9832', 'r-21808', 'CMLL21808', "damini (Directors' OTP)"]]);
  await assert.rejects(call(officeHr, 'dat/rectification/map/verify', 'POST', {site: MAJRI.name, id: asked.id, otp}), /already merged with this OTP/);
  // The same file again changes nothing.
  await assert.rejects(call(officeHr, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, lines, directors: ['mohitchadda']}), /Nothing to save/);
  // The line moved off the site before the OTP is entered: nothing is saved.
  const again = await call(officeHr, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, lines: [{biometricId: '2605', employeeId: 'CMLL21808'}], remove: ['9832'], directors: ['mohitchadda']});
  assert.match(sent.messages.at(-1).message, /Merges to undo: 1\n2\. CMPL9832 → CMLL21808 NIJAMUDDEEN: undo, the old ID counts as itself again/);
  const moved = db.s.lines.find(l => l.id === 'r-21808'); db.s.lines = db.s.lines.filter(l => l !== moved);
  await assert.rejects(call(officeHr, 'dat/rectification/map/verify', 'POST', {site: MAJRI.name, id: again.id, otp: otpOf(sent.messages.at(-1).message)}), e => e.status === 409 && /changed after the OTP/.test(e.message));
  assert.equal(db.s.maps.length, 2);
  db.s.lines.push(moved);
  const view = await call(officeHr, 'dat/rectification/maps', 'GET', null, new URLSearchParams({site: MAJRI.name}));
  assert.deepEqual([view.maps.length, view.approval.pending.add.length, view.approval.pending.remove.length], [2, 1, 1]);
  const removing = await call(officeHr, 'dat/rectification/map/otp', 'POST', {site: MAJRI.name, remove: ['9832'], directors: ['mohitchadda']});
  await call(officeHr, 'dat/rectification/map/verify', 'POST', {site: MAJRI.name, id: removing.id, otp: otpOf(sent.messages.at(-1).message)});
  assert.deepEqual(db.s.maps.map(m => m.match_key), ['2329']);
  assert.deepEqual(sent.audit.map(a => a.action), ['DAT_ID_MAP_OTP_REQUEST', 'DAT_ID_MAPPED', 'DAT_ID_MAP_OTP_REQUEST', 'DAT_ID_MAP_OTP_REQUEST', 'DAT_ID_MAPPED']);
});

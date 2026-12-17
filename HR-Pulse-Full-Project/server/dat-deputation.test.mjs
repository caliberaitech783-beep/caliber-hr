import {test} from 'node:test';
import assert from 'node:assert/strict';
import {datRegister, canonicalDatBiometricId, usesAForm} from './dat-import.mjs';
import {createDeputation, deputeMessage, deputeBulkMessage, deputationOn, DEPUTATIONS_SQL, DEPUTE_BULK_MAX} from './dat-deputation.mjs';
import {splitMessage} from './dat-rectification.mjs';
import {createMisBiometricPunches, MIS_DAT_MACHINES_SQL, MIS_DAT_PUNCHES_SQL, MIS_DAT_CORRECTIONS_SQL, MIS_DAT_EXCEPTIONS_SQL, MIS_DAT_LOCKED_ABSENT_SQL} from './mis-biometric-punches.mjs';
import {employeeNumber} from './employee-number.mjs';

/* Working at another site (owner, 8 Dec 2026): "if any user id from dudhichua east ob ... goes to work in jayant ob and he
   does punch there ... i need that punches ... shifting to his location", then "it should not effect other thing". */

const DDE = {id: 'aaaaaaaa-0000-4000-8000-00000000d0e0', name: 'Dudhichua OB East'}, JAY = {id: 'aaaaaaaa-0000-4000-8000-0000000000a1', name: 'Jayant OB'};
const MAJRI = {id: 'aaaaaaaa-0000-4000-8000-0000000000b1', name: 'Majri OC'}, SASTI = {id: 'aaaaaaaa-0000-4000-8000-0000000000b2', name: 'Sasti OC'};
const RAM = {registerId: 'bbbbbbbb-0000-4000-8000-000000012345', code: 'CMLL12345', name: 'RAM KUMAR', designation: 'HELPER', department: 'HSD', workingHours: '12', site: DDE};
const SITA = {registerId: 'bbbbbbbb-0000-4000-8000-000000000738', code: 'CMLL0738', name: 'SITA JAYANT', designation: 'CLERK', department: 'HR', workingHours: '8', site: JAY};
const MOHAN = {registerId: 'bbbbbbbb-0000-4000-8000-000000002050', code: 'CMLL2050', name: 'MOHAN MAJRI', designation: 'FITTER', department: 'HSD', workingHours: '12', site: MAJRI};
// A-Form numbers are per site: 501 is Ram at Dudhichua East; at Jayant 738 is Sita's, and Ram is enrolled there as 738 by mistake in one test.
const HARI = {registerId: 'bbbbbbbb-0000-4000-8000-000000000502', code: 'CMLL0502', name: 'HARI DDE', designation: 'CLERK', department: 'HR', workingHours: '8', site: DDE};
const AFORM = {[DDE.id]: {'501': RAM, '502': HARI}, [JAY.id]: {'738': SITA}};

function db({machines, punches, deputations = []}) {
  const calls = [];
  const near = (p, from, to, edge) => p.at.slice(0, 10) >= (edge ? shift(from, -1) : from) && p.at.slice(0, 10) <= (edge ? shift(to, 1) : to);
  return {calls, async query(sql, params = []) {
    calls.push(sql);
    if (/SELECT machine_key,machine_no,name FROM hr_dat_machines WHERE site_id=\$1/.test(sql)) return {rows: machines.filter(m => m.site_id === params[0])};
    if (sql === DEPUTATIONS_SQL) return {rows: deputations.filter(d => d.from_date <= params[1] && d.to_date >= params[0])};
    if (/SELECT DISTINCT device_serial,to_char/.test(sql)) return {rows: [...new Set(punches.filter(p => params[0].includes(p.key) && near(p, params[1], params[2], true)).map(p => p.key + '|' + p.at.slice(0, 10)))]
      .map(k => ({device_serial: k.split('|')[0], day: k.split('|')[1]}))};
    if (/SELECT DISTINCT biometric_id FROM/.test(sql)) return {rows: [...new Set(punches.filter(p => params[0].includes(p.key) && near(p, params[1], params[2], true)).map(p => p.id))].map(id => ({biometric_id: id}))};
    if (/FROM hr_dat_punches WHERE device_serial=ANY/.test(sql)) {
      const person = Boolean(params[3]);
      return {rows: punches.filter(p => params[0].includes(p.key) && (person ? near(p, params[1], params[2], true) && params[3].includes(p.id) : p.at.slice(0, 10) >= params[1] && p.at.slice(0, 10) < params[2]))
        .sort((a, b) => a.id.localeCompare(b.id) || a.at.localeCompare(b.at)).map(p => ({device_serial: p.key, biometric_id: p.id, at: p.at, punch_type: p.type}))};
    }
    if (/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql)) {
      const aForm = params.length === 3;
      return {rows: params[0].map(id => {
        const l = aForm ? AFORM[params[1]]?.[canonicalDatBiometricId(id, true)] : [RAM, SITA, MOHAN].find(x => employeeNumber(x.code) === employeeNumber(id));
        return l ? {biometric_id: id, employee_id: l.registerId, code: l.code, name: l.name, designation: l.designation, department: l.department, working_hours: l.workingHours, matches: 1}
          : {biometric_id: id, employee_id: null, code: null, name: null, designation: '', department: '', working_hours: '', matches: 1};
      })};
    }
    if (/FROM hr_dat_id_links/.test(sql)) return {rows: []};
    if (/FROM hr_dat_id_maps/.test(sql)) return {rows: []};
    if (/FROM hr_biometric_exceptions/.test(sql)) return {rows: []};
    throw new Error('Unexpected SQL ' + sql.slice(0, 90));
  }};
}
const shift = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const machine = (site, no) => ({machine_key: `${site.id}:${no}`, site_id: site.id, machine_no: no, name: ''});
const p = (site, no, id, at, type) => ({key: `${site.id}:${no}`, id, at, type});
const dep = (who, home, work, machineId, from, to, extra = {}) => ({id: 'cccccccc-0000-4000-8000-' + String(Math.random()).slice(2, 14).padEnd(12, '0'), register_id: who.registerId, employee_code: who.code, name: who.name,
  home_site_id: home.id, work_site_id: work.id, machine_id: machineId, match_key: canonicalDatBiometricId(machineId, usesAForm(work.name)), from_date: from, to_date: to,
  home_site: home.name, home_code: '', work_site: work.name, work_code: '', line_site_id: home.id, line_code: who.code, line_name: who.name,
  designation: who.designation, department: who.department, working_hours: who.workingHours, ...extra});

// Ram of Dudhichua East (A-Form 501 there) works at Jayant on 3–4 Dec, enrolled on Jayant's machine as J501.
const MACHINES = [machine(DDE, 1), machine(JAY, 7)];
const PUNCHES = [
  p(DDE, 1, '501', '2026-12-01 08:00:00', '0'), p(DDE, 1, '501', '2026-12-01 20:00:00', '1'),
  p(DDE, 1, '501', '2026-12-02 08:00:00', '0'), p(DDE, 1, '501', '2026-12-02 20:00:00', '1'),
  p(JAY, 7, 'J501', '2026-12-03 07:55:00', '0'), p(JAY, 7, 'J501', '2026-12-03 19:58:00', '1'),
  p(JAY, 7, 'J501', '2026-12-04 07:50:00', '0'), p(JAY, 7, 'J501', '2026-12-04 19:50:00', '1'),
  p(JAY, 7, 'J501', '2026-12-05 08:00:00', '0'), p(JAY, 7, 'J501', '2026-12-05 20:00:00', '1'), // after the To date: stays at Jayant
  p(JAY, 7, '738', '2026-12-03 09:00:00', '0'), p(JAY, 7, '738', '2026-12-03 17:00:00', '1'),
  // Hari punches daily at Dudhichua East, so its machine works every day.
  ...['01', '02', '03', '04', '05'].flatMap(d => [p(DDE, 1, '502', `2026-12-${d} 09:00:00`, '0'), p(DDE, 1, '502', `2026-12-${d} 17:00:00`, '1')]),
];
const status = (reg, code) => reg.people.find(x => x.code === code)?.days.map(d => d.status);

test('with no entry nothing changes: Jayant\'s ID is Unknown there and Ram is A at home on the days at Jayant', async () => {
  const home = await datRegister(db({machines: MACHINES, punches: PUNCHES}), DDE, '2026-12-01', '2026-12-05');
  assert.deepEqual(status(home, 'CMLL12345'), ['P', 'P', 'A', 'A', 'A']);
  assert.equal(home.deputedOut, undefined, 'nothing extra in the answer');
  assert.equal(home.people.find(x => x.code === 'CMLL12345').deputed, undefined);
  const work = await datRegister(db({machines: MACHINES, punches: PUNCHES}), JAY, '2026-12-01', '2026-12-05');
  assert.deepEqual(work.unknown.map(u => u.biometricId), ['J501']);
});

test('on the dates of the entry the Jayant punches are Ram\'s at Dudhichua East, and Jayant leaves them out', async () => {
  const deputations = [dep(RAM, DDE, JAY, 'J501', '2026-12-03', '2026-12-04')];
  const home = await datRegister(db({machines: MACHINES, punches: PUNCHES, deputations}), DDE, '2026-12-01', '2026-12-05');
  const ram = home.people.find(x => x.code === 'CMLL12345');
  assert.deepEqual(ram.days.map(d => d.status), ['P', 'P', 'P', 'P', 'A'], 'the 5th is after the To date: A at home');
  assert.deepEqual(ram.machines, ['Machine 1', 'Jayant OB · Machine 7']);
  assert.deepEqual(ram.deputed, [{site: 'Jayant OB', machineId: 'J501', from: '2026-12-03', to: '2026-12-04'}]);
  assert.equal(home.people.filter(x => x.code === 'CMLL12345').length, 1, 'one line for Ram, not two');
  assert.deepEqual(status(home, 'CMLL0502'), ['P', 'P', 'P', 'P', 'P'], 'Hari is untouched');
  assert.deepEqual(home.machines.map(m => m.days), [['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']], 'the site\'s own machine days are unchanged');

  const work = await datRegister(db({machines: MACHINES, punches: PUNCHES, deputations}), JAY, '2026-12-01', '2026-12-05');
  assert.deepEqual(work.deputedOut, [{code: 'CMLL12345', name: 'RAM KUMAR', homeSite: 'Dudhichua OB East', machineId: 'J501', from: '2026-12-03', to: '2026-12-04', punches: 4}]);
  assert.deepEqual(work.unknown.map(u => [u.biometricId, u.punches]), [['J501', 2]], 'the 5th, after the To date, is as before');
  assert.deepEqual(status(work, 'CMLL0738'), ['DO', 'DO', 'P', 'A', 'A'], 'Sita of Jayant is untouched');
  assert.deepEqual(work.machines.map(m => m.days), [['2026-12-03', '2026-12-04', '2026-12-05']], 'Jayant\'s machine still counts as working those days');
});

test('an ID that is another Jayant person\'s A-Form No. goes to Ram only on the dates of the entry; Sita keeps the rest', async () => {
  const punches = [p(JAY, 7, '738', '2026-12-03 07:55:00', '0'), p(JAY, 7, '738', '2026-12-03 19:58:00', '1'), p(JAY, 7, '738', '2026-12-06 09:00:00', '0'), p(JAY, 7, '738', '2026-12-06 17:00:00', '1'),
    ...PUNCHES.filter(x => x.id === '502')];
  const deputations = [dep(RAM, DDE, JAY, '738', '2026-12-03', '2026-12-03')];
  const work = await datRegister(db({machines: MACHINES, punches, deputations}), JAY, '2026-12-01', '2026-12-06');
  assert.deepEqual(status(work, 'CMLL0738'), ['DO', 'DO', 'A', 'DO', 'DO', 'P'], 'the 3rd is Ram\'s: Sita\'s A that day, as the machine worked');
  const home = await datRegister(db({machines: MACHINES, punches, deputations}), DDE, '2026-12-01', '2026-12-06');
  assert.deepEqual(status(home, 'CMLL12345'), ['A', 'A', 'P', 'A', 'A', 'DO'],
    'a line of his own (no punch at home): outside the entry by the home machines (Hari punched 1–5), not by Jayant\'s');
  assert.equal(home.people.find(x => x.code === 'CMLL12345').biometricId, 'CMLL12345');
});

test('WCL: Mohan of Majri works at Sasti, his own number is his machine ID there; the entry also reaches the employee attendance card', async () => {
  const machines = [machine(MAJRI, 1), machine(SASTI, 2)];
  const punches = [p(MAJRI, 1, '2050', '2026-12-01 08:00:00', '0'), p(MAJRI, 1, '2050', '2026-12-01 20:00:00', '1'),
    p(SASTI, 2, 'CMLL2050', '2026-12-02 08:00:00', '0'), p(SASTI, 2, 'CMLL2050', '2026-12-02 20:00:00', '1')];
  const deputations = [dep(MOHAN, MAJRI, SASTI, '2050', '2026-12-02', '2026-12-02')];
  const before = await datRegister(db({machines, punches}), SASTI, '2026-12-01', '2026-12-02');
  assert.deepEqual(status(before, 'CMLL2050'), ['DO', 'P'], 'before: Sasti shows him, Majri does not');
  const home = await datRegister(db({machines, punches, deputations}), MAJRI, '2026-12-01', '2026-12-02');
  assert.deepEqual(status(home, 'CMLL2050'), ['P', 'P']);
  const work = await datRegister(db({machines, punches, deputations}), SASTI, '2026-12-01', '2026-12-02');
  assert.deepEqual(work.people, []);
  const card = await datRegister(db({machines, punches, deputations}), MAJRI, '2026-12-01', '2026-12-02', {only: '2050'});
  assert.deepEqual(status(card, 'CMLL2050'), ['P', 'P']);
});

test('an entry whose Employee Master line is no longer at the home site is not used', async () => {
  const deputations = [dep(RAM, DDE, JAY, 'J501', '2026-12-03', '2026-12-04', {line_site_id: JAY.id})];
  const home = await datRegister(db({machines: MACHINES, punches: PUNCHES, deputations}), DDE, '2026-12-01', '2026-12-05');
  assert.deepEqual(status(home, 'CMLL12345'), ['P', 'P', 'A', 'A', 'A']);
  assert.equal(deputationOn([{matchKey: 'J501', from: '2026-12-03', to: '2026-12-04'}], 'J501', '2026-12-05'), null);
});

test('Pulse-II gets the punches under the home site, as the person of the home site', async () => {
  const KEY = 'k'.repeat(40);
  const machines = MACHINES.map(m => ({machine_key: m.machine_key, site_id: m.site_id, site: m.site_id === DDE.id ? DDE.name : JAY.name, site_code: ''}));
  const deputations = [dep(RAM, DDE, JAY, 'J501', '2026-12-03', '2026-12-04')];
  const pool = {async query(sql, params = []) {
    if (sql === MIS_DAT_MACHINES_SQL) return {rows: machines};
    if (sql === MIS_DAT_PUNCHES_SQL) return {rows: PUNCHES.filter(x => params[0].includes(x.key) && x.at.slice(0, 10) >= params[1] && x.at.slice(0, 10) <= params[2])
      .map(x => ({device_serial: x.key, biometric_id: x.id, at: x.at, punch_type: x.type}))};
    if ([MIS_DAT_CORRECTIONS_SQL, MIS_DAT_EXCEPTIONS_SQL, MIS_DAT_LOCKED_ABSENT_SQL].includes(sql)) return {rows: []};
    if (sql === DEPUTATIONS_SQL) return {rows: deputations};
    if (/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql)) return db({machines: [], punches: []}).query(sql, params);
    if (/FROM hr_dat_id_links/.test(sql)) return {rows: []};
    if (/FROM hr_dat_id_maps/.test(sql)) return {rows: []};
    throw new Error('Unexpected SQL ' + sql.slice(0, 80));
  }};
  const feed = createMisBiometricPunches(pool, {syncKey: KEY, today: () => '2026-12-08', calendar: async () => ({rows: []})});
  const out = await feed.misBiometricPunches(KEY, {from: '2026-12-01', to: '2026-12-05'});
  const ram = out.punches.filter(x => x[0] === 'CMLL12345').map(x => [x[2], out.sites[x[3]]]);
  assert.deepEqual(ram.filter(x => x[0] >= '2026-12-03'), [['2026-12-03 07:55', 'Dudhichua OB East'], ['2026-12-03 19:58', 'Dudhichua OB East'], ['2026-12-04 07:50', 'Dudhichua OB East'], ['2026-12-04 19:50', 'Dudhichua OB East']]);
  assert.equal(out.punches.some(x => x[1] === 'J501' && x[2].startsWith('2026-12-03')), false);
});

/** The tables the OTP flow uses, in memory. */
function flowDb({lines = [RAM], candidates = [], machinesAt = [JAY.id], pms = [{username: 'ranjitdas', connected: true}]} = {}) {
  const s = {requests: [], entries: [], audit: [], sent: [], justAsked: false};
  const query = async (sql, q = []) => {
    if (/pg_advisory/.test(sql)) return {rows: []};
    if (/SAVEPOINT/.test(sql)) { s.savepoints = [...(s.savepoints || []), sql.split(' ')[0]]; return {rows: []}; }
    if (/FROM hr_employee_master_register WHERE site_id=\$1 AND hr_employee_number/.test(sql))
      return {rows: lines.filter(l => l.site.id === q[0] && employeeNumber(l.code) === q[1]).map(l => ({id: l.registerId, name: l.name, code: l.code, designation: l.designation, department: l.department, status: l.status || 'ACTIVE'}))};
    if (/SELECT count\(\*\)::int AS n FROM hr_dat_machines/.test(sql)) return {rows: [{n: machinesAt.includes(q[0]) ? 1 : 0}]};
    if (/FROM hr_dat_deputations WHERE status='ACTIVE' AND from_date<=\$2::date/.test(sql))
      return {rows: s.entries.filter(e => e.status === 'ACTIVE' && e.from_date <= q[1] && e.to_date >= q[0] && (e.register_id === q[2] || (e.work_site_id === q[3] && q[4] && e.match_key === q[4])) && e.id !== q[5])};
    if (/requested_at>now\(\)-make_interval/.test(sql)) return {rows: (s.justAsked === 'race' ? (s.asks = (s.asks || 0) + 1) > 1 : s.justAsked) ? [{}] : []};
    if (/SET status='REPLACED'/.test(sql)) { s.requests.filter(r => r.site_id === q[0] && r.status === 'PENDING' && r.changes.registerId === q[1]).forEach(r => { r.status = 'REPLACED'; }); return {rows: []}; }
    if (/INSERT INTO hr_dat_edit_requests/.test(sql)) { s.requests.push({id: q[0], site_id: q[1], changes: JSON.parse(q[4]), directors: JSON.parse(q[5]), otp_hash: q[6], expires_at: q[7], attempts: 0, status: 'PENDING', action: q[10]}); return {rows: []}; }
    if (/SELECT \* FROM hr_dat_edit_requests WHERE id=\$1/.test(sql)) return {rows: s.requests.filter(r => r.id === q[0])};
    if (/attempts=attempts\+1/.test(sql)) { s.requests.find(r => r.id === q[0]).attempts++; return {rows: []}; }
    if (/SET status='APPROVED'/.test(sql)) { Object.assign(s.requests.find(r => r.id === q[0]), {status: 'APPROVED', otp_hash: null}); return {rows: []}; }
    if (/INSERT INTO hr_dat_deputations/.test(sql)) { s.entries.push({id: q[0], register_id: q[1], employee_code: q[2], name: q[3], home_site_id: q[4], work_site_id: q[5], machine_id: q[6], match_key: q[7], from_date: q[8], to_date: q[9], reason: q[10], status: 'ACTIVE'}); return {rows: []}; }
    if (/SELECT d\.\*,coalesce\(w\.name,''\) AS work_site FROM hr_dat_deputations d/.test(sql)) return {rows: s.entries.filter(e => e.id === q[0] && e.home_site_id === q[1]).map(e => ({...e, work_site: JAY.name}))};
    if (/FROM hr_dat_deputations WHERE id=\$1 AND home_site_id=\$2 FOR UPDATE/.test(sql)) return {rows: s.entries.filter(e => e.id === q[0] && e.home_site_id === q[1])};
    if (/UPDATE hr_dat_deputations SET status='CANCELLED'/.test(sql)) { Object.assign(s.entries.find(e => e.id === q[0]), {status: 'CANCELLED'}); return {rows: []}; }
    if (/UPDATE hr_dat_deputations SET to_date/.test(sql)) { Object.assign(s.entries.find(e => e.id === q[0]), {to_date: q[1]}); return {rows: []}; }
    if (/SET status='CANCELLED',otp_hash=NULL WHERE id=\$1/.test(sql)) { const r = s.requests.find(x => x.id === q[0] && x.status === 'PENDING'); if (r) r.status = 'CANCELLED'; return {rows: r ? [{action: r.action}] : []}; }
    throw new Error('Unexpected query: ' + sql.slice(0, 90));
  };
  const sites = [DDE, JAY, MAJRI, SASTI];
  const api = createDeputation({query}, {findSite: async (_db, name) => sites.find(x => x.name === name) || (() => { throw Object.assign(new Error('Choose a site.'), {status: 404}); })(),
    tx: fn => fn({query}), audit: async (_db, actor, action, detail) => s.audit.push({actor, action, detail}),
    notify: async (_db, key, usernames, message) => s.sent.push({key, usernames, message}),
    routeOf: async () => ({officeHr: ['damini'], directors: [{name: 'Mohit Chadda', username: 'mohitchadda'}]}), pmsOf: async (_db, site) => { s.pmSites = [...(s.pmSites || []), site.name]; return pms; },
    idCandidates: async () => ({key: '', lines: candidates}), usesAForm, canonical: canonicalDatBiometricId, canManage: profile => profile.actor === 'admin', today: () => '2026-12-08'});
  return {s, api};
}
const HR = {actor: 'damini', name: 'Damini'};
const ask = {site: DDE.name, employeeId: 'CMPL012345', workSite: JAY.name, machineId: 'J501', from: '2026-12-03', to: '2026-12-10', reason: 'Sent to Jayant for drilling'};
const otpOf = message => /OTP: (\d{6})/.exec(message)[1];

test('the entry is saved only with the OTP of the home site\'s PM, asked by the home site\'s Office HR', async () => {
  const {s, api} = flowDb();
  await assert.rejects(api({actor: 'someone'}, 'dat/deputation/otp', 'POST', ask), /Only the Office HR of Dudhichua OB East/);
  const asked = await api(HR, 'dat/deputation/otp', 'POST', ask);
  assert.deepEqual([asked.code, asked.workSite, asked.sentTo], ['CMLL12345', 'Jayant OB', ['ranjitdas']]);
  assert.deepEqual([...new Set(s.pmSites)], [DDE.name], 'his own site\'s PM, not the PM of the site he works at');
  assert.equal(s.entries.length, 0, 'nothing is saved before the OTP');
  assert.deepEqual(s.sent[0].usernames, ['ranjitdas']);
  assert.match(s.sent[0].message, /Employee: CMLL12345 RAM KUMAR\nHome site: Dudhichua OB East\nWorking at: Jayant OB\nMachine user ID at Jayant OB: J501\nDates: 03-12-2026 to 10-12-2026/);
  await assert.rejects(api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: '000000'}), /Wrong OTP \(4 attempts left\)/);
  const done = await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)});
  assert.deepEqual([done.kind, done.code, done.from, done.to], ['add', 'CMLL12345', '2026-12-03', '2026-12-10']);
  assert.deepEqual(s.entries.map(e => [e.register_id, e.home_site_id, e.work_site_id, e.machine_id, e.match_key, e.from_date, e.to_date]),
    [[RAM.registerId, DDE.id, JAY.id, 'J501', 'J501', '2026-12-03', '2026-12-10']]);
  assert.deepEqual(s.audit.map(a => a.action), ['DAT_DEPUTATION_OTP_REQUEST', 'DAT_DEPUTATION_ADDED']);
  await assert.rejects(api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)}), /already used/);
  // A second entry of the same person, or the same machine ID at Jayant, on overlapping dates is refused.
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, from: '2026-12-08', to: '2026-12-12'}), /already working at another site from 03-12-2026 to 10-12-2026/);
});

// Security audit, 8 Dec 2026, finding 15: two presses at the same moment both passed the check made before the transaction.
test('two OTP requests at the same moment: the second is refused inside the transaction, and nothing is sent', async () => {
  const {api, s} = flowDb();
  s.justAsked = 'race';
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', ask), e => e.status === 429 && /less than a minute ago/.test(e.message));
  assert.equal(s.sent.length, 0); assert.equal(s.requests.length, 0);
});

test('what is refused before an OTP is sent', async () => {
  const {s, api} = flowDb({lines: [RAM, {...MOHAN, site: DDE, code: 'CMLL7777', registerId: 'bbbbbbbb-0000-4000-8000-000000007777', status: 'LEFT'}]});
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, employeeId: 'CMLL9999'}), /not in Employee Master at Dudhichua OB East/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, employeeId: 'CMLL7777'}), /has left/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, workSite: DDE.name}), /not his own site/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, workSite: MAJRI.name}), /no biometric machine/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, to: '2026-12-01'}), /valid From date/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, to: '2027-03-31'}), /up to 92 days|92 days ahead/);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, reason: 'go'}), /reason/);
  assert.equal(s.sent.length, 0);
});

test('no PM, a PM not on the bot, or a PM asking for himself: nothing is sent', async () => {
  const refused = async (pms, profile, words) => { const {s, api} = flowDb({pms}); await assert.rejects(api(profile, 'dat/deputation/otp', 'POST', ask), words); assert.equal(s.sent.length + s.requests.length, 0); };
  await refused([], HR, /No PM is set for Dudhichua OB East/);
  await refused([{username: 'ranjitdas', connected: false}], HR, /ranjitdas\) has not joined CMLLHRBOT/);
  await refused([{username: 'damini', connected: true}], HR, /cannot approve your own request/);
});

test('at a WCL site the machine ID is the Employee ID: another person\'s number is refused; an NCL A-Form of another person is named in the OTP', async () => {
  const wcl = flowDb({lines: [MOHAN], candidates: [{registerId: SITA.registerId, code: 'CMLL2051', name: 'OTHER', site: 'Sasti OC'}], machinesAt: [SASTI.id]});
  await assert.rejects(wcl.api(HR, 'dat/deputation/otp', 'POST', {...ask, site: MAJRI.name, employeeId: 'CMLL2050', workSite: SASTI.name, machineId: '2051'}), /is the Employee ID of CMLL2051 OTHER/);
  const ncl = flowDb({candidates: [{registerId: SITA.registerId, code: SITA.code, name: SITA.name, site: 'Jayant OB'}]});
  const asked = await ncl.api(HR, 'dat/deputation/otp', 'POST', {...ask, machineId: '738'});
  assert.deepEqual(asked.others, [{code: 'CMLL0738', name: 'SITA JAYANT'}]);
  assert.match(ncl.s.sent[0].message, /At Jayant OB this machine ID is also Employee Master line CMLL0738 SITA JAYANT: on these dates those punches go to CMLL12345/);
});

test('ending early, or before it began, is also by the PM\'s OTP; a waiting request can be cancelled', async () => {
  const {s, api} = flowDb();
  const asked = await api(HR, 'dat/deputation/otp', 'POST', ask);
  await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)});
  const entry = s.entries[0].id;
  await assert.rejects(api(HR, 'dat/deputation/end/otp', 'POST', {site: DDE.name, id: entry, endDate: '2026-12-10', reason: 'Came back early'}), /before 10-12-2026/);
  const end = await api(HR, 'dat/deputation/end/otp', 'POST', {site: DDE.name, id: entry, endDate: '2026-12-05', reason: 'Came back early'});
  assert.match(s.sent[1].message, /Ends: 05-12-2026 \(was 03-12-2026 to 10-12-2026\)/);
  await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: end.id, otp: otpOf(s.sent[1].message)});
  assert.deepEqual([s.entries[0].status, s.entries[0].to_date], ['ACTIVE', '2026-12-05']);
  const gone = await api(HR, 'dat/deputation/end/otp', 'POST', {site: DDE.name, id: entry, endDate: '2026-12-02', reason: 'Never went there'});
  assert.deepEqual(await api(HR, 'dat/deputation/cancel', 'POST', {site: DDE.name, id: gone.id}), {cancelled: true});
  await assert.rejects(api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: gone.id, otp: otpOf(s.sent[2].message)}), /cancelled/);
  const again = await api(HR, 'dat/deputation/end/otp', 'POST', {site: DDE.name, id: entry, endDate: '2026-12-02', reason: 'Never went there'});
  assert.match(s.sent[3].message, /Ends before it begins: the entry of 03-12-2026 to 05-12-2026 is cancelled/);
  await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: again.id, otp: otpOf(s.sent[3].message)});
  assert.equal(s.entries[0].status, 'CANCELLED');
});

test('the message the PM gets', () => {
  const text = deputeMessage({home: 'Dudhichua OB East', work: 'Jayant OB', line: RAM, machineId: 'J501', from: '2026-12-03', to: '2026-12-10', reason: 'Drilling', otp: '123456', requestedBy: 'Damini'});
  assert.match(text, /On these dates his punches on Jayant OB's machines count at Dudhichua OB East, not at Jayant OB\./);
  assert.match(text, /OTP: 123456 \(valid 15 min\)/);
});

test('Pulse-II feed of the entries (step C): key checked, Pulse-II site names, an entry whose line left the home site is not sent', async () => {
  const {createMisDeputations} = await import('./mis-deputations.mjs');
  const key = 'k'.repeat(40);
  const row = (id, line_site_id) => ({id, register_id: 'r' + id, employee_code: 'CMLL12345', name: 'RAM', home_site_id: 'home', work_site_id: 'work', machine_id: '738', match_key: '738',
    from_date: '2026-11-01', to_date: '2026-11-10', home_site: 'Dudhichua East OC', home_code: 'NCL-DUDE', work_site: 'Jayant OC', work_code: 'NCL-JAYANT',
    line_site_id, line_code: 'CMLL12345', line_name: 'RAM', designation: '', department: '', working_hours: ''});
  const asked = [];
  const pool = {query: async (sql, params) => { assert.equal(sql, DEPUTATIONS_SQL); asked.push(params); return {rows: [row('1', 'home'), row('2', 'elsewhere')]}; }};
  const feed = createMisDeputations(pool, {syncKey: key, today: () => '2026-12-08'});
  await assert.rejects(feed.misDeputations('wrong'), /Invalid Pulse-II sync key/);
  await assert.rejects(createMisDeputations(pool, {syncKey: ''}).misDeputations(key), /not configured/);
  const out = await feed.misDeputations(key);
  assert.deepEqual(asked, [['2026-09-07', '2027-03-10']]);
  assert.deepEqual(out.deputations, [{id: '1', number: '12345', employeeCode: 'CMLL12345', name: 'RAM', homeSite: 'Dudhichua OB East', workSite: 'Jayant OB', from: '2026-11-01', to: '2026-11-10'}]);
  // No table yet (before the schema ran): an empty list, so Pulse-II does what it did before.
  const none = createMisDeputations({query: async () => { throw Object.assign(new Error('missing'), {code: '42P01'}); }}, {syncKey: key});
  assert.deepEqual((await none.misDeputations(key)).deputations, []);
});

test('the PM is found by the site\'s code, also for the sites the Hierarchy names differently', async () => {
  const {createDatImport} = await import('./dat-import.mjs');
  const {hierarchyTemplates} = await import('./joining-hierarchy.mjs');
  const hierarchies = hierarchyTemplates.map(t => ({code: t.code, data: {steps: t.steps.map(s => ({...s, approvers: s.label === 'Project Manager' ? ['pm.' + t.code.toLowerCase()] : []}))}}));
  const asked = async name => {
    const pool = {query: async (sql, args) => {
      if (sql.includes("kind='joiningHierarchies'")) return {rows: hierarchies};
      if (sql.includes('FROM hr_telegram_accounts')) return {rows: args[0].filter(a => a !== 'pm.wcl-sasti').map(actor => ({actor}))};
      if (sql.includes("kind='sites'") && sql.includes('lower(regexp_replace(btrim(name)')) return {rows: [{id: JAY.id, name}]};
      return {rows: []};
    }};
    const out = await createDatImport(pool, {today: () => '2026-12-14'})({actor: 'damini', menus: []}, 'dat/deputation', 'GET', {}, new URLSearchParams({site: name}));
    return out.approval.pms;
  };
  for (const [name, code] of [['Jayant OB', 'ncl-jayant'], ['Jayant OB West', 'ncl-jayant-w'], ['Dudhichua OB East', 'ncl-dude'], ['Dudhichua OB West', 'ncl-dudw'], ['Majri OC', 'wcl-majri'], ['Dhoptala OC', 'wcl-dhoptala'], ['Gauri Pauni OC', 'wcl-gauri']])
    assert.deepEqual(await asked(name), [{username: 'pm.' + code, connected: true}], name);
  assert.deepEqual(await asked('Sasti OC'), [{username: 'pm.wcl-sasti', connected: false}]);
});

// Owner, 17 Dec 2026, on CMLL12752 (Diesel Bowser Driver, on trip cards): "Yes, make it optional".
const DRIVER = {registerId: 'bbbbbbbb-0000-4000-8000-000000012752', code: 'CMLL12752', name: 'MANJESH KUMAR', designation: 'DIESEL BOWSER DRIVER', department: 'HSD', workingHours: '12', site: DDE};
const DRIVER2 = {registerId: 'bbbbbbbb-0000-4000-8000-000000012753', code: 'CMLL12753', name: 'SECOND DRIVER', designation: 'DUMPER OPERATOR', department: 'OPERATOR', workingHours: '12', site: DDE};

test('a driver or operator may leave the machine ID blank: only his trip cards move; anyone else still needs it', async () => {
  const {s, api} = flowDb({lines: [RAM, DRIVER, DRIVER2]});
  assert.equal((await api(HR, 'dat/deputation/employee', 'GET', null, new URLSearchParams({site: DDE.name, id: 'CMLL12752'}))).tripCard, true);
  assert.equal((await api(HR, 'dat/deputation/employee', 'GET', null, new URLSearchParams({site: DDE.name, id: 'CMLL12345'}))).tripCard, false);
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, machineId: '  '}), /Only a driver or operator \(on trip cards\) may leave it blank; CMLL12345 is HELPER/);
  assert.equal(s.sent.length, 0);

  const asked = await api(HR, 'dat/deputation/otp', 'POST', {...ask, employeeId: 'CMLL12752', machineId: ''});
  assert.match(s.sent[0].message, /Machine user ID at Jayant OB: none \(trip cards only\)/);
  assert.match(s.sent[0].message, /his trip card duties at Jayant OB count at Dudhichua OB East, not at Jayant OB\. No machine punch is moved\./);
  const done = await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)});
  assert.deepEqual([done.kind, done.code, done.machineId], ['add', 'CMLL12752', '']);
  assert.deepEqual(s.entries.map(e => [e.employee_code, e.machine_id, e.match_key]), [['CMLL12752', '', '']]);
  // A second driver at the same site on the same dates, also with no machine ID: two blank IDs are not "the same ID".
  s.justAsked = false;
  const second = await api({actor: 'admin', name: 'Admin'}, 'dat/deputation/otp', 'POST', {...ask, employeeId: 'CMLL12753', machineId: ''});
  await api({actor: 'admin', name: 'Admin'}, 'dat/deputation/verify', 'POST', {site: DDE.name, id: second.id, otp: otpOf(s.sent[1].message)});
  assert.equal(s.entries.length, 2);
  // His own second entry is still refused.
  await assert.rejects(api(HR, 'dat/deputation/otp', 'POST', {...ask, employeeId: 'CMLL12752', machineId: '', from: '2026-12-05', to: '2026-12-06'}), /already working at another site/);
  // Ending it says the trip cards go back.
  const end = await api(HR, 'dat/deputation/end/otp', 'POST', {site: DDE.name, id: s.entries[0].id, endDate: '2026-12-05', reason: 'Came back early'});
  assert.ok(end.id);
  assert.match(s.sent.at(-1).message, /Machine user ID at Jayant OB: none \(trip cards only\)[\s\S]*After this, his trip card duties at Jayant OB count at Jayant OB again\./);
});

test('an entry with no machine ID moves no biometric punch at either site', async () => {
  const deputations = [dep(RAM, DDE, JAY, '', '2026-12-03', '2026-12-04', {match_key: ''})];
  assert.equal(deputationOn([{matchKey: '', from: '2026-12-03', to: '2026-12-04'}], '', '2026-12-03'), null);
  const home = await datRegister(db({machines: MACHINES, punches: PUNCHES, deputations}), DDE, '2026-12-01', '2026-12-05');
  assert.deepEqual(status(home, 'CMLL12345'), ['P', 'P', 'A', 'A', 'A'], 'as with no entry');
  assert.equal(home.people.find(x => x.code === 'CMLL12345').deputed, undefined);
  const work = await datRegister(db({machines: MACHINES, punches: PUNCHES, deputations}), JAY, '2026-12-01', '2026-12-05');
  assert.equal(work.deputedOut, undefined, 'not listed as working from another site');
  assert.deepEqual(work.unknown.map(u => u.biometricId), ['J501']);
});

// Owner, 17 Dec 2026, on Trip card and logbook › At another site: "i need the bulk option selection here....and the same
// multiple option for approval". One PM's OTP for every ticked line of one home site.
test('bulk: one PM OTP for the ticked lines; a line that cannot be saved is named and left out', async () => {
  const {s, api} = flowDb({lines: [RAM, DRIVER, DRIVER2]});
  const line = (employeeId, extra = {}) => ({employeeId, workSite: JAY.name, machineId: '', from: '2026-12-03', to: '2026-12-04', ...extra});
  const body = {site: DDE.name, reason: 'Trip card duty at Jayant OB', lines: [line('CMLL12752'), line('CMLL12753'), line('CMLL12345'), line('CMLL12752', {from: '2026-12-04', to: '2026-12-05'})]};
  await assert.rejects(api({actor: 'someone'}, 'dat/deputation/bulk/otp', 'POST', body), /Only the Office HR of Dudhichua OB East/);
  await assert.rejects(api(HR, 'dat/deputation/bulk/otp', 'POST', {...body, lines: []}), /Tick the duties/);
  await assert.rejects(api(HR, 'dat/deputation/bulk/otp', 'POST', {...body, lines: Array(DEPUTE_BULK_MAX + 1).fill(line('CMLL12752'))}), /up to 60/);
  const asked = await api(HR, 'dat/deputation/bulk/otp', 'POST', body);
  assert.deepEqual(asked.lines.map(l => [l.code, l.from, l.to, l.machineId]), [['CMLL12752', '2026-12-03', '2026-12-04', ''], ['CMLL12753', '2026-12-03', '2026-12-04', '']]);
  assert.deepEqual(asked.refused.map(r => r.code), ['CMLL12345', 'CMLL12752']);
  assert.match(asked.refused[0].reason, /Only a driver or operator/);
  assert.match(asked.refused[1].reason, /twice in this list/);
  assert.equal(s.requests.length, 1, 'one request, one OTP');
  assert.equal(s.requests[0].action, 'DEPUTE_BULK');
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.sent[0].usernames, ['ranjitdas']);
  assert.match(s.sent[0].message, /\(2 entries\)[\s\S]*1\. CMLL12752 MANJESH KUMAR → Jayant OB, 03-12-2026 to 04-12-2026, machine ID none \(trip cards only\)\n2\. CMLL12753 SECOND DRIVER/);
  assert.equal(s.entries.length, 0, 'nothing is saved before the OTP');
  // Meanwhile the second driver got an entry of his own: the OTP saves the first and names the second.
  s.entries.push({id: 'eeeeeeee-0000-4000-8000-000000000001', register_id: DRIVER2.registerId, employee_code: 'CMLL12753', name: 'SECOND DRIVER', home_site_id: DDE.id, work_site_id: JAY.id,
    machine_id: '', match_key: '', from_date: '2026-12-01', to_date: '2026-12-10', status: 'ACTIVE'});
  await assert.rejects(api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: '000000'}), /Wrong OTP/);
  const done = await api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)});
  assert.equal(done.kind, 'bulk');
  assert.deepEqual(done.saved.map(x => x.code), ['CMLL12752']);
  assert.deepEqual(done.refused.map(x => x.code), ['CMLL12753']);
  assert.match(done.refused[0].reason, /already working at another site/);
  assert.deepEqual(s.savepoints, ['SAVEPOINT', 'RELEASE', 'SAVEPOINT', 'ROLLBACK']);
  assert.deepEqual(s.entries.filter(e => e.employee_code === 'CMLL12752').map(e => [e.from_date, e.to_date, e.reason]), [['2026-12-03', '2026-12-04', 'Trip card duty at Jayant OB']]);
  assert.deepEqual(s.audit.map(a => a.action), ['DAT_DEPUTATION_OTP_REQUEST', 'DAT_DEPUTATION_ADDED']);
  await assert.rejects(api(HR, 'dat/deputation/verify', 'POST', {site: DDE.name, id: asked.id, otp: otpOf(s.sent[0].message)}), /already used/);
});

test('bulk: nothing that can be saved sends no OTP; a long list is sent in parts with the OTP in the last', async () => {
  const {s, api} = flowDb({lines: [RAM]});
  const out = await api(HR, 'dat/deputation/bulk/otp', 'POST', {site: DDE.name, reason: 'Trip card duty', lines: [{employeeId: 'CMLL12345', workSite: JAY.name, machineId: '', from: '2026-12-03', to: '2026-12-03'}]});
  assert.deepEqual([out.id, out.lines.length, out.refused.length, s.sent.length, s.requests.length], ['', 0, 1, 0, 0]);
  const lines = Array.from({length: 60}, (_, i) => ({code: `CMLL${20000 + i}`, name: 'A LONG DRIVER NAME HERE', workSite: 'Dudhichua OB West', machineId: '', from: '2026-12-01', to: '2026-12-10', others: []}));
  const parts = splitMessage(deputeBulkMessage({home: DDE.name, lines, reason: 'Trip card duty', otp: '123456', requestedBy: 'Damini'}));
  assert.ok(parts.length > 1);
  assert.ok(parts.every(p => p.length <= 3900));
  assert.match(parts.at(-1), /OTP: 123456/);
  assert.doesNotMatch(parts[0], /OTP: 123456/);
});

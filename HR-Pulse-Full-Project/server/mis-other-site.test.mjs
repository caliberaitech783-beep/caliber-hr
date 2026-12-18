// Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "Build the report").
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {createMisAttendance} from './mis-attendance.mjs';
import {otherSiteLines, ownSites, siteOf} from './mis-other-site.mjs';

const person = (number, site_code, site_name, extra = {}) => ({source: 'register', number, code: 'CMLL' + number, name: 'Driver ' + number, designation: 'Dumper Operator', site_code, site_name, ...extra});
const duty = (id, site, date, employeeId) => ({id, site, date, employeeId});

test('a site of HR Pulse is one code however it is written', () => {
  assert.deepEqual(siteOf('WCL-MAJRI', 'Majri OC'), {code: 'WCL-MAJRI', name: 'Majri OB'});
  assert.equal(siteOf('WCL-GAURI-PAUNI', 'Gauri Pauni OC').code, 'WCL-GAURI');
  assert.deepEqual(siteOf('HO', 'Chandrapur HO'), {code: 'HO', name: 'Chandrapur HO'});
});

test('own site: the joined employee first, one site of the lines, never a guess', () => {
  const people = ownSites([
    person('101', 'WCL-MAJRI', 'Majri OB'),
    // The same person entered twice at one site is one person.
    person('102', 'WCL-SASTI', 'Sasti OB'), person('102', 'WCL-SASTI', 'Sasti OC', {designation: ''}),
    // Two sites on one number: undecided.
    person('103', 'WCL-SASTI', 'Sasti OB'), person('103', 'WCL-MAJRI', 'Majri OB'),
    // The joining record decides over the imported line.
    person('104', 'WCL-SASTI', 'Sasti OB'), person('104', 'NCL-JAYANT', 'Jayant OB East', {source: 'joined'})
  ]);
  assert.equal(people.get('101').siteCode, 'WCL-MAJRI');
  assert.equal(people.get('102').siteCode, 'WCL-SASTI');
  assert.deepEqual(people.get('103'), {unclear: true});
  assert.deepEqual([people.get('104').siteCode, people.get('104').siteName], ['NCL-JAYANT', 'Jayant OB']);
});

test('only a duty on a card of a site other than the own site is listed, with what allowed it', () => {
  const people = ownSites([person('101', 'WCL-MAJRI', 'Majri OB'), person('102', 'WCL-SASTI', 'Sasti OB'), person('103', 'WCL-SASTI', 'Sasti OB'), person('103', 'WCL-MAJRI', 'Majri OB')]);
  const result = otherSiteLines({people,
    duties: [duty('a', 'Majri OC', '2026-12-02', 'CMPL101'), duty('b', 'Sasti OC', '2026-12-02', 'CMPL0101'), duty('c', 'Sasti OC', '2026-12-09', 'CMLL101'),
      duty('d', 'Sasti OC', '2026-12-02', 'CMLL102'), duty('e', 'Majri OC', '2026-12-02', 'CMLL103'), duty('f', 'Majri OC', '2026-12-02', 'CMLL999'),
      duty('g', 'Majri OC', '2026-12-02', 'DEMO-1'), duty('h', 'Somewhere else', '2026-12-02', 'CMLL101')],
    deputations: [{number: '101', workCode: 'WCL-SASTI', from: '2026-12-01', to: '2026-12-05'}]});
  assert.deepEqual(result.lines.map(line => [line.id, line.homeSite, line.workCode, line.entry || null]),
    [['b', 'Majri OB', 'WCL-SASTI', {from: '2026-12-01', to: '2026-12-05'}], ['c', 'Majri OB', 'WCL-SASTI', null]]);
  assert.deepEqual([result.notFound, result.unclear], [1, 1]);
});

test('a permanent move is walked back: a duty at the old site before the move is the own site', () => {
  const people = ownSites([person('101', 'WCL-SASTI', 'Sasti OB')]);
  const moves = [{number: '101', date: '2026-12-10', fromCode: 'WCL-MAJRI', fromName: 'Majri OC', toCode: 'WCL-SASTI', toName: 'Sasti OC', source: 'Pulse-II OTP'}];
  const result = otherSiteLines({people, moves, duties: [duty('before-old', 'Majri OC', '2026-12-08', 'CMLL101'), duty('before-new', 'Sasti OC', '2026-12-09', 'CMLL101'),
    duty('on', 'Sasti OC', '2026-12-10', 'CMLL101'), duty('after-old', 'Majri OC', '2026-12-11', 'CMLL101')]});
  assert.deepEqual(result.lines.map(line => [line.id, line.homeSite, line.moved?.date || '']), [['before-new', 'Majri OB', '2026-12-10'], ['after-old', 'Sasti OB', '']]);
});

test('the route reads the page\'s own feed, then HR Pulse\'s people, moves and entries, one statement at a time', async () => {
  const grant = 'a'.repeat(43), asked = [];
  const report = {attendanceEquipment: [], attendanceShifts: [], ot: [], performance: [], details: [], exceptions: [],
    otDuties: [{date: '2026-12-02', site: 'Sasti OC', siteKey: 'sasti oc', shift: 'S1', employeeId: 'cmpl101', employeeKey: 'CMPL101'},
      {date: '2026-12-02', site: 'Majri OC', siteKey: 'majri oc', shift: 'S2', employeeId: 'CMPL101', employeeKey: 'CMPL101'}]};
  let open = 0;
  const pool = {async query(sql, args) {
    assert.equal(open++, 0, 'one statement at a time');
    try {
      asked.push(sql.startsWith('SELECT code,name FROM hr_records') ? 'sites' : sql.includes('FROM hr_dat_machines') ? 'machines' : sql.includes('AS own') ? 'a-forms' : sql.includes('hr_dat_punches') ? 'punches' : sql.includes('hr_employee_master_register r WHERE') ? 'people' : sql.includes("'employeeTransfers'") ? 'moves' : sql.includes('hr_dat_deputations') ? 'entries' : 'sites');
      if (sql.startsWith('SELECT code,name FROM hr_records')) return {rows: [{code: 'WCL-MAJRI', name: 'Majri OC'}, {code: 'WCL-SASTI', name: 'Sasti OC'}, {code: 'NCL-JAYANT', name: 'Jayant OB'}, {code: 'NCL-JAYANT', name: 'Jayant OB East'}]};
      if (sql.includes('FROM hr_dat_machines')) return {rows: [{machine_key: 'S-1', site_id: 's', code: 'WCL-SASTI', name: 'Sasti OC'}]};
      if (sql.includes('SELECT DISTINCT biometric_id')) return {rows: [{biometric_id: '00101', day: '2026-12-02'}, {biometric_id: '555', day: '2026-12-02'}]};
      if (sql.includes('hr_dat_punches')) { assert.deepEqual(args[3], ['00101']); return {rows: [{biometric_id: '00101', at: '2026-12-02 05:02:10'}, {biometric_id: '00101', at: '2026-12-02 13:04:00'}]}; }
      if (sql.includes('hr_employee_master_register r WHERE')) { assert.deepEqual(args, [['101']]); return {rows: [person('101', 'WCL-MAJRI', 'Majri OB')]}; }
      if (sql.includes('hr_dat_deputations')) return {rows: [{id: '1', register_id: '9', employee_code: 'CMLL101', name: 'Driver 101', home_site_id: 'm', work_site_id: 's', line_site_id: 'm',
        line_code: 'CMLL101', line_name: 'Driver 101', home_code: 'WCL-MAJRI', home_site: 'Majri OB', work_code: 'WCL-SASTI', work_site: 'Sasti OB', from_date: '2026-12-01', to_date: '2026-12-03'}]};
      return {rows: []};
    } finally { open--; }
  }};
  const api = createMisAttendance(pool, {fetchMis: async () => Response.json(report)});
  const result = await api({actor: 'meena'}, grant, 'mis/other-site', 'GET', null, new URLSearchParams({from: '2026-12-02', to: '2026-12-02'}));
  assert.deepEqual(asked.filter(name => name !== 'sites'), ['people', 'moves', 'entries', 'machines', 'punches', 'punches']);
  // Site Master's names for the form; a code two sites share is left to HR.
  assert.deepEqual(result.siteNames, {'WCL-MAJRI': 'Majri OC', 'WCL-SASTI': 'Sasti OC'});
  assert.deepEqual(result.siteCodes, {'Sasti OC': 'WCL-SASTI', 'Majri OC': 'WCL-MAJRI'});
  assert.equal(result.lines.length, 1);
  // The id is the Trip card page's own id of the duty (misAttendanceModel dutyKey).
  assert.deepEqual(result.lines[0], {id: JSON.stringify([JSON.stringify(['sasti oc', '2026-12-02', 'S1']), 'CMPL101']), number: '101', employeeCode: 'CMLL101', designation: 'Dumper Operator',
    homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'WCL-SASTI', workSite: 'Sasti OB', entry: {from: '2026-12-01', to: '2026-12-03'},
    punch: {state: 'found', where: 'work', site: 'Sasti OB', in: '2026-12-02 05:02', out: '2026-12-02 13:04', machineId: '00101'}});
  await assert.rejects(api({actor: 'meena'}, grant, 'mis/other-site', 'GET', null, new URLSearchParams({from: '2026-10-01', to: '2026-10-02'})), error => error.status === 400);
});

// A shift at another site under a Working at another site entry, shown at both sites (18 Dec 2026, src/twoSiteShift.ts).
test('the all-sites Trip card read carries the duties under an entry (twoSite), with no punch read, once per copy', async () => {
  const report = {attendanceEquipment: [], attendanceShifts: [], ot: [], performance: [], details: [], exceptions: [],
    otDuties: [{date: '2026-12-02', site: 'Majri OC', siteKey: 'majri oc', shift: 'S1', employeeId: 'CMPL101', employeeKey: 'CMPL101'},
      {date: '2026-12-02', site: 'Sasti OC', siteKey: 'sasti oc', shift: 'S2', employeeId: 'CMPL101', employeeKey: 'CMPL101'},
      {date: '2026-12-02', site: 'Sasti OC', siteKey: 'sasti oc', shift: 'S1', employeeId: 'CMPL103', employeeKey: 'CMPL103'}]};
  const asked = [];
  const pool = {async query(sql) {
    if (sql.includes('hr_dat_punches') || sql.includes('FROM hr_dat_machines')) asked.push('punches');
    if (sql.includes('hr_employee_master_register r WHERE')) { asked.push('people'); return {rows: [person('101', 'WCL-MAJRI', 'Majri OB'), person('103', 'WCL-MAJRI', 'Majri OB')]}; }
    if (sql.includes('hr_dat_deputations')) return {rows: [{id: '1', register_id: '9', employee_code: 'CMLL101', name: 'Driver 101', home_site_id: 'm', work_site_id: 's', line_site_id: 'm',
      line_code: 'CMLL101', line_name: 'Driver 101', home_code: 'WCL-MAJRI', home_site: 'Majri OB', work_code: 'WCL-SASTI', work_site: 'Sasti OB', from_date: '2026-12-02', to_date: '2026-12-02'}]};
    return {rows: []};
  }};
  let fetches = 0;
  const api = createMisAttendance(pool, {fetchMis: async () => { fetches++; return Response.json(report); }});
  const all = () => new URLSearchParams({from: '2026-12-02', to: '2026-12-02'});
  const first = await api({actor: 'meena', permissions: {}}, 'a'.repeat(43), 'mis', 'GET', {}, all());
  assert.deepEqual(first.twoSite.siteCodes, {'Majri OC': 'WCL-MAJRI', 'Sasti OC': 'WCL-SASTI'});
  assert.equal(first.twoSite.lines.length, 1, 'only the duty under an entry; the one with no entry is not marked');
  assert.deepEqual([first.twoSite.lines[0].id, first.twoSite.lines[0].homeSite, first.twoSite.lines[0].entry],
    [JSON.stringify([JSON.stringify(['sasti oc', '2026-12-02', 'S2']), 'CMPL101']), 'Majri OB', {from: '2026-12-02', to: '2026-12-02'}]);
  assert.equal(first.twoSite.lines[0].punch, undefined);
  assert.equal(asked.includes('punches'), false, 'no machine punch is read for the marks');
  const second = await api({actor: 'ravi', permissions: {}}, 'b'.repeat(43), 'mis', 'GET', {}, all());
  assert.equal(fetches, 1);
  assert.deepEqual(second.twoSite, first.twoSite);
  assert.equal(asked.filter(name => name === 'people').length, 1, 'worked out once for the shared copy');
  // A site's own read holds no other site's card: no marks.
  const site = await api({actor: 'meena', permissions: {}}, 'a'.repeat(43), 'mis', 'GET', {}, new URLSearchParams({from: '2026-12-02', to: '2026-12-02', site: 'Majri OC'}));
  assert.equal(site.twoSite, undefined);
});

test('the marks never stop the Trip card read: a failed lookup leaves them out', async () => {
  const report = {attendanceEquipment: [], attendanceShifts: [], ot: [], performance: [], details: [], exceptions: [],
    otDuties: [{date: '2026-12-02', site: 'Sasti OC', siteKey: 'sasti oc', shift: 'S2', employeeId: 'CMPL101', employeeKey: 'CMPL101'}]};
  const pool = {async query(sql) { if (sql.includes('hr_employee_master_register r WHERE')) throw new Error('database down'); return {rows: []}; }};
  const api = createMisAttendance(pool, {fetchMis: async () => Response.json(report)});
  const error = console.error; console.error = () => {};
  try {
    const result = await api({actor: 'meena', permissions: {}}, 'a'.repeat(43), 'mis', 'GET', {}, new URLSearchParams({from: '2026-12-02', to: '2026-12-02'}));
    assert.equal(result.otDuties.length, 1);
    assert.equal(result.twoSite, undefined);
  } finally { console.error = error; }
});

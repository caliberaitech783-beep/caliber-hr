// Salary Headcount Reconciliation (owner, 30 Dec 2026): the differences of a site, the Site HR's reasons, the RHR's pass,
// each login its own sites, and what Pulse-II is told. The database is a stand-in that keeps the one table in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcile, withAnswers, summaryOf, registerOf, siteHrOf, createSalaryReconciliation, RECON_CHOICES, LATE_DAYS, rosterMark, rosterMoved} from './salary-reconciliation.mjs';

const KEY = 'k'.repeat(40), NOW = Date.parse('2027-01-05T06:00:00Z');
const sheetLine = (number, name, days = 26, designation = 'Tipper Driver') => ({employeeId: 'CMLL' + number, number, name, designation, payableDays: days, toPay: 1000});
const rosterLine = (number, name, days = 24, designation = 'Tipper Driver') => ({number: String(number), employeeId: 'CMLL' + number, name, designation, payableDays: days});
const person = (id, number, name, more = {}) => ({id, number: String(number), code: 'CMLL' + number, name, designation: 'Tipper Driver', group: 'Drivers', siteId: 's-dhop', gone: false, joined: '2024-01-10', left: '', ...more});
const beforeOf = lines => new Map(lines.map(l => [String(l.number), {code: l.employeeId, name: l.name, designation: l.designation, days: l.payableDays}]));

test('every person on one side only is a difference; the records fill the reason they prove', () => {
  const before = beforeOf([sheetLine(1, 'Stays'), sheetLine(2, 'Left Done'), sheetLine(3, 'Left Late'), sheetLine(4, 'Moved Out'), sheetLine(5, 'On Leave'), sheetLine(6, 'Vanished'), sheetLine(7, 'Zero Days')]);
  const roster = [rosterLine(1, 'Stays'), rosterLine(7, 'Zero Days', 0), rosterLine(11, 'New Joiner'), rosterLine(12, 'Came In'), rosterLine(13, 'Old Not Paid'), rosterLine(14, 'Nobody')];
  const people = [person('p1', 1, 'Stays'), person('p2', 2, 'Left Done', {gone: true, left: '2026-11-30'}), person('p3', 3, 'Left Late', {gone: true, left: '2026-12-03'}),
    person('p4', 4, 'Moved Out', {siteId: 's-sasti'}), person('p5', 5, 'On Leave'), person('p6', 6, 'Vanished'), person('p7', 7, 'Zero Days'),
    person('p11', 11, 'New Joiner', {joined: '2026-12-04'}), person('p12', 12, 'Came In'), person('p13', 13, 'Old Not Paid', {joined: '2026-10-12'})];
  const made = reconcile({code: 'WCL-DHOPTALA', month: '2026-12', before, roster, people, placeOf: p => p.siteId === 's-sasti' ? 'WCL-SASTI' : 'WCL-DHOPTALA', siteName: () => 'Sasti OB',
    elsewhere: new Map([['12', ['Sasti OB']]]), leave: new Map([['p5', 'Approved leave 01-12-2026 to 31-12-2026']]),
    entries: new Map([['p2', {at: '2026-12-01T05:00:00Z', by: 'someone'}], ['p3', {at: '2026-12-27T05:00:00Z', by: 'adapalakshmanarao'}]])});
  const of = number => made.lines.find(l => l.number === String(number));
  assert.deepEqual([made.last, made.now, made.lines.length], [7, 5, 10]);
  assert.equal(of(1), undefined);
  assert.deepEqual([of(11).side, of(11).auto, of(11).proof], ['Added', 'New joining', 'Joined 04-12-2026']);
  assert.deepEqual([of(12).auto, of(12).proof], ['Transferred in', 'Paid at Sasti OB in Nov 2026']);
  assert.deepEqual([of(13).auto, of(14).auto], ['', '']);
  assert.match(of(14).proof, /Not on the Employee Master/);
  assert.deepEqual([of(2).side, of(2).auto, of(2).mistake], ['Dropped', 'Left (separation done)', '']);
  // Entered 24 days after the leaving date: late, and counted against the login that entered it.
  assert.deepEqual([of(3).auto, of(3).mistake, of(3).who.name, of(3).who.id], ['Left (separation entered late)', 'Separation entered late', 'Adapa Lakshmana Rao', 'CMLL17814']);
  assert.match(of(3).proof, /24 days late/);
  assert.deepEqual([of(4).auto, of(4).proof], ['Transferred out', 'Employee Master shows Sasti OB']);
  assert.equal(of(5).auto, 'On leave');
  assert.deepEqual([of(6).auto, of(7).auto], ['', '']);
  assert.match(of(6).proof, /Not on the roster in Dec 2026\. Still Active/);
  assert.match(of(7).proof, /no payable day/);
  // To be checked first.
  assert.ok(made.lines.slice(0, 4).every(l => !l.auto));
});

test('a separation entered within the days allowed is not late', () => {
  const made = reconcile({code: 'WCL-DHOPTALA', month: '2026-12', before: beforeOf([sheetLine(2, 'Left')]), roster: [], people: [person('p2', 2, 'Left', {gone: true, left: '2026-12-03'})],
    placeOf: () => 'WCL-DHOPTALA', entries: new Map([['p2', {at: `2026-12-${String(3 + LATE_DAYS).padStart(2, '0')}T06:00:00Z`, by: 'x'}]])});
  assert.deepEqual([made.lines[0].auto, made.lines[0].mistake], ['Left (separation done)', '']);
});

test('the Site HR\'s choice clears a line; a mistake is counted against the Site HR of the site', () => {
  const lines = [{key: 'D6', side: 'Dropped', code: 'CMLL6', name: 'Vanished', auto: '', mistake: '', who: null}, {key: 'A13', side: 'Added', code: 'CMLL13', name: 'Old', auto: '', mistake: '', who: null},
    {key: 'A11', side: 'Added', code: 'CMLL11', name: 'New', auto: 'New joining', mistake: '', who: null}];
  const merged = withAnswers('WCL-DHOPTALA', lines, {D6: {choice: 'notDone', by: 'hr1', at: 't'}, A13: {choice: 'nonsense'}});
  assert.deepEqual(merged.map(l => l.cleared), [true, false, true]);
  assert.deepEqual([merged[0].mistake, merged[0].who], ['Separation not done', siteHrOf('WCL-DHOPTALA')]);
  const summary = summaryOf({last: 7, now: 5}, merged);
  assert.deepEqual([summary.added, summary.dropped, summary.auto, summary.check, summary.mistakes.length], [2, 1, 1, 1, 1]);
  const register = registerOf([{code: 'WCL-DHOPTALA', name: 'Dhoptala OB 2nd', summary}]);
  assert.deepEqual([register[0].name, register[0].id, register[0].counts['Separation not done'], register[0].total], ['Adapa Lakshmana Rao', 'CMLL17814', 1, 1]);
  assert.ok(RECON_CHOICES.Dropped.some(c => c.key === 'notDone' && c.mistake));
});

/* ---- The service on a stand-in database ---- */
function standIn() {
  const rows = new Map(), audit = [];
  const sites = [{id: 's-dhop', code: 'WCL-DHOPTALA'}, {id: 's-sasti', code: 'WCL-SASTI'}];
  const key = (code, month) => code + '|' + month;
  const json = value => typeof value === 'string' ? JSON.parse(value) : value;
  const pool = {audit, rows, async query(sql, values = []) {
    const s = sql.replace(/\s+/g, ' ');
    if (s.includes("FROM hr_records WHERE kind='sites' AND (lower(code)")) return {rows: sites.filter(x => values[0].includes(x.code.toLowerCase())).map(x => ({id: x.id}))};
    if (s.startsWith("SELECT code FROM hr_records")) return {rows: sites.filter(x => values[0].includes(x.id)).map(x => ({code: x.code}))};
    if (s.startsWith('SELECT * FROM hr_salary_recon')) return {rows: rows.has(key(...values)) ? [rows.get(key(...values))] : []};
    if (s.startsWith('SELECT site_code,status,summary')) return {rows: [...rows.values()].filter(r => r.month === values[0] && (!values[1] || values[1].includes(r.site_code)))};
    if (s.startsWith('SELECT site_code,status,passed_by')) return {rows: [...rows.values()].filter(r => r.month === values[0])};
    if (s.startsWith('INSERT INTO hr_salary_recon')) {
      const have = rows.get(key(values[0], values[1]));
      if (have && have.status !== 'OPEN') return {rows: []};
      const row = {...(have || {site_code: values[0], month: values[1], status: 'OPEN', answers: {}, summary: null, snapshot: null}), lines: json(values[2]), base: json(values[3]), computed_at: new Date(NOW).toISOString()};
      rows.set(key(values[0], values[1]), row); return {rows: [row]};
    }
    if (s.startsWith('UPDATE hr_salary_recon')) {
      const row = rows.get(key(values[0], values[1]));
      if (!row) return {rows: []};
      if (s.includes("SET lines='[]'")) { if (row.status === 'OPEN') Object.assign(row, {lines: [], summary: null, computed_at: null}); return {rows: []}; }
      if (s.includes('SET summary=')) { row.summary = json(values[2]); return {rows: [row]}; }
      if (s.includes('SET answers=')) { if (row.status !== 'OPEN') return {rows: []}; row.answers = json(values[2]); return {rows: [row]}; }
      if (s.includes("SET status='SENT'")) { if (row.status !== 'OPEN') return {rows: []}; Object.assign(row, {status: 'SENT', snapshot: json(values[2]), summary: json(values[3]), sent_by: values[4], sent_at: new Date(NOW).toISOString(), back_reason: null}); return {rows: [row]}; }
      if (s.includes("SET status='PASSED'")) { if (row.status !== 'SENT') return {rows: []}; Object.assign(row, {status: 'PASSED', passed_by: values[2], passed_at: new Date(NOW).toISOString()}); return {rows: [row]}; }
      if (s.includes("SET status='OPEN'")) { if (row.status === 'OPEN') return {rows: []}; Object.assign(row, {status: 'OPEN', snapshot: null, passed_by: null, passed_at: null, back_by: values[2], back_reason: values[3]}); return {rows: [row]}; }
    }
    if (s.startsWith('INSERT INTO hr_audit')) { audit.push({actor: values[0], action: values[1], detail: values[2]}); return {rows: []}; }
    if (s.includes('FROM hr_audit')) return {rows: []};
    throw new Error('Unexpected SQL: ' + s.slice(0, 80));
  }};
  return pool;
}
const P = (actor, site, more = {}) => ({actor, permissions: {hrDesktopAccess: ['Payroll Management'], site, ...more}});
const q = text => new URLSearchParams(text);
function service(pool, calls = {}) {
  const sheets = {'Dhoptala OB 2nd|2026-11': [sheetLine(1, 'Stays'), sheetLine(6, 'Vanished')], 'Sasti OB|2026-11': [sheetLine(12, 'Came In')]};
  const people = [person('p1', 1, 'Stays'), person('p6', 6, 'Vanished'), person('p11', 11, 'New Joiner', {joined: '2026-12-04'}), person('p12', 12, 'Came In')];
  return createSalaryReconciliation(pool, {now: () => NOW, syncKey: KEY, log: () => {},
    sheet: async (site, month, scheme) => { calls.sheets = (calls.sheets || 0) + 1; const lines = sheets[site + '|' + month]; return scheme === 'HPC' && lines ? {run: {status: 'approved'}, lines} : {}; },
    roster: async (profile, site, month) => { calls.roster = [...(calls.roster || []), profile.actor + ':' + site + ':' + month]; return {state: calls.state || {roster1: {by: 'hr'}, roster2: {by: 'hr'}}, locked: Boolean(calls.locked), people: [rosterLine(1, 'Stays'), rosterLine(11, 'New Joiner'), rosterLine(12, 'Came In')]}; },
    rosterStates: async (profile, month) => { calls.lists = (calls.lists || 0) + 1; return calls.list ? calls.list(profile, month) : {sites: []}; },
    people: async () => ({people, sites: [{id: 's-dhop', code: 'WCL-DHOPTALA'}, {id: 's-sasti', code: 'WCL-SASTI'}], byId: new Map(people.map(p => [p.id, p]))})});
}
const refused = (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });

test('a login sees its own sites; an admin and a Director see every site', async () => {
  const s = service(standIn());
  const site = await s.salaryReconciliation(P('sitehr', 'WCL-DHOPTALA'), q(''));
  assert.deepEqual([site.all, site.sites.map(x => x.code), site.month], [false, ['WCL-DHOPTALA'], '2026-12']);
  const director = await s.salaryReconciliation(P('mohitchadda', 'WCL-SASTI'), q(''));
  assert.deepEqual([director.all, director.sites.length], [true, 7]);
  const admin = await s.salaryReconciliation({actor: 'boss', role: 'super', permissions: {hrDesktopAccess: ['Payroll Management'], adminLevel: 'Admin', site: 'WCL-SASTI'}}, q(''));
  assert.equal(admin.sites.length, 7);
  await refused(s.salaryReconciliation(P('sitehr', 'WCL-DHOPTALA'), q('site=WCL-SASTI')), /not assigned to your login/, 403);
  await refused(s.salaryReconciliation({actor: 'x', permissions: {hrDesktopAccess: []}}, q('')), /Payroll Management/, 403);
});

test('a site is worked out only after both rosters are marked final', async () => {
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA'), ask = fresh => s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA' + (fresh ? '&fresh=1' : '')));
  calls.state = {roster1: {by: 'hr'}, roster2: null};
  await refused(ask(), /Dhoptala OB 2nd for Dec 2026 is not final yet: Roster 2 \(other staff\) is not marked final/, 409);
  assert.equal(pool.rows.size, 0);
  calls.state = {};
  await refused(ask(), /Roster 1 \(drivers \/ operators\) and Roster 2 \(other staff\) is not marked final/, 409);
  // Worked out while final; then a roster is opened again: the kept figures go, and the site says "not worked out" again.
  calls.state = null;
  assert.equal((await ask()).summary.dropped, 1);
  calls.state = {roster1: null, roster2: {by: 'hr'}};
  await refused(ask(true), /Roster 1 \(drivers \/ operators\) is not marked final/, 409);
  const list = await s.salaryReconciliation(hr, q('month=2026-12'));
  assert.deepEqual([list.sites[0].summary, list.sites[0].computedAt], [null, '']);
  // A month locked for salary counts as final.
  calls.locked = true;
  assert.equal((await ask(true)).summary.dropped, 1);
});

test('a site is cleared by its HR, sent, and passed only by the RHR of its region; Pulse-II is told', async () => {
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA'), rhr = P('viratsingh', ['WCL-DHOPTALA', 'WCL-SASTI']);
  const first = await s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA'));
  assert.deepEqual(calls.roster, ['sitehr:Dhoptala OB 2nd:2026-12']);
  assert.deepEqual([first.summary.last, first.summary.now, first.summary.added, first.summary.dropped, first.summary.check, first.status], [2, 3, 2, 1, 1, 'OPEN']);
  assert.deepEqual(first.lines.map(l => [l.code, l.reason, l.cleared]), [['CMLL6', '', false], ['CMLL12', 'Transferred in', true], ['CMLL11', 'New joining', true]]);
  assert.deepEqual([first.can.send, first.can.pass], [false, false]);
  // Opening it again within half an hour does not ask Pulse-II again.
  await s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA'));
  assert.equal(calls.roster.length, 1);
  const act = (profile, body) => s.salaryReconciliationAction(profile, {site: 'WCL-DHOPTALA', month: '2026-12', ...body});
  await refused(act(hr, {action: 'send'}), /1 difference is still to be checked/, 409);
  await refused(act(hr, {action: 'answer', key: 'A11', choice: 'other', remark: 'something'}), /comes from the records/, 409);
  await refused(act(hr, {action: 'answer', key: 'D6', choice: 'other', remark: 'no'}), /5 letters/);
  await refused(act(hr, {action: 'answer', key: 'D6', choice: 'rejoined'}), /from the list/);
  await refused(act(P('other', 'WCL-SASTI'), {action: 'answer', key: 'D6', choice: 'absent'}), /not assigned/, 403);
  const answered = await act(hr, {action: 'answer', key: 'D6', choice: 'notDone'});
  assert.deepEqual([answered.summary.check, answered.summary.mistakes.length, answered.can.send, answered.lines[0].by], [0, 1, true, 'sitehr']);
  const list = await s.salaryReconciliation(hr, q('month=2026-12'));
  assert.deepEqual([list.register.length, list.register[0].id, list.register[0].counts['Separation not done'], list.sites[0].summary.check], [1, 'CMLL17814', 1, 0]);
  // The Dashboard's figure: the Directors and an all-site Admin get the mistakes with the HR person's name and ID; a site login gets none.
  const seen = await s.headcountMistakes(P('mohitchadda', 'WCL-SASTI'));
  assert.deepEqual([seen.monthLabel, seen.sites, seen.worked, seen.passed, seen.lines], ['Dec 2026', 7, 1, 0,
    [{site: 'Dhoptala OB 2nd', code: 'CMLL6', name: 'Vanished', what: 'Separation not done', who: 'Adapa Lakshmana Rao', id: 'CMLL17814', why: 'Site HR of the site'}]]);
  assert.equal(await s.headcountMistakes(hr), null);
  assert.equal(await s.headcountMistakes(rhr), null);
  await refused(act(hr, {action: 'pass'}), /Only the RHR/, 403);
  assert.equal((await act(hr, {action: 'send'})).status, 'SENT');
  await refused(act(hr, {action: 'answer', key: 'D6', choice: 'absent'}), /with the RHR/, 409);
  await refused(act(rhr, {action: 'back', reason: 'no'}), /5 letters/);
  // Sent back, corrected, sent again, passed.
  assert.equal((await act(rhr, {action: 'back', reason: 'Check CMLL6 again'})).backReason, 'Check CMLL6 again');
  await act(hr, {action: 'answer', key: 'D6', choice: 'absent'});
  await act(hr, {action: 'send'});
  const told = () => s.misSalaryReconciliation(KEY, q('month=2026-12&site=Dhoptala OC (2nd)'));
  assert.deepEqual((await told()).sites.map(x => [x.code, x.passed]), [['WCL-DHOPTALA', false]]);
  const passed = await act(rhr, {action: 'pass'});
  assert.deepEqual([passed.status, passed.passedBy, passed.can.answer, passed.summary.mistakes.length], ['PASSED', 'viratsingh', false, 0]);
  assert.deepEqual((await told()).sites.map(x => [x.passed, x.passedBy]), [[true, 'viratsingh']]);
  // A passed site shows what was passed, without asking Pulse-II again.
  assert.equal((await s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA&fresh=1'))).status, 'PASSED');
  assert.equal(calls.roster.length, 4); // worked out once; the two sends and the pass each asked the rosters again (the light list held no site here)
  assert.deepEqual(pool.audit.map(a => a.action), ['ANSWER', 'SEND', 'SEND_BACK', 'ANSWER', 'SEND', 'PASS']);
  // Every other site is not passed; a month before the module began is never stopped; a wrong key is refused.
  const all = await s.misSalaryReconciliation(KEY, q('month=2026-12'));
  assert.deepEqual([all.sites.length, all.sites.filter(x => x.passed).length], [7, 1]);
  assert.ok((await s.misSalaryReconciliation(KEY, q('month=2026-11'))).sites.every(x => x.passed && !x.needed));
  await refused(s.misSalaryReconciliation('wrong', q('month=2026-12')), /Invalid/, 401);
});

test('no saved sheet of last month: nothing to compare with', async () => {
  const s = service(standIn());
  await refused(s.salaryReconciliation(P('mohitchadda', 'WCL-SASTI'), q('month=2026-12&site=WCL-MAJRI')), /No salary sheet of Majri OB is saved/, 409);
});

test('a roster that is not final is refused from Pulse-II\'s light list, before any sheet or roster is read', async () => {
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA'), ask = () => s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA&fresh=1'));
  // Pulse-II names the mine its own way.
  calls.list = async () => ({sites: [{site: 'Sasti OC', roster1: {by: 'x'}, roster2: {by: 'x'}}, {site: 'Dhoptala OC (2nd)', roster1: {by: 'x'}, roster2: null, lockedAt: null}]});
  await refused(ask(), /Dhoptala OB 2nd for Dec 2026 is not final yet: Roster 2 \(other staff\) is not marked final/, 409);
  assert.deepEqual([calls.lists, calls.sheets || 0, (calls.roster || []).length], [1, 0, 0]);
  // Not signed in to Pulse-II: said at once, nothing else read.
  calls.list = async () => { throw Object.assign(new Error('Open Pulse-II once and sign in, then come back and press Refresh.'), {status: 403}); };
  await refused(ask(), /Open Pulse-II once and sign in/, 403);
  assert.deepEqual([calls.sheets || 0, (calls.roster || []).length], [0, 0]);
  // The list says final (or locked): the site is worked out as before.
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: null, roster2: null, lockedAt: '2027-01-03T00:00:00Z'}]});
  assert.equal((await ask()).summary.dropped, 1);
  // The list cannot be read, or does not hold the site: it decides nothing, the roster itself is asked.
  calls.list = async () => { throw Object.assign(new Error('Pulse-II did not answer in time.'), {status: 503}); };
  assert.equal((await ask()).summary.dropped, 1);
  calls.list = async () => ({sites: [{site: 'Sasti OC', roster1: null, roster2: null}]});
  calls.state = {roster1: null, roster2: {by: 'hr'}};
  await refused(ask(), /Roster 1 \(drivers \/ operators\) is not marked final/, 409);
});

test('Send to RHR is refused when a roster is no longer final, and when the rosters cannot be checked', async () => {
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA');
  const open = () => s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA&fresh=1'));
  const act = body => s.salaryReconciliationAction(hr, {site: 'WCL-DHOPTALA', month: '2026-12', ...body});
  const clear = async () => { const first = await open(); for (const line of first.lines.filter(one => !one.cleared)) await act({action: 'answer', key: line.key, choice: 'absent'}); };
  await clear();
  // The rosters cannot be checked: nothing is sent, the figures stay.
  calls.list = async () => { throw Object.assign(new Error('Pulse-II did not answer in time.'), {status: 503}); };
  await refused(act({action: 'send'}), /could not be checked with Pulse-II just now, so nothing was sent/, 503);
  assert.equal((await s.salaryReconciliation(hr, q('month=2026-12'))).sites[0].status, 'OPEN');
  // Not signed in to Pulse-II: its own message.
  calls.list = async () => { throw Object.assign(new Error('Open Pulse-II once and sign in, then come back and press Refresh.'), {status: 403}); };
  await refused(act({action: 'send'}), /Open Pulse-II once and sign in/, 403);
  // A roster was opened again after the site was worked out: refused, and the kept figures go.
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: {by: 'x'}, roster2: null}]});
  await refused(act({action: 'send'}), /is not final yet: Roster 2 \(other staff\) is not marked final/, 409);
  const list = await s.salaryReconciliation(hr, q('month=2026-12'));
  assert.deepEqual([list.sites[0].status, list.sites[0].summary], ['OPEN', null]);
  // Final again: worked out again (the reasons chosen are kept) and sent.
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: {by: 'x'}, roster2: {by: 'x'}}]});
  await open();
  assert.equal((await act({action: 'send'})).status, 'SENT');
});

test('the RHR\'s Pass is refused when a roster is no longer final, and when the rosters cannot be checked', async () => {
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA'), rhr = P('viratsingh', ['WCL-DHOPTALA', 'WCL-SASTI']);
  const act = (who, body) => s.salaryReconciliationAction(who, {site: 'WCL-DHOPTALA', month: '2026-12', ...body});
  const first = await s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA'));
  for (const line of first.lines.filter(one => !one.cleared)) await act(hr, {action: 'answer', key: line.key, choice: 'absent'});
  await act(hr, {action: 'send'});
  const status = async () => (await s.salaryReconciliation(rhr, q('month=2026-12'))).sites.find(x => x.code === 'WCL-DHOPTALA').status;
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: null, roster2: {by: 'x'}}]});
  await refused(act(rhr, {action: 'pass'}), /is no longer final: Roster 1 \(drivers \/ operators\) is not marked final\. The site is not passed/, 409);
  assert.equal(await status(), 'SENT');
  calls.list = async () => { throw Object.assign(new Error('Pulse-II did not answer in time.'), {status: 503}); };
  await refused(act(rhr, {action: 'pass'}), /could not be checked with Pulse-II just now, so the site was not passed/, 503);
  calls.list = async () => { throw Object.assign(new Error('The Final Attendance Roster is not assigned to your Pulse-II login.'), {status: 403}); };
  await refused(act(rhr, {action: 'pass'}), /not assigned to your Pulse-II login/, 403);
  assert.equal(await status(), 'SENT');
  // Final again: passed, once.
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: {by: 'x'}, roster2: {by: 'x'}}]});
  assert.equal((await act(rhr, {action: 'pass'})).status, 'PASSED');
  assert.equal(pool.audit.filter(a => a.action === 'PASS').length, 1);
});

test('a roster opened and marked final again after the site was worked out stops Send and Pass', async () => {
  const A = '2027-01-02T04:00:00.000Z', B = '2027-01-02T05:00:00.000Z', LATER = '2027-01-04T09:30:00.000Z';
  assert.deepEqual(rosterMark({roster1: {at: A}, roster2: {at: B}, lockedAt: null}), [A, B, '']);
  assert.equal(rosterMoved([A, B, ''], [A, B, '']), false);
  assert.equal(rosterMoved([A, B, ''], [A, B, LATER]), false);      // locked since: no change of the roster
  assert.equal(rosterMoved([A, B, A], [A, B, LATER]), true);        // another lock than the one seen
  assert.equal(rosterMoved([A, B, ''], [A, LATER, '']), true);
  assert.equal(rosterMoved(undefined, [A, LATER, '']), false);
  assert.equal(rosterMoved(['', '', ''], [A, B, '']), false);          // Pulse-II gave no time when it was worked out      // figures kept before the marks were kept
  const pool = standIn(), calls = {}, s = service(pool, calls), hr = P('sitehr', 'WCL-DHOPTALA'), rhr = P('viratsingh', ['WCL-DHOPTALA', 'WCL-SASTI']);
  const act = (who, body) => s.salaryReconciliationAction(who, {site: 'WCL-DHOPTALA', month: '2026-12', ...body});
  const open = () => s.salaryReconciliation(hr, q('month=2026-12&site=WCL-DHOPTALA&fresh=1'));
  const listOf = (one, two) => async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: {by: 'x', at: one}, roster2: {by: 'x', at: two}, lockedAt: null}]});
  calls.state = {roster1: {by: 'x', at: A}, roster2: {by: 'x', at: B}, lockedAt: null};
  calls.list = listOf(A, B);
  const first = await open();
  for (const line of first.lines.filter(one => !one.cleared)) await act(hr, {action: 'answer', key: line.key, choice: 'absent'});
  // Roster 2 was taken back and marked final again before Send.
  calls.list = listOf(A, LATER);
  await refused(act(hr, {action: 'send'}), /was opened and marked final again after these differences were worked out.*Nothing was sent/, 409);
  assert.equal((await s.salaryReconciliation(hr, q('month=2026-12'))).sites[0].summary, null);
  // Worked out again on the roster as it stands: the reasons are kept, and it is sent.
  calls.state = {roster1: {by: 'x', at: A}, roster2: {by: 'x', at: LATER}, lockedAt: null};
  assert.equal((await open()).summary.check, 0);
  assert.equal((await act(hr, {action: 'send'})).status, 'SENT');
  // Roster 1 is taken back and marked final again between Send and Pass.
  calls.list = listOf(LATER, LATER);
  await refused(act(rhr, {action: 'pass'}), /was opened and marked final again after this site was worked out.*The site is not passed\. Send it back/, 409);
  // Unchanged marks, the month locked meanwhile: passed.
  calls.list = async () => ({sites: [{site: 'Dhoptala OC (2nd)', roster1: {by: 'x', at: A}, roster2: {by: 'x', at: LATER}, lockedAt: LATER}]});
  assert.equal((await act(rhr, {action: 'pass'})).status, 'PASSED');
});

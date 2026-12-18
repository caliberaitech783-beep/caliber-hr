// The punch beside a duty at another site: shown only (owner, 14 Dec 2026: "3, pehle dikhao").
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {addPunches, dutyWindows, punchesOfDuty} from './mis-other-site-punches.mjs';
import {siteOf} from './mis-other-site.mjs';

const day = {start: '2026-12-05 05:00', end: '2026-12-05 17:00'};
const line = (number, extra = {}) => ({id: number, number, date: '2026-12-05', homeCode: 'NCL-DUDE', workCode: 'NCL-DUDW', window: day, ...extra});

test('only punches within 3 hours of the duty count as its punches; a double press is one punch', () => {
  const list = times => times.map(at => ({at, id: '7'}));
  assert.deepEqual(punchesOfDuty(day, list(['2026-12-05 17:10:00', '2026-12-05 04:55:00', '2026-12-05 12:00:00', '2026-12-05 21:00:00'])), {in: '2026-12-05 04:55', out: '2026-12-05 17:10', machineId: '7'});
  assert.deepEqual(punchesOfDuty(day, list(['2026-12-05 04:55:00', '2026-12-05 04:57:00'])), {in: '2026-12-05 04:55', out: '', machineId: '7'});
  assert.equal(punchesOfDuty(day, list(['2026-12-05 01:30:00'])), null);
});

// Dudhichua: East people on West's machine. 738 is nobody's at West; 800 is another person's there.
function database({punches, aForms, owners = {}}) {
  const writes = [];
  return {writes, async query(sql, args) {
    if (!/^\s*(SELECT|WITH)/i.test(sql)) writes.push(sql);
    if (sql.includes('FROM hr_dat_machines')) return {rows: [{machine_key: 'E', site_id: 'e', code: 'NCL-DUDE', name: 'Dudhichua OB East'}, {machine_key: 'W', site_id: 'w', code: 'NCL-DUDW', name: 'Dudhichua OB West'}]};
    if (sql.includes('AS own')) return {rows: Object.entries(aForms).map(([number, [own, site]]) => ({number, site_name: site || 'Dudhichua OB East', own, sheet: []}))};
    if (sql.includes('WITH x AS')) { const held = owners[args[1]] || {}; return {rows: args[0].map(id => ({biometric_id: id, employee_id: held[id] ? 'r' + id : null, code: held[id] || null, matches: held[id] ? 1 : 0}))}; }
    const mine = punches.filter(p => args[0].includes(p.machine) && p.at >= args[1] && p.at < args[2]);
    if (sql.includes('SELECT DISTINCT')) return {rows: [...new Map(mine.map(p => [p.id + p.at.slice(0, 10), {biometric_id: p.id, day: p.at.slice(0, 10)}])).values()]};
    return {rows: mine.filter(p => args[3].includes(p.id)).map(p => ({biometric_id: p.id, at: p.at}))};
  }};
}

test('NCL: a free A-Form No. is the person\'s, a number held by another person there is for HR to check', async () => {
  const db = database({aForms: {1: ['738'], 2: ['800'], 3: ['900'], 4: ['']}, owners: {w: {800: 'CMLL55'}, e: {738: 'CMLL1', 800: 'CMLL2', 900: 'CMLL3'}},
    punches: [{machine: 'W', id: '738', at: '2026-12-05 04:58:00'}, {machine: 'W', id: '738', at: '2026-12-05 17:03:00'}, {machine: 'W', id: '800', at: '2026-12-05 05:05:00'},
      {machine: 'E', id: '900', at: '2026-12-05 04:40:00'}, {machine: 'E', id: '900', at: '2026-12-05 17:30:00'}]});
  const out = await addPunches(db, ['1', '2', '3', '4'].map(n => line(n)), {siteOf});
  assert.deepEqual(out[0].punch, {state: 'found', where: 'work', site: 'Dudhichua OB West', in: '2026-12-05 04:58', out: '2026-12-05 17:03', machineId: '738'});
  assert.deepEqual([out[1].punch.state, out[1].punch.note], ['check', 'A-Form 800 at Dudhichua OB West is CMLL55']);
  // Punched at the own site before and after the duty at the other.
  assert.deepEqual([out[2].punch.state, out[2].punch.where, out[2].punch.site], ['found', 'home', 'Dudhichua OB East']);
  assert.deepEqual([out[3].punch.state, out[3].punch.note], ['check', "Number used on Dudhichua OB West's machine is not known"]);
  assert.deepEqual(db.writes, []);
});

test('an approved entry\'s machine ID is taken; a WCL Form A No. is never read as an NCL machine number; no data is said', async () => {
  const punches = [{machine: 'W', id: '800', at: '2026-12-05 05:05:00'}, {machine: 'W', id: '12', at: '2026-12-05 05:00:00'}];
  const db = database({aForms: {2: ['44'], 5: ['12', 'Majri OB']}, owners: {w: {800: 'CMLL55'}}, punches});
  const [two, five, late] = await addPunches(db, [line('2'), line('5', {homeCode: 'WCL-MAJRI'}), line('2', {date: '2026-12-09', window: {start: '2026-12-09 05:00', end: '2026-12-09 17:00'}})],
    {siteOf, deputations: [{number: '2', workCode: 'NCL-DUDW', from: '2026-12-05', to: '2026-12-05', matchKey: '800'}]});
  assert.deepEqual([two.punch.state, two.punch.machineId], ['found', '800']);
  assert.equal(five.punch.state, 'check');
  assert.deepEqual(late.punch, {state: 'none', note: 'No machine data of Dudhichua OB West for this date'});
});

test('the duty times: the OTP times, the duty\'s own, the batch\'s, else the whole date', () => {
  const key = s => String(s).toLowerCase(), base = {site: 'Sasti OC', date: '2026-12-05', shift: 'N', employeeId: 'CMLL1'};
  const of = dutyWindows({performance: [{...base, start: '2026-12-05 21:00', end: '2026-12-06 09:00'}], attendanceShifts: [{siteKey: 'sasti oc', date: '2026-12-05', shift: 'D', start: '2026-12-05 05:00', end: '2026-12-05 17:00'}]}, key);
  assert.deepEqual(of(base), {start: '2026-12-05 21:00', end: '2026-12-06 09:00'});
  assert.deepEqual(of({...base, hrTimes: {start: '22:00', end: '06:00'}}), {start: '2026-12-05 22:00', end: '2026-12-06 06:00'});
  assert.deepEqual(of({...base, shift: 'D'}), day);
  assert.deepEqual(of({...base, shift: 'S1'}), {start: '2026-12-05 00:00', end: '2026-12-05 23:59'});
});

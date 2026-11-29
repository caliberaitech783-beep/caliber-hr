import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clock,hm,pairPunches,rateDays,rateMinutes,totals,exemptDay,EXCEPTION_NOTE} from './dat-rules.mjs';

// Test cases of "Attendance from DAT: Final Rules" (28 Nov 2026), WH = 9 unless written otherwise.
const IN = '0', OUT = '1';
const p = (at, key) => ({at: at.length === 16 ? at + ':00' : at, key, machine: 'Machine 3'});
const day = (punches, {date = '2026-11-01', dates = [date], wh = 9, machineDays = new Set(dates)} = {}) => rateDays({punches, dates, wh, machineDays});
const one = (punches, options) => day(punches, options)[0];

test('case 1: 08:00:00 → 17:00:00 = 9:00 → P (green)', () => {
  const d = one([p('2026-11-01 08:00:00', IN), p('2026-11-01 17:00:00', OUT)]);
  assert.deepEqual([d.status, d.tone, hm(d.minutes)], ['P', 'green', '9:00']);
  assert.deepEqual(d.calc, ['1 Nov 08:00 AM → 05:00 PM = 9:00', '= 9:00, WH 9 → P']);
});

test('case 2: 08:00:00 → 15:59:59 = 7:59, never rounded up → P (orange)', () => {
  const d = one([p('2026-11-01 08:00:00', IN), p('2026-11-01 15:59:59', OUT)]);
  assert.deepEqual([d.status, d.tone, hm(d.minutes)], ['P', 'orange', '7:59']);
  assert.equal(d.calc.at(-1), '= 7:59, WH 9 → P (orange: hours short)');
});

test('case 3 and 4: 5:00 → HD, 4:00 → A with the hours shown', () => {
  assert.deepEqual(['status', 'minutes'].map(k => one([p('2026-11-01 08:00', IN), p('2026-11-01 13:00', OUT)])[k]), ['HD', 300]);
  const a = one([p('2026-11-01 08:00', IN), p('2026-11-01 12:00', OUT)]);
  assert.deepEqual([a.status, hm(a.minutes)], ['A', '4:00']);
  assert.equal(a.calc.at(-1), '= 4:00, WH 9 → A');
});

test('case 5: a night duty belongs to the In date; nothing of it on the next day (WH 12)', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const [first, second] = day([p('2026-11-01 20:00', IN), p('2026-11-02 08:00', OUT)], {dates, wh: 12});
  assert.deepEqual([first.status, first.tone, hm(first.minutes)], ['P', 'green', '12:00']);
  assert.deepEqual(first.calc, ['1 Nov 08:00 PM → 2 Nov 08:00 AM = 12:00', '= 12:00, WH 12 → P']);
  assert.equal(first.duties[0].outTime, '2 Nov 08:00 AM', 'the Out after midnight carries its date');
  // 2 Nov: the person has a punch (the Out) but no duty of their own, and nothing alone: the machine has punches → A.
  assert.deepEqual([second.status, second.minutes, second.duties.length], ['A', 0, 0]);
  assert.equal(second.punches.length, 1, 'the day still shows its original punch');
});

test('case 6 (owner, 29 Nov 2026): several Ins then an Out: first In → Out, P and marked', () => {
  const d = one([p('2026-11-01 08:00', IN), p('2026-11-01 08:05', IN), p('2026-11-01 17:00', OUT)]);
  assert.deepEqual([d.status, d.tone, d.marked, hm(d.minutes)], ['P', 'green', true, '9:00']);
  assert.deepEqual(d.calc, ['1 Nov 08:00 AM → 05:00 PM = 9:00', '1 Nov 08:05 AM In → (extra In: first In taken)', '= 9:00, WH 9 → P']);
});

test('an In then several Outs: In → last Out; orange from the P limit for WH 12', () => {
  const punches = [p('2026-11-01 11:49', IN), p('2026-11-01 14:00', OUT), p('2026-11-01 14:40', OUT), p('2026-11-01 19:55', OUT)];
  for (const [wh, tone] of [[8, 'green'], [9, 'green'], [12, 'orange']]) {
    const d = one(punches, {wh});
    assert.deepEqual([d.status, d.tone, d.marked, hm(d.minutes)], ['P', tone, true, '8:06']);
  }
});

test('833 (owner, 29 Nov 2026): a key pressed again never makes MP; the day is rated as usual and marked', () => {
  const d = one([p('2026-11-01 13:09', IN), p('2026-11-01 19:11:10', OUT), p('2026-11-01 19:11:40', OUT)], {wh: 12});
  assert.deepEqual([d.status, d.marked, hm(d.minutes)], ['HD', true, '6:02']);
  for (const [wh, limit] of [[8, 300], [9, 330], [12, 420]]) {
    const out = m => '2026-11-01 ' + String(8 + Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const at = m => one([p('2026-11-01 08:00', IN), p('2026-11-01 08:01', IN), p(out(m), OUT)], {wh});
    assert.deepEqual([at(limit).status, at(limit).tone, at(limit).marked], ['P', 'orange', true]);
    assert.deepEqual([at(limit - 1).status, at(limit - 1).marked], ['HD', true]);
    assert.deepEqual([at(41).status, at(41).marked], ['A', true]);
  }
  assert.equal(one([p('2026-11-01 11:49', IN), p('2026-11-01 12:30', OUT)]).status, 'A', 'a clean short day is rated as before');
});

test('an unmatched punch with hours below the P limit stays MP (Rule 5a unchanged)', () => {
  const d = one([p('2026-11-01 06:45', OUT), p('2026-11-01 08:00', IN), p('2026-11-01 12:00', OUT)]);
  assert.equal(d.status, 'MP');
  assert.deepEqual(d.box, ['4:00 h only', 'P from 5:30 h']);
});

test('a complete duty plus an unmatched punch: P; a clean day is not marked', () => {
  const dates = ['2026-11-01'];
  const d = day([p('2026-11-01 06:55', OUT), p('2026-11-01 20:19', IN), p('2026-11-02 07:30', OUT)], {dates, wh: 12})[0];
  assert.deepEqual([d.status, d.tone, d.marked], ['P', 'green', true]);
  assert.ok(d.calc.includes('1 Nov 06:55 AM Out → (no In before it)'));
  assert.equal(one([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT)]).marked, undefined);
});

test('a night In whose Out next morning is missing stays MP and says so', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const d = day([p('2026-11-01 20:10', IN), p('2026-11-02 06:55', OUT), p('2026-11-02 20:19', IN)], {dates, wh: 12});
  assert.deepEqual(d.map(x => x.status), ['P', 'MP']);
  assert.deepEqual(d[1].box, ['08:19 PM In', 'No Out after']);
});

test('an In is never stretched past 16:00, and a forgotten Out does not swallow the next date duty', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const wrongKey = day([p('2026-11-01 08:00', IN), p('2026-11-01 18:00', IN), p('2026-11-02 08:00', IN), p('2026-11-02 18:00', OUT)], {dates});
  assert.deepEqual(wrongKey.map(x => x.status), ['MP', 'P']);
  const shifts = day([p('2026-11-01 22:00', IN), p('2026-11-02 06:00', IN), p('2026-11-02 14:00', OUT)], {dates, wh: 8});
  assert.deepEqual(shifts.map(x => [x.status, hm(x.minutes)]), [['MP', '0:00'], ['P', '8:00']]);
  const night = day([p('2026-11-01 20:00', IN), p('2026-11-02 06:55', IN), p('2026-11-02 06:56', OUT)], {dates, wh: 12});
  assert.deepEqual([night[0].status, hm(night[0].minutes)], ['P', '10:56']);
});

test('the same punches held under two machines count once', () => {
  const d = one([p('2026-11-01 11:49', IN), p('2026-11-01 11:49', IN), p('2026-11-01 19:55', OUT), p('2026-11-01 19:55', OUT)]);
  assert.deepEqual([d.status, hm(d.minutes)], ['P', '8:06']);
});

test('WH blank with an extra punch is still Hours missing', () => {
  assert.equal(one([p('2026-11-01 08:00', IN), p('2026-11-01 08:05', IN), p('2026-11-01 17:00', OUT)], {wh: null}).status, 'HM');
});

test('case 7: an In with no Out → MP', () => {
  const d = one([p('2026-11-01 08:00', IN)]);
  assert.deepEqual([d.status, d.calc], ['MP', ['1 Nov 08:00 AM In → (no Out after it)', '→ MP']]);
});

test('case 8 (owner, 29 Nov 2026): an Out 17 hours after the In is P in violet on the In date', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const days = day([p('2026-11-01 08:00', IN), p('2026-11-02 01:00', OUT)], {dates});
  assert.deepEqual(days.map(d => [d.status, d.tone]), [['P', 'violet'], ['A', '']]);
  assert.deepEqual(days[0].calc, ['1 Nov 08:00 AM → 2 Nov 01:00 AM = 17:00', '= 17:00, In → Out more than 16:00, WH 9 → P (violet: over 16 h)']);
});

test('817: 04:15 AM In → 09:06 PM Out = 16:51 → P (violet), WH 12', () => {
  const d = one([p('2026-11-01 04:15', IN), p('2026-11-01 21:06', OUT)], {wh: 12});
  assert.deepEqual([d.status, d.tone, hm(d.minutes)], ['P', 'violet', '16:51']);
});

test('more than 16:00 up to 24:00 is violet P; more than 24:00 stays MP', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const at = out => day([p('2026-11-01 07:13:00', IN), p(out, OUT)], {dates, wh: 12})[0];
  assert.deepEqual([at('2026-11-01 23:13:00').status, at('2026-11-01 23:13:00').tone], ['P', 'green'], 'exactly 16:00 is a normal duty');
  assert.deepEqual([at('2026-11-02 07:01:00').status, at('2026-11-02 07:01:00').tone], ['P', 'violet'], '306: 23:48');
  assert.deepEqual([at('2026-11-02 07:13:00').status, at('2026-11-02 07:13:00').tone], ['P', 'violet'], 'exactly 24:00');
  const late = day([p('2026-11-01 07:13:00', IN), p('2026-11-02 07:13:01', OUT)], {dates, wh: 12});
  assert.deepEqual(late.map(d => d.status), ['MP', 'MP']);
  assert.match(late[0].calc[0], /more than 24:00/);
  assert.equal(one([p('2026-11-01 04:15', IN), p('2026-11-01 21:06', OUT)], {wh: null}).status, 'HM', 'WH blank stays Hours missing');
});

test('exactly 16:00 is a normal duty; one second more is a long duty; more than 24:00 is none', () => {
  assert.equal(pairPunches([p('2026-11-01 08:00:00', IN), p('2026-11-02 00:00:00', OUT)]).duties[0].long, undefined);
  assert.equal(pairPunches([p('2026-11-01 08:00:00', IN), p('2026-11-02 00:00:01', OUT)]).duties[0].long, true);
  assert.equal(pairPunches([p('2026-11-01 08:00:00', IN), p('2026-11-02 08:00:01', OUT)]).duties.length, 0);
});

test('case 9 and 10: no punch of the person: A when the machine has punches that day, DO when it has none', () => {
  assert.equal(one([], {machineDays: new Set(['2026-11-01'])}).status, 'A');
  const outage = one([], {machineDays: new Set()});
  assert.deepEqual([outage.status, outage.calc], ['DO', ['No punch on the machine this day (device outage) → DO']]);
});

test('case 11: WH blank in Employee Master → Hours missing, never guessed', () => {
  const d = one([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT)], {wh: null});
  assert.deepEqual([d.status, hm(d.minutes)], ['HM', '9:00']);
  assert.match(d.calc.at(-1), /WH missing in Employee Master → Hours missing/);
});

test('Rule 3: two duties of one date are added (lunch out)', () => {
  const d = one([p('2026-11-01 09:00', IN), p('2026-11-01 13:00', OUT), p('2026-11-01 14:00', IN), p('2026-11-01 18:00', OUT)]);
  assert.deepEqual([d.status, d.tone, hm(d.minutes)], ['P', 'green', '8:00']);
  assert.equal(d.calc[2], 'Total = 4:00 + 4:00 = 8:00');
});

test('Rule 4 tables for WH 8, 9 and 12, and no orange band at WH 4 or less', () => {
  const at = (wh, h, m) => { const r = rateMinutes(h * 60 + m, wh); return r.status + (r.tone === 'orange' ? '*' : ''); };
  assert.deepEqual([at(8, 7, 0), at(8, 6, 59), at(8, 5, 0), at(8, 4, 59), at(8, 4, 0), at(8, 3, 59)], ['P', 'P*', 'P*', 'HD', 'HD', 'A']);
  assert.deepEqual([at(9, 8, 0), at(9, 7, 59), at(9, 5, 30), at(9, 5, 29), at(9, 4, 30), at(9, 4, 29)], ['P', 'P*', 'P*', 'HD', 'HD', 'A']);
  assert.deepEqual([at(12, 11, 0), at(12, 10, 59), at(12, 7, 0), at(12, 6, 59), at(12, 6, 0), at(12, 5, 59)], ['P', 'P*', 'P*', 'HD', 'HD', 'A']);
  for (let m = 0; m <= 300; m++) assert.notEqual(rateMinutes(m, 4).tone, 'orange');
});

test('Rule 10: AM/PM is always shown', () => {
  assert.deepEqual(['08:02', '12:30', '17:05', '20:01', '00:15'].map(t => clock(`2026-11-01 ${t}:00`)), ['08:02 AM', '12:30 PM', '05:05 PM', '08:01 PM', '12:15 AM']);
});

test('totals count orange P apart and add the minutes', () => {
  const days = day([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT), p('2026-11-02 08:00', IN), p('2026-11-02 14:00', OUT), p('2026-11-03 08:00', IN)],
    {dates: ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], machineDays: new Set(['2026-11-01', '2026-11-02', '2026-11-03'])});
  assert.deepEqual(totals(days), {P: 1, POrange: 1, HD: 0, A: 0, MP: 1, DO: 1, HM: 0, minutes: 900});
});

test('Biometric Exception Master: a listed day is P whatever the punches say, and keeps its punches and calculation', () => {
  const [absent] = rateDays({punches: [], dates: ['2026-11-01'], wh: 9, machineDays: new Set(['2026-11-01'])});
  const [outage] = rateDays({punches: [], dates: ['2026-11-01'], wh: 9, machineDays: new Set()});
  const [miss] = rateDays({punches: [{at: '2026-11-01 09:00:00', key: '0'}], dates: ['2026-11-01'], wh: 9, machineDays: new Set(['2026-11-01'])});
  const [noHours] = rateDays({punches: [{at: '2026-11-01 09:00:00', key: '0'}, {at: '2026-11-01 12:00:00', key: '1'}], dates: ['2026-11-01'], wh: null, machineDays: new Set(['2026-11-01'])});
  assert.deepEqual([absent.status, outage.status, miss.status, noHours.status], ['A', 'DO', 'MP', 'HM']);
  for (const day of [absent, outage, miss, noHours]) {
    const exempt = exemptDay(day);
    assert.deepEqual([exempt.status, exempt.tone, exempt.exception, exempt.calc.at(-1)], ['P', 'green', true, EXCEPTION_NOTE]);
    assert.deepEqual([exempt.punches, exempt.duties, exempt.minutes], [day.punches, day.duties, day.minutes]);
    assert.equal('box' in exempt, false);
  }
  assert.deepEqual(totals([exemptDay(absent), exemptDay(miss), absent]), {P: 2, POrange: 0, HD: 0, A: 1, MP: 0, DO: 0, HM: 0, minutes: 0});
});

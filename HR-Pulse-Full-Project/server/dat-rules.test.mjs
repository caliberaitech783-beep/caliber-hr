import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clock,hm,pairPunches,rateDays,rateMinutes,totals} from './dat-rules.mjs';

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

test('case 6: two Ins in a row: the first is alone → MP; the second pairs with the Out', () => {
  const d = one([p('2026-11-01 08:00', IN), p('2026-11-01 08:05', IN), p('2026-11-01 17:00', OUT)]);
  assert.equal(d.status, 'MP');
  assert.deepEqual(d.calc, ['1 Nov 08:05 AM → 05:00 PM = 8:55', '1 Nov 08:00 AM In → (another In follows, no Out)', '→ MP']);
});

test('case 7: an In with no Out → MP', () => {
  const d = one([p('2026-11-01 08:00', IN)]);
  assert.deepEqual([d.status, d.calc], ['MP', ['1 Nov 08:00 AM In → (no Out after it)', '→ MP']]);
});

test('case 8: an Out 17 hours after the In: MP on both dates', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const days = day([p('2026-11-01 08:00', IN), p('2026-11-02 01:00', OUT)], {dates});
  assert.deepEqual(days.map(d => d.status), ['MP', 'MP']);
  assert.match(days[0].calc[0], /Out 17:00 later, more than 16:00/);
  assert.match(days[1].calc[0], /2 Nov 01:00 AM Out → \(no In before it\)/);
});

test('exactly 16:00 is still a duty; one second more is not', () => {
  assert.equal(pairPunches([p('2026-11-01 08:00:00', IN), p('2026-11-02 00:00:00', OUT)]).duties.length, 1);
  assert.equal(pairPunches([p('2026-11-01 08:00:00', IN), p('2026-11-02 00:00:01', OUT)]).duties.length, 0);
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

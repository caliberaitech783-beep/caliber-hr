import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dayCredit, overallScore, rateMonth, ratingMonths} from './attendance-rating.mjs';

const day = (status, extra = {}) => ({date: '2026-11-01', status, tone: '', minutes: 0, final: '', ...extra});
const many = (n, make) => Array.from({length: n}, (_, i) => make(i));

test('months run from 1 Nov 2026 to today, the last one cut at today', () => {
  assert.deepEqual(ratingMonths('2026-11-01', '2027-01-15').map(m => [m.month, m.label, m.from, m.to, m.monthDays]), [
    ['2026-11', 'Nov 2026', '2026-11-01', '2026-11-30', 30], ['2026-12', 'Dec 2026', '2026-12-01', '2026-12-31', 31], ['2027-01', 'Jan 2027', '2027-01-01', '2027-01-15', 31]]);
  assert.deepEqual(ratingMonths('2026-11-01', '2026-10-31'), []);
  assert.equal(ratingMonths('2026-11-01', '2029-12-31').length, 24, 'only the newest 24 months');
});

test('what a day counts for: biometric, or the locked Final Report status', () => {
  assert.deepEqual(dayCredit(day('P', {tone: 'green'})), {kind: 'full', credit: 1, outage: false, lapse: false});
  assert.equal(dayCredit(day('P', {tone: 'orange'})).credit, 0.75);
  assert.equal(dayCredit(day('P', {tone: 'violet'})).credit, 1);
  assert.equal(dayCredit(day('HD')).credit, 0.5);
  assert.deepEqual(dayCredit(day('MP')), {kind: 'miss', credit: 0, outage: false, lapse: true});
  assert.equal(dayCredit(day('DO')).outage, true);
  // HR corrected a miss punch to P*: a full day, but the forgotten punch still costs punch marks.
  assert.deepEqual(dayCredit(day('MP', {final: 'P*'})), {kind: 'full', credit: 1, outage: false, lapse: true});
  assert.equal(dayCredit(day('P', {final: 'A'})).credit, 0, 'a locked A is absent whatever biometric showed');
  assert.equal(dayCredit(day('A', {final: 'OD'})).credit, 1);
  assert.equal(dayCredit(day('A', {final: 'WO'})).kind, 'off');
  assert.equal(dayCredit(day('P', {wrongKey: 'In'})).lapse, true);
});

test('Abhijeet-style month: 20 full, 3 hours short, 3 half days, 4 absent of 30 days, WH 9', () => {
  const days = [...many(20, () => day('P', {tone: 'green', minutes: 540})), ...many(3, () => day('P', {tone: 'orange', minutes: 420})),
    ...many(3, () => day('HD', {minutes: 300})), ...many(4, () => day('A'))];
  const m = rateMonth({days, wh: 9, monthDays: 30});
  assert.deepEqual([m.duties, m.full, m.short, m.half, m.absent, m.base, m.credit], [26, 20, 3, 3, 4, 26, 23.8]);
  // Attendance 60 × 23.75/26 = 54.8; hours 25 × (10800+1260+900)/(540 × 26) = 23.1; punch 15.
  assert.deepEqual(m.marks, {attendance: 54.8, hours: 23.1, punch: 15});
  assert.equal(m.score, 93);
  assert.equal(m.notFinal, 30);
});

test('26 full duties is full attendance; more does not go above 100', () => {
  const m = rateMonth({days: many(31, () => day('P', {tone: 'green', minutes: 600})), wh: 9, monthDays: 31});
  assert.equal(m.score, 100);
});

test('device outage days come out of the 26; miss punches cost 3 marks each', () => {
  const days = [...many(20, () => day('P', {tone: 'green', minutes: 540})), ...many(2, () => day('MP')), ...many(8, () => day('DO'))];
  const m = rateMonth({days, wh: 9, monthDays: 30});
  assert.equal(m.base, 19.1, '26 × 22/30');
  assert.deepEqual(m.marks, {attendance: 60, hours: 25, punch: 9});
  assert.equal(m.score, 94);
});

test('WH blank: the hours part is left out and the other 75 marks are scaled to 100', () => {
  const m = rateMonth({days: [...many(13, () => day('HM', {minutes: 500})), ...many(13, () => day('A'))], wh: null, monthDays: 26});
  assert.equal(m.marks.hours, null);
  assert.equal(m.score, 60, '(30 attendance + 15 punch) of 75');
});

test('a part month counts a share of the 26, and the overall rating weighs months by that share', () => {
  const part = rateMonth({days: many(1, () => day('P', {tone: 'green', minutes: 540})), wh: 9, monthDays: 31});
  assert.equal(part.base, 0.8);
  assert.equal(part.score, 100);
  assert.equal(overallScore([{score: 50, base: 26}, {score: 100, base: 0.8}]), 51);
  assert.equal(overallScore([{score: null, base: 0}]), null);
  assert.equal(rateMonth({days: many(5, () => day('DO')), wh: 9, monthDays: 30}).score, null, 'nothing to judge when the machine had no punch at all');
});

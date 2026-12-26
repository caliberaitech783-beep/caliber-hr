import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clock,hm,pairPunches,rateDays,rateMinutes,totals,exemptDay,EXCEPTION_NOTE,FIRST_LAST_FROM,FIRST_LAST_NOTE,singlePunchDay,SINGLE_PUNCH_NOTE,IN_ONLY_NOTE} from './dat-rules.mjs';

// Test cases of "Attendance from DAT: Final Rules" (28 Nov 2026), WH = 9 unless written otherwise.
// Rule 11 (owner, 5 Dec 2026) changes dates from 1 Nov 2026: a test of the rules before it uses October dates (oct).
const IN = '0', OUT = '1';
const p = (at, key) => ({at: at.length === 16 ? at + ':00' : at, key, machine: 'Machine 3'});
const day = (punches, {date = '2026-11-01', dates = [date], wh = 9, machineDays = new Set(dates)} = {}) => rateDays({punches, dates, wh, machineDays});
const one = (punches, options) => day(punches, options)[0];
/** The same punches one month earlier (October 2026), where the rules before Rule 11 still apply. */
const oct = punches => punches.map(x => ({...x, at: x.at.replace('2026-11-', '2026-10-')}));
const OCT = {date: '2026-10-01'};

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

test('case 3 and 4 (before 1 Nov 2026): 5:00 → P (orange, no half day), 4:00 → A with the hours shown', () => {
  assert.deepEqual(['status', 'minutes'].map(k => one(oct([p('2026-11-01 08:00', IN), p('2026-11-01 13:00', OUT)]), OCT)[k]), ['P', 300]);
  const a = one(oct([p('2026-11-01 08:00', IN), p('2026-11-01 12:00', OUT)]), OCT);
  assert.deepEqual([a.status, hm(a.minutes)], ['A', '4:00']);
  assert.equal(a.calc.at(-1), '= 4:00, WH 9 → A');
});

test('Rule 11 (owner, 5 Dec 2026): from 1 Nov 5:00 and 4:00 with an In and an Out are P (orange: hours short), never HD or A', () => {
  const hd = one([p('2026-11-01 08:00', IN), p('2026-11-01 13:00', OUT)]);
  assert.deepEqual([hd.status, hd.tone, hm(hd.minutes), hd.firstLast], ['P', 'orange', '5:00', undefined], 'P by Rule 4 already (no half day), Rule 11 not needed');
  const a = one([p('2026-11-01 08:00', IN), p('2026-11-01 12:00', OUT)]);
  assert.deepEqual([a.status, a.tone, hm(a.minutes)], ['P', 'orange', '4:00']);
  assert.equal(a.calc.at(-1), `= 4:00, WH 9 → P (orange: hours short; ${FIRST_LAST_NOTE})`);
  assert.equal(FIRST_LAST_FROM, '2026-11-01');
  assert.equal(one([p('2026-10-31 08:00', IN), p('2026-10-31 12:00', OUT)], {date: '2026-10-31'}).status, 'A', '31 Oct keeps the rule before');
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

test('multiple punches: first punch is In, punches in the first hour are duplicate Ins, and the last later punch is Out', () => {
  const d = one([p('2026-11-01 08:00', IN), p('2026-11-01 08:15', OUT), p('2026-11-01 08:30', IN),
    p('2026-11-01 09:05', OUT), p('2026-11-01 17:30', IN)]);
  assert.deepEqual([d.status, d.tone, d.marked, hm(d.minutes)], ['P', 'green', true, '9:30']);
  assert.deepEqual(d.duties, [{in: '2026-11-01 08:00:00', out: '2026-11-01 17:30:00', minutes: 570, inTime: '08:00 AM', outTime: '05:30 PM'}]);
  assert.equal(d.punches.length, 5, 'every original punch remains visible');
});

test('an Out is valid at exactly one hour; anything earlier leaves a miss punch', () => {
  const hour = [p('2026-11-01 08:00', IN), p('2026-11-01 09:00', OUT)];
  assert.deepEqual([one(oct(hour), OCT).status, hm(one(oct(hour), OCT).minutes)], ['A', '1:00']);
  assert.deepEqual([one(hour).status, one(hour).tone, hm(one(hour).minutes)], ['P', 'orange', '1:00'], 'Rule 11 from 1 Nov');
  const early = one([p('2026-11-01 08:00:00', IN), p('2026-11-01 08:59:59', OUT)]);
  assert.deepEqual([early.status, early.box], ['MP', ['08:00 AM In', 'No Out after 1 h +1']]);
});

test('an unknown machine key is never inferred as In or Out and safely separates punch runs', () => {
  const d = one([p('2026-11-01 08:00', '9'), p('2026-11-01 08:15', IN), p('2026-11-01 17:15', IN)]);
  assert.deepEqual([d.status, d.marked, hm(d.minutes)], ['P', true, '9:00']);
  assert.match(d.calc.join(' '), /key 9 is neither In nor Out/);
});

test('an In then several Outs: In → last Out; orange from the P limit for WH 12', () => {
  const punches = [p('2026-11-01 11:49', IN), p('2026-11-01 14:00', OUT), p('2026-11-01 14:40', OUT), p('2026-11-01 19:55', OUT)];
  for (const [wh, tone] of [[8, 'green'], [9, 'green'], [12, 'orange']]) {
    const d = one(punches, {wh});
    assert.deepEqual([d.status, d.tone, d.marked, hm(d.minutes)], ['P', tone, true, '8:06']);
  }
});

test('833 (owner, 29 Nov 2026): repeated keys after the first hour are rated; earlier punches stay MP', () => {
  const punches = [p('2026-11-01 13:09', IN), p('2026-11-01 19:11:10', OUT), p('2026-11-01 19:11:40', OUT)];
  const d = one(oct(punches), {...OCT, wh: 12});
  assert.deepEqual([d.status, d.marked, hm(d.minutes)], ['P', true, '6:02']);
  const nov = one(punches, {wh: 12});
  assert.deepEqual([nov.status, nov.tone, nov.marked, hm(nov.minutes)], ['P', 'orange', true, '6:02'], 'Rule 11 from 1 Nov');
  for (const [wh, limit] of [[8, 240], [9, 270], [12, 360]]) {
    const out = m => '2026-11-01 ' + String(8 + Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const list = m => [p('2026-11-01 08:00', IN), p('2026-11-01 08:01', IN), p(out(m), OUT)];
    const before = m => one(oct(list(m)), {...OCT, wh}), at = m => one(list(m), {wh});
    assert.deepEqual([before(limit).status, before(limit).tone, before(limit).marked], ['P', 'orange', true]);
    assert.deepEqual([before(limit - 1).status, before(limit - 1).marked], ['A', true]);
    assert.deepEqual([at(limit - 1).status, at(limit - 1).tone, at(limit - 1).marked], ['P', 'orange', true], 'Rule 11 from 1 Nov');
    assert.deepEqual([before(41).status, before(41).marked, at(41).status, at(41).marked], ['MP', undefined, 'MP', undefined]);
  }
  assert.equal(one([p('2026-11-01 11:49', IN), p('2026-11-01 12:30', OUT)]).status, 'MP', 'an Out inside the first hour is not accepted');
});

test('an unmatched punch with hours below the P limit stays MP before 1 Nov (Rule 5a); from 1 Nov it is first → last, P', () => {
  const punches = [p('2026-11-01 06:45', OUT), p('2026-11-01 08:00', IN), p('2026-11-01 12:00', OUT)];
  const d = one(oct(punches), OCT);
  assert.equal(d.status, 'MP');
  assert.deepEqual(d.box, ['4:00 h only', 'P from 4:30 h']);
  const nov = one(punches);
  assert.deepEqual([nov.status, nov.tone, nov.marked, nov.wrongKey, nov.firstLast, hm(nov.minutes)], ['P', 'orange', true, 'Out', true, '5:15']);
  assert.equal('box' in nov, false);
});

test('a complete duty plus an unmatched punch: P; a clean day is not marked', () => {
  const dates = ['2026-11-01'];
  const d = day([p('2026-11-01 06:55', OUT), p('2026-11-01 20:19', IN), p('2026-11-02 07:30', OUT)], {dates, wh: 12})[0];
  assert.deepEqual([d.status, d.tone, d.marked], ['P', 'green', true]);
  assert.ok(d.calc.includes('1 Nov 06:55 AM Out → (no In before it)'));
  assert.equal(one([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT)]).marked, undefined);
});

test('a night In whose Out next morning is missing stays MP and says so', () => {
  // December dates: in November 2026 this lone In is P by the single-punch hard rule (tested below).
  const dates = ['2026-12-01', '2026-12-02'];
  // A lone night In with no morning Out of its own date before it stays MP.
  const d = day([p('2026-12-01 20:10', IN), p('2026-12-02 20:19', IN)], {dates, wh: 12});
  assert.deepEqual(d.map(x => x.status), ['MP', 'MP']);
  assert.deepEqual(d[1].box, ['08:19 PM In', 'No Out after']);
  // Rule 13 (owner, 17 Dec 2026): with that date's morning Out before it, it is read as keys reversed, 06:55 AM → 08:19 PM, P.
  const reversed = day([p('2026-12-01 20:10', IN), p('2026-12-02 06:55', OUT), p('2026-12-02 20:19', IN)], {dates, wh: 12});
  assert.deepEqual(reversed.map(x => [x.status, Boolean(x.reversedKeys)]), [['P', false], ['P', true]]);
});

test('an In is never stretched past 16:00, and a forgotten Out does not swallow the next date duty', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const wrongKey = day([p('2026-11-01 08:00', IN), p('2026-11-01 18:00', IN), p('2026-11-02 08:00', IN), p('2026-11-02 18:00', OUT)], {dates});
  // Rule 5d (29 Nov 2026): 08:00 AM In, 06:00 PM In on 1 Nov is a wrong-key duty (10:00) → P marked; it was MP before.
  assert.deepEqual(wrongKey.map(x => [x.status, !!x.marked]), [['P', true], ['P', false]]);
  const shifts = day([p('2026-12-01 22:00', IN), p('2026-12-02 06:00', IN), p('2026-12-02 14:00', OUT)], {dates: ['2026-12-01', '2026-12-02'], wh: 8});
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
  const d = one([p('2026-12-01 08:00', IN)], {date: '2026-12-01'});
  assert.deepEqual([d.status, d.calc], ['MP', ['1 Dec 08:00 AM In → (no Out after it)', '→ MP']]);
});

test('an unmatched OUT is P up to 30 Nov 2026 (owner, 3 Dec 2026) and MP from 1 Dec 2026 (14 Dec 2026); an unmatched IN stays MP outside November 2026', () => {
  for (const date of ['2026-12-01', '2027-01-01']) {
    const out = one([p(`${date} 18:46`, OUT)], {date});
    assert.deepEqual([out.status, out.onePunch, out.box], ['MP', 'Out', ['06:46 PM Out', 'No In before']]);
    assert.equal(one([p(`${date} 18:46`, OUT), p(`${date} 19:06`, OUT)], {date}).status, 'MP', 'several Outs less than 1:00 apart');
  }
  for (const date of ['2026-10-13', '2026-11-13', '2026-11-30']) {
    const out = one([p(`${date} 18:46`, OUT)], {date});
    assert.deepEqual([out.status, out.tone, out.marked], ['P', 'green', true]);
    assert.equal(out.calc.at(-1), 'Unmatched OUT punch counts as present at every site → P');
    assert.equal(out.singlePunch, date >= '2026-11-01' ? true : undefined, 'a single OUT of November also carries the hard rule');
    assert.equal(one([p(`${date} 08:00`, IN)], {date}).status, date >= '2026-11-01' ? 'P' : 'MP');
  }
});

test('hard rule, owner 5 Dec 2026: a single punch on a date of November 2026 is P, whatever its time', () => {
  for (const [date, time] of [['2026-11-01', '00:05'], ['2026-11-13', '08:00'], ['2026-11-30', '23:55']]) {
    const d = one([p(`${date} ${time}`, IN)], {date});
    assert.deepEqual([d.status, d.tone, d.marked, d.singlePunch, d.minutes], ['P', 'green', true, true, 0]);
    assert.equal(d.calc.at(-1), SINGLE_PUNCH_NOTE);
    assert.equal(d.punches.length, 1, 'the original punch stays on the day');
    assert.equal('box' in d, false);
  }
  // Outside the rule's dates nothing changes.
  for (const date of ['2026-10-31', '2026-12-01']) assert.equal(one([p(`${date} 08:00`, IN)], {date}).status, 'MP');
  // The same press recorded again within 5 minutes is one punch; punches further apart are not a single punch.
  assert.equal(one([p('2026-11-05 07:24:10', IN), p('2026-11-05 07:24:40', IN)], {date: '2026-11-05'}).status, 'P');
  assert.equal(one([p('2026-11-05 08:00', IN), p('2026-11-05 08:40', OUT)], {date: '2026-11-05'}).status, 'MP', 'an In and an Out 40 minutes apart: neither one press nor a duty');
  // A punch with a key that is neither In nor Out is still one punch.
  assert.equal(one([p('2026-11-05 08:00', '9')], {date: '2026-11-05'}).status, 'P');
  // The Out that closes the night duty of the day before is not a punch of its own date: that date stays A.
  const night = day([p('2026-11-05 20:00', IN), p('2026-11-06 08:00', OUT)], {dates: ['2026-11-05', '2026-11-06'], wh: 12});
  assert.deepEqual(night.map(x => [x.status, x.singlePunch]), [['P', undefined], ['A', undefined]]);
  // A night In with its Out missing, after the Out of the night before: one punch without a duty → P.
  const lone = day([p('2026-11-05 20:10', IN), p('2026-11-06 06:55', OUT), p('2026-11-06 20:19', IN)], {dates: ['2026-11-05', '2026-11-06'], wh: 12});
  assert.deepEqual(lone.map(x => x.status), ['P', 'P']);
  assert.equal(lone[1].singlePunch, true);
  // A date with a duty keeps its own rating, never the single-punch rule: before 1 Nov short hours with an extra punch
  // stay MP and the old half-day band is P orange (no half day, owner 3 Dec 2026); from 1 Nov both are P (orange).
  assert.equal(one([p('2026-10-05 06:45', OUT), p('2026-10-05 08:00', IN), p('2026-10-05 12:00', OUT)], {date: '2026-10-05'}).status, 'MP');
  assert.equal(one([p('2026-10-05 08:00', IN), p('2026-10-05 13:00', OUT)], {date: '2026-10-05'}).status, 'P');
  for (const d of [one([p('2026-11-05 06:45', OUT), p('2026-11-05 08:00', IN), p('2026-11-05 12:00', OUT)], {date: '2026-11-05'}),
    one([p('2026-11-05 08:00', IN), p('2026-11-05 13:00', OUT)], {date: '2026-11-05'})])
    assert.deepEqual([d.status, d.tone, d.singlePunch], ['P', 'orange', undefined]);
  // No punch at all stays A.
  assert.equal(one([], {date: '2026-11-05'}).status, 'A');
  assert.equal(singlePunchDay('2026-11-30', [{at: '2026-11-30 09:00:00'}]), true);
  assert.equal(singlePunchDay('2026-12-01', [{at: '2026-12-01 09:00:00'}]), false);
  assert.equal(singlePunchDay('2026-11-30', []), false);
});

test('the locked single-punch days of November 2026 are changed to P once', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  const start = schema.indexOf("name='final-single-punch-present-nov-2026'");
  assert.ok(start > 0, 'the one-time schema mark is present');
  const migration = schema.slice(start, schema.indexOf('END $$;', start) + 7);
  assert.match(migration, /UPDATE hr_dat_final f SET status='P'/);
  assert.match(migration, /f\.day BETWEEN DATE '2026-11-01' AND DATE '2026-11-30'/);
  assert.match(migration, /f\.status IN \('A','MP'\) AND f\.bio_status='MP'/);
  assert.match(migration, /max\(p\.punched_at\)-min\(p\.punched_at\)<=interval '5 minutes'/);
  assert.match(migration, /m\.site_id=f\.site_id/);
  assert.match(migration, /Single punch counted present/);
  assert.doesNotMatch(migration, /site_id\s*=\s*['"][0-9a-f-]+/i, 'no site is singled out');
});

test('already locked unmatched OUT rows are changed to P once for every site', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  const start = schema.indexOf("name='final-unmatched-out-present'");
  assert.ok(start > 0, 'the one-time schema mark is present');
  const migration = schema.slice(start, schema.indexOf('END $$;', start) + 7);
  assert.match(migration, /UPDATE hr_dat_final f SET status='P'/);
  assert.match(migration, /f\.status IN \('A','MP'\) AND f\.bio_status='MP'/);
  assert.match(migration, /m\.site_id=f\.site_id/);
  assert.match(migration, /p\.biometric_id=f\.person_key/);
  assert.match(migration, /p\.punch_type IN \('1','5'\)/);
  assert.match(migration, /NOT EXISTS[\s\S]*p\.punch_type IN \('0','4'\)/);
  assert.doesNotMatch(migration, /site_id\s*=\s*['"][0-9a-f-]+/i, 'no site is singled out');
});

test('the v2 locked OUT-only backfill repairs stale biometric statuses at every site', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  const start = schema.indexOf("name='final-unmatched-out-present-v2'");
  assert.ok(start > 0, 'the second one-time schema mark is present');
  const migration = schema.slice(start, schema.indexOf('END $$;', start) + 7);
  assert.match(migration, /UPDATE hr_dat_final f SET status='P'/);
  assert.match(migration, /f\.status IN \('A','MP'\) AND EXISTS/);
  assert.doesNotMatch(migration, /bio_status='MP'/, 'raw OUT-only evidence is sufficient even when old bio_status is stale or blank');
  assert.match(migration, /m\.site_id=f\.site_id/);
  assert.match(migration, /p\.biometric_id=f\.person_key/);
  assert.match(migration, /p\.punch_type IN \('1','5'\)/);
  assert.match(migration, /NOT EXISTS[\s\S]*p\.punch_type IN \('0','4'\)/);
  assert.doesNotMatch(migration, /site_id\s*=\s*['"][0-9a-f-]+/i, 'no site is singled out');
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
  // The In left alone on 1 Nov 2026 is P by the single-punch hard rule; the same punches in December stay MP.
  assert.deepEqual(late.map(d => d.status), ['P', 'P']);
  const dec = day([p('2026-12-01 07:13:00', IN), p('2026-12-02 07:13:01', OUT)], {dates: ['2026-12-01', '2026-12-02'], wh: 12});
  assert.deepEqual(dec.map(d => [d.status, d.onePunch]), [['MP', 'In'], ['MP', 'Out']]);
  assert.equal(late[0].calc[0], '1 Nov 07:13 AM In → (no Out within 24 hours: the next Out is 2 Nov 07:13 AM, 24 h 0 min later, too late to be the same duty)');
  assert.deepEqual(dec[0].box, ['07:13 AM In', 'No Out in 24 h']);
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

test('Rule 3 (before 1 Nov 2026): two duties of one date are added (lunch out)', () => {
  const d = one(oct([p('2026-11-01 09:00', IN), p('2026-11-01 13:00', OUT), p('2026-11-01 14:00', IN), p('2026-11-01 18:00', OUT)]), OCT);
  assert.deepEqual([d.status, d.tone, hm(d.minutes)], ['P', 'green', '8:00']);
  assert.equal(d.calc[2], 'Total = 4:00 + 4:00 = 8:00');
});

test('Rule 11: from 1 Nov the time out between is not cut: 09:00 → 18:00 = 9:00, one duty', () => {
  const d = one([p('2026-11-01 09:00', IN), p('2026-11-01 13:00', OUT), p('2026-11-01 14:00', IN), p('2026-11-01 18:00', OUT)]);
  assert.deepEqual([d.status, d.tone, d.marked, d.firstLast, hm(d.minutes)], ['P', 'green', true, true, '9:00']);
  assert.deepEqual(d.duties, [{in: '2026-11-01 09:00:00', out: '2026-11-01 18:00:00', minutes: 540, inTime: '09:00 AM', outTime: '06:00 PM'}]);
  assert.deepEqual(d.calc, ['1 Nov 09:00 AM → 06:00 PM = 9:00 (first punch → last punch of the day)',
    '1 Nov 01:00 PM Out → (in between: out and back, not cut)', '1 Nov 02:00 PM In → (in between: out and back, not cut)', '= 9:00, WH 9 → P']);
});

test('Rule 11, the owner\'s Excel (5 Dec 2026): Shyam 10 AM → 8 PM and Munna 10 AM → 9 PM, first In → last Out', () => {
  const shyam = one([p('2026-11-01 10:00', IN), p('2026-11-01 13:00', OUT), p('2026-11-01 15:00', IN), p('2026-11-01 20:00', OUT)]);
  assert.deepEqual([shyam.status, shyam.tone, hm(shyam.minutes), shyam.duties[0].inTime, shyam.duties[0].outTime], ['P', 'green', '10:00', '10:00 AM', '08:00 PM']);
  const munna = one(['10:00', '13:00', '15:00', '17:00', '18:00', '21:00'].map((t, n) => p('2026-11-01 ' + t, n % 2 ? OUT : IN)), {wh: 12});
  assert.deepEqual([munna.status, munna.tone, hm(munna.minutes), munna.duties.length], ['P', 'green', '11:00', 1]);
  // The same punches before 1 Nov: the pieces were added (8:00 and 8:00).
  assert.equal(hm(one(oct([p('2026-11-01 10:00', IN), p('2026-11-01 13:00', OUT), p('2026-11-01 15:00', IN), p('2026-11-01 20:00', OUT)]), OCT).minutes), '8:00');
});

test('Rule 11, live sites: arrival pressed as Out (07:30 Out, 01:40 PM In, 07:20 PM Out) is 07:30 AM → 07:20 PM, P', () => {
  const punches = [p('2026-11-02 07:30', OUT), p('2026-11-02 13:40', IN), p('2026-11-02 19:20', OUT)];
  const d = one(punches, {date: '2026-11-02', wh: 12});
  assert.deepEqual([d.status, d.tone, d.marked, d.wrongKey, hm(d.minutes)], ['P', 'green', true, 'Out', '11:50']);
  assert.deepEqual([d.duties[0].inTime, d.duties[0].outTime], ['07:30 AM', '07:20 PM']);
  assert.equal(one(oct(punches), {date: '2026-10-02', wh: 12}).status, 'MP', 'before 1 Nov: only 01:40 PM → 07:20 PM counted, MP');
  // Break keys (2, 3) are neither In nor Out: they are shown and do not change the first In → last Out.
  const breaks = one([p('2026-11-01 10:00', IN), p('2026-11-01 13:00', '2'), p('2026-11-01 15:00', '3'), p('2026-11-01 20:00', OUT)]);
  assert.deepEqual([breaks.status, hm(breaks.minutes)], ['P', '10:00']);
});

test('Rule 11 keeps night shifts, WH blank and punches less than 1:00 apart as before; a single punch is left to its own rule', () => {
  const dates = ['2026-11-01', '2026-11-02', '2026-11-03'];
  const nights = day([p('2026-11-01 20:00', IN), p('2026-11-02 08:00', OUT), p('2026-11-02 20:00', IN), p('2026-11-03 08:00', OUT)], {dates, wh: 12});
  assert.deepEqual(nights.map(d => [d.status, hm(d.minutes), d.duties[0]?.inTime || '']), [['P', '12:00', '08:00 PM'], ['P', '12:00', '08:00 PM'], ['A', '0:00', '']],
    'the 08:00 AM Out of 2 Nov stays with the night of 1 Nov; 2 Nov is not made 08:00 AM → 08:00 PM');
  assert.equal(one([p('2026-11-01 08:00', OUT), p('2026-11-01 13:00', IN), p('2026-11-01 17:00', OUT)], {wh: null}).status, 'HM');
  // A single punch is not a Rule 11 duty: in November 2026 it is P by the single-punch hard rule; in December it is MP.
  const lone = one([p('2026-11-01 08:00', IN)]);
  assert.deepEqual([lone.status, lone.singlePunch, lone.firstLast], ['P', true, undefined]);
  assert.equal(one([p('2026-12-01 08:00', IN)], {date: '2026-12-01'}).status, 'MP');
  assert.equal(one([p('2026-11-01 08:00', OUT), p('2026-11-01 08:40', IN)]).status, 'MP', '40 minutes apart: neither one press nor a duty');
  assert.deepEqual(one([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT)]).calc, ['1 Nov 08:00 AM → 05:00 PM = 9:00', '= 9:00, WH 9 → P'], 'a plain In → Out reads as before');
  const pair = pairPunches([p('2026-11-01 07:30', OUT), p('2026-11-01 13:40', IN), p('2026-11-01 19:20', OUT)]);
  assert.deepEqual([pair.duties.length, pair.duties[0].firstLast, pair.duties[0].in.at, pair.duties[0].out.at, pair.alone.length],
    [1, true, '2026-11-01 07:30:00', '2026-11-01 19:20:00', 0]);
});

test('Rule 4 tables for WH 8, 9 and 12 (no HD), and no orange band at WH 2 or less', () => {
  const at = (wh, h, m) => { const r = rateMinutes(h * 60 + m, wh); return r.status + (r.tone === 'orange' ? '*' : ''); };
  assert.deepEqual([at(8, 7, 0), at(8, 6, 59), at(8, 5, 0), at(8, 4, 59), at(8, 4, 0), at(8, 3, 59)], ['P', 'P*', 'P*', 'P*', 'P*', 'A']);
  assert.deepEqual([at(9, 8, 0), at(9, 7, 59), at(9, 5, 30), at(9, 5, 29), at(9, 4, 30), at(9, 4, 29)], ['P', 'P*', 'P*', 'P*', 'P*', 'A']);
  assert.deepEqual([at(12, 11, 0), at(12, 10, 59), at(12, 7, 0), at(12, 6, 59), at(12, 6, 0), at(12, 5, 59)], ['P', 'P*', 'P*', 'P*', 'P*', 'A']);
  for (let m = 0; m <= 300; m++) { assert.notEqual(rateMinutes(m, 2).tone, 'orange'); for (const wh of [4, 8, 9, 12]) assert.notEqual(rateMinutes(m * 3, wh).status, 'HD'); }
});

test('Rule 10: AM/PM is always shown', () => {
  assert.deepEqual(['08:02', '12:30', '17:05', '20:01', '00:15'].map(t => clock(`2026-11-01 ${t}:00`)), ['08:02 AM', '12:30 PM', '05:05 PM', '08:01 PM', '12:15 AM']);
});

test('totals count orange P apart and add the minutes', () => {
  const days = day([p('2026-11-01 08:00', IN), p('2026-11-01 17:00', OUT), p('2026-11-02 08:00', IN), p('2026-11-02 14:00', OUT), p('2026-11-03 08:00', IN)],
    {dates: ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], machineDays: new Set(['2026-11-01', '2026-11-02', '2026-11-03'])});
  // 3 Nov 2026 is a single punch: P by the hard rule of 5 Dec 2026 (it was MP).
  assert.deepEqual(totals(days), {P: 2, POrange: 1, HD: 0, A: 0, MP: 0, DO: 1, HM: 0, minutes: 900});
});

test('Biometric Exception Master: a listed day is P whatever the punches say, and keeps its punches and calculation', () => {
  const [absent] = rateDays({punches: [], dates: ['2026-11-01'], wh: 9, machineDays: new Set(['2026-11-01'])});
  const [outage] = rateDays({punches: [], dates: ['2026-11-01'], wh: 9, machineDays: new Set()});
  const [miss] = rateDays({punches: [{at: '2026-12-01 09:00:00', key: '0'}], dates: ['2026-12-01'], wh: 9, machineDays: new Set(['2026-12-01'])});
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

test('Rule 5d (owner, 29 Nov 2026): wrong key Out → Out or In → In is a duty when it reaches the P limit; P and marked', () => {
  // 18782: 06:45 AM Out, 06:36 PM Out = 11:51 (WH 12) → P orange; 18585: 08:13 AM Out, 07:32 PM Out = 11:19.
  const a = one([p('2026-11-01 06:45', OUT), p('2026-11-01 18:36', OUT)], {wh: 12});
  assert.deepEqual([a.status, a.tone, a.marked, a.wrongKey, hm(a.minutes)], ['P', 'green', true, 'Out', '11:51']);
  assert.equal('wrongKey' in exemptDay(a), false);
  assert.equal(one([p('2026-11-01 08:00', IN), p('2026-11-01 08:05', IN), p('2026-11-01 17:00', OUT)]).wrongKey, undefined, 'an extra press is not a wrong key');
  assert.deepEqual(a.calc, ['1 Nov 06:45 AM → 06:36 PM = 11:51 (wrong key: Out → Out, first punch taken as In)', '= 11:51, WH 12 → P']);
  const b = one([p('2026-11-01 08:13', OUT), p('2026-11-01 19:32', OUT)], {wh: 12});
  assert.deepEqual([b.status, b.tone, b.marked, hm(b.minutes)], ['P', 'green', true, '11:19']);
  const c = one([p('2026-11-01 08:00', IN), p('2026-11-01 15:30', IN)], {wh: 9});
  assert.deepEqual([c.status, c.tone, c.marked], ['P', 'orange', true]);
  assert.match(c.calc[0], /wrong key: In → In/);
});

test('same-key AM → PM punches are P only when they meet Working Hours; same-period and short spans stay MP (owner, 15 Dec 2026)', () => {
  const out = one([p('2026-12-04 09:00', OUT), p('2026-12-04 17:31', OUT)], {date: '2026-12-04', wh: 9});
  assert.deepEqual([out.status, out.tone, out.marked, out.wrongKey, hm(out.minutes)], ['P', 'green', true, 'Out', '8:31']);
  assert.match(out.calc[0], /wrong key: Out → Out/);
  const inside = one([p('2026-12-04 08:00', IN), p('2026-12-04 15:30', IN)], {date: '2026-12-04', wh: 9});
  assert.deepEqual([inside.status, inside.tone, inside.wrongKey, hm(inside.minutes)], ['P', 'orange', 'In', '7:30']);
  // 4:29 is below the P limit of WH 9 (WH ÷ 2 = 4:30; no half day since 3 Dec 2026).
  const short = one([p('2026-12-04 09:00', OUT), p('2026-12-04 13:29', OUT)], {date: '2026-12-04', wh: 9});
  assert.deepEqual([short.status, short.onePunch || '', hm(short.minutes)], ['MP', '', '4:29']);
  const half = one([p('2026-12-04 09:00', OUT), p('2026-12-04 13:30', OUT)], {date: '2026-12-04', wh: 9});
  assert.deepEqual([half.status, half.tone, hm(half.minutes)], ['P', 'orange', '4:30'], 'WH ÷ 2 is P (orange), the half day band removed');
  assert.match(short.calc.at(-1), /same-key AM → PM below the P limit → MP/);
  assert.equal(one([p('2026-12-04 13:00', OUT), p('2026-12-04 20:00', OUT)], {date: '2026-12-04', wh: 9}).status, 'MP');
  assert.equal(one([p('2026-12-04 06:00', IN), p('2026-12-04 11:30', IN)], {date: '2026-12-04', wh: 9}).status, 'MP');
});

test('same-day AM → PM same-key punches take priority over a previous-night punch (live cases CMLL21238 and CMLL22472)', () => {
  const dates = ['2026-12-03', '2026-12-04'];
  const anurag = day([p('2026-12-03 20:00', IN), p('2026-12-04 09:00', OUT), p('2026-12-04 17:31', OUT)], {dates, wh: 9});
  assert.deepEqual(anurag.map(d => [d.status, d.onePunch || '', hm(d.minutes)]), [['MP', 'In', '0:00'], ['P', '', '8:31']]);
  assert.match(anurag[1].calc[0], /09:00 AM → 05:31 PM/);
  const ayush = day([p('2026-12-03 20:00', IN), p('2026-12-04 07:02', OUT), p('2026-12-04 18:55', OUT)], {dates, wh: 12});
  assert.deepEqual(ayush.map(d => [d.status, d.onePunch || '', hm(d.minutes)]), [['MP', 'In', '0:00'], ['P', '', '11:53']]);
  const genuineNight = day([p('2026-12-03 20:00', IN), p('2026-12-04 08:00', OUT)], {dates, wh: 12});
  assert.deepEqual(genuineNight.map(d => [d.status, hm(d.minutes)]), [['P', '12:00'], ['A', '0:00']], 'a normal night shift is unchanged');
});

test('a night worker who presses one wrong key keeps every night: the AM → PM rule does not take last night\'s Out (Dhoptala, 15 Dec 2026)', () => {
  const dates = ['2026-12-04', '2026-12-05', '2026-12-06'];
  const nights = middle => [p('2026-12-04 19:30', IN), p('2026-12-05 07:27', OUT), p('2026-12-05 19:37', IN), ...middle, p('2026-12-07 07:30', OUT)];
  const seen = list => day(list, {dates, wh: 12}).map(d => [d.status, d.onePunch || '', hm(d.minutes)]);
  const all = [['P', '', '11:57'], ['P', '', '11:53'], ['P', '', '11:55']];
  assert.deepEqual(seen(nights([p('2026-12-06 07:30', OUT), p('2026-12-06 19:35', OUT)])), all, 'evening Out pressed for In');
  // nightKept marks the two nights the exception kept (for Final Report › Refresh on locked days); the first night never needed it.
  assert.deepEqual(day(nights([p('2026-12-06 07:30', OUT), p('2026-12-06 19:35', OUT)]), {dates, wh: 12}).map(d => Boolean(d.nightKept)), [false, true, true]);
  assert.deepEqual(day(nights([p('2026-12-06 07:30', OUT), p('2026-12-06 19:35', IN)]), {dates, wh: 12}).map(d => Boolean(d.nightKept)), [false, false, false]);
  assert.deepEqual(seen(nights([p('2026-12-06 07:30', IN), p('2026-12-06 19:35', IN)])), all, 'morning In pressed for Out');
  // A night whose Out is really missing: from 17 Dec 2026 (Rule 13, owner agreed) the date is P as keys reversed,
  // its morning Out → evening In; before, it was a single punch for HR.
  assert.deepEqual(seen(nights([p('2026-12-06 19:35', IN)]))[1], ['P', '', '12:10']);
  // A day worker whose keys are both Out keeps the day pair (no In the evening before).
  const dayWorker = day([p('2026-12-04 09:00', IN), p('2026-12-04 17:30', OUT), p('2026-12-05 09:00', OUT), p('2026-12-05 17:31', OUT),
    p('2026-12-06 09:00', IN), p('2026-12-06 17:30', OUT)], {dates, wh: 9});
  assert.deepEqual(dayWorker.map(d => d.status), ['P', 'P', 'P']);
});

test('Rule 5d time fallback: under one hour and one punch stay MP; longer repeated keys are rated normally', () => {
  assert.equal(one([p('2026-12-01 07:24:10', IN), p('2026-12-01 07:24:40', IN)], {wh: 12, date: '2026-12-01'}).status, 'MP');
  assert.equal(one([p('2026-12-01 19:17', IN)], {wh: 12, date: '2026-12-01'}).status, 'MP');
  assert.equal(one(oct([p('2026-11-01 08:00', OUT), p('2026-11-01 14:59', OUT)]), {...OCT, wh: 12}).status, 'P', '6:59 is a full day: half day removed');
  assert.equal(one([p('2026-11-01 08:00', OUT), p('2026-11-01 14:59', OUT)], {wh: 12}).status, 'P', 'Rule 11 from 1 Nov');
  assert.equal(one([p('2026-11-01 08:00', OUT), p('2026-11-01 15:00', OUT)], {wh: 12}).status, 'P', 'exactly 7:00');
  const dates = ['2026-11-01', '2026-11-02'];
  assert.deepEqual([day([p('2026-11-01 06:00', OUT), p('2026-11-01 22:01', OUT)], {dates, wh: 12})[0].status,
    day([p('2026-11-01 06:00', OUT), p('2026-11-01 22:01', OUT)], {dates, wh: 12})[0].tone], ['P', 'violet'], '16:01');
  assert.equal(one([p('2026-11-01 06:45', OUT), p('2026-11-01 18:36', OUT)], {wh: null}).status, 'HM');
});

test('Rule 5d: three repeated-key punches use the first and last; a normal duty is never taken apart', () => {
  const repeated = one([p('2026-11-01 06:00', OUT), p('2026-11-01 12:00', OUT), p('2026-11-01 18:00', OUT)], {wh: 12});
  assert.deepEqual([repeated.status, repeated.marked, hm(repeated.minutes)], ['P', true, '12:00']);
  // The night In of 31 Oct closes with the 06:45 AM Out; the 06:36 PM Out is then alone on 1 Nov → P by the owner's rule.
  const dates = ['2026-10-31', '2026-11-01'];
  const [night, next] = day([p('2026-10-31 19:00', IN), p('2026-11-01 06:45', OUT), p('2026-11-01 18:36', OUT)], {dates, wh: 12});
  assert.deepEqual([night.status, hm(night.minutes)], ['P', '11:45']);
  assert.equal(next.status, 'P');
});

test('Rule 5d night shift: 07:00 PM In → next day 07:05 AM In is a duty of the first date', () => {
  const dates = ['2026-11-01', '2026-11-02'];
  const [first, second] = day([p('2026-11-01 19:00', IN), p('2026-11-02 07:05', IN)], {dates, wh: 12});
  assert.deepEqual([first.status, first.marked, hm(first.minutes)], ['P', true, '12:05']);
  assert.equal(first.calc[0], '1 Nov 07:00 PM → 2 Nov 07:05 AM = 12:05 (wrong key: In → In, first punch taken as In)');
  assert.equal(second.status, 'A', 'the second punch is used: nothing alone on 2 Nov');
  const out = day([p('2026-11-01 19:10', OUT), p('2026-11-02 07:00', OUT)], {dates, wh: 12})[0];
  assert.deepEqual([out.status, hm(out.minutes)], ['P', '11:50']);
});

test('hard rule, owner 5 Dec 2026 (Ram, 14 Nov): two In punches never get less than one; each November date is judged by its own punches', () => {
  // Only In punches with no duty, more than 5 minutes and less than 1:00 apart: P, not MP.
  const close = one([p('2026-11-05 08:00', IN), p('2026-11-05 08:40', IN)], {date: '2026-11-05'});
  assert.deepEqual([close.status, close.tone, close.marked, close.singlePunch, close.inOnly], ['P', 'green', true, true, true]);
  assert.equal(close.calc.at(-1), IN_ONLY_NOTE);
  assert.equal(close.punches.length, 2, 'both punches stay on the day');
  // Outside November 2026 the same punches stay MP.
  for (const date of ['2026-10-05', '2026-12-05']) assert.equal(one([p(`${date} 08:00`, IN), p(`${date} 08:40`, IN)], {date}).status, 'MP');
  // Ram: In 05:48:20 and In 18:38:25 on the 14th alone → 12:50, P.
  const ram = [p('2026-11-14 05:48:20', IN), p('2026-11-14 18:38:25', IN)];
  const alone = one(ram, {date: '2026-11-14', wh: 12});
  assert.deepEqual([alone.status, hm(alone.minutes)], ['P', '12:50']);
  // With the In of the evening before (first → last 23:58): no long duty of the 13th uses up the 14th any more.
  const dates = ['2026-11-13', '2026-11-14'];
  const chain = day([p('2026-11-13 18:40:00', IN), ...ram], {dates, wh: 12});
  assert.deepEqual(chain.map(x => [x.status, hm(x.minutes)]), [['P', '0:00'], ['P', '12:50']]);
  assert.equal(chain[0].singlePunch, true);
  // From December, the second date's qualifying AM → PM In → In pair takes priority; the previous evening In stays MP.
  const dec = day([p('2026-12-13 18:40:00', IN), p('2026-12-14 05:48:20', IN), p('2026-12-14 18:38:25', IN)], {dates: ['2026-12-13', '2026-12-14'], wh: 12});
  assert.deepEqual(dec.map(x => [x.status, x.tone]), [['MP', ''], ['P', 'green']]);
  // A night duty of 16:00 or less with the In key at both ends stays one duty of its first date (tested above too).
  const night = day([p('2026-11-13 19:00', IN), p('2026-11-14 07:05', IN)], {dates, wh: 12});
  assert.deepEqual(night.map(x => x.status), ['P', 'A']);
  // A proper In → Out night duty still keeps its closing Out: the next date stays A.
  const proper = day([p('2026-11-13 20:00', IN), p('2026-11-14 08:00', OUT)], {dates, wh: 12});
  assert.deepEqual(proper.map(x => x.status), ['P', 'A']);
});

test('one punch only is told apart from multiple punches, for the pink colour (owner, 14 Dec 2026)', () => {
  const dates = ['2026-12-05'], of = (...list) => day(list.map(([at, key]) => p('2026-12-05 ' + at, key)), {dates, wh: 12})[0];
  const seen = d => [d.status, d.onePunch || ''];
  assert.deepEqual(seen(of(['07:31', IN])), ['MP', 'In'], 'only In');
  assert.deepEqual(seen(of(['07:31', IN], ['07:33', IN])), ['MP', 'In'], 'the same press again within 5 minutes is one punch');
  assert.deepEqual(seen(of(['07:31', IN], ['07:51', IN])), ['MP', ''], 'two Ins 20 minutes apart: multiple');
  assert.deepEqual(seen(of(['08:04', OUT], ['08:10', IN])), ['MP', ''], 'Out and In without a pair: multiple');
  assert.deepEqual(seen(of(['08:04', OUT])), ['MP', 'Out'], 'only Out');
  assert.deepEqual(seen(of(['07:30', IN], ['19:30', OUT])), ['P', ''], 'a duty has none');
  assert.deepEqual(seen(of()), ['A', ''], 'no punch is absent');
  assert.equal(exemptDay(of(['07:31', IN])).onePunch, undefined, 'a day of the Exception Master is a plain P');
});

test('roster change day: night shift, then day shift In by 01:00 PM, light purple (owner, 15 Dec 2026)', () => {
  const dates = ['2026-12-14', '2026-12-15', '2026-12-16'], at = (date, time, key) => p(`${date} ${time}`, key);
  const night = [at('2026-12-14', '20:00', IN), at('2026-12-15', '08:00', OUT)];
  const seen = days => days.map(x => [x.status, x.tone, Boolean(x.rosterChange)]);
  // 4 h concession: In at 01:00 PM, Out at 08:00 PM is the day shift of the roster change day.
  const late = day([...night, at('2026-12-15', '13:00', IN), at('2026-12-15', '20:00', OUT), at('2026-12-16', '08:00', IN), at('2026-12-16', '20:00', OUT)], {dates, wh: 12});
  assert.deepEqual(seen(late), [['P', 'green', false], ['P', 'roster', true], ['P', 'green', false]]);
  assert.match(late[1].calc.at(-1), /^Roster change: night duty ended 15 Dec 08:00 AM, day shift In 01:00 PM, by 01:00 PM \(4 h concession\) → P$/);
  assert.deepEqual(totals(late).P, 3, 'counted as P, not P short');
  // Out at 8, In again at once: the same day is a roster change day too.
  assert.deepEqual(seen(day([...night, at('2026-12-15', '08:05', IN), at('2026-12-15', '20:00', OUT)], {dates: dates.slice(0, 2), wh: 12})), [['P', 'green', false], ['P', 'roster', true]]);
  // After 01:00 PM there is no concession: orange P as before, with a note.
  const after = day([...night, at('2026-12-15', '14:30', IN), at('2026-12-15', '20:00', OUT)], {dates: dates.slice(0, 2), wh: 12});
  assert.deepEqual(seen(after), [['P', 'green', false], ['P', 'orange', false]]);
  assert.ok(after[1].calc.some(line => /is after 01:00 PM: no concession/.test(line)));
  // Not a roster change: night after night, or day after day.
  assert.deepEqual(seen(day([...night, at('2026-12-15', '20:00', IN), at('2026-12-16', '08:00', OUT)], {dates, wh: 12})).map(x => x[1]), ['green', 'green', '']);
  assert.deepEqual(seen(day([at('2026-12-14', '08:00', IN), at('2026-12-14', '20:00', OUT), at('2026-12-15', '13:00', IN), at('2026-12-15', '20:00', OUT)], {dates: dates.slice(0, 2), wh: 12})).map(x => x[1]), ['green', 'orange']);
  // Dates before 1 Nov 2026 keep the rules before.
  const october = day([at('2026-10-14', '20:00', IN), at('2026-10-15', '08:00', OUT), at('2026-10-15', '13:00', IN), at('2026-10-15', '20:00', OUT)], {dates: ['2026-10-14', '2026-10-15'], wh: 12});
  assert.deepEqual(seen(october), [['P', 'green', false], ['P', 'orange', false]]);
});

test('roster change day with a wrong key keeps the night and the day (owner, 15 Dec 2026: "galat key wale din bhi theek karo")', () => {
  const dates = ['2026-12-14', '2026-12-15'], at = (date, time, key) => p(`${date} ${time}`, key);
  const seen = days => days.map(x => [x.status, x.tone, Boolean(x.rosterChange)]);
  const changeover = (morning, dayIn, evening, more = {}) => day([at('2026-12-14', '20:00', IN), at('2026-12-15', '08:00', morning),
    at('2026-12-15', more.dayIn || '13:00', dayIn), at('2026-12-15', '20:00', evening), ...(more.next || [])], {dates: more.dates || dates, wh: 12});
  // Each key of the changeover pressed wrong: the night stays P (not MP), the day is the roster change day.
  for (const keys of [[OUT, OUT, OUT], [IN, IN, OUT], [OUT, IN, IN], [IN, OUT, IN]]) {
    assert.deepEqual(seen(changeover(...keys)), [['P', 'green', false], ['P', 'roster', true]], keys.join(' '));
  }
  const wrong = changeover(OUT, OUT, OUT);
  assert.equal(wrong[0].changeoverNight, true, 'Final Report › Refresh can write the night on a locked day');
  assert.ok(wrong[1].calc.some(line => /roster change: keys Out → Out read as In → Out/.test(line)));
  assert.equal(wrong[1].marked, true);
  // The day shift In after 01:00 PM: the night is kept, the day is orange P with no concession.
  assert.deepEqual(seen(changeover(OUT, OUT, OUT, {dayIn: '14:30'})), [['P', 'green', false], ['P', 'orange', false]]);
  // Next day on the day shift, as rostered: unchanged.
  assert.deepEqual(seen(changeover(OUT, OUT, OUT, {dates: [...dates, '2026-12-16'], next: [at('2026-12-16', '08:00', IN), at('2026-12-16', '20:00', OUT)]}))[2], ['P', 'green', false]);
  // Not read as a changeover: an Out next morning (may be night after night), and dates before 1 Nov 2026.
  assert.notDeepEqual(seen(changeover(OUT, OUT, IN, {dates: [...dates, '2026-12-16'], next: [at('2026-12-16', '08:00', OUT)]}))[1], ['P', 'roster', true]);
  const october = day([at('2026-10-14', '20:00', IN), at('2026-10-15', '08:00', OUT), at('2026-10-15', '13:00', OUT), at('2026-10-15', '20:00', OUT)], {dates: ['2026-10-14', '2026-10-15'], wh: 12});
  assert.notEqual(october[1].tone, 'roster');
});

test('roster change day with one 8 AM punch for the night\'s Out and the day\'s In (owner, 16 Dec 2026: "single 8 AM punch wala case bhi theek karo")', () => {
  const dates = ['2026-12-14', '2026-12-15'], at = (date, time, key) => p(`${date} ${time}`, key);
  const seen = days => days.map(x => [x.status, x.tone, Boolean(x.rosterChange)]);
  // A week of nights before the change: 13 Dec 20:00 → 14 Dec 08:00 is the night before.
  const rated = (punches, more = []) => day([at('2026-12-13', '20:00', IN), at('2026-12-14', '08:00', OUT), ...punches], {dates: [...dates, ...more], wh: 12});
  const night = at('2026-12-14', '20:00', IN);
  // One press at 08:00, either key, or the same key pressed twice: the night P on its own date, the day the roster change day.
  for (const morning of [[at('2026-12-15', '08:00', OUT)], [at('2026-12-15', '08:00', IN)], [at('2026-12-15', '08:00', OUT), at('2026-12-15', '08:02', OUT)]]) {
    assert.deepEqual(seen(rated([night, ...morning, at('2026-12-15', '20:00', OUT)])), [['P', 'green', false], ['P', 'roster', true]], morning.map(x => x.at).join(' '));
  }
  const shared = rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', OUT)]);
  assert.equal(shared[0].changeoverNight, true, 'Final Report › Refresh can write the night on a locked day');
  assert.equal(shared[1].marked, true);
  assert.ok(shared[1].calc.some(line => /one punch 08:00 AM is the night's Out and the day's In/.test(line)));
  assert.ok(shared[0].calc.some(line => /one punch 08:00 AM is the night's Out and the day's In/.test(line)));
  // The next day on the day shift is unchanged.
  assert.deepEqual(seen(rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', OUT), at('2026-12-16', '08:00', IN), at('2026-12-16', '20:00', OUT)], ['2026-12-16']))[2], ['P', 'green', false]);
  // Not read as one shared punch, as before:
  // the evening punch an In: from 17 Dec 2026 (Rule 13) the day is P as keys reversed (morning Out → evening In), not a roster
  // change; a night worker whose Out of tonight is lost gets P too (owner agreed, 17 Dec 2026);
  assert.deepEqual(seen(rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', IN)])), [['P', 'green', false], ['P', 'green', false]]);
  assert.equal(rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', IN)])[1].reversedKeys, true);
  // or an Out followed by an Out next morning (night after night);
  assert.deepEqual(seen(rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', OUT), at('2026-12-16', '08:00', OUT)], ['2026-12-16'])).slice(0, 2), [['P', 'green', false], ['P', 'green', false]]);
  // an Out before 4 PM (the night may have run on);
  assert.deepEqual(seen(rated([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '13:00', OUT)])), [['P', 'green', false], ['MP', '', false]]);
  // a day worker whose 8 PM Out was pressed In (an In earlier that date): his own two days stay as they were.
  assert.deepEqual(seen(day([at('2026-12-14', '08:00', IN), night, at('2026-12-15', '08:00', IN), at('2026-12-15', '20:00', OUT)], {dates, wh: 12})), [['P', 'green', false], ['P', 'green', false]]);
  // no night duty the night before (CMLL21238 / CMLL22472: an evening In, then two Outs: night MP, day P as before);
  assert.deepEqual(seen(day([night, at('2026-12-15', '08:00', OUT), at('2026-12-15', '20:00', OUT)], {dates, wh: 12})), [['MP', '', false], ['P', 'green', false]]);
  // dates before 1 Nov 2026.
  assert.notEqual(day([at('2026-10-13', '20:00', IN), at('2026-10-14', '08:00', OUT), at('2026-10-14', '20:00', IN), at('2026-10-15', '08:00', OUT), at('2026-10-15', '20:00', OUT)],
    {dates: ['2026-10-14', '2026-10-15'], wh: 12})[1].tone, 'roster');
});

test('Rule 13: a day worker who presses Out on arrival and In on leaving is P on the last day before a break (CMLL17901, CMLL17935, 17 Dec 2026)', () => {
  const at = (date, time, key) => p(`2026-12-${date} ${time}`, key);
  const dates = ['05', '06', '07', '08'].map(d => `2026-12-${d}`);
  // 5–7 Dec worked 07:30 AM Out → 07:28 PM In, the last In pressed twice; 8 Dec off.
  const punches = [at('05', '07:30', OUT), at('05', '19:27', IN), at('06', '07:29', OUT), at('06', '19:28', IN),
    at('07', '07:31', OUT), at('07', '19:28:10', IN), at('07', '19:28:40', IN)];
  const days = day(punches, {dates, wh: 12});
  assert.deepEqual(days.map(d => d.status), ['P', 'P', 'P', 'A']);
  const last = days[2];
  assert.deepEqual([last.tone, last.marked, last.reversedKeys, last.firstLast, Boolean(last.rosterChange), hm(last.minutes)], ['green', true, true, true, false, '11:57']);
  assert.ok(last.calc[0].includes('7 Dec 07:31 AM → 07:28 PM = 11:57 (keys reversed'), last.calc[0]);
  assert.equal(totals(days).P, 3);
  // CMLL17935, 2 Dec: one Out and one In, the night before closed by the morning Out.
  const two = day([at('01', '19:29', IN), at('02', '07:32', OUT), at('02', '19:29', IN)], {dates: ['2026-12-01', '2026-12-02'], wh: 12});
  assert.deepEqual(two.map(d => [d.status, Boolean(d.reversedKeys)]), [['P', false], ['P', true]]);
  // Below the P limit by WH it stays MP: 07:30 AM → 12:30 PM = 5:00 of WH 12.
  assert.equal(day([at('01', '19:29', IN), at('02', '07:30', OUT), at('02', '12:30', IN)], {dates: ['2026-12-01', '2026-12-02'], wh: 12})[1].status, 'MP');
  // WH blank: nothing is read, the evening In stays MP.
  assert.equal(day([at('01', '19:29', IN), at('02', '07:32', OUT), at('02', '19:29', IN)], {dates: ['2026-12-01', '2026-12-02'], wh: null})[1].status, 'MP');
  // A real night worker, night after night: every night P on its In date, unchanged.
  const nights = day([at('05', '19:30', IN), at('06', '07:30', OUT), at('06', '19:30', IN), at('07', '07:30', OUT)], {dates: ['2026-12-05', '2026-12-06'], wh: 12});
  assert.deepEqual(nights.map(d => [d.status, Boolean(d.reversedKeys)]), [['P', false], ['P', false]]);
  // Before 1 Dec 2026 nothing changes.
  assert.equal(day([p('2026-11-01 19:29', IN), p('2026-11-02 07:32', OUT), p('2026-11-02 19:29', IN)], {dates: ['2026-11-01', '2026-11-02'], wh: 12})[1].reversedKeys, undefined);
});

test('Rule 13: keys pressed twice, and Out then In pressed together on leaving, still read as the day shift (CMLL21379, 8 Dec 2026)', () => {
  const at = (date, time, key) => p(`2026-12-${date} ${time}`, key);
  const dates = ['2026-12-07', '2026-12-08'];
  // 8 Dec: 07:37 AM Out, Out; 07:49 PM Out, Out, In, In. The night before is closed by the morning Out; no punch on 9 Dec.
  const punches = [at('07', '19:40', IN), at('08', '07:37:05', OUT), at('08', '07:37:09', OUT),
    at('08', '19:49:02', OUT), at('08', '19:49:06', OUT), at('08', '19:49:11', IN), at('08', '19:49:15', IN)];
  const days = day(punches, {dates, wh: 12});
  assert.deepEqual(days.map(d => [d.status, Boolean(d.reversedKeys)]), [['P', false], ['P', true]]);
  assert.equal(hm(days[1].minutes), '12:12');
  assert.ok(days[1].calc[0].includes('8 Dec 07:37 AM → 07:49 PM = 12:12 (keys reversed'), days[1].calc[0]);
  // The evening pressed Out only (no In after it) is not read this way: it stays with Rule 5e (same key AM → PM).
  assert.equal(day([at('07', '19:40', IN), at('08', '07:37', OUT), at('08', '19:49:02', OUT), at('08', '19:49:06', OUT)], {dates, wh: 12})[1].reversedKeys, undefined);
  // 13 Dec, the same person: 07:30 AM Out; 07:52 PM In, then Out. Both keys pressed on leaving, the In first.
  const both = day([at('12', '19:45', IN), at('13', '07:30', OUT), at('13', '19:52:04', IN), at('13', '19:52:20', OUT)], {dates: ['2026-12-12', '2026-12-13'], wh: 12});
  assert.deepEqual(both.map(d => [d.status, Boolean(d.reversedKeys)]), [['P', false], ['P', true]]);
  assert.ok(both[1].calc[0].includes('13 Dec 07:30 AM → 07:52 PM = 12:22 (keys reversed'), both[1].calc[0]);
  // A real night worker who pressed both keys in the evening and came out next morning keeps his nights.
  const nightBoth = day([at('12', '19:45', IN), at('13', '07:30', OUT), at('13', '19:52:04', IN), at('13', '19:52:20', OUT), at('14', '07:31', OUT)], {dates: ['2026-12-12', '2026-12-13'], wh: 12});
  assert.deepEqual(nightBoth.map(d => [d.status, Boolean(d.reversedKeys)]), [['P', false], ['P', false]]);
  // CMLL22402 (Majri OB), a day worker with mixed keys: 10 Dec Out → In reads as a night closed by 11 Dec's morning Out;
  // 11 Dec 07:50 AM Out, 08:21 PM Out was left MP because 12 Dec's morning Out belongs to 12 Dec's own day pair.
  const mixed = day([at('09', '07:45', IN), at('09', '19:56', OUT), at('10', '07:52', OUT), at('10', '19:55', IN),
    at('11', '07:50', OUT), at('11', '20:21', OUT), at('12', '07:57', OUT), at('12', '20:00', OUT)],
  {dates: ['09', '10', '11', '12'].map(d => `2026-12-${d}`), wh: 12});
  assert.deepEqual(mixed.map(d => d.status), ['P', 'P', 'P', 'P']);
  assert.deepEqual([mixed[2].tone, mixed[2].wrongKey, mixed[2].firstLast, Boolean(mixed[2].reversedKeys), Boolean(mixed[2].rosterChange), hm(mixed[2].minutes)], ['green', 'Out', true, false, false, '12:31']);
  assert.ok(mixed[2].calc[0].includes('11 Dec 07:50 AM → 08:21 PM = 12:31'), mixed[2].calc[0]);
  // Below the P limit the stranded evening Out stays MP.
  assert.equal(day([at('10', '19:55', IN), at('11', '07:50', OUT), at('11', '12:30', OUT), at('12', '07:57', OUT), at('12', '20:00', OUT)],
    {dates: ['2026-12-10', '2026-12-11'], wh: 12})[1].status, 'MP');
  // An Out long before the evening In is not a double press: read as before (13:00 → 19:49 by Rule 11), not as keys reversed.
  assert.equal(day([at('07', '19:40', IN), at('08', '07:37', OUT), at('08', '13:00', OUT), at('08', '19:49', IN)], {dates, wh: 12})[1].reversedKeys, undefined);
});

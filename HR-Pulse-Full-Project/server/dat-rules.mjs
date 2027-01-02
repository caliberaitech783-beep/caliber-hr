/* Attendance from DAT: Final Rules (owner, 28 Nov 2026; "Attendance-DAT-Final-Rules.pdf").
   Mool niyam: the system never guesses. Every status comes only from the .DAT punches and the Employee Master
   WORKING HOURS, and every status carries its calculation. A punch that cannot be paired is MP, for HR to correct.

   Rule 1  every valid line is kept to the second with its key (dat-import.mjs); a day shows its original punches.
   Rule 2  duty = In(s) followed by Out(s): the first In → the last Out, at most 16:00 apart; it belongs to the In date.
           An Out must be at least 1:00 after the first punch. Punches inside that first hour are duplicate Ins; when
           the machine key is repeated or wrong, the first punch is In and the last punch after 1:00 is Out. Every
           intermediate punch stays visible as an extra, but does not change the duty.
   Rule 3  hours = Out − In in whole minutes (seconds dropped, never rounded up); duties of one date are added.
   Rule 4  status, top down: ≥ WH − 1 h → P (green); ≥ WH/2 → P (orange: hours short); else A (hours shown).
           No half day (owner, 3 Dec 2026: "remove the half day ... consider it as full day"): the old HD band
           (WH/2 up to WH/2 + 1 h) is a full day P (orange). Biometric never gives HD.
   Rule 5  no pair: only In stays MP. An unmatched Out is P at every site up to 30 Nov 2026 (owner, 3 Dec 2026)
           and MP, like a lone In, from OUT_ONLY_MP_FROM, 1 Dec 2026 (14 Dec 2026). An In whose Out is
           more than 24:00 later stays MP. The result is on the date of the punch left alone.
           Hard rule (owner, 5 Dec 2026): on 1–30 Nov 2026 a single punch with no duty of the date is P (singlePunchDay).
   Rule 5a (owner, 29 Nov 2026) a date with a duty and an extra or unmatched punch is P when its hours reach the P limit
           of Rule 4 (WH/2: orange; WH − 1 h: green), and is marked; below the limit it stays MP for HR.
   Rule 5b (owner, 29 Nov 2026) when the only extra punches are the same key pressed again (Rule 2), the day is rated
           by Rule 4 as usual (P or A) and marked: a double press never makes a day MP.
   Rule 5c (owner, 29 Nov 2026) an In → Out of more than 16:00 and at most 24:00 is a duty and the date is P (violet).
           More than 24:00 apart stays MP.
   Rule 5d (owner, 29 Nov 2026) time fallback: consecutive punches left alone after key pairing use the first punch
           as In and the last punch as Out when they are at least 1:00 and at most 24:00 apart (night shifts too).
           This covers repeated/wrong keys and any number of duplicate punches; WH still decides P/A/HM.
   Rule 5e (owner, 15 Dec 2026): on one date, wrong-key In→In or Out→Out is a duty only when the first punch is AM
           and the last is PM. It is P only when the Employee Master's WH rating is P; otherwise it stays MP.
           Not for a night worker: when the AM punch closes last night's duty (an In of the evening before) and the
           PM punch starts tonight's (an Out next morning), the nights are paired as nights (15 Dec 2026).
   Rule 6  no punch of the person that day: A when their main machine (most of their punches in the dates) has other
           punches that day, DO when it has none (owner, 6 Dec 2026; mainMachines in dat-import.mjs).
   Rule 7  WH only from Employee Master; blank → "Hours missing" (HM), never inferred.
   Rule 8  an ID not in Employee Master goes to the Unknown ID list with its punch count, without a status.
   Rule 9  every day shows its calculation, e.g. "1 Nov 08:01 PM → 2 Nov 08:03 AM = 12:02 h, WH 12 → P".
   Rule 10 calculated on date + 24 h time; shown with AM/PM always, and with the date when the Out is on a later day.
   Rule 11 HARD RULE (owner, 5 Dec 2026), on every date from FIRST_LAST_FROM (1 Nov 2026): the day's attendance is its
           first punch → its last punch, whatever machine keys were pressed. Going out for work and coming back in
           between is never cut ("IN AND OUT MULTIPLE TIMES A DAY", Shyam 10 AM → 8 PM, Munna 10 AM → 9 PM).
           A date with an In and an Out is P whatever the hours (8, 10 or 12 h): below WH − 1 h it is orange (hours
           short), never HD, A or MP. Only the punches of a duty that runs past midnight (a night shift) stay with that
           duty. Unchanged: punches less than 1:00 apart, or a single In, stay MP; WH blank stays HM (owner, 4 Dec 2026).
   Rule 12 Roster change day (owner, 15 Dec 2026), from ROSTER_CHANGE_FROM: a night duty that ends on the date's morning
           (20:00 → 08:00) and, the same date, a day duty whose In comes after that Out and by ROSTER_CHANGE_IN_BY (01:00 PM:
           the 4 h concession after a 12 h night) is the day the roster changed. The day duty is P whatever its hours,
           shown light purple with a dashed border (tone 'roster', rosterChange: true). An In after 01:00 PM gets no
           concession: the date is rated as before (orange P) with a note. Status, totals and pay do not change.
   Rule 12b The same day pressed with a wrong key (owner, 15 Dec 2026): last night's In, this morning's punch, the day
           shift's In and the evening punch are read as the night and the day whatever keys they carry
           (changeoverDuties), so the night is not MP.
   Rule 13 Keys reversed on a day shift (owner, 17 Dec 2026), from REVERSED_KEYS_FROM: a day worker who presses Out on
           arrival and In on leaving (07:31 AM Out, 07:28 PM In) reads as a run of nights, every evening In → next
           morning's Out. That counts right until the last day before a break, whose evening In has no Out next morning.
           Such a date is P when its morning Out (the one that closed last night's duty) → its evening In reaches the P
           limit of Rule 4 by WH, marked "keys reversed" (reversedKeys). Below the limit, or WH blank, it stays MP. Only
           this leftover day: the nights before keep their reading, so a real night worker is never cut in two.
   This module is pure: no database, so every rule is tested on its own (dat-rules.test.mjs). */

export const MAX_DUTY_MINUTES = 16 * 60;
/** Rule 5c: an In → Out longer than 16:00 is P (violet) up to this; longer stays MP. */
export const MAX_LONG_DUTY_MINUTES = 24 * 60;
/** A punch before this distance from the first punch is another In, never the final Out. */
export const MIN_OUT_MINUTES = 60;
/** Rule 11 (owner, 5 Dec 2026): first punch → last punch of the day, P whatever the hours, on this date and after. */
export const FIRST_LAST_FROM = '2026-11-01';
/** Rule 12 (owner, 15 Dec 2026): the roster change day, night shift then day shift on one date, marked apart. */
export const ROSTER_CHANGE_FROM = '2026-11-01';
/** The day shift of a roster change day is accepted from an In up to this time (4 h concession after a 12 h night). */
export const ROSTER_CHANGE_IN_BY = '13:00';
export const ROSTER_CHANGE_REMARK = 'Roster change: night shift then day shift, 4 h concession';
export const FIRST_LAST_NOTE = 'hard rule from 1 Nov 2026: first In → last Out of the day = present, hours do not decide';
/* Hard rule (owner, 5 Dec 2026, "Single-Punch Attendance and Salary Treatment"; "for November month ... make a hard
   rule and allow the payment"): a date of November 2026 whose only punch is a single one, with no duty of that date,
   is Present: a full paid day whatever the punch time, with no late or half-day cut, and a manual A does not take it
   away. The punch stays on the day with its calculation line. One press is one punch: the same press recorded again
   within SINGLE_PRESS_SECONDS counts once. A date with a duty, or with punches further apart, keeps the rules below.
   Other months keep Rule 5 until the owner extends the dates. */
export const SINGLE_PUNCH_FROM = '2026-11-01', SINGLE_PUNCH_TO = '2026-11-30';
export const SINGLE_PRESS_SECONDS = 5 * 60;
export const SINGLE_PUNCH_NOTE = 'Single punch counts as present (hard rule for 1–30 Nov 2026) → P';
/* Hard rule (owner, 5 Dec 2026, on Ram's two In punches of 14 Nov: "his one single punch is present then why he is getting
   absent"): a person with two punches on a date never gets less than a person with one. On 1–30 Nov 2026 a date with
   no duty whose punches are all In is Present however many they are and however far apart (all Out already is, Rule 5),
   and punches left without a duty are not joined across midnight into one duty of more than 16:00, which used up the
   next date's punches and left it A: each date is then judged by its own punches. */
export const IN_ONLY_NOTE = 'Only In punches on the day count as present (hard rule for 1–30 Nov 2026) → P';
const singlePunchDate = date => date >= SINGLE_PUNCH_FROM && date <= SINGLE_PUNCH_TO;
/** The punches left without a duty on a date are one press, and the date is inside the rule's dates. */
export function singlePunchDay(date, punches) {
  if (date < SINGLE_PUNCH_FROM || date > SINGLE_PUNCH_TO || !punches.length) return false;
  const times = punches.map(p => Date.parse(p.at.replace(' ', 'T') + 'Z') / 1000);
  return Math.max(...times) - Math.min(...times) <= SINGLE_PRESS_SECONDS;
}
/** From this date a date with only Out punch(es) is MP, not P (14 Dec 2026, replaces the all-dates rule of 3 Dec 2026). */
export const OUT_ONLY_MP_FROM = '2026-12-01';
/** Owner, 15 Dec 2026: from December, same-key punches on one date need an AM first punch and PM last punch. */
export const SAME_KEY_AM_PM_FROM = '2026-12-01';
/** Rule 13 (owner, 17 Dec 2026): a day shift pressed Out → In, the last day before a break, from this date. */
export const REVERSED_KEYS_FROM = '2026-12-01';
/** 14 Dec 2026: an MP day left with one punch only is pink on the screens, more than one stays blue. 'In' or 'Out' when the
    punches left without a duty are one press of one key (the same press again within SINGLE_PRESS_SECONDS counts once), else ''.
    It is only the colour: the status of the day is decided by the rules above. */
export function onePunchKey(punches) {
  if (!punches.length) return '';
  const kind = punches.every(p => isIn(p.key)) ? 'In' : punches.every(p => isOut(p.key)) ? 'Out' : '';
  const times = punches.map(p => Date.parse(p.at.replace(' ', 'T') + 'Z') / 1000);
  return kind && Math.max(...times) - Math.min(...times) <= SINGLE_PRESS_SECONDS ? kind : '';
}
export const isIn = key => key === '0' || key === '4';
export const isOut = key => key === '1' || key === '5';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const seconds = at => Date.parse(at.replace(' ', 'T') + 'Z') / 1000;
const crossesAmPm = (first, last) => first.at.slice(0, 10) === last.at.slice(0, 10)
  && Number(first.at.slice(11, 13)) < 12 && Number(last.at.slice(11, 13)) >= 12;
/** "2026-11-01" → "1 Nov". */
export const dayLabel = day => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** "2026-11-01 20:01:37" → "08:01 PM" (Rule 10: AM/PM is never left out). */
export function clock(at) {
  const h = Number(at.slice(11, 13)), m = at.slice(14, 16);
  return `${String(h % 12 || 12).padStart(2, '0')}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Minutes as h:mm (7:59, 12:02). */
export const hm = minutes => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
/** Working hours as written: 9, 8.5. */
const whText = wh => String(Number(wh.toFixed(2)));

/**
 * Rules 2, 3 and 5 for one person: punches [{at:'YYYY-MM-DD HH:MM:SS', key, machine?}] in any order.
 * Returns the duties (date of the In, whole minutes, with the extra punches inside them) and the punches left alone
 * (MP), each with the reason. wh is only used so that an In of yesterday with its Out forgotten does not swallow
 * today's duty: when the later date's own In → Out already is P, that duty stands by itself.
 */
export function pairPunches(punches, wh = null) {
  const ordered = [...punches].sort((a, b) => a.at.localeCompare(b.at) || String(a.key).localeCompare(String(b.key)));
  const duties = [], alone = [];
  // Rule 5e must run before cross-date pairing. Otherwise yesterday's night In can consume today's morning Out,
  // leaving the PM Out as a false single punch even though the screen correctly shows both same-day punches.
  const reserved = new Set(), byDate = new Map();
  if (Number.isFinite(wh) && wh > 0) for (const punch of ordered) {
    if (!(isIn(punch.key) || isOut(punch.key))) continue;
    const date = punch.at.slice(0, 10);
    (byDate.get(date) || byDate.set(date, []).get(date)).push(punch);
  }
  const at = new Map(ordered.map((p, n) => [p, n])), nightPunches = new Set();
  const nightGap = (a, b) => a && b && b.at.slice(0, 10) > a.at.slice(0, 10)
    && seconds(b.at) - seconds(a.at) >= MIN_OUT_MINUTES * 60 && seconds(b.at) - seconds(a.at) <= MAX_DUTY_MINUTES * 60;
  // Rule 12b runs first of all: a roster change pressed with a wrong key keeps its night and its day.
  for (const duty of changeoverDuties(ordered, nightGap)) {
    duties.push(duty);
    [duty.in, duty.out, ...duty.extra].forEach(p => reserved.add(p));
  }
  for (const [date, list] of byDate) byDate.set(date, list.filter(p => !reserved.has(p)));
  for (const [date, day] of byDate) {
    if (!day.length) continue;
    const first = day[0], last = day.at(-1), allIn = day.every(p => isIn(p.key)), allOut = day.every(p => isOut(p.key));
    const minutes = Math.floor((seconds(last.at) - seconds(first.at)) / 60);
    if (date < SAME_KEY_AM_PM_FROM || day.length < 2 || !(allIn || allOut) || !crossesAmPm(first, last)
      || minutes > MAX_DUTY_MINUTES || rateMinutes(minutes, wh).status !== 'P') continue;
    // A night worker, not a day pair (15 Dec 2026, Kashi Prasad Yadav, Dhoptala): the morning punch closes last night's
    // duty (an In of the evening before, or the only punch of that date) and the evening punch starts tonight's (an Out
    // follows next morning). Reserving them would take last night's Out and leave it "Single punch: only In".
    const before = ordered[at.get(first) - 1], after = ordered[at.get(last) + 1];
    const lastNight = nightGap(before, first)
      && (isIn(before.key) || ordered.filter(p => p.at.slice(0, 10) === before.at.slice(0, 10)).length === 1);
    if (lastNight && nightGap(last, after) && isOut(after.key)) { nightPunches.add(first).add(last); continue; }
    duties.push({date, in: first, out: last, minutes, extra: day.slice(1, -1), firstLast: true,
      wrongKey: allIn ? 'In' : 'Out', sameKeyAmPm: true});
    day.forEach(p => reserved.add(p));
  }
  const list = ordered.filter(p => !reserved.has(p));
  const leave = (p, reason) => alone.push({date: p.at.slice(0, 10), punch: p, reason});
  const gap = (a, b) => seconds(b.at) - seconds(a.at), fits = (a, b) => gap(a, b) <= MAX_DUTY_MINUTES * 60;
  let i = 0;
  while (i < list.length) {
    if (!isIn(list[i].key) && !isOut(list[i].key)) { leave(list[i], `key ${list[i].key || 'blank'} is neither In nor Out`); i += 1; continue; }
    const ins = [], outs = [];
    while (i < list.length && isIn(list[i].key)) ins.push(list[i++]);
    while (i < list.length && isOut(list[i].key)) outs.push(list[i++]);
    if (!ins.length) { outs.forEach(p => leave(p, 'no In before it')); continue; }
    const unpairedIns = (some, lastReason) => some.forEach((p, n) => leave(p, n === some.length - 1 && lastReason ? lastReason : 'In pressed again after this, no Out in between'));
    if (!outs.length) { unpairedIns(ins, 'no Out after it'); continue; }
    const last = ins.at(-1);
    if (!fits(last, outs[0]) && gap(last, outs[0]) <= MAX_LONG_DUTY_MINUTES * 60) {
      // Rule 5c: the nearest In → the last Out within 24:00 of it, more than 16:00: a long duty (P, violet).
      const end = outs.findLastIndex(o => gap(last, o) <= MAX_LONG_DUTY_MINUTES * 60);
      unpairedIns(ins.slice(0, -1));
      duties.push({date: last.at.slice(0, 10), in: last, out: outs[end], minutes: Math.floor(gap(last, outs[end]) / 60), extra: outs.slice(0, end), long: true});
      outs.slice(end + 1).forEach(p => leave(p, 'no In before it'));
      continue;
    }
    if (!fits(last, outs[0])) {
      // Plain words (22 Dec 2026): the figure is the wait until the next Out, not hours worked.
      const wait = Math.floor(gap(last, outs[0]) / 60), next = outs[0].at;
      unpairedIns(ins, `no Out within 24 hours: the next Out is ${dayLabel(next.slice(0, 10))} ${clock(next)}, ${Math.floor(wait / 60)} h ${wait % 60} min later, too late to be the same duty`);
      outs.forEach(p => leave(p, 'no In before it'));
      continue;
    }
    const lastOut = p => outs.findLastIndex(o => fits(p, o));
    const minutesFrom = p => Math.floor(gap(p, outs[lastOut(p)]) / 60);
    let first = ins.findIndex(p => fits(p, outs[0]));
    if (Number.isFinite(wh) && wh > 0) {
      const later = ins.findIndex((p, n) => n > first && p.at.slice(0, 10) > ins[first].at.slice(0, 10) && rateMinutes(minutesFrom(p), wh).status === 'P');
      if (later > 0) first = later;
    }
    const end = lastOut(ins[first]);
    unpairedIns(ins.slice(0, first));
    duties.push({date: ins[first].at.slice(0, 10), in: ins[first], out: outs[end], minutes: minutesFrom(ins[first]), extra: [...ins.slice(first + 1), ...outs.slice(0, end)]});
    outs.slice(end + 1).forEach(p => leave(p, 'no In before it'));
  }
  oneHourDuties(list, duties, alone);
  firstLastDays(list, duties, alone);
  reversedKeyDays(ordered, duties, alone, wh);
  // nightKept: a night the night-worker exception above kept, so Final Report › Refresh can write it on a locked day.
  if (nightPunches.size) for (const d of duties) if ([d.in, d.out, ...d.extra].some(p => nightPunches.has(p))) d.nightKept = true;
  return {duties, alone};
}

/** Rule 11 (owner, 5 Dec 2026): from FIRST_LAST_FROM, the punches of one date that are not part of a duty running past
    midnight make one duty: the first punch → the last punch, when they are at least 1:00 apart. The punches in between
    (out for work and back, a key pressed twice, Out pressed on arrival) stay visible as extras and cut nothing. A date
    whose punches already are one duty from its first to its last punch is left as it is. */
function firstLastDays(list, duties, alone) {
  const night = new Set(duties.filter(d => d.out.at.slice(0, 10) !== d.date).flatMap(d => [d.in, ...d.extra, d.out]));
  const byDate = new Map();
  for (const p of list) {
    const date = p.at.slice(0, 10);
    if (date < FIRST_LAST_FROM || night.has(p) || !(isIn(p.key) || isOut(p.key))) continue;
    (byDate.get(date) || byDate.set(date, []).get(date)).push(p);
  }
  let changed = false;
  for (const [date, day] of byDate) {
    const first = day[0], last = day.at(-1), minutes = Math.floor((seconds(last.at) - seconds(first.at)) / 60);
    if (day.length < 2 || minutes < MIN_OUT_MINUTES) continue;
    if (duties.some(d => d.in === first && d.out === last)) continue;
    const sameKey = (isIn(first.key) && isIn(last.key)) || (isOut(first.key) && isOut(last.key));
    const sameKeyAmPmRule = date >= SAME_KEY_AM_PM_FROM;
    if (sameKey && sameKeyAmPmRule && !crossesAmPm(first, last)) continue;
    const used = new Set(day);
    for (const d of [...duties]) if (used.has(d.in)) duties.splice(duties.indexOf(d), 1);
    for (const a of [...alone]) if (used.has(a.punch)) alone.splice(alone.indexOf(a), 1);
    duties.push({date, in: first, out: last, minutes, extra: day.slice(1, -1), firstLast: true,
      ...(sameKey ? {wrongKey: isIn(first.key) ? 'In' : 'Out', ...(sameKeyAmPmRule ? {sameKeyAmPm: true} : {})} : {}), ...(minutes > MAX_DUTY_MINUTES ? {long: true} : {})});
    changed = true;
  }
  if (changed) duties.sort((x, y) => x.in.at.localeCompare(y.in.at));
}

/** Rule 13 (owner, 17 Dec 2026): the date's keyed punches are one AM Out, which closed the night duty of the date
    before, then only In punches in the PM, all left alone (no Out after them within 16:00). Morning Out → last evening
    In is the day's duty when it reaches the P limit by WH; the Out stays in last night's duty too. */
function reversedKeyDays(ordered, duties, alone, wh) {
  if (!(Number.isFinite(wh) && wh > 0)) return;
  const byDate = new Map();
  for (const p of ordered) if (isIn(p.key) || isOut(p.key)) (byDate.get(p.at.slice(0, 10)) || byDate.set(p.at.slice(0, 10), []).get(p.at.slice(0, 10))).push(p);
  let changed = false;
  for (const [date, day] of byDate) {
    if (date < REVERSED_KEYS_FROM || day.length < 2) continue;
    const morning = day[0], last = day.at(-1), pm = p => Number(p.at.slice(11, 13)) >= 12;
    if (!isOut(morning.key) || pm(morning)) continue;
    // A key pressed twice is one press (23 Dec 2026, CMLL21379: 07:37 AM Out, Out; 07:49 PM Out, Out, In, In): the
    // morning Out pressed again within SINGLE_PRESS_SECONDS is the same Out, and an evening Out with an In pressed
    // within SINGLE_PRESS_SECONDS of it, before or after (13 Dec: 07:52 PM In, Out), is the same press as that In.
    const again = day.findIndex(p => !isOut(p.key) || pm(p) || seconds(p.at) - seconds(morning.at) > SINGLE_PRESS_SECONDS);
    const first = again < 0 ? day : day.slice(0, again), rest = again < 0 ? [] : day.slice(again);
    // Evening pressed Out only (23 Dec 2026, CMLL22402: 07:50 AM Out, 08:21 PM Out after a night closed by that morning
    // Out, the next morning's Out being the next day's own day pair): the evening Out is stranded. The date is then the
    // same-key AM → PM day of Rule 5e, its morning Out shared with last night's duty (sharedMorning), not "keys reversed".
    const outOnly = rest.length > 0 && rest.every(p => isOut(p.key));
    if (!rest.length) continue;
    if (!rest.every(p => pm(p) && alone.some(a => a.punch === p)
      && (outOnly || isIn(p.key) || rest.some(q => isIn(q.key) && Math.abs(seconds(q.at) - seconds(p.at)) <= SINGLE_PRESS_SECONDS)))) continue;
    if (!duties.some(d => first.includes(d.out) && d.date < date) || duties.some(d => d.date === date)) continue;
    const minutes = Math.floor((seconds(last.at) - seconds(morning.at)) / 60);
    if (minutes > MAX_DUTY_MINUTES || rateMinutes(minutes, wh).status !== 'P') continue;
    for (const p of rest) alone.splice(alone.findIndex(a => a.punch === p), 1);
    duties.push({date, in: morning, out: last, minutes, extra: [...first.slice(1), ...rest.slice(0, -1)], firstLast: true,
      ...(outOnly ? {wrongKey: 'Out', sameKeyAmPm: true, sharedMorning: true} : {reversedKeys: true})});
    changed = true;
  }
  if (changed) duties.sort((x, y) => x.in.at.localeCompare(y.in.at));
}

/** Rule 12: the night duty that ends on this date's morning and the day duty of this date that starts after it. */
function rosterChangeOf(date, duties, dayDuties) {
  if (date < ROSTER_CHANGE_FROM) return null;
  const night = duties.find(d => d.date < date && d.out.at.slice(0, 10) === date);
  if (!night) return null;
  const day = dayDuties.find(d => d.in.at.slice(0, 10) === date && d.in.at >= night.out.at && d.out.at.slice(0, 10) === date && Number(d.out.at.slice(11, 13)) >= 12);
  if (!day) return null;
  return {night, day, within: day.in.at.slice(11, 16) <= ROSTER_CHANGE_IN_BY};
}

/** Rule 12b (owner, 15 Dec 2026: "galat key wale din bhi theek karo"): a roster change day pressed with a wrong key.
    Last night's In (CHANGEOVER_NIGHT_FROM or later, the last punch before this date), this date's morning punch 8:00 to
    16:00 after it (the night's Out, any key), then at least one more punch (the day shift's In, any key) and a last
    punch in the afternoon or evening (the day's Out, any key), at least 1:00 after the day's In. Then the night is one
    duty on its own date and the day is one duty from its In to its last punch (punches between are extras, not cut).
    Only when a key of the changeover is wrong: with Out, In, Out the usual pairing already gives the same. Not when an
    Out follows the last punch next morning (8:00 and 20:00 punches look alike on both shifts: it may be night after
    night), and not when the morning's two punches are the same key within SINGLE_PRESS_SECONDS (one press recorded
    twice).
    One punch shared (owner, 16 Dec 2026: "single 8 AM punch wala case bhi theek karo"): the morning punch is the only
    punch before the day's Out, so it closes the night and opens the day (one press, or the same key pressed again
    within SINGLE_PRESS_SECONDS). Then the evening punch must be an Out key at CHANGEOVER_SHARED_OUT_FROM or later: an
    In there, or an earlier Out, may be tonight's night duty or a night that ran on. And the night before must have been
    a night duty too (the week of nights before the change), else it is not read. Never when an In comes earlier on the
    night's own date: then the evening "In" may be that day shift's Out pressed wrong. */
export const CHANGEOVER_NIGHT_FROM = 18;
const CHANGEOVER_NIGHT_MIN = 8 * 60;
export const CHANGEOVER_SHARED_OUT_FROM = 16;
function changeoverDuties(ordered, nightGap) {
  const keyed = ordered.filter(p => isIn(p.key) || isOut(p.key)), at = new Map(keyed.map((p, n) => [p, n]));
  const byDate = new Map(), out = [], used = new Set();
  for (const p of keyed) (byDate.get(p.at.slice(0, 10)) || byDate.set(p.at.slice(0, 10), []).get(p.at.slice(0, 10))).push(p);
  const hour = p => Number(p.at.slice(11, 13)), gap = (a, b) => Math.floor((seconds(b.at) - seconds(a.at)) / 60);
  const keys = (a, b) => isIn(a.key) && isOut(b.key) ? '' : `${isIn(a.key) ? 'In' : 'Out'} → ${isIn(b.key) ? 'In' : 'Out'}`;
  for (const [date, day] of byDate) {
    if (date < ROSTER_CHANGE_FROM || day.length < 2) continue;
    const morning = day[0], last = day.at(-1), night = keyed[at.get(morning) - 1], after = keyed[at.get(last) + 1];
    const press = (a, b) => isIn(a.key) === isIn(b.key) && seconds(b.at) - seconds(a.at) <= SINGLE_PRESS_SECONDS;
    const shared = day.length === 2 || (day.length === 3 && press(day[0], day[1]));
    const dayIn = shared ? morning : day[1];
    if (!night || used.has(night) || !isIn(night.key) || night.at.slice(0, 10) >= date || hour(night) < CHANGEOVER_NIGHT_FROM) continue;
    // An In earlier on the night's own date: the evening "In" may be that day shift's Out pressed wrong (Rule 5e's day pair).
    const before = keyed[at.get(night) - 1];
    if (before && before.at.slice(0, 10) === night.at.slice(0, 10) && isIn(before.key)) continue;
    if (gap(night, morning) < CHANGEOVER_NIGHT_MIN || gap(night, morning) > MAX_DUTY_MINUTES || hour(morning) >= 12 || hour(last) < 12) continue;
    if (gap(dayIn, last) < MIN_OUT_MINUTES) continue;
    if (after && isOut(after.key) && nightGap(last, after)) continue;
    if (shared && (!isOut(last.key) || hour(last) < CHANGEOVER_SHARED_OUT_FROM)) continue;
    // One shared punch only after nights: the night before was a night duty too (a punch of the evening before last,
    // CHANGEOVER_NIGHT_FROM or later, and the night's own date's morning punch 8:00 to 16:00 after it). Without it an
    // evening In and two Outs next day stay as they were (CMLL21238, CMLL22472: night MP, day P).
    const earlier = before && keyed[at.get(before) - 1];
    if (shared && !(before && earlier && before.at.slice(0, 10) === night.at.slice(0, 10) && hour(before) < 12
      && hour(earlier) >= CHANGEOVER_NIGHT_FROM && gap(earlier, before) >= CHANGEOVER_NIGHT_MIN && gap(earlier, before) <= MAX_DUTY_MINUTES)) continue;
    if (!shared && (press(morning, dayIn) || (isOut(morning.key) && isIn(dayIn.key) && isOut(last.key)))) continue;
    const nightKeys = shared ? '' : keys(night, morning), dayKeys = shared ? '' : keys(dayIn, last), one = shared ? {sharedPunch: true} : {};
    out.push({date: night.at.slice(0, 10), in: night, out: morning, minutes: gap(night, morning), extra: [], changeover: true, nightKept: true,
      ...(nightKeys ? {changeoverKeys: nightKeys} : {}), ...one});
    out.push({date, in: dayIn, out: last, minutes: gap(dayIn, last), extra: day.slice(shared ? 1 : 2, -1), firstLast: true, changeover: true,
      ...(dayKeys ? {changeoverKeys: dayKeys} : {}), ...one});
    [night, ...day].forEach(p => used.add(p));
  }
  return out;
}

/** The fewest minutes that make a date P by Rule 4 (orange from WH/2, never above WH − 1 h). */
export const pLimitMinutes = wh => Math.ceil(Math.min(wh * 30, (wh - 1) * 60));

/** Rule 5d: an Out inside the first hour is not an Out. Return such short duties to the unpaired list, then use the
    first and last punches of every consecutive unpaired run when they are 1:00–24:00 apart. Raw keys and all middle
    punches remain available in the report; only the attendance interpretation changes. */
function oneHourDuties(list, duties, alone) {
  const at = new Map(list.map((p, n) => [p, n]));
  for (const duty of [...duties]) {
    if (duty.minutes >= MIN_OUT_MINUTES) continue;
    duties.splice(duties.indexOf(duty), 1);
    for (const punch of [duty.in, ...duty.extra, duty.out]) if (!alone.some(a => a.punch === punch)) {
      alone.push({date: punch.at.slice(0, 10), punch, reason: 'less than 1:00 after the first punch'});
    }
  }
  const order = [...alone].sort((a, b) => at.get(a.punch) - at.get(b.punch));
  const runs = [];
  for (const a of order) {
    const run = runs.at(-1);
    const valid = isIn(a.punch.key) || isOut(a.punch.key);
    if (!valid) { runs.push([]); continue; }
    if (run?.length && at.get(a.punch) === at.get(run.at(-1).punch) + 1) run.push(a); else runs.push([a]);
  }
  for (const run of runs) {
    if (run.length < 2) continue;
    const first = run[0].punch, last = run.at(-1).punch, elapsed = seconds(last.at) - seconds(first.at);
    const minutes = Math.floor(elapsed / 60);
    if (elapsed < MIN_OUT_MINUTES * 60 || elapsed > MAX_LONG_DUTY_MINUTES * 60) continue;
    // Hard rule (owner, 5 Dec 2026): in November 2026 such punches of two dates more than 16:00 apart stay with their own dates.
    if (singlePunchDate(first.at.slice(0, 10)) && last.at.slice(0, 10) !== first.at.slice(0, 10) && elapsed > MAX_DUTY_MINUTES * 60) continue;
    const sameKey = (isIn(first.key) && isIn(last.key)) || (isOut(first.key) && isOut(last.key));
    const sameDate = first.at.slice(0, 10) === last.at.slice(0, 10), sameKeyAmPmRule = first.at.slice(0, 10) >= SAME_KEY_AM_PM_FROM;
    if (sameKey && sameDate && sameKeyAmPmRule && !crossesAmPm(first, last)) continue;
    duties.push({date: first.at.slice(0, 10), in: first, out: last, minutes, extra: run.slice(1, -1).map(r => r.punch),
      ...(sameKey ? {wrongKey: isIn(first.key) ? 'In' : 'Out', ...(sameKeyAmPmRule && crossesAmPm(first, last) ? {sameKeyAmPm: true} : {})} : {}), ...(minutes > MAX_DUTY_MINUTES ? {long: true} : {})});
    run.forEach(r => alone.splice(alone.indexOf(r), 1));
  }
  duties.sort((x, y) => x.in.at.localeCompare(y.in.at));
}

/** Rule 4: the status for these minutes against WH hours. tone: 'green' | 'orange' | '' (normal). */
export function rateMinutes(minutes, wh) {
  if (minutes >= (wh - 1) * 60) return {status: 'P', tone: 'green'};
  if (minutes >= wh * 30) return {status: 'P', tone: 'orange'};
  return {status: 'A', tone: ''};
}

const dutyText = d => {
  const sameDay = d.out.at.slice(0, 10) === d.in.at.slice(0, 10);
  const wrong = d.wrongKey ? ` (wrong key: ${d.wrongKey} → ${d.wrongKey}, first punch taken as In)` : '';
  const whole = d.reversedKeys ? ' (keys reversed: morning Out → evening In read as the day shift)' : d.firstLast ? ' (first punch → last punch of the day)' : '';
  const change = d.sharedPunch ? ` (roster change: one punch ${clock(d.date === d.in.at.slice(0, 10) && d.out.at.slice(0, 10) !== d.date ? d.out.at : d.in.at)} is the night's Out and the day's In)`
    : d.changeoverKeys ? ` (roster change: keys ${d.changeoverKeys} read as In → Out)` : '';
  return `${dayLabel(d.in.at.slice(0, 10))} ${clock(d.in.at)} → ${sameDay ? '' : dayLabel(d.out.at.slice(0, 10)) + ' '}${clock(d.out.at)} = ${hm(d.minutes)}${whole}${wrong}${change}`;
};
const extraText = (d, p) => d.reversedKeys ? `${punchText(p)} → (${isIn(p.key) ? 'In' : 'Out'} pressed again, not cut)` : d.firstLast ? `${punchText(p)} → (in between: out and back, not cut)`
  : `${punchText(p)} → (extra ${isIn(p.key) ? 'In: first In taken' : 'Out: last Out taken'})`;
const punchText = p => `${dayLabel(p.at.slice(0, 10))} ${clock(p.at)} ${isIn(p.key) ? 'In' : isOut(p.key) ? 'Out' : 'key ' + (p.key || 'blank')}`;

/**
 * One person's days. dates: the report's dates; wh: Employee Master working hours (null when blank);
 * machineDays: Set of 'YYYY-MM-DD' on which the person's main machine has any punch (Rule 6).
 * The punches should start a day before the first date and end a day after the last, so a night duty pairs.
 */
export function rateDays({punches, dates, wh, machineDays}) {
  const hours = Number.isFinite(wh) && wh > 0 ? wh : null;
  const {duties, alone} = pairPunches(punches, hours);
  return dates.map(date => {
    const own = punches.filter(p => p.at.slice(0, 10) === date).sort((a, b) => a.at.localeCompare(b.at));
    const dayDuties = duties.filter(d => d.date === date), dayAlone = alone.filter(a => a.date === date);
    const minutes = dayDuties.reduce((sum, d) => sum + d.minutes, 0);
    const base = {date, punches: own.map(p => ({at: p.at, key: p.key, machine: p.machine || '', time: clock(p.at), kind: isIn(p.key) ? 'In' : isOut(p.key) ? 'Out' : ''})),
      duties: dayDuties.map(d => ({in: d.in.at, out: d.out.at, minutes: d.minutes, inTime: clock(d.in.at), outTime: (d.out.at.slice(0, 10) === date ? '' : dayLabel(d.out.at.slice(0, 10)) + ' ') + clock(d.out.at)})),
      minutes};
    const extra = dayDuties.flatMap(d => d.extra);
    const lines = [...dayDuties.map(dutyText), ...dayDuties.flatMap(d => d.extra.map(p => extraText(d, p))),
      ...dayAlone.map(a => `${punchText(a.punch)} → (${a.reason})`)];
    // Rule 5 (owner, 3 Dec 2026): an unmatched Out, with no duty of this date, is Present at every site before
    // OUT_ONLY_MP_FROM; from that date it is MP (14 Dec 2026). An unmatched
    // In remains MP. box: the two short lines of a day that still needs review.
    if (dayAlone.length && !dayDuties.length) {
      const [a] = dayAlone, p = base.punches.find(x => x.at === a.punch.at && x.key === a.punch.key);
      const short = /less than 1:00/.test(a.reason) ? 'No Out after 1 h' : /within 24 hours/.test(a.reason) ? 'No Out in 24 h' : isIn(a.punch.key) ? 'No Out after' : isOut(a.punch.key) ? 'No In before' : 'Unknown key';
      const single = singlePunchDay(date, dayAlone.map(one => one.punch));
      const pressed = onePunchKey(dayAlone.map(one => one.punch));
      if (date < OUT_ONLY_MP_FROM && dayAlone.every(one => isOut(one.punch.key))) return {...base, status: 'P', tone: 'green', marked: true, ...(single ? {singlePunch: true} : {}),
        calc: [...lines, 'Unmatched OUT punch counts as present at every site → P']};
      // Hard rule (owner, 5 Dec 2026): a single punch of 1–30 Nov 2026 is Present, a full paid day, whatever its time.
      if (single) return {...base, status: 'P', tone: 'green', marked: true, singlePunch: true, calc: [...lines, SINGLE_PUNCH_NOTE]};
      // Hard rule (owner, 5 Dec 2026): only In punches on a date of 1–30 Nov 2026, however many and however far apart, is Present.
      if (singlePunchDate(date) && dayAlone.every(one => isIn(one.punch.key))) return {...base, status: 'P', tone: 'green', marked: true, singlePunch: true, inOnly: true,
        calc: [...lines, IN_ONLY_NOTE]};
      return {...base, status: 'MP', tone: '', ...(pressed ? {onePunch: pressed} : {}), box: [`${p.time} ${p.kind}`.trim(), short + (dayAlone.length > 1 ? ` +${dayAlone.length - 1}` : '')], calc: [...lines, '→ MP']};
    }
    if (dayDuties.length) {
      const sum = dayDuties.length > 1 ? [`Total = ${dayDuties.map(d => hm(d.minutes)).join(' + ')} = ${hm(minutes)}`] : [];
      const wrongKey = dayDuties.find(d => d.wrongKey)?.wrongKey;
      const marked = extra.length + dayAlone.length > 0 || Boolean(wrongKey) || dayDuties.some(d => d.changeoverKeys || d.sharedPunch || d.reversedKeys);
      // marked carries wrongKey ('In' | 'Out') when the dot is for Rule 5d, so the screen can say why.
      const mark = marked ? {marked: true, ...(wrongKey ? {wrongKey} : {})} : {};
      // Rule 11: firstLast tells Rectification and Final Report that the date is P by the 5 Dec 2026 hard rule.
      const hard = date >= FIRST_LAST_FROM, byRule = {...(hard && dayDuties.some(d => d.firstLast) ? {firstLast: true} : {}),
        ...(dayDuties.some(d => d.nightKept) ? {nightKept: true} : {}), ...(dayDuties.some(d => d.changeover && d.nightKept) ? {changeoverNight: true} : {}),
        ...(dayDuties.some(d => d.reversedKeys) ? {reversedKeys: true} : {})};
      if (hours === null) return {...base, status: 'HM', tone: '', calc: [...lines, ...sum, '= ' + hm(minutes) + ', WH missing in Employee Master → Hours missing']};
      // Rule 5c: a duty of more than 16:00 makes the date P (violet).
      if (dayDuties.some(d => d.long)) return {...base, status: 'P', tone: 'violet', ...mark, ...byRule,
        calc: [...lines, ...sum, `= ${hm(minutes)}, In → Out more than 16:00, WH ${whText(hours)} → P (violet: over 16 h)`]};
      const rated = rateMinutes(minutes, hours);
      const sameKeyAmPm = dayDuties.some(d => d.sameKeyAmPm);
      // Rule 5e: AM→PM with the same key is accepted only when the normal WH rating reaches P. A shorter wrong-key
      // span remains MP for Rectification; Rule 11 must not upgrade it merely because it has two punches.
      if (sameKeyAmPm && rated.status !== 'P') return {...base, status: 'MP', tone: '', ...mark,
        box: [`${hm(minutes)} h between AM and PM punches`, `P from ${hm(pLimitMinutes(hours))} h`],
        calc: [...lines, ...sum, `= ${hm(minutes)}, WH ${whText(hours)}, same-key AM → PM below the P limit → MP`]};
      // Rule 12 (owner, 15 Dec 2026): night shift ended this morning, day shift In by 01:00 PM → P, light purple dashed.
      // Rule 13: a keys-reversed day shift starts with last night's Out; it is not a roster change.
      const change = hard && !dayDuties.some(d => d.reversedKeys || d.sharedMorning) ? rosterChangeOf(date, duties, dayDuties) : null;
      if (change?.within) return {...base, status: 'P', tone: 'roster', ...mark, ...byRule, rosterChange: true,
        calc: [...lines, ...sum, `= ${hm(minutes)}, WH ${whText(hours)}`, `Roster change: night duty ended ${dayLabel(date)} ${clock(change.night.out.at)}, day shift In ${clock(change.day.in.at)}, by 01:00 PM (4 h concession) → P`]};
      if (change) lines.push(`Roster change day, but the day shift In ${clock(change.day.in.at)} is after 01:00 PM: no concession`);
      // Rule 11 (owner, 5 Dec 2026): from 1 Nov 2026 an In and an Out make the date P whatever the hours; short hours are orange.
      if (hard && rated.status !== 'P' && !sameKeyAmPm) return {...base, status: 'P', tone: 'orange', ...mark, firstLast: true,
        calc: [...lines, ...sum, `= ${hm(minutes)}, WH ${whText(hours)} → P (orange: hours short; ${FIRST_LAST_NOTE})`]};
      // Rule 5a (dates before 1 Nov 2026): an unmatched punch and hours below the P limit → MP. Rule 5b: only the same key pressed again → rated as usual.
      if (dayAlone.length && rated.status !== 'P') return {...base, status: 'MP', tone: '', box: [`${hm(minutes)} h only`, `P from ${hm(pLimitMinutes(hours))} h`],
        calc: [...lines, ...sum, `= ${hm(minutes)}, WH ${whText(hours)}, below the P limit with an extra or unmatched punch → MP`]};
      return {...base, ...rated, ...mark, ...byRule, calc: [...lines, ...sum, `= ${hm(minutes)}, WH ${whText(hours)} → ${rated.status}${rated.tone === 'orange' ? ' (orange: hours short)' : ''}`]};
    }
    if (machineDays.has(date)) return {...base, status: 'A', tone: '', calc: ['No punch of this person; the machine has other punches this day → A']};
    return {...base, status: 'DO', tone: '', calc: ['No punch on the machine this day (device outage) → DO']};
  });
}

/** Biometric Exception Master (owner, 28 Nov 2026): a day on the list is Present with no punch asked, whatever the punches say.
    The punches, duties and the calculation of the day stay, with one more line that says why it is P. */
export const EXCEPTION_NOTE = 'On the Biometric Exception Master: no punch needed → P';
export function exemptDay(day) {
  const {box, marked, wrongKey, firstLast, onePunch, ...rest} = day;
  return {...rest, status: 'P', tone: 'green', exception: true, calc: [...(day.calc || []).filter(line => !/^→ MP$/.test(line)), EXCEPTION_NOTE]};
}

/** The totals of one person's days: counts per status (orange P apart; violet and roster change P count as P) and the minutes worked. */
export function totals(days) {
  const out = {P: 0, POrange: 0, HD: 0, A: 0, MP: 0, DO: 0, HM: 0, minutes: 0};
  for (const d of days) {
    if (d.status === 'P' && d.tone === 'orange') out.POrange++; else if (d.status in out) out[d.status]++;
    out.minutes += d.minutes || 0;
  }
  return out;
}

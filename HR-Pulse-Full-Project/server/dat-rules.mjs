/* Attendance from DAT: Final Rules (owner, 28 Nov 2026; "Attendance-DAT-Final-Rules.pdf").
   Mool niyam: the system never guesses. Every status comes only from the .DAT punches and the Employee Master
   WORKING HOURS, and every status carries its calculation. A punch that cannot be paired is MP, for HR to correct.

   Rule 1  every valid line is kept to the second with its key (dat-import.mjs); a day shows its original punches.
   Rule 2  duty = an In followed directly by an Out at most 16:00 later; the duty belongs to the In date.
   Rule 3  hours = Out − In in whole minutes (seconds dropped, never rounded up); duties of one date are added.
   Rule 4  status, top down: ≥ WH − 1 h → P (green); ≥ WH/2 + 1 h → P (orange); ≥ WH/2 → HD; else A (hours shown).
   Rule 5  no pair → MP: In with no Out after it, Out with no In before it, two Ins in a row (the first is alone),
           Out more than 16:00 after the In. MP is on the date of the punch left alone.
   Rule 6  no punch of the person that day: A when the machine has other punches that day, DO when it has none.
   Rule 7  WH only from Employee Master; blank → "Hours missing" (HM), never inferred.
   Rule 8  an ID not in Employee Master goes to the Unknown ID list with its punch count, without a status.
   Rule 9  every day shows its calculation, e.g. "1 Nov 08:01 PM → 2 Nov 08:03 AM = 12:02 h, WH 12 → P".
   Rule 10 calculated on date + 24 h time; shown with AM/PM always, and with the date when the Out is on a later day.
   This module is pure: no database, so every rule is tested on its own (dat-rules.test.mjs). */

export const MAX_DUTY_MINUTES = 16 * 60;
export const isIn = key => key === '0' || key === '4';
export const isOut = key => key === '1' || key === '5';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const seconds = at => Date.parse(at.replace(' ', 'T') + 'Z') / 1000;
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
 * Returns the duties (date of the In, whole minutes) and the punches left alone (MP), each with the reason.
 */
export function pairPunches(punches) {
  const list = [...punches].sort((a, b) => a.at.localeCompare(b.at) || String(a.key).localeCompare(String(b.key)));
  const duties = [], alone = [];
  let i = 0;
  while (i < list.length) {
    const p = list[i], next = list[i + 1];
    if (isIn(p.key) && next && isOut(next.key)) {
      const minutes = Math.floor((seconds(next.at) - seconds(p.at)) / 60);
      if (seconds(next.at) - seconds(p.at) <= MAX_DUTY_MINUTES * 60) {
        duties.push({date: p.at.slice(0, 10), in: p, out: next, minutes});
        i += 2;
        continue;
      }
      alone.push({date: p.at.slice(0, 10), punch: p, reason: `Out ${hm(minutes)} later, more than 16:00`});
      i += 1;
      continue;
    }
    const reason = isIn(p.key)
      ? (next && isIn(next.key) ? 'another In follows, no Out' : 'no Out after it')
      : isOut(p.key) ? 'no In before it' : `key ${p.key || 'blank'} is neither In nor Out`;
    alone.push({date: p.at.slice(0, 10), punch: p, reason});
    i += 1;
  }
  return {duties, alone};
}

/** Rule 4: the status for these minutes against WH hours. tone: 'green' | 'orange' | '' (normal). */
export function rateMinutes(minutes, wh) {
  if (minutes >= (wh - 1) * 60) return {status: 'P', tone: 'green'};
  if (minutes >= wh * 30 + 60) return {status: 'P', tone: 'orange'};
  if (minutes >= wh * 30) return {status: 'HD', tone: ''};
  return {status: 'A', tone: ''};
}

const dutyText = d => {
  const sameDay = d.out.at.slice(0, 10) === d.in.at.slice(0, 10);
  return `${dayLabel(d.in.at.slice(0, 10))} ${clock(d.in.at)} → ${sameDay ? '' : dayLabel(d.out.at.slice(0, 10)) + ' '}${clock(d.out.at)} = ${hm(d.minutes)}`;
};
const punchText = p => `${dayLabel(p.at.slice(0, 10))} ${clock(p.at)} ${isIn(p.key) ? 'In' : isOut(p.key) ? 'Out' : 'key ' + (p.key || 'blank')}`;

/**
 * One person's days. dates: the report's dates; wh: Employee Master working hours (null when blank);
 * machineDays: Set of 'YYYY-MM-DD' on which a machine the person used has any punch (Rule 6).
 * The punches should start a day before the first date and end a day after the last, so a night duty pairs.
 */
export function rateDays({punches, dates, wh, machineDays}) {
  const {duties, alone} = pairPunches(punches);
  const hours = Number.isFinite(wh) && wh > 0 ? wh : null;
  return dates.map(date => {
    const own = punches.filter(p => p.at.slice(0, 10) === date).sort((a, b) => a.at.localeCompare(b.at));
    const dayDuties = duties.filter(d => d.date === date), dayAlone = alone.filter(a => a.date === date);
    const minutes = dayDuties.reduce((sum, d) => sum + d.minutes, 0);
    const base = {date, punches: own.map(p => ({at: p.at, key: p.key, machine: p.machine || '', time: clock(p.at), kind: isIn(p.key) ? 'In' : isOut(p.key) ? 'Out' : ''})),
      duties: dayDuties.map(d => ({in: d.in.at, out: d.out.at, minutes: d.minutes, inTime: clock(d.in.at), outTime: (d.out.at.slice(0, 10) === date ? '' : dayLabel(d.out.at.slice(0, 10)) + ' ') + clock(d.out.at)})),
      minutes};
    // Rule 5: any punch of this date left alone makes the date MP. The duties of the date are still listed in the calculation.
    if (dayAlone.length) return {...base, status: 'MP', tone: '',
      calc: [...dayDuties.map(dutyText), ...dayAlone.map(a => `${punchText(a.punch)} → (${a.reason})`), '→ MP']};
    if (dayDuties.length) {
      const sum = dayDuties.length > 1 ? [`Total = ${dayDuties.map(d => hm(d.minutes)).join(' + ')} = ${hm(minutes)}`] : [];
      if (hours === null) return {...base, status: 'HM', tone: '', calc: [...dayDuties.map(dutyText), ...sum, '= ' + hm(minutes) + ', WH missing in Employee Master → Hours missing']};
      const rated = rateMinutes(minutes, hours);
      return {...base, ...rated, calc: [...dayDuties.map(dutyText), ...sum, `= ${hm(minutes)}, WH ${whText(hours)} → ${rated.status}${rated.tone === 'orange' ? ' (orange: hours short)' : ''}`]};
    }
    if (machineDays.has(date)) return {...base, status: 'A', tone: '', calc: ['No punch of this person; the machine has other punches this day → A']};
    return {...base, status: 'DO', tone: '', calc: ['No punch on the machine this day (device outage) → DO']};
  });
}

/** The totals of one person's days: counts per status (orange P apart) and the minutes worked. */
export function totals(days) {
  const out = {P: 0, POrange: 0, HD: 0, A: 0, MP: 0, DO: 0, HM: 0, minutes: 0};
  for (const d of days) {
    if (d.status === 'P' && d.tone === 'orange') out.POrange++; else if (d.status in out) out[d.status]++;
    out.minutes += d.minutes || 0;
  }
  return out;
}

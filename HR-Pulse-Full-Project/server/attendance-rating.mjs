/* Employee attendance card and rating (owner, 1 Dec 2026): Attendance Management › Biometric Attendance, a click on a name.
   Month by month since the software started (1 Nov 2026), the person's duties and a rating out of 100:
     Attendance 60: full day 1, hours short ¾, half day ½, absent / miss punch 0, out of 26 duties a month.
     Hours 25:      hours worked on the days with a duty, against WH (Employee Master working hours) on each of those days.
     Punch 15:      3 marks off for each miss punch or wrong-key day of the month, down to 0.
   A locked Final Report day counts as locked (after HR's corrections); other days as biometric shows them, marked not final.
   My calls, told to the owner: a device outage day (no punch on the machine) is taken out of the 26; On duty counts as a full
   day; weekly off, holiday and leave count as no duty (26 already leaves about 4 days off a month); with WH blank the hours
   part is left out and the other 75 marks are scaled to 100; a punch-discipline lapse still counts after HR corrects it. */

export const RATING_START = '2026-11-01';
export const DUTIES_A_MONTH = 26;
export const MARKS = {attendance: 60, hours: 25, punch: 15};
export const PUNCH_MARKS_OFF = 3;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const monthEnd = month => dayAfter(dayAfter(month + '-28', 4).slice(0, 7) + '-01', -1);
const round1 = value => Math.round(value * 10) / 10;

/** The months from start to today, each as {month:'YYYY-MM', label, from, to, monthDays}; the newest `limit` months only. */
export function ratingMonths(start, today, limit = 24) {
  if (!start || !today || today < start) return [];
  const out = [];
  for (let m = start.slice(0, 7); m <= today.slice(0, 7); m = dayAfter(monthEnd(m), 1).slice(0, 7)) {
    const end = monthEnd(m);
    out.push({month: m, label: `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`, from: start > m + '-01' ? start : m + '-01', to: today < end ? today : end, monthDays: Number(end.slice(8))});
  }
  return out.slice(-limit);
}

/** What a day counts for. day: {status, tone, minutes, wrongKey, exception, final}: status/tone from biometric, final the locked
    Final Report status ('' when not locked). Returns {kind, credit, outage, lapse}. */
export function dayCredit(day) {
  const bio = day.status, final = day.final || '';
  const lapse = bio === 'MP' || Boolean(day.wrongKey);
  const shortBio = bio === 'P' && day.tone === 'orange';
  if (final) {
    if (final === 'DO') return {kind: 'outage', credit: 0, outage: true, lapse};
    if (final === 'P*') return {kind: 'full', credit: 1, outage: false, lapse};
    if (final === 'P') return shortBio ? {kind: 'short', credit: 0.75, outage: false, lapse} : {kind: 'full', credit: 1, outage: false, lapse};
    if (final === 'OD') return {kind: 'full', credit: 1, outage: false, lapse};
    if (final === 'HD') return {kind: 'half', credit: 0.5, outage: false, lapse};
    if (final === 'HM') return {kind: 'full', credit: 1, outage: false, lapse};
    if (final === 'MP') return {kind: 'miss', credit: 0, outage: false, lapse};
    if (['WO', 'PH', 'PL', 'L', 'CO'].includes(final)) return {kind: 'off', credit: 0, outage: false, lapse};
    return {kind: 'absent', credit: 0, outage: false, lapse};
  }
  if (bio === 'DO') return {kind: 'outage', credit: 0, outage: true, lapse};
  if (bio === 'P') return shortBio ? {kind: 'short', credit: 0.75, outage: false, lapse} : {kind: 'full', credit: 1, outage: false, lapse};
  if (bio === 'HD') return {kind: 'half', credit: 0.5, outage: false, lapse};
  if (bio === 'HM') return {kind: 'full', credit: 1, outage: false, lapse};
  if (bio === 'MP') return {kind: 'miss', credit: 0, outage: false, lapse};
  return {kind: 'absent', credit: 0, outage: false, lapse};
}

/** One month: counts and the rating. days: every date of the month range (see dayCredit); wh: working hours or null;
    monthDays: days in the calendar month (the 26 is shared out over them when the range is part of a month). */
export function rateMonth({days, wh, monthDays}) {
  const count = {full: 0, short: 0, half: 0, absent: 0, miss: 0, outage: 0, off: 0, lapses: 0, notFinal: 0, minutes: 0};
  let credit = 0, dutyDays = 0;
  for (const d of days) {
    const c = dayCredit(d);
    count[c.kind]++;
    credit += c.credit;
    if (c.lapse) count.lapses++;
    if (!d.final) count.notFinal++;
    const minutes = Number(d.minutes) || 0;
    count.minutes += minutes;
    if (minutes > 0) dutyDays++;
  }
  const duties = count.full + count.short + count.half;
  const base = round1(DUTIES_A_MONTH * Math.max(0, days.length - count.outage) / (monthDays || 30));
  const hours = Number.isFinite(wh) && wh > 0 ? wh : null;
  const attendance = base > 0 ? MARKS.attendance * Math.min(1, credit / base) : null;
  const hoursPart = attendance === null || hours === null ? null : dutyDays ? MARKS.hours * Math.min(1, count.minutes / (hours * 60 * dutyDays)) : 0;
  const punch = attendance === null ? null : Math.max(0, MARKS.punch - PUNCH_MARKS_OFF * count.lapses);
  const score = attendance === null ? null : hoursPart === null ? Math.round((attendance + punch) * 100 / (MARKS.attendance + MARKS.punch)) : Math.round(attendance + hoursPart + punch);
  return {...count, duties: duties, credit: round1(credit), base,
    marks: attendance === null ? null : {attendance: round1(attendance), hours: hoursPart === null ? null : round1(hoursPart), punch}, score};
}

/** The rating over every month: each month's score weighted by its share of the 26 (a part month weighs less). */
export function overallScore(months) {
  const rated = months.filter(m => m.score !== null && m.base > 0);
  const weight = rated.reduce((sum, m) => sum + m.base, 0);
  return weight ? Math.round(rated.reduce((sum, m) => sum + m.score * m.base, 0) / weight) : null;
}

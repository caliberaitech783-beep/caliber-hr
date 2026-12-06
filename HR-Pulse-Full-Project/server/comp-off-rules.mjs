// C-Off (Compensatory Off) rules, owner 2 Dec 2026 ("Create a compensation off for staff of head office and regional
// office and also for ob staff"; the roster character is C; a weekly off worked gives a C-off; it is taken on another
// working day within 60 days, else it lapses; the day taken counts as present). Pure functions, used by comp-off.mjs, the
// attendance register and the tests. The database and the routes are in comp-off.mjs.
import {dayOfWeek} from './weekly-off.mjs';

/** A C-off must be taken on or before the date worked + 60 days; after that it lapses. */
export const COMP_OFF_VALID_DAYS = 60;
/** The credits screen shows the weekly offs of the last 90 days (the 60 valid days and the 30 before, as lapsed). */
export const COMP_OFF_LOOKBACK_DAYS = 90;
export const WORK_DONE_MIN = 5, WORK_DONE_MAX = 500, REASON_MIN = 5;

export const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
export const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const expiresOn = worked => addDays(worked, COMP_OFF_VALID_DAYS);

/** The register's mark of an approved C-off: C for a full day, HC for a half day; '' for none. */
export const compOffMark = compOff => !compOff ? '' : Number(compOff.part) === 0.5 ? 'HC' : 'C';

/** The approved C-off days the attendance register reads: $1 employee numbers, $2 from, $3 to. */
export const COMP_OFF_DAYS_SQL = `SELECT employee_number AS number,to_char(off_day,'YYYY-MM-DD') AS date,part::float8 AS part FROM hr_comp_offs
  WHERE status='APPROVED' AND employee_number=ANY($1::text[]) AND off_day BETWEEN $2::date AND $3::date`;

/** What a day's attendance earns on a weekly off: P (also P*, Final Report) a full C-off, HD half. */
export const earnedBy = status => ['P', 'P*'].includes(String(status || '').trim().toUpperCase()) ? 1 : String(status || '').trim().toUpperCase() === 'HD' ? 0.5 : 0;

/**
 * The C-offs a person earned: every date in [from, to] that is the person's weekly off and on which the attendance says
 * P or HD. attendance: Map date → {status, source}; a locked Final Report day comes first (the caller merges).
 * Returns [{worked, days, expires, source}] newest first.
 */
export function earnedCredits({weekday, from, to, attendance}) {
  if (weekday == null || !isDate(from) || !isDate(to) || to < from) return [];
  const credits = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (dayOfWeek(date) !== weekday) continue;
    const day = attendance.get(date), days = earnedBy(day?.status);
    if (days) credits.push({worked: date, days, expires: expiresOn(date), source: day.source || ''});
  }
  return credits.reverse();
}

/**
 * Credits with what the forms used: forms [{workedDay, part, status}] (PENDING reserves, APPROVED uses).
 * Each credit gets used, reserved, left and state: available | used | requested | lapsed.
 */
export function creditBalance(credits, forms, today) {
  return credits.map(credit => {
    const mine = forms.filter(form => form.workedDay === credit.worked);
    const used = mine.filter(form => form.status === 'APPROVED').reduce((sum, form) => sum + Number(form.part), 0);
    const reserved = mine.filter(form => form.status === 'PENDING').reduce((sum, form) => sum + Number(form.part), 0);
    const left = Math.max(0, credit.days - used - reserved);
    const state = used >= credit.days ? 'used' : left <= 0 ? 'requested' : credit.expires < today ? 'lapsed' : 'available';
    return {...credit, used, reserved, left, state};
  });
}

/** The balance in figures: available (not lapsed), waiting, taken, lapsed. */
export function balanceTotals(balance) {
  const round = n => Math.round(n * 10) / 10;
  return {
    available: round(balance.filter(c => c.state === 'available').reduce((s, c) => s + c.left, 0)),
    waiting: round(balance.reduce((s, c) => s + c.reserved, 0)),
    taken: round(balance.reduce((s, c) => s + c.used, 0)),
    lapsed: round(balance.filter(c => c.state === 'lapsed').reduce((s, c) => s + c.left, 0)),
  };
}

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const dmy = date => date.split('-').reverse().join('-');
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A C-off form checked against the person's credits. input {workedDay, offDay, part, workDone, noOvertime};
 * credit: the balance line of workedDay (or undefined); weekday: the person's weekly off; holiday: the holiday's name
 * on offDay ('' none); clash: a leave / OD / C-off on offDay ('' none). Returns the clean form or throws the first problem.
 */
export function checkCompOffForm(input, {credit, weekday, today, holiday = '', clash = ''}) {
  const workedDay = String(input?.workedDay || ''), offDay = String(input?.offDay || ''), part = Number(input?.part);
  const workDone = String(input?.workDone ?? '').replace(/\s+/g, ' ').trim();
  if (!isDate(workedDay)) throw fail('Choose the weekly off you worked (the C-off to take).');
  if (!credit) throw fail(`No C-off was earned on ${dmy(workedDay)}: the attendance does not show that weekly off as worked.`, 409);
  if (!isDate(offDay)) throw fail('Choose the C-off date.');
  if (![1, 0.5].includes(part)) throw fail('Choose full day or half day.');
  if (workDone.length < WORK_DONE_MIN || workDone.length > WORK_DONE_MAX || workDone.includes('\0')) throw fail(`Write the work done on the weekly off (${WORK_DONE_MIN} to ${WORK_DONE_MAX} letters).`);
  if (input?.noOvertime !== true) throw fail('Confirm that no overtime was claimed for the day worked.');
  if (offDay < today) throw fail('A C-off is applied in advance: the C-off date cannot be before today.');
  if (offDay <= workedDay) throw fail('The C-off date must be after the day worked.');
  if (offDay > credit.expires) throw fail(`This C-off lapses after ${dmy(credit.expires)} (${COMP_OFF_VALID_DAYS} days from ${dmy(workedDay)}). Choose a date on or before it.`, 409);
  if (weekday != null && dayOfWeek(offDay) === weekday) throw fail(`${dmy(offDay)} is a ${DAY_NAMES[weekday]}, the weekly off. Take the C-off on a working day.`, 409);
  if (holiday) throw fail(`${dmy(offDay)} is a holiday (${holiday}). Take the C-off on a working day.`, 409);
  if (clash) throw fail(`${dmy(offDay)} already has ${clash}.`, 409);
  if (part > credit.left) throw fail(`Only ${credit.left === 0.5 ? 'half a day is' : credit.left + ' day is'} left on the C-off of ${dmy(workedDay)}.`, 409);
  return {workedDay, offDay, part, workDone};
}

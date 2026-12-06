// Weekly Off of a person (owner, 2 Dec 2026: "weekoff according to the user mentioned in his master. it can be any day").
// Employee Master › Weekly Off holds one day of the week per line (data.weeklyOff, "Sunday" … "Saturday", or blank).
// Blank: an office person keeps Sunday (offices take Sunday off); anybody else has no weekly off (sites run 7 days).
// The attendance register marks the day WO (paid) when the person does not work it, and the C-Off module (comp-off.mjs)
// gives a C-off for a weekly off worked.
export const WEEK_DAYS = Object.freeze(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
const SHORT = WEEK_DAYS.map(day => day.slice(0, 3).toUpperCase());

/** "Sunday", "sun", "SUN.", " Wednesday " → the day's full name; '' for blank; null for anything else. */
export function weeklyOffValue(value) {
  const text = String(value ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!text) return '';
  const index = WEEK_DAYS.findIndex(day => day.toUpperCase() === text);
  if (index >= 0) return WEEK_DAYS[index];
  const short = SHORT.indexOf(text.slice(0, 3));
  // Only the day's own short forms: SUN, SUND, TUES, WED, WEDS, THU, THUR, THURS, FRI, SAT.
  if (short >= 0 && WEEK_DAYS[short].toUpperCase().startsWith(text)) return WEEK_DAYS[short];
  if (/^(TUES|WEDS|THURS?)$/.test(text)) return WEEK_DAYS[SHORT.indexOf(text.slice(0, 3))];
  return null;
}

/** The weekly off as a day number (0 Sunday … 6 Saturday): the person's own, else Sunday at an office, else null. */
export function weeklyOffDay(value, office = false) {
  const day = weeklyOffValue(value);
  if (day) return WEEK_DAYS.indexOf(day);
  return office ? 0 : null;
}

/** The day number of a date 'YYYY-MM-DD' (0 Sunday). */
export const dayOfWeek = date => new Date(Date.parse(date + 'T00:00:00Z')).getUTCDay();

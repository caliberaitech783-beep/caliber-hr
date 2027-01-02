/* Biometric Attendance › Final Attendance Roster (owner, 29 Nov 2026, "Option A (sirf view)"): one line per employee and one
   mark per day for a site and month, read only.
   - Drivers and operators: Pulse-II's Roster 1 as Pulse-II has it (trip cards of the days the Directors locked, PH-W, OD, VTC,
     OT days, payable days), live or as locked for salary (attendance/mis/final-roster).
   - Other staff: HR Pulse's Final Report (biometric with Rectification, leave, comp off, OD, PH, WO; attendance/dat/final).
   Marking final and the salary lock stay in Pulse-II; nothing here writes attendance. */

export type MisDay = {mark: string; note: string; ot: number};
export type MisPerson = {number: string; employeeId: string; name: string; designation: string; days: Record<string, MisDay>;
  counts: Record<string, number>; payableDays: number; otDays: number; phWorkedDays: number};
export type MisRoster1 = {site: string; siteKey: string; month: string; monthLabel: string; today: string; days: string[]; pendingDates: string[];
  holidays: {date: string; name: string}[]; locked: boolean; state: {roster1: unknown; roster2: unknown; lockedAt: string | null; lockedBy: string};
  people: MisPerson[]; summary: {drivers: number; pendingDays: number; payableDays: number; otDays: number}};
export type StaffDay = {date: string; code: string; bio: string; manual: string; minutes: number; remark: string};
export type StaffPerson = {key: string; code: string; name: string; designation: string; department: string; days: StaffDay[]};
export type StaffReport = {site: string; from: string; to: string; dates: string[]; locks: {day: string; by: string; at: string}[]; people: StaffPerson[]};

export type Category = 'driver' | 'staff';
export type Totals = {present: number; leave: number; od: number; ph: number; vtc: number; absent: number; open: number};
export type Line = {key: string; code: string; name: string; designation: string; category: Category;
  days: Record<string, {mark: string; note: string}>; totals: Totals; payableDays: number | null; otDays: number | null};

export const CATEGORY_LABEL: Record<Category, string> = {driver: 'Driver / Operator', staff: 'Other staff'};

/** CMPL123 = CMLL123 = 123: one person whatever the prefix. */
export const personNumber = (code: string) => String(code || '').trim().toUpperCase().replace(/^(CMPL|CMLL)/, '').replace(/^0+(?=\d)/, '');

export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({length: last}, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** The months the roster has: November 2026 (the first month of Pulse-II's roster) to the current month. */
export function rosterMonths(today: string) {
  const out: string[] = [];
  for (let month = '2026-11'; month <= today.slice(0, 7);) {
    out.push(month);
    const [y, m] = month.split('-').map(Number);
    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return out;
}
export const monthName = (month: string) => new Date(month + '-01T00:00:00Z').toLocaleDateString('en-IN', {month: 'long', year: 'numeric', timeZone: 'UTC'});

/** The other staff dates to read: the month, up to today. Empty when the month has not started. */
export function staffRange(month: string, today: string) {
  const days = monthDays(month), to = days[days.length - 1] < today ? days[days.length - 1] : today;
  return days[0] > to ? null : {from: days[0], to};
}

/** Totals of a line from its marks. HD is half present and half absent; MP counts absent, as in the Final Report. */
export function lineTotals(marks: string[]): Totals {
  const t: Totals = {present: 0, leave: 0, od: 0, ph: 0, vtc: 0, absent: 0, open: 0};
  for (const m of marks) {
    if (m === 'P' || m === 'P*' || m === 'PH-W') t.present++;
    else if (m === 'HD') { t.present += 0.5; t.absent += 0.5; }
    else if (m === 'L' || m === 'CO') t.leave++;
    else if (m === 'OD') t.od++;
    else if (m === 'PH' || m === 'WO') t.ph++;
    else if (m === 'VTC') t.vtc++;
    else if (m === 'A' || m === 'MP' || m === 'LWP') t.absent++;
    else if (m === '?' || m === 'DO' || m === 'HM') t.open++;
  }
  return t;
}

/**
 * One roster from both parts. A person on Pulse-II's Roster 1 (on a trip card of the site in the month, or a driver /
 * operator) is shown there only, as Pulse-II judges for salary; the same person in HR's other staff is left out (counted).
 */
export function mergeFinalRoster(month: string, roster1: MisRoster1 | null, staff: StaffReport | null) {
  const dates = monthDays(month), drivers = new Set<string>(), lines: Line[] = [];
  for (const p of roster1?.people || []) {
    drivers.add(personNumber(p.employeeId || p.number));
    const days = Object.fromEntries(dates.map(date => [date, {mark: p.days[date]?.mark || '', note: p.days[date]?.note || ''}]));
    lines.push({key: 'D:' + p.number, code: p.employeeId, name: p.name, designation: p.designation, category: 'driver', days,
      totals: lineTotals(dates.map(d => days[d].mark)), payableDays: p.payableDays, otDays: p.otDays});
  }
  let onTripCard = 0;
  for (const p of staff?.people || []) {
    if (drivers.has(personNumber(p.code))) { onTripCard++; continue; }
    const of = new Map(p.days.map(d => [d.date, d]));
    const days = Object.fromEntries(dates.map(date => {
      const d = of.get(date);
      return [date, {mark: d?.code || '', note: d ? [`Bio ${d.bio || '—'}, manual ${d.manual || '—'}`, d.remark].filter(Boolean).join(' · ') : ''}];
    }));
    lines.push({key: 'S:' + p.key, code: p.code, name: p.name, designation: p.designation, category: 'staff', days,
      totals: lineTotals(dates.map(d => days[d].mark)), payableDays: null, otDays: null});
  }
  lines.sort((a, b) => (a.category === b.category ? 0 : a.category === 'driver' ? -1 : 1) || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  const staffLocked = new Set(staff?.locks.map(l => l.day) || []);
  return {dates, lines, onTripCard, drivers: lines.filter(l => l.category === 'driver').length, staff: lines.filter(l => l.category === 'staff').length,
    staffDays: staff?.dates.length || 0, staffLocked: staff ? staff.dates.filter(d => staffLocked.has(d)).length : 0};
}

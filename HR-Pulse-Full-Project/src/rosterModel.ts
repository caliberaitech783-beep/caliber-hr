/* Attendance roster: trip card line against biometric line (owner, 22 Nov 2026).
   Every employee has two lines in the monthly roster: "Trip Card" (MIS trip cards / log books: a saved card is
   Present, whatever its hours) and "Bio Matric" (biometric punches, the server register). Weekly off, holiday,
   leave, comp off and OD come from the HR records and are shown on both lines. The last column,
   "Diff. of Trip Card and Bio-matric", counts the days the two lines disagree; pressing it lists those days. */
import {DEFAULT_POLICY, type AttendancePolicy} from '../server/attendance-policy.mjs';
import {sameSite} from '../server/site-match.mjs';
import type {AttendanceRow} from './misAttendanceModel';
import type {RegisterDay, RegisterRow} from './AttendanceRegister';

export type TripDuty = {shift: string; site: string; equipment: string; time: string; output: string; status: string; verification: string; code: string; cards: string[]};
/** MIS card sources → the card names HR uses: VLB trip card, ELB job card, LMV vehicle log book. */
export const CARD_TYPES: [string, string][] = [['Trip card', 'VLB'], ['Job card', 'ELB'], ['Vehicle logbook', 'LMV']];
export const cardTypes = (sources: string[]) => CARD_TYPES.filter(([source]) => sources.includes(source)).map(([, card]) => card);
/** HR site names and MIS site names are written differently ("Jayant" / "Jayant OB"). One rule, shared with the server
    (server/site-match.mjs), which leaves the other sites out of a day's trip cards with it. */
export {sameSite};
/** The roster's dates in week-long pieces, so each MIS trip card request stays well inside the time limit. */
export function weekPieces(from: string, to: string) {
  const pieces: {from: string; to: string}[] = [];
  const day = 86_400_000;
  for (let start = Date.parse(from + 'T00:00:00Z'); start <= Date.parse(to + 'T00:00:00Z'); start += 7 * day) {
    const end = Math.min(start + 6 * day, Date.parse(to + 'T00:00:00Z'));
    pieces.push({from: new Date(start).toISOString().slice(0, 10), to: new Date(end).toISOString().slice(0, 10)});
  }
  return pieces;
}
export type TripDay = {date: string; code: string; duties: TripDuty[]};
/** One trip card person's HR calendar (server loadHrCalendar): each day's H, L, CO, OD, WO or '' (A when past). */
export type HrCalendarRow = {code: string; name: string; site: string; department: string; designation: string; days: {date: string; calendar: string; note: string}[]};
export type Mismatch = {date: string; trip: string; bio: string; reason: string; tripDetail: string; bioDetail: string};
export type RosterGroup = {
  key: string; code: string; name: string; site: string; department: string; designation: string; shift: string; exempt: boolean;
  /** Biometric register line; undefined when the employee has no linked biometric ID. */
  bio?: RegisterRow;
  bioCodes: Record<string, string>;
  tripCodes: Record<string, string>;
  tripDays: Record<string, TripDay>;
  hasTripCards: boolean;
  mismatches: Mismatch[];
  pending: number;
  /** Biometric by site: the machines and IDs punched on, and false for a machine ID not linked to an employee. */
  machines: string[];
  linked: boolean;
  /** The public holidays HR set for this person's site in the roster's dates (from the register's HR calendar) that the
      PH rule applies to: a driver's or operator's only (owner, 28 Nov 2026); empty for everyone else. */
  holidays?: string[];
};

// VTC: an approved OD request of duty type VTC training (server vtc-duty.mjs): shown, never paid (owner's rule in Pulse-II).
const CALENDAR = new Set(['WO', 'H', 'PL', 'L', 'CO', 'C', 'HC', 'OD', 'VTC']);
// SH (short hours) and HM (working hours missing): working-hours rules, the person came; HR decides the pay.
const WORKED = new Set(['P', 'HD', 'IN', 'MP', 'SH', 'HM']);
const RANK: Record<string, number> = {P: 3, HD: 2, A: 1};
const normal = (value?: string) => String(value || '').trim().toUpperCase();
const identityNumber = (value?: string) => {
  const digits=normal(value).match(/\d+$/)?.[0]||'';
  return digits.replace(/^0+(?=\d)/,'');
};
const identityName = (value?: string) => normal(value).replace(/[^A-Z0-9]+/g,'');
const hm = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(11, 16);
const hoursText = (minutes: number | null) => minutes == null ? '' : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
const LABEL: Record<string, string> = {P: 'Present', HD: 'Half day', A: 'Absent', WO: 'Weekly off', H: 'Holiday', CO: 'Comp off', C: 'C-off taken (paid as present)', HC: 'Half day C-off', PL: 'Paid leave (approved)', L: 'Leave not approved / unpaid type (not paid)', OD: 'On duty', VTC: 'VTC training (not paid)', MP: 'Miss punch', IN: 'In, no Out yet', '?': 'Trip card not verified yet', '': 'No record'};
export const codeLabel = (code: string) => LABEL[code] ?? code;
/** A driver or operator by department or designation (the same test as Other Staff Biometric, which leaves them out). */
export const isDriverOperator = (group: {department?: string; designation?: string}) => /(driver|operator)/i.test(`${group.department || ''} ${group.designation || ''}`);

/** A trip card duty: a saved VLB / ELB / LMV card (trip card punched) marks the driver or operator Present, whatever
    its hours (owner, 23 Nov 2026: the 4-hour half day rule no longer applies to trip cards). Absent only when HR marks it. */
export function tripDutyCode(row: AttendanceRow): string {
  if (row.status === 'Absent') return 'A';
  if (!row.verified || row.status === 'Pending') return '?';
  return 'P';
}

const dayCode = (duties: TripDuty[]) => {const verified = duties.filter(d => d.code !== '?'); return verified.length ? verified.map(d => d.code).sort((a, b) => (RANK[b] || 0) - (RANK[a] || 0))[0] : '?';};
/** One code per employee and date from that day's trip card duties (best duty wins; any unverified duty with no verified one is "?"). */
export function tripCardDays(rows: AttendanceRow[]) {
  const byEmployee = new Map<string, {name: string; site: string; designation: string; days: Record<string, TripDay>}>();
  for (const row of rows) {
    const key = normal(row.caliberCode || row.employeeId);
    if (!key) continue;
    const person = byEmployee.get(key) || {name: row.employeeName, site: row.site, designation: row.designation, days: {}};
    const day = person.days[row.date] || {date: row.date, code: '', duties: []};
    const code = tripDutyCode(row);
    day.duties.push({shift: row.shift, site: row.site, equipment: row.equipment.join(', '), output: row.output, status: row.status, verification: row.verification, code, cards: cardTypes(row.sources),
      time: row.window ? `${hm(row.window.startMs)}–${hm(row.window.endMs)}` : ''});
    day.code = dayCode(day.duties);
    person.days[row.date] = day;
    byEmployee.set(key, person);
  }
  return byEmployee;
}

/** VLB / ELB / LMV with the number of days each card type was used. */
export const cardSummary = (group: RosterGroup, dates: string[]) => {
  const count = new Map<string, number>();
  for (const date of dates) for (const card of new Set(group.tripDays[date]?.duties.flatMap(d => d.cards) || [])) count.set(card, (count.get(card) || 0) + 1);
  return CARD_TYPES.map(([, card]) => card).filter(card => count.has(card)).map(card => `${card} ${count.get(card)}`).join(' · ');
};
const tripText = (day?: TripDay) => day?.duties.map(d => [d.cards.join('/'), d.shift, d.site, d.equipment, d.time, d.output, d.verification].filter(Boolean).join(' · ')).join(' | ') || 'No trip card';
const bioText = (day?: RegisterDay) => !day ? 'No biometric record' :
  [day.in || day.out ? `${day.in || '?'}–${day.out || '?'}` : 'No punch', hoursText(day.workedMinutes), day.note].filter(Boolean).join(' · ');

function difference(trip: string, bio: string): string {
  if (trip === bio || trip === '?' || (trip === 'P' && bio === 'IN')) return '';
  if (!bio) return 'Trip card on duty, no biometric record';
  if (WORKED.has(trip) && !WORKED.has(bio)) return `Trip card ${codeLabel(trip).toLowerCase()}, biometric ${codeLabel(bio).toLowerCase()}`;
  if (!WORKED.has(trip) && WORKED.has(bio)) return bio === 'MP' ? 'Biometric miss punch, no trip card duty' : `Biometric ${codeLabel(bio).toLowerCase()}, no trip card duty`;
  if (bio === 'MP') return 'Trip card on duty, biometric miss punch';
  return `Trip card ${codeLabel(trip).toLowerCase()}, biometric ${codeLabel(bio).toLowerCase()}`;
}

/**
 * Joins the biometric register and the trip cards on the employee code (Caliber code). Employees with trip cards
 * but no linked biometric ID are added with an empty biometric line. `dates` are the roster's dates; `today`
 * stops the trip card line (and its absences) at today.
 */
export function buildRoster(register: RegisterRow[], trips: AttendanceRow[] | null, dates: string[], today: string, policy: AttendancePolicy = DEFAULT_POLICY,
  /** While MIS is still being read: only these days have trip cards; the others stay blank and are not compared. */
  tripRead?: Set<string>,
  /** While the Biometric tab is still being read: only these days have punches; the others stay blank and are not compared. */
  bioRead?: Set<string>,
  /** HR calendar of trip card people (POST attendance/trip-calendar): used for a person with no biometric line here. */
  calendars: HrCalendarRow[] = []): RosterGroup[] {
  const tripPeople = trips ? tripCardDays(trips) : new Map();
  const calendarOf = new Map<string, HrCalendarRow | null>();
  for (const row of calendars) {
    const number = identityNumber(row.code);
    if (number) calendarOf.set(number, calendarOf.has(number) ? null : row);   // a number on two lines: neither is used
  }
  const groups: RosterGroup[] = register.map(row => ({
    key: row.id, code: row.code, name: row.name, site: row.site, department: row.department || '', designation: row.designation, shift: row.shift, exempt: row.exempt,
    bio: row, bioCodes: {}, tripCodes: {}, tripDays: {}, hasTripCards: false, mismatches: [], pending: 0,
    machines: row.machinesUsed || [], linked: row.linked !== false
  }));
  const byCode = new Map(groups.filter(g => g.code).map(g => [normal(g.code), g]));
  for (const [code, person] of tripPeople) {
    let group = byCode.get(code);
    // Pulse-II may retain an older Caliber prefix (for example CMPL8812) while Employee Master uses
    // CMLL8812. Resolve that alias only when number, employee name and site identify one unique person;
    // ambiguous values remain separate instead of attaching somebody else's trip card.
    if (!group) {
      const number=identityNumber(code),name=identityName(person.name);
      const aliases=number&&name?groups.filter(candidate=>identityNumber(candidate.code)===number&&identityName(candidate.name)===name&&sameSite(candidate.site,person.site)):[];
      if(aliases.length===1)group=aliases[0];
    }
    if (!group) {
      group = {key: 'mis:' + code, code, name: person.name, site: person.site, department: '', designation: person.designation, shift: '', exempt: false,
        bioCodes: {}, tripCodes: {}, tripDays: {}, hasTripCards: false, mismatches: [], pending: 0, machines: [], linked: true};
      groups.push(group);
      byCode.set(code, group);
    }
    // Two written forms of one person's code (CMPL8812 and CMLL8812) land on the same line: their days are added
    // together, never the second in place of the first (a whole day was lost that way).
    for (const [date, day] of Object.entries(person.days) as [string, TripDay][]) {
      const held = group.tripDays[date];
      if (!held) { group.tripDays[date] = day; continue; }
      const duties = [...held.duties, ...day.duties];
      group.tripDays[date] = {date, duties, code: dayCode(duties)};
    }
    group.hasTripCards = group.hasTripCards || Object.keys(person.days).some(date => dates.includes(date));
  }
  for (const group of groups) {
    const days = new Map((group.bio?.days || []).map(d => [d.date, d]));
    // No biometric line here (owner, 28 Nov 2026): the HR calendar read for the trip card people gives leave, OD,
    // holidays and the absent days, so those days are no longer blank.
    const hr = group.bio ? undefined : calendarOf.get(identityNumber(group.code)) || undefined;
    const hrDays = new Map((hr?.days || []).map(d => [d.date, d.calendar]));
    if (hr) {group.department = group.department || hr.department; group.designation = group.designation || hr.designation;}
    const calendarDay = (date: string) => days.get(date)?.calendar || hrDays.get(date) || '';
    // The PH rule is for drivers and operators only (owner, 28 Nov 2026): everyone else keeps a holiday paid once.
    group.holidays = isDriverOperator(group) ? dates.filter(date => calendarDay(date) === 'H') : [];
    for (const date of dates) {
      if (date > today) continue;
      const day = days.get(date);
      const bioUnread = Boolean(bioRead && !bioRead.has(date));
      const bio = bioUnread ? '' : day?.status || '';
      if (!bioUnread) group.bioCodes[date] = bio;
      if (!trips || !group.hasTripCards || (tripRead && !tripRead.has(date))) continue;
      if (bioUnread && group.bio) {const read = group.tripDays[date]?.code || ''; if (read) group.tripCodes[date] = read; continue;}
      const calendar = calendarDay(date) || (CALENDAR.has(bio) ? bio : '');
      // With neither a biometric line nor an HR calendar there is nothing to tell a weekly off from an absence: blank.
      group.tripCodes[date] = group.tripDays[date]?.code || calendar || ((group.bio || hr) && date < today ? 'A' : '');
    }
    // Public holiday rule (owner, 28 Nov 2026) on both lines, before they are compared.
    const holidays = new Set(group.holidays);
    applyHolidayRule(group.bioCodes, dates, holidays);
    applyHolidayRule(group.tripCodes, dates, holidays);
    for (const date of dates) {
      if (!(date in group.tripCodes)) continue;
      const trip = group.tripCodes[date];
      if (bioRead && !bioRead.has(date)) continue;
      if (trip === '?') group.pending++;
      const bio = group.bioCodes[date] || '';
      if (!trip && !bio) continue;
      // No biometric line: only a day on duty is a difference ("no biometric record"), not leave, OD, holiday or A.
      if (!group.bio && !WORKED.has(trip) && trip !== '?') continue;
      const reason = difference(trip, bio);
      if (reason) group.mismatches.push({date, trip, bio, reason, tripDetail: tripText(group.tripDays[date]), bioDetail: bioText(days.get(date))});
    }
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

/** A day's mark that means the person came to work (a trip card, a punch, a half day). */
const CAME = new Set(['P', 'IN', 'HD', 'MP', 'SH', 'HM']);
/**
 * Public holiday (PH) rule, owner 28 Nov 2026 (Pulse II HR deck, slide 10), on the PH dates HR set for the site:
 *  1. Works on the PH (present, half day or miss punch): the work counts and the PH is credited too, so a present PH is paid twice.
 *  2. Not at work on the PH, but not absent the day before or the day after (present, leave, OD, comp off): the PH is credited (H).
 *  3. Absent the day before and the day after: the PH is not credited and shows A.
 * "Before" and "after" skip weekly offs and other holidays. A side that is not known (outside the roster's dates, after
 * today, not read yet, trip card not verified) never takes the PH away: it is lost only when both sides are A.
 * Changes `codes` in place and returns the PH dates lost.
 */
export function applyHolidayRule(codes: Record<string, string>, dates: string[], holidays: Set<string>): string[] {
  const side = (index: number, step: number) => {
    for (let i = index + step; i >= 0 && i < dates.length; i += step) {
      const code = codes[dates[i]] || '';
      if (code === 'WO' || code === 'H' || (holidays.has(dates[i]) && !CAME.has(code))) continue;
      return code;
    }
    return '';
  };
  const lost = dates.filter((date, index) => holidays.has(date) && codes[date] === 'H' && side(index, -1) === 'A' && side(index, 1) === 'A');
  for (const date of lost) codes[date] = 'A';
  return lost;
}

export type LineTotals = {totalDays: number; present: number; half: number; absent: number; weeklyOff: number; holiday: number; holidayWorked: number; compOff: number; leave: number; unpaidLeave: number; onDuty: number; vtc: number; missPunch: number; lateEarly: number; cuts: number; paidDays: number};
/** Totals of one roster line. Paid days = present + half day ÷ 2 − half duty cuts ÷ 2 + weekly off + holiday + PH worked + comp off + paid leave (PL) + on duty. Leave not approved or of an unpaid type (L) is counted (unpaidLeave), not paid.
    A VTC training day is counted (vtc) and not paid.
    PH worked: a public holiday on which the person came to work is credited once more, so it is paid twice (PH rule 1). */
export function lineTotals(codes: Record<string, string>, dates: string[], extra: {lateEarly?: number; cuts?: number; holidays?: string[]} = {}): LineTotals {
  const list = dates.map(d => codes[d] || '');
  const count = (...wanted: string[]) => list.filter(c => wanted.includes(c)).length;
  const holidayWorked = (extra.holidays || []).filter(date => dates.includes(date) && CAME.has(codes[date] || '')).length;
  const t = {totalDays: dates.length, present: count('P', 'IN'), half: count('HD'), absent: count('A'), weeklyOff: count('WO'), holiday: count('H'), holidayWorked, compOff: count('CO', 'C') + count('HC') / 2,
    leave: count('PL'), unpaidLeave: count('L'), onDuty: count('OD'), vtc: count('VTC'), missPunch: count('MP'), lateEarly: extra.lateEarly || 0, cuts: extra.cuts || 0, paidDays: 0};
  t.paidDays = Math.max(0, Math.round((t.present + t.half / 2 - t.cuts / 2 + t.weeklyOff + t.holiday + t.holidayWorked + t.compOff + t.leave + t.onDuty) * 100) / 100);
  return t;
}

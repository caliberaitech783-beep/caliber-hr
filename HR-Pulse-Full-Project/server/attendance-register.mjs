/* Attendance register: the server-side day calculation.
   Biometric punches of linked employees are grouped into duty days by their
   shift, then each day is rated with the attendance HR policy
   (attendance-policy.mjs). Holidays, approved leave / OD and completed gate
   passes are added from the HR records. */
import {DEFAULT_POLICY, validatePolicy, clockMinutes, evaluateDay, isExempt, summarizeMonth,
  workingHoursRuleSite, isDriverOrOperator, workingHoursStatus} from './attendance-policy.mjs';
import {exceptionRanges, rangesFor, exemptOn} from './biometric-exceptions.mjs';
import {vtcSql} from './vtc-duty.mjs';
import {PERSONAL_PASS} from './gate-pass.mjs';
import {weeklyOffDay} from './weekly-off.mjs';
import {COMP_OFF_DAYS_SQL, compOffMark} from './comp-off-rules.mjs';

const DAY_MS = 86_400_000;
// Punches from 2 h before shift start until the same time next day belong to that duty.
const EARLY_WINDOW = 120;
// Punches this close together count as one (a double press).
const DOUBLE_PRESS = 5;
// Change when duty assignment changes: older saved sheets must be read from raw punches again.
export const BIOMETRIC_DUTY_VERSION = 2;

const dayNumber = date => Date.parse(date + 'T00:00:00Z') / DAY_MS;
const dateOf = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
const stampMinutes = stamp => {   // "YYYY-MM-DD HH:MM" → minutes since 1970-01-01 00:00 (clock time)
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(String(stamp || ''));
  return match ? dayNumber(match[1]) * 1440 + Number(match[2]) * 60 + Number(match[3]) : null;
};
// "YYYY-MM-DD HH:MM:SS" → SS (0 when the stamp has no seconds): orders presses within one minute.
const stampSecond = stamp => Number(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:(\d{2})/.exec(String(stamp || ''))?.[1] || 0);
const indiaStamp = iso => {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ') : '';
};
const clock = minutes => minutes == null ? '' :
  `${String(Math.floor((minutes % 1440) / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}${minutes >= 1440 ? ' (+1)' : ''}`;
const between = (date, from, to) => !!from && from <= date && date <= (to || from);
// A leave whose type is named "Comp Off" / "Compensatory Off" or coded CO shows as CO in the register.
export const isCompOff = type => /\bcomp(ensatory)?[\s-]*off\b|^\s*c\.?o\.?(\s|$)/i.test(String(type || ''));

/** A leave request row (APPROVED or PENDING, with its type's Paid flag) as the register reads it. */
export const leaveOf = l => ({employeeId: l.employee_id, from: l.from_date, to: l.to_date, compOff: isCompOff(l.leave_type),
  approved: l.approved !== false, unpaid: String(l.is_paid || '').trim().toLowerCase() === 'no'});

/**
 * The day mark of a leave (owner, 1 Dec 2026: "jo bhi leave approve hota hai, wo days as PL ... if PL means paid, if L
 * not paid"; asked, he chose every approved leave paid, and leave waiting for approval L). PL: approved leave, paid,
 * whatever the type or balance; CO: an approved comp off (paid); L: a leave waiting for approval, or an approved leave of
 * a type Leave Types marks Paid: No: not paid. Before 1 Dec 2026 every approved leave was L (paid).
 */
export const leaveMark = leave => !leave ? '' : leave.approved === false ? 'L' : leave.compOff ? 'CO' : leave.unpaid ? 'L' : 'PL';
const daysInMonth = date => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();

/** A gate pass's time out: the actual gate out / back in that security recorded (India time), else the planned times.
    {out:'HH:MM', back:'HH:MM', minutes, actual}. */
export function gatePassTimes(pass) {
  const steps = Array.isArray(pass.history) ? pass.history : [];
  const approvedAt = stage => [...steps].reverse().find(step => Number(step?.stage) === stage && step?.decision === 'APPROVED')?.at;
  const outStamp = indiaStamp(approvedAt(2)), backStamp = indiaStamp(approvedAt(3));
  const out = stampMinutes(outStamp), back = stampMinutes(backStamp);
  if (out != null && back != null && back > out) return {out: outStamp.slice(11, 16), back: backStamp.slice(11, 16), minutes: back - out, actual: true};
  const planned = clockMinutes(pass.outTime), expected = clockMinutes(pass.returnTime);
  const minutes = planned != null && expected != null && expected > planned ? expected - planned : 0;
  return {out: minutes ? String(pass.outTime).slice(0, 5) : '', back: minutes ? String(pass.returnTime).slice(0, 5) : '', minutes, actual: false};
}
/** Gate pass minutes from its actual gate out / back in times, else the planned times. */
export const gatePassMinutes = pass => gatePassTimes(pass).minutes;

/* ---------- Working-hours rules (owner, 28 Nov 2026; Manual Biometric of a switched-on site) ----------
   The machine's In/Out key decides the duty, not the clock: an In (0, or 4 = OT In) is paired with the next Out
   (1, or 5 = OT Out) at most 16 h later, at any time of day, and the whole duty counts on the In date. Out → In is the
   rest between two duties and is never a duty. The same key twice (In, In or Out, Out) is a wrong key: the pair is
   still a duty when the first punch is within 3 h of one of the person's usual In hours; otherwise each punch is a miss
   punch.
   Majri OC check, 28 Nov 2026 (HR Pulse roster against the machines' DAT files, 1 to 20 Nov):
   - A person on day and night turns has two usual In hours (CMPL1431: 19:00 fourteen times, 07:00 ten times). The one most
     common hour sent his other turn to miss punch, so every In hour that began at least two real duties counts.
   - A wrong-key pair needs at least an hour between the two punches (CMPL6142, 14 Nov: In 07:34 and In 07:44 was a
     10-minute "duty" rated SH).
   - In, In, then an Out at most 16 h after the first In is one duty from the first In to the Out; the In between is a
     stray press (CMPL1137, 12 Nov: In 09:35, In 13:54, Out 21:11 was rated SH for 09:35 → 13:54). It is noted as a
     wrong key like any other. Otherwise a wrong-key pair never takes an In that begins its own In → Out duty: the
     key decides, and the first In is the stray one (CMPL603, 8 Nov).
   - Punches are put in order to the second (`second`): an Out at 07:06:24 and an In at 07:06:35 were read in any order
     within the minute, so "the last press counts" took either key and one day's read used 07:06 as an Out while the next
     day's read used it again as an In (CMPL13790, 14 and 15 Nov). */
export const MAX_DUTY_MINUTES = 16 * 60;
const MIN_GUESSED_DUTY = 60;
const isInKey = type => type === '0' || type === '4';
const isOutKey = type => type === '1' || type === '5';
const hourGap = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };
const usualHours = value => (Array.isArray(value) ? value : [value]).filter(hour => hour != null && Number.isFinite(Number(hour))).map(Number);
const order = punch => punch.minute * 60 + (Number(punch.second) || 0);

/** punches [{minute,second?,type,where}] of one person; usualIn: an hour or a list of hours (0–23) →
    Map(day number → {inMinute,outMinute,worked,complete,guessed,places}). */
export function pairByKey(punches, usualIn = null) {
  const usual = usualHours(usualIn);
  const list = [];
  for (const punch of [...punches].sort((a, b) => order(a) - order(b))) {
    const last = list[list.length - 1];
    // A double press is one punch. When the two presses have different keys (In, then Out at once), the person
    // corrected the key: the last press counts.
    if (last && punch.minute - last.minute <= DOUBLE_PRESS) { if (punch.type !== last.type) list[list.length - 1] = punch; continue; }
    list.push(punch);
  }
  const duties = new Map();
  const entry = day => duties.get(day) || duties.set(day, {inMinute: null, outMinute: null, worked: 0, complete: false, guessed: false, places: []}).get(day);
  const place = (duty, day, punch) => { if (punch.where) duty.places.push(clock(punch.minute - day * 1440) + ' ' + punch.where); };
  for (let i = 0; i < list.length;) {
    const a = list[i], b = list[i + 1], gap = b ? b.minute - a.minute : Infinity;
    const keyPair = !!b && isInKey(a.type) && isOutKey(b.type);
    const c = list[i + 2];
    const strayIn = !keyPair && !!c && isInKey(a.type) && isInKey(b.type) && isOutKey(c.type) && c.minute - a.minute <= MAX_DUTY_MINUTES;
    // The key decides: a guess never takes an In that begins its own In → Out duty (CMPL603, 8 Nov: In 18:45, then
    // In 06:17 → Out 19:19 next day; the guess 18:45 → 06:17 left the real duty a miss punch).
    const bStartsDuty = !!c && isInKey(b.type) && isOutKey(c.type) && c.minute - b.minute <= MAX_DUTY_MINUTES;
    const guessPair = !!b && !keyPair && !strayIn && !bStartsDuty && a.type === b.type && gap >= MIN_GUESSED_DUTY &&
      usual.some(hour => hourGap(Math.floor((a.minute % 1440) / 60), hour) <= 3);
    const day = Math.floor(a.minute / 1440), duty = entry(day);
    const end = strayIn ? c : b, span = end ? end.minute - a.minute : Infinity;
    if (end && span <= MAX_DUTY_MINUTES && (keyPair || strayIn || guessPair)) {
      const start = a.minute - day * 1440, finish = end.minute - day * 1440;
      if (!duty.complete) { duty.inMinute = start; duty.outMinute = finish; }
      else { duty.inMinute = Math.min(duty.inMinute, start); duty.outMinute = Math.max(duty.outMinute, finish); }
      duty.worked += span; duty.complete = true; duty.guessed = duty.guessed || guessPair || strayIn;
      place(duty, day, a); place(duty, day, b); if (strayIn) place(duty, day, c);
      i += strayIn ? 3 : 2;
    } else {
      // A single punch: a miss punch on its own date, unless that date already has a full duty.
      if (!duty.complete && duty.inMinute == null && duty.outMinute == null) {
        if (isOutKey(a.type)) duty.outMinute = a.minute - day * 1440; else duty.inMinute = a.minute - day * 1440;
      }
      place(duty, day, a);
      i += 1;
    }
  }
  return duties;
}

/**
 * Pure register builder. Inputs are plain rows (see loadRegister):
 * employees {id,code,name,siteId,site,siteCode,siteType,department,shift,starts,ends,designation,dailyWage,monthlyPay}
 * punches {employeeId, at:'YYYY-MM-DD HH:MM[:SS]'} · holidays {date,siteId,name}
 * leaves {employeeId,from,to,compOff} (compOff: a leave of a comp off leave type, shown as CO)
 * compOffs {number,date,part}: approved C-offs by employee number (comp-off.mjs): C (part 1) or HC (part 0.5), paid as present
 * employees[].weeklyOff: Employee Master's Weekly Off ("Wednesday"); blank = Sunday at an office, none elsewhere
 * ods {employeeId,from,to,vtc} (vtc: VTC training, shown VTC and never paid as OD) · gatePasses {employeeId,date,minutes}: Personal
 *   passes only (owner, 1 Dec 2026: "only cut personal gate passes"; loadRegister reads no other type)
 */
export function buildRegister({from, to, today, policy = DEFAULT_POLICY, employees = [], punches = [], holidays = [], leaves = [], ods = [], gatePasses = [], compOffs = [],
  workingHoursSite = '', offline = []}) {
  const first = dayNumber(from), last = dayNumber(to), now = today ? dayNumber(today) : Infinity;
  // workingHoursSite: the Manual Biometric site being read; its switch decides the working-hours rules.
  // offline: 'employeeId|YYYY-MM-DD' for days on which every machine the person uses recorded nothing.
  const ruleSite = workingHoursRuleSite(policy, workingHoursSite), offlineDays = new Set(offline);
  const byEmployee = new Map();
  for (const punch of punches) {
    const minute = stampMinutes(punch.at);
    if (minute == null) continue;
    byEmployee.set(punch.employeeId, [...(byEmployee.get(punch.employeeId) || []), {minute, second: stampSecond(punch.at), where: punch.where || '', type: String(punch.type ?? '')}]);
  }
  const compOffOf = new Map(compOffs.map(c => [String(c.number) + '|' + c.date, c]));
  const passMinutes = new Map();
  for (const pass of gatePasses) {
    const key = pass.employeeId + '|' + pass.date;
    passMinutes.set(key, (passMinutes.get(key) || 0) + (pass.minutes || 0));
  }
  const rows = employees.map(employee => {
    const starts = clockMinutes(employee.starts), rawEnd = clockMinutes(employee.ends);
    const ends = starts != null && rawEnd != null ? (rawEnd <= starts ? rawEnd + 1440 : rawEnd) : null;
    const anchor = starts == null ? 0 : starts - EARLY_WINDOW;
    const duties = new Map(), places = new Map(), nightDuties = new Set();
    // Working-hours rules: a switched-on Manual Biometric site, a linked person who is not a driver, operator or exempt role.
    const ruled = ruleSite && employee.linked !== false && employee.siteType !== 'Office' && !isDriverOrOperator(employee.designation, employee.department) &&
      !isExempt(employee.designation, policy);
    const keyed = ruled ? pairByKey(byEmployee.get(employee.id) || [], employee.usualInHours ?? employee.usualInHour ?? null) : null;
    const hours = ruled ? (employee.workingHours > 0 ? employee.workingHours : null) : null;
    // Drivers/operators rotate A/B/C; a fixed Employee Master shift cannot split their actual C duty.
    // With no shift (manual imports and unlinked IDs), use the same chronological pairing.
    const rotating = starts == null || (employee.siteType !== 'Office' && /\b(?:drivers?|operators?)\b/i.test(employee.designation || ''));
    let night = null;
    for (const {minute, where} of ruled ? [] : (byEmployee.get(employee.id) || []).sort((a, b) => a.minute - b.minute)) {
      const calendar = Math.floor(minute / 1440), time = minute - calendar * 1440;
      let duty = Math.floor((minute - anchor) / 1440);
      if (rotating) {
        // Up to 11:00 allows a late C OUT, without swallowing the next evening's IN.
        // An earlier daytime punch prevents treating a B-shift OUT as a C-shift IN.
        duty = night != null && calendar === night + 1 && time <= 660 ? night : calendar;
        const earlier = duties.get(calendar) || [];
        // A one-day read includes only one preceding day. Its first morning OUT may
        // have no evening IN in the query. Do not let that orphan turn 05:00/21:00
        // into a fictitious 16-hour daytime duty and break every subsequent C pair.
        if (duty === calendar && time >= 1140 && earlier.length && earlier.at(-1) <= 660 && earlier.at(-1)-earlier[0] <= DOUBLE_PRESS) {
          const previous = calendar-1;
          duties.set(previous,[...(duties.get(previous)||[]),...earlier.map(t=>t+1440)]);
          duties.delete(calendar);
          if (places.has(calendar)) {
            places.set(previous,[...(places.get(previous)||[]),...places.get(calendar).map(text=>text.replace(/^(\d{2}:\d{2}) /,'$1 (+1) '))]);
            places.delete(calendar);
          }
        }
        if (duty === calendar && !duties.has(duty) && time >= 1140) {
          night = duty;nightDuties.add(duty);
        }
      }
      duties.set(duty, [...(duties.get(duty) || []), minute - duty * 1440]);
      if (where) places.set(duty, [...(places.get(duty) || []), clock(minute - duty * 1440) + ' ' + where]);
    }
    // Exempt by designation (Attendance Policy), or for the day by the Biometric Exception Master (employee.exceptions).
    const roleExempt = isExempt(employee.designation, policy), exceptions = employee.exceptions || [];
    const personNumber = employeeNumber(employee.code), offDay = weeklyOffDay(employee.weeklyOff, employee.siteType === 'Office');
    const holidayFor = date => holidays.find(h => h.date === date && (!h.siteId || [employee.siteId, employee.siteCode, employee.site].includes(h.siteId)));
    const days = [];
    for (let number = first; number <= last && number <= now; number++) {
      const date = dateOf(number), keyedDuty = keyed?.get(number);
      const times = ruled ? (keyedDuty ? [keyedDuty] : []) : duties.get(number) || [];
      const inMinute = ruled ? keyedDuty?.inMinute ?? null : times.length ? times[0] : null;
      const outMinute = ruled ? keyedDuty?.outMinute ?? null : times.length && times[times.length - 1] - times[0] > DOUBLE_PRESS ? times[times.length - 1] : null;
      const gate = passMinutes.get(employee.id + '|' + date) || 0;
      const wage = employee.dailyWage > 0 ? employee.dailyWage : employee.monthlyPay > 0 ? employee.monthlyPay / daysInMonth(date) : 0;
      const inferredNight = nightDuties.has(number);
      const configuredNight = starts != null && rawEnd != null && rawEnd < starts;
      const listed = exemptOn(exceptions, date), exempt = roleExempt || listed;
      // A day on the Biometric Exception Master is present whatever the rules (evaluateDay with exempt).
      const result = ruled && !listed ? (() => {
        // Working-hours rules: no lunch deduction, no late come / early going; the gate pass deduction is unchanged.
        const base = evaluateDay({designation: employee.designation, site: employee.site, gatePassMinutes: gate, dailyWage: wage}, policy);
        const complete = !!keyedDuty?.complete;
        return {...base, status: complete ? workingHoursStatus(keyedDuty.worked, hours) : 'MP', missPunch: !complete,
          workedMinutes: complete ? keyedDuty.worked : null, late: false, early: false};
      })() : evaluateDay({inMinute, outMinute, shiftStart: inferredNight && !configuredNight ? 1260 : starts, shiftEnd: inferredNight && !configuredNight ? 1740 : ends, designation: employee.designation, site: employee.site,
        gatePassMinutes: gate, dailyWage: wage, exempt: listed}, policy);
      const holiday = holidayFor(date);
      const leave = leaves.find(l => l.employeeId === employee.id && between(date, l.from, l.to));
      const onLeave = !!leave, leaveCode = leaveMark(leave);
      // An approved C-off (comp-off.mjs): C, or HC for a half day; paid as present.
      const compOff = personNumber ? compOffOf.get(personNumber + '|' + date) : null, compCode = compOffMark(compOff);
      // An approved OD request of duty type VTC training is a VTC day (vtc-duty.mjs): not at work, not paid as OD.
      const od = ods.find(o => o.employeeId === employee.id && between(date, o.from, o.to) && !o.vtc) || ods.find(o => o.employeeId === employee.id && between(date, o.from, o.to));
      const onDuty = !!od, dutyCode = od?.vtc ? 'VTC' : 'OD';
      let status = result.status, note = '';
      // Weekly off (owner, 2 Dec 2026): the person's own day in Employee Master, else Sunday at an office.
      const weeklyOff = offDay != null && new Date(number * DAY_MS).getUTCDay() === offDay;
      // Hard rule (owner, 5 Dec 2026): a public holiday inside an approved paid leave (PL) is a PL day, never a PH ("it
      // should not be in PH in any case ... all 10 days should be calculated in PL of user"). PL 1–10 with the PH on the 8th
      // is 10 PL days. A holiday inside leave waiting for approval, an unpaid type or a comp off stays H.
      const holidayInLeave = !!holiday && leaveCode === 'PL';
      const asHoliday = !!holiday && !holidayInLeave;
      // The HR calendar for the day (whatever the punches say): the roster's trip card line shows it too.
      const calendar = asHoliday ? 'H' : onLeave ? leaveCode : compCode ? compCode : onDuty ? dutyCode : weeklyOff ? 'WO' : '';
      const left = ruled && !!employee.leavingDate && date > employee.leavingDate;
      if (!times.length) {
        status = asHoliday ? 'H' : onLeave ? leaveCode : compCode ? compCode : onDuty ? dutyCode : weeklyOff ? 'WO' : exempt ? 'P' :
          left ? 'LF' : ruled && offlineDays.has(employee.id + '|' + date) ? 'DO' : 'A';
        if (holidayInLeave) note = `${holiday.name || 'Holiday'} inside paid leave: counted as PL`;
        else if (holiday) note = holiday.name || 'Holiday';
        else if (compCode && status === compCode) note = compCode === 'C' ? 'C-off taken: paid as present' : 'Half day C-off: half paid as present';
        else if (status === 'VTC') note = 'VTC training (approved): not counted for pay';
        else if (status === 'P' && listed) note = 'Biometric exception: marked present, no punch needed';
        if (status === 'LF') note = `Left on ${employee.leavingDate}`;
        if (status === 'DO') note = 'Device offline — the machine recorded no punch this day; regularize';
      } else if (compCode === 'HC' && status === 'HD' && !onLeave) {
        status = 'P'; note = 'Half day worked + half day C-off';
      } else if (status !== 'P' && (onLeave || onDuty || compCode)) {
        status = onDuty ? dutyCode : onLeave ? leaveCode : compCode;
        if (holidayInLeave && status === 'PL') note = `${holiday.name || 'Holiday'} inside paid leave: counted as PL`;
      } else if (holiday) note = `Worked on ${holiday.name || 'holiday'}`;
      if (status === 'MP' && number === now && (!ruled || inMinute != null)) {
        status = 'IN';
        note = 'On duty — no Out punch yet';
      }
      if (status === 'MP') note = 'Only one punch — regularize the missing punch';
      if (ruled && times.length) {
        if (status === 'SH') note = `Short hours: under half of ${hours} h — HR to check`;
        if (status === 'HM') note = 'Working hours missing in Employee Master — HR to decide';
        if (keyedDuty?.guessed) note = [note, 'In/Out key pressed wrong — paired by the usual In time'].filter(Boolean).join(' · ');
        if (hours && employee.hoursSource && employee.hoursSource !== 'master' && ['P', 'HD', 'SH'].includes(status)) {
          note = [note, `Working hours ${hours} h taken from ${employee.hoursSource === 'designation' ? 'the same designation at the site' : 'own punches'} — HR to confirm`].filter(Boolean).join(' · ');
        }
      }
      const counts = ['P', 'HD', 'A', 'MP', 'SH', 'HM'].includes(status);
      days.push({
        date, status, calendar, note, ...(inferredNight ? {shift: 'C'} : {}), in: clock(inMinute), out: clock(outMinute), workedMinutes: counts ? result.workedMinutes : null,
        late: counts && result.late, early: counts && result.early, missPunch: status === 'MP',
        gatePassMinutes: gate, gatePassDeduction: result.gatePassDeduction, exempt, ...(listed ? {biometricException: true} : {}),
        // Site roster: every punch of the day with the machine it came from ("05:52 Main gate").
        ...(ruled ? (keyedDuty?.places.length ? {punches: keyedDuty.places} : {}) : places.has(number) ? {punches: places.get(number)} : {})
      });
    }
    const months = {};
    for (const month of [...new Set(days.map(day => day.date.slice(0, 7)))]) {
      months[month] = summarizeMonth(days.filter(day => day.date.startsWith(month)), policy);
    }
    const total = Object.values(months).reduce((sum, month) => {
      for (const [key, value] of Object.entries(month)) sum[key] = Math.round(((sum[key] || 0) + value) * 100) / 100;
      return sum;
    }, {});
    for (const status of ['H', 'PL', 'L', 'CO', 'C', 'HC', 'OD', 'VTC', 'WO', 'IN', 'DO', 'LF']) total[status] = days.filter(day => day.status === status).length;
    return {
      id: employee.id, code: employee.code, aFormNo: employee.aFormNo || '', name: employee.name, siteId: employee.siteId || '', site: employee.site || '',
      siteType: employee.siteType || '', department: employee.department || '', shift: employee.shift || '', designation: employee.designation || '',
      exempt: roleExempt || days.some(day => day.biometricException), ...(days.some(day => day.biometricException) ? {biometricException: true} : {}),
      shiftStart: clock(starts), shiftEnd: clock(ends), days, months, summary: total,
      ...(ruled ? {rule: 'working-hours', workingHours: hours, hoursSource: hours ? employee.hoursSource || 'master' : 'missing'} : {})
    };
  });
  return {from, to, policy, rows, dutyVersion: BIOMETRIC_DUTY_VERSION};
}

/* ---------- database ---------- */

/** Approved C-off days of these employee numbers in the dates (comp-off.mjs); none before its table exists. */
export async function readCompOffDays(db, numbers, from, to) {
  const list = [...new Set((numbers || []).filter(Boolean))];
  if (!list.length) return [];
  try { return (await db.query(COMP_OFF_DAYS_SQL, [list, from, to])).rows.map(r => ({number: String(r.number), date: r.date, part: Number(r.part) || 1})); }
  catch (error) { if (error?.code === '42P01') return []; throw error; }
}

export async function readPolicy(db) {
  const row = (await db.query('SELECT settings,version,updated_by,updated_at FROM hr_attendance_policy WHERE id')).rows[0];
  let policy;
  try { policy = validatePolicy(row?.settings || {}); } catch { policy = validatePolicy({}); }
  return {policy, version: row?.version || 0, updatedBy: row?.updated_by || '', updatedAt: row?.updated_at || null};
}

export async function savePolicy(db, actor, input) {
  const policy = validatePolicy(input.policy || {});
  const version = Number(input.version ?? -1);
  const row = (await db.query(version === 0
    ? 'INSERT INTO hr_attendance_policy(id,settings,updated_by) VALUES(true,$1,$2) ON CONFLICT DO NOTHING RETURNING version,updated_by,updated_at'
    : 'UPDATE hr_attendance_policy SET settings=$1,updated_by=$2,updated_at=now(),version=version+1 WHERE id AND version=$3 RETURNING version,updated_by,updated_at',
  version === 0 ? [policy, actor] : [policy, actor, version])).rows[0];
  if (!row) throw Object.assign(new Error('Another HR user changed the policy. Refresh and try again.'), {status: 409});
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE_ATTENDANCE_POLICY','attendance',NULL,$2)", [actor, {policy, version: row.version}]);
  return {policy, version: row.version, updatedBy: row.updated_by, updatedAt: row.updated_at};
}

/**
 * sites: the employees' HR sites (null = all). options.devices: read only punches from these machines (the site roster),
 * options.employeeIds: these linked employees instead of the employees of `sites`. With devices, every punch carries the
 * machine it came from (day.punches).
 */
/* One attendance read used to start its six lookups together, and the server has five database connections: two days
   read side by side asked for twelve, and everybody else's request waited behind them (28 Nov 2026). The lookups now
   run at most two at a time, results in the order asked. */
export const LOOKUPS_AT_ONCE = 2;
export async function inTurns(tasks, limit = LOOKUPS_AT_ONCE) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(limit, tasks.length)}, async () => {
    while (next < tasks.length) { const index = next++; results[index] = await tasks[index](); }
  }));
  return results;
}
const HOLIDAYS = `SELECT name,data->>'date' AS date,coalesce(data->>'siteId','') AS site_id FROM hr_records
     WHERE kind='holidays' AND status IN ('ACTIVE','APPROVED') AND data->>'date' BETWEEN $1 AND $2`;

/** The usual In hours of a person: every hour at which at least two real In → Out duties began in the last 30 days;
    with none (the keys are always the same), the most common In hour, as before. */
export function usualInHours(dutyInHours, mostCommon = null) {
  const count = new Map();
  for (const hour of Array.isArray(dutyInHours) ? dutyInHours : []) {
    if (hour == null || !Number.isFinite(Number(hour))) continue;
    count.set(Number(hour), (count.get(Number(hour)) || 0) + 1);
  }
  const hours = [...count].filter(([, n]) => n >= 2).map(([hour]) => hour).sort((a, b) => a - b);
  return hours.length ? hours : mostCommon == null ? [] : [Number(mostCommon)];
}

/** options.policy / options.holidays: already read by the caller (the site roster reads them once for its two halves). */
export async function loadRegister(db, sites, from, to, today, options = {}) {
  const {devices = null, employeeIds = null} = options;
  const punchTable = 'hr_attendance_punches';
  const policy = options.policy || (await readPolicy(db)).policy;
  const employeeQuery=`
   SELECT DISTINCT e.id,e.code,e.name,e.data->>'siteId' AS site_id,site.code AS site_code,site.name AS site,site.data->>'siteType' AS site_type,
    sh.name AS shift,sh.data->>'startTime' AS starts,sh.data->>'endTime' AS ends,
    coalesce(nullif(des.name,''),e.data->>'designation',e.data#>>'{fields,Designation}',e.data#>>'{officeData,Designation}','') AS designation,
    coalesce(nullif(dep.name,''),e.data->>'department',e.data#>>'{fields,Department}',e.data#>>'{officeData,Department}',e.data#>>'{officeData,Department *}','') AS department,
    e.data->>'dailyWage' AS daily_wage,coalesce(e.data#>>'{officeData,Weekly Off}','') AS weekly_off
   FROM hr_attendance_links l
   JOIN hr_records e ON e.id=l.employee_id AND e.kind='employees'
   LEFT JOIN hr_records site ON site.id::text=e.data->>'siteId' AND site.kind='sites'
   LEFT JOIN hr_records sh ON sh.id::text=e.data->>'shiftId' AND sh.kind='shifts'
   LEFT JOIN hr_records dep ON dep.id::text=e.data->>'departmentId' AND dep.kind='departments'
   LEFT JOIN hr_records des ON des.id::text=e.data->>'designationId' AND des.kind='designations'
   WHERE CASE WHEN $2::uuid[] IS NULL THEN ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1)) ELSE e.id=ANY($2::uuid[]) END
   ORDER BY e.name,e.code`;
  const employees = (await db.query(employeeQuery, [employeeIds ? null : sites, employeeIds])).rows;
  const ids = employees.map(e => e.id);
  if (!ids.length) return buildRegister({from, to, today, policy});
  // Biometric Exception Master: who is exempt from punching in these dates (read once by the site roster).
  const exceptions = options.exceptions || await exceptionRanges(db, from, to);
  const compOffs = await readCompOffDays(db, employees.map(e => employeeNumber(e.code)), from, to);
  const [punches, holidays, leaves, ods, passes, pay] = await inTurns([
    () => db.query(`SELECT l.employee_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI') AS at,
      coalesce(nullif(d.location,''),nullif(d.name,''),p.device_serial) AS place FROM ${punchTable} p
     JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
     LEFT JOIN hr_attendance_devices d ON d.serial=p.device_serial
     WHERE l.employee_id=ANY($1::uuid[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2
      AND ($4::text[] IS NULL OR p.device_serial=ANY($4::text[]))`, [ids, from, to, devices]),
    () => options.holidays ? {rows: options.holidays} : db.query(HOLIDAYS, [from, to]),
    () => db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'fromDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate') AS to_date,
      concat_ws(' ',t.code,t.name) AS leave_type,r.status='APPROVED' AS approved,coalesce(t.data->>'isPaid','') AS is_paid FROM hr_records r
     LEFT JOIN hr_records t ON t.id::text=r.data->>'leaveTypeId' AND t.kind='leaveTypes'
     WHERE r.kind='leaveRequests' AND r.status IN ('APPROVED','PENDING') AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'fromDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$2
     ORDER BY r.status='APPROVED' DESC`, [ids, from, to]),
    () => db.query(`SELECT r.data->>'employeeId' AS employee_id,${OD_EMPLOYEE_NUMBER_SQL} AS employee_number,r.data->>'outDutyDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate') AS to_date,${vtcSql()} AS vtc FROM hr_records r
     WHERE r.kind='outDutyRequests' AND r.status='APPROVED' AND (r.data->>'employeeId'=ANY($1::text[]) OR ${OD_EMPLOYEE_NUMBER_SQL}=ANY($4::text[])) AND r.data->>'outDutyDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate')>=$2`, [ids, from, to, employees.map(e => employeeNumber(e.code)).filter(Boolean)]),
    () => db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'passDate' AS date,r.data->>'outTime' AS out_time,r.data->>'returnTime' AS return_time,a.history
     FROM hr_records r LEFT JOIN LATERAL (SELECT history FROM hr_approvals WHERE record_id=r.id ORDER BY created_at DESC LIMIT 1) a ON true
     WHERE r.kind='gatePasses' AND r.status='APPROVED' AND r.data->>'passType'='${PERSONAL_PASS}' AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'passDate' BETWEEN $2 AND $3`, [ids, from, to]),
    () => db.query(`SELECT DISTINCT ON (employee_id) employee_id,amounts FROM hr_salary_structure
     WHERE employee_id=ANY($1::uuid[]) AND month<=$2 ORDER BY employee_id,month DESC`, [ids, to.slice(0, 7)])
  ]);
  const monthly = new Map(pay.rows.map(row => [String(row.employee_id),
    ['basic', 'hra', 'fixedAllowance'].reduce((sum, key) => sum + (Number(row.amounts?.[key]) || 0), 0)]));
  return buildRegister({
    from, to, today, policy,
    employees: employees.map(e => ({id: String(e.id), code: e.code, name: e.name, siteId: e.site_id || '', siteCode: e.site_code || '',
      site: e.site || '', siteType: e.site_type || '', department: e.department || '', shift: e.shift || '', starts: e.starts, ends: e.ends, designation: e.designation || '',
      dailyWage: Number(e.daily_wage) || 0, monthlyPay: monthly.get(String(e.id)) || 0, exceptions: rangesFor(exceptions, e.code), weeklyOff: e.weekly_off || ''})),
    compOffs,
    punches: punches.rows.map(p => ({employeeId: String(p.employee_id), at: p.at, where: devices ? p.place : '', type: p.type ?? ''})),
    holidays: holidays.rows.map(h => ({date: h.date, siteId: h.site_id, name: h.name})),
    leaves: leaves.rows.map(leaveOf),
    ods: attendanceOds(ods.rows, employees),
    gatePasses: passes.rows.map(p => ({employeeId: p.employee_id, date: p.date,
      minutes: gatePassMinutes({history: p.history, outTime: p.out_time, returnTime: p.return_time})}))
  });
}

/**
 * Attendance roster › Biometric for one site (owner, 22 Nov 2026): everyone who punched on that site's machines in these
 * dates, whatever site their HR record shows, with In / Out from those machines and every punch with its machine.
 * A person's links on all machines of this site are resolved to employee_id first, so an IN on one machine and an OUT
 * on another complete one duty even when that person has a different biometric ID on each machine.
 * Machine IDs not linked to an employee are listed too (linked: false), rated on calendar days.
 * site {id,name,siteType}. Returns the register plus the site's machines (status, last punch, punches in these dates).
 */
export async function loadSiteRegister(db, site, from, to, today, options = {}) {
  const punchTable = 'hr_attendance_punches';
  const {rows: machines} = await db.query(`SELECT d.serial,d.name,d.location,d.ip_address,d.last_contact,coalesce(d.last_contact>now()-interval '2 minutes',false) AS online,
    coalesce(max(b.name),CASE WHEN d.bridge_id IS NULL AND (d.last_contact IS NOT NULL OR d.last_seen IS NOT NULL) THEN 'Main bridge PC' ELSE '' END) AS bridge_name,
    (SELECT to_char(max(p.punched_at),'YYYY-MM-DD HH24:MI') FROM ${punchTable} p WHERE p.device_serial=d.serial AND p.punched_at<$3::date+2) AS last_punch,
    (SELECT count(*) FROM ${punchTable} p WHERE p.device_serial=d.serial AND p.punched_at>=$2::date AND p.punched_at<$3::date+1)::int AS punches
   FROM hr_attendance_devices d LEFT JOIN hr_attendance_bridges b ON b.id=d.bridge_id AND b.removed_at IS NULL
   WHERE d.site_id=$1 GROUP BY d.serial ORDER BY d.location,d.name,d.serial`, [site.id, from, to]);
  // Owner, 23 Nov 2026 ("signal timed out" on Attendance roster › Biometric): this runs once for every day asked and used
  // to join every punch of the 33 days around it to find each machine's last punch. The last punch and the day's count
  // are now read per machine through the machine + time index (attendance-schema.sql): a day reads only its own punches.
  const machineList = machines.map(m => ({serial: m.serial, name: m.name || '', location: m.location || '', ipAddress: m.ip_address || '', bridgeName: m.bridge_name || '', online: Boolean(m.online),
    lastContact: m.last_contact || null, lastPunch: m.last_punch || '', punches: Number(m.punches) || 0}));
  const {policy} = await readPolicy(db);
  // Biometric Exception Master: an exempt employee of this site is on the roster although nobody punched for them.
  const exceptions = await exceptionRanges(db, from, to);
  const exemptRows = async present => {
    const have = new Set(present.map(row => employeeNumber(row.code)).filter(Boolean));
    const numbers = [...exceptions.keys()].filter(number => !have.has(number));
    if (!numbers.length) return [];
    const {register, people} = await calendarRegister(db, numbers, from, to, today, {policy, exceptions, siteId: site.id});
    const here = new Set(people.filter(p => String(p.site_id || '') === String(site.id)).map(p => p.id));
    return register.rows.filter(row => here.has(row.id)).map(row => ({...row, linked: true, machinesUsed: []}));
  };
  if (!machines.length) return {from, to, policy, site: site.name, machines: machineList, rows: await exemptRows([]), dutyVersion: BIOMETRIC_DUTY_VERSION};
  const serials = machines.map(m => m.serial);
  const place = new Map(machineList.map(m => [m.serial, m.location || m.name || m.serial]));
  const idQuery=`SELECT p.device_serial,p.biometric_id,l.employee_id,coalesce(u.name,'') AS machine_name
   FROM ${punchTable} p
   LEFT JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
   LEFT JOIN hr_attendance_device_users u ON u.device_serial=p.device_serial AND u.biometric_id=p.biometric_id
   WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2
   GROUP BY 1,2,3,4`;
  const {rows: ids} = await db.query(idQuery, [serials, from, to]);
  const isUniqueMatch = r => Boolean(r.employee_id);
  const used = new Map();
  for (const r of ids) {
    const key = isUniqueMatch(r) ? String(r.employee_id) : `u:${r.device_serial}|${r.biometric_id}`;
    used.set(key, [...(used.get(key) || []), `${place.get(r.device_serial)} · ${r.biometric_id}`]);
  }
  const linkedIds = [...new Set(ids.filter(isUniqueMatch).map(r => String(r.employee_id)))];
  // The policy and the holidays are the same for the linked and the unlinked half: read once, not once for each.
  const holidays = ids.length ? (await db.query(HOLIDAYS, [from, to])).rows : [];
  const linked = linkedIds.length ? (await loadRegister(db, null, from, to, today, {devices: serials, employeeIds: linkedIds, policy, holidays, exceptions})).rows : [];
  const unlinked = [...new Map(ids.filter(r => !isUniqueMatch(r))
    .map(r => [`${r.device_serial}|${r.biometric_id}`, r])).values()];
  let others = [];
  if (unlinked.length) {
    const {rows: punches} = await db.query(`SELECT p.device_serial,p.biometric_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI') AS at FROM ${punchTable} p
       LEFT JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
       WHERE l.employee_id IS NULL AND p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2`, [serials, from, to]);
    others = buildRegister({from, to, today, policy,
      employees: unlinked.map(r => ({id: `u:${r.device_serial}|${r.biometric_id}`, code: '', name: r.machine_name || `Machine ID ${r.biometric_id}`,
        siteId: String(site.id), site: site.name, siteType: site.siteType || '', designation: ''})),
      punches: punches.map(p => ({employeeId: `u:${p.device_serial}|${p.biometric_id}`, at: p.at, where: place.get(p.device_serial)})),
      holidays: holidays.map(h => ({date: h.date, siteId: h.site_id, name: h.name}))}).rows;
  }
  const rows = [...linked.map(r => ({...r, linked: true})), ...others.map(r => ({...r, linked: false}))]
    .map(r => ({...r, machinesUsed: [...new Set(used.get(r.id) || [])]}));
  rows.push(...await exemptRows(rows));
  return {from, to, policy, site: site.name, machines: machineList, rows, dutyVersion: BIOMETRIC_DUTY_VERSION};
}

/** "CMPL8812", "CMLL08812", "8812" → "8812" (the database's hr_employee_number): one person whatever the prefix. */
export const employeeNumber = value => {
  const text = String(value || '').toUpperCase().replace(/[\s/-]/g, '');
  return /^(CMPL|CMLL)?\d{1,9}$/.test(text) ? text.replace(/^(CMPL|CMLL)/, '').replace(/^0+/, '') : '';
};

/** Prefer the exact record id; otherwise use one unique CMPL/CMLL/plain employee number. */
export function attendanceOds(rows, employees) {
  const exact = new Set(employees.map(employee => String(employee.id)));
  const byNumber = new Map();
  for (const employee of employees) {
    const number = employeeNumber(employee.code);
    if (!number) continue;
    byNumber.set(number, byNumber.has(number) ? null : String(employee.id));
  }
  return rows.flatMap(row => {
    const sourceId = String(row.employee_id || '');
    const target = exact.has(sourceId) ? sourceId : byNumber.get(employeeNumber(row.employee_number));
    return target ? [{employeeId: target, from: row.from_date, to: row.to_date, vtc: row.vtc === true}] : [];
  });
}

export const OD_EMPLOYEE_NUMBER_SQL = `coalesce(
 (SELECT hr_employee_number(e.code) FROM hr_records e WHERE e.kind='employees' AND e.id::text=r.data->>'employeeId'),
 (SELECT hr_employee_number(m.data->>'employeeId') FROM hr_employee_master_register m WHERE m.id::text=r.data->>'employeeId'),
 hr_employee_number(r.data->>'employeeId')
)`;

// The statuses of a joined employee record that is a working or past employee (employee-master-register.mjs joinedFrom).
const LIVE_EMPLOYEE = new Set(['ACTIVE', 'APPROVED', 'INACTIVE']);

/**
 * HR calendar of trip card people (owner, 28 Nov 2026): the drivers and operators on a site's trip cards who have no
 * biometric line there still get their approved leave / comp off, approved OD, their site's public holidays and the
 * absent days in the roster. `codes`: the employee codes on the trip cards. The person is found by number, a joined
 * employee first, else the Employee Master register line (leave and OD are read for either, by its own id); a number
 * that two joined employees, or two register lines, hold is left out, unless one of them is at options.siteId.
 * No punches are read: every day is the calendar day (H, L, CO, OD, WO for an office) or A.
 */
export async function loadHrCalendar(db, codes, from, to, today, options = {}) {
  const numbers = [...new Set((codes || []).map(employeeNumber).filter(Boolean))].slice(0, 3000);
  if (!numbers.length) return {from, to, rows: []};
  const {register} = await calendarRegister(db, numbers, from, to, today, {siteId: options.siteId});
  // Only what the roster needs: who the person is, and each day's HR calendar mark (no punches, no pay).
  return {from, to, rows: register.rows.map(r => ({code: r.code, name: r.name, site: r.site, department: r.department || '', designation: r.designation || '',
    days: r.days.map(d => ({date: d.date, calendar: d.calendar || '', note: d.note || ''}))}))};
}

/**
 * The register of people found by employee number, with no punches read: each day is the HR calendar day, P for a
 * day the Biometric Exception Master exempts (options.exceptions), else A. Returns the register and the people found.
 */
async function calendarRegister(db, numbers, from, to, today, options = {}) {
  const none = {register: {from, to, rows: []}, people: []};
  const policy = options.policy || (await readPolicy(db)).policy;
  const {rows: found} = await db.query(`
   SELECT 'joined' AS source,e.id::text AS id,e.code,e.name,e.data->>'siteId' AS site_id,site.code AS site_code,site.name AS site,coalesce(site.data->>'siteType','') AS site_type,
    coalesce(nullif(des.name,''),e.data->>'designation',e.data#>>'{fields,Designation}',e.data#>>'{officeData,Designation}','') AS designation,
    coalesce(nullif(dep.name,''),e.data->>'department',e.data#>>'{fields,Department}',e.data#>>'{officeData,Department}','') AS department,
    hr_employee_number(e.code) AS number,e.status AS status,
    coalesce(nullif(e.data#>>'{officeData,Weekly Off}',''),(SELECT w.data->>'weeklyOff' FROM hr_employee_master_register w
      WHERE hr_employee_number(w.data->>'employeeId')=hr_employee_number(e.code) AND coalesce(w.data->>'weeklyOff','')<>'' ORDER BY w.id LIMIT 1),'') AS weekly_off
   FROM hr_records e
   LEFT JOIN hr_records site ON site.id::text=e.data->>'siteId' AND site.kind='sites'
   LEFT JOIN hr_records dep ON dep.id::text=e.data->>'departmentId' AND dep.kind='departments'
   LEFT JOIN hr_records des ON des.id::text=e.data->>'designationId' AND des.kind='designations'
   WHERE e.kind='employees' AND hr_employee_number(e.code)=ANY($1::text[])
   UNION ALL
   SELECT 'register',r.id::text,r.data->>'employeeId',r.name,r.site_id::text,r.site_code,r.site_name,coalesce(rs.data->>'siteType',''),
    coalesce(r.data->>'designation',''),coalesce(r.data->>'department',''),hr_employee_number(r.data->>'employeeId'),'ACTIVE',coalesce(r.data->>'weeklyOff','')
   FROM hr_employee_master_register r LEFT JOIN hr_records rs ON rs.kind='sites' AND rs.id=r.site_id WHERE hr_employee_number(r.data->>'employeeId')=ANY($1::text[])`, [numbers]);
  // Owner, 3 Dec 2026 (CMLL19648's approved OD of Nov-26 showed A in the Final Report): a draft, pending or rejected
  // joining form is not an employee (the Employee Master register's own rule), so it no longer makes a number look
  // shared; and when two records still share it, the one at the site being read is the person.
  const people = [], aliasOf = new Map();
  const one = (rows, siteId) => rows.length === 1 ? rows[0] : siteId && rows.filter(row => String(row.site_id || '') === String(siteId)).length === 1
    ? rows.find(row => String(row.site_id || '') === String(siteId)) : null;
  // Owner, 5 Dec 2026 ("plz put a hard rule", Gauri Pauni OB's November Final Report: CMLL18726's approved leave of
  // 1-10 Nov was locked as ten A): two Employee Master lines held his number at the same site (the second a junk line with
  // the designation typed into the name), so nobody was picked and he got no leave, OD or holiday at all. Employee Master
  // lines of one number, at one site, under one name (the first line of the name, whatever its case and spacing) are one
  // person entered twice: when every line of the number at the site being read (every line, when no site is given) is
  // such a copy, the fullest of them is the person (weekly off, then designation, then the older line). Lines at
  // different sites, or under different names, stay undecided as before; so do two live joined employees of one number.
  const nameKey = row => String(row.name || '').split(/[\r\n]/)[0].toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const sameLine = (rows, siteId) => {
    const at = siteId ? rows.filter(row => String(row.site_id || '') === String(siteId)) : rows;
    if (at.length < 2 || !String(at[0].site_id || '') || !nameKey(at[0])) return null;
    if (at.some(row => String(row.site_id || '') !== String(at[0].site_id) || nameKey(row) !== nameKey(at[0]))) return null;
    const full = row => Number(Boolean(String(row.weekly_off || '').trim())) * 2 + Number(Boolean(String(row.designation || '').trim()));
    return [...at].sort((a, b) => full(b) - full(a) || String(a.id).localeCompare(String(b.id), 'en', {numeric: true}))[0];
  };
  for (const number of numbers) {
    const joined = found.filter(row => row.number === number && row.source === 'joined' && LIVE_EMPLOYEE.has(String(row.status || 'ACTIVE').toUpperCase()));
    const lines = found.filter(row => row.number === number && row.source === 'register');
    const single = joined.length ? one(joined, options.siteId) : one(lines, options.siteId);
    const person = single || (joined.length ? null : sameLine(lines, options.siteId)), duplicate = Boolean(person) && !single;
    options.trace?.decisions.push({number, joinedLive: joined.length, registerLines: lines.length, picked: person ? `${person.source} ${person.id}` : '',
      reason: person ? (joined.length ? 'live joined employee' : 'Employee Master line') + (duplicate ? ', the fullest of the Employee Master lines that hold this number at one site under one name'
        : (joined.length || lines.length) > 1 ? ', at the site being read' : '')
        : joined.length > 1 ? `${joined.length} live joined employees share this number, none (or more than one) at the site being read`
        : lines.length > 1 ? `${lines.length} Employee Master lines share this number, none (or more than one) at the site being read`
        : 'no live joined employee and no Employee Master line with this number'});
    if (!person) continue;
    people.push(person);
    // Leave or OD may be kept against any record of the person (joined or register line): all count as this person.
    for (const row of [...joined, ...lines]) aliasOf.set(String(row.id), String(person.id));
  }
  if (!people.length) return none;
  // Leave and OD of a joined employee are kept against its record, those of an Employee Master line (picked in Apply Leave /
  // Apply OD, or imported: approved-leave-import.mjs) against the line's own id. Owner, 1 Dec 2026 (Majri OB's approved
  // leave of Nov-26): before, only joined employees were read, so an Employee Master person's leave never reached the
  // Final Report and the payslip.
  const ids = [...aliasOf.keys()];
  const own = row => ({...row, employee_id: aliasOf.get(String(row.employee_id || '')) || row.employee_id});
  const [holidays, leaves, ods, compOffs] = await Promise.all([
    db.query(HOLIDAYS, [from, to]),
    ids.length ? db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'fromDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate') AS to_date,
      concat_ws(' ',t.code,t.name) AS leave_type,r.status='APPROVED' AS approved,coalesce(t.data->>'isPaid','') AS is_paid FROM hr_records r
     LEFT JOIN hr_records t ON t.id::text=r.data->>'leaveTypeId' AND t.kind='leaveTypes'
     WHERE r.kind='leaveRequests' AND r.status IN ('APPROVED','PENDING') AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'fromDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$2
     ORDER BY r.status='APPROVED' DESC`, [ids, from, to]) : {rows: []},
    ids.length ? db.query(`SELECT r.data->>'employeeId' AS employee_id,${OD_EMPLOYEE_NUMBER_SQL} AS employee_number,r.data->>'outDutyDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate') AS to_date,${vtcSql()} AS vtc FROM hr_records r
     WHERE r.kind='outDutyRequests' AND r.status='APPROVED' AND (r.data->>'employeeId'=ANY($1::text[]) OR ${OD_EMPLOYEE_NUMBER_SQL}=ANY($4::text[])) AND r.data->>'outDutyDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate')>=$2`, [ids, from, to, people.map(p => p.number).filter(Boolean)]) : {rows: []},
    readCompOffDays(db, people.map(p => p.number), from, to)
  ]);
  const register = buildRegister({from, to, today, policy,
    employees: people.map(p => ({id: p.id, code: p.code || '', name: p.name || '', siteId: p.site_id || '', siteCode: p.site_code || '', site: p.site || '', siteType: p.site_type || '',
      department: p.department || '', designation: p.designation || '', shift: '', exceptions: rangesFor(options.exceptions, p.code), weeklyOff: p.weekly_off || ''})),
    compOffs,
    holidays: holidays.rows.map(h => ({date: h.date, siteId: h.site_id, name: h.name})),
    leaves: leaves.rows.map(own).map(leaveOf),
    ods: attendanceOds(ods.rows.map(own), people)});
  if (options.trace) Object.assign(options.trace, {leavesRead: leaves.rows, odsRead: ods.rows, odsUsed: attendanceOds(ods.rows.map(own), people)});
  return {register, people};
}

/**
 * Calendar check (owner, 3 Dec 2026: CMLL19648's approved OD showed A and the cause could not be seen from the screens).
 * Read only. For one employee number: every employee record and Employee Master line that holds it (any status), which
 * one the HR calendar picks and why, every OD request of the number in the dates (any status), what the calendar read
 * and the calendar mark of each day, exactly as Rectification and the Final Report compute it.
 */
export async function checkHrCalendar(db, code, from, to, today, siteId = '') {
  const number = employeeNumber(code);
  if (!number) return {number: '', error: 'Enter an employee number such as CMLL19648.'};
  const {rows: records} = await db.query(`
   SELECT 'joined' AS source,e.id::text AS id,e.code,e.name,e.status,e.data->>'siteId' AS site_id,coalesce(s.name,'') AS site,e.updated_at::text AS updated
   FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
   WHERE e.kind='employees' AND hr_employee_number(e.code)=$1
   UNION ALL
   SELECT 'register',r.id::text,r.data->>'employeeId',r.name,coalesce(r.data->>'status',''),r.site_id::text,coalesce(r.site_name,''),''
   FROM hr_employee_master_register r WHERE hr_employee_number(r.data->>'employeeId')=$1`, [number]);
  const {rows: odRequests} = await db.query(`SELECT r.id::text AS id,r.code,r.status,r.data->>'employeeId' AS employee_id,${OD_EMPLOYEE_NUMBER_SQL} AS employee_number,
    r.data->>'outDutyDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate') AS to_date,r.data->>'dutyType' AS duty_type
   FROM hr_records r WHERE r.kind='outDutyRequests' AND (${OD_EMPLOYEE_NUMBER_SQL}=$1 OR r.data->>'employeeId'=ANY($4::text[]) OR r.code ILIKE '%'||$1)
    AND r.data->>'outDutyDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate')>=$2 ORDER BY r.data->>'outDutyDate'`,
  [number, from, to, records.map(r => r.id)]);
  const trace = {decisions: []};
  const {register, people} = await calendarRegister(db, [number], from, to, today, {siteId: siteId || undefined, trace});
  const row = register.rows[0];
  return {number, from, to, siteId, records, odRequests, decision: trace.decisions[0] || null, picked: people[0]?.id || '',
    leavesRead: trace.leavesRead || [], odsRead: trace.odsRead || [], odsUsed: trace.odsUsed || [],
    days: row ? row.days.map(d => ({date: d.date, calendar: d.calendar || '', note: d.note || ''})) : []};
}

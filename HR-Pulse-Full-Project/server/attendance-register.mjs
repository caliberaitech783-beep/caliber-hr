/* Attendance register: the server-side day calculation.
   Biometric punches of linked employees are grouped into duty days by their
   shift, then each day is rated with the attendance HR policy
   (attendance-policy.mjs). Holidays, approved leave / OD and completed gate
   passes are added from the HR records. */
import {DEFAULT_POLICY, validatePolicy, clockMinutes, evaluateDay, isExempt, summarizeMonth,
  workingHoursRuleSite, isDriverOrOperator, standardHours, workingHoursStatus} from './attendance-policy.mjs';
import {exceptionRanges, rangesFor, exemptOn} from './biometric-exceptions.mjs';
import {workingHoursNumber} from './working-hours.mjs';

const DAY_MS = 86_400_000;
/** Punches imported from the machines' .DAT files (Attendance Management › Biometric Attendance › Manual Biometric). */
export const DAT_PUNCHES = 'hr_dat_punches';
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
const daysInMonth = date => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();

/** Gate pass minutes from its actual gate out / back in times, else the planned times. */
export function gatePassMinutes(pass) {
  const steps = Array.isArray(pass.history) ? pass.history : [];
  const approvedAt = stage => [...steps].reverse().find(step => Number(step?.stage) === stage && step?.decision === 'APPROVED')?.at;
  const out = stampMinutes(indiaStamp(approvedAt(2))), back = stampMinutes(indiaStamp(approvedAt(3)));
  if (out != null && back != null && back > out) return back - out;
  const planned = clockMinutes(pass.outTime), expected = clockMinutes(pass.returnTime);
  return planned != null && expected != null && expected > planned ? expected - planned : 0;
}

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
 * ods {employeeId,from,to} · gatePasses {employeeId,date,minutes}
 */
export function buildRegister({from, to, today, policy = DEFAULT_POLICY, employees = [], punches = [], holidays = [], leaves = [], ods = [], gatePasses = [],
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
      const onLeave = !!leave, leaveCode = leave?.compOff ? 'CO' : 'L';
      const onDuty = ods.some(o => o.employeeId === employee.id && between(date, o.from, o.to));
      let status = result.status, note = '';
      const weeklyOff = employee.siteType === 'Office' && new Date(number * DAY_MS).getUTCDay() === 0;
      // The HR calendar for the day (whatever the punches say): the roster's trip card line shows it too.
      const calendar = holiday ? 'H' : onLeave ? leaveCode : onDuty ? 'OD' : weeklyOff ? 'WO' : '';
      const left = ruled && !!employee.leavingDate && date > employee.leavingDate;
      if (!times.length) {
        status = holiday ? 'H' : onLeave ? leaveCode : onDuty ? 'OD' : weeklyOff ? 'WO' : exempt ? 'P' :
          left ? 'LF' : ruled && offlineDays.has(employee.id + '|' + date) ? 'DO' : 'A';
        if (holiday) note = holiday.name || 'Holiday';
        else if (status === 'P' && listed) note = 'Biometric exception: marked present, no punch needed';
        if (status === 'LF') note = `Left on ${employee.leavingDate}`;
        if (status === 'DO') note = 'Device offline — the machine recorded no punch this day; regularize';
      } else if (status !== 'P' && (onLeave || onDuty)) {
        status = onDuty ? 'OD' : leaveCode;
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
    for (const status of ['H', 'L', 'CO', 'OD', 'WO', 'IN', 'DO', 'LF']) total[status] = days.filter(day => day.status === status).length;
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

// Build the NCL A-Form map once per query. Current entries keep it directly on data; older workbook imports
// retain it in sources[].fields as [label,value]. Expanding those sources once avoids a scan for every punch ID.
/** NCL's .DAT files (Jayant, Dudhichua) identify a person by A-Form No.; WCL's by the Employee ID number. */
export const usesAForm = siteName => /^(?:jayant|dudhichua)\b/i.test(String(siteName || '').trim());
export const nclAFormRows = employeeFilter => `
 SELECT e.id AS employee_id,regexp_replace(upper(coalesce(e.data->>'aFormNo','')),'[^A-Z0-9]','','g') AS a_form
 FROM hr_employee_master_register e
 WHERE regexp_replace(upper(coalesce(e.data->>'aFormNo','')),'[^A-Z0-9]','','g')<>'' ${employeeFilter}
 UNION
 SELECT e.id AS employee_id,regexp_replace(upper(coalesce(field->>1,'')),'[^A-Z0-9]','','g') AS a_form
 FROM hr_employee_master_register e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.data->'sources')='array' THEN e.data->'sources' ELSE '[]'::jsonb END) source
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field
 WHERE jsonb_typeof(field)='array'
  AND regexp_replace(upper(coalesce(field->>0,'')),'[^A-Z0-9]','','g') IN ('AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER')
  AND regexp_replace(upper(coalesce(field->>1,'')),'[^A-Z0-9]','','g')<>'' ${employeeFilter}`;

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

const designationKey = text => String(text || '').replace(/\s+/g, ' ').trim().toUpperCase();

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

/**
 * Working-hours rules of a Manual Biometric read (null when the site is not switched on). For each person under the rules:
 * working hours from Employee Master, else the one standard of the same designation at their site, else their own duties of
 * the last 30 days (at least 5 In → Out, rounded to 8 / 11 / 12 h); their usual In hour (for a wrong In/Out key); and the
 * days on which every machine they use recorded no punch at all (device offline).
 */
export async function loadWorkingHoursRules(db, {policy, workingHoursSite, employees, manualMatches, punchTable, devices, from, to}) {
  if (!workingHoursRuleSite(policy, workingHoursSite)) return null;
  const ruled = employees.filter(e => !isDriverOrOperator(e.designation, e.department) && !isExempt(e.designation, policy));
  const ruledIds = new Set(ruled.map(e => String(e.id)));
  const matches = manualMatches.filter(m => ruledIds.has(String(m.employee_id)));
  const people = new Map();
  if (!matches.length) return {people, offline: []};
  const siteIds = [...new Set(ruled.map(e => e.site_id).filter(Boolean))];
  const [profiles, standards, deviceDays] = await inTurns([
    () => db.query(`WITH m AS (SELECT * FROM unnest($1::text[],$2::text[],$3::uuid[]) AS m(device_serial,biometric_id,employee_id)),
      p AS (SELECT m.employee_id,p.device_serial,p.punched_at AS t,p.punch_type AS k FROM m
       JOIN ${punchTable} p ON p.device_serial=m.device_serial AND p.biometric_id=m.biometric_id
        AND p.punched_at>=$4::date-30 AND p.punched_at<$5::date+2),
      q AS (SELECT employee_id,device_serial,t,k,lead(t) OVER w AS nt,lead(k) OVER w AS nk FROM p WINDOW w AS (PARTITION BY employee_id ORDER BY t))
     SELECT employee_id,
      mode() WITHIN GROUP (ORDER BY extract(hour FROM t)::int) FILTER (WHERE k IN ('0','4')) AS usual_in,
      array_agg(extract(hour FROM t)::int) FILTER (WHERE k IN ('0','4') AND nk IN ('1','5') AND nt-t BETWEEN interval '3 hours' AND interval '16 hours') AS duty_in_hours,
      (count(*) FILTER (WHERE k IN ('0','4') AND nk IN ('1','5') AND nt-t BETWEEN interval '3 hours' AND interval '16 hours'))::int AS duties,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM nt-t)/3600)
       FILTER (WHERE k IN ('0','4') AND nk IN ('1','5') AND nt-t BETWEEN interval '3 hours' AND interval '16 hours') AS median_hours,
      array_agg(DISTINCT device_serial) AS devices
     FROM q GROUP BY employee_id`,
    [matches.map(m => m.device_serial), matches.map(m => m.biometric_id), matches.map(m => m.employee_id), from, to]),
    () => siteIds.length ? db.query(`SELECT site_id::text AS site_id,coalesce(data->>'designation','') AS designation,array_agg(DISTINCT data->>'workingHours') AS hours
     FROM hr_employee_master_register WHERE site_id::text=ANY($1::text[]) AND coalesce(data->>'workingHours','')<>'' GROUP BY 1,2`, [siteIds]) : {rows: []},
    () => devices?.length ? db.query(`SELECT device_serial,to_char(punched_at,'YYYY-MM-DD') AS day,count(*)::int AS punches FROM ${punchTable}
     WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date+1 GROUP BY 1,2`, [devices, from, to]) : {rows: []}
  ]);
  // One clear standard per designation at a site: every line with hours says the same number of hours.
  const standard = new Map();
  for (const row of standards.rows) {
    const values = [...new Set((row.hours || []).map(workingHoursNumber).filter(Boolean))];
    const key = row.site_id + '|' + designationKey(row.designation);
    standard.set(key, values.length === 1 ? values[0] : null);
  }
  const profile = new Map(profiles.rows.map(row => [String(row.employee_id), row]));
  const recorded = new Set(deviceDays.rows.filter(row => Number(row.punches) > 0).map(row => row.device_serial + '|' + row.day));
  const offline = [];
  for (const e of ruled) {
    const id = String(e.id), own = profile.get(id);
    const master = workingHoursNumber(e.working_hours);
    const byDesignation = standard.get(String(e.site_id || '') + '|' + designationKey(e.designation)) || null;
    const byPunches = own && Number(own.duties) >= 5 ? standardHours(Number(own.median_hours)) : null;
    const [workingHours, hoursSource] = master ? [master, 'master'] : byDesignation ? [byDesignation, 'designation'] : byPunches ? [byPunches, 'punches'] : [null, 'missing'];
    people.set(id, {workingHours, hoursSource, usualInHour: own?.usual_in == null ? null : Number(own.usual_in),
      usualInHours: usualInHours(own?.duty_in_hours, own?.usual_in), leavingDate: String(e.leaving_date || '').slice(0, 10)});
    const used = Array.isArray(own?.devices) ? own.devices.filter(Boolean) : [];
    if (!used.length) continue;
    for (let number = dayNumber(from); number <= dayNumber(to); number++) {
      const date = dateOf(number);
      if (used.every(serial => !recorded.has(serial + '|' + date))) offline.push(id + '|' + date);
    }
  }
  return {people, offline};
}

/** options.policy / options.holidays: already read by the caller (the site roster reads them once for its two halves). */
export async function loadRegister(db, sites, from, to, today, options = {}) {
  const {devices = null, employeeIds = null, manual = false, matchAForm = false, manualMatches = [], workingHoursSite = '',
    historyOnly = new Set()} = options;
  // manual: Manual Biometric, the punches imported from the machines' .DAT files (dat-import.mjs).
  const punchTable = manual ? DAT_PUNCHES : 'hr_attendance_punches';
  const policy = options.policy || (await readPolicy(db)).policy;
  const employeeQuery=manual?`
   SELECT e.id,e.data->>'employeeId' AS code,e.name,e.site_id,e.site_code,e.site_name AS site,'' AS site_type,
    coalesce(nullif(e.data->>'aFormNo',''),(SELECT field->>1
     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.data->'sources')='array' THEN e.data->'sources' ELSE '[]'::jsonb END) source
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field
     WHERE jsonb_typeof(field)='array' AND regexp_replace(upper(coalesce(field->>0,'')),'[^A-Z0-9]','','g') IN ('AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER')
      AND nullif(trim(field->>1),'') IS NOT NULL LIMIT 1),'') AS a_form_no,
    '' AS shift,NULL AS starts,NULL AS ends,coalesce(e.data->>'designation','') AS designation,
    coalesce(e.data->>'department','') AS department,'0' AS daily_wage,
    coalesce(e.data->>'workingHours','') AS working_hours,coalesce(e.data->>'leavingDate','') AS leaving_date
   FROM hr_employee_master_register e
   WHERE e.id=ANY($1::uuid[])
   ORDER BY e.name,e.data->>'employeeId'`:`
   SELECT DISTINCT e.id,e.code,e.name,e.data->>'siteId' AS site_id,site.code AS site_code,site.name AS site,site.data->>'siteType' AS site_type,
    sh.name AS shift,sh.data->>'startTime' AS starts,sh.data->>'endTime' AS ends,
    coalesce(nullif(des.name,''),e.data->>'designation',e.data#>>'{fields,Designation}',e.data#>>'{officeData,Designation}','') AS designation,
    coalesce(nullif(dep.name,''),e.data->>'department',e.data#>>'{fields,Department}',e.data#>>'{officeData,Department}',e.data#>>'{officeData,Department *}','') AS department,
    e.data->>'dailyWage' AS daily_wage
   FROM hr_attendance_links l
   JOIN hr_records e ON e.id=l.employee_id AND e.kind='employees'
   LEFT JOIN hr_records site ON site.id::text=e.data->>'siteId' AND site.kind='sites'
   LEFT JOIN hr_records sh ON sh.id::text=e.data->>'shiftId' AND sh.kind='shifts'
   LEFT JOIN hr_records dep ON dep.id::text=e.data->>'departmentId' AND dep.kind='departments'
   LEFT JOIN hr_records des ON des.id::text=e.data->>'designationId' AND des.kind='designations'
   WHERE CASE WHEN $2::uuid[] IS NULL THEN ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1)) ELSE e.id=ANY($2::uuid[]) END
   ORDER BY e.name,e.code`;
  // historyOnly (working-hours rules): people read only for their days without a punch; keep the staff under the rules.
  const employees = (await db.query(employeeQuery, manual?[employeeIds]:[employeeIds ? null : sites, employeeIds])).rows
    .filter(e => !historyOnly.has(String(e.id)) || (!isDriverOrOperator(e.designation, e.department) && !isExempt(e.designation, policy)));
  const ids = employees.map(e => e.id);
  if (!ids.length) return buildRegister({from, to, today, policy});
  // Biometric Exception Master: who is exempt from punching in these dates (read once by the site roster).
  const exceptions = options.exceptions || await exceptionRanges(db, from, to);
  const [punches, holidays, leaves, ods, passes, pay] = await inTurns([
    () => db.query(manual?`WITH identity_map AS (
      SELECT * FROM unnest($3::text[],$4::text[],$5::uuid[]) AS m(device_serial,biometric_id,employee_id)
     )
     SELECT m.employee_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,p.punch_type AS type,
      coalesce(nullif(d.name,''),'Machine '||d.machine_no,p.device_serial) AS place FROM identity_map m
     JOIN ${punchTable} p ON p.device_serial=m.device_serial AND p.biometric_id=m.biometric_id
      AND p.punched_at>=$1::date-1 AND p.punched_at<$2::date+2
     LEFT JOIN hr_dat_machines d ON d.machine_key=p.device_serial
     ORDER BY m.employee_id,p.punched_at,p.punch_type`:`SELECT l.employee_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI') AS at,
      coalesce(nullif(d.location,''),nullif(d.name,''),p.device_serial) AS place FROM ${punchTable} p
     JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
     LEFT JOIN hr_attendance_devices d ON d.serial=p.device_serial
     WHERE l.employee_id=ANY($1::uuid[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2
      AND ($4::text[] IS NULL OR p.device_serial=ANY($4::text[]))`, manual?[from,to,manualMatches.map(m=>m.device_serial),manualMatches.map(m=>m.biometric_id),manualMatches.map(m=>m.employee_id)]:[ids, from, to, devices]),
    () => options.holidays ? {rows: options.holidays} : db.query(HOLIDAYS, [from, to]),
    () => db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'fromDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate') AS to_date,
      concat_ws(' ',t.code,t.name) AS leave_type FROM hr_records r
     LEFT JOIN hr_records t ON t.id::text=r.data->>'leaveTypeId' AND t.kind='leaveTypes'
     WHERE r.kind='leaveRequests' AND r.status='APPROVED' AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'fromDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$2`, [ids, from, to]),
    () => db.query(`SELECT data->>'employeeId' AS employee_id,data->>'outDutyDate' AS from_date,coalesce(nullif(data->>'toDate',''),data->>'outDutyDate') AS to_date FROM hr_records
     WHERE kind='outDutyRequests' AND status='APPROVED' AND data->>'employeeId'=ANY($1::text[]) AND data->>'outDutyDate'<=$3 AND coalesce(nullif(data->>'toDate',''),data->>'outDutyDate')>=$2`, [ids, from, to]),
    () => db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'passDate' AS date,r.data->>'outTime' AS out_time,r.data->>'returnTime' AS return_time,a.history
     FROM hr_records r LEFT JOIN LATERAL (SELECT history FROM hr_approvals WHERE record_id=r.id ORDER BY created_at DESC LIMIT 1) a ON true
     WHERE r.kind='gatePasses' AND r.status='APPROVED' AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'passDate' BETWEEN $2 AND $3`, [ids, from, to]),
    () => db.query(`SELECT DISTINCT ON (employee_id) employee_id,amounts FROM hr_salary_structure
     WHERE employee_id=ANY($1::uuid[]) AND month<=$2 ORDER BY employee_id,month DESC`, [ids, to.slice(0, 7)])
  ]);
  const monthly = new Map(pay.rows.map(row => [String(row.employee_id),
    ['basic', 'hra', 'fixedAllowance'].reduce((sum, key) => sum + (Number(row.amounts?.[key]) || 0), 0)]));
  const rules = manual ? await loadWorkingHoursRules(db, {policy, workingHoursSite, employees, manualMatches, punchTable, devices, from, to}) : null;
  return buildRegister({
    from, to, today, policy, workingHoursSite: rules ? workingHoursSite : '', offline: rules?.offline || [],
    employees: employees.map(e => ({id: String(e.id), code: e.code, aFormNo: e.a_form_no || '', name: e.name, siteId: e.site_id || '', siteCode: e.site_code || '',
      site: e.site || '', siteType: e.site_type || '', department: e.department || '', shift: e.shift || '', starts: e.starts, ends: e.ends, designation: e.designation || '',
      dailyWage: Number(e.daily_wage) || 0, monthlyPay: monthly.get(String(e.id)) || 0, exceptions: rangesFor(exceptions, e.code),
      ...(rules?.people.get(String(e.id)) || {})})),
    punches: punches.rows.map(p => ({employeeId: String(p.employee_id), at: p.at, where: devices ? p.place : '', type: p.type ?? ''})),
    holidays: holidays.rows.map(h => ({date: h.date, siteId: h.site_id, name: h.name})),
    leaves: leaves.rows.map(l => ({employeeId: l.employee_id, from: l.from_date, to: l.to_date, compOff: isCompOff(l.leave_type)})),
    ods: ods.rows.map(o => ({employeeId: o.employee_id, from: o.from_date, to: o.to_date})),
    gatePasses: passes.rows.map(p => ({employeeId: p.employee_id, date: p.date,
      minutes: gatePassMinutes({history: p.history, outTime: p.out_time, returnTime: p.return_time})}))
  });
}

/**
 * Attendance roster › Biometric for one site (owner, 22 Nov 2026): everyone who punched on that site's machines in these
 * dates, whatever site their HR record shows, with In / Out from those machines and every punch with its machine.
 * Machine IDs not linked to an employee are listed too (linked: false), rated on calendar days.
 * site {id,name,siteType}. Returns the register plus the site's machines (status, last punch, punches in these dates).
 */
export async function loadSiteRegister(db, site, from, to, today, options = {}) {
  const manual=options.manual===true,punchTable=manual?DAT_PUNCHES:'hr_attendance_punches';
  // NCL's exported log identifies a person by A-Form No.; WCL exports the Employee ID.
  const matchAForm=manual&&usesAForm(site.name);
  const {rows: machines} = await db.query(manual?`SELECT d.machine_key AS serial,coalesce(nullif(d.name,''),'Machine '||d.machine_no) AS name,'Machine '||d.machine_no AS location,
    '' AS ip_address,NULL AS last_contact,false AS online,'' AS bridge_name,
    (SELECT to_char(max(p.punched_at),'YYYY-MM-DD HH24:MI') FROM ${punchTable} p WHERE p.device_serial=d.machine_key AND p.punched_at<$3::date+2) AS last_punch,
    (SELECT count(*) FROM ${punchTable} p WHERE p.device_serial=d.machine_key AND p.punched_at>=$2::date AND p.punched_at<$3::date+1)::int AS punches
   FROM hr_dat_machines d WHERE d.site_id=$1 ORDER BY d.machine_no`:`SELECT d.serial,d.name,d.location,d.ip_address,d.last_contact,coalesce(d.last_contact>now()-interval '2 minutes',false) AS online,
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
  // Manual Biometric always uses the working-hours rules agreed for DAT files (owner, 28 Nov 2026), whatever the policy switch.
  const saved = (await readPolicy(db)).policy;
  const policy = manual ? {...saved, workingHoursSites: [...new Set([...(saved.workingHoursSites || []), site.name])]} : saved;
  // Biometric Exception Master: an exempt employee of this site is on the roster although nobody punched for them.
  const exceptions = await exceptionRanges(db, from, to);
  const exemptRows = async present => {
    const have = new Set(present.map(row => employeeNumber(row.code)).filter(Boolean));
    const numbers = [...exceptions.keys()].filter(number => !have.has(number));
    if (!numbers.length) return [];
    const {register, people} = await calendarRegister(db, numbers, from, to, today, {policy, exceptions});
    const here = new Set(people.filter(p => String(p.site_id || '') === String(site.id)).map(p => p.id));
    return register.rows.filter(row => here.has(row.id)).map(row => ({...row, linked: true, machinesUsed: []}));
  };
  if (!machines.length) return {from, to, policy, site: site.name, machines: machineList, rows: await exemptRows([]), dutyVersion: BIOMETRIC_DUTY_VERSION};
  const serials = machines.map(m => m.serial);
  const place = new Map(machineList.map(m => [m.serial, m.location || m.name || m.serial]));
  const idQuery=manual?(matchAForm?`WITH employee_aforms AS (${nclAFormRows('AND e.site_id=$4')}), punch_ids AS (
    SELECT p.device_serial,p.biometric_id FROM ${punchTable} p
    WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date AND p.punched_at<$3::date+1
    GROUP BY 1,2
   )
   SELECT p.device_serial,p.biometric_id,e.employee_id,coalesce(u.name,'') AS machine_name,
    count(e.employee_id) OVER (PARTITION BY p.device_serial,p.biometric_id) AS match_count
   FROM punch_ids p
   LEFT JOIN employee_aforms e ON e.a_form=regexp_replace(upper(coalesce(p.biometric_id,'')),'[^A-Z0-9]','','g')
   LEFT JOIN hr_attendance_device_users u ON u.device_serial=p.device_serial AND u.biometric_id=p.biometric_id
   GROUP BY 1,2,3,4`:`WITH punch_ids AS (
    SELECT p.device_serial,p.biometric_id FROM ${punchTable} p
    WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date AND p.punched_at<$3::date+1
    GROUP BY 1,2
   )
   SELECT p.device_serial,p.biometric_id,e.id AS employee_id,coalesce(u.name,'') AS machine_name,
    count(e.id) OVER (PARTITION BY p.device_serial,p.biometric_id) AS match_count
   FROM punch_ids p
   LEFT JOIN hr_employee_master_register e ON hr_employee_number(e.data->>'employeeId')=hr_employee_number(p.biometric_id) AND hr_employee_number(p.biometric_id)<>''
   LEFT JOIN hr_attendance_device_users u ON u.device_serial=p.device_serial AND u.biometric_id=p.biometric_id
   GROUP BY 1,2,3,4`):`SELECT p.device_serial,p.biometric_id,l.employee_id,coalesce(u.name,'') AS machine_name
   FROM ${punchTable} p
   LEFT JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
   LEFT JOIN hr_attendance_device_users u ON u.device_serial=p.device_serial AND u.biometric_id=p.biometric_id
   WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2
   GROUP BY 1,2,3,4`;
  const {rows: ids} = await db.query(idQuery, manual&&matchAForm?[serials, from, to, site.id]:[serials, from, to]);
  const isUniqueMatch = r => Boolean(r.employee_id) && (!manual || Number(r.match_count) === 1);
  // Working-hours rules: people who punched on these machines in the 30 days before, but not in these dates, are read
  // too, so that a day without a punch shows A, DO (device offline) or LF instead of nothing. Only staff under the rules
  // are kept from them (loadRegister drops drivers, operators and exempt roles: their blank days stay as they were).
  let historyOnly = new Set();
  if (manual && workingHoursRuleSite(policy, site.name)) {
    const before = dateOf(dayNumber(from) - 30), dayBefore = dateOf(dayNumber(from) - 1);
    const {rows: earlier} = await db.query(idQuery, matchAForm ? [serials, before, dayBefore, site.id] : [serials, before, dayBefore]);
    const known = new Set(ids.filter(isUniqueMatch).map(r => String(r.employee_id)));
    const extra = earlier.filter(r => isUniqueMatch(r) && !known.has(String(r.employee_id)));
    historyOnly = new Set(extra.map(r => String(r.employee_id)));
    ids.push(...extra);
  }
  const used = new Map();
  for (const r of ids) {
    const key = isUniqueMatch(r) ? String(r.employee_id) : `u:${r.device_serial}|${r.biometric_id}`;
    used.set(key, [...(used.get(key) || []), `${place.get(r.device_serial)} · ${r.biometric_id}`]);
  }
  const linkedIds = [...new Set(ids.filter(isUniqueMatch).map(r => String(r.employee_id)))];
  const manualMatches=manual?ids.filter(isUniqueMatch).map(r=>({device_serial:String(r.device_serial),biometric_id:String(r.biometric_id),employee_id:String(r.employee_id)})):[];
  // The policy and the holidays are the same for the linked and the unlinked half: read once, not once for each.
  const holidays = ids.length ? (await db.query(HOLIDAYS, [from, to])).rows : [];
  const linked = linkedIds.length ? (await loadRegister(db, null, from, to, today, {devices: serials, employeeIds: linkedIds, manual, matchAForm, manualMatches, policy, holidays, exceptions,
    workingHoursSite: manual ? site.name : '', historyOnly})).rows : [];
  const unlinked = [...new Map(ids.filter(r => !isUniqueMatch(r))
    .map(r => [`${r.device_serial}|${r.biometric_id}`, r])).values()];
  const unlinkedKeys=new Set(unlinked.map(r=>`${r.device_serial}|${r.biometric_id}`));
  let others = [];
  if (unlinked.length) {
    const unlinkedBiometricIds=[...new Set(unlinked.map(r=>String(r.biometric_id)))];
    const {rows: punches} = await db.query(manual?`SELECT p.device_serial,p.biometric_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI') AS at FROM ${punchTable} p
       WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2
        AND p.biometric_id=ANY($4::text[])`:`SELECT p.device_serial,p.biometric_id,to_char(p.punched_at,'YYYY-MM-DD HH24:MI') AS at FROM ${punchTable} p
       LEFT JOIN hr_attendance_links l ON l.device_serial=p.device_serial AND l.biometric_id=p.biometric_id
       WHERE l.employee_id IS NULL AND p.device_serial=ANY($1::text[]) AND p.punched_at>=$2::date-1 AND p.punched_at<$3::date+2`, manual?[serials, from, to, unlinkedBiometricIds]:[serials, from, to]);
    others = buildRegister({from, to, today, policy,
      employees: unlinked.map(r => ({id: `u:${r.device_serial}|${r.biometric_id}`, code: manual?r.biometric_id:'', aFormNo: manual&&matchAForm?r.biometric_id:'', name: manual?(Number(r.match_count)>1?`Duplicate ${matchAForm?'A-Form Number':'Employee ID'}`:'Employee not found'):r.machine_name || `Machine ID ${r.biometric_id}`,
        siteId: String(site.id), site: site.name, siteType: site.siteType || '', designation: ''})),
      punches: punches.filter(p=>!manual||unlinkedKeys.has(`${p.device_serial}|${p.biometric_id}`)).map(p => ({employeeId: `u:${p.device_serial}|${p.biometric_id}`, at: p.at, where: place.get(p.device_serial)})),
      holidays: holidays.map(h => ({date: h.date, siteId: h.site_id, name: h.name}))}).rows;
  }
  // Manual Biometric is a site attendance report: the selected site's machines determine the rows. Keep an
  // employee's HR/home site out of this column, otherwise a Dudhichua report appears to contain Sasti or Majri
  // logs even though the punches came from Dudhichua's machine.
  const rows = [...linked.map(r => ({...r, ...(manual?{siteId:String(site.id),site:site.name}:{}), linked: true})), ...others.map(r => ({...r, linked: false}))]
    .map(r => ({...r, machinesUsed: [...new Set(used.get(r.id) || [])]}));
  rows.push(...await exemptRows(rows));
  return {from, to, policy, site: site.name, machines: machineList, rows, dutyVersion: BIOMETRIC_DUTY_VERSION};
}

/** "CMPL8812", "CMLL08812", "8812" → "8812" (the database's hr_employee_number): one person whatever the prefix. */
export const employeeNumber = value => {
  const text = String(value || '').toUpperCase().replace(/[\s/-]/g, '');
  return /^(CMPL|CMLL)?\d{1,9}$/.test(text) ? text.replace(/^(CMPL|CMLL)/, '').replace(/^0+/, '') : '';
};

/**
 * HR calendar of trip card people (owner, 28 Nov 2026): the drivers and operators on a site's trip cards who have no
 * biometric line there still get their approved leave / comp off, approved OD, their site's public holidays and the
 * absent days in the roster. `codes`: the employee codes on the trip cards. The person is found by number, a joined
 * employee first (leave and OD are kept against a joined employee), else the Employee Master register line; a number
 * that two joined employees, or two register lines, hold is left out. No punches are read: every day is the calendar
 * day (H, L, CO, OD, WO for an office) or A.
 */
export async function loadHrCalendar(db, codes, from, to, today) {
  const numbers = [...new Set((codes || []).map(employeeNumber).filter(Boolean))].slice(0, 3000);
  if (!numbers.length) return {from, to, rows: []};
  const {register} = await calendarRegister(db, numbers, from, to, today);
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
    hr_employee_number(e.code) AS number
   FROM hr_records e
   LEFT JOIN hr_records site ON site.id::text=e.data->>'siteId' AND site.kind='sites'
   LEFT JOIN hr_records dep ON dep.id::text=e.data->>'departmentId' AND dep.kind='departments'
   LEFT JOIN hr_records des ON des.id::text=e.data->>'designationId' AND des.kind='designations'
   WHERE e.kind='employees' AND hr_employee_number(e.code)=ANY($1::text[])
   UNION ALL
   SELECT 'register',r.id::text,r.data->>'employeeId',r.name,r.site_id::text,r.site_code,r.site_name,'',
    coalesce(r.data->>'designation',''),coalesce(r.data->>'department',''),hr_employee_number(r.data->>'employeeId')
   FROM hr_employee_master_register r WHERE hr_employee_number(r.data->>'employeeId')=ANY($1::text[])`, [numbers]);
  const people = [];
  for (const number of numbers) {
    const joined = found.filter(row => row.number === number && row.source === 'joined');
    const lines = found.filter(row => row.number === number && row.source === 'register');
    const person = joined.length === 1 ? joined[0] : !joined.length && lines.length === 1 ? lines[0] : null;
    if (person) people.push(person);
  }
  if (!people.length) return none;
  const ids = people.filter(p => p.source === 'joined').map(p => p.id);
  const [holidays, leaves, ods] = await Promise.all([
    db.query(HOLIDAYS, [from, to]),
    ids.length ? db.query(`SELECT r.data->>'employeeId' AS employee_id,r.data->>'fromDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate') AS to_date,
      concat_ws(' ',t.code,t.name) AS leave_type FROM hr_records r
     LEFT JOIN hr_records t ON t.id::text=r.data->>'leaveTypeId' AND t.kind='leaveTypes'
     WHERE r.kind='leaveRequests' AND r.status='APPROVED' AND r.data->>'employeeId'=ANY($1::text[]) AND r.data->>'fromDate'<=$3 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$2`, [ids, from, to]) : {rows: []},
    ids.length ? db.query(`SELECT data->>'employeeId' AS employee_id,data->>'outDutyDate' AS from_date,coalesce(nullif(data->>'toDate',''),data->>'outDutyDate') AS to_date FROM hr_records
     WHERE kind='outDutyRequests' AND status='APPROVED' AND data->>'employeeId'=ANY($1::text[]) AND data->>'outDutyDate'<=$3 AND coalesce(nullif(data->>'toDate',''),data->>'outDutyDate')>=$2`, [ids, from, to]) : {rows: []}
  ]);
  const register = buildRegister({from, to, today, policy,
    employees: people.map(p => ({id: p.id, code: p.code || '', name: p.name || '', siteId: p.site_id || '', siteCode: p.site_code || '', site: p.site || '', siteType: p.site_type || '',
      department: p.department || '', designation: p.designation || '', shift: '', exceptions: rangesFor(options.exceptions, p.code)})),
    holidays: holidays.rows.map(h => ({date: h.date, siteId: h.site_id, name: h.name})),
    leaves: leaves.rows.map(l => ({employeeId: l.employee_id, from: l.from_date, to: l.to_date, compOff: isCompOff(l.leave_type)})),
    ods: ods.rows.map(o => ({employeeId: o.employee_id, from: o.from_date, to: o.to_date}))});
  return {register, people};
}

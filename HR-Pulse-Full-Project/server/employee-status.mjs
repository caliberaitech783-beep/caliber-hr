/* The automatic Employee Status of the employee form (asked on 26 December 2026: "if any site employee (excluding
   office staff) & driver / operator is absent beyond 30 days … on 31 day … it should be Leave … and if the same is
   continued for 90 days and beyond 90 days the status will be Inactive"; "Employee Status is shown only").

   Shown only: nothing is saved, and the Status of the Employee Master (ACTIVE, LEFT) is never changed by it.
   Days absent in a row = the days counted since the last day at work, up to yesterday:
   - a day at work: a locked Final Report day of P, P*, HD, HC, OD or C; a punch of the person on a machine of the
     site; for a driver or operator also a duty on a saved trip card day (any site) that is not Absent;
   - a day counted: one HR Pulse can judge: the site's machines recorded punches that day, the person has a locked
     Final Report line of the day (not DO), or, for a driver or operator, the site's trip cards of the day are saved.
     Weekly offs, holidays and approved leave are counted; a day with no machine log, no file and no saved trip
     cards is not (it is never held against the person);
   - days before the date of joining are not looked at; office staff and a person on the Biometric Exception Master
     are always Working.
   31 to 89 days: Leave. 90 and more: Inactive. It goes back to Working with the first day at work.
   The build's choices beyond his words; a driver's status is only as good as the trip card days saved in HR Pulse.
   Read with a few small statements for one person, only when the form asks for it. */
import {employeeNumber, needsLicence, addDays} from './dashboard-data.mjs';

export const LEAVE_AFTER_DAYS = 30, INACTIVE_FROM_DAYS = 90, STATUS_LOOK_BACK_DAYS = 150;
const AT_WORK = new Set(['P', 'P*', 'HD', 'HC', 'OD', 'C']);
const showDay = day => `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;

/** The status from the days: present (Set), counted (Set), from the first day looked at to yesterday. */
export function statusFromDays({present, counted, from, to}) {
  let absent = 0, last = '';
  for (let day = to; day >= from; day = addDays(day, -1)) {
    if (present.has(day)) { last = day; break; }
    if (counted.has(day)) absent++;
  }
  const status = absent >= INACTIVE_FROM_DAYS ? 'Inactive' : absent > LEAVE_AFTER_DAYS ? 'Leave' : 'Working';
  return {status, absent, lastPresent: last};
}

/** {status, absent, lastPresent, note} of one person of loadPeople; site: its Site Master line; aForm: the line's A-Form No. */
export async function employeeStatus(pool, {person, site, today, aForm = ''}) {
  const office = site?.type === 'Office' || ['CMLL-CO', 'CMLL-HO'].includes(String(site?.code || '').toUpperCase());
  if (office) return {status: 'Working', absent: 0, lastPresent: '', note: 'Office staff: not judged by days absent.'};
  const number = person.number || employeeNumber(person.code);
  if (!number || !site?.id) return {status: 'Not known', absent: 0, lastPresent: '', note: 'No employee number or site on record.'};
  const to = addDays(today, -1);
  let from = addDays(today, -STATUS_LOOK_BACK_DAYS);
  if (person.joined && person.joined > from) from = person.joined;
  if (from > to) return {status: 'Working', absent: 0, lastPresent: '', note: 'Joined on ' + showDay(person.joined) + '.'};
  const exempt = (await pool.query(`SELECT 1 FROM hr_biometric_exceptions WHERE employee_number=$1 AND removed_at IS NULL AND from_date<=$2::date AND (to_date IS NULL OR to_date>=$2::date) LIMIT 1`, [number, to])).rows.length;
  if (exempt) return {status: 'Working', absent: 0, lastPresent: '', note: 'On the Biometric Exception Master: no punch needed.'};
  const present = new Set(), counted = new Set();
  const locked = (await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,status FROM hr_dat_final WHERE day BETWEEN $2::date AND $3::date AND hr_employee_number(employee_code)=$1`, [number, from, to])).rows;
  for (const row of locked) { if (AT_WORK.has(row.status)) present.add(row.day); else if (row.status !== 'DO') counted.add(row.day); }
  const machines = (await pool.query('SELECT machine_key FROM hr_dat_machines WHERE site_id=$1', [site.id])).rows.map(row => row.machine_key);
  if (machines.length) {
    // NCL machines hold the A-Form No.; the others the employee number.
    const ncl = String(site.code || '').toUpperCase().startsWith('NCL-'), form = String(aForm || '').replace(/\D/g, '').replace(/^0+/, '');
    const ids = [...new Set((ncl ? [form] : [number]).filter(Boolean).flatMap(id => [id, id.padStart(4, '0'), id.padStart(5, '0'), id.padStart(6, '0')]))];
    if (ids.length) for (const row of (await pool.query(`SELECT DISTINCT to_char(punched_at,'YYYY-MM-DD') AS day FROM hr_dat_punches
      WHERE device_serial=ANY($1::text[]) AND biometric_id=ANY($2::text[]) AND punched_at>=$3::date AND punched_at<$4::date+1`, [machines, ids, from, to])).rows) present.add(row.day);
    // A driver or operator is on trip cards: a day without a punch says nothing of them, so only their trip card days are counted.
    if (!needsLicence(person)) for (const row of (await pool.query(`SELECT to_char(d,'YYYY-MM-DD') AS day FROM generate_series($2::date,$3::date,interval '1 day') d
      WHERE EXISTS(SELECT 1 FROM hr_dat_punches p WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=d AND p.punched_at<d+interval '1 day')`, [machines, from, to])).rows) counted.add(row.day);
  }
  const driver = needsLicence(person);
  if (driver) {
    // The number is digits only, so it is safe inside the path; CMPL, CMLL and leading zeros are one number.
    const code = `like_regex "^(CMPL|CMLL)?0*${number}$" flag "i"`;
    const path = `$[*] ? ((@.caliberCode ${code} || @.employeeId ${code}) && @.status != "Absent")`;
    for (const row of (await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,site,jsonb_path_exists(rows,$3::jsonpath) AS here FROM hr_trip_card_days
      WHERE day BETWEEN $1::date AND $2::date AND mis_changed_at IS NULL`, [from, to, path])).rows) {
      if (row.here) present.add(row.day);
      else if (String(row.site).toLowerCase() === String(site.name || '').toLowerCase()) counted.add(row.day);
    }
  }
  const out = statusFromDays({present, counted, from, to});
  if (!present.size && !counted.size) return {status: 'Not known', absent: 0, lastPresent: '', note: 'No attendance of this site is in HR Pulse for the last ' + STATUS_LOOK_BACK_DAYS + ' days.'};
  const since = out.lastPresent ? 'last at work on ' + showDay(out.lastPresent) : 'no day at work since ' + showDay(from);
  return {...out, note: `${out.absent} day${out.absent === 1 ? '' : 's'} absent in a row, ${since}.` + (driver ? ' Trip cards as saved in HR Pulse.' : '')};
}

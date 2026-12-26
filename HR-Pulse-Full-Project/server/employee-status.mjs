/* The automatic Employee Status (asked on 26 December 2026: "if any site employee (excluding office staff) & driver /
   operator is absent beyond 30 days … on 31 day … it should be Leave … and if the same is continued for 90 days and
   beyond 90 days the status will be Inactive"; "Employee Status is shown only"; then "add employee status column in
   Serial No. 1 lists also").

   Shown only: nothing is saved, and the Status of the Employee Master (ACTIVE, LEFT) is never changed by it.
   Days absent in a row = the days counted since the last day at work, up to yesterday:
   - a day at work: a locked Final Report day of P, P*, HD, HC, OD or C; a punch of the person on a machine of the
     site; for a driver or operator also a duty on a saved trip card day (any site) that is not Absent;
   - a day counted: one HR Pulse can judge for the site. A driver or operator (on trip cards): the site's trip cards of
     the day are saved. Everybody else: the site's machines recorded punches that day, or the site has locked Final
     Report lines of the day (other than DO and P*). Weekly offs, holidays and approved leave are counted; a day with no
     machine log, no file and no saved trip cards is not (it is never held against the person);
   - days before the date of joining are not looked at; office staff and a person on the Biometric Exception Master
     are always Working.
   31 to 89 days: Leave. 90 and more: Inactive. It goes back to Working with the first day at work.
   The build's choices beyond his words; a driver's status is only as good as the trip card days saved in HR Pulse.

   One reading for everybody (the lists of Serial No. 1 show thousands of people): a few statements for each site, one
   after another, never one for each person. The Dashboard keeps it ten minutes; the form reads the same one, so the
   form and the lists never differ. */
import {employeeNumber, needsLicence, addDays} from './dashboard-data.mjs';

export const LEAVE_AFTER_DAYS = 30, INACTIVE_FROM_DAYS = 90, STATUS_LOOK_BACK_DAYS = 150;
export const AT_WORK = Object.freeze(['P', 'P*', 'HD', 'HC', 'OD', 'C']);
const showDay = day => `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
const digits = value => String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
const isOffice = site => site?.type === 'Office' || ['CMLL-CO', 'CMLL-HO'].includes(String(site?.code || '').toUpperCase());
const later = (a, b) => !a || (b && b > a) ? b : a;
const NOT_KNOWN = note => ({status: 'Not known', absent: 0, lastPresent: '', note});
const WORKING = note => ({status: 'Working', absent: 0, lastPresent: '', note});

/** The status from the days: last (the last day at work, or ''), counted (sorted days), from the first day looked at to yesterday. */
export function statusFromDays({last, counted, from, to}) {
  const absent = counted.filter(day => day >= from && day <= to && (!last || day > last)).length;
  return {status: absent >= INACTIVE_FROM_DAYS ? 'Inactive' : absent > LEAVE_AFTER_DAYS ? 'Leave' : 'Working', absent, lastPresent: last && last >= from ? last : ''};
}

/** Everybody's status: Map(person id → {status, absent, lastPresent, note}). people and sites are loadPeople's. */
export async function loadEmployeeStatuses(pool, {people, sites, today}) {
  const to = addDays(today, -1), from = addDays(today, -STATUS_LOOK_BACK_DAYS), out = new Map();
  const exempt = new Set((await pool.query(`SELECT employee_number FROM hr_biometric_exceptions WHERE removed_at IS NULL AND from_date<=$1::date AND (to_date IS NULL OR to_date>=$1::date)`, [to])).rows.map(row => row.employee_number));
  // The last duty of each number on a saved trip card day of any site, and the days each site has saved.
  const drove = new Map(), cardDays = new Map();
  for (const row of (await pool.query(`SELECT site,to_char(day,'YYYY-MM-DD') AS day FROM hr_trip_card_days WHERE day BETWEEN $1::date AND $2::date AND mis_changed_at IS NULL ORDER BY day`, [from, to])).rows) {
    const key = String(row.site).toLowerCase();
    if (!cardDays.has(key)) cardDays.set(key, []);
    cardDays.get(key).push(row.day);
  }
  for (const key of cardDays.keys()) for (const row of (await pool.query(`SELECT COALESCE(NULLIF(hr_employee_number(r->>'caliberCode'),''),hr_employee_number(r->>'employeeId')) AS n,to_char(max(t.day),'YYYY-MM-DD') AS last
    FROM hr_trip_card_days t, jsonb_array_elements(CASE WHEN jsonb_typeof(t.rows)='array' THEN t.rows ELSE '[]'::jsonb END) r
    WHERE lower(t.site)=$3 AND t.day BETWEEN $1::date AND $2::date AND t.mis_changed_at IS NULL AND COALESCE(r->>'status','')<>'Absent' GROUP BY 1`, [from, to, key])).rows) if (row.n) drove.set(row.n, later(drove.get(row.n), row.last));
  const bySite = new Map();
  for (const person of people) if (!person.gone) { if (!bySite.has(person.siteId)) bySite.set(person.siteId, []); bySite.get(person.siteId).push(person); }
  for (const [siteId, list] of bySite) {
    const site = sites.find(one => one.id === siteId);
    if (!site) { for (const person of list) out.set(person.id, NOT_KNOWN('No site on record.')); continue; }
    if (isOffice(site)) { for (const person of list) out.set(person.id, WORKING('Office staff: not judged by days absent.')); continue; }
    // The locked Final Report of the site: each number's last day at work, and the days that hold locked lines.
    const lockedLast = new Map(), staffDays = new Set();
    for (const row of (await pool.query(`SELECT hr_employee_number(employee_code) AS n,to_char(max(day),'YYYY-MM-DD') AS last FROM hr_dat_final
      WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date AND status=ANY($4::text[]) GROUP BY 1`, [siteId, from, to, AT_WORK])).rows) if (row.n) lockedLast.set(row.n, row.last);
    for (const row of (await pool.query(`SELECT DISTINCT to_char(day,'YYYY-MM-DD') AS day FROM hr_dat_final WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date AND status NOT IN ('DO','P*')`, [siteId, from, to])).rows) staffDays.add(row.day);
    // The site's machines: each machine ID's last punch, and the days the machines recorded anybody.
    const punched = new Map(), machines = (await pool.query('SELECT machine_key FROM hr_dat_machines WHERE site_id=$1', [siteId])).rows.map(row => row.machine_key);
    if (machines.length) {
      for (const row of (await pool.query(`SELECT biometric_id,to_char(max(punched_at),'YYYY-MM-DD') AS last FROM hr_dat_punches
        WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date+1 GROUP BY 1`, [machines, from, to])).rows) { const id = digits(row.biometric_id); if (id) punched.set(id, later(punched.get(id), row.last)); }
      for (const row of (await pool.query(`SELECT to_char(d,'YYYY-MM-DD') AS day FROM generate_series($2::date,$3::date,interval '1 day') d
        WHERE EXISTS(SELECT 1 FROM hr_dat_punches p WHERE p.device_serial=ANY($1::text[]) AND p.punched_at>=d AND p.punched_at<d+interval '1 day')`, [machines, from, to])).rows) staffDays.add(row.day);
    }
    const staff = [...staffDays].sort(), cards = cardDays.get(String(site.name || '').toLowerCase()) || [];
    // NCL machines hold the A-Form No.; the others the employee number.
    const ncl = String(site.code || '').toUpperCase().startsWith('NCL-');
    for (const person of list) {
      const number = person.number || employeeNumber(person.code);
      if (!number) { out.set(person.id, NOT_KNOWN('No employee number on record.')); continue; }
      if (exempt.has(number)) { out.set(person.id, WORKING('On the Biometric Exception Master: no punch needed.')); continue; }
      const driver = needsLicence(person), since = person.joined && person.joined > from ? person.joined : from;
      if (since > to) { out.set(person.id, WORKING('Joined on ' + showDay(person.joined) + '.')); continue; }
      const machineId = ncl ? digits(person.aForm) : digits(number);
      let last = later(lockedLast.get(number), machineId ? punched.get(machineId) : '');
      if (driver) last = later(last, drove.get(number));
      // A driver or operator is on trip cards: a day without a punch says nothing of them, so only the trip card days count.
      const counted = driver ? cards : staff;
      if (!counted.length && !last) { out.set(person.id, NOT_KNOWN(driver ? 'No trip card day of this site is saved in HR Pulse for the last ' + STATUS_LOOK_BACK_DAYS + ' days.' : 'No attendance of this site is in HR Pulse for the last ' + STATUS_LOOK_BACK_DAYS + ' days.')); continue; }
      const got = statusFromDays({last: last || '', counted, from: since, to});
      const when = got.lastPresent ? 'last at work on ' + showDay(got.lastPresent) : 'no day at work since ' + showDay(since);
      out.set(person.id, {...got, note: `${got.absent} day${got.absent === 1 ? '' : 's'} absent in a row, ${when}.` + (driver ? ' Trip cards as saved in HR Pulse.' : '')});
    }
  }
  return out;
}

/** The words of a list's column: Working, Leave · 42 days, Inactive · 120 days, Not known. */
export const statusWords = one => !one ? 'Not known' : one.status === 'Leave' || one.status === 'Inactive' ? `${one.status} · ${one.absent} days` : one.status;

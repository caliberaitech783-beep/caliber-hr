// Biometric Exception Master (owner, 28 Nov 2026): "allow users to add or remove employees from the biometric
// exception list ... it should fetch from employee master (employee id). Employees added to this list should be
// exempted from mandatory biometric punching, and their attendance should be generated automatically by the system.
// Employees not added to this list should continue following the existing biometric attendance process."
//
// The attendance register already exempts some designations (Attendance Policy › Exempt roles): no punch is asked of
// them and a working day is Present, with no late, early, miss punch or cut. This master gives one employee the same
// treatment, by Employee ID, from a date. On an exempt day the register still shows the public holiday, approved
// leave / comp off, approved OD and an office's weekly off; every other day is P, punched or not.
//
// One entry per employee number while it is active (CMPL123 = CMLL123 = 123). Removing an entry ends the exemption
// with the day before; the entry is kept, so earlier days stay as they were generated.
// From date and To date (owner, 3 Dec 2026: "i need from date and to date here and it should work on it"): an entry
// may be given its last exempt day when it is added (blank = until removed). The register reads to_date, so from the
// day after it the biometric process applies again by itself. Adding the person again after that day closes the ended
// entry (kept, "Exemption period ended") and starts a new one.
// The list as shown decides (owner, 3 Dec 2026: 21808 was listed 11-11-2026 to 30-11-2026 and the roster showed him
// present from 01-11-2026, "it should work as per the master defined"): an entry removed on the day it was added is taken
// back whole (it exempts no day), and adding a person again replaces every removed entry of theirs whose dates meet the
// new ones (it exempts no day either). Locked Final Report days that only such an entry made present go back to what was
// locked (undoLockedDays). The old dates are kept in the remove reason and the audit.
// A driver is never taken: a driver's attendance comes from the trip card and logbook (the Attendance Policy's rule).
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
const isDriver = designation => text(designation).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').split(' ').includes('DRIVER');
export const EXCEPTION_BACK_DAYS = 62, EXCEPTION_AHEAD_DAYS = 31, EXCEPTION_MAX_DAYS = 366, FIND_LIMIT = 20;
const dmy = date => `${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}`;

/**
 * Who is exempt in these dates: Map(employee number → [{from,to}]), `to` '' while the entry is active.
 * The attendance register asks this on every read, so it never fails the register: before the table exists
 * (a server not restarted yet) nobody is exempt.
 */
export async function exceptionRanges(db, from, to) {
  const ranges = new Map();
  let rows;
  try {
    rows = (await db.query(`SELECT employee_number AS number,to_char(from_date,'YYYY-MM-DD') AS from_date,coalesce(to_char(to_date,'YYYY-MM-DD'),'') AS to_date
      FROM hr_biometric_exceptions WHERE from_date<=$2::date AND (to_date IS NULL OR to_date>=$1::date)`, [from, to]))?.rows;
  } catch (error) {
    if (error?.code === '42P01') return ranges;
    throw error;
  }
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.number || (row.to_date && row.to_date < row.from_date)) continue;
    (ranges.get(row.number) || ranges.set(row.number, []).get(row.number)).push({from: row.from_date, to: row.to_date});
  }
  return ranges;
}
/** The ranges of one Employee ID ([] when not exempt). */
export const rangesFor = (ranges, code) => ranges?.get?.(employeeNumber(code)) || [];
/** True when `date` is inside one of the ranges ({from,to}; to '' = still on the list). */
export const exemptOn = (ranges, date) => (ranges || []).some(range => range.from <= date && (!range.to || date <= range.to));

/** Owner, 3 Dec 2026: "if any user is added in exception master his attendence should fetch as present". Days already
    locked in Rectification › Final Report (hr_dat_final) are what payroll, comp off and Pulse-II read, so the list must
    reach them too: a locked day of a listed employee that biometric left not worked (A, MP, HD, DO, HM) becomes P, and a
    locked day of the employee's site with no line of the employee gets one (P, or the day's holiday / leave / OD / weekly
    off). Leave, holiday, OD and the like already locked stay. Safe to run again: it changes only what is still not P. */
export const NOT_WORKED = ['A', 'MP', 'HD', 'DO', 'HM'];
export const LOCKED_REMARK = 'Biometric exception: present, no punch needed';
const CALENDAR_FINAL = {PL: 'PL', L: 'L', CO: 'CO', C: 'C', HC: 'HC', OD: 'OD', VTC: 'VTC', H: 'PH', WO: 'WO'};
export async function presentOnLockedDays(db, {number = null, today = indiaDay, calendar = null} = {}) {
  const updated = (await db.query(`UPDATE hr_dat_final f SET status='P',remark=$2||' (was '||f.status||')'
    FROM hr_biometric_exceptions x
    WHERE hr_employee_number(f.employee_code)=x.employee_number AND f.day>=x.from_date AND (x.to_date IS NULL OR f.day<=x.to_date)
      AND f.status=ANY($3::text[]) AND ($1::text IS NULL OR x.employee_number=$1)`, [number, LOCKED_REMARK, NOT_WORKED]))?.rowCount || 0;
  const missing = (await db.query(`SELECT x.employee_number AS number,x.employee_id AS code,x.name,x.designation,x.department,l.site_id::text AS site_id,
      to_char(l.day,'YYYY-MM-DD') AS day,
      (SELECT f.person_key FROM hr_dat_final f WHERE f.site_id=l.site_id AND hr_employee_number(f.employee_code)=x.employee_number ORDER BY f.day DESC LIMIT 1) AS key
    FROM hr_biometric_exceptions x JOIN hr_dat_locks l ON l.site_id=x.site_id AND l.day>=x.from_date AND (x.to_date IS NULL OR l.day<=x.to_date)
    WHERE ($1::text IS NULL OR x.employee_number=$1)
      AND NOT EXISTS (SELECT 1 FROM hr_dat_final f WHERE f.site_id=l.site_id AND f.day=l.day AND hr_employee_number(f.employee_code)=x.employee_number)
    ORDER BY x.employee_number,l.day`, [number]))?.rows || [];
  if (!missing.length) return {updated, added: 0};
  const days = missing.map(r => r.day).sort();
  const read = calendar || (await import('./attendance-register.mjs')).loadHrCalendar;
  const marks = await read(db, [...new Set(missing.map(r => r.code))], days[0], days.at(-1), today());
  const held = new Map((marks?.rows || []).flatMap(r => (r.days || []).filter(d => d.calendar).map(d => [employeeNumber(r.code) + '|' + d.date, d.calendar])));
  const rows = missing.map(r => {
    const status = CALENDAR_FINAL[held.get(r.number + '|' + r.day)] || 'P';
    return [r.site_id, r.day, r.key || 'EX-' + r.code, r.code, r.name, r.designation || '', r.department || '', status, status === 'P' ? LOCKED_REMARK : ''];
  });
  const col = i => rows.map(r => r[i]);
  await db.query(`INSERT INTO hr_dat_final(site_id,day,person_key,employee_code,name,designation,department,status,bio_status,remark)
    SELECT x.s::uuid,x.d::date,x.k,x.c,x.n,x.g,x.t,x.st,'',x.r
    FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[]) AS x(s,d,k,c,n,g,t,st,r)
    ON CONFLICT (site_id,day,person_key) DO NOTHING`, [0, 1, 2, 3, 4, 5, 6, 7, 8].map(col));
  return {updated, added: rows.length};
}

/** Locked Final Report days made present by an entry (presentOnLockedDays) that no entry covers any more go back to what
    was locked: a changed day to its old status, a day added only for the entry is taken out. number: one employee, or all. */
export const WAS_PATTERN = '\\(was ([A-Z]+)\\)$';
const NOT_COVERED = `NOT EXISTS (SELECT 1 FROM hr_biometric_exceptions x WHERE x.employee_number=hr_employee_number(f.employee_code)
      AND x.from_date<=f.day AND (x.to_date IS NULL OR f.day<=x.to_date))`;
export async function undoLockedDays(db, {number = null} = {}) {
  const restored = (await db.query(`UPDATE hr_dat_final f SET status=substring(f.remark from $3),remark=''
    WHERE ($1::text IS NULL OR hr_employee_number(f.employee_code)=$1) AND f.status='P' AND starts_with(f.remark,$2||' (was ')
      AND substring(f.remark from $3) IS NOT NULL AND ${NOT_COVERED}`, [number, LOCKED_REMARK, WAS_PATTERN]))?.rowCount || 0;
  const removed = (await db.query(`DELETE FROM hr_dat_final f
    WHERE ($1::text IS NULL OR hr_employee_number(f.employee_code)=$1) AND f.status='P' AND f.remark=$2 AND f.bio_status='' AND ${NOT_COVERED}`,
    [number, LOCKED_REMARK]))?.rowCount || 0;
  // A day locked in Rectification while an entry covered it was saved P with this remark and bio P (dat-rectification.mjs,
  // bio.exception): with no entry covering it now it is A, as a day with no punch asked and none counted.
  const relocked = (await db.query(`UPDATE hr_dat_final f SET status='A',bio_status='',remark=$3
    WHERE ($1::text IS NULL OR hr_employee_number(f.employee_code)=$1) AND f.status='P' AND f.remark=$2 AND f.bio_status='P' AND ${NOT_COVERED}`,
    [number, LOCKED_REMARK, NOT_IN_FORCE]))?.rowCount || 0;
  return {restored: restored + relocked, removed};
}
export const NOT_IN_FORCE = 'Biometric exception not in force this day: locked as P, now A';

/** Removed entries that exempt no day any more: one removed on the day it was added, and one whose dates meet an entry of
    the same person added after it. Their to_date becomes the day before from_date. Safe to run again. Returns the numbers. */
export const TAKEN_BACK = 'taken back the day it was added';
export async function takeBackReplaced(db, {number = null} = {}) {
  const {rows} = await db.query(`WITH hit AS (
      SELECT o.id,(SELECT 'replaced by the entry from '||to_char(n.from_date,'DD-MM-YYYY')||coalesce(' to '||to_char(n.to_date,'DD-MM-YYYY'),'')
          FROM hr_biometric_exceptions n
          WHERE n.employee_number=o.employee_number AND n.id<>o.id AND n.added_at>o.added_at AND (n.to_date IS NULL OR n.to_date>=n.from_date)
            AND n.from_date<=o.to_date AND (n.to_date IS NULL OR n.to_date>=o.from_date)
          ORDER BY n.added_at LIMIT 1) AS replaced,
        (o.removed_at AT TIME ZONE 'Asia/Kolkata')::date=(o.added_at AT TIME ZONE 'Asia/Kolkata')::date AS same_day
      FROM hr_biometric_exceptions o
      WHERE ($1::text IS NULL OR o.employee_number=$1) AND o.removed_at IS NOT NULL AND o.to_date IS NOT NULL AND o.to_date>=o.from_date)
    UPDATE hr_biometric_exceptions o SET to_date=o.from_date-1,
      remove_reason=coalesce(nullif(o.remove_reason,''),'Removed')||'; '||coalesce(hit.replaced,$2)
        ||' (was '||to_char(o.from_date,'DD-MM-YYYY')||' to '||to_char(o.to_date,'DD-MM-YYYY')||')'
    FROM hit WHERE o.id=hit.id AND (hit.replaced IS NOT NULL OR hit.same_day)
    RETURNING o.employee_number AS number`, [number, TAKEN_BACK]);
  return [...new Set((rows || []).map(row => row.number))];
}

async function access(db, profile) {
  if (!grantedMenus(profile).has('Master Configuration')) throw fail('Master Configuration access is required.', 403);
  return siteIds(db, profile);
}

const entryColumns = `x.id,x.employee_number AS number,x.employee_id AS "employeeId",x.name,x.site,x.department,x.designation,
  to_char(x.from_date,'YYYY-MM-DD') AS "fromDate",coalesce(to_char(x.to_date,'YYYY-MM-DD'),'') AS "toDate",x.reason,
  x.added_by AS "addedBy",x.added_at AS "addedAt",coalesce(x.removed_by,'') AS "removedBy",x.removed_at AS "removedAt",coalesce(x.remove_reason,'') AS "removeReason"`;
const person = row => ({employeeId: text(row.data?.employeeId), name: text(row.name || row.data?.name), site: text(row.site_name), siteId: row.site_id || null,
  department: text(row.data?.department), designation: text(row.data?.designation), status: text(row.data?.status).toUpperCase()});

export function createBiometricExceptions(pool, {today = indiaDay} = {}) {
  // The employee of an Employee ID, from Employee Master (imported lines and joined employees), inside the login's sites.
  const lookup = async (db, scope, number) => (await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2`, [scope, number])).rows;
  return {
    /**
     * ?find=text: up to 20 employees of Employee Master for the Add box (Employee ID or name).
     * Otherwise the list: the active entries, and with ?removed=1 the removed ones too.
     */
    async biometricExceptions(profile, params) {
      const scope = await access(pool, profile);
      const find = text(params?.get?.('find')).slice(0, 100);
      if (find) {
        if (find.length < 2) return {employees: []};
        const number = employeeNumber(find);
        const {rows} = await pool.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
            AND (($2<>'' AND hr_employee_number(data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',name,data->>'employeeId')),lower($3))>0)
          ORDER BY (hr_employee_number(data->>'employeeId')=$2) DESC,lower(name),id LIMIT ${FIND_LIMIT}`, [scope, number, find]);
        const numbers = rows.map(row => employeeNumber(row.data?.employeeId)).filter(Boolean);
        const listed = new Set(numbers.length ? (await pool.query('SELECT employee_number FROM hr_biometric_exceptions WHERE removed_at IS NULL AND employee_number=ANY($1::text[])', [numbers])).rows.map(row => row.employee_number) : []);
        return {employees: rows.map(row => ({...person(row), siteId: undefined, onList: listed.has(employeeNumber(row.data?.employeeId)), driver: isDriver(row.data?.designation)}))};
      }
      const removed = params?.get?.('removed') === '1';
      const {rows} = await pool.query(`SELECT ${entryColumns} FROM hr_biometric_exceptions x
        WHERE ($1::uuid[] IS NULL OR x.site_id=ANY($1)) AND ($2 OR x.removed_at IS NULL)
        ORDER BY (x.removed_at IS NOT NULL),lower(x.name),x.added_at`, [scope, removed]);
      return {entries: rows, today: today(), canEdit: true};
    },
    async addBiometricException(profile, input) {
      const scope = await access(pool, profile);
      const number = employeeNumber(input?.employeeId), day = today();
      if (!number) throw fail('Enter a valid Employee ID.');
      const fromDate = text(input?.fromDate) || day, reason = text(input?.reason);
      if (!isDate(fromDate)) throw fail('Choose the date the exemption starts.');
      if (fromDate < addDays(day, -EXCEPTION_BACK_DAYS)) throw fail(`The exemption can start at most ${EXCEPTION_BACK_DAYS} days back.`);
      if (fromDate > addDays(day, EXCEPTION_AHEAD_DAYS)) throw fail(`The exemption can start at most ${EXCEPTION_AHEAD_DAYS} days ahead.`);
      const toDate = text(input?.toDate);
      if (toDate && !isDate(toDate)) throw fail('Choose the last day of the exemption, or leave To date blank.');
      if (toDate && toDate < fromDate) throw fail('To date cannot be before From date.');
      if (toDate && toDate > addDays(fromDate, EXCEPTION_MAX_DAYS - 1)) throw fail(`The exemption can run at most ${EXCEPTION_MAX_DAYS} days; leave To date blank to keep it until removed.`);
      if (reason.length < 5 || reason.length > 500 || reason.includes('\0')) throw fail('Write why this employee is exempt (5 to 500 letters).');
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['biometric-exception:' + number]);
        const found = await lookup(db, scope, number);
        if (!found.length) throw fail(`Employee ID ${text(input.employeeId)} is not in Employee Master, or is outside your sites.`, 404);
        if (found.length > 1) throw fail(`Employee ID ${text(input.employeeId)} is on more than one line of Employee Master. Correct that first.`, 409);
        const employee = person(found[0]);
        if (employee.status === 'LEFT') throw fail(`${employee.name} has left. A person who has left is not put on the exception list.`, 409);
        if (isDriver(employee.designation)) throw fail(`${employee.name} is a driver (${employee.designation}). A driver's attendance comes from the trip card and logbook, so a driver is not exempted here.`, 409);
        const current = (await db.query(`SELECT id,coalesce(to_char(to_date,'YYYY-MM-DD'),'') AS to_date FROM hr_biometric_exceptions
          WHERE employee_number=$1 AND removed_at IS NULL FOR UPDATE`, [number])).rows[0];
        if (current && (!current.to_date || current.to_date >= fromDate || current.to_date >= day)) {
          throw fail(`${employee.name} (${employee.employeeId}) is already on the exception list${current.to_date ? ` up to ${dmy(current.to_date)}` : ''}.`, 409);
        }
        if (current) {
          // Its period is over: keep it as ended and start the new one.
          await db.query('UPDATE hr_biometric_exceptions SET removed_by=$2,removed_at=now(),remove_reason=$3 WHERE id=$1', [current.id, profile.actor, `Exemption period ended ${dmy(current.to_date)}`]);
        }
        const id = randomUUID();
        await db.query(`INSERT INTO hr_biometric_exceptions(id,employee_number,employee_id,name,site_id,site,department,designation,from_date,to_date,reason,added_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$11,$12)`, [id, number, employee.employeeId, employee.name, employee.siteId, employee.site, employee.department, employee.designation, fromDate, toDate || null, reason, profile.actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'ADD','biometricExceptions',$2,$3)",
          [profile.actor, id, {employeeId: employee.employeeId, name: employee.name, site: employee.site, fromDate, toDate, reason}]);
        // Removed entries of the person whose dates meet the new ones exempt no day any more, and the locked days only
        // they made present go back (owner, 3 Dec 2026: "it should work as per the master defined").
        const replaced = await takeBackReplaced(db, {number});
        const undone = await undoLockedDays(db, {number});
        if (replaced.length || undone.restored || undone.removed) await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'REPLACED','biometricExceptions',$2,$3)",
          [profile.actor, id, {employeeId: employee.employeeId, name: employee.name, fromDate, toDate, ...undone}]);
        // Days already locked in the Final Report become present too (owner, 3 Dec 2026).
        const locked = await presentOnLockedDays(db, {number, today});
        if (locked.updated || locked.added) await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'LOCKED_PRESENT','biometricExceptions',$2,$3)",
          [profile.actor, id, {employeeId: employee.employeeId, name: employee.name, fromDate, ...locked}]);
        await db.query('COMMIT');
        return {added: true, id, employeeId: employee.employeeId, name: employee.name, fromDate, toDate, lockedDaysPresent: locked.updated + locked.added,
          lockedDaysUndone: undone.restored + undone.removed};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
    // The exemption ends with yesterday (or its own To date when that is earlier): from today the employee follows the biometric process again.
    async removeBiometricException(profile, id, input) {
      const scope = await access(pool, profile);
      const reason = text(input?.reason);
      if (reason.length < 5 || reason.length > 500 || reason.includes('\0')) throw fail('Write why this employee is taken off the list (5 to 500 letters).');
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const entry = (await db.query(`SELECT id,employee_number,employee_id,name,site,to_char(from_date,'YYYY-MM-DD') AS from_date,coalesce(to_char(to_date,'YYYY-MM-DD'),'') AS to_date,
            to_char(added_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS added_day FROM hr_biometric_exceptions
          WHERE id=$1 AND removed_at IS NULL AND ($2::uuid[] IS NULL OR site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
        if (!entry) throw fail('This entry is not on the exception list any more.', 404);
        // An entry whose own To date has already passed keeps it. One removed on the day it was added is taken back
        // whole: it exempts no day (owner, 3 Dec 2026: the list as shown decides).
        const day = today(), yesterday = addDays(day, -1), takenBack = entry.added_day === day;
        const lastDay = takenBack ? addDays(entry.from_date, -1) : entry.to_date && entry.to_date < yesterday ? entry.to_date : yesterday;
        await db.query('UPDATE hr_biometric_exceptions SET to_date=$2::date,removed_by=$3,removed_at=now(),remove_reason=$4 WHERE id=$1',
          [id, lastDay, profile.actor, takenBack ? `${reason}; ${TAKEN_BACK}` : reason]);
        const undone = takenBack ? await undoLockedDays(db, {number: entry.employee_number}) : {restored: 0, removed: 0};
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'REMOVE','biometricExceptions',$2,$3)",
          [profile.actor, id, {employeeId: entry.employee_id, name: entry.name, site: entry.site, fromDate: entry.from_date, lastDay, reason, ...(takenBack ? {takenBack, ...undone} : {})}]);
        await db.query('COMMIT');
        return {removed: true, lastDay, ...(takenBack ? {takenBack: true, lockedDaysUndone: undone.restored + undone.removed} : {})};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
  };
}

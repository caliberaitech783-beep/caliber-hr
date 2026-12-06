// OT edit per day / per duty (owner, 6 Dec 2026): OT is paid again (OT_PAID), and the OT hours of one trip card duty
// (driver / operator, from Pulse-II) or of one biometric staff day can be changed. Site HR raises the change with a reason,
// the Regional HR (RHR) approves or rejects it. An approved change replaces the OT of that duty or day everywhere HR Pulse
// shows it; a later approved change of the same duty replaces the earlier one (REPLACED).
//
// GET  /api/attendance/ot?from=&to=            → {changes, canRequest, canApprove, actor}  (the login's sites)
// GET  /api/attendance/ot                       → the queue of the login's sites, waiting first
// GET  /api/attendance/ot?find=text             → up to 20 employees for a staff change
// POST /api/attendance/ot {action:'request',kind:'TRIP',dutyId,site,day,shift,employeeId,name,designation,computedHours,hours,reason}
// POST /api/attendance/ot {action:'request',kind:'STAFF',employeeId,day,hours,reason}
// POST /api/attendance/ot {action:'cancel'|'approve'|'reject',id,reason?}
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {datRegister, usesAForm, canonicalDatBiometricId} from './dat-import.mjs';
import {hierarchyRecipients, queueTelegram, leaveBot} from './telegram.mjs';
import {SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {SALARY_HOLD_RHR} from './salary-hold.mjs';

export const OT_MAX_HOURS = 16, OT_REASON_MIN = 5, OT_BACK_DAYS = 62, OT_QUEUE_LIMIT = 300, OT_RANGE_DAYS = 31;
const HR_URL = 'https://hrpulse.cmll.in/#Attendance%20Management';
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const lower = value => text(value).toLowerCase();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = value => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const dmy = day => String(day || '').split('-').reverse().join('-');

/** The fixed Regional HR logins: the region RHRs of the site staff route and the Salary Hold RHRs. */
export const RHR_LOGINS = Object.freeze([...new Set([...SITE_STAFF_REGIONAL_HR.map(r => r.username), ...SALARY_HOLD_RHR].map(lower))]);
/** Site HR (or Office HR): Attendance Management, not a PM. */
export const otRequester = profile => grantedMenus(profile).has('Attendance Management') && !isProjectManager(profile);

/** Hours of OT: 0 to 16, in steps of half an hour. */
export function otHours(value) {
  const hours = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > OT_MAX_HOURS || Math.round(hours * 2) !== hours * 2)
    throw fail(`OT hours are 0 to ${OT_MAX_HOURS}, in steps of half an hour.`);
  return hours;
}
export function otReason(value) {
  const reason = text(value).replace(/\s+/g, ' ');
  if (reason.length < OT_REASON_MIN || reason.length > 500) throw fail(`Write the reason for the OT change (${OT_REASON_MIN} to 500 letters).`);
  return reason;
}
/** A trip card duty id as HR Pulse builds it (misAttendanceModel dutyKey): [[siteKey, day, shift], EMPLOYEE]. */
export function tripDutyId(value, {day, employeeId}) {
  let outer, inner;
  try { outer = JSON.parse(text(value)); inner = JSON.parse(outer?.[0]); } catch { outer = null; }
  if (!Array.isArray(outer) || outer.length !== 2 || !Array.isArray(inner) || inner.length !== 3 || text(value).length > 400)
    throw fail('Choose a trip card duty.');
  if (inner[1] !== day || text(outer[1]) !== text(employeeId).toUpperCase() || !text(outer[1])) throw fail('The duty does not match its day or employee.');
  return {id: text(value), siteKey: text(inner[0]), shift: text(inner[2])};
}

/** Is this login an RHR of the site: a fixed RHR, or "HR Manager — either one" of the site in Approval Master › Hierarchy. */
export async function isSiteRhr(db, actor, site) {
  const who = lower(actor);
  if (!who) return false;
  if (RHR_LOGINS.includes(who)) return true;
  return (await hierarchyRecipients(db, 'rhr', {site: site.code || site.name})).some(r => r.actor === who);
}
async function rhrFor(db, site) {
  const region = siteStaffRegionalHr(site.code);
  const hierarchy = (await hierarchyRecipients(db, 'rhr', {site: site.code || site.name})).map(r => r.actor);
  return [...new Set([...(region ? [region.username] : []), ...hierarchy].map(lower).filter(Boolean))];
}

const COLUMNS = `o.id,o.kind,o.duty_id AS "dutyId",o.site,o.site_code AS "siteCode",to_char(o.day,'YYYY-MM-DD') AS day,o.shift,
  o.employee_number AS number,o.employee_code AS "employeeId",o.name,o.designation,o.computed_hours::float8 AS "computedHours",
  o.hours::float8 AS hours,o.attendance,o.reason,o.status,o.requested_by AS "requestedBy",o.requested_at AS "requestedAt",
  coalesce(o.decided_by,'') AS "decidedBy",o.decided_at AS "decidedAt",coalesce(o.decision_note,'') AS "decisionNote"`;

async function siteOf(db, scope, name) {
  const site = text(name).slice(0, 200);
  if (!site) throw fail('Choose a site.');
  const row = (await db.query(`SELECT id::text AS id,name,code FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED')
    AND lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim($1),'[[:space:]]+',' ','g'))
    AND ($2::uuid[] IS NULL OR id=ANY($2)) LIMIT 1`, [site, scope])).rows[0];
  if (!row) throw fail('This site is not one of your sites.', 403);
  return {id: row.id, name: text(row.name), code: text(row.code)};
}

async function personOf(db, scope, number) {
  const {rows} = await db.query(`${registerLines(true)} SELECT l.site_id,l.site_name,l.site_code,l.name,l.data FROM lines l
    WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1)) AND hr_employee_number(l.data->>'employeeId')=$2`, [scope, number]);
  if (!rows.length) throw fail('This Employee ID is not in Employee Master, or is outside your sites.', 404);
  if (rows.length > 1) throw fail('This Employee ID is on more than one line of Employee Master. Correct that first.', 409);
  const row = rows[0], data = row.data || {};
  return {number, employeeId: text(data.employeeId), name: text(row.name || data.name), designation: text(data.designation), aFormNo: text(data.aFormNo),
    site: {id: row.site_id ? String(row.site_id) : '', name: text(row.site_name), code: text(row.site_code)}};
}

/** The staff person's attendance of the day: the locked Final Report, else the DAT attendance of the site. */
export async function staffDay(db, person, day) {
  try {
    const locked = (await db.query(`SELECT status,minutes FROM hr_dat_final WHERE hr_employee_number(employee_code)=$1 AND day=$2::date LIMIT 1`, [person.number, day])).rows[0];
    if (locked) return {status: text(locked.status), text: `Final Report (locked) ${text(locked.status)}${locked.minutes ? ` · ${Math.round(locked.minutes / 6) / 10} h` : ''}`};
  } catch (error) { if (error?.code !== '42P01') throw error; }
  if (!person.site.id) return null;
  const aForm = usesAForm(person.site.name), only = aForm ? canonicalDatBiometricId(person.aFormNo, true) : person.number;
  if (!only) return null;
  try {
    const register = await datRegister(db, {id: person.site.id, name: person.site.name}, day, day, {only});
    const mine = register.people.find(p => employeeNumber(p.code) === person.number) || register.people[0];
    const d = mine?.days?.find(x => x.date === day);
    if (!d) return null;
    const times = d.duties?.length ? ` ${d.duties[0].inTime || ''} – ${d.duties.at(-1).outTime || ''}` : '';
    return {status: text(d.status), text: `Biometric (DAT) ${d.status}${times}${d.minutes ? ` · ${Math.round(d.minutes / 6) / 10} h` : ''}`};
  } catch (error) { if (error?.code !== '42P01') throw error; }
  return null;
}

const lines = c => [`👤 Employee: ${c.name} (${c.employeeId})`, `🏢 Site: ${c.site || '–'}`, `📅 Day: ${dmy(c.day)}${c.shift ? ` · Shift ${c.shift}` : ''}`,
  `⏱ OT: ${c.computedHours === null || c.computedHours === undefined ? '–' : c.computedHours + ' h'} → ${c.hours} h`, `📝 Reason: ${c.reason}`];

export function createOtChanges(pool, {today = indiaDay} = {}) {
  return async function otChanges(profile, method, input, params) {
    if (!otRequester(profile) && !RHR_LOGINS.includes(lower(profile?.actor))) throw fail('Attendance Management is required to change OT.', 403);
    const scope = await siteIds(pool, profile), actor = lower(profile.actor);
    if (method === 'GET') {
      const find = text(params?.get?.('find')).slice(0, 100);
      if (find) {
        if (find.length < 2) return {employees: []};
        const {rows} = await pool.query(`${registerLines(true)} SELECT l.site_name,l.name,l.data FROM lines l
          WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1))
            AND (($2<>'' AND hr_employee_number(l.data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',l.name,l.data->>'employeeId')),lower($3))>0)
          ORDER BY (hr_employee_number(l.data->>'employeeId')=$2) DESC,lower(l.name) LIMIT 20`, [scope, employeeNumber(find), find]);
        return {employees: rows.map(r => ({employeeId: text(r.data?.employeeId), name: text(r.name), site: text(r.site_name), designation: text(r.data?.designation)}))};
      }
      const from = params?.get?.('from'), to = params?.get?.('to');
      const ranged = from || to;
      if (ranged && (!validDay(from) || !validDay(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > OT_RANGE_DAYS)) throw fail('Choose up to 31 days.');
      let rows;
      try {
        rows = (await pool.query(ranged
          ? `SELECT ${COLUMNS} FROM hr_ot_changes o WHERE ($1::uuid[] IS NULL OR o.site_id=ANY($1)) AND o.day BETWEEN $2::date AND $3::date AND o.status IN ('PENDING','APPROVED')
             ORDER BY o.day,o.requested_at`
          : `SELECT ${COLUMNS} FROM hr_ot_changes o WHERE ($1::uuid[] IS NULL OR o.site_id=ANY($1)) ORDER BY (o.status='PENDING') DESC,o.requested_at DESC LIMIT ${OT_QUEUE_LIMIT}`,
        ranged ? [scope, from, to] : [scope])).rows;
      } catch (error) { if (error?.code !== '42P01') throw error; rows = []; }
      const approver = RHR_LOGINS.includes(actor) || (await hierarchyRecipients(pool, 'rhr', null)).some(r => r.actor === actor);
      return {actor, canRequest: otRequester(profile), canApprove: approver, changes: rows.map(r => ({...r, mine: lower(r.requestedBy) === actor}))};
    }
    if (method !== 'POST') throw fail('Not found', 404);
    const action = text(input?.action);
    if (action === 'request') return request(profile, scope, input);
    if (['cancel', 'approve', 'reject'].includes(action)) return decide(profile, scope, action, input);
    throw fail('Unknown OT action.');
  };

  async function request(profile, scope, input) {
    if (!otRequester(profile)) throw fail('Site HR raises an OT change; the RHR approves it.', 403);
    const kind = text(input?.kind).toUpperCase(), day = text(input?.day), hours = otHours(input?.hours), reason = otReason(input?.reason);
    if (!['TRIP', 'STAFF'].includes(kind)) throw fail('Choose a trip card duty or a staff day.');
    if (!validDay(day)) throw fail('Choose a valid day.');
    const now = today();
    if (day > now) throw fail('OT is changed only for a day that has passed or is today.');
    if (day < addDays(now, -OT_BACK_DAYS)) throw fail(`OT is changed only within the last ${OT_BACK_DAYS} days.`);
    const db = await pool.connect();
    let saved, site;
    try {
      await db.query('BEGIN');
      let change;
      if (kind === 'TRIP') {
        const employeeId = text(input?.employeeId).slice(0, 60);
        const duty = tripDutyId(input?.dutyId, {day, employeeId});
        site = await siteOf(db, scope, input?.site);
        const computed = input?.computedHours === null || input?.computedHours === undefined || input?.computedHours === '' ? null : otHours(input.computedHours);
        change = {dutyId: duty.id, shift: text(input?.shift).slice(0, 20) || duty.shift, number: employeeNumber(employeeId) || employeeId.toUpperCase(), employeeId,
          name: text(input?.name).slice(0, 200), designation: text(input?.designation).slice(0, 200), computedHours: computed, attendance: 'Trip card (Pulse-II)'};
        if (!change.name) throw fail('The duty has no employee name.');
      } else {
        const number = employeeNumber(input?.employeeId);
        if (!number) throw fail('Enter a valid Employee ID.');
        const person = await personOf(db, scope, number);
        if (!person.site.id) throw fail(`${person.name} has no site in Employee Master.`, 409);
        site = person.site;
        const attended = await staffDay(db, person, day);
        if (!attended) throw fail(`${person.name} has no biometric attendance on ${dmy(day)}. OT is given only on a day worked.`, 409);
        if (!['P', 'HD', 'MP'].includes(attended.status)) throw fail(`${person.name} is ${attended.status} on ${dmy(day)} (${attended.text}). OT is given only on a day worked.`, 409);
        change = {dutyId: JSON.stringify(['staff', site.id, day, number]), shift: '', number, employeeId: person.employeeId, name: person.name,
          designation: person.designation, computedHours: null, attendance: attended.text};
      }
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ot:' + change.dutyId]);
      const id = randomUUID();
      await db.query(`INSERT INTO hr_ot_changes(id,kind,duty_id,site_id,site,site_code,day,shift,employee_number,employee_code,name,designation,computed_hours,hours,attendance,reason,requested_by)
        VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [id, kind, change.dutyId, site.id, site.name, site.code, day, change.shift, change.number, change.employeeId, change.name, change.designation, change.computedHours, hours, change.attendance, reason, profile.actor]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'REQUEST','otChanges',$2,$3)",
        [profile.actor, id, {kind, site: site.name, day, shift: change.shift, employeeId: change.employeeId, name: change.name, computedHours: change.computedHours, hours, reason}]);
      saved = {id, kind, site: site.name, day, ...change, hours, reason};
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') throw fail('This duty already has an OT change waiting for the RHR.', 409);
      throw error;
    } finally { db.release(); }
    const approvers = (await rhrFor(pool, site)).filter(a => a !== lower(profile.actor));
    if (approvers.length) {
      await queueTelegram(pool, `ot-change:${saved.id}`, approvers, ['🔔 OT CHANGE — RHR APPROVAL REQUIRED', '', ...lines(saved),
        `✍️ Raised by: ${profile.name || profile.actor}`, '', `Approve or reject in HR Pulse › Attendance Management › Overtime: ${HR_URL}`].join('\n'), leaveBot());
    }
    return {requested: true, id: saved.id, sentTo: approvers.length ? 'Sent to the RHR on Telegram.' : `Waiting for the RHR. No RHR is set for ${site.name}, so no Telegram was sent.`};
  }

  async function decide(profile, scope, action, input) {
    const id = text(input?.id), reason = text(input?.reason).replace(/\s+/g, ' ');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('Choose an OT change.');
    if (action === 'reject' && (reason.length < OT_REASON_MIN || reason.length > 500)) throw fail(`Write why it is rejected (${OT_REASON_MIN} to 500 letters).`);
    const db = await pool.connect();
    let change;
    try {
      await db.query('BEGIN');
      change = (await db.query(`SELECT ${COLUMNS},o.site_id FROM hr_ot_changes o WHERE o.id=$1 AND ($2::uuid[] IS NULL OR o.site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
      if (!change) throw fail('This OT change is not in your sites.', 404);
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ot:' + change.dutyId]);
      if (change.status !== 'PENDING') throw fail(`This OT change is already ${change.status.toLowerCase()}.`, 409);
      if (action === 'cancel') {
        if (lower(change.requestedBy) !== lower(profile.actor)) throw fail('Only the person who raised this OT change can withdraw it.', 403);
      } else {
        const site = {name: change.site, code: change.siteCode};
        if (!await isSiteRhr(db, profile.actor, site)) throw fail(`Only the RHR of ${change.site} approves an OT change.`, 403);
        if (lower(change.requestedBy) === lower(profile.actor)) throw fail('You raised this OT change; another RHR approves it.', 403);
        if (action === 'approve') {
          const finalized = (await db.query(`SELECT 1 FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
            WHERE e.kind='employees' AND hr_employee_number(e.code)=$1 AND p.month=$2 AND p.slip IS NOT NULL LIMIT 1`, [change.number, change.day.slice(0, 7)])).rowCount;
          if (finalized) throw fail(`The payroll of ${change.name} for ${change.day.slice(0, 7)} is finalized. Reject this change.`, 409);
          await db.query("UPDATE hr_ot_changes SET status='REPLACED',decided_at=coalesce(decided_at,now()),decision_note=$2 WHERE duty_id=$1 AND status='APPROVED'",
            [change.dutyId, `Replaced by the OT change approved ${new Date().toISOString().slice(0, 10)}`]);
        }
      }
      const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
      await db.query('UPDATE hr_ot_changes SET status=$2,decided_by=$3,decided_at=now(),decision_note=$4 WHERE id=$1', [id, status, profile.actor, reason]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'otChanges',$3,$4)",
        [profile.actor, action.toUpperCase(), id, {kind: change.kind, site: change.site, day: change.day, shift: change.shift, employeeId: change.employeeId, name: change.name,
          computedHours: change.computedHours, hours: change.hours, from: change.status, reason}]);
      await db.query('COMMIT');
      change = {...change, status};
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
    if (action !== 'cancel' && change.requestedBy && lower(change.requestedBy) !== lower(profile.actor)) {
      await queueTelegram(pool, `ot-change-${action}:${change.id}`, [lower(change.requestedBy)], [action === 'approve' ? '✅ OT CHANGE APPROVED' : '❌ OT CHANGE REJECTED', '',
        ...lines(change), `By: ${profile.name || profile.actor}`, ...(reason ? [`RHR note: ${reason}`] : [])].join('\n'), leaveBot());
    }
    return {done: true, status: change.status};
  }
}

/** Approved OT changes of one employee in a payroll month (YYYY-MM): what Payroll › Overtime shows beside the hours. */
export async function approvedOtOfMonth(db, code, month) {
  try {
    const {rows} = await db.query(`SELECT kind,to_char(day,'YYYY-MM-DD') AS day,shift,site,hours::float8 AS hours,computed_hours::float8 AS "computedHours",reason,decided_by AS "approvedBy"
      FROM hr_ot_changes WHERE employee_number=hr_employee_number($1) AND to_char(day,'YYYY-MM')=$2 AND status='APPROVED' ORDER BY day,shift`, [code, month]);
    return {hours: rows.reduce((sum, r) => sum + r.hours, 0), days: rows};
  } catch (error) { if (error?.code === '42P01') return {hours: 0, days: []}; throw error; }
}


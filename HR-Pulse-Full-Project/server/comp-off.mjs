// C-Off (Compensatory Off), owner 2 Dec 2026, with his "Compensatory Off (C-Off) Request Form – Site Staff": for the staff
// of the Head Office, the Regional Office and the OB sites. After a clickable preview he chose: the weekly off is each
// person's own day in Employee Master (any day; blank = Sunday at an office), the employee fills the form, Site HR (OB
// sites) or Office HR (Head Office / Regional Office) approves it; a weekly off not worked is WO (paid); C-offs are earned
// on weekly offs only (not public holidays); forms are made in advance only.
//
// - Earned by itself: a person present (P, or HD for half) on their own weekly off earns a C-off. A locked Final Report day
//   (hr_dat_final) decides; a day not locked yet is read from the DAT attendance (datRegister). Nobody types the date worked.
//   Drivers and operators earn none (trip cards and the PH rule pay them).
// - It is taken on a working day on or before the date worked + 60 days, else it lapses. Never on the weekly off, a holiday,
//   or a day with leave, OD or another C-off. Full day uses 1, half day ½.
// - The day taken is C (HC for half) in the register, the Final Report, the payslip and Pulse-II's feed, paid as present.
//
// GET  /api/comp-off?find=text              → up to 20 employees (HR logins)
// GET  /api/comp-off?employee=ID            → the person, the credits, the forms (HR: any in the sites; self-service: own)
// GET  /api/comp-off                        → self-service: own; HR: the queue of the login's sites
// POST /api/comp-off {action:'apply',employeeId,workedDay,offDay,part,workDone,noOvertime}
// POST /api/comp-off {action:'cancel'|'approve'|'reject',id,reason?}
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';
import {datRegister, usesAForm, canonicalDatBiometricId} from './dat-import.mjs';
import {hierarchyRecipients, queueTelegram, leaveBot} from './telegram.mjs';
import {OFFICE_SITES} from './office-staff-routing.mjs';
import {weeklyOffDay, weeklyOffValue, WEEK_DAYS} from './weekly-off.mjs';
import {COMP_OFF_VALID_DAYS, COMP_OFF_LOOKBACK_DAYS, REASON_MIN, addDays, earnedCredits, creditBalance, balanceTotals, checkCompOffForm} from './comp-off-rules.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const dmy = date => String(date || '').split('-').reverse().join('-');
const FIND_LIMIT = 20, QUEUE_LIMIT = 300;
const HR_URL = 'https://hrpulse.cmll.in/#Employee%20Master';

const LEAVE_MENU = 'Leave / OD / Gatepass';
/** Self-service: a leave-only login (its own C-offs only). */
export const selfOnly = profile => profile?.permissions?.leaveOnly === true || (() => { const g = grantedMenus(profile); return g.size === 1 && g.has(LEAVE_MENU); })();
/** An HR login that may raise C-off forms for others and approve them: Leave / OD / Gatepass, not leave-only, not a PM. */
export const hrApprover = profile => grantedMenus(profile).has(LEAVE_MENU) && !selfOnly(profile) && !isProjectManager(profile);
/** Site HR (OB sites) or Office HR (Head Office / Regional Office) — the approver named on the form. */
export const approverTitle = siteCode => OFFICE_SITES[siteCode] ? 'Office HR' : 'Site HR';

function access(profile) {
  if (!grantedMenus(profile).has(LEAVE_MENU)) throw fail('Leave / OD / Gatepass access is required.', 403);
  if (isProjectManager(profile)) throw fail('A PM login cannot raise or approve C-off forms.', 403);
}

const FORM_COLUMNS = `c.id,c.employee_number AS number,c.employee_code AS "employeeId",c.name,c.site,c.site_code AS "siteCode",c.designation,c.department,
  to_char(c.worked_day,'YYYY-MM-DD') AS "workedDay",to_char(c.off_day,'YYYY-MM-DD') AS "offDay",c.part::float8 AS part,c.work_done AS "workDone",
  c.status,c.requested_by AS "requestedBy",c.requested_at AS "requestedAt",coalesce(c.decided_by,'') AS "decidedBy",c.decided_at AS "decidedAt",
  coalesce(c.decision_note,'') AS "decisionNote"`;

/** The person of an employee number inside the login's sites: one Employee Master line (or joined employee). */
async function personOf(db, scope, number) {
  const {rows} = await db.query(`${registerLines(true)} SELECT l.id,l.site_id,l.site_name,l.site_code,l.name,l.data,coalesce(s.data->>'siteType','') AS site_type
    FROM lines l LEFT JOIN hr_records s ON s.kind='sites' AND s.id=l.site_id
    WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1)) AND hr_employee_number(l.data->>'employeeId')=$2`, [scope, number]);
  if (!rows.length) throw fail('This Employee ID is not in Employee Master, or is outside your sites.', 404);
  if (rows.length > 1) throw fail('This Employee ID is on more than one line of Employee Master. Correct that first.', 409);
  const row = rows[0], data = row.data || {};
  const office = row.site_type === 'Office' || Object.hasOwn(OFFICE_SITES, row.site_code || '');
  return {
    ids: [String(row.id)], number, employeeId: text(data.employeeId), name: text(row.name || data.name), siteId: row.site_id ? String(row.site_id) : '',
    site: text(row.site_name), siteCode: text(row.site_code), designation: text(data.designation), department: text(data.department),
    status: text(data.status).toUpperCase(), aFormNo: text(data.aFormNo), office, weeklyOff: weeklyOffValue(data.weeklyOff) || '',
    weekday: weeklyOffDay(data.weeklyOff, office), driver: isDriverOrOperator(data.designation, data.department),
  };
}

/** The login's own employee number (self-service): the one Employee Master line of the same name in the login's sites. */
async function selfNumber(db, profile, scope) {
  const name = text(profile?.name);
  if (!name) throw fail('Your Pulse login has no employee name. Ask HR to link it to Employee Master.', 409);
  const {rows} = await db.query(`${registerLines(true)} SELECT DISTINCT hr_employee_number(l.data->>'employeeId') AS number FROM lines l
    WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1)) AND lower(regexp_replace(btrim(l.name),'\\s+',' ','g'))=lower(regexp_replace(btrim($2),'\\s+',' ','g'))`, [scope, name]);
  const numbers = rows.map(r => r.number).filter(Boolean);
  if (numbers.length !== 1) throw fail(numbers.length ? 'Your name is on more than one Employee Master line. Ask HR to raise your C-off.' : 'Your Pulse login is not linked to an Employee Master line. Ask HR to raise your C-off.', 409);
  return numbers[0];
}

/** Attendance of the person's weekly offs: locked Final Report first, else the DAT attendance of the person's site. */
async function weeklyOffAttendance(db, person, from, to) {
  const attendance = new Map();
  if (person.weekday == null || person.driver) return attendance;
  try {
    const locked = (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,status FROM hr_dat_final
      WHERE hr_employee_number(employee_code)=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [person.number, from, to])).rows;
    for (const r of locked) if (!attendance.has(r.day)) attendance.set(r.day, {status: r.status, source: `Final Report (locked) ${r.status}`});
  } catch (error) { if (error?.code !== '42P01') throw error; }
  if (!person.siteId) return attendance;
  const aForm = usesAForm(person.site);
  const only = aForm ? canonicalDatBiometricId(person.aFormNo, true) : person.number;
  if (!only) return attendance;
  try {
    const register = await datRegister(db, {id: person.siteId, name: person.site}, from, to, {only});
    const mine = register.people.find(p => employeeNumber(p.code) === person.number) || register.people[0];
    for (const d of mine?.days || []) {
      if (attendance.has(d.date)) continue;
      const times = d.duties?.length ? ` ${d.duties[0].inTime || ''} – ${d.duties.at(-1).outTime || ''}`.replace(/\s+–\s+$/, '') : '';
      attendance.set(d.date, {status: d.status, source: `Biometric (DAT) ${d.status}${times}`});
    }
  } catch (error) { if (error?.code !== '42P01') throw error; }
  return attendance;
}

async function formsOf(db, number) {
  return (await db.query(`SELECT ${FORM_COLUMNS} FROM hr_comp_offs c WHERE c.employee_number=$1 ORDER BY c.off_day DESC,c.requested_at DESC LIMIT 200`, [number])).rows;
}

/** The person's balance today: credits of the last 90 days with what the forms used. */
async function balanceOf(db, person, today) {
  const from = addDays(today, -COMP_OFF_LOOKBACK_DAYS), to = addDays(today, -1);
  const attendance = await weeklyOffAttendance(db, person, from, to);
  const forms = await formsOf(db, person.number);
  const credits = creditBalance(earnedCredits({weekday: person.weekday, from, to, attendance}), forms, today);
  return {credits, forms, totals: balanceTotals(credits)};
}

const notice = person => person.driver ? 'Drivers and operators do not earn C-offs: trip cards and the public holiday rule pay their days.'
  : person.weekday == null ? 'No Weekly Off is set for this person in Employee Master, so no C-off is earned. HR sets it in Employee Master › Edit.' : '';
const publicPerson = ({ids: _ids, weekday, ...person}) => ({...person, weekday, weeklyOffDay: weekday == null ? '' : WEEK_DAYS[weekday], approver: approverTitle(person.siteCode)});

/** Who is told of a new form: the site's HR Manager (Site HR), else its Office HR; for an office, its HR. */
async function approversFor(db, person) {
  const office = OFFICE_SITES[person.siteCode];
  const target = {site: person.siteCode || person.site};
  const siteHr = (await hierarchyRecipients(db, 'siteHr', target)).map(r => r.actor);
  if (office) return [...new Set([...siteHr, ...(office.defaultOfficeHr || []), ...(office.defaultHrManager || [])])];
  if (siteHr.length) return siteHr;
  return (await hierarchyRecipients(db, 'ohr', target)).map(r => r.actor);
}

const formLines = form => [`👤 Employee: ${form.name} (${form.employeeId})`, `🏢 Site: ${form.site || '–'}`, `🪪 Designation: ${form.designation || '–'}`,
  `📅 Weekly off worked: ${dmy(form.workedDay)}`, `🌴 C-off date: ${dmy(form.offDay)} (${Number(form.part) === 0.5 ? 'half day' : 'full day'})`, `🛠 Work done: ${form.workDone}`];

export function createCompOff(pool, {today = indiaDay} = {}) {
  return {
    async compOffApi(profile, method, params, input) {
      access(profile);
      const scope = await siteIds(pool, profile), mine = selfOnly(profile), day = today();
      if (method === 'GET') {
        const find = text(params?.get?.('find')).slice(0, 100);
        if (find) {
          if (mine) throw fail('Only HR can look up other employees.', 403);
          if (find.length < 2) return {employees: []};
          const number = employeeNumber(find);
          const {rows} = await pool.query(`${registerLines(true)} SELECT l.site_name,l.name,l.data FROM lines l
            WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1))
              AND (($2<>'' AND hr_employee_number(l.data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',l.name,l.data->>'employeeId')),lower($3))>0)
            ORDER BY (hr_employee_number(l.data->>'employeeId')=$2) DESC,lower(l.name) LIMIT ${FIND_LIMIT}`, [scope, number, find]);
          return {employees: rows.map(r => ({employeeId: text(r.data?.employeeId), name: text(r.name), site: text(r.site_name), designation: text(r.data?.designation),
            weeklyOff: weeklyOffValue(r.data?.weeklyOff) || ''}))};
        }
        const asked = text(params?.get?.('employee'));
        if (asked || mine) {
          const number = mine ? await selfNumber(pool, profile, scope) : employeeNumber(asked);
          if (!number) throw fail('Enter a valid Employee ID.');
          const person = await personOf(pool, scope, number);
          const balance = await balanceOf(pool, person, day);
          return {today: day, validDays: COMP_OFF_VALID_DAYS, self: mine, canApprove: hrApprover(profile), person: publicPerson(person), notice: notice(person), ...balance};
        }
        // HR: the forms of the login's sites, waiting first.
        const {rows} = await pool.query(`SELECT ${FORM_COLUMNS} FROM hr_comp_offs c WHERE ($1::uuid[] IS NULL OR c.site_id=ANY($1))
          ORDER BY (c.status='PENDING') DESC,c.requested_at DESC LIMIT ${QUEUE_LIMIT}`, [scope]);
        return {today: day, validDays: COMP_OFF_VALID_DAYS, self: false, canApprove: hrApprover(profile), forms: rows.map(r => ({...r, mine: r.requestedBy === profile.actor}))};
      }
      if (method !== 'POST') throw fail('Not found', 404);
      const action = text(input?.action);
      if (action === 'apply') return apply(profile, scope, mine, input, day);
      if (['cancel', 'approve', 'reject'].includes(action)) return decide(profile, scope, mine, action, input, day);
      throw fail('Unknown C-off action.');
    },
  };

  async function apply(profile, scope, mine, input, day) {
    const number = mine ? await selfNumber(pool, profile, scope) : employeeNumber(input?.employeeId);
    if (!number) throw fail('Enter a valid Employee ID.');
    const db = await pool.connect();
    let saved, person;
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['comp-off:' + number]);
      person = await personOf(db, scope, number);
      if (person.status === 'LEFT') throw fail(`${person.name} has left. No C-off is taken after leaving.`, 409);
      if (person.driver) throw fail(notice(person), 409);
      if (person.weekday == null) throw fail(notice(person), 409);
      const {credits} = await balanceOf(db, person, day);
      const workedDay = text(input?.workedDay), offDay = text(input?.offDay);
      let holiday = '', clash = '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(offDay)) {
        holiday = (await db.query(`SELECT name FROM hr_records WHERE kind='holidays' AND status IN ('ACTIVE','APPROVED') AND data->>'date'=$1
          AND (coalesce(data->>'siteId','')='' OR data->>'siteId'=ANY($2::text[])) LIMIT 1`, [offDay, [person.siteId, person.siteCode, person.site].filter(Boolean)])).rows[0]?.name || '';
        const other = (await db.query(`SELECT kind,status FROM hr_records WHERE kind IN ('leaveRequests','outDutyRequests') AND status IN ('PENDING','APPROVED')
          AND data->>'employeeId'=ANY($1::text[]) AND coalesce(data->>'fromDate',data->>'outDutyDate')<=$2
          AND coalesce(nullif(data->>'toDate',''),data->>'fromDate',data->>'outDutyDate')>=$2 LIMIT 1`,
        [await recordIds(db, number), offDay])).rows[0];
        const sameDay = (await db.query("SELECT 1 FROM hr_comp_offs WHERE employee_number=$1 AND off_day=$2::date AND status IN ('PENDING','APPROVED') LIMIT 1", [number, offDay])).rows[0];
        clash = sameDay ? 'a C-off' : other ? (other.kind === 'leaveRequests' ? 'a leave' : 'an OD') + (other.status === 'PENDING' ? ' waiting for approval' : '') : '';
      }
      const form = checkCompOffForm({...input, noOvertime: input?.noOvertime === true}, {credit: credits.find(c => c.worked === workedDay), weekday: person.weekday, today: day, holiday, clash});
      const id = randomUUID();
      await db.query(`INSERT INTO hr_comp_offs(id,employee_number,employee_code,name,site_id,site,site_code,designation,department,worked_day,off_day,part,work_done,
        no_overtime,status,requested_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11::date,$12,$13,true,'PENDING',$14)`,
      [id, number, person.employeeId, person.name, person.siteId || null, person.site, person.siteCode, person.designation, person.department,
        form.workedDay, form.offDay, form.part, form.workDone, profile.actor]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'APPLY','compOffs',$2,$3)",
        [profile.actor, id, {employeeId: person.employeeId, name: person.name, site: person.site, ...form}]);
      saved = {id, ...form, employeeId: person.employeeId, name: person.name, site: person.site, designation: person.designation};
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') throw fail('This day already has a C-off.', 409);
      throw error;
    } finally { db.release(); }
    // Only the approvers are told, never the sender (owner, 20 Nov 2026).
    const title = approverTitle(person.siteCode);
    const approvers = (await approversFor(pool, person)).filter(actor => actor !== String(profile.actor || '').toLowerCase());
    if (approvers.length) {
      await queueTelegram(pool, `comp-off:${saved.id}`, approvers, ['🔔 C-OFF REQUEST — APPROVAL REQUIRED', `Approver: ${title}`, '', ...formLines(saved),
        `✍️ Raised by: ${profile.name || profile.actor}`, '', `Approve or reject in HR Pulse › Employee Master › Leave / OD / Gatepass / VTC › C-Off: ${HR_URL}`].join('\n'), leaveBot());
    }
    return {applied: true, id: saved.id, sentTo: approvers.length ? `Sent to ${title} on Telegram.` : `Waiting for ${title}. Nobody is set as ${title} for ${person.site} in Approval Master › Hierarchy, so no Telegram was sent.`};
  }

  async function decide(profile, scope, mine, action, input, day) {
    const id = text(input?.id), reason = text(input?.reason).replace(/\s+/g, ' ');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('Choose a C-off form.');
    if (action !== 'cancel' && !hrApprover(profile)) throw fail(`Only Site HR or Office HR approves a C-off.`, 403);
    if (action === 'reject' && (reason.length < REASON_MIN || reason.length > 500)) throw fail(`Write why it is rejected (${REASON_MIN} to 500 letters).`);
    const db = await pool.connect();
    let form;
    try {
      await db.query('BEGIN');
      form = (await db.query(`SELECT ${FORM_COLUMNS},c.site_id FROM hr_comp_offs c WHERE c.id=$1 AND ($2::uuid[] IS NULL OR c.site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
      if (!form) throw fail('This C-off form is not in your sites.', 404);
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['comp-off:' + form.number]);
      if (mine && form.number !== await selfNumber(db, profile, scope)) throw fail('This is not your C-off form.', 403);
      if (action === 'cancel') {
        if (form.status === 'APPROVED') {
          if (!hrApprover(profile)) throw fail('An approved C-off is cancelled by HR.', 403);
          if (form.offDay < day) throw fail('This C-off day has passed; it cannot be cancelled.', 409);
          if (reason.length < REASON_MIN) throw fail(`Write why the approved C-off is cancelled (${REASON_MIN} letters at least).`);
        } else if (form.status !== 'PENDING') throw fail(`This C-off is already ${form.status.toLowerCase()}.`, 409);
      } else {
        if (form.status !== 'PENDING') throw fail(`This C-off is already ${form.status.toLowerCase()}.`, 409);
        if (form.requestedBy === profile.actor) throw fail('You raised this C-off form; another HR person approves it.', 403);
        if (action === 'approve') {
          // The C-off must still be earned and not lapsed, counting this form as the one taking it.
          const person = await personOf(db, null, form.number);
          const {credits} = await balanceOf(db, person, day);
          const credit = credits.find(c => c.worked === form.workedDay);
          if (!credit || credit.used + form.part > credit.days) throw fail(`The C-off of ${dmy(form.workedDay)} is no longer earned or is already used. Reject this form.`, 409);
          if (form.offDay > credit.expires) throw fail(`The C-off of ${dmy(form.workedDay)} lapsed on ${dmy(credit.expires)}. Reject this form.`, 409);
        }
      }
      const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
      await db.query('UPDATE hr_comp_offs SET status=$2,decided_by=$3,decided_at=now(),decision_note=$4 WHERE id=$1', [id, status, profile.actor, reason]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'compOffs',$3,$4)",
        [profile.actor, action.toUpperCase(), id, {employeeId: form.employeeId, name: form.name, site: form.site, workedDay: form.workedDay, offDay: form.offDay, part: form.part, from: form.status, reason}]);
      await db.query('COMMIT');
      form = {...form, status};
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
    // The result goes to the person who raised the form (when it was not them who decided).
    if (action !== 'cancel' && form.requestedBy && form.requestedBy !== profile.actor) {
      const head = action === 'approve' ? '✅ C-OFF APPROVED' : '❌ C-OFF REJECTED';
      await queueTelegram(pool, `comp-off-${action}:${form.id}`, [form.requestedBy], [head, '', ...formLines(form), `By: ${profile.name || profile.actor}`,
        ...(reason ? [`Reason: ${reason}`] : []), ...(action === 'approve' ? ['The C-off day shows as C on the roster and is paid as present.'] : [])].join('\n'), leaveBot());
    }
    return {done: true, status: form.status};
  }

  async function recordIds(db, number) {
    const {rows} = await db.query(`SELECT id::text AS id FROM hr_records WHERE kind='employees' AND hr_employee_number(code)=$1
      UNION ALL SELECT id::text FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=$1`, [number]);
    return rows.map(r => r.id);
  }
}

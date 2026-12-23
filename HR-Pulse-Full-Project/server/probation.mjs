// Employee Master › Probation Evaluation (owner, 23 Dec 2026, with his file probation_evaluation.html: "create it but make
// it professional as mnc"; shown docs/Probation-Evaluation-Preview.html and asked whether to build it into HR Pulse with
// employees from Employee Master and saving on the server, "Yes, build it").
//
// - One evaluation is one form: employee details, probation history, attendance and discipline, the appraiser's six
//   ratings, assessment and recommendation, the HOD's and the Director's decision, HR's verification.
// - The employee is found in Employee Master (the login's sites); name, designation, department and site are always
//   Employee Master's, and the date of joining too when it holds one clear date.
// - DRAFT (kept, not checked) → OPEN (submitted: every rule of probation-rules.mjs holds) → CLOSED (HR status
//   "Verified …": nothing changes any more).
// - One evaluation not closed for an employee number. A closed one that ended in Extend is the "extended earlier" of the next.
// - The server works out the score, the dates and the final decision; what the browser sends for them is not read.
//
// Approval route (owner, 23 Dec 2026: "add approval route with telegram for HOD and director"; asked who the HOD is, he
// chose the site's Project Manager, picked by HR at an office):
// - Submit sends it to the HOD: at a site the Project Manager of Approval Master › Hierarchy, at an office (CMLL-CO,
//   CMLL-HO) the Pulse login HR picks on the form. Then, only where the form's rules need one, to the Directors (any one).
// - The HOD's and the Director's boxes are written only by their own decision (action `decide`): Approved, Changed
//   recommendation or Sent back. Nobody decides an evaluation they submitted. A Director may also decide at the HOD step.
// - CALIBER HR bot (`mt`): the step's people get ✅ Approve / ↩ Send back; a changed recommendation is made on the page.
//   Sent back, or changed after it was sent, it starts again at the HOD. Ready for HR and sent back are told to the submitter.
// - A login on the route without the Employee Master menu (a PM) reads and decides only the evaluations it is on.
//
// Reminders (owner, 23 Dec 2026: "add reminders when an evaluation is waiting"): a submitted evaluation nobody has
// touched for 24 hours is told again, once a day, between 9:00 and 19:00 India time, to whoever must act: the HOD or the
// Directors (with the Approve / Send back buttons), or whoever submitted it when it is ready for HR or was sent back.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {grantedMenus, selfOnly} from './modules.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines, employeeSourceFields, joiningDateIso, displayEmployeeId} from './employee-master-register.mjs';
import {SITE_STAFF_DIRECTORS, SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr, PM_LABEL} from './site-staff-routing.mjs';
import {isOfficeSite} from './office-staff-routing.mjs';
import {queueTelegram, closeTelegramMessages} from './telegram.mjs';
import {clean, derive, validate, formNo, isDay, dmy, MASTER_FIELDS, STATUS_TEXT, FIELDS, APPROVER_FIELDS, HR_FIELDS, DECISIONS, RECS, PERIODS, REC_LABEL, MAX} from './probation-rules.mjs';

const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), {status, ...extra});
const text = (value, max = 300) => value === null || value === undefined ? '' : String(value).trim().slice(0, max);
const plain = value => !String(value).includes('\0');
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const stamp = () => new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date()).replace(/\//g, '-');
const iso = value => value instanceof Date ? value.toISOString() : String(value || '');
const LEFT = new Set(['LEFT', 'EXITED', 'TERMINATED', 'ABSCONDED', 'INACTIVE', 'RESIGNED']);
const LOGIN = /^[a-z0-9][a-z0-9._@-]{1,59}$/;
export const KINDS = Object.freeze(['employee', 'appraiser', 'hod', 'director', 'hr']);
export const LIST_LIMIT = 2000;
export const DIRECTORS = SITE_STAFF_DIRECTORS.map(d => d.username);
export const PROBATION_URL = 'https://hrpulse.cmll.in/?employeeMenu=Probation%20Evaluation#Employee%20Master';
export const STEP_LABEL = Object.freeze({hod: 'HOD', director: 'Director'});
// Escalation (owner, 23 Dec 2026: "add escalation to RHR after 3 days waiting"): once it has waited ESCALATE_DAYS since the
// last save or decision, the Regional HR of the site's region (a site of no region, an office: both) is told once.
export const ESCALATE_DAYS = 3;
// Owner, 23 Dec 2026: "add escalation to directors after 7 days waiting": after DIRECTOR_ESCALATE_DAYS of the same wait the
// Directors are told once, unless it is waiting for the Directors themselves (they are reminded every day).
export const DIRECTOR_ESCALATE_DAYS = 7;
/** The Regional HR logins of a site: its region's, else both. */
export const probationRhr = siteCode => { const one = siteStaffRegionalHr(siteCode); return (one ? [one] : SITE_STAFF_REGIONAL_HR).map(r => r.username); };
export const REMIND_HOURS = 24, REMIND_FROM_HOUR = 9, REMIND_TO_HOUR = 19, REMIND_BATCH = 100;
const CORE_FIELDS = FIELDS.filter(k => !APPROVER_FIELDS.includes(k) && !HR_FIELDS.includes(k));

const hasMenu = profile => grantedMenus(profile).has('Employee Master') && !isProjectManager(profile) && !selfOnly(profile);
function menu(profile) {
  if (!hasMenu(profile)) throw fail('Employee Master access is required for Probation Evaluation.', 403);
}

/* ---------- approval ---------- */
/** The step an evaluation waits at, from its stage: 'hod', 'director' or ''. */
export const waitingStep = (status, finalStatus) => status !== 'OPEN' ? '' : finalStatus === 'Pending HOD approval' ? 'hod' : finalStatus === 'Pending Director approval' ? 'director' : '';
/** Who is asked at a step: the HOD(s) of the route, the Directors when it names none; the Directors at theirs. */
export const askedAt = (approval, step) => step === 'hod' ? (approval?.route?.hod?.length ? approval.route.hod : approval?.route?.directors || []) : step === 'director' ? approval?.route?.directors || [] : [];
/** Only a login of the step (a Director also at the HOD step), never the one who submitted it. */
export function canDecide(row, actor) {
  const who = String(actor || '').toLowerCase(), step = waitingStep(row.status, row.finalStatus), route = row.approval?.route;
  if (!step || !route || !who || String(row.approval?.raisedBy || '').toLowerCase() === who) return false;
  return (step === 'hod' ? [...(route.hod || []), ...(route.directors || [])] : route.directors || []).includes(who);
}
const onRoute = (row, actor) => [...(row.approval?.route?.hod || []), ...(row.approval?.route?.directors || [])].includes(String(actor || '').toLowerCase());

/* ---------- Telegram (CALIBER HR bot) ---------- */
const openLine = [{text: 'Open Probation Evaluation', url: PROBATION_URL}];
const openButton = {inline_keyboard: [openLine]};
const STEP_CODE = {hod: 'H', director: 'D'}, CODE_STEP = {H: 'hod', D: 'director'};
const tap = (label, data) => ({text: label, callback_data: data});
// callback_data: pe:<a approve | s send back (asks again) | S send back confirmed | b back>:<evaluation id>:<step>:<round>
export const askMarkup = (id, step, round) => ({inline_keyboard: [[tap('✅ Approve', `pe:a:${id}:${STEP_CODE[step]}:${round}`), tap('↩ Send back', `pe:s:${id}:${STEP_CODE[step]}:${round}`)], openLine]});
const confirmMarkup = (id, step, round) => ({inline_keyboard: [[tap('↩ Yes, send back', `pe:S:${id}:${STEP_CODE[step]}:${round}`), tap('Keep', `pe:b:${id}:${STEP_CODE[step]}:${round}`)], openLine]});
export const askKey = id => `probation:${id}:ask:`;
/**
 * kind: 'hod' | 'director' (asks), 'ready', 'back'. `ev` holds the evaluation with its boxes.
 * `waiting` ({since, days}) makes it the reminder of that kind.
 */
export function probationNotice(kind, ev, by, remark = '', waiting = null) {
  const f = ev.fields, d = derive(f), asks = kind === 'hod' || kind === 'director';
  if (waiting) return reminderNotice(kind, ev, d, waiting);
  const head = {hod: '📝 PROBATION EVALUATION – HOD APPROVAL', director: '📝 PROBATION EVALUATION – DIRECTOR APPROVAL',
    ready: '🟢 PROBATION EVALUATION APPROVED – READY FOR HR', back: '↩ PROBATION EVALUATION SENT BACK'}[kind];
  const rec = (value, period) => `${REC_LABEL[value] || value}${value === 'Extend' && period ? ` by ${period} months` : ''}`;
  return [head, `${ev.no} · ${ev.name} (${ev.employeeId}) · ${ev.site}`,
    ...(ev.designation ? [ev.designation] : []),
    `Score ${d.total} / ${MAX}${d.suggestion ? ` · suggested: ${REC_LABEL[d.suggestion]}` : ''}`,
    `Appraiser (${f.appraiserName || '-'}) recommends: ${rec(f.recommendation, f.extensionPeriod)}`,
    ...(f.hodDecision ? [`HOD (${f.hodName || '-'}): ${f.hodDecision === 'Changed recommendation' ? `changed to ${rec(f.hodRecommendation, f.hodExtensionPeriod)}` : f.hodDecision}`] : []),
    ...(f.directorDecision ? [`Director (${f.directorName || '-'}): ${f.directorDecision === 'Changed recommendation' ? `changed to ${rec(f.directorRecommendation, f.directorExtensionPeriod)}` : f.directorDecision}`] : []),
    ...(d.due ? [`Due for confirmation: ${dmy(d.due)}`] : []),
    ...(kind === 'ready' ? [`Final decision: ${d.finalText}${d.finalEffective ? ` from ${dmy(d.finalEffective)}` : ''} · ${d.letter}`] : []),
    `${asks ? 'Sent' : kind === 'back' ? 'Sent back' : 'Approved'} by ${by}`,
    ...(remark ? [`Remark: ${remark}`] : []),
    ...(asks ? ['Approve or send back below. To change the recommendation, open Probation Evaluation in Caliber HR.']
      : kind === 'ready' ? ['HR verifies it and issues the letter under Employee Master › Probation Evaluation.'] : ['Correct it and submit it again: it then goes to the HOD again.'])].join('\n');
}

function reminderNotice(kind, ev, d, {since, days, escalated = null, level = 'rhr'}) {
  const f = ev.fields, asks = !escalated && (kind === 'hod' || kind === 'director');
  const rec = (value, period) => `${REC_LABEL[value] || value}${value === 'Extend' && period ? ` by ${period} months` : ''}`;
  const head = {hod: '⏰ PROBATION EVALUATION WAITING – HOD APPROVAL', director: '⏰ PROBATION EVALUATION WAITING – DIRECTOR APPROVAL',
    ready: '⏰ PROBATION EVALUATION WAITING – HR VERIFICATION', back: '⏰ PROBATION EVALUATION SENT BACK – NOT SUBMITTED AGAIN'}[kind];
  const why = f.directorDecision === 'Sent back' ? f.directorRemarks : f.hodDecision === 'Sent back' ? f.hodRemarks : '';
  const stage = {hod: 'the HOD’s approval', director: 'a Director’s approval', ready: 'HR’s verification', back: 'being corrected and submitted again'}[kind];
  return [escalated ? `⚠️ PROBATION EVALUATION WAITING ${days} DAYS – FOR THE ${level === 'directors' ? 'DIRECTORS' : 'REGIONAL HR'}` : head, `${ev.no} · ${ev.name} (${ev.employeeId}) · ${ev.site}`,
    ...(escalated ? [`Waiting for ${stage}${escalated.length ? `, with ${escalated.join(', ')}` : ''}`] : []),
    `Waiting since ${since}${days >= 1 ? ` (${days} day${days === 1 ? '' : 's'})` : ''}`,
    `Score ${d.total} / ${MAX} · appraiser recommends: ${rec(f.recommendation, f.extensionPeriod)}`,
    ...(d.due ? [`Due for confirmation: ${dmy(d.due)}`] : []),
    ...(kind === 'ready' ? [`Final decision: ${d.finalText} · ${d.letter}`] : kind === 'back' ? [`${ev.finalStatus}${why ? `: ${why}` : ''}`] : []),
    escalated ? (level === 'directors' ? `They are reminded every day, and the Regional HR was told after ${ESCALATE_DAYS} days. Please follow it up.` : 'They are reminded every day. Please follow it up.')
      : asks ? 'Approve or send back below. To change the recommendation, open Probation Evaluation in Caliber HR.'
      : kind === 'ready' ? 'HR verifies it and issues the letter under Employee Master › Probation Evaluation.' : 'Correct it and submit it again: it then goes to the HOD again.'].join('\n');
}

/* ---------- database ---------- */
const COLUMNS = `e.id,e.form_no AS "formNo",e.employee_number AS number,e.employee_id AS "employeeId",e.name,e.site_id::text AS "siteId",e.site_code AS "siteCode",e.site,e.department,e.designation,
  e.status,e.total_score AS total,e.recommendation,e.final_decision AS "finalDecision",e.final_status AS "finalStatus",
  coalesce(to_char(e.due_date,'YYYY-MM-DD'),'') AS "dueDate",coalesce(to_char(e.effective_date,'YYYY-MM-DD'),'') AS "effectiveDate",e.approval,
  e.added_by AS "addedBy",e.added_at AS "addedAt",e.saved_by AS "savedBy",e.saved_at AS "savedAt",coalesce(e.submitted_by,'') AS "submittedBy",e.submitted_at AS "submittedAt",e.version`;
const shape = ({number, siteId, formNo: n, siteCode, ...row}, actor) => {
  const waiting = waitingStep(row.status, row.finalStatus);
  return {...row, no: formNo(n, iso(row.addedAt)), statusText: STATUS_TEXT[row.status] || row.status, office: isOfficeSite(siteCode),
    waiting, waitingWith: askedAt(row.approval, waiting), canDecide: canDecide(row, actor)};
};

/** The Employee Master lines of a number, as the page lists them (joined employees too; never a trial line). */
async function linesOf(db, scope, number) {
  return (await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2 ORDER BY id LIMIT 20`, [scope, number])).rows;
}
const personOf = row => {
  const data = row.data || {};
  return {number: employeeNumber(data.employeeId), employeeId: displayEmployeeId(text(data.employeeId, 40)), name: text(row.name, 200),
    siteId: row.site_id ? String(row.site_id) : '', site: text(row.site_name, 120), department: text(data.department, 120), designation: text(data.designation, 120),
    status: text(data.status, 40).toUpperCase(), left: LEFT.has(text(data.status, 40).toUpperCase()),
    joiningDate: joiningDateIso(text(employeeSourceFields(data).sourceValues?.JOININGDATE, 200)), reportingTo: text(data.reportingTo, 120)};
};

export function createProbation(pool, {today = indiaDay, closeMessages = closeTelegramMessages} = {}) {
  const closeLater = input => { void Promise.resolve().then(() => closeMessages(pool, input)).catch(error => console.error('Closing probation messages failed', error instanceof Error ? error.message : error)); };
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'probation',$3,$4)", [String(actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  };
  const inScope = (scope, siteId) => scope === null || scope.map(String).includes(String(siteId));
  const siteCodeOf = async (db, siteId) => siteId ? text((await db.query("SELECT code FROM hr_records WHERE kind='sites' AND id::text=$1", [siteId])).rows[0]?.code, 60) : '';
  const sitePm = async (db, code) => {
    const hierarchy = (await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1 AND status='ACTIVE'", [code])).rows[0];
    return [...new Set((hierarchy?.data?.steps || []).filter(s => s.label === PM_LABEL).flatMap(s => s.approvers || []).map(a => text(a, 60).toLowerCase()).filter(Boolean))];
  };
  /** The logins HR may pick as an office's HOD: those HR Pulse has seen, and those linked on Telegram. */
  const loginChoices = async () => {
    const out = new Map();
    for (const sql of ['SELECT actor,name FROM hr_task_people', "SELECT actor,'' AS name FROM hr_telegram_accounts"]) {
      try { for (const r of (await pool.query(sql + ' LIMIT 2000')).rows) { const actor = text(r.actor, 60).toLowerCase(); if (LOGIN.test(actor) && !out.get(actor)) out.set(actor, text(r.name, 120)); } } catch { /* the table is not there */ }
    }
    return [...out].map(([actor, name]) => ({actor, name})).sort((a, b) => a.actor.localeCompare(b.actor));
  };
  /** The route of an evaluation, kept on it when it is sent. */
  async function routeFor(db, person, picked, actor) {
    const who = String(actor || '').toLowerCase();
    if (isOfficeSite(person.siteCode)) {
      const hod = text(picked, 60).toLowerCase();
      if (!LOGIN.test(hod)) throw fail('Choose the HOD who approves this evaluation (their Pulse login), in section 7.');
      if (hod === who) throw fail('Choose another HOD: the person who submits an evaluation does not approve it.');
      return {hod: [hod], directors: DIRECTORS};
    }
    const pm = await sitePm(db, person.siteCode);
    if (!pm.length) throw fail(`Set the Site PM (Project Manager) of ${person.site} in Approval Master › Hierarchy first: the PM approves a probation evaluation as HOD.`, 409);
    // A PM who submits it himself leaves the step: a Director then decides it.
    return {hod: pm.filter(a => a !== who), directors: DIRECTORS};
  }
  /** Queues a message on a savepoint (a message that cannot be queued never stops the save); never to the sender. */
  async function tell(db, kind, ev, to, by, remark = '', round = 0, waiting = null) {
    const people = [...new Set((to || []).map(x => String(x).toLowerCase()))].filter(x => x && x !== String(by).toLowerCase());
    if (!people.length) return '';
    // A reminder of a step carries the step's key, so it loses its buttons with the step's other messages.
    const asks = !waiting?.escalated && (kind === 'hod' || kind === 'director'), mark = waiting?.escalated ? (waiting.level === 'directors' ? 'directors:' : 'rhr:') : waiting ? 'remind:' : '';
    const key = asks ? `${askKey(ev.id)}${kind}:${mark}${Date.now()}` : `probation:${ev.id}:${mark}${kind}:${Date.now()}`;
    await db.query('SAVEPOINT probation_notice');
    try {
      await queueTelegram(db, key, people, probationNotice(kind, ev, by, remark, waiting), 'mt', asks ? askMarkup(ev.id, kind, round) : openButton);
      await db.query('RELEASE SAVEPOINT probation_notice');
      return key;
    } catch { await db.query('ROLLBACK TO SAVEPOINT probation_notice').catch(() => {}); return ''; }
  }

  /** The employee being evaluated: one line of Employee Master at a site of the login. */
  async function employee(db, scope, employeeId) {
    const number = employeeNumber(employeeId);
    if (!number) throw fail('Enter a valid Employee ID.');
    const lines = await linesOf(db, scope, number);
    if (!lines.length) throw fail(`Employee ID ${text(employeeId, 40)} is not in Employee Master, or is outside your sites.`, 404);
    if (lines.length > 1) throw fail(`Employee ID ${text(employeeId, 40)} is on more than one line of Employee Master. Correct that first.`, 409);
    const person = personOf(lines[0]);
    return {...person, siteCode: await siteCodeOf(db, person.siteId)};
  }
  /** Earlier evaluations of the number that HR closed with Extend, oldest first. */
  const extensionsOf = async (db, number) => (await db.query(`SELECT to_char(effective_date,'YYYY-MM-DD') AS "from",to_char(extended_upto,'YYYY-MM-DD') AS "to" FROM hr_probation_evaluations
    WHERE employee_number=$1 AND status='CLOSED' AND final_decision='Extend' AND effective_date IS NOT NULL AND extended_upto IS NOT NULL ORDER BY effective_date`, [number])).rows;

  async function find(profile, params) {
    const kind = text(params.get('kind'), 20) || 'employee', id = text(params.get('find'), 40);
    if (!KINDS.includes(kind)) throw fail('Unknown lookup.');
    const scope = await siteIds(pool, profile);
    if (kind === 'employee') {
      const person = await employee(pool, scope, id);
      const open = (await pool.query(`SELECT ${COLUMNS} FROM hr_probation_evaluations e WHERE e.employee_number=$1 AND e.status<>'CLOSED'`, [person.number])).rows[0];
      const {number, siteId, siteCode, ...shown} = person, office = isOfficeSite(siteCode);
      // Who will be asked as HOD, shown on the form before it is sent.
      return {found: true, person: shown, extensions: await extensionsOf(pool, number), open: open ? shape(open, profile.actor) : null,
        hod: {office, logins: office ? [] : await sitePm(pool, siteCode), choices: office ? await loginChoices() : []}};
    }
    // The appraiser and HR may work at another site: only the name and designation are read.
    const number = employeeNumber(id);
    if (!number) throw fail('Enter a valid Employee ID.');
    const people = (await linesOf(pool, null, number)).map(personOf);
    const names = new Set(people.map(p => p.name.toLowerCase()));
    if (!people.length) return {found: false, reason: `No employee found with ID ${id}. Fill in the name by hand.`};
    if (names.size > 1) return {found: false, reason: `ID ${id} is on lines with different names in Employee Master. Fill in the name by hand.`};
    return {found: true, person: {employeeId: people[0].employeeId, name: people[0].name, designation: people[0].designation}};
  }

  async function save(profile, input) {
    const submit = input?.submit === true, id = text(input?.id, 40), actor = String(profile.actor || '');
    const fields = clean(input?.fields);
    let closing = null;
    const result = await transaction(async db => {
      const scope = await siteIds(db, profile);
      const person = await employee(db, scope, fields.employeeId);
      // Employee Master's own details always win over what the form holds.
      Object.assign(fields, {employeeId: person.employeeId, employeeName: person.name, designation: person.designation, department: person.department, location: person.site});
      if (person.joiningDate) fields.dateOfJoining = person.joiningDate;
      let row = null;
      if (id) {
        row = (await db.query(`SELECT ${COLUMNS},e.fields FROM hr_probation_evaluations e WHERE e.id::text=$1 FOR UPDATE OF e`, [id])).rows[0];
        if (!row || !inScope(scope, row.siteId)) throw fail('No such probation evaluation.', 404);
        if (row.number !== person.number) throw fail('The employee of a saved evaluation cannot be changed. Start a new evaluation.', 409);
        if (row.status === 'CLOSED') throw fail(`${formNo(row.formNo, iso(row.addedAt))} is verified by HR and closed. It cannot be changed.`, 409);
        if (Number(input?.version) !== row.version) throw fail('This evaluation was changed by someone else while it was open here. Open it again from the register.', 409);
        if (!submit && row.status !== 'DRAFT') throw fail('This evaluation is already submitted. Press Save changes to save.', 409);
      } else {
        if (person.left) throw fail(`${person.name} is ${person.status} in Employee Master: no new evaluation.`, 409);
        const other = (await db.query(`SELECT form_no,added_at FROM hr_probation_evaluations WHERE employee_number=$1 AND status<>'CLOSED' FOR UPDATE`, [person.number])).rows[0];
        if (other) throw fail(`An evaluation of ${person.name} is already in progress (${formNo(other.form_no, iso(other.added_at))}). Open it from the register.`, 409);
      }
      // The HOD's and the Director's boxes are never typed here: they stay as their own decisions left them.
      const stored = row ? clean(row.fields) : null;
      for (const k of APPROVER_FIELDS) fields[k] = stored ? stored[k] : '';
      let approval = row?.approval || null, ask = false;
      if (submit) {
        const first = !row || row.status === 'DRAFT' || !approval?.route;
        const changed = !!stored && CORE_FIELDS.some(k => stored[k] !== fields[k]);
        const back = fields.hodDecision === 'Sent back' || fields.directorDecision === 'Sent back';
        // First sent, sent back, or changed after it was sent: it goes to the HOD (again), and earlier decisions are void.
        if (first || changed || back) {
          for (const k of APPROVER_FIELDS) fields[k] = '';
          const route = await routeFor(db, person, input?.hod || approval?.route?.hodPicked, actor);
          approval = {route: {...route, ...(isOfficeSite(person.siteCode) ? {hodPicked: route.hod[0]} : {})}, raisedBy: actor,
            trail: [...(approval?.trail || []), {step: 'appraiser', action: first ? 'Submitted' : back ? 'Submitted again after it was sent back' : 'Changed and submitted again', by: actor, at: new Date().toISOString()}]};
          ask = true;
        }
        const problems = validate(fields);
        if (problems.length) throw fail(problems.length === 1 ? problems[0] : `${problems[0]} (and ${problems.length - 1} more)`, 400, {problems});
      }
      const d = derive(fields), status = !submit ? 'DRAFT' : d.verified ? 'CLOSED' : 'OPEN';
      const day = value => isDay(value) ? value : null;
      const values = [person.employeeId, person.name, person.siteId || null, person.site, person.department, person.designation, status, JSON.stringify(fields), d.total,
        d.recommendation, d.final.rec, submit ? d.finalStatus : 'Draft', day(d.due), day(d.finalEffective), day(d.finalExtendedUpto), actor, person.siteCode, approval ? JSON.stringify(approval) : null];
      let saved;
      if (row) saved = (await db.query(`UPDATE hr_probation_evaluations e SET employee_id=$2,name=$3,site_id=$4,site=$5,department=$6,designation=$7,status=$8,fields=$9,total_score=$10,
          recommendation=$11,final_decision=$12,final_status=$13,due_date=$14,effective_date=$15,extended_upto=$16,saved_by=$17,site_code=$18,approval=$19,saved_at=now(),version=e.version+1,
          submitted_by=CASE WHEN $20 AND e.submitted_at IS NULL THEN $17 ELSE e.submitted_by END,submitted_at=CASE WHEN $20 AND e.submitted_at IS NULL THEN now() ELSE e.submitted_at END
          WHERE e.id=$1 RETURNING ${COLUMNS}`, [row.id, ...values, submit])).rows[0];
      else saved = (await db.query(`INSERT INTO hr_probation_evaluations AS e(id,employee_number,employee_id,name,site_id,site,department,designation,status,fields,total_score,
          recommendation,final_decision,final_status,due_date,effective_date,extended_upto,added_by,saved_by,site_code,approval,submitted_by,submitted_at)
          VALUES($1,$20,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17,$18,$19,CASE WHEN $21 THEN $17 END,CASE WHEN $21 THEN now() END) RETURNING ${COLUMNS}`,
        [randomUUID(), ...values, person.number, submit])).rows[0];
      const out = {...shape(saved, actor), fields};
      const action = !submit ? 'SAVE_DRAFT' : status === 'CLOSED' ? 'CLOSE' : !row || row.status === 'DRAFT' ? 'SUBMIT' : 'UPDATE';
      await audit(db, actor, action, saved.id, {no: out.no, employeeId: person.employeeId, name: person.name, site: person.site, total: d.total,
        recommendation: d.recommendation, finalDecision: d.final.rec, finalStatus: out.finalStatus, hrStatus: fields.hrStatus, letterRef: fields.letterRef,
        ...(ask ? {sentTo: askedAt(approval, 'hod'), route: approval.route} : {})});
      if (ask) {
        const key = await tell(db, 'hod', out, askedAt(approval, 'hod'), actor, '', approval.trail.length);
        if (row) closing = {like: `${askKey(saved.id)}%`, except: key, note: `♻️ Submitted again by ${actor} · ${stamp()}. See the newer message.`};
      }
      return {saved: true, evaluation: out, ...(ask ? {sentTo: askedAt(approval, 'hod')} : {})};
    });
    if (closing) closeLater(closing);
    return result;
  }

  /** The HOD's or the Director's decision: written into their boxes of the form, then the next step is told. */
  async function decide(profile, input) {
    const actor = String(profile.actor || '').toLowerCase(), decision = text(input?.decision, 40), remarks = text(input?.remarks, 300);
    const recommendation = text(input?.recommendation, 20), period = text(input?.extensionPeriod, 2);
    if (!DECISIONS.includes(decision)) throw fail('Choose the decision: Approved, Changed recommendation or Sent back.');
    if (!plain(remarks)) throw fail('Remarks: plain text only.');
    if (decision !== 'Approved' && remarks.length < 5) throw fail(`Write why it is ${decision === 'Sent back' ? 'sent back' : 'changed'} (5 letters at least).`);
    if (decision === 'Changed recommendation') {
      if (!RECS.includes(recommendation)) throw fail('Choose the revised recommendation.');
      if (recommendation === 'Extend' && !PERIODS.includes(period)) throw fail('Choose the extension period (3 or 6 months).');
    }
    let closing = null;
    const result = await transaction(async db => {
      const row = (await db.query(`SELECT ${COLUMNS},e.fields FROM hr_probation_evaluations e WHERE e.id::text=$1 FOR UPDATE OF e`, [text(input?.id, 40)])).rows[0];
      if (!row || !(onRoute(row, actor) || (hasMenu(profile) && inScope(await siteIds(db, profile), row.siteId)))) throw fail('No such probation evaluation.', 404);
      const no = formNo(row.formNo, iso(row.addedAt)), step = waitingStep(row.status, row.finalStatus);
      if (!step) throw fail(`${no} is not waiting for an approval: ${row.status === 'OPEN' ? row.finalStatus : STATUS_TEXT[row.status]}.`, 409);
      if (text(input?.step, 20) && text(input?.step, 20) !== step) throw fail(`${no} is waiting for the ${STEP_LABEL[step]}, not the ${STEP_LABEL[text(input?.step, 20)] || 'step asked'}.`, 409);
      if (input?.version !== undefined && Number(input.version) !== row.version) throw fail('This evaluation was changed while it was open here. Open it again.', 409);
      if (!row.approval?.route) throw fail(`${no} was submitted before the approval route. Its HR submits it once more (Save changes) to send it to the HOD.`, 409);
      if (String(row.approval.raisedBy || '').toLowerCase() === actor) throw fail(`You submitted ${no}: another ${STEP_LABEL[step]} decides it.`, 403);
      if (!canDecide(row, actor)) throw fail(`${no} is waiting for the ${STEP_LABEL[step]}: ${askedAt(row.approval, step).join(', ') || 'nobody set'}. You are not listed at that step.`, 403);
      const fields = clean(row.fields), day = today();
      Object.assign(fields, {[step + 'EmpId']: '', [step + 'Name']: text(profile.name, 120) || actor, [step + 'Designation']: STEP_LABEL[step], [step + 'Date']: day, [step + 'Decision']: decision,
        [step + 'Recommendation']: decision === 'Changed recommendation' ? recommendation : '', [step + 'ExtensionPeriod']: decision === 'Changed recommendation' && recommendation === 'Extend' ? period : '', [step + 'Remarks']: remarks});
      const d = derive(fields), at = new Date().toISOString(), date = value => isDay(value) ? value : null;
      const approval = {...row.approval, trail: [...(row.approval.trail || []), {step, action: decision, by: actor, at, remark: remarks,
        ...(decision === 'Changed recommendation' ? {recommendation, ...(recommendation === 'Extend' ? {period} : {})} : {})}]};
      const saved = (await db.query(`UPDATE hr_probation_evaluations e SET fields=$2,final_decision=$3,final_status=$4,effective_date=$5,extended_upto=$6,approval=$7,saved_by=$8,saved_at=now(),version=e.version+1
        WHERE e.id=$1 RETURNING ${COLUMNS}`, [row.id, JSON.stringify(fields), d.final.rec, d.finalStatus, date(d.finalEffective), date(d.finalExtendedUpto), JSON.stringify(approval), actor])).rows[0];
      const out = {...shape(saved, actor), fields};
      await audit(db, actor, decision === 'Approved' ? 'APPROVE' : decision === 'Sent back' ? 'SEND_BACK' : 'CHANGE', row.id, {no, employeeId: row.employeeId, name: row.name, step, decision,
        ...(decision === 'Changed recommendation' ? {recommendation, period} : {}), remark: remarks, finalDecision: d.final.rec, finalStatus: d.finalStatus});
      const next = waitingStep(saved.status, saved.finalStatus), raiser = approval.raisedBy;
      if (next) await tell(db, next, out, askedAt(approval, next), actor, remarks, approval.trail.length);
      else await tell(db, decision === 'Sent back' ? 'back' : 'ready', out, [raiser, ...(step === 'director' ? approval.trail.filter(t => t.step === 'hod').map(t => t.by).slice(-1) : [])], actor, remarks);
      closing = {like: `${askKey(row.id)}%`, note: `${decision === 'Approved' ? '✅ Approved' : decision === 'Sent back' ? '↩ Sent back' : '✏️ Recommendation changed'} by ${actor} (${STEP_LABEL[step]}) · ${stamp()}${remarks ? ` · ${remarks}` : ''}. ${next ? `Sent to the ${STEP_LABEL[next]}.` : saved.finalStatus + '.'}`};
      return {decided: true, evaluation: out};
    });
    if (closing) closeLater(closing);
    return result;
  }

  /** A tap on CMLLHRBOT by a linked login: {text} to answer, {markup} when the tapped message only changes. */
  async function probationTap(actor, data) {
    const m = /^pe:([asSb]):([0-9a-f-]{36}):([HD]):(\d{1,3})$/.exec(text(data, 100));
    if (!m || !actor) return {text: 'Unknown action.'};
    const [, kind, id, code, roundText] = m, step = CODE_STEP[code], round = Number(roundText);
    try {
      const row = (await pool.query(`SELECT ${COLUMNS} FROM hr_probation_evaluations e WHERE e.id::text=$1`, [id])).rows[0];
      if (!row) return {text: 'This probation evaluation is not in Caliber HR.', markup: openButton};
      const trail = row.approval?.trail || [];
      if (waitingStep(row.status, row.finalStatus) !== step || trail.length !== round) {
        const last = trail.at(-1);
        return {text: `Already decided: ${last?.action || row.finalStatus} by ${last?.by || '-'}. Open Probation Evaluation for it as it is now.`.slice(0, 190), markup: openButton};
      }
      const what = `Probation evaluation of ${row.name}`;
      if (kind === 's') return {text: `Send the ${what.toLowerCase()} back? Tap "Yes, send back".`.slice(0, 190), markup: confirmMarkup(id, step, round)};
      if (kind === 'b') return {text: 'Not sent back.', markup: askMarkup(id, step, round)};
      const profile = {actor: text(actor, 100).toLowerCase(), name: '', permissions: {hrDesktopAccess: []}};
      const r = await decide(profile, kind === 'a' ? {id, step, decision: 'Approved'} : {id, step, decision: 'Sent back', remarks: 'Sent back on Telegram'});
      return {text: `${what} ${kind === 'a' ? 'approved' : 'sent back'}. ${r.evaluation.waiting ? `Sent to the ${STEP_LABEL[r.evaluation.waiting]}.` : r.evaluation.finalStatus + '.'}`.slice(0, 190)};
    } catch (error) {
      return {text: String(error?.status && error.message ? error.message : 'Could not be saved. Try again in Caliber HR.').slice(0, 190)};
    }
  }

  /** Only a draft is removed; a submitted evaluation is kept for ever. */
  async function remove(profile, input) {
    return transaction(async db => {
      const scope = await siteIds(db, profile);
      const row = (await db.query(`SELECT ${COLUMNS},e.fields FROM hr_probation_evaluations e WHERE e.id::text=$1 FOR UPDATE OF e`, [text(input?.id, 40)])).rows[0];
      if (!row || !inScope(scope, row.siteId)) throw fail('No such probation evaluation.', 404);
      if (row.status !== 'DRAFT') throw fail('Only a draft can be deleted. A submitted evaluation is kept.', 409);
      await db.query('DELETE FROM hr_probation_evaluations WHERE id=$1', [row.id]);
      const no = formNo(row.formNo, iso(row.addedAt));
      await audit(db, profile.actor, 'DELETE_DRAFT', row.id, {no, employeeId: row.employeeId, name: row.name, site: row.site, fields: row.fields});
      return {deleted: true, no};
    });
  }

  /**
   * Tells again whoever must act on an evaluation nobody has touched for REMIND_HOURS, once in that time, in the day only.
   * The rows are locked and marked in the same statement, so two servers never both remind.
   */
  async function probationReminders(now = new Date()) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false}).format(now)) % 24;
    if (hour < REMIND_FROM_HOUR || hour >= REMIND_TO_HOUR) return {reminded: 0, quiet: true};
    const when = value => new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false})
      .format(new Date(value)).replace(/\//g, '-').replace(',', '');
    return transaction(async db => {
      const {rows} = await db.query(`UPDATE hr_probation_evaluations e SET reminded_at=$1,reminders=e.reminders+1
        FROM (SELECT id,saved_at AS since FROM hr_probation_evaluations WHERE status='OPEN' AND approval IS NOT NULL
          AND greatest(saved_at,coalesce(reminded_at,saved_at))<=$1::timestamptz-make_interval(hours=>$2::int) ORDER BY saved_at LIMIT ${REMIND_BATCH} FOR UPDATE SKIP LOCKED) due
        WHERE e.id=due.id RETURNING ${COLUMNS},e.fields,due.since`, [now.toISOString(), REMIND_HOURS]);
      let reminded = 0;
      for (const {fields, since, ...row} of rows) {
        const ev = {...shape(row, ''), fields: clean(fields)}, step = ev.waiting;
        const kind = step || (ev.finalStatus === 'Ready for HR' ? 'ready' : ev.finalStatus.startsWith('Sent back') ? 'back' : '');
        if (!kind) continue;
        const to = step ? askedAt(row.approval, step) : [row.approval?.raisedBy];
        const waiting = {since: when(since), days: Math.floor((now.getTime() - new Date(since).getTime()) / 864e5)};
        if (await tell(db, kind, ev, to, '', '', (row.approval?.trail || []).length, waiting)) reminded++;
      }
      // After ESCALATE_DAYS without a save or a decision: the Regional HR; after DIRECTOR_ESCALATE_DAYS: the Directors.
      // Each once for that wait, and never to whoever must act (they have the daily reminder).
      const escalate = async (column, days, level, people) => {
        const late = (await db.query(`UPDATE hr_probation_evaluations e SET ${column}=$1
          FROM (SELECT id,saved_at AS since FROM hr_probation_evaluations WHERE status='OPEN' AND approval IS NOT NULL
            AND saved_at<=$1::timestamptz-make_interval(days=>$2::int) AND (${column} IS NULL OR ${column}<saved_at) ORDER BY saved_at LIMIT ${REMIND_BATCH} FOR UPDATE SKIP LOCKED) due
          WHERE e.id=due.id RETURNING ${COLUMNS},e.fields,due.since`, [now.toISOString(), days])).rows;
        let told = 0;
        for (const {fields, since, ...row} of late) {
          const ev = {...shape(row, ''), fields: clean(fields)}, step = ev.waiting;
          const kind = step || (ev.finalStatus === 'Ready for HR' ? 'ready' : ev.finalStatus.startsWith('Sent back') ? 'back' : '');
          if (!kind) continue;
          const acting = (step ? askedAt(row.approval, step) : [row.approval?.raisedBy]).filter(Boolean).map(x => String(x).toLowerCase());
          const to = people(row).filter(login => !acting.includes(login));
          const waiting = {since: when(since), days: Math.floor((now.getTime() - new Date(since).getTime()) / 864e5), escalated: acting, level};
          if (await tell(db, kind, ev, to, '', '', 0, waiting)) told++;
        }
        return told;
      };
      const escalated = await escalate('escalated_at', ESCALATE_DAYS, 'rhr', row => probationRhr(row.siteCode));
      const directors = await escalate('escalated_directors_at', DIRECTOR_ESCALATE_DAYS, 'directors', () => DIRECTORS);
      return {reminded, escalated, directors};
    });
  }

  return {
    probationTap, probationReminders,
    /**
     * GET /api/probation → the evaluations of the login's sites, newest first; for a login on a route without the
     *   Employee Master menu (approverOnly), only the evaluations it is on.
     * ?find=<Employee ID>&kind=employee|appraiser|hod|director|hr → that person from Employee Master.
     * ?id=<evaluation> → one evaluation with its boxes.
     */
    async probation(profile, params) {
      const full = hasMenu(profile), actor = String(profile.actor || '').toLowerCase();
      if (params.get('find') !== null) { menu(profile); return find(profile, params); }
      const scope = full ? await siteIds(pool, profile) : null;
      if (params.get('id') !== null) {
        const row = (await pool.query(`SELECT ${COLUMNS},e.fields FROM hr_probation_evaluations e WHERE e.id::text=$1`, [text(params.get('id'), 40)])).rows[0];
        if (!row || !(onRoute(row, actor) || (full && inScope(scope, row.siteId)))) throw fail('No such probation evaluation.', 404);
        const {fields, ...rest} = row;
        return {evaluation: {...shape(rest, actor), fields: clean(fields)}};
      }
      // The login's sites, and whatever waits for (or went through) this login on a route.
      const {rows} = await pool.query(`SELECT ${COLUMNS} FROM hr_probation_evaluations e
        WHERE ($3 AND ($1::uuid[] IS NULL OR e.site_id=ANY($1))) OR e.approval->'route'->'hod' @> to_jsonb($2::text) OR e.approval->'route'->'directors' @> to_jsonb($2::text)
        ORDER BY e.saved_at DESC LIMIT ${LIST_LIMIT}`, [scope, actor, full]);
      return {today: today(), approverOnly: !full, evaluations: rows.map(row => shape(row, actor))};
    },
    /** POST /api/probation {action: 'save', id?, version?, fields, submit, hod?}, {action: 'decide', id, step, decision, …} or {action: 'delete', id}. */
    async probationAction(profile, input) {
      const action = text(input?.action, 20);
      if (action === 'decide') return decide(profile, input);
      menu(profile);
      if (action === 'save') return save(profile, input);
      if (action === 'delete') return remove(profile, input);
      throw fail('Unknown action.');
    }
  };
}
export {FIELDS, MASTER_FIELDS};

// Payroll Management › Gratuity (owner, 23 Dec 2026: "have we created any form for GRATUITY", "Prepare the preview",
// then, shown docs/Gratuity-Form-Preview.html with ten points and a suggested answer each, "Yes, build it").
//
// - Who is eligible: the people of a site with their service, the gratuity payable if they left today and whether a
//   nomination (Form F) is on record. Read only.
// - Nomination (Form F): one per employee number, the shares adding up to 100%.
// - Claim: the server works everything out (gratuity-rules.mjs) from Employee Master's date of joining, the last working
//   day, the reason and the last drawn Basic: HPC = BASIC a day of Salary Head Master × 26; Non-HPC and Site Staff = the
//   wage rate (GOVBASIC, else the HPC rate of the skill) × 26; office = Basic of the salary structure. HR may type another
//   Basic with a reason.
// - Route: Office HR → RHR → Director (any one), the site's line of Approval Master › Loan (loan-flow.mjs), kept on the
//   claim when it is sent. Nobody approves a claim they raised. CALIBER HR bot with Approve / Reject.
// - Misconduct or Absconded: ₹0 until the Director, at the last step, releases a part or all with a reason.
// - Paid: the approved amount is the Gratuity of Full & final settlement (payroll.mjs reads it; it cannot be typed), or
//   Payroll records the payment by hand (date and reference) for a person paid outside HR Pulse's payroll.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {separationApproved} from './separation-marks.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines, employeeSourceFields, joiningDateIso, reportBankDetails, displayEmployeeId} from './employee-master-register.mjs';
import {loadActiveEntries, headsFor} from './salary-heads.mjs';
import {skillCode, categorySkill} from './salary-classification.mjs';
import {salaryTypeOf, SALARY_TYPES} from './salary-increments.mjs';
import {lpcRate} from './lpc-rule.mjs';
import {payrollSites} from './payroll-sites.mjs';
import {queueTelegram, closeTelegramMessages} from './telegram.mjs';
import {loanRoute, flowReady, LOAN_STEP_LABELS, stepKey} from './loan-flow.mjs';
import {gratuityOf, checkNominees, claimNo, isDay, REASONS, PAYEES, FORFEIT, BASIC_MAX, BREAK_MAX, STATUS_TEXT} from './gratuity-rules.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = (value, max = 500) => value === null || value === undefined ? '' : String(value).trim().slice(0, max);
const plain = value => !String(value).includes('\0');
const round = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const paise = n => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', {maximumFractionDigits: 2});
const dmy = day => String(day || '').split('-').reverse().join('-');
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const stamp = () => new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date()).replace(/\//g, '-');
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export const HPC_DAYS = 26, LATE_DAYS = 20, AHEAD_DAYS = 31, SITE_LIMIT = 5000;
export const WAITING = Object.freeze(['OFFICE_HR', 'RHR', 'DIRECTOR']);
export const GRATUITY_URL = 'https://hrpulse.cmll.in/?payrollMenu=Gratuity#Payroll%20Management';
const LEFT = new Set(['LEFT', 'EXITED', 'TERMINATED', 'ABSCONDED', 'INACTIVE', 'RESIGNED']);
export const hasLeft = status => LEFT.has(text(status, 40).toUpperCase());

/* ---------- approval (the loan route's rules) ---------- */
export const firstStep = (route, actor) => route.officeHr.includes(String(actor || '').toLowerCase()) ? 'RHR' : 'OFFICE_HR';
export const nextStep = step => step === 'OFFICE_HR' ? 'RHR' : step === 'RHR' ? 'DIRECTOR' : 'APPROVED';
export function canDecide(claim, actor) {
  const who = String(actor || '').toLowerCase(), step = claim.status;
  if (!WAITING.includes(step) || !who) return false;
  if (String(claim.approval?.raisedBy || claim.addedBy || '').toLowerCase() === who) return false;
  return (claim.approval?.route?.[stepKey(step)] || []).includes(who);
}

/** The checked claim form, or an error naming the first thing to correct. `person` is the Employee Master reading. */
export function checkClaim(input, person, today, {nominated = false} = {}) {
  const lastDay = text(input?.lastDay, 10), reason = text(input?.reason, 60), payee = text(input?.payee, 40), remarks = text(input?.remarks, 500);
  const basicReason = text(input?.basicReason, 300), breakDays = Number(input?.breakDays ?? 0), basic = Number(input?.basic);
  if (!person.joiningDate) throw fail(`The date of joining of ${person.name} is not on record in Employee Master as one clear date. Enter it there first (Employee Master › Edit).`, 409);
  if (!isDay(lastDay)) throw fail('Choose the last working day.');
  if (lastDay < person.joiningDate) throw fail('The last working day cannot be before the date of joining.');
  if (lastDay > addDays(today, AHEAD_DAYS)) throw fail(`The last working day can be at most ${AHEAD_DAYS} days ahead.`);
  if (!REASONS.includes(reason)) throw fail('Choose the reason for leaving.');
  if (!Number.isInteger(breakDays) || breakDays < 0 || breakDays > BREAK_MAX) throw fail(`Days not counted: a whole number from 0 to ${BREAK_MAX}.`);
  if (!(Number.isFinite(basic) && basic > 0 && basic <= BASIC_MAX && paise(basic))) throw fail(`Enter the last drawn Basic a month (more than 0, at most ${money(BASIC_MAX)}).`);
  if (basic !== person.basic && (basicReason.length < 5 || !plain(basicReason)))
    throw fail(person.basic > 0 ? `The Basic worked out is ${money(person.basic)}. Write why another figure is taken (5 letters at least).`
      : 'No Basic could be worked out for this person. Write where the figure comes from (5 letters at least).');
  if (!PAYEES.includes(payee)) throw fail('Choose who is paid.');
  if (reason === 'Death' && payee === PAYEES[0]) throw fail('On death the gratuity is paid to the nominee or the legal heir.');
  if (payee === PAYEES[1] && !nominated) throw fail('No nomination (Form F) is on record for this employee. Fill Form F first, or choose Legal heir.');
  if (!plain(remarks)) throw fail('Remarks: plain text only.');
  const worked = gratuityOf({joiningDate: person.joiningDate, lastDay, reason, basic, breakDays});
  if (worked.position === 'NOT_YET') throw fail(`Not eligible: ${worked.text} of service is less than 5 years. Eligible from ${dmy(worked.eligibleFrom)}.`, 409);
  if (!(worked.worked > 0)) throw fail(`Service of ${worked.text} gives no completed year for gratuity.`, 409);
  return {lastDay, reason, breakDays, basic: round(basic), basicReason: basic === person.basic ? '' : basicReason, payee, remarks, worked};
}

/* ---------- Telegram (CALIBER HR bot) ---------- */
const openLine = [{text: 'Open Gratuity', url: GRATUITY_URL}];
const openButton = {inline_keyboard: [openLine]};
const STEP_CODE = {OFFICE_HR: 'O', RHR: 'R', DIRECTOR: 'D'}, CODE_STEP = {O: 'OFFICE_HR', R: 'RHR', D: 'DIRECTOR'};
const tap = (label, data) => ({text: label, callback_data: data});
// callback_data: gr:<a approve | r reject (asks again) | R reject confirmed | b back>:<claim id>:<step>:<round>
export const askMarkup = (id, step, round) => ({inline_keyboard: [[tap('✅ Approve', `gr:a:${id}:${STEP_CODE[step]}:${round}`), tap('❌ Reject', `gr:r:${id}:${STEP_CODE[step]}:${round}`)], openLine]});
const confirmMarkup = (id, step, round) => ({inline_keyboard: [[tap('❌ Yes, reject', `gr:R:${id}:${STEP_CODE[step]}:${round}`), tap('↩ Back', `gr:b:${id}:${STEP_CODE[step]}:${round}`)], openLine]});
export const askKey = (id, step) => `gratuity:${id}:ask:${step}:`;
export function gratuityNotice(kind, claim, by, remark = '') {
  const head = {OFFICE_HR: '🏵️ GRATUITY CLAIM – OFFICE HR APPROVAL', RHR: '🏵️ GRATUITY CLAIM – RHR APPROVAL', DIRECTOR: '🏵️ GRATUITY CLAIM – DIRECTOR APPROVAL',
    APPROVED: '🟢 GRATUITY CLAIM APPROVED', FORFEITED: '⛔ GRATUITY FORFEITED', REJECTED: '❌ GRATUITY CLAIM REJECTED', PAID: '💸 GRATUITY PAID', LATE: `⏰ GRATUITY CLAIM OLDER THAN ${LATE_DAYS} DAYS`}[kind];
  const asks = WAITING.includes(kind);
  return [head, `${claim.no ? claim.no + ' · ' : ''}${claim.name} (${claim.employeeId}) · ${claim.site}`,
    `${claim.reason} · last working day ${dmy(claim.lastDay)}`,
    `Service ${claim.service} → ${claim.years} year${claim.years === 1 ? '' : 's'} · Basic ${money(claim.basic)}`,
    claim.forfeited && kind !== 'APPROVED' && kind !== 'PAID' ? `Worked out ${money(claim.worked)}, payable ₹0 (forfeited) unless a Director releases it` : `Gratuity ${money(claim.amount)}`,
    ...(claim.toCheck ? ['To check: 4 years and 240 days or more, less than 5 years. Paid only on the Director\'s word.'] : []),
    `Paid to: ${claim.payee}`,
    ...(kind === 'LATE' ? ['The law asks for payment within 30 days of the claim.'] : [`${asks ? 'Sent' : kind === 'REJECTED' ? 'Rejected' : kind === 'PAID' ? 'Recorded' : 'Approved'} by ${by}`]),
    ...(remark ? [`Remark: ${remark}`] : []),
    ...(asks ? ['Approve or reject below, or in Payroll Management › Gratuity.'] : kind === 'APPROVED' ? ['It is paid in Full & final settlement, or recorded as paid under Gratuity.'] : [])].join('\n');
}

/* ---------- database ---------- */
const COLUMNS = `c.id,c.claim_no AS "claimNo",c.employee_number AS number,c.employee_id AS "employeeId",c.name,c.site_id::text AS "siteId",c.site,c.department,c.designation,c.scheme,
  to_char(c.joining_date,'YYYY-MM-DD') AS "joiningDate",to_char(c.last_day,'YYYY-MM-DD') AS "lastDay",c.reason,c.break_days AS "breakDays",
  c.basic::float8 AS basic,c.basic_worked::float8 AS "basicWorked",c.basic_note AS "basicNote",c.basic_reason AS "basicReason",c.years,c.service,
  c.worked::float8 AS worked,c.amount::float8 AS amount,c.to_check AS "toCheck",c.forfeited,c.payee,c.remarks,c.status,c.approval,
  c.added_by AS "addedBy",c.added_at AS "addedAt",c.sent_at AS "sentAt",coalesce(to_char(c.paid_on,'YYYY-MM-DD'),'') AS "paidOn",coalesce(c.paid_ref,'') AS "paidRef",
  coalesce(c.paid_by,'') AS "paidBy",coalesce(c.cancelled_by,'') AS "cancelledBy",c.cancelled_at AS "cancelledAt",coalesce(c.cancel_reason,'') AS "cancelReason"`;
const iso = value => value instanceof Date ? value.toISOString() : String(value || '');
const shape = (row, actor, today) => {
  const {number, siteId, ...claim} = row;
  const open = WAITING.includes(row.status) || row.status === 'APPROVED';
  return {...claim, no: claimNo(row.claimNo, iso(row.addedAt)), statusText: STATUS_TEXT[row.status] || row.status, canDecide: canDecide(row, actor),
    late: open && !!row.sentAt && iso(row.sentAt).slice(0, 10) <= addDays(today, -LATE_DAYS)};
};
const hasPayroll = profile => (profile.permissions?.hrDesktopAccess || []).includes('Payroll Management');
function access(profile) {
  if (!hasPayroll(profile)) throw fail('Payroll Management is not assigned to your account.', 403);
}

/** The numbers that have a Form F on record; null when it cannot be read (before the table exists). */
export async function nominatedNumbers(db) {
  try { return new Set((await db.query('SELECT employee_number FROM hr_gratuity_nominations')).rows.map(r => r.employee_number)); }
  catch { return null; }
}

/**
 * Full & final settlement (payroll.mjs): the claim of the employee number that decides the Gratuity box.
 * null = no claim. {id,no,status,amount}: APPROVED is paid there; anything else pays nothing there.
 */
export async function readSettlementGratuity(db, code, {lock = false} = {}) {
  const number = employeeNumber(code);
  if (!number) return null;
  try {
    const row = (await db.query(`SELECT c.id,c.claim_no AS "claimNo",c.added_at AS "addedAt",c.status,c.amount::float8 AS amount FROM hr_gratuity_claims c
      WHERE c.employee_number=$1 AND c.status NOT IN ('REJECTED','CANCELLED') ORDER BY c.added_at DESC LIMIT 1${lock ? ' FOR UPDATE OF c' : ''}`, [number]))?.rows?.[0];
    return row ? {id: row.id, no: claimNo(row.claimNo, iso(row.addedAt)), status: row.status, statusText: STATUS_TEXT[row.status] || row.status, amount: row.amount} : null;
  } catch (error) {
    if (error?.code === '42P01') return null;
    throw error;
  }
}
/** The gratuity a settlement may hold: the approved claim's amount; refused when HR typed one without it. */
export function settlementGratuity(claim, typed) {
  const want = Number(typed) || 0;
  if (claim?.status === 'APPROVED') return claim.amount;
  if (want > 0) throw fail(!claim ? 'Gratuity is paid only from an approved gratuity claim. Raise it under Payroll Management › Gratuity; leave Gratuity at 0 here.'
    : claim.status === 'PAID' ? `Gratuity claim ${claim.no} is already paid. Leave Gratuity at 0 here.`
    : `Gratuity claim ${claim.no} is ${claim.statusText.toLowerCase()}. Leave Gratuity at 0 here until it is approved.`, 409);
  return 0;
}
export async function recordSettlementGratuity(db, claim, month, actor, day = indiaDay()) {
  if (claim?.status !== 'APPROVED') return;
  const ref = `Full & final settlement of ${month}`;
  await db.query(`UPDATE hr_gratuity_claims SET status='PAID',paid_at=now(),paid_on=$2::date,paid_ref=$3,paid_by=$4 WHERE id=$1 AND status='APPROVED'`, [claim.id, day, ref, actor]);
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'PAID','gratuity',$2,$3)", [actor, claim.id, {no: claim.no, amount: claim.amount, paidOn: day, ref}]);
}

/** The people of a site (or one number) as Employee Master lists them, with the Basic gratuity is worked on. */
async function peopleOf(db, scope, {siteId = '', number = ''}, day) {
  const {rows} = await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data,source FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND ($2='' OR site_id::text=$2) AND ($3='' OR hr_employee_number(data->>'employeeId')=$3)
    ORDER BY lower(name),id LIMIT ${SITE_LIMIT}`, [scope, siteId, number]);
  const numbers = [...new Set(rows.map(r => employeeNumber(r.data?.employeeId)).filter(Boolean))];
  const entries = numbers.length ? await loadActiveEntries(db, {numbers, sites: [...new Set(rows.map(r => r.site_id))]}).catch(() => []) : [];
  // Office staff (no HPC / Non-HPC scheme): the Basic of HR Pulse's salary structure of a joined employee.
  const joined = rows.filter(r => r.source === 'joining' && !salaryTypeOf(r.data || {})).map(r => r.id);
  const structures = new Map();
  if (joined.length) try {
    for (const s of (await db.query(`SELECT DISTINCT ON (employee_id) employee_id::text AS id,amounts FROM hr_salary_structure WHERE employee_id::text=ANY($1::text[]) ORDER BY employee_id,month DESC`, [joined.map(String)])).rows)
      structures.set(s.id, Number(s.amounts?.basic) || 0);
  } catch { /* the Basic is then typed on the form */ }
  return rows.map(row => {
    const data = row.data || {}, office = data.officeData || {}, salaryType = salaryTypeOf(data), source = employeeSourceFields(data).sourceValues || {};
    const skill = skillCode(text(office['Skill Category'])) || skillCode(text(data.skill)) || categorySkill(data.category) || '';
    const num = employeeNumber(data.employeeId);
    let basic = 0, basicNote = '';
    if (salaryType === 'HPC') {
      const rate = Number(headsFor(entries, {siteId: row.site_id, skill, number: num}, day)?.values?.BASIC) || 0;
      basic = rate * HPC_DAYS;
      basicNote = rate ? `BASIC ${money(rate)} a day × ${HPC_DAYS} (Salary Head Master)` : 'No BASIC a day in Salary Head Master for this person: type the Basic';
    } else if (salaryType) {
      const master = skill ? Number(headsFor(entries, {siteId: row.site_id, skill, number: num}, day)?.values?.GOVBASIC) || 0 : 0;
      const rate = master || lpcRate(skill, day.slice(0, 7));
      basic = rate * HPC_DAYS;
      basicNote = rate ? `A-Basic: wage rate ${money(rate)} × ${HPC_DAYS} (LPC salary${master ? ', GOVBASIC of Salary Head Master' : `, rate of skill ${skill}`})` : 'No skill category (A–D) on record: type the Basic';
    } else {
      basic = structures.get(String(row.id)) || 0;
      basicNote = basic ? 'Basic of the salary structure (Payroll Processing)' : 'No salary scheme on record: type the Basic';
    }
    const written = text(source.JOININGDATE, 200), joiningDate = joiningDateIso(written);
    const leaving = text(data.leavingDate, 20), bank = reportBankDetails(data), account = text(bank.accountNo, 40).replace(/\s/g, '');
    return {lineId: row.id, number: num, employeeId: displayEmployeeId(text(data.employeeId, 40)), name: text(row.name, 200), siteId: row.site_id ? String(row.site_id) : '', site: text(row.site_name, 120),
      department: text(data.department, 120), designation: text(data.designation, 120), status: text(data.status, 40).toUpperCase(), left: hasLeft(data.status),
      leavingDate: isDay(leaving) ? leaving : joiningDateIso(leaving), joiningDate, joiningWritten: joiningDate ? '' : written,
      scheme: salaryType ? SALARY_TYPES[salaryType] + (skill ? ` · Skill ${skill}` : '') : 'Not set', basic: round(basic), basicNote,
      bank: account ? `${text(bank.bankName, 60) || 'Bank'} · XXXX${account.slice(-4)}` : '', nomineeName: text(source.NOMINEENAME || source.NOMINEE, 100),
      family: familyOf(office), previousId: displayEmployeeId(text(office['Rejoin - oldEmployeeCode'], 40))};
  });
}
/** The family members of the joining form, offered as nominees. */
function familyOf(office) {
  const out = [];
  for (let i = 1; i <= 6; i++) {
    const name = text(office[`Family Member Name ${i}`], 100);
    if (name) out.push({name, relation: text(office[`Relationship ${i}`], 40), dob: joiningDateIso(office[`Family Date of Birth ${i}`] || office[`Date of Birth ${i}`] || '')});
  }
  return out;
}
/** Each person once (a number on two lines of one site is taken from its first line). */
const oncePerNumber = people => { const seen = new Set(); return people.filter(p => p.number && !seen.has(p.number) && seen.add(p.number)); };

export function createGratuity(pool, {today = indiaDay, closeMessages = closeTelegramMessages} = {}) {
  const closeLater = input => { void Promise.resolve().then(() => closeMessages(pool, input)).catch(error => console.error('Closing gratuity messages failed', error instanceof Error ? error.message : error)); };
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'gratuity',$3,$4)", [String(actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  };
  /** Queues a message on a savepoint (a message that cannot be queued never stops the save); never to the sender. */
  async function tell(db, kind, claim, to, by, remark = '', round = 0) {
    const people = [...new Set((to || []).map(x => String(x).toLowerCase()))].filter(x => x && x !== String(by).toLowerCase());
    if (!people.length) return '';
    const asks = WAITING.includes(kind), key = asks ? `${askKey(claim.id, kind)}${Date.now()}` : `gratuity:${claim.id}:${kind}:${Date.now()}`;
    await db.query('SAVEPOINT gratuity_notice');
    try {
      await queueTelegram(db, key, people, gratuityNotice(kind, claim, by, remark), 'mt', asks ? askMarkup(claim.id, kind, round) : openButton);
      await db.query('RELEASE SAVEPOINT gratuity_notice');
      return key;
    } catch { await db.query('ROLLBACK TO SAVEPOINT gratuity_notice').catch(() => {}); return ''; }
  }
  async function routeFor(db, siteId, siteName) {
    const found = await loanRoute(db, siteId);
    if (!flowReady(found.route)) {
      const missing = ['officeHr', 'rhr', 'directors'].filter(k => !found.route[k]?.length).map(k => ({officeHr: 'Office HR', rhr: 'RHR', directors: 'Director'})[k]);
      throw fail(`Set the approvers of ${found.site || siteName || 'this site'} in Approval Master › Loan first (${missing.join(', ')} missing): a gratuity claim goes the same route.`, 409);
    }
    return found.route;
  }
  const onePerson = async (db, scope, employeeId) => {
    const number = employeeNumber(employeeId);
    if (!number) throw fail('Enter a valid Employee ID.');
    const found = await peopleOf(db, scope, {number}, today());
    if (!found.length) throw fail(`Employee ID ${text(employeeId, 40)} is not in Employee Master, or is outside your sites.`, 404);
    if (found.length > 1) throw fail(`Employee ID ${text(employeeId, 40)} is on more than one line of Employee Master. Correct that first.`, 409);
    // Employee Separation (30 Dec 2026): the F&F needs the approved claim, and the Status is LEFT only after the F&F. So an
    // approved separation counts as left here.
    if (!found[0].left && await separationApproved(db, number)) found[0].left = true;
    return found[0];
  };
  const nominationOf = async (db, number) => (await db.query(`SELECT nominees,witness1,witness2,coalesce(to_char(nominated_on,'YYYY-MM-DD'),'') AS "nominatedOn",saved_by AS "savedBy",saved_at AS "savedAt",version
    FROM hr_gratuity_nominations WHERE employee_number=$1`, [number])).rows[0] || null;
  const lockClaim = async (db, id) => {
    const claim = (await db.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c WHERE c.id::text=$1 FOR UPDATE OF c`, [text(id, 40)])).rows[0];
    if (!claim) throw fail('No such gratuity claim.', 404);
    return {...claim, no: claimNo(claim.claimNo, iso(claim.addedAt))};
  };
  const inScope = (scope, claim) => scope === null || scope.map(String).includes(String(claim.siteId));

  /** Approve or reject at the claim's step: only a login listed at that step, never the one who raised it. */
  async function decide(profile, input) {
    const approve = text(input?.action) === 'approve', remark = text(input?.remark, 500);
    if (!plain(remark)) throw fail('Remark: plain text only.');
    if (!approve && remark.length < 5) throw fail('Write why it is rejected (5 letters at least).');
    const actor = String(profile.actor || '').toLowerCase();
    let closing = null;
    const result = await transaction(async db => {
      const claim = await lockClaim(db, input?.id), step = claim.status;
      if (!WAITING.includes(step)) throw fail(`This claim is ${(STATUS_TEXT[step] || step).toLowerCase()}.`, 409);
      const route = claim.approval?.route || {};
      if (!(route[stepKey(step)] || []).includes(actor)) throw fail(`It is waiting for ${LOAN_STEP_LABELS[step]}: ${(route[stepKey(step)] || []).join(', ') || 'nobody set'}. You are not listed at that step.`, 403);
      if (String(claim.approval?.raisedBy || claim.addedBy).toLowerCase() === actor) throw fail(`You raised this claim: another ${LOAN_STEP_LABELS[step]} approves it.`, 403);
      let next = approve ? nextStep(step) : 'REJECTED', amount = claim.amount, release = null;
      // Misconduct / Absconded: only the Director, at the last step, releases a part or all, with a reason.
      if (approve && claim.forfeited && step === 'DIRECTOR') {
        release = input?.release === undefined || input?.release === null || input?.release === '' ? 0 : Number(input.release);
        if (!(Number.isFinite(release) && release >= 0 && release <= claim.worked && paise(release))) throw fail(`Release: from ₹0 to the worked-out ${money(claim.worked)}.`);
        if (release > 0 && remark.length < 5) throw fail('Write why the forfeited gratuity is released (5 letters at least).');
        amount = round(release);
        if (!(amount > 0)) next = 'FORFEITED';
      } else if (input?.release !== undefined && input?.release !== null && input?.release !== '') throw fail('Only a Director, at the last step of a forfeited claim, releases an amount.', 403);
      const at = new Date().toISOString();
      const approval = {...claim.approval, trail: [...(claim.approval?.trail || []), {step, action: approve ? 'Approved' : 'Rejected', by: profile.actor, at, remark, ...(release === null ? {} : {release: amount})}]};
      await db.query('UPDATE hr_gratuity_claims SET status=$2,approval=$3,amount=$4 WHERE id=$1', [claim.id, next, JSON.stringify(approval), amount]);
      await audit(db, profile.actor, approve ? 'APPROVE' : 'REJECT', claim.id, {no: claim.no, employeeId: claim.employeeId, name: claim.name, step, next, amount, worked: claim.worked, remark, ...(release === null ? {} : {release: amount})});
      const shown = {...claim, amount};
      const earlier = [approval.raisedBy || claim.addedBy, ...approval.trail.filter(t => t.action === 'Approved').map(t => t.by)];
      if (WAITING.includes(next)) await tell(db, next, shown, route[stepKey(next)] || [], profile.actor, remark, approval.trail.length);
      else await tell(db, next, shown, [...earlier, ...(next === 'REJECTED' ? [] : route.officeHr || [])], profile.actor, remark);
      closing = {like: `${askKey(claim.id, step)}%`, note: `${approve ? '✅ Approved' : '❌ Rejected'} by ${profile.actor} (${LOAN_STEP_LABELS[step]}) · ${stamp()}${!approve && remark ? ` · ${remark}` : ''}${next === 'APPROVED' ? `. Final: ${money(amount)} to be paid.` : next === 'FORFEITED' ? '. Final: forfeited, nothing is paid.' : WAITING.includes(next) ? `. Sent to ${LOAN_STEP_LABELS[next]}.` : '.'}`};
      return {decided: true, status: next, statusText: STATUS_TEXT[next], amount, no: claim.no};
    });
    if (closing) closeLater(closing);
    return result;
  }

  /** A tap on CMLLHRBOT by a linked login: {text} to answer, {markup} when the tapped message only changes. */
  async function gratuityTap(actor, data) {
    const m = /^gr:([arRb]):([0-9a-f-]{36}):([ORD]):(\d{1,3})$/.exec(text(data, 100));
    if (!m || !actor) return {text: 'Unknown action.'};
    const [, kind, id, code, roundText] = m, step = CODE_STEP[code], round = Number(roundText);
    try {
      const claim = (await pool.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c WHERE c.id::text=$1`, [id])).rows[0];
      if (!claim) return {text: 'This gratuity claim is not in Caliber HR.', markup: openButton};
      const trail = claim.approval?.trail || [];
      if (claim.status !== step || trail.length !== round) {
        const last = trail.at(-1);
        return {text: `Already decided: ${last?.action || STATUS_TEXT[claim.status] || 'done'} by ${last?.by || '-'}. Open Gratuity for the claim of now.`.slice(0, 190), markup: openButton};
      }
      const what = `Gratuity ${money(claim.forfeited ? claim.worked : claim.amount)} of ${claim.name}`;
      if (kind === 'r') return {text: `Reject the ${what}? Tap "Yes, reject".`.slice(0, 190), markup: confirmMarkup(id, step, round)};
      if (kind === 'b') return {text: 'Not rejected.', markup: askMarkup(id, step, round)};
      const profile = {actor: text(actor, 100).toLowerCase(), name: actor, permissions: {hrDesktopAccess: []}};
      if (kind === 'a') {
        const r = await decide(profile, {id, action: 'approve'});
        return {text: (r.status === 'APPROVED' ? `${what} approved. Final: to be paid.` : r.status === 'FORFEITED' ? `Forfeiture of the gratuity of ${claim.name} confirmed: nothing is paid. To release an amount, open Gratuity.` : `${what} approved. Sent to ${LOAN_STEP_LABELS[r.status]}.`).slice(0, 190)};
      }
      await decide(profile, {id, action: 'reject', remark: 'Rejected on Telegram'});
      return {text: `${what} rejected.`.slice(0, 190)};
    } catch (error) {
      return {text: String(error?.status && error.message ? error.message : 'Could not be saved. Try again in Caliber HR.').slice(0, 190)};
    }
  }

  return {
    gratuityTap,
    /**
     * GET /api/gratuity → the claims (the login's sites, and those waiting for this login), the sites offered.
     * ?view=site&site=<id> → the people of a site with their gratuity position.
     * ?view=person&employee=<Employee ID> → one person: service, Basic, nomination, family, the claim on record.
     */
    async gratuity(profile, params) {
      const view = text(params?.get?.('view'), 20), day = today();
      const payroll = hasPayroll(profile);
      if (view === 'site') {
        access(profile);
        const scope = await siteIds(pool, profile), siteId = text(params.get('site'), 40);
        if (!/^[0-9a-f-]{36}$/i.test(siteId)) throw fail('Choose a site.');
        if (scope !== null && !scope.map(String).includes(siteId)) throw fail('Choose a site of your login.', 403);
        const people = oncePerNumber(await peopleOf(pool, scope, {siteId}, day));
        const numbers = people.map(p => p.number);
        const nominated = new Set(numbers.length ? (await pool.query('SELECT employee_number FROM hr_gratuity_nominations WHERE employee_number=ANY($1::text[])', [numbers])).rows.map(r => r.employee_number) : []);
        const claims = new Map(numbers.length ? (await pool.query(`SELECT DISTINCT ON (c.employee_number) c.employee_number AS number,c.claim_no AS "claimNo",c.added_at AS "addedAt",c.status,c.amount::float8 AS amount
          FROM hr_gratuity_claims c WHERE c.employee_number=ANY($1::text[]) AND c.status<>'CANCELLED' ORDER BY c.employee_number,c.added_at DESC`, [numbers])).rows.map(r => [r.number, r]) : []);
        return {today: day, limit: SITE_LIMIT, people: people.map(p => {
          const claim = claims.get(p.number), lastDay = p.left && p.leavingDate ? p.leavingDate : day;
          const w = p.joiningDate ? gratuityOf({joiningDate: p.joiningDate, lastDay, basic: p.basic}) : null;
          return {employeeId: p.employeeId, name: p.name, designation: p.designation, department: p.department, status: p.status, left: p.left, leavingDate: p.leavingDate,
            joiningDate: p.joiningDate, joiningWritten: p.joiningWritten, scheme: p.scheme, basic: p.basic, service: w?.text || '', years: w?.years || 0,
            position: w ? w.position : 'NO_DATE', eligibleFrom: w?.eligibleFrom || '', amount: w && w.position === 'ELIGIBLE' ? w.worked : 0, nominated: nominated.has(p.number),
            claim: claim ? {no: claimNo(claim.claimNo, iso(claim.addedAt)), status: claim.status, statusText: STATUS_TEXT[claim.status] || claim.status, amount: claim.amount} : null};
        })};
      }
      if (view === 'person') {
        access(profile);
        const scope = await siteIds(pool, profile);
        const {lineId, number, family, nomineeName, ...person} = await onePerson(pool, scope, params.get('employee'));
        const nomination = await nominationOf(pool, number);
        const claim = (await pool.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c WHERE c.employee_number=$1 AND c.status<>'CANCELLED' ORDER BY c.added_at DESC LIMIT 1`, [number])).rows[0];
        // Offered when no Form F is saved: the family members of the joining form, else the workbook's nominee.
        const offered = family.length ? family.map((f, i) => ({name: f.name, relation: f.relation, dob: f.dob, address: '', share: i === 0 ? 100 : 0}))
          : nomineeName ? [{name: nomineeName, relation: '', dob: '', address: '', share: 100}] : [];
        return {today: day, person, nomination, offered, claim: claim ? shape(claim, profile.actor, day) : null};
      }
      const scope = payroll ? await siteIds(pool, profile) : [];
      const {rows} = await pool.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c ORDER BY (c.status IN ('PAID','FORFEITED','REJECTED','CANCELLED')),c.added_at DESC LIMIT 5000`);
      const mine = rows.filter(c => inScope(scope, c) || canDecide(c, profile.actor));
      if (!payroll && !mine.length) access(profile);
      return {today: day, approverOnly: !payroll, lateDays: LATE_DAYS, sites: payroll ? await payrollSites(pool, scope) : [], claims: mine.map(c => shape(c, profile.actor, day))};
    },

    /** POST /api/gratuity {action: nomination | claim | send | approve | reject | paid | cancel, …}. */
    async gratuityAction(profile, input) {
      const action = text(input?.action, 20);
      if (action === 'approve' || action === 'reject') return decide(profile, input);
      access(profile);
      const scope = await siteIds(pool, profile), day = today();

      if (action === 'nomination') {
        const checked = checkNominees(input?.nominees);
        if (checked.error) throw fail(checked.error);
        const witness1 = text(input?.witness1, 100), witness2 = text(input?.witness2, 100), nominatedOn = text(input?.nominatedOn, 10) || day;
        if (!plain(witness1) || !plain(witness2)) throw fail('Witness: plain text only.');
        if (!isDay(nominatedOn) || nominatedOn > day) throw fail('Date of nomination: today or earlier.');
        return transaction(async db => {
          const person = await onePerson(db, scope, input?.employeeId);
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['gratuity-nomination:' + person.number]);
          const before = await nominationOf(db, person.number);
          if (before && Number(input?.version ?? before.version) !== before.version) throw fail('This nomination was changed meanwhile. Open it again.', 409);
          await db.query(`INSERT INTO hr_gratuity_nominations(employee_number,employee_id,name,site_id,site,nominees,witness1,witness2,nominated_on,saved_by)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10)
            ON CONFLICT(employee_number) DO UPDATE SET employee_id=excluded.employee_id,name=excluded.name,site_id=excluded.site_id,site=excluded.site,nominees=excluded.nominees,
              witness1=excluded.witness1,witness2=excluded.witness2,nominated_on=excluded.nominated_on,saved_by=excluded.saved_by,saved_at=now(),version=hr_gratuity_nominations.version+1`,
          [person.number, person.employeeId, person.name, person.siteId || null, person.site, JSON.stringify(checked.nominees), witness1, witness2, nominatedOn, profile.actor]);
          await audit(db, profile.actor, 'NOMINATION', null, {employeeId: person.employeeId, name: person.name, site: person.site, nominees: checked.nominees, witness1, witness2, nominatedOn, before: before?.nominees || null});
          return {saved: true, employeeId: person.employeeId, name: person.name, nominees: checked.nominees.length};
        });
      }

      if (action === 'claim') {
        const send = input?.send !== false;
        let sentKey = '';
        const result = await transaction(async db => {
          const person = await onePerson(db, scope, input?.employeeId);
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['gratuity-claim:' + person.number]);
          const nominated = !!(await nominationOf(db, person.number));
          const form = checkClaim(input, person, day, {nominated});
          if (send && !person.left) throw fail(`${person.name} is still ${person.status || 'working'} in Employee Master. The claim is sent once the Employee Separation is approved, or the Status is LEFT with the leaving date (it can be kept as a draft until then).`, 409);
          const open = (await db.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c WHERE c.employee_number=$1 AND c.status NOT IN ('REJECTED','CANCELLED') FOR UPDATE OF c`, [person.number])).rows[0];
          if (open && open.status !== 'DRAFT') throw fail(`${person.name} already has gratuity claim ${claimNo(open.claimNo, iso(open.addedAt))} (${(STATUS_TEXT[open.status] || open.status).toLowerCase()}).`, 409);
          const w = form.worked, forfeited = w.forfeit, toCheck = w.position === 'CHECK', at = new Date().toISOString();
          let status = 'DRAFT', approval = null;
          if (send) {
            const route = await routeFor(db, person.siteId, person.site);
            status = firstStep(route, profile.actor);
            approval = {route, raisedBy: profile.actor, trail: [{step: 'OFFICE_HR', action: status === 'RHR' ? 'Raised by Office HR' : 'Raised', by: profile.actor, at}]};
          }
          const id = open?.id || randomUUID();
          const values = [id, person.number, person.employeeId, person.name, person.siteId || null, person.site, person.department, person.designation, person.scheme,
            person.joiningDate, form.lastDay, form.reason, form.breakDays, form.basic, person.basic, person.basicNote, form.basicReason, w.years, w.text, w.worked, w.amount,
            toCheck, forfeited, form.payee, form.remarks, status, approval ? JSON.stringify(approval) : null, profile.actor, send ? at : null];
          if (open) await db.query(`UPDATE hr_gratuity_claims SET employee_number=$2,employee_id=$3,name=$4,site_id=$5,site=$6,department=$7,designation=$8,scheme=$9,joining_date=$10::date,
            last_day=$11::date,reason=$12,break_days=$13,basic=$14,basic_worked=$15,basic_note=$16,basic_reason=$17,years=$18,service=$19,worked=$20,amount=$21,to_check=$22,forfeited=$23,
            payee=$24,remarks=$25,status=$26,approval=$27,added_by=$28,sent_at=$29 WHERE id=$1`, values);
          else await db.query(`INSERT INTO hr_gratuity_claims(id,employee_number,employee_id,name,site_id,site,department,designation,scheme,joining_date,last_day,reason,break_days,basic,
            basic_worked,basic_note,basic_reason,years,service,worked,amount,to_check,forfeited,payee,remarks,status,approval,added_by,sent_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11::date,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)`, values);
          const saved = await lockClaim(db, id);
          await audit(db, profile.actor, open ? 'EDIT_DRAFT' : 'ADD', id, {no: saved.no, employeeId: person.employeeId, name: person.name, site: person.site, joiningDate: person.joiningDate,
            lastDay: form.lastDay, reason: form.reason, breakDays: form.breakDays, basic: form.basic, basicWorked: person.basic, basicReason: form.basicReason, service: w.text, years: w.years,
            worked: w.worked, amount: w.amount, toCheck, forfeited, payee: form.payee, status, ...(approval ? {route: approval.route} : {})});
          if (send) sentKey = await tell(db, status, saved, approval.route[stepKey(status)], profile.actor, '', approval.trail.length);
          return {saved: true, id, no: saved.no, employeeId: person.employeeId, name: person.name, status, statusText: STATUS_TEXT[status], amount: w.amount, worked: w.worked,
            toCheck, forfeited, ...(send ? {waitingFor: LOAN_STEP_LABELS[status], approvers: approval.route[stepKey(status)]} : {})};
        });
        void sentKey;
        return result;
      }

      if (action === 'send') {
        return transaction(async db => {
          const claim = await lockClaim(db, input?.id);
          if (!inScope(scope, claim)) throw fail('This claim is not in your sites.', 404);
          if (claim.status !== 'DRAFT') throw fail(`This claim is ${(STATUS_TEXT[claim.status] || claim.status).toLowerCase()}.`, 409);
          const person = await onePerson(db, scope, claim.employeeId);
          if (!person.left) throw fail(`${person.name} is still ${person.status || 'working'} in Employee Master. The claim is sent once the Employee Separation is approved, or the Status is LEFT with the leaving date.`, 409);
          if (person.joiningDate !== claim.joiningDate) throw fail('The date of joining in Employee Master changed since the draft was kept. Save the claim form again.', 409);
          const route = await routeFor(db, person.siteId, person.site), status = firstStep(route, profile.actor), at = new Date().toISOString();
          const approval = {route, raisedBy: profile.actor, trail: [{step: 'OFFICE_HR', action: status === 'RHR' ? 'Raised by Office HR' : 'Raised', by: profile.actor, at}]};
          await db.query('UPDATE hr_gratuity_claims SET status=$2,approval=$3,sent_at=$4,added_by=$5 WHERE id=$1', [claim.id, status, JSON.stringify(approval), at, profile.actor]);
          await audit(db, profile.actor, 'SEND', claim.id, {no: claim.no, employeeId: claim.employeeId, name: claim.name, status, route});
          await tell(db, status, claim, route[stepKey(status)], profile.actor, '', approval.trail.length);
          return {sent: true, no: claim.no, status, statusText: STATUS_TEXT[status], waitingFor: LOAN_STEP_LABELS[status], approvers: route[stepKey(status)]};
        });
      }

      if (action === 'paid') {
        const paidOn = text(input?.paidOn, 10), ref = text(input?.ref, 100);
        if (!isDay(paidOn) || paidOn > day) throw fail('Paid on: today or earlier.');
        if (ref.length < 2 || !plain(ref)) throw fail('Write the UTR, cheque or voucher number of the payment.');
        return transaction(async db => {
          const claim = await lockClaim(db, input?.id);
          if (!inScope(scope, claim)) throw fail('This claim is not in your sites.', 404);
          if (claim.status !== 'APPROVED') throw fail(`Only an approved claim is recorded as paid. This one is ${(STATUS_TEXT[claim.status] || claim.status).toLowerCase()}.`, 409);
          if (paidOn < claim.lastDay) throw fail('Paid on cannot be before the last working day.');
          await db.query(`UPDATE hr_gratuity_claims SET status='PAID',paid_at=now(),paid_on=$2::date,paid_ref=$3,paid_by=$4 WHERE id=$1`, [claim.id, paidOn, ref, profile.actor]);
          await audit(db, profile.actor, 'PAID', claim.id, {no: claim.no, employeeId: claim.employeeId, name: claim.name, amount: claim.amount, paidOn, ref});
          const trail = claim.approval?.trail || [];
          await tell(db, 'PAID', claim, [claim.approval?.raisedBy || claim.addedBy, ...trail.filter(t => t.action === 'Approved').map(t => t.by)], profile.actor, `${dmy(paidOn)} · ${ref}`);
          return {paid: true, no: claim.no, amount: claim.amount};
        });
      }

      if (action === 'cancel') {
        const reason = text(input?.reason, 500);
        if (reason.length < 5 || !plain(reason)) throw fail('Write why the claim is cancelled (5 letters at least).');
        const result = await transaction(async db => {
          const claim = await lockClaim(db, input?.id);
          if (!inScope(scope, claim)) throw fail('This claim is not in your sites.', 404);
          if (!['DRAFT', ...WAITING, 'REJECTED'].includes(claim.status)) throw fail(`A claim that is ${(STATUS_TEXT[claim.status] || claim.status).toLowerCase()} is not cancelled.`, 409);
          await db.query(`UPDATE hr_gratuity_claims SET status='CANCELLED',cancelled_by=$2,cancelled_at=now(),cancel_reason=$3 WHERE id=$1`, [claim.id, profile.actor, reason]);
          await audit(db, profile.actor, 'CANCEL', claim.id, {no: claim.no, employeeId: claim.employeeId, name: claim.name, was: claim.status, amount: claim.amount, reason});
          return {cancelled: true, id: claim.id, no: claim.no};
        });
        closeLater({like: `gratuity:${result.id}:ask:%`, note: `🚫 Cancelled by ${profile.actor} · ${stamp()}. Nothing to approve.`});
        return result;
      }
      throw fail('Unknown gratuity action.');
    },

    /** Hourly: a claim sent more than 20 days ago and not paid is told once to the RHR of its route. */
    async gratuityReminders() {
      const day = today();
      const {rows} = await pool.query(`SELECT ${COLUMNS} FROM hr_gratuity_claims c WHERE c.status IN ('OFFICE_HR','RHR','DIRECTOR','APPROVED') AND c.reminded_at IS NULL
        AND c.sent_at IS NOT NULL AND c.sent_at < now() - interval '${LATE_DAYS} days' ORDER BY c.sent_at LIMIT 50`);
      for (const row of rows) {
        await transaction(async db => {
          const done = await db.query('UPDATE hr_gratuity_claims SET reminded_at=now() WHERE id=$1 AND reminded_at IS NULL RETURNING id', [row.id]);
          if (!done.rows.length) return;
          const claim = {...row, no: claimNo(row.claimNo, iso(row.addedAt))};
          await tell(db, 'LATE', claim, row.approval?.route?.rhr || [], 'system', `${STATUS_TEXT[row.status]} since ${dmy(iso(row.sentAt).slice(0, 10))}`);
        }).catch(error => console.error('Gratuity reminder failed', error instanceof Error ? error.message : error));
      }
      return {told: rows.length, day};
    },
  };
}

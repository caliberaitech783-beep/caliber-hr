// Payroll Management › Salary Increment (owner, 9 December 2026, with his screen: "Increments for every Salary Type and
// Site / Project, with arrears, PF / ESI and the Office HR → RHR → Director approval", "An increment changes the salary
// in payroll only after Director approval", then "create it and make it live").
//
// One request (INC/26-27/000001) holds one line per employee of one site and salary type. The server works out every
// figure; what the browser sends for them is never trusted.
//
//  - Non-HPC and Site Staff: the monthly gross of Employee Master (as Employee Master shows it). Increment by % of gross,
//    a fixed amount a month, or the new gross.
//  - HPC: BASIC a day from Other Masters › Salary Head Master (the site's set with the person's own entry over it).
//    Increment by % of BASIC, an amount a day, or the new BASIC a day.
//  - Salary effective date: the revised salary is paid from the payroll of that month (the whole month).
//  - Arrear from: the difference from that date up to the end of the month before the effective month, by calendar days
//    (HPC: 26 days a month), paid once in the arrear pay month (not before the effective month). HR may type the arrear of
//    a line instead. PF (12%) and ESI (0.75%, gross up to ₹21,000) on the arrear are shown as estimates.
//  - Route: Office HR (any login with Payroll Management) saves → RHR (SALARY_HOLD_RHR) → Director (SALARY_HOLD_DIRECTORS),
//    line by line; nobody passes a request at a step they raised. The CALIBER HR bot tells the next step.
//  - Director approval applies it: HPC → an Employee Salary entry in Salary Head Master (BASIC from the effective date);
//    Non-HPC / Site Staff → the Employee Master line's monthly gross (and the joining record's, and the HR Pulse salary
//    structure revised by the same ratio) once the effective date has come; a timer applies the later ones.
//  - Arrears reach HR Pulse's Payroll Processing as "Increment arrear" in the arrear pay month (`readIncrementArrear`),
//    and Pulse-II reads them at GET /api/integrations/mis/increment-arrears?month=.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines, employeeSourceFields} from './employee-master-register.mjs';
import {isSiteStaffScheme} from './salary-classification.mjs';
import {loadActiveEntries, headsFor, personSkill} from './salary-heads.mjs';
import {queueTelegram} from './telegram.mjs';
import {SALARY_HOLD_RHR, SALARY_HOLD_DIRECTORS, salaryHoldRole} from './salary-hold.mjs';
import {keyMatches} from './attendance.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = (value, max = 500) => value === null || value === undefined ? '' : String(value).trim().slice(0, max);
const round = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const isMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
export const rupees = n => '₹' + Number(n || 0).toLocaleString('en-IN', {maximumFractionDigits: 2});
const addMonth = (ym, k) => {
  let [y, m] = ym.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
};
const monthDays = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

export const SALARY_TYPES = Object.freeze({HPC: 'HPC (Daily rate)', NON: 'Non-HPC (Fixed monthly salary)', SITE_STAFF: 'Site Staff (Non-HPC, PH not paid)'});
export const INCREMENT_TYPES = Object.freeze({
  percent: '% of Gross / BASIC', amount: 'Fixed amount (₹ a month, or ₹ a day for HPC)', newValue: 'New gross a month (or new BASIC a day for HPC)'});
export const STATUS = Object.freeze({DRAFT: 'Draft', RHR: 'Waiting for RHR', DIRECTOR: 'Waiting for Director', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled'});
export const HPC_DAYS = 26, PF_RATE = 0.12, ESI_RATE = 0.0075, ESI_LIMIT = 21000;
export const BACK_MONTHS = 24, AHEAD_DAYS = 366, LINES_MAX = 2000;
export const INCREMENT_URL = 'https://hrpulse.cmll.in/?payrollMenu=Salary%20Increment#Payroll%20Management';

/* ---------- the rules (pure) ---------- */

/** 'Director', 'RHR' or 'Office HR' for a login with Payroll Management. */
export const incrementRole = actor => salaryHoldRole(actor) || 'Office HR';

/** The salary type of an Employee Master line: HPC, NON or SITE_STAFF; '' when not set. */
export function salaryTypeOf(data = {}) {
  const office = data.officeData || {};
  const {scheme} = personSkill(data, office);
  if (scheme === 'HPC') return 'HPC';
  if (scheme === 'FIX') return isSiteStaffScheme(data.salaryScheme || office['Salary Type'] || '') ? 'SITE_STAFF' : 'NON';
  return '';
}

/** The new amount from the old one: % (two decimals of %), an amount added, or the new value typed. */
export function newAmount(old, incType, value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return NaN;
  if (incType === 'percent') return round(old * (1 + v / 100));
  if (incType === 'amount') return round(old + v);
  if (incType === 'newValue') return round(v);
  return NaN;
}

/** The checked form shared by every line, or an error naming the first thing to correct. */
export function checkForm(input, today) {
  const salaryType = text(input?.salaryType, 20), incType = text(input?.incType, 20), value = Number(input?.value);
  const effectiveDate = text(input?.effectiveDate, 10), arrearFrom = text(input?.arrearFrom, 10), remark = text(input?.remark, 500);
  if (!SALARY_TYPES[salaryType]) throw fail('Choose the Salary Type.');
  if (!INCREMENT_TYPES[incType]) throw fail('Choose the increment type.');
  if (!Number.isFinite(value) || value <= 0) throw fail('Enter the increment: more than 0.');
  if (incType === 'percent' && value > 100) throw fail('An increment of more than 100% is not taken: check the figure.');
  if (!isDate(effectiveDate)) throw fail('Choose the salary effective date.');
  const back = addMonth(today.slice(0, 7), -BACK_MONTHS) + '-01';
  const ahead = new Date(Date.parse(today + 'T00:00:00Z') + AHEAD_DAYS * 864e5).toISOString().slice(0, 10);
  if (effectiveDate < back || effectiveDate > ahead) throw fail(`The effective date must be from ${back} to ${ahead}.`);
  const effectiveMonth = effectiveDate.slice(0, 7);
  if (arrearFrom) {
    if (!isDate(arrearFrom)) throw fail('Arrear from: choose a date, or leave it blank for no arrears.');
    if (arrearFrom >= effectiveMonth + '-01') throw fail('Arrear from must be before the month of the effective date (the effective month itself is paid at the new salary).');
    if (arrearFrom < addMonth(effectiveMonth, -BACK_MONTHS) + '-01') throw fail(`Arrears go back at most ${BACK_MONTHS} months.`);
  }
  const arrearMonth = arrearFrom ? text(input?.arrearMonth, 7) || effectiveMonth : '';
  if (arrearFrom && (!isMonth(arrearMonth) || arrearMonth < effectiveMonth)) throw fail('Arrear pay month: the effective month or later.');
  if (remark.includes('\0')) throw fail('Remark: plain text only.');
  return {salaryType, incType, value: round(value), effectiveDate, effectiveMonth, arrearFrom, arrearMonth, remark};
}

/** Months (fractions by calendar days) from arrearFrom to the end of the month before effectiveMonth. */
export function arrearMonths(arrearFrom, effectiveMonth) {
  if (!arrearFrom) return [];
  const out = [];
  for (let m = arrearFrom.slice(0, 7); m < effectiveMonth; m = addMonth(m, 1)) {
    const days = monthDays(m), first = m === arrearFrom.slice(0, 7) ? Number(arrearFrom.slice(8, 10)) : 1;
    out.push({month: m, days: days - first + 1, of: days});
  }
  return out;
}

/** The arrear of one line: difference a month (or a day × 26) × the fraction of each month. */
export function arrearOf({unit, oldAmount, newAmount: next, arrearFrom, effectiveMonth}) {
  const diff = round(next - oldAmount), months = arrearMonths(arrearFrom, effectiveMonth);
  const perMonth = unit === 'day' ? round(diff * HPC_DAYS) : diff;
  const lines = months.map(m => ({...m, amount: round(perMonth * m.days / m.of)}));
  return {amount: round(lines.reduce((s, l) => s + l.amount, 0)), lines, perMonth};
}

/** PF and ESI on an arrear (estimates; payroll works the final figures). */
export function statutoryOn(arrear, newGrossMonth, oldGrossMonth) {
  const esiApplies = newGrossMonth > 0 && newGrossMonth <= ESI_LIMIT;
  return {pf: round(arrear * PF_RATE), esi: esiApplies ? Math.ceil(arrear * ESI_RATE) : 0,
    esiNote: oldGrossMonth <= ESI_LIMIT && newGrossMonth > ESI_LIMIT ? `Gross crosses ${rupees(ESI_LIMIT)}: ESI continues to the end of the contribution period (Apr–Sep / Oct–Mar), then stops.` : ''};
}

/** One employee's line from the form: old and new salary, arrear, PF / ESI, or a reason it cannot be taken. */
export function lineFor(person, form, {arrearTyped = null} = {}) {
  const unit = form.salaryType === 'HPC' ? 'day' : 'month';
  const base = {employeeNumber: person.number, employeeId: person.employeeId, name: person.name, siteId: person.siteId, site: person.site,
    designation: person.designation, skill: person.skill || '', scheme: person.salaryType, unit, oldAmount: person.current || 0};
  if (person.status === 'LEFT') return {...base, ok: false, reason: 'Has left'};
  if (person.salaryType !== form.salaryType) return {...base, ok: false, reason: `Salary type is ${person.salaryType ? SALARY_TYPES[person.salaryType] : 'not set'} in Employee Master`};
  if (!(person.current > 0)) return {...base, ok: false, reason: unit === 'day' ? 'No BASIC a day in Salary Head Master for this person on the effective date' : 'No monthly gross in Employee Master'};
  const next = newAmount(person.current, form.incType, form.value);
  if (!(next > person.current)) return {...base, ok: false, reason: `The new ${unit === 'day' ? 'BASIC' : 'gross'} (${rupees(next)}) is not more than the present ${rupees(person.current)}`};
  if (next > (unit === 'day' ? 100000 : 10000000)) return {...base, ok: false, reason: 'The new amount is too large: check the figure'};
  const arrear = arrearOf({unit, oldAmount: person.current, newAmount: next, arrearFrom: form.arrearFrom, effectiveMonth: form.effectiveMonth});
  let arrearAmount = arrear.amount, arrearTypedFlag = false;
  if (arrearTyped !== null && arrearTyped !== '' && form.arrearFrom) {
    const typed = Number(arrearTyped);
    if (!Number.isFinite(typed) || typed < 0 || typed > arrear.amount * 3 + 100000) return {...base, ok: false, reason: 'The typed arrear is not a usable amount'};
    arrearAmount = round(typed); arrearTypedFlag = arrearAmount !== arrear.amount;
  }
  const toMonth = n => unit === 'day' ? round(n * HPC_DAYS) : n;
  const st = statutoryOn(arrearAmount, toMonth(next), toMonth(person.current));
  return {...base, ok: true, newAmount: next, increase: round(next - person.current), increaseMonth: round(toMonth(next) - toMonth(person.current)),
    arrearAmount, arrearWorked: arrear.amount, arrearTyped: arrearTypedFlag, arrearLines: arrear.lines, pfArrear: round(arrearAmount * PF_RATE),
    esiArrear: st.esi, esiNote: st.esiNote};
}

/** Who acts next on a line: 'RHR', 'Director' or ''. */
const stepOf = status => status === 'RHR' ? 'RHR' : status === 'DIRECTOR' ? 'Director' : '';

/** A trail entry. */
const trailStep = (actor, role, action, remark = '') => ({by: actor, role, action, remark, at: new Date().toISOString()});

/** The financial year label of a date (2026-12-09 → 26-27) and the request number shown. */
export const financialYear = date => {
  const [y, m] = String(date).slice(0, 7).split('-').map(Number), start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
export const requestNo = (number, createdAt) => `INC/${financialYear(createdAt)}/${String(number).padStart(6, '0')}`;

/* ---------- Telegram (CALIBER HR bot) ---------- */
const openButton = {inline_keyboard: [[{text: 'Open Salary Increment', url: INCREMENT_URL}]]};
/** Who the request is about, with designations; a long list stops well inside Telegram's 4096 characters. */
function peopleLines(people = []) {
  const shown = people.slice(0, 30).map((p, i) => `${i + 1}. ${p.name}${p.designation ? ` · ${p.designation}` : ''}`);
  return shown.length ? ['', ...shown, ...(people.length > shown.length ? [`…and ${people.length - shown.length} more (see Salary Increment)`] : [])] : [];
}
export function noticeText(kind, request) {
  const head = {RHR: '📈 SALARY INCREMENT – RHR APPROVAL', DIRECTOR: '📈 SALARY INCREMENT – DIRECTOR APPROVAL', APPROVED: '🟢 SALARY INCREMENT APPROVED', REJECTED: '❌ SALARY INCREMENT REJECTED'}[kind];
  return [head, `${request.no} · ${request.site} · ${SALARY_TYPES[request.salaryType] || request.salaryType}`,
    `${request.count} employee${request.count === 1 ? '' : 's'} · increase ${rupees(request.increaseMonth)} a month${request.arrear ? ` · arrears ${rupees(request.arrear)}` : ''}`,
    `Effective ${request.effectiveDate.split('-').reverse().join('-')}`, `By ${request.by}${request.remark ? ' · ' + request.remark : ''}`, ...peopleLines(request.people), '',
    kind === 'APPROVED' ? 'The revised salary is in payroll from the effective month.' : kind === 'REJECTED' ? 'Open Salary Increment for the reason.' : 'Open Payroll Management › Salary Increment › Approval.'].join('\n');
}

/* ---------- database ---------- */

const COLUMNS = `i.id,i.request_id AS "requestId",i.request_no AS "requestNo",i.employee_number AS "employeeNumber",i.employee_id AS "employeeId",i.name,
  i.site_id AS "siteId",i.site,i.designation,i.skill,i.salary_type AS "salaryType",i.inc_type AS "incType",i.inc_value::float8 AS "incValue",i.unit,
  i.old_amount::float8 AS "oldAmount",i.new_amount::float8 AS "newAmount",to_char(i.effective_date,'YYYY-MM-DD') AS "effectiveDate",i.effective_month AS "effectiveMonth",
  coalesce(to_char(i.arrear_from,'YYYY-MM-DD'),'') AS "arrearFrom",coalesce(i.arrear_month,'') AS "arrearMonth",i.arrear_amount::float8 AS "arrearAmount",
  i.arrear_typed AS "arrearTyped",i.pf_arrear::float8 AS "pfArrear",i.esi_arrear::float8 AS "esiArrear",i.esi_note AS "esiNote",i.remark,i.status,i.trail,
  i.created_by AS "createdBy",i.created_at AS "createdAt",i.applied_at AS "appliedAt",i.applied,i.version,
  coalesce(i.paid_in,'') AS "paidIn",coalesce(i.paid_ref,'') AS "paidRef"`;
const shape = row => ({...row, no: requestNo(row.requestNo, row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt)),
  statusText: STATUS[row.status] || row.status, step: stepOf(row.status)});

export const PAID_IN = Object.freeze({HR: 'HR', MIS: 'MIS'});
export const PAID_IN_TEXT = Object.freeze({HR: 'HR Pulse payslip', MIS: 'Pulse-II salary sheet'});

/** HR Pulse payroll: the approved arrears of the employee number paid in the month, except those a Pulse-II salary sheet
 *  has taken (paid_in MIS); none before the table exists. {lock} locks the lines for finalize. */
export async function readIncrementArrear(db, code, month, {lock = false} = {}) {
  const number = employeeNumber(code), none = {amount: 0, lines: []};
  if (!number) return none;
  try {
    const {rows} = await db.query(`SELECT id,request_no AS "requestNo",created_at AS "createdAt",arrear_amount::float8 AS amount,coalesce(to_char(arrear_from,'YYYY-MM-DD'),'') AS "arrearFrom",effective_month AS "effectiveMonth"
      FROM hr_salary_increments WHERE employee_number=$1 AND status='APPROVED' AND arrear_month=$2 AND arrear_amount>0 AND paid_in IS DISTINCT FROM 'MIS'
      ORDER BY created_at${lock ? ' FOR UPDATE' : ''}`, [number, month]);
    const lines = rows.map(r => ({id: r.id, no: requestNo(r.requestNo, r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt)), amount: r.amount, from: r.arrearFrom, to: addMonth(r.effectiveMonth, -1)}));
    return {amount: round(lines.reduce((s, l) => s + l.amount, 0)), lines};
  } catch (error) {
    if (error?.code === '42P01') return none;
    throw error;
  }
}

/** Finalize: the arrears on the payslip are paid in HR Pulse; Pulse-II then no longer gets them. A line Pulse-II took
 *  meanwhile refuses the finalize (the payslip would pay it a second time). */
export async function recordPayrollArrear(db, arrears, ref) {
  const ids = (arrears?.lines || []).map(line => line.id);
  if (!ids.length) return;
  const {rows} = await db.query(`UPDATE hr_salary_increments SET paid_in='HR',paid_ref=$2,paid_at=now()
    WHERE id=ANY($1::uuid[]) AND status='APPROVED' AND (paid_in IS NULL OR (paid_in='HR' AND paid_ref=$2)) RETURNING id`, [ids, ref]);
  if (rows.length !== ids.length) throw fail('An increment arrear of this payslip was just taken by a Pulse-II salary sheet. Reload the payroll and finalize again.', 409);
}

function access(profile) {
  if (!(profile.permissions?.hrDesktopAccess || []).includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.', 403);
}

/** The people of a site (or one number) with their salary type and present salary on a date. */
async function peopleOf(db, scope, {siteId = '', number = ''}, date) {
  const {rows} = await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data,source FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND ($2='' OR site_id::text=$2) AND ($3='' OR hr_employee_number(data->>'employeeId')=$3)
    ORDER BY lower(name),id LIMIT 5000`, [scope, siteId, number]);
  const numbers = [...new Set(rows.map(r => employeeNumber(r.data?.employeeId)).filter(Boolean))];
  const hpc = rows.some(r => salaryTypeOf(r.data) === 'HPC');
  const entries = hpc && numbers.length ? await loadActiveEntries(db, {numbers, sites: [...new Set(rows.map(r => r.site_id))]}) : [];
  return rows.map(row => {
    const data = row.data || {}, number = employeeNumber(data.employeeId), salaryType = salaryTypeOf(data);
    const {skill} = personSkill(data, data.officeData || {});
    let current = 0;
    if (salaryType === 'HPC') current = headsFor(entries, {siteId: row.site_id, skill, number}, date)?.values?.BASIC || 0;
    else if (salaryType) current = Number(employeeSourceFields(data, {monthlyGrossSalary: data.officeData?.['Monthly Gross Salary']}).monthlyGrossSalary) || 0;
    return {lineId: row.id, source: row.source, number, employeeId: text(data.employeeId, 40), name: text(row.name, 200), siteId: row.site_id, site: text(row.site_name, 120),
      designation: text(data.designation, 120), department: text(data.department, 120), status: text(data.status, 20).toUpperCase(), salaryType, skill, current: round(current)};
  });
}

export function createSalaryIncrements(pool, {today = indiaDay, syncKey = process.env.MIS_SYNC_KEY} = {}) {
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'salaryIncrements',$3,$4)",
    [String(actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  };
  const tell = async (db, kind, lines, to) => {
    if (!lines.length || !to.length) return;
    const first = lines[0];
    const request = {no: first.no, site: first.site, salaryType: first.salaryType, count: lines.length, effectiveDate: first.effectiveDate,
      people: lines.map(l => ({name: l.name, designation: l.designation})),
      increaseMonth: round(lines.reduce((s, l) => s + (l.unit === 'day' ? (l.newAmount - l.oldAmount) * HPC_DAYS : l.newAmount - l.oldAmount), 0)),
      arrear: round(lines.reduce((s, l) => s + l.arrearAmount, 0)), by: first.lastBy || first.createdBy, remark: first.lastRemark || ''};
    // A savepoint, so a notice that cannot be queued never stops the approval.
    await db.query('SAVEPOINT increment_notice');
    try { await queueTelegram(db, `salary-increment:${first.requestId}:${kind}:${Date.now()}`, [...new Set(to)], noticeText(kind, request), 'mt', openButton); await db.query('RELEASE SAVEPOINT increment_notice'); }
    catch { await db.query('ROLLBACK TO SAVEPOINT increment_notice').catch(() => {}); }
  };

  /** Applies one approved line whose time has come; returns what was done. Inside a transaction, the line locked. */
  async function applyLine(db, line, actor) {
    const day = today();
    if (line.salaryType === 'HPC') {
      const own = (await db.query(`SELECT id,heads FROM hr_salary_head_entries WHERE scope='employee' AND employee_number=$1 AND effective_from=$2::date AND cancelled_at IS NULL FOR UPDATE`,
        [line.employeeNumber, line.effectiveDate])).rows[0];
      const heads = {...(own?.heads || {}), BASIC: String(line.newAmount)};
      if (own) await db.query("UPDATE hr_salary_head_entries SET cancelled_by=$2,cancelled_at=now(),cancel_reason=$3 WHERE id=$1", [own.id, actor, `Replaced by Salary Increment ${line.no}`]);
      const id = randomUUID();
      await db.query(`INSERT INTO hr_salary_head_entries(id,scope,site_id,site,category,employee_number,employee_id,name,scheme,effective_from,arrear_from,heads,remark,added_by)
        VALUES($1,'employee',$2,$3,$4,$5,$6,$7,'HPC',$8::date,$9::date,$10,$11,$12)`,
      [id, line.siteId, line.site, line.skill, line.employeeNumber, line.employeeId, line.name, line.effectiveDate, line.arrearFrom || null, JSON.stringify(heads),
        `Salary Increment ${line.no}`.slice(0, 500), actor]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'ADD_EMPLOYEE','salaryHeads',$2,$3)",
        [actor, id, JSON.stringify({employeeId: line.employeeId, name: line.name, site: line.site, effectiveFrom: line.effectiveDate, heads, from: `Salary Increment ${line.no}`})]);
      return {salaryHeadEntry: id, basic: line.newAmount};
    }
    if (line.effectiveDate > day) return null;
    const done = {};
    const register = (await db.query(`SELECT id,data FROM hr_employee_master_register WHERE site_id=$1 AND hr_employee_number(data->>'employeeId')=$2 FOR UPDATE`,
      [line.siteId, line.employeeNumber])).rows;
    if (register.length === 1) {
      const was = {monthlyGrossSalary: register[0].data?.monthlyGrossSalary ?? null, fixedSalary: register[0].data?.fixedSalary ?? null};
      await db.query('UPDATE hr_employee_master_register SET data=data||$2::jsonb,version=version+1 WHERE id=$1',
        [register[0].id, JSON.stringify({monthlyGrossSalary: String(line.newAmount), fixedSalary: String(Math.round(line.newAmount))})]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE','employeeMasterRegister',$2,$3)",
        [actor, register[0].id, JSON.stringify({source: `Salary Increment ${line.no}`, before: was, after: {monthlyGrossSalary: line.newAmount, fixedSalary: Math.round(line.newAmount)}})]);
      done.employeeMaster = register[0].id;
    }
    const joined = (await db.query(`SELECT id,data->'officeData'->>'Monthly Gross Salary' AS gross FROM hr_records WHERE kind='employees' AND status IN ('ACTIVE','APPROVED','INACTIVE')
      AND data->>'siteId'=$1 AND hr_employee_number(code)=$2 FOR UPDATE`, [String(line.siteId), line.employeeNumber])).rows;
    if (joined.length === 1) {
      await db.query(`UPDATE hr_records SET data=jsonb_set(data,'{officeData,Monthly Gross Salary}',to_jsonb($2::text),true),version=version+1,updated_at=now() WHERE id=$1`,
        [joined[0].id, String(Math.round(line.newAmount))]);
      done.joiningRecord = joined[0].id;
      // HR Pulse payroll: the salary structure revised by the same ratio from the effective month.
      const latest = (await db.query('SELECT month,amounts FROM hr_salary_structure WHERE employee_id=$1 ORDER BY month DESC LIMIT 1', [joined[0].id])).rows[0];
      if (latest && line.effectiveMonth > latest.month && line.oldAmount > 0) {
        const finalized = (await db.query('SELECT 1 FROM hr_payroll_period WHERE employee_id=$1 AND month>=$2 AND slip IS NOT NULL LIMIT 1', [joined[0].id, line.effectiveMonth])).rowCount;
        if (!finalized) {
          const ratio = line.newAmount / line.oldAmount;
          const amounts = Object.fromEntries(Object.entries(latest.amounts || {}).map(([k, v]) => [k, round(Number(v) * ratio)]));
          await db.query('INSERT INTO hr_salary_structure(employee_id,month,amounts,reason,actor) VALUES($1,$2,$3,$4,$5)',
            [joined[0].id, line.effectiveMonth, amounts, `Salary Increment ${line.no}`, actor]);
          await db.query("UPDATE hr_payroll_period SET inputs=inputs-'statutoryReviewed',version=version+1 WHERE employee_id=$1 AND month >= $2 AND slip IS NULL", [joined[0].id, line.effectiveMonth]);
          done.salaryStructure = line.effectiveMonth;
        } else done.salaryStructureNote = 'A payslip from the effective month is already finalized: revise the structure in Payroll Processing.';
      }
    }
    if (!done.employeeMaster && !done.joiningRecord) done.note = 'No single Employee Master line or joining record of this number at the site was found to change.';
    return done;
  }

  /** Every approved line whose effective date has come and that is not applied yet (timer, and after an approval). */
  async function applyDue(actor = 'Salary Increment') {
    let rows;
    try { rows = (await pool.query(`SELECT id FROM hr_salary_increments WHERE status='APPROVED' AND applied_at IS NULL AND effective_date<=$1::date ORDER BY created_at LIMIT 500`, [today()])).rows; }
    catch (error) { if (error?.code === '42P01') return {applied: 0}; throw error; }
    let applied = 0;
    for (const {id} of rows) {
      try {
        await transaction(async db => {
          const line = (await db.query(`SELECT ${COLUMNS} FROM hr_salary_increments i WHERE i.id=$1 AND i.status='APPROVED' AND i.applied_at IS NULL FOR UPDATE`, [id])).rows[0];
          if (!line) return;
          const done = await applyLine(db, shape(line), actor);
          if (!done) return;
          await db.query('UPDATE hr_salary_increments SET applied_at=now(),applied=$2,version=version+1 WHERE id=$1', [id, JSON.stringify(done)]);
          await audit(db, actor, 'APPLY', id, {employeeId: line.employeeId, name: line.name, ...done});
          applied++;
        });
      } catch (error) { console.error('Salary Increment could not be applied', id, error?.message); }
    }
    return {applied};
  }

  const listRows = async (db, scope, where = 'TRUE', params = []) => (await db.query(`SELECT ${COLUMNS} FROM hr_salary_increments i
    WHERE ($1::uuid[] IS NULL OR i.site_id=ANY($1)) AND ${where} ORDER BY i.created_at DESC,lower(i.name) LIMIT 5000`, [scope, ...params])).rows.map(shape);

  return {
    applyIncrements: applyDue,
    readIncrementArrear,
    /**
     * GET: ?view=people&site=&salaryType=&skill=&employee=&date=  the people and their present salary
     *      ?view=register (default) | approval | employee&employee= | history
     */
    async salaryIncrements(profile, params) {
      access(profile);
      const scope = await siteIds(pool, profile), role = incrementRole(profile.actor), view = text(params?.get?.('view'), 20) || 'register';
      try {
        if (view === 'people') {
          const site = text(params.get('site'), 60), number = employeeNumber(params.get('employee'));
          if (!site && !number) return {people: []};
          const date = isDate(text(params.get('date'), 10)) ? text(params.get('date'), 10) : today();
          let people = await peopleOf(pool, scope, {siteId: site, number}, date);
          const type = text(params.get('salaryType'), 20), skill = text(params.get('skill'), 2).toUpperCase();
          if (type) people = people.filter(p => p.salaryType === type);
          if (skill && skill !== 'ALL') people = people.filter(p => p.skill === skill);
          return {people: people.filter(p => p.status !== 'LEFT').slice(0, LINES_MAX), date};
        }
        if (view === 'employee') {
          const number = employeeNumber(params.get('employee'));
          if (!number) return {people: [], increments: []};
          const people = await peopleOf(pool, scope, {number}, today());
          return {people, increments: await listRows(pool, scope, 'i.employee_number=$2', [number])};
        }
        if (view === 'history') {
          // A request's own lines (SUBMIT, DRAFT) carry the request id; every other line carries the employee line's id.
          const {rows} = await pool.query(`SELECT a.actor,a.action,a.record_id AS "recordId",a.detail,a.created_at AS "at" FROM hr_audit a
            WHERE a.kind='salaryIncrements' AND EXISTS(SELECT 1 FROM hr_salary_increments i WHERE (i.id=a.record_id OR i.request_id=a.record_id)
              AND ($1::uuid[] IS NULL OR i.site_id=ANY($1)))
            ORDER BY a.created_at DESC LIMIT 1000`, [scope]);
          return {history: rows};
        }
        const status = text(params?.get?.('status'), 20);
        const rows = view === 'approval'
          ? await listRows(pool, scope, role === 'RHR' ? "i.status='RHR'" : role === 'Director' ? "i.status='DIRECTOR'" : "i.status IN ('RHR','DIRECTOR','DRAFT') AND i.created_by=$2", role === 'Office HR' ? [profile.actor] : [])
          : await listRows(pool, scope, status ? 'i.status=$2' : 'TRUE', status ? [status] : []);
        return {role, today: today(), increments: rows};
      } catch (error) {
        if (error?.code === '42P01') return {role, today: today(), increments: [], people: [], history: []};
        throw error;
      }
    },

    /** POST {action:'preview'|'save'|'submit'|'approve'|'reject'|'cancel', ...}. */
    async salaryIncrementAction(profile, input) {
      access(profile);
      const scope = await siteIds(pool, profile), role = incrementRole(profile.actor), action = text(input?.action, 20), actor = String(profile.actor || '');
      if (action === 'preview' || action === 'save') {
        const form = checkForm(input, today());
        const site = text(input?.site, 60), skill = text(input?.skill, 3).toUpperCase(), number = employeeNumber(input?.employee);
        if (!site && !number) throw fail('Enter an Employee ID, or choose the Site / Project.');
        let people = await peopleOf(pool, scope, {siteId: number ? '' : site, number}, form.effectiveDate);
        if (number && !people.length) throw fail(`Employee ID ${text(input.employee, 40)} is not in Employee Master, or is outside your sites.`, 404);
        if (number && people.length > 1) throw fail(`Employee ID ${text(input.employee, 40)} is on more than one line of Employee Master. Correct that first.`, 409);
        if (!number) people = people.filter(p => p.status !== 'LEFT' && p.salaryType === form.salaryType && (!skill || skill === 'ALL' || p.skill === skill));
        const typed = new Map(Object.entries(input?.arrears && typeof input.arrears === 'object' ? input.arrears : {}));
        const left = new Set(Array.isArray(input?.exclude) ? input.exclude.map(x => employeeNumber(x)) : []);
        const lines = people.map(p => ({...lineFor(p, form, {arrearTyped: typed.has(p.employeeId) ? typed.get(p.employeeId) : null}), excluded: left.has(p.number)}));
        const chosen = lines.filter(l => l.ok && !l.excluded);
        const totals = {employees: chosen.length, increaseMonth: round(chosen.reduce((s, l) => s + l.increaseMonth, 0)),
          arrear: round(chosen.reduce((s, l) => s + l.arrearAmount, 0)), pf: round(chosen.reduce((s, l) => s + l.pfArrear, 0)), esi: round(chosen.reduce((s, l) => s + l.esiArrear, 0))};
        if (action === 'preview') return {form, lines, totals};
        if (!chosen.length) throw fail('No employee can be given this increment: see the reason on each line.');
        if (chosen.length > LINES_MAX) throw fail(`At most ${LINES_MAX} employees in one request.`);
        const draft = input?.draft === true;
        return transaction(async db => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salary-increment-save']);
          // One open request per person and effective date: never two increments for the same date.
          const open = (await db.query(`SELECT employee_id AS "employeeId",name FROM hr_salary_increments WHERE status IN ('DRAFT','RHR','DIRECTOR','APPROVED')
            AND employee_number=ANY($1) AND effective_date=$2::date`, [chosen.map(l => l.employeeNumber), form.effectiveDate])).rows;
          if (open.length) throw fail(`Already has an increment from ${form.effectiveDate}: ${open.slice(0, 5).map(o => `${o.name} (${o.employeeId})`).join(', ')}${open.length > 5 ? ` and ${open.length - 5} more` : ''}. Cancel it first, or untick them.`, 409);
          const requestNo = Number((await db.query("SELECT nextval('hr_salary_increment_no') AS n")).rows[0].n);
          const requestId = randomUUID(), status = draft ? 'DRAFT' : 'RHR', trail = [trailStep(actor, role, draft ? 'Saved draft' : 'Submitted to RHR', form.remark)];
          for (const l of chosen) {
            await db.query(`INSERT INTO hr_salary_increments(id,request_id,request_no,employee_number,employee_id,name,site_id,site,designation,skill,salary_type,inc_type,inc_value,unit,
              old_amount,new_amount,effective_date,effective_month,arrear_from,arrear_month,arrear_amount,arrear_typed,arrear_lines,pf_arrear,esi_arrear,esi_note,remark,status,trail,created_by)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::date,$18,$19::date,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)`,
            [randomUUID(), requestId, requestNo, l.employeeNumber, l.employeeId, l.name, l.siteId, l.site, l.designation, l.skill, form.salaryType, form.incType, form.value, l.unit,
              l.oldAmount, l.newAmount, form.effectiveDate, form.effectiveMonth, form.arrearFrom || null, form.arrearMonth || null, l.arrearAmount, l.arrearTyped,
              JSON.stringify(l.arrearLines), l.pfArrear, l.esiArrear, l.esiNote, form.remark, status, JSON.stringify(trail), actor]);
          }
          await audit(db, actor, draft ? 'DRAFT' : 'SUBMIT', requestId, {request: requestNo, ...form, ...totals, employees: chosen.map(l => l.employeeId)});
          const saved = await listRows(db, null, 'i.request_id=$2', [requestId]);
          if (!draft) await tell(db, 'RHR', saved, SALARY_HOLD_RHR.filter(x => x !== actor.toLowerCase()));
          return {saved: true, requestId, no: saved[0]?.no, status, ...totals};
        });
      }

      const ids = Array.isArray(input?.ids) ? input.ids.map(x => text(x, 40)).filter(x => /^[0-9a-f-]{36}$/i.test(x)) : [];
      if (!ids.length) throw fail('Tick the employees first.');
      if (ids.length > LINES_MAX) throw fail(`At most ${LINES_MAX} lines at once.`);
      const remark = text(input?.remark, 500);
      return transaction(async db => {
        const rows = (await db.query(`SELECT ${COLUMNS} FROM hr_salary_increments i WHERE i.id=ANY($1::uuid[]) AND ($2::uuid[] IS NULL OR i.site_id=ANY($2)) FOR UPDATE`, [ids, scope])).rows.map(shape);
        if (rows.length !== ids.length) throw fail('Some lines are not in your sites, or no longer exist. Read the list again.', 409);
        const lower = actor.toLowerCase();
        let next, kind, word;
        if (action === 'submit') {
          if (rows.some(r => r.status !== 'DRAFT' || r.createdBy.toLowerCase() !== lower)) throw fail('Only your own drafts can be submitted.', 409);
          next = 'RHR'; kind = 'RHR'; word = 'Submitted to RHR';
        } else if (action === 'cancel') {
          if (remark.length < 5) throw fail('Write why it is cancelled (5 letters at least).');
          if (rows.some(r => !['DRAFT', 'RHR'].includes(r.status) || r.createdBy.toLowerCase() !== lower)) throw fail('You can cancel only your own drafts, or your requests still waiting for RHR.', 409);
          next = 'CANCELLED'; word = 'Cancelled';
        } else if (action === 'approve' || action === 'reject') {
          const step = role === 'RHR' ? 'RHR' : role === 'Director' ? 'DIRECTOR' : '';
          if (!step) throw fail('Only the RHR and the Directors approve salary increments.', 403);
          if (rows.some(r => r.status !== step)) throw fail(`These lines are not waiting for ${role}. Read the list again.`, 409);
          if (step === 'RHR' && rows.some(r => r.createdBy.toLowerCase() === lower)) throw fail('You raised this request: another RHR approves it.', 403);
          if (action === 'reject' && remark.length < 5) throw fail('Write why it is rejected (5 letters at least).');
          next = action === 'reject' ? 'REJECTED' : step === 'RHR' ? 'DIRECTOR' : 'APPROVED';
          kind = action === 'reject' ? 'REJECTED' : next === 'DIRECTOR' ? 'DIRECTOR' : 'APPROVED';
          word = action === 'reject' ? `Rejected by ${role}` : `Approved by ${role}`;
        } else throw fail('Unknown action.');
        for (const r of rows) {
          await db.query('UPDATE hr_salary_increments SET status=$2,trail=trail||$3::jsonb,version=version+1 WHERE id=$1', [r.id, next, JSON.stringify([trailStep(actor, role, word, remark)])]);
          await audit(db, actor, action.toUpperCase(), r.id, {request: r.no, employeeId: r.employeeId, name: r.name, from: r.status, to: next, remark});
        }
        const done = rows.map(r => ({...r, status: next, lastBy: actor, lastRemark: remark}));
        if (kind === 'RHR') await tell(db, 'RHR', done, SALARY_HOLD_RHR.filter(x => x !== lower));
        if (kind === 'DIRECTOR') await tell(db, 'DIRECTOR', done, [...SALARY_HOLD_DIRECTORS]);
        if (kind === 'APPROVED' || kind === 'REJECTED') await tell(db, kind, done, [...new Set([...rows.map(r => r.createdBy.toLowerCase()), ...SALARY_HOLD_RHR])].filter(x => x !== lower));
        // Approved: the salary changes now (HPC, and Non-HPC whose effective date has come); later ones by the timer.
        let applied = 0;
        if (next === 'APPROVED') for (const r of done) {
          const result = await applyLine(db, r, actor);
          if (!result) continue;
          await db.query('UPDATE hr_salary_increments SET applied_at=now(),applied=$2 WHERE id=$1', [r.id, JSON.stringify(result)]);
          await audit(db, actor, 'APPLY', r.id, {employeeId: r.employeeId, name: r.name, ...result});
          applied++;
        }
        return {ok: true, status: next, count: rows.length, applied};
      });
    },

    /**
     * Pulse-II takes the arrear lines its salary sheet pays (its own key), so each is paid once. calcNo: the sheet's place
     * (site, month, scheme), the same for every save of it. ids: the lines, as the feed gave them.
     * claim {ids}: all or none. A line not approved for the month, paid in an HR Pulse payslip, or taken by another sheet
     *   is refused and nothing is taken (`refused` names them); a line this sheet already holds is kept.
     * release {ids}: those lines of this sheet are free again. release {keep}: every line of this sheet but those is free
     *   again (after a save: people no longer on it; a deleted sheet: keep []).
     */
    async misIncrementArrearClaim(key, input = {}) {
      if (typeof syncKey !== 'string' || syncKey.length < 32) throw fail('The Pulse-II sync is not configured in HR', 503);
      if (!keyMatches(syncKey, key)) throw fail('Invalid Pulse-II sync key', 401);
      const month = text(input.month, 7), calcNo = text(input.calcNo, 40), action = text(input.action, 10);
      if (!isMonth(month)) throw fail('Give the month as YYYY-MM.');
      if (!calcNo) throw fail('Give the salary sheet reference.');
      if (!['claim', 'release'].includes(action)) throw fail('Unknown action.');
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const list = value => Array.isArray(value) ? [...new Set(value.map(v => text(v, 36).toLowerCase()))] : null;
      const ids = list(input.ids), keep = list(input.keep);
      for (const set of [ids, keep]) if (set && (set.length > 20000 || set.some(id => !uuid.test(id)))) throw fail('Give the arrear lines by their id.');
      if (action === 'claim' && !ids) throw fail('Give the arrear lines to take.');
      if (action === 'release' && !ids === !keep) throw fail('Give either the lines to free (ids) or the lines to keep (keep).');
      if (action === 'claim' && !ids.length) return {month, calcNo, taken: [], refused: []};
      if (action === 'release' && ids && !ids.length) return {month, calcNo, released: 0};
      return transaction(async db => {
        if (action === 'release') {
          const {rows} = await db.query(`UPDATE hr_salary_increments SET paid_in=NULL,paid_ref=NULL,paid_at=NULL
            WHERE paid_in='MIS' AND paid_ref=$1 AND arrear_month=$2 AND ($3::uuid[] IS NULL OR id=ANY($3)) AND ($4::uuid[] IS NULL OR NOT id=ANY($4)) RETURNING id`,
            [calcNo, month, ids, keep]);
          if (rows.length) await audit(db, 'pulse-ii', 'ARREAR_RELEASED', rows[0].id, {calcNo, month, lines: rows.length});
          return {month, calcNo, released: rows.length};
        }
        const {rows} = await db.query(`SELECT id,employee_number AS number,status,arrear_month AS "arrearMonth",arrear_amount::float8 AS amount,paid_in AS "paidIn",paid_ref AS "paidRef"
          FROM hr_salary_increments WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ids]);
        const found = new Map(rows.map(r => [r.id, r]));
        const why = id => {
          const r = found.get(id);
          if (!r || r.status !== 'APPROVED' || r.arrearMonth !== month || !(r.amount > 0)) return 'not an approved arrear of the month';
          if (r.paidIn === 'HR') return `paid in HR Pulse payslip ${r.paidRef}`;
          if (r.paidIn === 'MIS' && r.paidRef !== calcNo) return `taken by Pulse-II sheet ${r.paidRef}`;
          return '';
        };
        const refused = ids.map(id => ({id, number: found.get(id)?.number || '', reason: why(id)})).filter(r => r.reason);
        if (refused.length) return {month, calcNo, taken: [], refused};
        await db.query("UPDATE hr_salary_increments SET paid_in='MIS',paid_ref=$2,paid_at=coalesce(paid_at,now()) WHERE id=ANY($1::uuid[])", [ids, calcNo]);
        await audit(db, 'pulse-ii', 'ARREAR_CLAIMED', ids[0], {calcNo, month, lines: ids.length});
        return {month, calcNo, taken: ids, refused: []};
      });
    },

    /** Pulse-II: the approved arrears paid in a month, by employee number (its own key); not those an HR Pulse payslip paid. */
    async misIncrementArrears(key, {month} = {}) {
      if (typeof syncKey !== 'string' || syncKey.length < 32) throw fail('The Pulse-II sync is not configured in HR', 503);
      if (!keyMatches(syncKey, key)) throw fail('Invalid Pulse-II sync key', 401);
      if (!isMonth(text(month, 7))) throw fail('Give the month as YYYY-MM.');
      try {
        const {rows} = await pool.query(`SELECT id,employee_number AS number,employee_id AS "employeeId",name,site,salary_type AS "salaryType",request_no AS "requestNo",created_at AS "createdAt",
          arrear_amount::float8 AS amount,pf_arrear::float8 AS pf,esi_arrear::float8 AS esi,coalesce(to_char(arrear_from,'YYYY-MM-DD'),'') AS "arrearFrom",effective_month AS "effectiveMonth",
          old_amount::float8 AS "oldAmount",new_amount::float8 AS "newAmount",unit,coalesce(paid_ref,'') AS "calcNo" FROM hr_salary_increments
          WHERE status='APPROVED' AND arrear_month=$1 AND arrear_amount>0 AND paid_in IS DISTINCT FROM 'HR' ORDER BY employee_number`, [month]);
        return {month, generatedAt: new Date().toISOString(), arrears: rows.map(({requestNo: n, createdAt, ...r}) => ({...r, no: requestNo(n, createdAt instanceof Date ? createdAt.toISOString() : String(createdAt))}))};
      } catch (error) {
        if (error?.code === '42P01') return {month, generatedAt: new Date().toISOString(), arrears: []};
        throw error;
      }
    },
  };
}

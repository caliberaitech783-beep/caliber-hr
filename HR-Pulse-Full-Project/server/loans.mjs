// Loan and Advances (owner, 1 Dec 2026): "create a form for this ... if salary advance it can be deducted partially in
// 2 months; in loan case there should be foreclosure option, and ... he can change the emi for remaining months".
//
// Payroll Management › Loan and Advances keeps one line per Loan, Advance or Salary Advance of an employee of Employee
// Master (by Employee ID, inside the login's sites). No approval: every action is audited (owner's choice), except a skip
// of 1 or 2 months' deduction, which needs a Director's OTP (6 Dec 2026, `checkSkip`, actions skipOtp / skipVerify).
//
// - Loan / Advance: amount ÷ instalments (or the EMI HR types) from the first deduction month. Change EMI sets a new EMI
//   from a month after the last recovery; the pending balance runs at the new EMI, so the end month moves.
//   Foreclose takes the whole pending in one month: through salary (payroll takes it) or by cash / bank (recorded now).
// - Salary Advance: recovered in 1 month, or in 2 (HR types the first month's part, the rest is the next month), or
//   (owner, 1 Dec 2026, for the loan report's advances of 3 to 26 instalments) in N months at an EMI, like a loan.
// - Payroll Processing deducts each month's due (`dueForMonth`) as "Loan / advance recovery"; finalize records it here.
//   HR records recoveries made outside HR Pulse payroll (cash, bank, Pulse-II salary) by hand.
import {createHash,randomInt,randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';

/** CMLLHRBOT ('mt'); telegram.mjs is loaded only when a skip OTP is sent, so payroll does not load the bots. */
const sendOnMt = async (db, key, usernames, message) => (await import('./telegram.mjs')).queueTelegram(db, key, usernames, message, 'mt');

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const plain = (value, max) => !value.includes('\0') && value.length <= max;
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const isMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '2000-01' && value <= '2100-12';
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
export const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const addMonth = (ym, k) => {
  let [y, m] = ym.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
};
const money = n => '₹' + Number(n).toLocaleString('en-IN', {maximumFractionDigits: 2});

export const LOAN_TYPES = ['Loan', 'Advance', 'Salary Advance'];
/** A salary advance of 1 or 2 months is a part and the rest; any other line runs at its EMI. */
export const splitAdvance = loan => loan.type === 'Salary Advance' && Number(loan.instalments || 0) <= 2;
export const RECOVERY_MODES = ['Cash', 'Bank transfer', 'Salary outside HR Pulse'];
export const FORECLOSE_MODES = ['Salary deduction', 'Cash', 'Bank transfer'];
export const AMOUNT_MAX = 10_000_000, INSTALMENTS_MAX = 120, FIND_LIMIT = 20;
const paise = n => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const validAmount = (n, max = AMOUNT_MAX) => Number.isFinite(n) && n > 0 && n <= max && paise(n);

/* ---------- the rules (pure) ---------- */

/** EMI in force in a month: the latest plan line from that month or before (a later save of the same month wins). */
export function emiAt(loan, month) {
  let emi = 0;
  for (const p of planOf(loan)) if (p.from <= month) emi = Number(p.emi);
  return emi;
}
const planOf = loan => [...(loan.plan?.length ? loan.plan : [{from: loan.startMonth, emi: loan.emi}])]
  .map((p, i) => ({...p, i})).sort((a, b) => a.from.localeCompare(b.from) || a.i - b.i);
/** Months the Directors allowed by OTP to deduct nothing (loan skip, 6 Dec 2026). A removed skip deducts again. */
export const skippedMonths = loan => new Set((Array.isArray(loan.skips) ? loan.skips : []).filter(s => !s.removedAt).map(s => s.month));
/** The first month a salary advance of 1 or 2 months is recovered: its first deduction month, or the next month not skipped. */
function firstDueMonth(loan, skipped) {
  let month = loan.startMonth;
  for (let i = 0; i < 240 && skipped.has(month); i++) month = addMonth(month, 1);
  return month;
}
/** What the month should take before what was already recovered in it (Infinity = all that is pending). */
function target(loan, month) {
  if (loan.foreclosure && month >= loan.foreclosure.month) return Infinity;
  if (month < loan.startMonth) return 0;
  // A skipped month takes nothing; the pending runs on, so the end month moves out (a foreclosure is never skipped).
  const skipped = skippedMonths(loan);
  if (skipped.has(month)) return 0;
  if (splitAdvance(loan)) {
    const first = firstDueMonth(loan, skipped);
    return month < first ? 0 : month === first ? Number(loan.firstPart) : Infinity;
  }
  return emiAt(loan, month);
}
const live = recoveries => (recoveries || []).filter(r => !r.removedAt);
export const recoveredTotal = recoveries => round(live(recoveries).reduce((s, r) => s + Number(r.amount), 0));
const recoveredIn = (recoveries, month) => round(live(recoveries).filter(r => r.month === month).reduce((s, r) => s + Number(r.amount), 0));
const lastRecoveredMonth = recoveries => live(recoveries).reduce((m, r) => r.month > m ? r.month : m, '');

/** The amount payroll deducts in a month: the month's EMI (or part / foreclosure) less what the month already has, at most the pending. */
export function dueForMonth(loan, recoveries, month) {
  if (loan.cancelledAt) return 0;
  const pending = round(Number(loan.amount) - recoveredTotal(recoveries));
  if (pending <= 0) return 0;
  const want = target(loan, month);
  if (!(want > 0)) return 0;
  return round(Math.max(0, Math.min(want - recoveredIn(recoveries, month), pending)));
}

/**
 * The schedule shown on screen: the months recovered (as recorded), the months passed with nothing recovered, and from
 * then on the months still to come at the EMI in force until the pending is nil. `current` is this month (India).
 */
export function loanSchedule(loan, recoveries, current) {
  const recs = live(recoveries), amount = Number(loan.amount), recovered = recoveredTotal(recs), pending = round(Math.max(0, amount - recovered));
  const lines = [];
  const last = lastRecoveredMonth(recs);
  // Payroll of last month is often done this month, so last month is still "to come" until it is recovered.
  const from = [loan.startMonth, last ? addMonth(last, 1) : '', addMonth(current, -1)].reduce((a, b) => b > a ? b : a);
  const months = [...new Set(recs.map(r => r.month))].sort();
  for (const month of months) {
    const these = recs.filter(r => r.month === month);
    lines.push({month, amount: recoveredIn(recs, month), status: 'Recovered', sources: [...new Set(these.map(r => r.source))]});
  }
  const skipped = skippedMonths(loan), foreclosed = m => loan.foreclosure && m >= loan.foreclosure.month;
  for (let m = loan.startMonth; m < from && pending > 0; m = addMonth(m, 1)) if (!months.includes(m)) lines.push({month: m, amount: 0, status: skipped.has(m) && !foreclosed(m) ? 'Skipped' : 'Not recovered'});
  let balance = pending, m = from, guard = 0;
  while (balance > 0.005 && !loan.cancelledAt && guard++ < 1200) {
    const want = target(loan, m);
    if (want > 0) {
      const due = round(Math.min(want, balance));
      lines.push({month: m, amount: due, status: foreclosed(m) ? 'Foreclosure' : 'Due'});
      balance = round(balance - due);
    } else if (skipped.has(m) && m >= loan.startMonth && !foreclosed(m) && !months.includes(m)) lines.push({month: m, amount: 0, status: 'Skipped'});
    m = addMonth(m, 1);
  }
  lines.sort((a, b) => a.month.localeCompare(b.month));
  let left = amount;
  for (const line of lines) { left = round(left - line.amount); line.balance = Math.max(0, left); }
  const next = lines.find(l => l.status === 'Due' || l.status === 'Foreclosure') || null;
  const status = loan.cancelledAt ? 'Cancelled' : pending <= 0 ? (loan.foreclosure ? 'Foreclosed' : 'Closed') : recovered > 0 || loan.plan?.some(p => p.startedAt) ? 'Active' : 'Not started';
  const recoveredCount = months.length;
  return {lines, recovered, pending, next, status, endMonth: lines.length ? lines[lines.length - 1].month : loan.startMonth,
    recoveredCount, remainingCount: lines.filter(l => l.status === 'Due' || l.status === 'Foreclosure').length, emiNow: emiAt(loan, from)};
}

/** The checked new entry, or an error naming the first thing to correct. */
export function checkLoanForm(input, today, {imported = false} = {}) {
  const type = text(input?.type), purpose = text(input?.purpose), remarks = text(input?.remarks);
  const sanctionDate = text(input?.sanctionDate), issueDate = text(input?.issueDate), startMonth = text(input?.startMonth);
  const amount = Number(input?.amount);
  if (!LOAN_TYPES.includes(type)) throw fail('Choose Loan, Advance or Salary Advance.');
  if (!plain(purpose, 200)) throw fail('Purpose: at most 200 letters.');
  if (!plain(remarks, 500)) throw fail('Remarks: at most 500 letters.');
  if (!validAmount(amount)) throw fail(`Enter the amount in rupees (more than 0, at most ${money(AMOUNT_MAX)}, up to two decimals).`);
  if (!isDate(sanctionDate)) throw fail('Choose the sanction date.');
  if (!isDate(issueDate)) throw fail('Choose the issue (disbursement) date.');
  if (issueDate < sanctionDate) throw fail('The issue date cannot be before the sanction date.');
  const ahead = addMonth(today.slice(0, 7), 1);
  if (sanctionDate.slice(0, 7) > ahead || issueDate.slice(0, 7) > ahead) throw fail('The sanction and issue dates can be at most next month.');
  if (!isMonth(startMonth)) throw fail('Choose the first deduction month.');
  if (startMonth < issueDate.slice(0, 7)) throw fail('The first deduction cannot be before the month of issue.');
  // An imported old advance may have waited longer than 12 months for its first deduction.
  if (!imported && startMonth > addMonth(issueDate.slice(0, 7), 12)) throw fail('The first deduction must be within 12 months of the issue.');
  const manyMonths = type === 'Salary Advance' && (input?.months === 'N' || Number(input?.months) > 2);
  if (type === 'Salary Advance' && !manyMonths) {
    const months = Number(input?.months ?? 1);
    if (![1, 2].includes(months)) throw fail('A salary advance is recovered in 1 month, in 2 months, or in more months at an EMI.');
    const firstPart = months === 1 ? amount : Number(input?.firstPart);
    if (months === 2 && !(validAmount(firstPart) && firstPart < amount)) throw fail(`Enter the first month's part: more than 0 and less than ${money(amount)}.`);
    return {type, purpose, remarks, sanctionDate, issueDate, startMonth, amount, instalments: months, emi: firstPart, firstPart};
  }
  const instalments = Number(input?.instalments || (manyMonths && input?.months !== 'N' ? input.months : ''));
  if (!Number.isInteger(instalments) || instalments < 1 || instalments > INSTALMENTS_MAX) throw fail(`Enter the number of instalments (1 to ${INSTALMENTS_MAX}).`);
  const typed = input?.emi === '' || input?.emi === null || input?.emi === undefined ? 0 : Number(input.emi);
  if (typed && !validAmount(typed, amount)) throw fail(`The instalment (EMI) must be more than 0 and at most ${money(amount)}.`);
  const emi = typed || round(Math.ceil(amount / instalments * 100) / 100);
  return {type, purpose, remarks, sanctionDate, issueDate, startMonth, amount, instalments: Math.ceil(round(amount / emi * 100) / 100 - 1e-9), emi, firstPart: emi};
}

/* ---------- loan skip with the Directors' OTP (6 Dec 2026) ---------- */

// "loan relaxation (if any loan is going on and the user needs to not deduct the loan for coming month or 2 than it
// should be done after director's OTP)". HR asks to skip 1 or 2 months of a running loan / advance with a reason; the
// Directors get one OTP on CMLLHRBOT; the OTP entered by the same login applies the skip. Those months deduct nothing in
// HR Pulse payroll and in Pulse-II's loan dues; the pending runs on, so the end month moves out.
export const SKIP_MONTHS_MAX = 2, SKIP_AHEAD = 6, SKIP_OTP_MINUTES = 15, SKIP_OTP_TRIES = 5;
export const skipOtpHash = (id, otp) => createHash('sha256').update('loan-skip:' + id + ':' + otp).digest('hex');

/**
 * The months to skip, checked against the loan as it stands: 1 or 2 months, each one a month the schedule would deduct
 * (not recovered, not skipped, not a foreclosure, not passed: last month's payroll is still open this month), at most
 * SKIP_AHEAD months ahead. Returns the months sorted and the end month after the skip.
 */
export function checkSkip(loan, recoveries, input, current) {
  const months = [...new Set((Array.isArray(input) ? input : []).map(text))].sort();
  if (!months.length || months.length > SKIP_MONTHS_MAX) throw fail(`Choose 1 or ${SKIP_MONTHS_MAX} months to skip.`);
  if (months.some(m => !isMonth(m))) throw fail('Choose the months to skip.');
  if (loan.cancelledAt) throw fail('This loan / advance is cancelled.', 409);
  if (loan.foreclosure) throw fail('This loan is set to be foreclosed. A foreclosure is not skipped.', 409);
  const pending = round(Number(loan.amount) - recoveredTotal(recoveries));
  if (pending <= 0) throw fail('Nothing is pending on this loan / advance.', 409);
  const earliest = addMonth(current, -1), latest = addMonth(current, SKIP_AHEAD), last = lastRecoveredMonth(recoveries);
  let trial = loan;
  for (const month of months) {
    if (month < earliest || month > latest) throw fail(`A skip can be for ${earliest} to ${latest} only.`);
    if (last && month <= last) throw fail(`${month} is already recovered (or a later month is). Only months still to come can be skipped.`);
    if (skippedMonths(trial).has(month)) throw fail(`${month} is already skipped.`);
    const line = loanSchedule(trial, recoveries, current).lines.find(l => l.month === month);
    if (!line || line.status !== 'Due' || !(line.amount > 0)) throw fail(`Nothing is due in ${month}, so there is nothing to skip.`);
    trial = {...trial, skips: [...(trial.skips || []), {month}]};
  }
  return {months, pending, endBefore: loanSchedule(loan, recoveries, current).endMonth, endAfter: loanSchedule(trial, recoveries, current).endMonth};
}

const monthName = ym => new Date(`${ym}-01T00:00:00Z`).toLocaleString('en-IN', {month: 'short', year: 'numeric', timeZone: 'UTC'});
/** The CMLLHRBOT message to the Directors: one OTP for the skip of this loan. */
export function skipOtpMessage({loan, months, pending, endBefore, endAfter, reason, otp, requestedBy, minutes = SKIP_OTP_MINUTES}) {
  return ['🔐 OTP TO SKIP A LOAN DEDUCTION', '',
    `Employee: ${loan.employeeId} ${loan.name}${loan.site ? ` (${loan.site})` : ''}`,
    `${loan.type}: ${money(loan.amount)} · pending ${money(pending)}${splitAdvance(loan) ? '' : ` · EMI ${money(emiAt(loan, months[0]))}`}`,
    `Skip: ${months.map(monthName).join(', ')} (no deduction in ${months.length === 1 ? 'this month' : 'these months'})`,
    `Ends: ${monthName(endBefore)} → ${monthName(endAfter)}`,
    `Reason: ${reason}`, `Requested by: ${requestedBy}`, '',
    `OTP: ${otp} (valid ${minutes} min)`, `Tell this OTP to ${requestedBy} only if you approve this skip.`].join('\n');
}

/* ---------- database ---------- */

const loanColumns = `l.id,l.employee_id AS "employeeId",l.name,l.site,l.department,l.designation,l.loan_type AS type,l.purpose,
  to_char(l.sanction_date,'YYYY-MM-DD') AS "sanctionDate",to_char(l.issue_date,'YYYY-MM-DD') AS "issueDate",l.amount::float8 AS amount,
  l.start_month AS "startMonth",l.instalments,l.emi::float8 AS emi,l.first_part::float8 AS "firstPart",l.plan,l.foreclosure,l.skips,l.remarks,
  l.added_by AS "addedBy",l.added_at AS "addedAt",coalesce(l.cancelled_by,'') AS "cancelledBy",l.cancelled_at AS "cancelledAt",coalesce(l.cancel_reason,'') AS "cancelReason"`;
const recoveryColumns = `id,loan_id AS "loanId",month,amount::float8 AS amount,source,ref,note,added_by AS "addedBy",added_at AS "addedAt",
  coalesce(removed_by,'') AS "removedBy",removed_at AS "removedAt",coalesce(remove_reason,'') AS "removeReason"`;
const person = row => ({employeeId: text(row.data?.employeeId), name: text(row.name || row.data?.name), site: text(row.site_name), siteId: row.site_id || null,
  department: text(row.data?.department), designation: text(row.data?.designation), status: text(row.data?.status).toUpperCase()});

async function recoveriesOf(db, ids) {
  if (!ids.length) return new Map();
  const {rows} = await db.query(`SELECT ${recoveryColumns} FROM hr_loan_recoveries WHERE loan_id=ANY($1::uuid[]) ORDER BY month,added_at`, [ids]);
  const map = new Map(ids.map(id => [id, []]));
  for (const r of rows) map.get(r.loanId)?.push(r);
  return map;
}

/**
 * Payroll: the loans of the employee number and what each takes in the month. With lock, the loan lines are locked
 * (finalize), so an EMI change cannot slip in between the reading and the slip. Before the table exists, nothing.
 */
export async function readLoanRecovery(db, code, month, {lock = false} = {}) {
  const number = employeeNumber(code), none = {amount: 0, lines: []};
  if (!number) return none;
  try {
    const {rows} = await db.query(`SELECT ${loanColumns} FROM hr_loans l WHERE l.employee_number=$1 AND l.cancelled_at IS NULL
      ORDER BY l.issue_date,l.added_at${lock ? ' FOR UPDATE OF l' : ''}`, [number]);
    if (!rows.length) return none;
    const recs = await recoveriesOf(db, rows.map(r => r.id));
    const lines = rows.map(loan => ({id: loan.id, type: loan.type, purpose: loan.purpose, amount: dueForMonth(loan, recs.get(loan.id), month)}))
      .filter(l => l.amount > 0);
    return {amount: round(lines.reduce((s, l) => s + l.amount, 0)), lines};
  } catch (error) {
    if (error?.code === '42P01') return none;
    throw error;
  }
}
/** Finalize: the month's recoveries are written as 'Payroll' lines (one per loan and month). */
export async function recordPayrollRecovery(db, recovery, month, ref, actor) {
  for (const line of recovery?.lines || []) {
    await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,'Payroll',$5,'Payroll finalize',$6)`,
      [randomUUID(), line.id, month, line.amount, ref, actor]);
    await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'RECOVER','loans',$2,$3)", [actor, line.id, {month, amount: line.amount, source: 'Payroll', ref}]);
  }
}

function access(profile) {
  if (!(profile.permissions?.hrDesktopAccess || []).includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.', 403);
}

export function createLoans(pool, {today = indiaDay, notify = sendOnMt, otpCode = () => String(randomInt(100000, 1000000))} = {}) {
  const lookup = async (db, scope, number) => (await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2`, [scope, number])).rows;
  /** Runs fn on the loan, locked, inside a transaction, and writes the audit line fn returns. */
  async function change(profile, id, fn) {
    access(profile);
    const scope = await siteIds(pool, profile);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const loan = (await db.query(`SELECT ${loanColumns} FROM hr_loans l WHERE l.id=$1 AND ($2::uuid[] IS NULL OR l.site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
      if (!loan) throw fail('This loan / advance is not in your sites.', 404);
      if (loan.cancelledAt) throw fail('This loan / advance is cancelled.', 409);
      const recs = (await recoveriesOf(db, [id])).get(id);
      const {action, detail, result} = await fn(db, loan, recs);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'loans',$3,$4)",
        [profile.actor, action, id, {employeeId: loan.employeeId, name: loan.name, type: loan.type, ...detail}]);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
  }
  const reasonOf = (input, what) => {
    const reason = text(input?.reason);
    if (reason.length < 5 || !plain(reason, 500)) throw fail(`Write ${what} (5 to 500 letters).`);
    return reason;
  };
  /** The Directors' OTP entered: the skip is applied as asked, after checking the loan again. A wrong OTP counts a try. */
  async function verifySkip(profile, id, input) {
    access(profile);
    const requestId = text(input?.requestId), otp = text(input?.otp).replace(/\D/g, '');
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw fail('Request the OTP first.');
    const scope = await siteIds(pool, profile);
    const db = await pool.connect();
    let wrong;
    try {
      await db.query('BEGIN');
      const loan = (await db.query(`SELECT ${loanColumns} FROM hr_loans l WHERE l.id=$1 AND ($2::uuid[] IS NULL OR l.site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
      if (!loan) throw fail('This loan / advance is not in your sites.', 404);
      const req = (await db.query(`SELECT id,months,reason,otp_hash,expires_at,attempts,status,requested_by FROM hr_loan_skip_requests WHERE id=$1 AND loan_id=$2 FOR UPDATE`, [requestId, id])).rows[0];
      if (!req) throw fail('Request the OTP first.', 404);
      if (req.status === 'APPROVED') throw fail('This skip was already applied with this OTP.', 409);
      if (req.status === 'REPLACED') throw fail('A newer OTP was requested for this loan. Use the newest OTP.', 409);
      if (req.requested_by !== profile.actor) throw fail('Only the login that requested this OTP can enter it.', 403);
      if (new Date(req.expires_at) < new Date()) throw fail('OTP expired. Request a new OTP.', 410);
      if (req.attempts >= SKIP_OTP_TRIES) throw fail('Too many wrong attempts. Request a new OTP.', 429);
      if (otp.length !== 6 || skipOtpHash(requestId, otp) !== req.otp_hash) {
        await db.query('UPDATE hr_loan_skip_requests SET attempts=attempts+1 WHERE id=$1', [requestId]);
        wrong = SKIP_OTP_TRIES - req.attempts - 1;
      } else {
        const recs = (await recoveriesOf(db, [id])).get(id);
        // The loan may have changed since the OTP was asked (a recovery, a foreclosure): checked again.
        const skip = checkSkip(loan, recs, req.months, today().slice(0, 7));
        const at = new Date().toISOString();
        const skips = [...(Array.isArray(loan.skips) ? loan.skips : []), ...skip.months.map(month => ({month, reason: req.reason, requestId, by: req.requested_by, approvedBy: "Directors' OTP", at}))];
        await db.query('UPDATE hr_loans SET skips=$2 WHERE id=$1', [id, JSON.stringify(skips)]);
        await db.query(`UPDATE hr_loan_skip_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [requestId, profile.actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'SKIP_MONTHS','loans',$2,$3)",
          [profile.actor, id, {employeeId: loan.employeeId, name: loan.name, type: loan.type, requestId, months: skip.months, reason: req.reason, endBefore: skip.endBefore, endAfter: skip.endAfter, approvedBy: "Directors' OTP"}]);
        await db.query('COMMIT');
        return {skipped: true, months: skip.months, endMonth: skip.endAfter};
      }
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
    throw fail(wrong > 0 ? `Wrong OTP (${wrong} attempt${wrong === 1 ? '' : 's'} left).` : 'Wrong OTP. Too many wrong attempts: request a new OTP.');
  }
  const openFrom = (loan, recs) => {
    const last = lastRecoveredMonth(recs);
    return last && addMonth(last, 1) > loan.startMonth ? addMonth(last, 1) : loan.startMonth;
  };
  return {
    /** ?find=text: employees of Employee Master. Otherwise every loan with its recoveries and schedule (?cancelled=1 too). */
    async loans(profile, params) {
      access(profile);
      const scope = await siteIds(pool, profile);
      const find = text(params?.get?.('find')).slice(0, 100);
      if (find) {
        if (find.length < 2) return {employees: []};
        const number = employeeNumber(find);
        const {rows} = await pool.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
            AND (($2<>'' AND hr_employee_number(data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',name,data->>'employeeId')),lower($3))>0)
          ORDER BY (hr_employee_number(data->>'employeeId')=$2) DESC,lower(name),id LIMIT ${FIND_LIMIT}`, [scope, number, find]);
        return {employees: rows.map(row => ({...person(row), siteId: undefined}))};
      }
      const cancelled = params?.get?.('cancelled') === '1';
      const {rows} = await pool.query(`SELECT ${loanColumns} FROM hr_loans l WHERE ($1::uuid[] IS NULL OR l.site_id=ANY($1)) AND ($2 OR l.cancelled_at IS NULL)
        ORDER BY (l.cancelled_at IS NOT NULL),l.issue_date DESC,lower(l.name),l.added_at`, [scope, cancelled]);
      const recs = await recoveriesOf(pool, rows.map(r => r.id));
      const day = today(), current = day.slice(0, 7);
      // The skip OTP still open on each loan (asked, not entered, not expired), so the screen shows where to enter it.
      const asked = new Map();
      if (rows.length) for (const r of (await pool.query(`SELECT id,loan_id AS "loanId",months,reason,requested_by AS "requestedBy",requested_name AS "requestedName",
        expires_at AS "expiresAt" FROM hr_loan_skip_requests WHERE status='PENDING' AND expires_at>now() AND loan_id=ANY($1::uuid[])`, [rows.map(r => r.id)])).rows) asked.set(r.loanId, r);
      return {today: day, loans: rows.map(loan => ({...loan, skips: Array.isArray(loan.skips) ? loan.skips : [], skipRequest: asked.get(loan.id) || null,
        recoveries: recs.get(loan.id), schedule: loanSchedule(loan, recs.get(loan.id), current)}))};
    },
    async addLoan(profile, input) {
      access(profile);
      const scope = await siteIds(pool, profile);
      const number = employeeNumber(input?.employeeId);
      if (!number) throw fail('Enter a valid Employee ID.');
      const form = checkLoanForm(input, today());
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const found = await lookup(db, scope, number);
        if (!found.length) throw fail(`Employee ID ${text(input.employeeId)} is not in Employee Master, or is outside your sites.`, 404);
        if (found.length > 1) throw fail(`Employee ID ${text(input.employeeId)} is on more than one line of Employee Master. Correct that first.`, 409);
        const employee = person(found[0]);
        if (employee.status === 'LEFT') throw fail(`${employee.name} has left. A loan or advance is not given to a person who has left.`, 409);
        const id = randomUUID();
        const plan = [{from: form.startMonth, emi: form.emi, reason: 'Sanctioned', by: profile.actor, at: new Date().toISOString()}];
        await db.query(`INSERT INTO hr_loans(id,employee_number,employee_id,name,site_id,site,department,designation,loan_type,purpose,sanction_date,issue_date,
          amount,start_month,instalments,emi,first_part,plan,remarks,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [id, number, employee.employeeId, employee.name, employee.siteId, employee.site, employee.department, employee.designation, form.type, form.purpose,
          form.sanctionDate, form.issueDate, form.amount, form.startMonth, form.instalments, form.emi, form.firstPart, JSON.stringify(plan), form.remarks, profile.actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'ADD','loans',$2,$3)",
          [profile.actor, id, {employeeId: employee.employeeId, name: employee.name, site: employee.site, ...form}]);
        await db.query('COMMIT');
        return {added: true, id, employeeId: employee.employeeId, name: employee.name, type: form.type, amount: form.amount};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
    /** {action:'edit'|'emi'|'foreclose'|'undoForeclose'|'recover'|'removeRecovery'|'cancel', ...} on one loan. */
    async loanAction(profile, id, input) {
      const action = text(input?.action);
      if (action === 'start') return change(profile, id, async (db, loan, recs) => {
        if (recoveredTotal(recs) > 0 || loan.plan?.some(p => p.startedAt)) throw fail('EMI deductions have already started.', 409);
        if (loan.foreclosure) throw fail('Cancel the foreclosure before starting EMI deductions.', 409);
        const month = text(input?.month);
        if (!isMonth(month) || month < loan.issueDate.slice(0, 7)) throw fail('Choose a first deduction month on or after the issue month.');
        const at = new Date().toISOString();
        const plan = [{from: month, emi: Number(loan.emi), reason: 'EMI started', by: profile.actor, at, startedAt: at}];
        await db.query('UPDATE hr_loans SET start_month=$2,plan=$3 WHERE id=$1', [id, month, JSON.stringify(plan)]);
        return {action: 'START_EMI', detail: {previousMonth: loan.startMonth, month, previousPlan: loan.plan}, result: {started: true, month}};
      });
      if (action === 'emi') return change(profile, id, async (db, loan, recs) => {
        if (splitAdvance(loan)) throw fail('A salary advance of 1 or 2 months has no EMI: edit its months instead.');
        if (loan.foreclosure) throw fail('This loan is set to be foreclosed. Cancel the foreclosure first.', 409);
        const pending = round(loan.amount - recoveredTotal(recs));
        if (pending <= 0) throw fail('Nothing is pending on this loan.', 409);
        const from = text(input?.from), emi = Number(input?.emi), reason = reasonOf(input, 'why the EMI is changed');
        const earliest = openFrom(loan, recs);
        if (!isMonth(from) || from < earliest) throw fail(`The new EMI can start from ${earliest} or later (months already recovered stay as they are).`);
        if (!validAmount(emi, pending)) throw fail(`The new EMI must be more than 0 and at most the pending ${money(pending)}.`);
        const old = emiAt(loan, from);
        if (old === emi) throw fail(`The EMI from ${from} is already ${money(emi)}.`);
        const plan = [...(loan.plan || []), {from, emi, reason, by: profile.actor, at: new Date().toISOString()}];
        await db.query('UPDATE hr_loans SET plan=$2 WHERE id=$1', [id, JSON.stringify(plan)]);
        const months = Math.ceil(round(pending / emi * 100) / 100 - 1e-9);
        return {action: 'EMI_CHANGE', detail: {from, oldEmi: old, emi, pending, months, reason}, result: {changed: true, from, emi, months, endMonth: addMonth(from, months - 1)}};
      });
      if (action === 'foreclose') return change(profile, id, async (db, loan, recs) => {
        if (splitAdvance(loan)) throw fail('A salary advance of 1 or 2 months is not foreclosed: record the recovery instead.');
        if (loan.foreclosure) throw fail('This loan is already set to be foreclosed.', 409);
        const pending = round(loan.amount - recoveredTotal(recs));
        if (pending <= 0) throw fail('Nothing is pending on this loan.', 409);
        const month = text(input?.month), mode = text(input?.mode), ref = text(input?.ref);
        const last = lastRecoveredMonth(recs), floor = last ? addMonth(last, 1) : loan.issueDate.slice(0, 7);
        if (!isMonth(month) || month < floor) throw fail(`Choose the foreclosure month: ${floor} or later.`);
        if (!FORECLOSE_MODES.includes(mode)) throw fail('Choose how the loan is closed: salary deduction, cash or bank transfer.');
        if (mode !== 'Salary deduction' && (ref.length < 2 || !plain(ref, 100))) throw fail('Write the receipt number or UTR of the payment.');
        if (!plain(ref, 100)) throw fail('Receipt / remark: at most 100 letters.');
        const foreclosure = {month, mode, ref, amount: pending, by: profile.actor, at: new Date().toISOString()};
        if (mode !== 'Salary deduction') {
          foreclosure.recoveryId = randomUUID();
          await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,$5,$6,'Foreclosure',$7)`,
            [foreclosure.recoveryId, id, month, pending, mode, ref, profile.actor]);
        }
        await db.query('UPDATE hr_loans SET foreclosure=$2 WHERE id=$1', [id, JSON.stringify(foreclosure)]);
        return {action: 'FORECLOSE', detail: {month, mode, ref, amount: pending}, result: {foreclosed: true, month, mode, amount: pending}};
      });
      if (action === 'undoForeclose') return change(profile, id, async (db, loan, recs) => {
        if (!loan.foreclosure) throw fail('This loan is not set to be foreclosed.', 409);
        const reason = reasonOf(input, 'why the foreclosure is cancelled');
        const fc = loan.foreclosure;
        if (fc.mode === 'Salary deduction') {
          if (live(recs).some(r => r.source === 'Payroll' && r.month >= fc.month)) throw fail('Payroll has already deducted the foreclosure. It cannot be cancelled.', 409);
        } else if (fc.recoveryId) {
          await db.query('UPDATE hr_loan_recoveries SET removed_by=$2,removed_at=now(),remove_reason=$3 WHERE id=$1 AND removed_at IS NULL', [fc.recoveryId, profile.actor, reason]);
        }
        await db.query('UPDATE hr_loans SET foreclosure=NULL WHERE id=$1', [id]);
        return {action: 'UNDO_FORECLOSE', detail: {foreclosure: fc, reason}, result: {undone: true}};
      });
      if (action === 'recover') return change(profile, id, async (db, loan, recs) => {
        const pending = round(loan.amount - recoveredTotal(recs));
        const month = text(input?.month), amount = Number(input?.amount), mode = text(input?.mode), ref = text(input?.ref), note = text(input?.note);
        if (pending <= 0) throw fail('Nothing is pending on this loan / advance.', 409);
        if (!isMonth(month) || month < loan.issueDate.slice(0, 7) || month > addMonth(today().slice(0, 7), 1)) throw fail('Choose the month of the recovery (from the issue month up to next month).');
        if (!validAmount(amount, pending)) throw fail(`The amount must be more than 0 and at most the pending ${money(pending)}.`);
        if (!RECOVERY_MODES.includes(mode)) throw fail('Choose how it was recovered: cash, bank transfer or salary outside HR Pulse.');
        if (!plain(ref, 100) || !plain(note, 200)) throw fail('Receipt: at most 100 letters; note: at most 200.');
        const recoveryId = randomUUID();
        await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [recoveryId, id, month, amount, mode, ref, note, profile.actor]);
        return {action: 'RECOVER', detail: {month, amount, source: mode, ref, note}, result: {recorded: true, id: recoveryId, pending: round(pending - amount)}};
      });
      if (action === 'removeRecovery') return change(profile, id, async (db, loan, recs) => {
        const recovery = live(recs).find(r => r.id === text(input?.recoveryId));
        if (!recovery) throw fail('This recovery is not on the loan any more.', 404);
        if (recovery.source === 'Payroll') throw fail('A recovery made by payroll stays: the payslip is issued with it.', 409);
        if (recovery.source === 'Pulse-II salary') throw fail('A recovery made by the Pulse-II salary stays while that salary is approved; it is taken back when the salary is opened again in Pulse-II.', 409);
        if (loan.foreclosure?.recoveryId === recovery.id) throw fail('This is the foreclosure payment: cancel the foreclosure instead.', 409);
        const reason = reasonOf(input, 'why the recovery is removed');
        await db.query('UPDATE hr_loan_recoveries SET removed_by=$2,removed_at=now(),remove_reason=$3 WHERE id=$1', [recovery.id, profile.actor, reason]);
        return {action: 'REMOVE_RECOVERY', detail: {month: recovery.month, amount: recovery.amount, source: recovery.source, reason}, result: {removed: true}};
      });
      // Edit (owner, 1 Dec 2026: "add edit option for saved loan entries"). Purpose, remarks and the dates always; type,
      // amount, first month and instalments / EMI / split only while nothing is recovered and no foreclosure is set
      // (after that the money changes through Change EMI or Foreclose, so a payslip already issued still adds up).
      if (action === 'edit') return change(profile, id, async (db, loan, recs) => {
        const reason = reasonOf(input, 'why it is edited');
        const form = checkLoanForm(input, today());
        const locked = live(recs).length > 0 || !!loan.foreclosure;
        const money = form.type !== loan.type || form.amount !== loan.amount || form.startMonth !== loan.startMonth || form.emi !== loan.emi || form.firstPart !== loan.firstPart;
        if (locked && money) throw fail(live(recs).length
          ? 'Something is already recovered, so the type, amount, first month and instalments cannot be edited. Use Change EMI or Foreclose.'
          : 'A foreclosure is set: cancel it before editing the type, amount, first month or instalments.', 409);
        const first = live(recs).reduce((m, r) => !m || r.month < m ? r.month : m, '');
        if (first && form.issueDate.slice(0, 7) > first) throw fail(`The issue date cannot be after the first recovery (${first}).`);
        const before = {type: loan.type, purpose: loan.purpose, sanctionDate: loan.sanctionDate, issueDate: loan.issueDate, amount: loan.amount,
          startMonth: loan.startMonth, emi: loan.emi, firstPart: loan.firstPart, instalments: loan.instalments, remarks: loan.remarks};
        const after = {type: form.type, purpose: form.purpose, sanctionDate: form.sanctionDate, issueDate: form.issueDate, amount: form.amount,
          startMonth: form.startMonth, emi: form.emi, firstPart: form.firstPart, instalments: form.instalments, remarks: form.remarks};
        const changed = Object.keys(after).filter(k => after[k] !== before[k]);
        if (!changed.length) throw fail('Nothing was changed.');
        // A new amount or schedule starts the EMI plan again from the new first month (the old plan stays in the audit).
        const plan = money ? [{from: form.startMonth, emi: form.emi, reason: 'Edited: ' + reason, by: profile.actor, at: new Date().toISOString()}] : loan.plan;
        await db.query(`UPDATE hr_loans SET loan_type=$2,purpose=$3,sanction_date=$4::date,issue_date=$5::date,amount=$6,start_month=$7,instalments=$8,emi=$9,
          first_part=$10,plan=$11,remarks=$12 WHERE id=$1`, [id, form.type, form.purpose, form.sanctionDate, form.issueDate, form.amount, form.startMonth,
          form.instalments, form.emi, form.firstPart, JSON.stringify(plan), form.remarks]);
        return {action: 'EDIT', detail: {changed, before: Object.fromEntries(changed.map(k => [k, before[k]])), after: Object.fromEntries(changed.map(k => [k, after[k]])), reason},
          result: {edited: true, changed}};
      });
      // Loan skip (6 Dec 2026): 1 or 2 months deduct nothing, only with a Director's OTP. The OTP is asked here and sent to
      // the Directors on CMLLHRBOT; it works for 15 minutes, five tries, and only for the login that asked it.
      if (action === 'skipOtp') return change(profile, id, async (db, loan, recs) => {
        const reason = reasonOf(input, 'why the deduction is skipped');
        const skip = checkSkip(loan, recs, input?.months, today().slice(0, 7));
        const requestId = randomUUID(), otp = otpCode(), requestedBy = text(profile.name).slice(0, 80) || profile.actor;
        const expiresAt = new Date(Date.now() + SKIP_OTP_MINUTES * 60_000).toISOString();
        // One open request per loan: a new one replaces the earlier, whose OTP stops working.
        await db.query(`UPDATE hr_loan_skip_requests SET status='REPLACED',otp_hash=NULL WHERE loan_id=$1 AND status='PENDING'`, [id]);
        await db.query(`INSERT INTO hr_loan_skip_requests(id,loan_id,months,reason,otp_hash,expires_at,requested_by,requested_name)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [requestId, id, JSON.stringify(skip.months), reason, skipOtpHash(requestId, otp), expiresAt, profile.actor, requestedBy]);
        await notify(db, `loan-skip-otp:${requestId}`, SITE_STAFF_DIRECTORS.map(d => d.username), skipOtpMessage({loan, ...skip, reason, otp, requestedBy}));
        return {action: 'SKIP_OTP_REQUEST', detail: {requestId, months: skip.months, reason, endBefore: skip.endBefore, endAfter: skip.endAfter, directors: SITE_STAFF_DIRECTORS.map(d => d.name)},
          result: {requested: true, requestId, months: skip.months, endAfter: skip.endAfter, expiresAt, directors: SITE_STAFF_DIRECTORS.map(d => d.name)}};
      });
      if (action === 'skipVerify') return verifySkip(profile, id, input);
      if (action === 'undoSkip') return change(profile, id, async (db, loan, recs) => {
        const month = text(input?.month), reason = reasonOf(input, 'why the month is deducted again');
        const skips = Array.isArray(loan.skips) ? loan.skips : [];
        const skip = skips.find(s => s.month === month && !s.removedAt);
        if (!skip) throw fail(`${month} is not skipped on this loan.`, 404);
        const last = lastRecoveredMonth(recs), earliest = addMonth(today().slice(0, 7), -1);
        if (month < earliest || (last && month <= last)) throw fail(`${month} has passed: its payroll is done, so the skip stays.`, 409);
        const next = skips.map(s => s === skip ? {...s, removedAt: new Date().toISOString(), removedBy: profile.actor, removeReason: reason} : s);
        await db.query('UPDATE hr_loans SET skips=$2 WHERE id=$1', [id, JSON.stringify(next)]);
        return {action: 'UNDO_SKIP', detail: {month, reason}, result: {undone: true, month}};
      });
      if (action === 'cancel') return change(profile, id, async (db, loan, recs) => {
        if (live(recs).length) throw fail('Something is already recovered on it, so it cannot be cancelled. Foreclose it or record the recovery.', 409);
        const reason = reasonOf(input, 'why it is cancelled');
        await db.query('UPDATE hr_loans SET cancelled_by=$2,cancelled_at=now(),cancel_reason=$3 WHERE id=$1', [id, profile.actor, reason]);
        return {action: 'CANCEL', detail: {amount: loan.amount, reason}, result: {cancelled: true}};
      });
      throw fail('Unknown loan action.');
    },
  };
}

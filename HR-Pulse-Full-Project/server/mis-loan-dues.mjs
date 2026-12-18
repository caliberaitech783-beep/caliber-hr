// Loan and advance deductions in Pulse-II's Salary Processing (owner, 1 Dec 2026: "add loan deduction to Pulse-II salary
// processing"). Asked, the owner chose: Pulse-II fills its Salary advance / Loan advance boxes from HR Pulse (read only for
// a person with a loan here), the full due every month (no skipping there), and HR Pulse counts it recovered when the
// Director approves the salary (a held salary when it is released; reopening the approved sheet takes it back).
// Pulse-II's own key (MIS_SYNC_KEY, header X-MIS-Sync-Key).
//
//  GET  /api/integrations/mis/loan-dues?month=YYYY-MM   every active loan's due of the month, by employee number:
//       the same rule as HR Pulse payroll (dueForMonth). What Pulse-II itself recorded for that month is left out of the
//       reckoning, so the sheet reads the same before and after approval.
//  POST /api/integrations/mis/loan-recoveries           {action:'record'|'withdraw',run,calcNo,site,month,lines:[{number,loanId,amount}]}
//       record: one 'Pulse-II salary' recovery per loan and month (again is "already"), at most the pending (more is cut
//       and reported); withdraw: takes back what that salary run recorded (all its lines, or the lines named).
import {randomUUID} from 'node:crypto';
import {keyMatches} from './attendance.mjs';
import {employeeNumber} from './employee-number.mjs';
import {dueForMonth,recoveredTotal,round} from './loans.mjs';

export const PULSE_II_SOURCE = 'Pulse-II salary';
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const isMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') && value >= '2000-01';
const LOAN_COLUMNS = `l.id,l.employee_number AS number,l.employee_id AS "employeeId",l.name,l.loan_type AS type,l.purpose,l.amount::float8 AS amount,
  l.start_month AS "startMonth",l.instalments,l.emi::float8 AS emi,l.first_part::float8 AS "firstPart",l.plan,l.foreclosure,l.cancelled_at AS "cancelledAt",l.approval_status AS "approvalStatus"`;
const RECOVERY_COLUMNS = `id,loan_id AS "loanId",month,amount::float8 AS amount,source,ref,removed_at AS "removedAt"`;

/** The dues of a month from loans and their recoveries; Pulse-II's own lines of that month are left out of the reckoning. */
export function loanDues(loans, recoveries, month) {
  const byLoan = new Map();
  for (const r of recoveries) byLoan.set(r.loanId, [...(byLoan.get(r.loanId) || []), r]);
  const people = new Map();
  for (const loan of loans) {
    const recs = (byLoan.get(loan.id) || []).filter(r => !(r.source === PULSE_II_SOURCE && r.month === month));
    const amount = dueForMonth(loan, recs, month);
    if (!(amount > 0)) continue;
    const person = people.get(loan.number) || {number: loan.number, employeeId: loan.employeeId, name: loan.name, salaryAdvance: 0, loanAdvance: 0, lines: []};
    if (loan.type === 'Salary Advance') person.salaryAdvance = round(person.salaryAdvance + amount); else person.loanAdvance = round(person.loanAdvance + amount);
    person.lines.push({loanId: loan.id, type: loan.type, purpose: loan.purpose, amount, pending: round(loan.amount - recoveredTotal(recs))});
    people.set(loan.number, person);
  }
  return [...people.values()].sort((a, b) => Number(a.number) - Number(b.number));
}

export function createMisLoans(pool, {syncKey = process.env.MIS_SYNC_KEY} = {}) {
  const check = key => {
    if (typeof syncKey !== 'string' || syncKey.length < 32) fail('The Pulse-II sync is not configured in HR', 503);
    if (!keyMatches(syncKey, key)) fail('Invalid Pulse-II sync key', 401);
  };
  return {
    async misLoanDues(key, {month} = {}) {
      check(key);
      if (!isMonth(month)) fail('Give the month as YYYY-MM.');
      try {
        const loans = (await pool.query(`SELECT ${LOAN_COLUMNS} FROM hr_loans l WHERE l.cancelled_at IS NULL AND l.approval_status='APPROVED'`)).rows;
        const recoveries = loans.length ? (await pool.query(`SELECT ${RECOVERY_COLUMNS} FROM hr_loan_recoveries WHERE removed_at IS NULL AND loan_id=ANY($1::uuid[])`,
          [loans.map(l => l.id)])).rows : [];
        return {month, generatedAt: new Date().toISOString(), people: loanDues(loans, recoveries, month)};
      } catch (error) {
        if (error?.code === '42P01') return {month, generatedAt: new Date().toISOString(), people: []};
        throw error;
      }
    },
    async misLoanRecoveries(key, input) {
      check(key);
      const action = text(input?.action), run = text(input?.run, 80), calcNo = text(input?.calcNo, 40), site = text(input?.site, 120), month = text(input?.month, 7);
      const lines = Array.isArray(input?.lines) ? input.lines : [];
      if (!['record', 'withdraw'].includes(action)) fail('Action must be record or withdraw.');
      if (!run) fail('Name the salary run.');
      if (!isMonth(month)) fail('Give the month as YYYY-MM.');
      if (lines.length > 5000 || (action === 'record' && !lines.length)) fail('Send 1 to 5000 lines.');
      const db = await pool.connect();
      const result = {recorded: 0, already: 0, withdrawn: 0, capped: [], skipped: []};
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pulse-ii-loans:' + run]);
        if (action === 'withdraw') {
          const ids = lines.map(l => text(l?.loanId, 40)).filter(Boolean);
          const {rows} = await db.query(`UPDATE hr_loan_recoveries SET removed_by=$1,removed_at=now(),remove_reason=$2
            WHERE source=$3 AND month=$4 AND ref=$5 AND removed_at IS NULL AND ($6::uuid[] IS NULL OR loan_id=ANY($6::uuid[])) RETURNING loan_id,amount::float8 AS amount`,
          ['Pulse-II', `Salary ${calcNo || run} opened again in Pulse-II`, PULSE_II_SOURCE, month, run, ids.length ? ids : null]);
          for (const row of rows) await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES('Pulse-II','REMOVE_RECOVERY','loans',$1,$2)",
            [row.loan_id, {month, amount: row.amount, source: PULSE_II_SOURCE, run, calcNo, site, reason: 'Salary opened again in Pulse-II'}]);
          result.withdrawn = rows.length;
        } else {
          for (const line of lines) {
            const loanId = text(line?.loanId, 40), number = employeeNumber(line?.number), amount = round(Number(line?.amount));
            const skip = reason => result.skipped.push({loanId, number: text(line?.number, 20), reason});
            if (!/^[0-9a-f-]{36}$/i.test(loanId) || !number || !(amount > 0)) { skip('Not a loan line (loan id, employee number and amount are needed)'); continue; }
            const loan = (await db.query(`SELECT ${LOAN_COLUMNS} FROM hr_loans l WHERE l.id=$1 FOR UPDATE`, [loanId])).rows[0];
            if (!loan) { skip('No such loan in HR Pulse'); continue; }
            if (loan.number !== number) { skip(`The loan belongs to ${loan.employeeId}, not ${text(line.number, 20)}`); continue; }
            if (loan.cancelledAt) { skip('The loan was cancelled in HR Pulse'); continue; }
            if (loan.approvalStatus && loan.approvalStatus !== 'APPROVED') { skip('The loan is not approved yet in HR Pulse (Office HR → RHR → Director)'); continue; }
            const recs = (await db.query(`SELECT ${RECOVERY_COLUMNS} FROM hr_loan_recoveries WHERE loan_id=$1 AND removed_at IS NULL`, [loanId])).rows;
            if (recs.some(r => r.source === PULSE_II_SOURCE && r.month === month)) { result.already++; continue; }
            const pending = round(loan.amount - recoveredTotal(recs));
            if (pending <= 0) { skip('Nothing is pending on the loan'); continue; }
            const taken = Math.min(amount, pending);
            if (taken < amount) result.capped.push({loanId, number: loan.employeeId, deducted: amount, recorded: taken});
            await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,'Pulse-II')`,
              [randomUUID(), loanId, month, taken, PULSE_II_SOURCE, run, `Pulse-II salary ${calcNo || run}${site ? ', ' + site : ''}`]);
            await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES('Pulse-II','RECOVER','loans',$1,$2)",
              [loanId, {month, amount: taken, deducted: amount, source: PULSE_II_SOURCE, run, calcNo, site}]);
            result.recorded++;
          }
        }
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
  };
}

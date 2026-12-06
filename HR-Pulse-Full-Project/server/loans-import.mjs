// Loan and Advances › Import from Excel (owner, 1 Dec 2026: "add import from excel for old loan entries").
//
// Old loans, advances and salary advances (the HTML tracker's lines) come in with what was already recovered, so payroll
// carries on from the right balance. The browser reads the workbook; nothing it says about the employee is trusted.
//   - check: each line placed (Employee ID in Employee Master of the login's sites, CMPL = CMLL = leading zeros), read
//     with the same rules as New entry (checkLoanForm), and the opening recoveries it would get; or the reason it is held.
//   - apply: the chosen lines are placed again inside one transaction and saved with their opening recoveries
//     (source 'Opening (import)'), one audit IMPORT line each. Payroll then deducts from the next month as usual.
// The already-recovered amount is spread from the first deduction month at the EMI (a salary advance: its part, then the
// rest), and may not run past this month. A loan already saved (same person, type and issue date) is overwritten from the
// sheet, never added twice (owner, 4 Dec 2026; see overwritePlan); the same line twice in the file is held.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {employeeNumber,samePerson,typedIdProblem} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {odDate} from './od-import.mjs';
import {addMonth,checkLoanForm,loanSchedule,round,splitAdvance} from './loans.mjs';

export const LOAN_IMPORT_LIMIT = 500;
export const OPENING_SOURCE = 'Opening (import)';
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const fold = value => text(value).toLowerCase().replace(/[^a-z0-9]/g, '');
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A rupee amount as typed: 120000, "1,20,000", "₹1,20,000.50". NaN when it is not one; 0 when blank. */
export function rupeesOf(value) {
  const raw = text(value).replace(/₹|rs\.?|inr|,|\s/gi, '');
  if (!raw) return 0;
  return /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
}
/** A month as typed: 2026-12, 2026-12-01, Dec 2026, December-2026, 12-2026, 12/2026. '' when it is not one. */
export function monthOf(value) {
  const raw = text(value);
  if (!raw) return '';
  let match;
  if ((match = raw.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?(?:T.*)?$/))) return valid(match[1], match[2]);
  if ((match = raw.match(/^(\d{1,2})[-/.](\d{4})$/))) return valid(match[2], match[1]);
  if ((match = raw.match(/^([A-Za-z]{3,9})[-\s/,']+(\d{2}|\d{4})$/))) {
    const month = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase());
    return month < 0 ? '' : valid(match[2].length === 2 ? '20' + match[2] : match[2], month + 1);
  }
  const day = odDate(raw);
  return day ? day.slice(0, 7) : '';
}
const valid = (y, m) => Number(m) >= 1 && Number(m) <= 12 ? `${y}-${String(m).padStart(2, '0')}` : '';
/** Loan, Advance or Salary Advance as typed. '' when it is none of them. */
export function loanTypeOf(value) {
  const typed = fold(value);
  if (!typed || typed === 'loan') return 'Loan';
  if (typed === 'advance') return 'Advance';
  if (['salaryadvance', 'salaryadv', 'sa', 'advancesalary'].includes(typed)) return 'Salary Advance';
  return '';
}

/** The opening recoveries of an already-recovered amount: from the first month at the EMI (salary advance: part, rest). */
export function openingRecoveries(form, recovered) {
  const lines = [];
  let left = round(recovered), month = form.startMonth;
  while (left > 0.005 && lines.length < 240) {
    const want = splitAdvance(form) ? (month === form.startMonth ? form.firstPart : form.amount) : form.emi;
    const amount = round(Math.min(want, left));
    lines.push({month, amount});
    left = round(left - amount);
    month = addMonth(month, 1);
  }
  return lines;
}

/** "CMPLCMPL6665" (typed twice) is CMPL6665; the loan report's "NAME - CMPL3534" / "NAME ( CMPL532 )" is NAME. */
export const cleanId = value => text(value).replace(/^(CMPL|CMLL)\s*(CMPL|CMLL)/i, '$1');
export const cleanName = value => text(value).replace(/\s*[-(]\s*(CMPL|CMLL|KSR)\s*\d+\s*\)?\s*$/i, '').trim();
/** Two spellings of one name share a word of 3 letters or more ("OP VRUKSHANT GHONGE" / "VRUKSHANT GHONGE"). */
export const shareAWord = (a, b) => {
  const words = name => new Set(text(name).toUpperCase().split(/[^A-Z]+/).filter(word => word.length >= 3));
  const other = words(b);
  return [...words(a)].some(word => other.has(word));
};

/**
 * What one sheet line asks for, read as New entry reads it, or the reason it cannot be. Pure: no employee yet.
 * The loan report (line.months: the month-wise deduction grid, {"2026-05": 5000}) gives the recoveries month by month:
 * the months before this one are saved as recovered, its first month with a deduction is the first deduction month
 * (the sheet's start date is wrong on many lines), and a line with nothing deducted yet starts at its start date or the
 * month after the sanction, never before last month (whose salary is processed this month).
 */
export function readLoanLine(line, today) {
  const wanted = {employeeCode: cleanId(line.employeeId), employeeName: cleanName(line.employeeName)};
  const typeText = text(line.type), type = loanTypeOf(typeText);
  if (!wanted.employeeCode) return {wanted, reason: 'No Employee ID'};
  if (typedIdProblem(wanted.employeeCode) || !employeeNumber(wanted.employeeCode)) return {wanted, reason: `Employee ID ${wanted.employeeCode} is not a CMPL / CMLL number`};
  if (!type) return {wanted, reason: `Type "${typeText}" must be Loan, Advance or Salary Advance`};
  const amount = rupeesOf(line.amount), emi = round(rupeesOf(line.emi)), firstPart = rupeesOf(line.firstPart);
  for (const [name, value] of [['Amount', amount], ['Instalment / EMI', emi], ["Salary advance first month's part", firstPart], ['Already recovered', rupeesOf(line.recovered)]])
    if (Number.isNaN(value)) return {wanted, reason: `${name} is not an amount in rupees`};
  const sanctionDate = odDate(line.sanctionDate || line.issueDate), issueDate = odDate(line.issueDate || line.sanctionDate);
  if (!issueDate) return {wanted, reason: text(line.issueDate) || text(line.sanctionDate) ? 'Issue / sanction date is not a date' : 'No issue date'};
  const current = today.slice(0, 7), report = !!line.months && typeof line.months === 'object';
  const grid = report ? Object.entries(line.months).map(([month, value]) => [monthOf(month), round(rupeesOf(value))]).filter(([month, value]) => month && value > 0).sort() : [];
  const notes = [];
  // Recovered: the grid's months before this one (this month's salary is not processed yet), else the typed total.
  const gridDone = grid.filter(([month]) => month < current);
  if (grid.length > gridDone.length) notes.push(`Months from ${current} in the sheet are left to payroll`);
  const recovered = report ? round(gridDone.reduce((sum, [, value]) => sum + value, 0)) : rupeesOf(line.recovered);
  // Fully recovered lines are not imported as new loans (owner, 1 Dec 2026: only the lines with a balance); said first,
  // whatever else the old line has wrong. Less than ₹1 left is rounding. Such a line still overwrites a loan already saved
  // (owner, 4 Dec 2026), so it carries its form and recoveries with `full`.
  const fullReason = amount > 0 && recovered <= amount + 0.005 && amount - recovered < 1
    ? (amount - recovered > 0.005 ? `Fully recovered (${round(amount - recovered)} left from rounding)` : 'Fully recovered: nothing pending') : '';
  const held = reason => ({wanted, reason: fullReason || reason});
  const instalments = Number(text(line.instalments) || (type === 'Salary Advance' ? (firstPart && firstPart < amount ? 2 : 1) : 0));
  // First deduction month: the grid's first; as written; the old tracker's next due less the instalments deducted;
  // for a report line with nothing deducted, the month after the sanction but not before last month.
  const typedStart = monthOf(line.startMonth);
  let startMonth = grid[0]?.[0] || typedStart;
  if (!startMonth && text(line.startMonth)) return held(`First deduction month "${text(line.startMonth)}" is not a month`);
  if (!startMonth && monthOf(line.nextDue) && text(line.instalmentsRecovered) !== '' && Number.isInteger(Number(line.instalmentsRecovered)))
    startMonth = addMonth(monthOf(line.nextDue), -Number(line.instalmentsRecovered));
  // Last month's salary is processed in this month, so it is the earliest month still open for a first deduction.
  if (!startMonth && report) startMonth = [addMonth(sanctionDate.slice(0, 7), 1), addMonth(current, -1)].reduce((x, y) => y > x ? y : x);
  if (!startMonth) return held('No first deduction month');
  if (grid.length && typedStart && grid[0][0] !== typedStart) notes.push(`First deduction ${grid[0][0]} from the month columns (the sheet's start date says ${typedStart})`);
  const many = type === 'Salary Advance' && instalments > 2;
  const input = {type, purpose: text(line.purpose), remarks: text(line.remarks), sanctionDate, issueDate, startMonth, amount,
    ...(type === 'Salary Advance' && !many
      ? {months: firstPart && firstPart < amount ? 2 : instalments === 2 && emi && emi < amount ? 2 : 1, firstPart: firstPart && firstPart < amount ? firstPart : emi}
      : {...(many ? {months: 'N'} : {}), instalments, emi: emi || ''})};
  let form;
  try { form = checkLoanForm(input, today, {imported: true}); } catch (error) { return held(error.message); }
  if (recovered > form.amount + 0.005) return {wanted, form, recovered, reason: `Recovered ${round(recovered)}, ${round(recovered - form.amount)} more than the amount ${form.amount}: refund or adjust it by hand`};
  const full = form.amount - recovered < 1;
  const opening = report ? gridDone.map(([month, value]) => ({month, amount: value})) : openingRecoveries(form, recovered);
  if (!report && opening.length && opening.at(-1).month > current) return held(`At the EMI, the recovered amount runs to ${opening.at(-1).month}, after this month. Check the first deduction month or the EMI`);
  if (/^inactive$/i.test(text(line.sheetStatus))) notes.push('INACTIVE in the sheet');
  if (full) return {wanted, form, recovered: round(recovered), opening, notes, full: true,
    reason: fullReason || (form.amount - recovered > 0.005 ? `Fully recovered (${round(form.amount - recovered)} left from rounding)` : 'Fully recovered: nothing pending')};
  return {wanted, form, recovered: round(recovered), opening, notes};
}

const key = (number, form) => [number, form.type, form.amount, form.issueDate].join('|');

// Overwrite (owner, 4 Dec 2026, with LOAN REPORT WORK FILE TODAY FINAL: "update the loan and advance for all employees
// with this file don't do duplicate or multiple if it is present just overwrite it"). A loan already saved for the same
// person, type and issue date (the one of the same amount when there are two) is that sheet line: its amount, dates, EMI
// and the recoveries before this month become the sheet's. What payroll or Pulse-II's salary recovered stays (a payslip is
// issued with it) and the sheet's figure for that month is not added again; the opening and hand-recorded recoveries
// before this month are removed (kept, marked removed with the file). A fully recovered line closes the saved loan. A loan
// set to be foreclosed is held. Importing the same file again changes nothing ("Same as saved").
const FIXED_SOURCES = new Set(['Payroll', 'Pulse-II salary']);
const sameMoney = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const recoveryKey = list => list.map(o => `${o.month}|${round(Number(o.amount))}`).sort().join(',');
const sum = list => round(list.reduce((s, r) => s + Number(r.amount), 0));

/** What overwriting a saved loan with the sheet's line does, or the reason it cannot. Pure. */
export function overwritePlan(saved, recoveries, form, opening, current) {
  if (saved.foreclosure) return {reason: 'The saved loan is set to be foreclosed: cancel the foreclosure in Loan and Advances, then import again'};
  const live = (recoveries || []).filter(r => !r.removedAt);
  const keep = live.filter(r => FIXED_SOURCES.has(r.source) || r.month >= current);
  const remove = live.filter(r => !keep.includes(r));
  const fixedMonths = new Set(keep.filter(r => FIXED_SOURCES.has(r.source)).map(r => r.month));
  const add = opening.filter(o => !fixedMonths.has(o.month));
  const skipped = opening.filter(o => fixedMonths.has(o.month)).map(o => o.month);
  const recovered = sum([...keep, ...add]);
  if (recovered > form.amount + 0.005) return {reason: `With what payroll already recovered (${sum(keep)}), ${recovered} would be recovered, more than the amount ${form.amount}: adjust it by hand`};
  const before = {type: saved.type, sanctionDate: saved.sanctionDate, issueDate: saved.issueDate, amount: Number(saved.amount), startMonth: saved.startMonth,
    instalments: Number(saved.instalments), emi: Number(saved.emi), firstPart: Number(saved.firstPart)};
  const after = {type: form.type, sanctionDate: form.sanctionDate, issueDate: form.issueDate, amount: form.amount, startMonth: form.startMonth,
    instalments: form.instalments, emi: form.emi, firstPart: form.firstPart};
  const changed = Object.keys(after).filter(k => typeof after[k] === 'number' ? !sameMoney(after[k], before[k]) : after[k] !== before[k]);
  // An EMI changed in HR Pulse (a second plan line) is overwritten by the sheet's EMI too.
  if ((saved.plan || []).length > 1) changed.push('plan');
  const same = !changed.length && recoveryKey(remove) === recoveryKey(add);
  return {keep, remove, add, skipped, recovered, savedRecovered: sum(live), before, after, changed, same};
}

export function createLoanImport(pool, {today = indiaDay} = {}) {
  /**
   * Every line placed: the employee (one Employee Master line in the sites, same name); then either a new loan (not LEFT,
   * not fully recovered) or the saved loan it overwrites. With lock (apply), the saved loans are locked as payroll locks them.
   */
  async function place(db, scope, lines, {lock = false} = {}) {
    const day = today(), current = day.slice(0, 7);
    const read = lines.map(line => ({line: Number(line?.line) || 0, ...readLoanLine(line || {}, day)}));
    const usable = r => r.form && (!r.reason || r.full);
    const numbers = [...new Set(read.filter(usable).map(r => employeeNumber(r.wanted.employeeCode)))];
    const people = new Map(), saved = new Map(), recs = new Map();
    if (numbers.length) {
      const {rows} = await db.query(`${registerLines(true)} SELECT hr_employee_number(data->>'employeeId') AS number,site_id,site_name,name,data FROM lines
        WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=ANY($2::text[])`, [scope, numbers]);
      for (const row of rows) people.set(row.number, [...(people.get(row.number) || []), row]);
      const loans = await db.query(`SELECT l.id,l.employee_number,l.site_id,l.loan_type AS type,l.amount::float8 AS amount,to_char(l.sanction_date,'YYYY-MM-DD') AS "sanctionDate",
        to_char(l.issue_date,'YYYY-MM-DD') AS "issueDate",l.start_month AS "startMonth",l.instalments,l.emi::float8 AS emi,l.first_part::float8 AS "firstPart",
        l.plan,l.foreclosure,l.skips FROM hr_loans l WHERE l.cancelled_at IS NULL AND l.employee_number=ANY($1::text[]) ORDER BY l.added_at,l.id${lock ? ' FOR UPDATE' : ''}`, [numbers]);
      for (const l of loans.rows) saved.set(l.employee_number, [...(saved.get(l.employee_number) || []), l]);
      if (loans.rows.length) {
        const found = await db.query(`SELECT id,loan_id AS "loanId",month,amount::float8 AS amount,source FROM hr_loan_recoveries
          WHERE loan_id=ANY($1::uuid[]) AND removed_at IS NULL ORDER BY month,added_at`, [loans.rows.map(l => l.id)]);
        for (const r of found.rows) recs.set(r.loanId, [...(recs.get(r.loanId) || []), r]);
      }
    }
    const seen = new Set(), used = new Set();
    return read.map(r => {
      const base = {line: r.line, employeeCode: r.wanted.employeeCode, employeeName: r.wanted.employeeName};
      if (!usable(r)) return {...base, ...(r.form ? {type: r.form.type, amount: r.form.amount, recovered: r.recovered} : {}), ok: false, reason: r.reason};
      const number = employeeNumber(r.wanted.employeeCode), found = people.get(number) || [];
      const shown = {...base, type: r.form.type, purpose: r.form.purpose, issueDate: r.form.issueDate, amount: r.form.amount, emi: r.form.emi,
        firstPart: r.form.firstPart, instalments: r.form.instalments, startMonth: r.form.startMonth, recovered: r.recovered, pending: round(r.form.amount - r.recovered)};
      if (!found.length) return {...shown, ok: false, reason: `Employee ID ${r.wanted.employeeCode} is not in Employee Master, or is outside your sites`};
      if (found.length > 1) return {...shown, ok: false, reason: `Employee ID ${r.wanted.employeeCode} is on more than one line of Employee Master`};
      const row = found[0], name = text(row.name || row.data?.name);
      const placed = {...shown, employeeCode: text(row.data?.employeeId), employeeName: name, site: text(row.site_name)};
      // Another spelling of the name is shown for HR to look at; a name with no word in common is another person.
      const notes = [...(r.notes || [])];
      if (r.wanted.employeeName && !samePerson(r.wanted.employeeName, name)) {
        if (!shareAWord(r.wanted.employeeName, name)) return {...placed, ok: false, reason: `The sheet names ${r.wanted.employeeName}; Employee Master has ${name} on this number`};
        notes.push(`Name in the sheet: ${r.wanted.employeeName}`);
      }
      const left = text(row.data?.status).toUpperCase() === 'LEFT';
      const candidates = (saved.get(number) || []).filter(l => l.type === r.form.type && l.issueDate === r.form.issueDate);
      const exact = candidates.filter(l => sameMoney(l.amount, r.form.amount));
      const match = exact.length ? exact : candidates;
      const loan = match[0];
      if (!loan) {
        if (r.full) return {...placed, ok: false, reason: r.reason};
        if (left) return {...placed, ok: false, reason: `${name} has left`};
        const k = key(number, r.form);
        if (seen.has(k)) return {...placed, ok: false, reason: 'The same loan is on an earlier line of the file'};
        seen.add(k);
        // The schedule the saved line will have: its first salary deduction after the import, and its end month.
        const plan = loanSchedule({...r.form, plan: [{from: r.form.startMonth, emi: r.form.emi}], foreclosure: null, cancelledAt: null},
          r.opening.map((o, i) => ({id: 'o' + i, ...o, source: OPENING_SOURCE})), current);
        return {...placed, ok: true, action: 'New', change: '', note: notes.join('; '), nextMonth: plan.next?.month || '', nextAmount: plan.next?.amount || 0, endMonth: plan.endMonth,
          _save: {number, row, form: r.form, opening: r.opening}};
      }
      if (match.length > 1) return {...placed, ok: false, reason: `${match.length} saved loans have this type, issue date and amount: correct them in Loan and Advances first`};
      if (scope && !scope.includes(loan.site_id)) return {...placed, ok: false, reason: 'The saved loan is at a site outside your sites'};
      if (used.has(loan.id)) return {...placed, ok: false, reason: 'An earlier line of the file already overwrites this saved loan'};
      used.add(loan.id);
      const o = overwritePlan(loan, recs.get(loan.id), r.form, r.opening, current);
      if (o.reason) return {...placed, ok: false, reason: o.reason};
      if (o.skipped.length) notes.push(`Payroll already recovered ${o.skipped.join(', ')}: kept, not added again`);
      if (left) notes.push(`${name} has left`);
      const plan = loanSchedule({...r.form, plan: [{from: r.form.startMonth, emi: r.form.emi}], foreclosure: null, cancelledAt: null},
        [...o.keep, ...o.add].map((x, i) => ({id: 'x' + i, ...x})), current);
      const change = o.same ? 'Same as saved' : [
        o.changed.filter(k => k !== 'plan').map(k => `${k} ${o.before[k]} → ${o.after[k]}`).join(', '),
        o.changed.includes('plan') ? 'EMI changes replaced' : '',
        o.savedRecovered !== o.recovered ? `recovered ${o.savedRecovered} → ${o.recovered}` : (recoveryKey(o.remove) !== recoveryKey(o.add) ? 'recovery months corrected' : ''),
      ].filter(Boolean).join('; ');
      return {...placed, ok: true, action: o.same ? 'Unchanged' : 'Overwrite', change, recovered: o.recovered, pending: round(r.form.amount - o.recovered),
        note: notes.join('; '), nextMonth: plan.next?.month || '', nextAmount: plan.next?.amount || 0, endMonth: plan.endMonth,
        _save: {number, row, form: r.form, loan, o}};
    });
  }
  return {
    /** {lines:[...]} checks; {apply:true, lines:[...]} saves the lines that are placed, all or nothing. */
    async importLoans(profile, input) {
      if (!(profile.permissions?.hrDesktopAccess || []).includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.', 403);
      const lines = Array.isArray(input?.lines) ? input.lines : [];
      if (!lines.length || lines.length > LOAN_IMPORT_LIMIT) throw fail(`Send 1 to ${LOAN_IMPORT_LIMIT} lines.`);
      const scope = await siteIds(pool, profile);
      if (!input.apply) return {lines: (await place(pool, scope, lines)).map(({_save, ...shown}) => shown)};
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['loan-import']);
        const placed = await place(db, scope, lines, {lock: true});
        const held = placed.filter(p => !p.ok);
        if (held.length) throw fail(`Line ${held[0].line}: ${held[0].reason}. Check the file again; nothing was imported.`, 409);
        const at = new Date().toISOString(), file = text(input.file).slice(0, 200);
        let imported = 0, overwritten = 0, unchanged = 0;
        const written = [];
        for (const p of placed) {
          const {number, row, form} = p._save;
          if (p._save.loan) {
            const {loan, o} = p._save;
            if (o.same) { unchanged++; continue; }
            const plan = [{from: form.startMonth, emi: form.emi, reason: 'Overwritten from Excel', by: profile.actor, at}];
            await db.query(`UPDATE hr_loans SET loan_type=$2,sanction_date=$3::date,issue_date=$4::date,amount=$5,start_month=$6,instalments=$7,emi=$8,first_part=$9,plan=$10,
              purpose=CASE WHEN $11::text<>'' THEN $11::text ELSE purpose END,remarks=CASE WHEN $12::text<>'' THEN $12::text ELSE remarks END WHERE id=$1`,
            [loan.id, form.type, form.sanctionDate, form.issueDate, form.amount, form.startMonth, form.instalments, form.emi, form.firstPart, JSON.stringify(plan), form.purpose, form.remarks]);
            if (o.remove.length) await db.query('UPDATE hr_loan_recoveries SET removed_by=$2,removed_at=now(),remove_reason=$3 WHERE id=ANY($1::uuid[]) AND removed_at IS NULL',
              [o.remove.map(r => r.id), profile.actor, `Overwritten by Excel import${file ? ` (${file})` : ''}`]);
            for (const a of o.add) await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,$5,'','Recovered before HR Pulse',$6)`,
              [randomUUID(), loan.id, a.month, a.amount, OPENING_SOURCE, profile.actor]);
            await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'IMPORT_OVERWRITE','loans',$2,$3)",
              [profile.actor, loan.id, {employeeId: p.employeeCode, name: p.employeeName, site: p.site, line: p.line, file, changed: o.changed,
                before: {...o.before, recovered: o.savedRecovered, plan: loan.plan}, after: {...o.after, recovered: o.recovered},
                removed: o.remove.map(r => ({month: r.month, amount: r.amount, source: r.source})), added: o.add, kept: o.keep.map(r => ({month: r.month, amount: r.amount, source: r.source}))}]);
            overwritten++; written.push(p);
            continue;
          }
          const {opening} = p._save, id = randomUUID();
          const plan = [{from: form.startMonth, emi: form.emi, reason: 'Imported from Excel', by: profile.actor, at}];
          await db.query(`INSERT INTO hr_loans(id,employee_number,employee_id,name,site_id,site,department,designation,loan_type,purpose,sanction_date,issue_date,
            amount,start_month,instalments,emi,first_part,plan,remarks,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [id, number, text(row.data?.employeeId), p.employeeName, row.site_id, p.site, text(row.data?.department), text(row.data?.designation), form.type, form.purpose,
            form.sanctionDate, form.issueDate, form.amount, form.startMonth, form.instalments, form.emi, form.firstPart, JSON.stringify(plan), form.remarks, profile.actor]);
          for (const o of opening) await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,$5,'','Recovered before HR Pulse',$6)`,
            [randomUUID(), id, o.month, o.amount, OPENING_SOURCE, profile.actor]);
          await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'IMPORT','loans',$2,$3)",
            [profile.actor, id, {employeeId: p.employeeCode, name: p.employeeName, site: p.site, line: p.line, file, ...form, recovered: p.recovered}]);
          imported++; written.push(p);
        }
        await db.query('COMMIT');
        return {imported, overwritten, unchanged, recovered: round(written.reduce((s, p) => s + p.recovered, 0)), amount: round(written.reduce((s, p) => s + p.amount, 0))};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
  };
}

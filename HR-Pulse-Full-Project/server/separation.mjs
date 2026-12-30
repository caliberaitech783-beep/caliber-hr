// Employee Master › Employee Separation (owner, 30 Dec 2026, with his own page employee-separation.html: "create the employee
// separation for all ... after doing this process it should auto generate the exit date and add the addational doc type
// (POSH separation) ... it should highlight and that employee should be inactive or deactive after seperation is done and
// F&F is also done").
//
// - Everybody of Employee Master (joined and Excel employees), at the login's sites. Rules: separation-rules.mjs.
// - Route: Site HR → PM → Office HR → Regional HR → Director, the employee's site's line of Approval Master › Employee
//   Transfer (the same five steps; no second copy). A step still waiting follows that line as it stands now.
// - At the Director's approval the exit date is given and written as the Leaving date; the Status is not changed yet.
// - The F&F (exit checklist and settlement) done → Status LEFT (a joining form: INACTIVE), and Pulse-II is told by the
//   change feed. Gratuity is the approved claim's amount; assets and loans are read from their own registers.
// - A POSH separation is confidential: reason and type are shown only to who raised it, its approvers and the Directors,
//   and are never on Telegram, in the audit or in Employee Master.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {grantedMenus, selfOnly} from './modules.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber, samePerson} from './employee-number.mjs';
import {registerLines, isEmployeeEntry, employeeSourceFields, joiningDateIso, displayEmployeeId} from './employee-master-register.mjs';
import {readKnown} from './employee-transfer-flow.mjs';
import {SITE_STAFF_REGIONAL_HR, SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {isOfficeSite} from './office-staff-routing.mjs';
import {FNF_SOURCE} from './separation-marks.mjs';
import {readSettlementGratuity, recordSettlementGratuity, hasLeft} from './gratuity.mjs';
import {gratuityOf} from './gratuity-rules.mjs';
import {queueTelegram, closeTelegramMessages} from './telegram.mjs';
import {POSH, STEPS, stepName, STATUS_TEXT, isDay, dmy, separationNo, exitDateOf, cleanForm, formProblems, waitingAt, cleanExit, exitAmounts, badAmount, totals, exitProblems} from './separation-rules.mjs';

const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), {status, ...extra});
const text = (value, max = 500) => value === null || value === undefined ? '' : String(value).trim().slice(0, max);
const lower = value => text(value, 100).toLowerCase();
const iso = value => value instanceof Date ? value.toISOString() : String(value || '');
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', {maximumFractionDigits: 2});
const round = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const stamp = () => new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date()).replace(/\//g, '-');
const DIRECTORS = SITE_STAFF_DIRECTORS.map(d => d.username), OPEN = ['DRAFT', 'PENDING', 'RETURNED', 'APPROVED'], LIST_LIMIT = 3000;
const SEPARATION_SOURCE = 'Employee Separation';
export const SEPARATION_URL = 'https://hrpulse.cmll.in/?employeeMenu=Employee%20Separation#Employee%20Master';
/** The reason kept in Employee Master, in the words the Rejoining Form knows. A POSH separation says only Terminated. */
const EXIT_REASON = {Resignation: 'Resigned', Termination: 'Terminated', [POSH]: 'Terminated', Absconding: 'Absconded', 'End of contract': 'Contract / project ended', 'Medically unfit': 'Medical / personal reason'};

/* ---------- approval ---------- */
/** The five steps as they go on the form: a step nobody has to pass carries `skip` ('raised' | 'office'). */
export function buildSteps(route, siteCode, siteName, raiser) {
  const who = lower(raiser), office = isOfficeSite(siteCode), missing = [];
  const steps = STEPS.map(({key}) => {
    let approvers = (route?.[key] || []).map(lower).filter(Boolean);
    if (!approvers.length && office && key === 'rhr') approvers = SITE_STAFF_REGIONAL_HR.map(r => r.username);
    if (!approvers.length) {
      if (office && (key === 'siteHr' || key === 'pm')) return {key, approvers: [], skip: 'office'};
      missing.push(stepName(key));
      return {key, approvers};
    }
    if (!approvers.includes(who)) return {key, approvers};
    // The Site HR who raises it has done the Site HR step; on a later step the others approve.
    const others = approvers.filter(a => a !== who);
    if (key === 'siteHr' || (office && key === 'officeHr' && !others.length)) return {key, approvers, skip: 'raised'};
    if (!others.length) throw fail(`You are the only approver at the ${stepName(key)} step, and nobody approves a separation they raised. Add another approver in Approval Master › Employee Transfer, or ask another login to submit it.`, 409);
    return {key, approvers: others};
  });
  if (missing.length) throw fail(`Set ${missing.join(', ')} for ${siteName || 'this location'} in Approval Master › Employee Transfer first: a separation goes the same route.`, 409);
  return steps;
}
/** Who may decide now: the site's line of today, without the person who raised it; nobody there = as saved. */
const approversNow = (row, line) => {
  if (row.status !== 'PENDING') return [];
  const step = row.steps[row.step], now = (line?.route?.[step?.key] || []).map(lower).filter(a => a && a !== lower(row.raisedBy));
  return now.length ? now : step?.approvers || [];
};

/* ---------- Telegram (CALIBER HR bot) ---------- */
const openLine = [{text: 'Open Employee Separation', url: SEPARATION_URL}], openButton = {inline_keyboard: [openLine]};
const tap = (label, data) => ({text: label, callback_data: data});
// callback_data: sp:<a approve | r reject (asks again) | R reject confirmed | b back>:<id>:<step>:<round>
const askMarkup = (id, step, n) => ({inline_keyboard: [[tap('✅ Approve', `sp:a:${id}:${step}:${n}`), tap('❌ Reject', `sp:r:${id}:${step}:${n}`)], openLine]});
const confirmMarkup = (id, step, n) => ({inline_keyboard: [[tap('❌ Yes, reject', `sp:R:${id}:${step}:${n}`), tap('↩ Back', `sp:b:${id}:${step}:${n}`)], openLine]});
const askKey = id => `separation:${id}:ask:`;
export function separationNotice(kind, row, by, remark = '') {
  const secret = row.form.docType === POSH, exit = row.exitDate || exitDateOf(row.form);
  const head = {ask: `🚪 EMPLOYEE SEPARATION – ${stepName(row.steps[row.step]?.key).toUpperCase()} APPROVAL`, APPROVED: '🟢 SEPARATION APPROVED – F&F PENDING', RETURNED: '↩ SEPARATION RETURNED FOR CORRECTION',
    REJECTED: '❌ SEPARATION REJECTED', CANCELLED: '🚫 SEPARATION CANCELLED', CLOSED: '🔒 F&F DONE – EMPLOYEE INACTIVE'}[kind];
  return [head, `${row.no} · ${row.name} (${row.employeeId}) · ${row.site}`, ...(row.designation ? [row.designation] : []),
    secret ? 'Confidential: open Employee Separation for the details.' : `${row.form.docType}${row.form.docDetail ? ` · ${row.form.docDetail}` : ''}`,
    ...(exit ? [`${row.exitDate ? 'Exit date' : 'Last working day'}: ${dmy(exit)}`] : []),
    ...(secret || !row.form.reason ? [] : [`Reason: ${row.form.reason.slice(0, 300)}`]),
    `${{ask: 'Sent', APPROVED: 'Approved', RETURNED: 'Returned', REJECTED: 'Rejected', CANCELLED: 'Cancelled', CLOSED: 'Completed'}[kind]} by ${by}`,
    ...(remark && !secret ? [`Remark: ${remark}`] : []),
    ...(kind === 'ask' ? ['Approve or reject below, or in Employee Master › Employee Separation.'] : kind === 'APPROVED' ? ['Fill the exit checklist and the F&F. The employee becomes inactive when the F&F is done.'] : [])].join('\n');
}

/* ---------- database ---------- */
const COLUMNS = `s.id,s.sep_no AS "sepNo",s.employee_number AS number,s.employee_id AS "employeeId",s.name,s.site_id::text AS "siteId",s.site_code AS "siteCode",s.site,s.department,s.designation,
  s.joining_date AS "joiningDate",s.status,s.form,s.exit,s.steps,s.step,s.trail,s.before,coalesce(to_char(s.exit_date,'YYYY-MM-DD'),'') AS "exitDate",s.settlement,
  s.added_by AS "addedBy",s.added_at AS "addedAt",s.raised_by AS "raisedBy",s.saved_at AS "savedAt",coalesce(s.closed_by,'') AS "closedBy",s.closed_at AS "closedAt",s.version`;
const withNo = row => row && {...row, no: separationNo(row.sepNo, iso(row.addedAt))};

const hasMenu = profile => grantedMenus(profile).has('Employee Master') && !isProjectManager(profile) && !selfOnly(profile);
const menu = profile => { if (!hasMenu(profile)) throw fail('Employee Master is not assigned to your account.', 403); };

export function createSeparations(pool, {today = indiaDay, closeMessages = closeTelegramMessages} = {}) {
  const closeLater = input => { if (input) void Promise.resolve().then(() => closeMessages(pool, input)).catch(error => console.error('Closing separation messages failed', error instanceof Error ? error.message : error)); };
  const audit = (db, actor, action, id, detail, kind = 'separations') => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [String(actor || ''), action, kind, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') throw fail('A separation of this employee is already open. Open it from the register.', 409);
      throw error;
    } finally { db.release(); }
  };
  const inScope = (scope, siteId) => scope === null || scope.map(String).includes(String(siteId));
  /** The approval line of each site id, as Approval Master › Employee Transfer shows it. */
  async function linesOf(db, ids) {
    const wanted = [...new Set(ids.filter(Boolean).map(String))];
    if (!wanted.length) return new Map();
    const sites = (await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND id::text=ANY($1::text[])", [wanted])).rows;
    const {lineOf} = await readKnown(db, sites);
    return new Map(sites.map(site => [site.id, {...lineOf(site), code: site.code, name: site.name}]));
  }
  async function tell(db, kind, row, to, by, remark = '') {
    const people = [...new Set((to || []).map(lower))].filter(x => x && x !== lower(by));
    if (!people.length) return '';
    const key = `${kind === 'ask' ? askKey(row.id) : `separation:${row.id}:${kind}:`}${Date.now()}`;
    await db.query('SAVEPOINT separation_notice');
    try {
      await queueTelegram(db, key, people, separationNotice(kind, row, by, remark), 'mt', kind === 'ask' ? askMarkup(row.id, row.step, row.trail.length) : openButton);
      await db.query('RELEASE SAVEPOINT separation_notice');
      return key;
    } catch { await db.query('ROLLBACK TO SAVEPOINT separation_notice').catch(() => {}); return ''; }
  }

  /** One employee of Employee Master at a site of the login. */
  async function employee(db, scope, asked) {
    const number = employeeNumber(asked);
    if (!number) throw fail('Enter a valid Employee ID.');
    const {rows} = await db.query(`${registerLines(true)} SELECT id,site_id,site_name,site_code,name,data FROM lines
      WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2 ORDER BY id LIMIT 5`, [scope, number]);
    if (!rows.length) throw fail(`Employee ID ${text(asked, 40)} is not in Employee Master, or is outside your sites.`, 404);
    if (rows.length > 1) throw fail(`Employee ID ${text(asked, 40)} is on more than one line of Employee Master. Correct that first.`, 409);
    const row = rows[0], data = row.data || {};
    return {number, employeeId: displayEmployeeId(text(data.employeeId, 40)), name: text(row.name, 200), siteId: row.site_id ? String(row.site_id) : '', siteCode: text(row.site_code, 60), site: text(row.site_name, 120),
      department: text(data.department, 120), designation: text(data.designation, 120), status: text(data.status, 40).toUpperCase(), left: hasLeft(data.status),
      joiningDate: joiningDateIso(text(employeeSourceFields(data).sourceValues?.JOININGDATE, 200)) || ''};
  }

  /** What HR Pulse's own records say about the person's F&F. */
  async function factsOf(db, row, {lock = false} = {}) {
    const n = row.number;
    const assets = (await db.query(`SELECT tag FROM hr_asset_register WHERE holder_number=$1 OR (data->>'lostNumber'=$1 AND COALESCE(data->>'recoveryCleared','false')<>'true') ORDER BY tag`, [n])).rows.map(r => r.tag);
    const loans = (await db.query(`SELECT l.id,l.amount::float8 AS amount FROM hr_loans l WHERE l.employee_number=$1 AND l.cancelled_at IS NULL AND l.approval_status='APPROVED' ORDER BY l.issue_date,l.id${lock ? ' FOR UPDATE' : ''}`, [n])).rows;
    if (loans.length) {
      const got = new Map((await db.query('SELECT loan_id,sum(amount)::float8 AS amount FROM hr_loan_recoveries WHERE loan_id=ANY($1::uuid[]) AND removed_at IS NULL GROUP BY loan_id', [loans.map(l => l.id)])).rows.map(r => [r.loan_id, r.amount]));
      for (const l of loans) l.pending = Math.max(0, round(l.amount - (got.get(l.id) || 0)));
    }
    const gratuity = await readSettlementGratuity(db, n, {lock});
    const paid = (await db.query(`SELECT p.month,p.settlement->>'net' AS net FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id WHERE e.kind='employees' AND hr_employee_number(e.code)=$1 AND p.settlement IS NOT NULL LIMIT 1`, [n])).rows[0];
    const lastDay = row.exitDate || exitDateOf(row.form);
    const service = !gratuity && isDay(row.joiningDate) && isDay(lastDay) && lastDay >= row.joiningDate ? gratuityOf({joiningDate: row.joiningDate, lastDay, reason: row.form.docType === 'Death in service' ? 'Death' : 'Resignation'}) : null;
    return {assets, loans, loanPending: round(loans.reduce((t, l) => t + l.pending, 0)), gratuity, settlement: paid ? {month: paid.month, net: Number(paid.net) || 0} : null,
      gratuityDue: service && service.position !== 'NOT_YET' ? `Service of ${service.text}: raise the gratuity claim (Payroll Management › Gratuity) before the F&F.` : ''};
  }

  /**
   * Employee Master: every line and joining form of the person. change(before) → {leavingDate, left}. Returns the leaving
   * dates of before, by record. A line under another name is another person and is left alone.
   */
  async function writeMaster(db, row, {leavingDate, before = null, left = false}, actor) {
    const registers = (await db.query(`SELECT id::text AS id,name,data->>'leavingDate' AS was,data->>'status' AS status FROM hr_employee_master_register WHERE ${isEmployeeEntry} AND hr_employee_number(data->>'employeeId')=$1 FOR UPDATE`, [row.number])).rows;
    const forms = (await db.query("SELECT id::text AS id,name,data->>'leavingDate' AS was,status FROM hr_records WHERE kind='employees' AND hr_employee_number(code)=$1 AND status IN ('ACTIVE','APPROVED') FOR UPDATE", [row.number])).rows;
    const mine = [...registers.filter(r => !hasLeft(r.status)).map(r => ({...r, register: true})), ...forms].filter(r => samePerson(r.name, row.name)), was = {};
    if (!mine.length) throw fail(`${row.name} (${row.employeeId}) is not a working employee in Employee Master any more. Check the line there.`, 409);
    const reason = EXIT_REASON[row.form.docType] || row.form.docType, source = left ? FNF_SOURCE : SEPARATION_SOURCE;
    for (const one of mine) {
      was[one.id] = one.was || '';
      const day = before ? before[one.id] ?? '' : leavingDate, fields = [...(left ? ['status'] : []), ...(day !== (one.was || '') ? ['leavingDate'] : [])];
      if (!fields.length) continue;
      if (one.register) await db.query(`UPDATE hr_employee_master_register SET data=data||$2::jsonb${left ? `||jsonb_build_object('sourceOverrides',COALESCE(data->'sourceOverrides','{}'::jsonb)||$3::jsonb)` : ''},version=version+1 WHERE id=$1`,
        [one.id, JSON.stringify({leavingDate: day, ...(left ? {status: 'LEFT'} : {})}), ...(left ? [JSON.stringify({REASONFORLEAVING: reason})] : [])]);
      else await db.query(`UPDATE hr_records SET data=data||$2::jsonb${left ? `||jsonb_build_object('officeData',COALESCE(data->'officeData','{}'::jsonb)||$4::jsonb),status='INACTIVE'` : ''},version=version+1,updated_by=$3,updated_at=now() WHERE id=$1`,
        [one.id, JSON.stringify({leavingDate: day}), actor, ...(left ? [JSON.stringify({'Reason for Exit': reason})] : [])]);
      await audit(db, actor, 'UPDATE', one.id, {employeeId: row.employeeId, name: row.name, fields, source, separation: row.no, leavingDate: {from: one.was || '', to: day}, ...(left ? {status: {from: one.status || 'ACTIVE', to: 'LEFT'}} : {})}, one.register ? 'employeeMasterRegister' : 'employees');
    }
    return was;
  }

  const lockRow = async (db, id) => {
    const row = withNo((await db.query(`SELECT ${COLUMNS} FROM hr_separations s WHERE s.id::text=$1 FOR UPDATE OF s`, [text(id, 40)])).rows[0]);
    if (!row) throw fail('No such separation.', 404);
    return row;
  };
  const insider = (row, line, actor) => DIRECTORS.includes(actor) || [row.addedBy, row.raisedBy, ...approversNow(row, line), ...row.steps.flatMap(s => s.approvers || [])].map(lower).includes(actor);
  function shape(row, line, actor, whole = false) {
    const {number, siteId, before, siteCode, exit, settlement, sepNo, ...out} = row, waiting = approversNow(row, line), secret = row.form.docType === POSH && !insider(row, line, actor);
    const form = secret ? {...row.form, docType: 'Confidential', docDetail: '', reason: 'Confidential', remark: '', notice: '', acceptanceDate: ''} : row.form;
    return {...out, form, trail: secret ? row.trail.map(({remark, ...t}) => t) : row.trail, exitDate: row.exitDate, expected: exitDateOf(row.form), statusText: STATUS_TEXT[row.status], secret,
      waitingStep: row.status === 'PENDING' ? row.steps[row.step]?.key || '' : '', waitingWith: waiting, canDecide: row.status === 'PENDING' && waiting.includes(actor) && lower(row.raisedBy) !== actor,
      canCancel: row.status === 'APPROVED' ? DIRECTORS.includes(actor) || row.steps.some(s => s.key === 'rhr' && s.approvers.includes(actor)) : row.status === 'PENDING' || row.status === 'RETURNED',
      ...(whole ? {exit: cleanExit(exit), settlement} : {})};
  }
  const touch = (row, input) => { if (input?.version !== undefined && Number(input.version) !== row.version) throw fail('This separation was changed by someone else while it was open here. Open it again from the register.', 409); };
  const save = async (db, row, set) => {
    const keys = Object.keys(set), column = {exitDate: 'exit_date', raisedBy: 'raised_by', closedBy: 'closed_by'}, json = ['form', 'exit', 'steps', 'trail', 'before', 'settlement'];
    return withNo((await db.query(`UPDATE hr_separations s SET ${keys.map((k, i) => `${column[k] || k}=$${i + 2}`).join(',')}${set.closedBy ? ',closed_at=now()' : ''},saved_at=now(),version=s.version+1 WHERE s.id=$1 RETURNING ${COLUMNS}`,
      [row.id, ...keys.map(k => json.includes(k) && set[k] !== null ? JSON.stringify(set[k]) : set[k])])).rows[0]);
  };
  const say = row => ({no: row.no, employeeId: row.employeeId, name: row.name, site: row.site, docType: row.form.docType === POSH ? 'Confidential' : row.form.docType});

  /** Save a draft, or submit it. */
  async function store(profile, input) {
    const submit = input?.submit === true, actor = String(profile.actor || ''), form = cleanForm(input?.form);
    if (Object.values(form).some(v => v.includes('\0'))) throw fail('Plain text only.');
    let closing = null;
    const result = await transaction(async db => {
      const scope = await siteIds(db, profile), person = await employee(db, scope, input?.employeeId);
      let row = input?.id ? await lockRow(db, input.id) : null;
      if (row) {
        if (!inScope(scope, row.siteId)) throw fail('No such separation.', 404);
        const line = (await linesOf(db, [row.siteId])).get(row.siteId);
        if (row.form.docType === POSH && !insider(row, line, lower(actor))) throw fail('This separation is confidential: only the login that raised it changes it.', 403);
        if (!['DRAFT', 'RETURNED'].includes(row.status)) throw fail(`${row.no} is ${STATUS_TEXT[row.status].toLowerCase()}: its form cannot be changed.`, 409);
        touch(row, input);
        if (row.number !== person.number) throw fail('The employee of a saved separation cannot be changed. Start a new one.', 409);
      } else {
        const other = withNo((await db.query(`SELECT ${COLUMNS} FROM hr_separations s WHERE s.employee_number=$1 AND s.status=ANY($2::text[])`, [person.number, OPEN])).rows[0]);
        if (other) throw fail(`${person.name} already has separation ${other.no} (${STATUS_TEXT[other.status].toLowerCase()}). Open it from the register.`, 409);
      }
      if (person.left) throw fail(`${person.name} is already ${person.status} in Employee Master.`, 409);
      if (submit) {
        const problems = formProblems(form, {today: today(), joiningDate: person.joiningDate});
        if (Object.keys(problems).length) throw fail(Object.values(problems)[0], 400, {problems});
      }
      const base = [person.employeeId, person.name, person.siteId || null, person.siteCode, person.site, person.department, person.designation, person.joiningDate, JSON.stringify(form)];
      if (row) row = withNo((await db.query(`UPDATE hr_separations s SET employee_id=$2,name=$3,site_id=$4,site_code=$5,site=$6,department=$7,designation=$8,joining_date=$9,form=$10,saved_at=now(),version=s.version+1 WHERE s.id=$1 RETURNING ${COLUMNS}`, [row.id, ...base])).rows[0]);
      else row = withNo((await db.query(`INSERT INTO hr_separations AS s(id,employee_number,employee_id,name,site_id,site_code,site,department,designation,joining_date,form,added_by)
        VALUES($1,$11,$2,$3,$4,$5,$6,$7,$8,$9,$10,$12) RETURNING ${COLUMNS}`, [randomUUID(), ...base, person.number, actor])).rows[0]);
      const line = (await linesOf(db, [row.siteId])).get(row.siteId);
      if (submit) {
        const again = row.trail.length > 0, steps = buildSteps(line?.route, row.siteCode, row.site, actor);
        row = await save(db, row, {status: 'PENDING', steps, step: waitingAt(steps), raisedBy: actor, trail: [...row.trail, {step: '', action: again ? 'Corrected and submitted again' : 'Submitted for approval', by: actor, at: new Date().toISOString()}]});
        const key = await tell(db, 'ask', row, approversNow(row, line), actor);
        closing = again ? {like: `${askKey(row.id)}%`, except: key, note: `♻️ Submitted again by ${actor} · ${stamp()}. See the newer message.`} : null;
      }
      await audit(db, actor, submit ? 'SUBMIT' : 'SAVE_DRAFT', row.id, {...say(row), lastDay: form.lastDay});
      return {saved: true, separation: shape(row, line, lower(actor), true)};
    });
    closeLater(closing);
    return result;
  }

  /** Approve, return for correction or reject at the step it waits at. */
  async function decide(profile, input) {
    const actor = lower(profile.actor), what = text(input?.decision, 20), remark = text(input?.remark, 500);
    if (!['approve', 'return', 'reject'].includes(what)) throw fail('Choose Approve, Return for correction or Reject.');
    if (what !== 'approve' && remark.length < 5) throw fail('Write a comment so the reason is on record (5 letters at least).');
    let closing = null;
    const result = await transaction(async db => {
      let row = await lockRow(db, input?.id);
      const line = (await linesOf(db, [row.siteId])).get(row.siteId), waiting = approversNow(row, line);
      if (row.status !== 'PENDING') throw fail(`${row.no} is ${STATUS_TEXT[row.status].toLowerCase()}.`, 409);
      touch(row, input);
      const key = row.steps[row.step].key;
      if (lower(row.raisedBy) === actor) throw fail(`You raised ${row.no}: another ${stepName(key)} decides it.`, 403);
      if (!waiting.includes(actor)) throw fail(`${row.no} is waiting for ${stepName(key)}: ${waiting.join(', ')}. You are not listed at that step.`, 403);
      const trail = [...row.trail, {step: key, action: {approve: 'Approved', return: 'Returned for correction', reject: 'Rejected'}[what], by: actor, at: new Date().toISOString(), remark}];
      const next = what === 'approve' ? waitingAt(row.steps, row.step + 1) : -1;
      const status = what === 'return' ? 'RETURNED' : what === 'reject' ? 'REJECTED' : next < 0 ? 'APPROVED' : 'PENDING';
      let extra = {};
      if (status === 'APPROVED') {
        // The exit date is given here, and the Employee Master holds it as the Leaving date. The Status waits for the F&F.
        const exitDate = exitDateOf(row.form);
        extra = {exitDate, before: await writeMaster(db, row, {leavingDate: exitDate}, actor)};
      }
      row = await save(db, row, {status, trail, ...(next >= 0 ? {step: next} : {}), ...extra});
      await audit(db, actor, {approve: 'APPROVE', return: 'SEND_BACK', reject: 'REJECT'}[what], row.id, {...say(row), step: stepName(key), status: STATUS_TEXT[status], ...(extra.exitDate ? {exitDate: extra.exitDate} : {}), ...(row.form.docType === POSH ? {} : {remark})});
      let asked = '';
      if (status === 'PENDING') asked = await tell(db, 'ask', row, approversNow(row, line), actor, remark);
      else await tell(db, status, row, [row.raisedBy, ...(status === 'APPROVED' ? row.steps.find(s => s.key === 'officeHr')?.approvers || [] : [])], actor, remark);
      closing = {like: `${askKey(row.id)}%`, ...(asked ? {except: asked} : {}),
        note: `${{approve: '✅ Approved', return: '↩ Returned for correction', reject: '❌ Rejected'}[what]} by ${actor} (${stepName(key)}) · ${stamp()}.${status === 'PENDING' ? ` Sent to ${stepName(row.steps[row.step].key)}.` : status === 'APPROVED' ? ` Exit date ${dmy(row.exitDate)}; F&F pending.` : ''}`};
      return {decided: true, separation: shape(row, line, actor, true)};
    });
    closeLater(closing);
    return result;
  }

  /** The exit checklist and settlement: kept as it is filled (done: false), or completed, which makes the employee inactive. */
  async function exitSave(profile, input) {
    const actor = String(profile.actor || ''), done = input?.done === true, exit = cleanExit(input?.exit);
    if (exitAmounts(exit).some(badAmount)) throw fail('Enter each amount in rupees, 0 or more, with at most 2 decimals.');
    return transaction(async db => {
      let row = await lockRow(db, input?.id);
      if (!inScope(await siteIds(db, profile), row.siteId)) throw fail('No such separation.', 404);
      if (!['PENDING', 'APPROVED'].includes(row.status)) throw fail(`${row.no} is ${STATUS_TEXT[row.status].toLowerCase()}: the exit checklist cannot be changed.`, 409);
      touch(row, input);
      const line = (await linesOf(db, [row.siteId])).get(row.siteId);
      if (!done) {
        row = await save(db, row, {exit});
        await audit(db, actor, 'SAVE_EXIT', row.id, say(row));
        return {saved: true, separation: shape(row, line, lower(actor), true)};
      }
      if (row.status !== 'APPROVED') throw fail(`${row.no} is still in approval. The F&F is completed after the Director approves the separation.`, 409);
      const facts = await factsOf(db, row, {lock: true}), day = today(), problems = exitProblems(row.form, exit, facts, day);
      if (problems.length) throw fail('Still to finish: ' + problems.join('; ') + '.', 409, {problems});
      const gratuity = facts.gratuity?.status === 'APPROVED' ? facts.gratuity.amount : 0, sum = {...totals(exit, gratuity), gratuity};
      if (gratuity) await recordSettlementGratuity(db, facts.gratuity, row.no, actor, exit.paidOn);
      let left = Number(exit.cut.loan) || 0;
      for (const loan of facts.loans) {
        const take = round(Math.min(left, loan.pending));
        if (!(take > 0)) continue;
        await db.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,ref,note,added_by) VALUES($1,$2,$3,$4,'Full & final settlement',$5,'Employee Separation',$6)`, [randomUUID(), loan.id, exit.paidOn.slice(0, 7), take, row.no, actor]);
        await audit(db, actor, 'RECOVER', loan.id, {employeeId: row.employeeId, name: row.name, month: exit.paidOn.slice(0, 7), amount: take, source: 'Full & final settlement', ref: row.no}, 'loans');
        left = round(left - take);
      }
      await writeMaster(db, row, {leavingDate: row.exitDate, left: true}, actor);
      row = await save(db, row, {exit, settlement: sum, status: 'CLOSED', closedBy: actor, trail: [...row.trail, {step: '', action: 'F&F done, employee made inactive', by: actor, at: new Date().toISOString()}]});
      await audit(db, actor, 'CLOSE', row.id, {...say(row), exitDate: row.exitDate, ...sum, paidOn: exit.paidOn, paidRef: exit.paidRef});
      await tell(db, 'CLOSED', row, [row.raisedBy, ...(row.steps.find(s => s.key === 'rhr')?.approvers || [])], actor);
      return {saved: true, closed: true, separation: shape(row, line, lower(actor), true)};
    });
  }

  /** A draft is deleted; anything sent is kept and marked Cancelled, and the leaving date of before comes back. */
  async function cancel(profile, input) {
    const actor = String(profile.actor || ''), reason = text(input?.reason, 500);
    let closing = null;
    const result = await transaction(async db => {
      let row = await lockRow(db, input?.id);
      const line = (await linesOf(db, [row.siteId])).get(row.siteId), full = hasMenu(profile) && inScope(await siteIds(db, profile), row.siteId);
      if (!full && !insider(row, line, lower(actor))) throw fail('No such separation.', 404);
      touch(row, input);
      if (row.status === 'DRAFT') {
        await db.query('DELETE FROM hr_separations WHERE id=$1', [row.id]);
        await audit(db, actor, 'DELETE_DRAFT', row.id, say(row));
        return {deleted: true, no: row.no};
      }
      if (!shape(row, line, lower(actor)).canCancel || (row.status !== 'APPROVED' && !full)) throw fail(row.status === 'APPROVED' ? 'An approved separation is cancelled only by the Regional HR or a Director.' : `${row.no} is ${STATUS_TEXT[row.status].toLowerCase()}.`, 403);
      if (reason.length < 5) throw fail('Write why it is cancelled (5 letters at least).');
      if (row.status === 'APPROVED') await writeMaster(db, row, {before: row.before || {}}, actor);
      row = await save(db, row, {status: 'CANCELLED', exitDate: null, trail: [...row.trail, {step: '', action: 'Cancelled', by: actor, at: new Date().toISOString(), remark: reason}]});
      await audit(db, actor, 'CANCEL', row.id, {...say(row), ...(row.form.docType === POSH ? {} : {reason})});
      await tell(db, 'CANCELLED', row, [row.raisedBy, ...row.steps.flatMap(s => s.approvers)].filter(a => [row.raisedBy, ...row.trail.map(t => t.by)].map(lower).includes(lower(a))), actor, reason);
      closing = {like: `${askKey(row.id)}%`, note: `🚫 Cancelled by ${actor} · ${stamp()}.`};
      return {cancelled: true, separation: shape(row, line, lower(actor), true)};
    });
    closeLater(closing);
    return result;
  }

  /** A tap on CMLLHRBOT by a linked login: {text} to answer, {markup} when the tapped message only changes. */
  async function separationTap(actor, data) {
    const m = /^sp:([arRb]):([0-9a-f-]{36}):(\d):(\d{1,3})$/.exec(text(data, 100));
    if (!m || !actor) return {text: 'Unknown action.'};
    const [, kind, id, step, n] = m;
    try {
      const row = withNo((await pool.query(`SELECT ${COLUMNS} FROM hr_separations s WHERE s.id::text=$1`, [id])).rows[0]);
      if (!row) return {text: 'This separation is not in Caliber HR.', markup: openButton};
      if (row.status !== 'PENDING' || row.step !== Number(step) || row.trail.length !== Number(n)) {
        const last = row.trail.at(-1);
        return {text: `Already decided: ${last?.action || STATUS_TEXT[row.status]} by ${last?.by || '-'}.`.slice(0, 190), markup: openButton};
      }
      if (kind === 'r') return {text: `Reject the separation of ${row.name}? Tap "Yes, reject".`.slice(0, 190), markup: confirmMarkup(id, row.step, row.trail.length)};
      if (kind === 'b') return {text: 'Not rejected.', markup: askMarkup(id, row.step, row.trail.length)};
      const r = (await decide({actor: lower(actor), permissions: {}}, {id, decision: kind === 'a' ? 'approve' : 'reject', remark: kind === 'a' ? '' : 'Rejected on Telegram'})).separation;
      return {text: `Separation of ${row.name} ${kind === 'a' ? 'approved' : 'rejected'}. ${r.status === 'PENDING' ? `Sent to ${stepName(r.waitingStep)}.` : r.status === 'APPROVED' ? `Exit date ${dmy(r.exitDate)}.` : ''}`.trim().slice(0, 190)};
    } catch (error) {
      return {text: String(error?.status && error.message ? error.message : 'Could not be saved. Try again in Caliber HR.').slice(0, 190)};
    }
  }

  return {
    separationTap,
    /**
     * GET /api/separations → the separations of the login's sites and those on its approval route; a login without
     *   Employee Master gets only the latter (approverOnly).
     * ?find=<Employee ID or name> → people of Employee Master; ?employee=<ID> → one person with the route and any open separation.
     * ?id=<separation> → one, with the exit checklist and what the other registers hold. ?view=route → the approvers by site.
     */
    async separations(profile, params) {
      const full = hasMenu(profile), actor = lower(profile.actor), scope = full ? await siteIds(pool, profile) : null;
      if (params.get('find') !== null) {
        menu(profile);
        const asked = text(params.get('find'), 60), number = employeeNumber(asked);
        if (asked.length < 2) return {people: []};
        const {rows} = await pool.query(`${registerLines(true, true)} SELECT site_name,name,data->>'employeeId' AS "employeeId",data->>'designation' AS designation,data->>'status' AS status FROM lines
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND (lower(name) LIKE $2 OR ($3<>'' AND hr_employee_number(data->>'employeeId')=$3)) ORDER BY lower(name) LIMIT 60`,
          [scope, '%' + asked.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%', number || '']);
        return {people: rows.filter(r => r.employeeId && !hasLeft(r.status)).slice(0, 20).map(r => ({employeeId: displayEmployeeId(r.employeeId), name: r.name, designation: text(r.designation), site: text(r.site_name)}))};
      }
      if (params.get('employee') !== null) {
        menu(profile);
        const person = await employee(pool, scope, params.get('employee')), line = (await linesOf(pool, [person.siteId])).get(person.siteId);
        const open = withNo((await pool.query(`SELECT ${COLUMNS} FROM hr_separations s WHERE s.employee_number=$1 AND s.status=ANY($2::text[])`, [person.number, OPEN])).rows[0]);
        let steps = [], problem = '';
        try { steps = buildSteps(line?.route, person.siteCode, person.site, actor); } catch (error) { problem = error.message; }
        const {number, siteId, siteCode, ...shown} = person;
        return {person: shown, steps, problem, open: open ? {id: open.id, no: open.no, statusText: STATUS_TEXT[open.status]} : null};
      }
      if (params.get('view') === 'route') {
        menu(profile);
        const sites = (await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::text[] IS NULL OR id::text=ANY($1)) ORDER BY name", [scope?.map(String) ?? null])).rows;
        const lines = await linesOf(pool, sites.map(s => s.id));
        return {sites: sites.map(s => ({id: s.id, name: s.name, route: lines.get(s.id)?.route || {}, office: isOfficeSite(lines.get(s.id)?.code)}))};
      }
      if (params.get('id') !== null) {
        const row = withNo((await pool.query(`SELECT ${COLUMNS} FROM hr_separations s WHERE s.id::text=$1`, [text(params.get('id'), 40)])).rows[0]);
        const line = row && (await linesOf(pool, [row.siteId])).get(row.siteId);
        if (!row || !((full && inScope(scope, row.siteId)) || insider(row, line, actor))) throw fail('No such separation.', 404);
        const {loans, ...facts} = ['PENDING', 'APPROVED'].includes(row.status) ? await factsOf(pool, row) : {assets: [], loanPending: 0, gratuity: null, settlement: null, gratuityDue: ''};
        return {separation: shape(row, line, actor, true), facts, today: today(), canFill: full && inScope(scope, row.siteId)};
      }
      const {rows} = await pool.query(`SELECT ${COLUMNS} FROM hr_separations s
        WHERE ($3 AND ($1::uuid[] IS NULL OR s.site_id=ANY($1))) OR s.status='PENDING' OR lower(s.raised_by)=$2 OR s.steps @> jsonb_build_array(jsonb_build_object('approvers',jsonb_build_array($2::text)))
        ORDER BY s.added_at DESC LIMIT ${LIST_LIMIT}`, [scope, actor, full]);
      const lines = await linesOf(pool, rows.filter(r => r.status === 'PENDING').map(r => r.siteId));
      const mine = rows.map(withNo).filter(r => (full && inScope(scope, r.siteId)) || lower(r.raisedBy) === actor || r.steps.some(s => s.approvers?.includes(actor)) || approversNow(r, lines.get(r.siteId)).includes(actor));
      return {today: today(), approverOnly: !full, separations: mine.map(r => shape(r, lines.get(r.siteId), actor))};
    },
    /** POST /api/separations {action: save | decide | exit | cancel}. A decision needs only a place on the route. */
    async separationAction(profile, input) {
      const action = text(input?.action, 20);
      if (action === 'decide') return decide(profile, input);
      if (action === 'cancel') return cancel(profile, input);
      menu(profile);
      if (action === 'save') return store(profile, input);
      if (action === 'exit') return exitSave(profile, input);
      throw fail('Unknown action.');
    }
  };
}

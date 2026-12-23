// Employee Master › Probation Evaluation (owner, 23 Dec 2026, with his file probation_evaluation.html: "create it but make
// it professional as mnc"; shown docs/Probation-Evaluation-Preview.html and asked whether to build it into HR Pulse with
// employees from Employee Master and saving on the server, "Yes, build it").
//
// - One evaluation is one form: employee details, probation history, attendance and discipline, the appraiser's six
//   ratings, assessment and recommendation, the HOD's and the Director's decision, HR's verification.
// - The employee is found in Employee Master (the login's sites); name, designation, department and site are always
//   Employee Master's, and the date of joining too when it holds one clear date.
// - DRAFT (kept, not checked) → OPEN (submitted: every rule of probation-rules.mjs holds; the HOD, Director and HR
//   sections are filled in on the same form later) → CLOSED (HR status "Verified …": nothing changes any more).
// - One evaluation not closed for an employee number. A closed one that ended in Extend is the "extended earlier" of the next.
// - The server works out the score, the dates and the final decision; what the browser sends for them is not read.
// - No approval route and no Telegram: the HOD and Director sections are boxes of the form, filled by a login that has the page.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {grantedMenus, selfOnly} from './modules.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines, employeeSourceFields, joiningDateIso, displayEmployeeId} from './employee-master-register.mjs';
import {clean, derive, validate, formNo, isDay, MASTER_FIELDS, STATUS_TEXT, FIELDS} from './probation-rules.mjs';

const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), {status, ...extra});
const text = (value, max = 300) => value === null || value === undefined ? '' : String(value).trim().slice(0, max);
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const iso = value => value instanceof Date ? value.toISOString() : String(value || '');
const LEFT = new Set(['LEFT', 'EXITED', 'TERMINATED', 'ABSCONDED', 'INACTIVE', 'RESIGNED']);
export const KINDS = Object.freeze(['employee', 'appraiser', 'hod', 'director', 'hr']);
export const LIST_LIMIT = 2000;

function access(profile) {
  if (!grantedMenus(profile).has('Employee Master') || isProjectManager(profile) || selfOnly(profile)) throw fail('Employee Master access is required for Probation Evaluation.', 403);
}

const COLUMNS = `e.id,e.form_no AS "formNo",e.employee_number AS number,e.employee_id AS "employeeId",e.name,e.site_id::text AS "siteId",e.site,e.department,e.designation,
  e.status,e.total_score AS total,e.recommendation,e.final_decision AS "finalDecision",e.final_status AS "finalStatus",
  coalesce(to_char(e.due_date,'YYYY-MM-DD'),'') AS "dueDate",coalesce(to_char(e.effective_date,'YYYY-MM-DD'),'') AS "effectiveDate",
  e.added_by AS "addedBy",e.added_at AS "addedAt",e.saved_by AS "savedBy",e.saved_at AS "savedAt",coalesce(e.submitted_by,'') AS "submittedBy",e.submitted_at AS "submittedAt",e.version`;
const shape = ({number, siteId, formNo: n, ...row}) => ({...row, no: formNo(n, iso(row.addedAt)), statusText: STATUS_TEXT[row.status] || row.status});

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

export function createProbation(pool, {today = indiaDay} = {}) {
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'probation',$3,$4)", [String(actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  };
  const inScope = (scope, siteId) => scope === null || scope.map(String).includes(String(siteId));

  /** The employee being evaluated: one line of Employee Master at a site of the login. */
  async function employee(db, scope, employeeId) {
    const number = employeeNumber(employeeId);
    if (!number) throw fail('Enter a valid Employee ID.');
    const lines = await linesOf(db, scope, number);
    if (!lines.length) throw fail(`Employee ID ${text(employeeId, 40)} is not in Employee Master, or is outside your sites.`, 404);
    if (lines.length > 1) throw fail(`Employee ID ${text(employeeId, 40)} is on more than one line of Employee Master. Correct that first.`, 409);
    return personOf(lines[0]);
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
      const {number, siteId, ...shown} = person;
      return {found: true, person: shown, extensions: await extensionsOf(pool, number), open: open ? shape(open) : null};
    }
    // The appraiser, HOD, Director and HR may work at another site: only the name and designation are read.
    const number = employeeNumber(id);
    if (!number) throw fail('Enter a valid Employee ID.');
    const people = (await linesOf(pool, null, number)).map(personOf);
    const names = new Set(people.map(p => p.name.toLowerCase()));
    if (!people.length) return {found: false, reason: `No employee found with ID ${id}. Fill in the name by hand.`};
    if (names.size > 1) return {found: false, reason: `ID ${id} is on lines with different names in Employee Master. Fill in the name by hand.`};
    return {found: true, person: {employeeId: people[0].employeeId, name: people[0].name, designation: people[0].designation}};
  }

  async function save(profile, input) {
    const submit = input?.submit === true, id = text(input?.id, 40);
    const fields = clean(input?.fields);
    return transaction(async db => {
      const scope = await siteIds(db, profile);
      const person = await employee(db, scope, fields.employeeId);
      // Employee Master's own details always win over what the form holds.
      Object.assign(fields, {employeeId: person.employeeId, employeeName: person.name, designation: person.designation, department: person.department, location: person.site});
      if (person.joiningDate) fields.dateOfJoining = person.joiningDate;
      let row = null;
      if (id) {
        row = (await db.query(`SELECT ${COLUMNS} FROM hr_probation_evaluations e WHERE e.id::text=$1 FOR UPDATE OF e`, [id])).rows[0];
        if (!row || !inScope(scope, row.siteId)) throw fail('No such probation evaluation.', 404);
        if (row.number !== person.number) throw fail('The employee of a saved evaluation cannot be changed. Start a new evaluation.', 409);
        if (row.status === 'CLOSED') throw fail(`${formNo(row.formNo, iso(row.addedAt))} is verified by HR and closed. It cannot be changed.`, 409);
        if (Number(input?.version) !== row.version) throw fail('This evaluation was changed by someone else while it was open here. Open it again from the register.', 409);
        if (!submit && row.status !== 'DRAFT') throw fail('This evaluation is already submitted. Press Submit evaluation to save the changes.', 409);
      } else {
        if (person.left) throw fail(`${person.name} is ${person.status} in Employee Master: no new evaluation.`, 409);
        const other = (await db.query(`SELECT form_no,added_at FROM hr_probation_evaluations WHERE employee_number=$1 AND status<>'CLOSED' FOR UPDATE`, [person.number])).rows[0];
        if (other) throw fail(`An evaluation of ${person.name} is already in progress (${formNo(other.form_no, iso(other.added_at))}). Open it from the register.`, 409);
      }
      if (submit) {
        const problems = validate(fields);
        if (problems.length) throw fail(problems.length === 1 ? problems[0] : `${problems[0]} (and ${problems.length - 1} more)`, 400, {problems});
      }
      const d = derive(fields), status = !submit ? 'DRAFT' : d.verified ? 'CLOSED' : 'OPEN';
      const day = value => isDay(value) ? value : null;
      const values = [person.employeeId, person.name, person.siteId || null, person.site, person.department, person.designation, status, JSON.stringify(fields), d.total,
        d.recommendation, d.final.rec, submit ? d.finalStatus : 'Draft', day(d.due), day(d.finalEffective), day(d.finalExtendedUpto), String(profile.actor || '')];
      let saved;
      if (row) saved = (await db.query(`UPDATE hr_probation_evaluations e SET employee_id=$2,name=$3,site_id=$4,site=$5,department=$6,designation=$7,status=$8,fields=$9,total_score=$10,
          recommendation=$11,final_decision=$12,final_status=$13,due_date=$14,effective_date=$15,extended_upto=$16,saved_by=$17,saved_at=now(),version=e.version+1,
          submitted_by=CASE WHEN $18 AND e.submitted_at IS NULL THEN $17 ELSE e.submitted_by END,submitted_at=CASE WHEN $18 AND e.submitted_at IS NULL THEN now() ELSE e.submitted_at END
          WHERE e.id=$1 RETURNING ${COLUMNS}`, [row.id, ...values, submit])).rows[0];
      else saved = (await db.query(`INSERT INTO hr_probation_evaluations AS e(id,employee_number,employee_id,name,site_id,site,department,designation,status,fields,total_score,
          recommendation,final_decision,final_status,due_date,effective_date,extended_upto,added_by,saved_by,submitted_by,submitted_at)
          VALUES($1,$18,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17,CASE WHEN $19 THEN $17 END,CASE WHEN $19 THEN now() END) RETURNING ${COLUMNS}`,
        [randomUUID(), ...values, person.number, submit])).rows[0];
      const out = shape(saved);
      const action = !submit ? 'SAVE_DRAFT' : status === 'CLOSED' ? 'CLOSE' : !row || row.status === 'DRAFT' ? 'SUBMIT' : 'UPDATE';
      await audit(db, profile.actor, action, saved.id, {no: out.no, employeeId: person.employeeId, name: person.name, site: person.site, total: d.total,
        recommendation: d.recommendation, finalDecision: d.final.rec, finalStatus: out.finalStatus, hrStatus: fields.hrStatus, letterRef: fields.letterRef});
      return {saved: true, evaluation: {...out, fields}};
    });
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

  return {
    /**
     * GET /api/probation → the evaluations of the login's sites, newest first.
     * ?find=<Employee ID>&kind=employee|appraiser|hod|director|hr → that person from Employee Master.
     * ?id=<evaluation> → one evaluation with its boxes.
     */
    async probation(profile, params) {
      access(profile);
      if (params.get('find') !== null) return find(profile, params);
      const scope = await siteIds(pool, profile);
      if (params.get('id') !== null) {
        const row = (await pool.query(`SELECT ${COLUMNS},e.fields FROM hr_probation_evaluations e WHERE e.id::text=$1`, [text(params.get('id'), 40)])).rows[0];
        if (!row || !inScope(scope, row.siteId)) throw fail('No such probation evaluation.', 404);
        const {fields, ...rest} = row;
        return {evaluation: {...shape(rest), fields: clean(fields)}};
      }
      const {rows} = await pool.query(`SELECT ${COLUMNS} FROM hr_probation_evaluations e WHERE ($1::uuid[] IS NULL OR e.site_id=ANY($1)) ORDER BY e.saved_at DESC LIMIT ${LIST_LIMIT}`, [scope]);
      return {today: today(), evaluations: rows.map(shape)};
    },
    /** POST /api/probation {action: 'save', id?, version?, fields, submit} or {action: 'delete', id}. */
    async probationAction(profile, input) {
      access(profile);
      const action = text(input?.action, 20);
      if (action === 'save') return save(profile, input);
      if (action === 'delete') return remove(profile, input);
      throw fail('Unknown action.');
    }
  };
}
export {FIELDS, MASTER_FIELDS};

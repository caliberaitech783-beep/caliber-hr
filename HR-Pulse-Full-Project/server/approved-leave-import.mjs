/* Leave requests › Import approved leave (owner, 1 Dec 2026, with "Leave Details Majri OB Nov-26.xlsx": "make the leave as
 * working ... it should reflect it in roaster and should reflect the salary also", "this are paid leave"). Asked, he chose
 * "Pay as working" (every day of the leave is a paid day, without the earned leave balance) and "Already approved" (the
 * site's sheet is the approval; no HOD / Directors / Regional HR route).
 *
 * The browser reads the workbook and sends its lines; nothing it says about the employee is trusted. Each line is placed
 * as the OD import places it (od-import.mjs): the Employee ID (CMPL123 = CMLL123 = 123) among the joined employees and the
 * Employee Master lines of the login's sites, a joined employee first; Site decides when the ID is at two sites; an
 * Employee name that is another person is refused.
 *   - check: the lines that can be imported with the person's details, and the reason for the rest.
 *   - apply: the chosen lines are placed again and saved together (all or nothing) as leave requests with status APPROVED,
 *     `paidAsWorking: 'Yes'`, the file name and who imported them; audit IMPORT_APPROVED per leave.
 * The request keeps the person's own record id as `employeeId`, the form the roster, the Final Report and Pulse-II read
 * (attendance-register.mjs, mis-leave-od.mjs). Pulse-II pays a `paidAsWorking` leave as L without its leave balance. */
import {randomUUID} from 'node:crypto';
import {requestEmployeeLookups} from './request-employees.mjs';
import {employeeNumber,typedIdProblem} from './employee-number.mjs';
import {odDate,placeOdEmployee} from './od-import.mjs';

export const LEAVE_IMPORT_LIMIT = 500;
/** One imported leave covers at most this many days (Pulse-II's Leave Master allows 92). */
export const LEAVE_IMPORT_MAX_DAYS = 92;
const text = value => value === null || value === undefined ? '' : String(value).trim();
const dayCount = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1;

/** What a line asks for, or the reason it cannot be read. Pure: no employee yet. */
export function readLeaveLine(line) {
  const fromDate = odDate(line.fromDate), toDate = odDate(line.toDate || line.fromDate);
  const wanted = {employeeCode: text(line.employeeId), employeeName: text(line.employeeName), site: text(line.site), fromDate, toDate,
    days: text(line.days), reason: text(line.reason).replace(/\s+/g, ' ').slice(0, 300), department: text(line.department), designation: text(line.designation),
    company:text(line.company),leaveType:text(line.leaveType),period:text(line.period),halfDay:text(line.halfDay),chargeHandedOverTo:text(line.chargeHandedOverTo).slice(0,300),
    excelFields:Object.fromEntries(Object.entries(line.fields&&typeof line.fields==='object'?line.fields:{}).slice(0,100).map(([key,value])=>[text(key).slice(0,120),text(value).slice(0,500)]).filter(([key,value])=>key&&value))};
  if (!wanted.employeeCode) return {wanted, reason: 'No Employee ID'};
  if (typedIdProblem(wanted.employeeCode) || !employeeNumber(wanted.employeeCode)) return {wanted, reason: `Employee ID ${wanted.employeeCode} is not a number`};
  if (!fromDate) return {wanted, reason: text(line.fromDate) ? `From date "${text(line.fromDate)}" is not a date` : 'No From date'};
  if (!toDate) return {wanted, reason: `To date "${text(line.toDate)}" is not a date`};
  if (toDate < fromDate) return {wanted, reason: 'To date is before From date'};
  const count = dayCount(fromDate, toDate);
  if (count > LEAVE_IMPORT_MAX_DAYS) return {wanted, reason: `One leave can cover up to ${LEAVE_IMPORT_MAX_DAYS} days`};
  // The sheet's own day count (Approved Leave) must be the days between the dates: a mismatch is a typing mistake.
  if (wanted.days && Number(wanted.days) !== count) return {wanted, reason: `Approved days ${wanted.days} is not the ${count} days from ${fromDate} to ${toDate}`};
  wanted.count = count;
  return {wanted};
}

const overlaps = (a, b) => a.fromDate <= b.toDate && b.fromDate <= a.toDate;

/** Places every line. `db` reads; `service` gives requestPreview (the person's details as Apply Leave shows them). */
export async function placeLeaveLines(db, service, profile, scope, lines) {
  const joined = (await db.query(`SELECT r.id::text AS id,r.code,r.name,r.data->>'siteId' AS site_id FROM hr_records r
    WHERE r.kind='employees' AND r.status IN ('ACTIVE','APPROVED') AND ($1::text[] IS NULL OR r.data->>'siteId'=ANY($1))`, [scope])).rows;
  const people = await requestEmployeeLookups(db, scope, joined);
  const sites = (await db.query(`SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND ($1::text[] IS NULL OR id::text=ANY($1))`, [scope])).rows;
  const read = lines.map((line, index) => ({line: Number(line?.line) || index + 2, ...readLeaveLine(line || {})}));
  for (const item of read) if (!item.reason) Object.assign(item, placeOdEmployee(item.wanted, people, sites));
  const ids = [...new Set(read.filter(item => item.person).map(item => String(item.person.id)))];
  const existing = ids.length ? (await db.query(`SELECT code,status,data->>'employeeId' AS employee_id,data->>'fromDate' AS from_date,
      coalesce(nullif(data->>'toDate',''),data->>'fromDate') AS to_date FROM hr_records
    WHERE kind='leaveRequests' AND status IN ('PENDING','APPROVED') AND data->>'employeeId'=ANY($1::text[])`, [ids])).rows : [];
  const previews = new Map(), taken = [];
  for (const item of read) {
    if (!item.person) continue;
    const id = String(item.person.id), dates = {fromDate: item.wanted.fromDate, toDate: item.wanted.toDate};
    const clash = existing.find(row => row.employee_id === id && overlaps(dates, {fromDate: row.from_date, toDate: row.to_date}));
    if (clash) { item.reason = `Already has leave ${clash.code} (${clash.status}) on these dates`; continue; }
    const twin = taken.find(other => other.id === id && overlaps(dates, other));
    if (twin) { item.reason = `Line ${twin.line} of the file already has a leave of this employee on these dates`; continue; }
    if (!previews.has(id)) previews.set(id, await service.requestPreview(profile, new URLSearchParams({kind: 'leaveRequests', employeeId: id})).catch(error => ({error: error.message})));
    const preview = previews.get(id);
    if (preview.error) { item.reason = preview.error; continue; }
    const site = sites.find(s => s.id === String(preview.employee.siteId));
    item.data = {
      employeeId: id, employeeName: preview.employee.name, empCode: item.person.code, companyId: preview.employee.companyId || '', siteId: preview.employee.siteId,
      department: preview.employee.department || item.wanted.department, designation: preview.employee.designation || item.wanted.designation,
      fromDate: item.wanted.fromDate, toDate: item.wanted.toDate, days: item.wanted.count, halfDay: 'No',
      name: item.wanted.reason || 'Approved leave (Excel import)', chargeHandedOverTo:item.wanted.chargeHandedOverTo,
      leaveTypeId: '', policyId: '', periodId: '', paidAsWorking: 'Yes',lockedImport:'Yes',
      ...(item.wanted.company?{importedCompany:item.wanted.company}:{}),...(item.wanted.leaveType?{importedLeaveType:item.wanted.leaveType}:{}),
      ...(item.wanted.period?{importedPeriod:item.wanted.period}:{}),...(item.wanted.halfDay?{importedHalfDay:item.wanted.halfDay}:{}),
      ...(Object.keys(item.wanted.excelFields).length?{importedExcelFields:item.wanted.excelFields}:{}),
    };
    item.show = {siteName: site?.name || ''};
    taken.push({id, line: item.line, ...dates});
  }
  return read;
}

const answer = item => item.reason
  ? {line: item.line, ok: false, reason: item.reason, employeeCode: item.wanted.employeeCode, employeeName: item.wanted.employeeName || item.person?.name || '', site: item.wanted.site}
  : {line: item.line, ok: true, employeeCode: item.data.empCode, employeeName: item.data.employeeName, site: item.show.siteName, department: item.data.department,
    designation: item.data.designation, fromDate: item.data.fromDate, toDate: item.data.toDate, days: item.data.days, reason: item.data.name};

/** POST /api/leave-import {lines, apply, fileName}. `transaction(fn)` runs fn(db) in one database transaction. */
export async function importApprovedLeave({pool, transaction, service, profile, scope, body}) {
  const lines = body?.lines;
  if (!Array.isArray(lines) || !lines.length || lines.length > LEAVE_IMPORT_LIMIT) throw Object.assign(new Error(`Import 1–${LEAVE_IMPORT_LIMIT} leave lines`), {status: 400});
  if (body.apply !== true) return {lines: (await placeLeaveLines(pool, service, profile, scope, lines)).map(answer)};
  const fileName = text(body.fileName).slice(0, 200);
  return transaction(async db => {
    // One import at a time: two imports of the same file cannot both pass the overlap check.
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr-approved-leave-import']);
    const placed = await placeLeaveLines(db, service, profile, scope, lines);
    const held = placed.filter(item => item.reason).map(item => ({line: item.line, reason: item.reason}));
    if (held.length) return {imported: 0, codes: [], held};
    const at = new Date().toISOString(), codes = [];
    for (const item of placed) {
      const code = 'LR-' + randomUUID().slice(0, 18);
      const data = {...item.data, code, importedFrom: fileName, importedBy: profile.actor, importedAt: at};
      const row = (await db.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'leaveRequests',$2,$3,$4,'APPROVED',$5,$5) RETURNING id,code`,
        [randomUUID(), code, data.name, data, profile.actor])).rows[0];
      await db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [profile.actor, 'IMPORT_APPROVED', 'leaveRequests', row.id,
        {code, file: fileName, line: item.line, employee: data.empCode, from: data.fromDate, to: data.toDate, days: data.days, paidAsWorking: true}]);
      codes.push(row.code);
    }
    return {imported: codes.length, codes, held: []};
  });
}

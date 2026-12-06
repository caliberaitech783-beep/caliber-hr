/* OD requests: Import Excel (owner, 1 Dec 2026: "i need import nad export option" for OD requests).
 *
 * The browser reads the workbook and sends its lines; nothing it says about the employee is trusted. Each line is placed
 * here: the Employee ID (CMPL123 = CMLL123 = 123) among the joined employees and the Employee Master lines of the login's
 * sites (a joined employee first, as the Apply OD picker), the dates, and the approval route the OD would take.
 *   - check: the lines that can be imported, with the details the Apply OD form would fill, and the reason for the rest.
 *   - apply: the chosen lines are placed again, then each is saved and submitted exactly as Apply OD › Submit for approval
 *     does (service.save + service.submit), so it enters the normal OD route (HOD → Regional HR) and is never approved here.
 *     A line whose submit is refused stays a draft in the list with the reason.
 * The request keeps the employee's own record id as `employeeId` (joined employee or Employee Master line), the form that
 * the roster and Pulse-II read (mis-leave-od.mjs). */
import {requestEmployeeLookups} from './request-employees.mjs';
import {employeeNumber,samePerson,typedIdProblem} from './employee-number.mjs';
import {OD_DUTY_TYPES} from './vtc-duty.mjs';

export const OD_IMPORT_LIMIT = 500;
const text = value => value === null || value === undefined ? '' : String(value).trim();
const fold = value => text(value).toLowerCase().replace(/[^a-z0-9]/g, '');
// Excel, Employee Master and Site Master use different labels for the same mines.
// Keep the selected site's UUID as the security boundary; this key only resolves a
// typed Excel label against that already-authorized site.
export const odSiteKey = value => {
  const key = text(value).toLowerCase().replace(/[()]/g, ' ').replace(/\b(?:ob|oc)\b/g, 'oc').replace(/\s+/g, ' ').trim();
  if (/^dhoptala oc(?: 2nd)?$/.test(key) || fold(value) === 'wcldhoptala') return 'wcl-dhoptala';
  if (/^(?:gauri|gouri) (?:pauni|pouni) oc(?: 2nd)?$/.test(key) || /^wclgauripauni?$/.test(fold(value)) || fold(value) === 'wclgauri') return 'wcl-gauri-pauni';
  return fold(key);
};
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];

/** A date as typed in the sheet: 2026-12-01, 01-12-2026, 01/12/2026, 01.12.2026 or 1 Dec 2026. '' when it is not a real date. */
export function odDate(value) {
  const raw = text(value).replace(/T.*$/, '');
  let y, m, d, match;
  if ((match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, m, d] = match;
  else if ((match = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, m, y] = match;
  else if ((match = raw.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]+(\d{4})$/))) {
    const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase());
    if (month < 0) return '';
    [d, m, y] = [match[1], String(month + 1), match[3]];
  } else return '';
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const date = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
}

/** The duty type a line asks for: blank is On duty; "VTC" is VTC training. null when it is neither. */
export function odDutyType(value) {
  const typed = fold(value);
  if (!typed || typed === 'onduty' || typed === 'od') return OD_DUTY_TYPES[0];
  if (typed === 'vtc' || typed === 'vtctraining') return OD_DUTY_TYPES[1];
  return null;
}

/** What a line asks for, or the reason it cannot be read. Pure: no employee yet. */
export function readOdLine(line) {
  const fromDate = odDate(line.fromDate), toDate = odDate(line.toDate || line.fromDate), dutyType = odDutyType(line.dutyType);
  const wanted = {
    employeeCode: text(line.employeeId), employeeName: text(line.employeeName), site: text(line.site),
    dutyType, fromDate, toDate, vtcCentre: text(line.vtcCentre), visitLocation: text(line.visitLocation),
    purpose: text(line.purpose), authorityName: text(line.authorityName), reportingTo: text(line.reportingTo),
    department: text(line.department), designation: text(line.designation),
  };
  if (!wanted.employeeCode) return {wanted, reason: 'No Employee ID'};
  if (typedIdProblem(wanted.employeeCode) || !employeeNumber(wanted.employeeCode)) return {wanted, reason: `Employee ID ${wanted.employeeCode} is not a number`};
  if (!fromDate) return {wanted, reason: text(line.fromDate) ? `From date "${text(line.fromDate)}" is not a date` : 'No From date'};
  if (!toDate) return {wanted, reason: `To date "${text(line.toDate)}" is not a date`};
  if (toDate < fromDate) return {wanted, reason: 'To date is before From date'};
  if (!dutyType) return {wanted, reason: 'Duty type must be On duty or VTC training'};
  if (dutyType === OD_DUTY_TYPES[1] && !wanted.vtcCentre) return {wanted, reason: 'Write the VTC centre / course for VTC training'};
  if (!wanted.visitLocation) return {wanted, reason: 'No Place to visit'};
  if (!wanted.purpose) return {wanted, reason: 'No Purpose'};
  return {wanted};
}

/** The person a line names among `people` ({id,code,name,site_id}), in `sites` ({id,code,name}) the login may use. */
export function placeOdEmployee(wanted, people, sites) {
  let candidates = sites;
  if (wanted.site) {
    // An explicit name/code wins. Only use aliases when the typed label is not exact.
    const exact = sites.filter(s => fold(s.name) === fold(wanted.site) || fold(s.code) === fold(wanted.site));
    const wantedSite = odSiteKey(wanted.site);
    candidates = exact.length ? exact : sites.filter(s => odSiteKey(s.name) === wantedSite || odSiteKey(s.code) === wantedSite);
    if (!candidates.length) return {reason: `Site ${wanted.site} is not one of your sites`};
  }
  const number = employeeNumber(wanted.employeeCode);
  const allowed = new Set(candidates.map(s => String(s.id)));
  // Duplicate site aliases are resolved by the employee's actual authorized posting,
  // never Site Master's row order. Multiple employee matches remain ambiguous.
  const found = people.filter(p => employeeNumber(p.code) === number && allowed.has(String(p.site_id)));
  if (!found.length) return {reason: `Employee ID ${wanted.employeeCode} is not in Employee Master${wanted.site ? ' at ' + candidates.map(s => s.name).join(' / ') : ' in your sites'} (or has left)`};
  if (found.length > 1) {
    const where = found.map(p => {const site=sites.find(s => String(s.id) === String(p.site_id));return site ? `${site.name}${wanted.site&&site.code?' ['+site.code+']':''}` : 'another site';}).join(', ');
    return {reason: `Employee ID ${wanted.employeeCode} is on ${found.length} lines (${where}): ${wanted.site?'fill the exact Site name or code':'fill the Site column'}`};
  }
  const person = found[0];
  if (wanted.employeeName && !samePerson(wanted.employeeName, person.name)) return {reason: `Employee ID ${wanted.employeeCode} is ${person.name} in Employee Master, not ${wanted.employeeName}`};
  return {person};
}

const overlaps = (a, b) => a.fromDate <= b.toDate && b.fromDate <= a.toDate;

/** Places every line. `service` gives requestPreview (the details and route Apply OD shows). */
export async function placeOdLines(pool, service, profile, scope, lines) {
  const joined = (await pool.query(`SELECT r.id::text AS id,r.code,r.name,r.data->>'siteId' AS site_id FROM hr_records r
    WHERE r.kind='employees' AND r.status IN ('ACTIVE','APPROVED') AND ($1::text[] IS NULL OR r.data->>'siteId'=ANY($1))`, [scope])).rows;
  const people = await requestEmployeeLookups(pool, scope, joined);
  const sites = (await pool.query(`SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND ($1::text[] IS NULL OR id::text=ANY($1))`, [scope])).rows;
  const read = lines.map((line, index) => ({line: Number(line?.line) || index + 2, ...readOdLine(line || {})}));
  for (const item of read) if (!item.reason) Object.assign(item, placeOdEmployee(item.wanted, people, sites));
  const ids = [...new Set(read.filter(item => item.person).map(item => String(item.person.id)))];
  const existing = ids.length ? (await pool.query(`SELECT code,status,data->>'employeeId' AS employee_id,data->>'outDutyDate' AS from_date,
      coalesce(nullif(data->>'toDate',''),data->>'outDutyDate') AS to_date FROM hr_records
    WHERE kind='outDutyRequests' AND status NOT IN ('CANCELLED','REJECTED','INACTIVE') AND data->>'employeeId'=ANY($1::text[])`, [ids])).rows : [];
  const previews = new Map();
  const taken = [];
  for (const item of read) {
    if (!item.person) continue;
    const id = String(item.person.id), dates = {fromDate: item.wanted.fromDate, toDate: item.wanted.toDate};
    const clash = existing.find(row => row.employee_id === id && overlaps(dates, {fromDate: row.from_date, toDate: row.to_date}));
    if (clash) { item.reason = `Already has OD ${clash.code} (${clash.status}) on these dates`; continue; }
    const twin = taken.find(other => other.id === id && overlaps(dates, other));
    if (twin) { item.reason = `Line ${twin.line} of the file already has an OD of this employee on these dates`; continue; }
    if (!previews.has(id)) previews.set(id, await service.requestPreview(profile, new URLSearchParams({kind: 'outDutyRequests', employeeId: id})).catch(error => ({error: error.message})));
    const preview = previews.get(id);
    if (preview.error) { item.reason = preview.error; continue; }
    if (!preview.route) { item.reason = preview.routeNote || 'The OD approval route is not set for this employee'; continue; }
    const department = item.wanted.department || preview.employee.department, designation = item.wanted.designation || preview.employee.designation;
    if (!department || !designation) { item.reason = `Employee Master has no ${department ? 'designation' : 'department'} for this person: fill the ${department ? 'Designation' : 'Department'} column`; continue; }
    const site = sites.find(s => s.id === String(preview.employee.siteId));
    item.data = {
      name: preview.employee.name, employeeId: id, companyId: preview.employee.companyId || '', designation, department,
      siteId: preview.employee.siteId, dutyType: item.wanted.dutyType, outDutyDate: item.wanted.fromDate, toDate: item.wanted.toDate,
      vtcCentre: item.wanted.dutyType === OD_DUTY_TYPES[1] ? item.wanted.vtcCentre : '', purpose: item.wanted.purpose,
      visitLocation: item.wanted.visitLocation, authorityName: item.wanted.authorityName,
      authoritySignature: item.wanted.reportingTo || preview.employee.reportingTo || '', employeeSignature: '', signatureDate: '',
    };
    item.show = {employeeCode: item.person.code, siteName: site?.name || '', route: preview.route.join(' → ')};
    taken.push({id, line: item.line, ...dates});
  }
  return read;
}

const answer = item => item.reason
  ? {line: item.line, ok: false, reason: item.reason, employeeCode: item.wanted.employeeCode, employeeName: item.wanted.employeeName || item.person?.name || '', site: item.wanted.site}
  : {line: item.line, ok: true, employeeCode: item.show.employeeCode, employeeName: item.data.name, site: item.show.siteName,
    department: item.data.department, designation: item.data.designation, dutyType: item.data.dutyType, fromDate: item.data.outDutyDate,
    toDate: item.data.toDate, visitLocation: item.data.visitLocation, purpose: item.data.purpose, authorityName: item.data.authorityName,
    reportingTo: item.data.authoritySignature, route: item.show.route};

/** POST /api/od-import {lines, apply}. */
export async function importOutDuty({pool, service, profile, scope, body}) {
  const lines = body?.lines;
  if (!Array.isArray(lines) || !lines.length || lines.length > OD_IMPORT_LIMIT) throw Object.assign(new Error(`Import 1–${OD_IMPORT_LIMIT} OD lines`), {status: 400});
  const selectedSite = text(body?.siteId);
  if (!UUID.test(selectedSite)) throw Object.assign(new Error('Select Site / Office before importing OD requests'), {status: 400});
  if (scope !== null && !scope.map(String).includes(selectedSite)) throw Object.assign(new Error('The selected site is outside your access'), {status: 403});
  const allowed = (await pool.query("SELECT 1 FROM hr_records WHERE kind='sites' AND id::text=$1 AND status IN ('ACTIVE','APPROVED')", [selectedSite])).rowCount;
  if (!allowed) throw Object.assign(new Error('The selected Site / Office is inactive or unavailable'), {status: 400});
  const placed = await placeOdLines(pool, service, profile, [selectedSite], lines);
  if (body.apply !== true) return {lines: placed.map(answer)};
  const submitted = [], drafts = [], held = [];
  for (const item of placed) {
    if (item.reason) { held.push({line: item.line, reason: item.reason}); continue; }
    let row;
    try { row = await service.save(profile, 'outDutyRequests', item.data); }
    catch (error) { held.push({line: item.line, reason: error.message}); continue; }
    try { await service.submit(profile, 'outDutyRequests', row.id, row.version); submitted.push({line: item.line, code: row.code}); }
    catch (error) { drafts.push({line: item.line, code: row.code, reason: error.message}); }
  }
  return {submitted: submitted.length, codes: submitted.map(x => x.code), drafts, held};
}

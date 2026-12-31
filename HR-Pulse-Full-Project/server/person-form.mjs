/* The employee's form in the HR Analytics side panel (owner, 21 Dec 2026, on a Tipper Driver opened from Driver Master
   Details: "the joining form should get directly opened here … Designation, UAN, Bank Details, VTC, PAN, Reference By
   all this option should be shown and it should be editable and it should be directly shown into employee master after
   saving from here"; shown Person-Form-Preview.html with seven questions and a suggested answer each, "Yes, build it").

   One short form for everyone, opened with the person's card:
     GET  person-form?person=<id>            → the values on record and the versions they were read at
     POST person-form {person,line,form,fields} → saves the boxes that changed

   Who: a login that may edit Employee Master (its menus, and Edit on Employee Master › Employee Master in User Access),
   for a person at a site of the login. Any other login keeps "On record / Missing" on the card and never gets a number.

   Where it is written, which is where the Employee Master and the Dashboard read it:
   - a person with a joining form: the form's own headings (Designation *, UAN, PAN No., Bank Name, IFSC Code, Branch
     Name, New Account No, VT Certificate No., VTC Valid Upto, Reference Type, Reference Name), saved as Update Existing
     Employee saves them (service.mjs writeJoinedFromMaster: its checks, version, audit, Pulse-II's change feed);
   - a person with an Excel line: designation and the bank on the line itself; UAN, PAN, VTC and the reference as an
     Edit of the workbook column (sourceOverrides), under the column the line's workbook already uses, else the
     Employee Master tab's own column. Department, Employee category and Working hours (added 21 Dec 2026) are on the
     line itself; Resident is a workbook column (RESIDENT). Camp / Non-Camp of the mess is not changed by Resident here.
   A person with both gets both, so the two never disagree. The audit says who changed what (PERSON_FORM_SAVED; bank,
   UAN and PAN by name only, never the number), and a changed bank account is told to the Directors by the Audit Trail
   as any bank change is. A box that holds a value cannot be emptied here.

   Saved only after the RHR's OTP (owner, 21 Dec 2026, on this form: "while updating the employee data here also i need
   otp to rhr who are vinodpinjarkar for NCL and viratsingh for WCL"; shown Person-Form-OTP-Preview.html with seven
   questions and a suggested answer each, "Yes, build it"). This replaces "No approval and no OTP" of the first build.
     POST person-form {person,line,form,fields[,send]} → keeps the change in the waiting list (hr_person_form_requests);
                                                          send: also asks the OTP for it at once
     GET  person-form?waiting=1                        → the changes waiting at the login's sites and the OTPs out
     POST person-form {action:'send',ids}              → one OTP for the ticked changes, a list for each RHR (60 at most)
     POST person-form {action:'verify',batch,otp}      → right OTP: each employee is checked again and saved
     POST person-form {action:'cancel',batch}          → the OTP stops working; the changes stay in the waiting list
     POST person-form {action:'remove',id}             → the change leaves the waiting list
     POST person-form {action:'check',person,fields}   → the typed numbers that another employee already holds; changes nothing
   Nothing is written to the Employee Master before the right OTP. RHR: the Regional HR of the site's region
   (site-staff-routing.mjs); a site of no region sends it to both. The OTP: six digits, 15 minutes, five wrong tries, one
   request a minute for a login, single use, kept only as a hash; entered by whoever asked or by the RHR it was sent to.
   At the OTP an employee whose boxes changed meanwhile is named and stays in the list; the rest are saved. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {isProjectManager} from './pm-access.mjs';
import {effective, refusal, routeNeed} from './user-access-catalog.mjs';
import {loadPeople, isoDate, needsLicence} from './dashboard-data.mjs';
import {reportBankDetails, bankLockProblem, bankLocks, registerJoiningDate, JOINING_DATE_KEYS} from './employee-master-register.mjs';
import {SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {PERSON_FORM_RHR, PERSON_FORM_SITE_HR, mobileOf, officeRhr, personFormSiteHr} from './person-form-approvers.mjs';
import {mainBotConnected, queueTelegram} from './telegram.mjs';
import {currentWorkingHours, hoursLabel, loadWorkingHours, normalizeWorkingHours, workingHoursProblem} from './working-hours.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = value => value === null || value === undefined ? '' : String(value).trim();
const sourceKey = label => String(label).toUpperCase().replace(/[^A-Z0-9]/g, '');
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const showDay = day => ISO.test(day || '') ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';

import {PERSON_FORM_FIELDS, REFERENCE_TYPES, RESIDENT_TYPES, MARITAL_TYPES, SKILL_TYPES, ACCOMMODATION_TYPES, LOCAL_TYPES, CASTE_TYPES, POLICE_VERIFICATION_TYPES, YES_NO, BLOOD_GROUPS,
  hasReferenceType, placeholder, heldValue, MANDATORY_FIELDS, SENSITIVE_FIELDS as SENSITIVE, cleanPersonField, listed, pairProblems, PAIRED_FIELDS, DUPLICATE_FIELDS, duplicateKey, LOCKED_FIELDS, joiningProblem} from './person-form-fields.mjs';
export {PERSON_FORM_FIELDS, REFERENCE_TYPES, RESIDENT_TYPES, MANDATORY_FIELDS, cleanPersonField} from './person-form-fields.mjs';
/* Working hours as the Working Hour Master names them ("12", "12 hrs" → "12 hours"); anything else as written. */
const hoursShown = value => { const m = text(value).toLowerCase().match(/^0?(\d{1,2})(?:\.0+)?\s*(?:h|hr|hrs|hour|hours)?\.?$/); return m && Number(m[1]) >= 1 && Number(m[1]) <= 24 ? hoursLabel(Number(m[1])) : text(value); };

/** May this login open and save the form? Employee Master's Edit, in the menus and in User Access. */
export function mayEditPerson(profile) {
  const menus = grantedMenus(profile);
  if (!menus.has('Employee Master') || !menus.has('Master Configuration') || isProjectManager(profile)) return false;
  return !profile?.userAccess || !refusal(profile.userAccess.cells, routeNeed('POST', '/api/person-form', {}));
}

/** What the boxes hold now, from the joining form (first) and the Excel line: {values, keys: the workbook column each source box is written under}. */
export function personFormValues(line, form) {
  const office = form?.data?.officeData && typeof form.data.officeData === 'object' ? form.data.officeData : {}, data = line?.data || {};
  const src = {}, over = {};
  for (const source of Array.isArray(data.sources) ? data.sources : []) for (const pair of Array.isArray(source?.fields) ? source.fields : []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const key = sourceKey(pair[0]), value = text(pair[1]);
    if (key && value && !src[key]) src[key] = value;
  }
  for (const [key, value] of Object.entries(data.sourceOverrides && typeof data.sourceOverrides === 'object' ? data.sourceOverrides : {})) if (text(value)) over[sourceKey(key)] = text(value);
  const bank = line ? reportBankDetails(data) : {}, values = {}, keys = {};
  for (const [field, spec] of Object.entries(PERSON_FORM_FIELDS)) {
    let value = '';
    for (const heading of spec.office) if (!value) value = text(office[heading]);
    // The name as the Employee Master lists it: the record's own name, not a workbook's.
    if (field === 'name') value = form ? text(form.name) || value : text(line?.name) || text(data.name);
    // The date of joining as the Employee Master shows it: an Edit of the line first (registerJoiningDate).
    if (field === 'joiningDate' && !value && !text(form?.data?.joiningDate) && line) value = registerJoiningDate({uploaded: text(data.joiningDate), overrides: over, written: JOINING_DATE_KEYS.map(key => src[key]).filter(Boolean)}).date;
    if (field === 'designation' && form) value = text(form.data?.designationTitle) || value || text(form.designation);
    // As the Employee Master lists a joined employee: the department master's name first, the form's own category last.
    if (field === 'department' && form) value = text(form.department) || value;
    if (!value && spec.core && form) value = text(form.data?.[spec.core]);
    if (!value && spec.officeFirst) value = text(office[spec.officeFirst]).split('|')[0].trim();
    if (!value && spec.line) value = text(spec.line in bank ? bank[spec.line] : data[spec.line]);
    if (spec.source) {
      const used = spec.source.find(key => over[key]) || spec.source.find(key => src[key]);
      keys[field] = spec.own ? spec.source[0] : used || spec.source[0];
      if (!value && used) value = over[used] || src[used];
    }
    // A word the box does not hold itself is read from where the Employee Master already has it (Resident, the mess's Camp / Non-Camp, the HPC skill).
    if (spec.norm) {
      let read = spec.norm(value);
      if (!value) {
        for (const heading of spec.officeAlso || []) if (!read) read = spec.norm(office[heading]);
        if (!read && spec.lineAlso) read = spec.norm(data[spec.lineAlso]);
        for (const key of spec.also || []) if (!read) read = spec.norm(over[key] || src[key]);
      }
      value = read || value;
    }
    values[field] = spec.date ? isoDate(value) : spec.list ? (listed(spec.list, value) || value) : field === 'workingHours' ? hoursShown(value) : value;
  }
  return {values, keys};
}

/* Owner, 22 Dec 2026: an OTP is valid 1 hour (was 15 minutes); 5 wrong tries, then a new OTP; the RHR's one OTP takes any
   number of employees (was 60 at most): PERSON_OTP_MAX 0 means no limit. */
export const PERSON_OTP_MINUTES = 60, PERSON_OTP_TRIES = 5, PERSON_OTP_RESEND_SECONDS = 60, PERSON_OTP_MAX = 0;
/* The steps of a kept change (hr_person_form_requests.stage): SITE waits for the Site HR's OTP (one or many of his site with one OTP, 25 Dec 2026),
   RHR for the RHR's OTP (one or many), BACK was sent back with a reason and waits to be corrected and sent again. */
export const STAGE_SITE = 'SITE', STAGE_RHR = 'RHR', STAGE_BACK = 'BACK';
export const PERSON_OTP_SOURCE = 'HR Analytics person form (RHR OTP)';
/* The saves that make an Excel person approved, and from when: driver-master.mjs reads them from here. */
export const APPROVED_SOURCES = [PERSON_OTP_SOURCE, 'Update licence (RHR OTP)'], APPROVED_FROM = '2026-12-21T18:30:00Z';
const norm = value => String(value ?? '').trim().toLowerCase();
const UUID = /^[0-9a-f-]{36}$/i;
const otpHash = (id, otp) => createHash('sha256').update('person-form:' + id + ':' + otp).digest('hex');
/** The RHR who gets the OTP for a site: [{name,username}]. */
export function personFormRhr(siteCode) {
  const office = officeRhr(siteCode);
  if (office) return [{name: office.name, username: office.username}];
  const one = siteStaffRegionalHr(siteCode);
  return (one ? [one] : SITE_STAFF_REGIONAL_HR).map(r => ({name: r.name, username: r.username}));
}
/** The region of a site for the waiting list (25 Dec 2026): the region of its one RHR, so Nagpur CO is NCL and Lalpet and
    Chandrapur main office are WCL, as their OTPs go; a site of no region (both RHRs) is 'No region'. */
export function personFormRegion(siteCode) {
  const rhr = personFormRhr(siteCode);
  return rhr.length === 1 ? SITE_STAFF_REGIONAL_HR.find(one => one.username === rhr[0].username)?.region || 'No region' : 'No region';
}
/** Driver, Operator or Other staff, from the group the Dashboard reads of the designation (loadPeople). */
export const personFormGroup = person => person?.group === 'Drivers' ? 'Driver' : person?.group === 'Operators' ? 'Operator' : 'Other staff';
/** The first step of a change kept by this login at this site: the Site HR's OTP when a junior of the site fills it;
    straight to the RHR when the Site HR (or an RHR) fills it, or the site has no Site HR of its own (offices, Lalpet). */
export function firstStage(actor, siteCode, siteHrOf = personFormSiteHr) {
  const siteHr = siteHrOf(siteCode), who = norm(actor);
  if (!siteHr || norm(siteHr.username) === who || personFormRhr(siteCode).some(r => norm(r.username) === who)) return STAGE_RHR;
  return STAGE_SITE;
}
/* Owner, 29 Dec 2026 ("in the employee who are joined … the edit option for designation is still available … it should require
   the RHR OTP"; docs/Designation-Change-RHR-OTP-Preview.html, ten points, "Build all ten … a designation change needs only the
   RHR's OTP"): the Designation of an employee who has a joining form is locked. It is changed only with a reason, kept on the
   change itself (changes.designation.reason, no new column); a change of the designation alone goes straight to the RHR. */
export const DESIGNATION_REASON_MIN = 5, DESIGNATION_REASON_MAX = 200;
export const lockedDesignation = row => Boolean(row?.changes?.designation?.reason);
/** Does this designation change make a driver or operator of somebody who is not one by the designation on record? */
export const becomesDriver = change => /driver|operator/i.test(text(change?.to)) && !/driver|operator/i.test(text(change?.from));
const designationOf = row => lockedDesignation(row) ? {from: text(row.changes.designation.from), to: text(row.changes.designation.to), reason: row.changes.designation.reason} : null;
/* 31 Dec 2026, point 1: the same lock for the name and the date of joining. The reason is kept on the change itself. */
export const LOCK_WORDS = {designation: 'DESIGNATION CHANGE', name: 'NAME CHANGE', joiningDate: 'JOINING DATE CHANGE'};
/** The locked details a kept change holds: [{field, label, from, to, reason}], dates day first. */
export const lockedChanges = row => LOCKED_FIELDS.filter(field => row?.changes?.[field]?.reason).map(field => { const one = row.changes[field], day = value => PERSON_FORM_FIELDS[field].date ? showDay(text(value)) || text(value) : text(value);
  return {field, label: PERSON_FORM_FIELDS[field].label, from: day(one.from), to: day(one.to), reason: one.reason}; });
/* Point 2: everything is on record but no box was changed (only a scan or a first licence was missing). Such a request holds
   no change; the RHR's OTP approves the record as it stands and changes no detail. */
export const isFinal = row => Boolean(row?.changes) && !Object.keys(row.changes).length;
export const FINAL_WORDS = 'Final approval (no detail is changed)';
export const EXPIRED_WORDS = 'Driving licence expired';
/* A value as Telegram shows it: a bank, UAN or PAN number by its last 4 characters only. */
const told = (field, value) => !value ? '(blank)' : SENSITIVE.has(field) ? '••••' + String(value).slice(-4) : PERSON_FORM_FIELDS[field].date ? showDay(value) : value;
/** The parts of the RHR's message (Telegram takes 4,096 characters): the numbered employees, the OTP in the last part. */
export function personOtpMessages({rows, otp, requestedBy, minutes = PERSON_OTP_MINUTES, max = 3800, step = STAGE_RHR}) {
  // 29 Dec 2026: the designation changes of joined employees stand first, marked, so none passes unnoticed in a long list.
  rows = [...rows.filter(row => lockedChanges(row).length), ...rows.filter(row => !lockedChanges(row).length)];
  const site = step === STAGE_SITE, valid = minutes % 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
  const blocks = [(site ? '🧾 Employee details: your OTP as Site HR is needed (1st OTP)\n' : '🧾 Employee details: your OTP is needed\n') + `${rows.length} employee${rows.length === 1 ? '' : 's'} · asked by ${requestedBy}\n`,
    ...rows.map((row, index) => [`${index + 1}. ${row.employee_code} · ${row.employee_name} · ${row.site_name}`,
      ...(isFinal(row) ? ['   ✅ FINAL APPROVAL: every mandatory detail and scan is on record. No detail is changed.'] : []),
      ...Object.entries(row.changes).filter(([field]) => PERSON_FORM_FIELDS[field]).map(([field, change]) => (LOCK_WORDS[field] && change.reason ? `   ⚠ ${LOCK_WORDS[field]}\n` : '')
        + `   ${PERSON_FORM_FIELDS[field].label}: ${told(field, change.from)} → ${told(field, change.to)}` + (LOCK_WORDS[field] && change.reason ? `\n   Reason: ${change.reason}` : '')
        + (field === 'designation' && becomesDriver(change) ? '\n   ⚠ Becomes a driver / operator: the driving licence and its scan are entered after this OTP' : ''))].join('\n')),
    `\nOTP: ${otp}\nValid for ${valid}. Tell the OTP only if the list is right. ` + (site ? 'After your OTP the change goes to the RHR for his OTP; nothing changes in the Employee Master before that.' : 'Nothing changes in the Employee Master until it is entered in HR Pulse.')];
  const parts = []; let part = '';
  for (const block of blocks) { if (part && (part + '\n' + block).length > max) { parts.push(part); part = block; } else part = part ? part + '\n' + block : block; }
  parts.push(part);
  return parts.length > 1 ? parts.map((text, index) => `${text}\n\n(part ${index + 1} of ${parts.length})`) : parts;
}

/** deps: siteHr(code) → the Site HR of a site (person-form-approvers.mjs), hours() → the Working Hour Master's active hours; now(), people() → loadPeople's answer, saved() after the Employee Master changed, writeJoined (service.mjs writeJoinedFromMaster), notify(db,key,usernames,message). */
export function createPersonForm(pool, {now = () => Date.now(), people = () => loadPeople(pool), saved = () => {}, writeJoined, hours = () => loadWorkingHours(pool), siteHr: siteHrOf = personFormSiteHr, status: statusOf = null, scans = null, required = MANDATORY_FIELDS,
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt')} = {}) {
  const indiaDay = () => new Date(now() + 19_800_000).toISOString().slice(0, 10);
  const showTime = at => { const t = new Date(new Date(at).getTime() + 19_800_000).toISOString(); return `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}, ${t.slice(11, 16)}`; };
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => String(profile.name || profile.actor || '').trim().slice(0, 80);
  const keyOf = person => person.number ? 'n:' + person.number : 'id:' + person.id;
  const labelsOf = changes => isFinal({changes}) ? [FINAL_WORDS] : Object.keys(changes).filter(field => PERSON_FORM_FIELDS[field]).map(field => PERSON_FORM_FIELDS[field].label);
  const audit = (db, actor, action, id, detail) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, 'personForm', id, detail]);
  async function tx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }
  const editor = profile => { if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to open this form.', 403); };
  async function personOf(profile, id) {
    editor(profile);
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person) fail('This employee is not on the Employee Master any more.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This employee is not at a site assigned to your login.', 403);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, site, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
  }
  /** The two records of the person as they are now. */
  async function records(db, person, lock = '') {
    const line = person.source === 'register' ? (await db.query(`SELECT id::text AS id,version,name,data FROM hr_employee_master_register WHERE id::text=$1 ${lock}`, [person.id])).rows[0] : null;
    const formId = person.joinedId || (person.source === 'joining' ? person.id : '');
    const form = formId ? (await db.query(`SELECT e.id::text AS id,e.version,e.status,e.name,e.data,des.name AS designation,dep.name AS department FROM hr_records e
      LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
      LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=e.data->>'departmentId' WHERE e.id::text=$1 AND e.kind='employees' ${lock ? 'FOR UPDATE OF e' : ''}`, [formId])).rows[0] : null;
    if (!line && !form) fail('The Employee Master record of this employee was not found.', 404);
    return {line, form};
  }
  /** The OTPs that still work, by id. */
  const liveBatches = async db => new Map((await db.query(`SELECT * FROM hr_person_form_batches WHERE status='PENDING' AND expires_at>$1`, [new Date(now())])).rows.map(row => [row.id, row]));
  const batchView = (row, profile, count = row.people) => ({id: row.id, step: row.step || STAGE_RHR, sentTo: row.rhr.map(r => r.name), count, requestedBy: row.requested_name || row.requested_by, expires: new Date(row.expires_at).toISOString(),
    triesLeft: Math.max(0, PERSON_OTP_TRIES - row.wrong), mine: actorOf(profile) === norm(row.requested_by) || row.rhr.some(r => norm(r.username) === actorOf(profile))});

  const stageOf = row => row.stage || STAGE_RHR;
  /* Owner, 25 Dec 2026: "before sending for otp user should be able to edit employee details … after otp confirmation that
     button should not display". A kept change is edited on the form only while no OTP was asked for it and none was given:
     not while an OTP is out (cancel the request first), and not once the Site HR's OTP has passed it on to the RHR. */
  const mayEdit = (row, out) => stageOf(row) !== STAGE_BACK && !row.site_hr_ok && !out;
  /** May this login send the change back: the Site HR at the 1st OTP, the RHR at the 2nd. */
  const mayReject = (profile, row) => stageOf(row) === STAGE_SITE ? Boolean(actorOf(profile)) && norm(siteHrOf(row.site_code)?.username) === actorOf(profile)
    : stageOf(row) === STAGE_RHR && personFormRhr(row.site_code).some(r => norm(r.username) === actorOf(profile));
  /** Who gives the OTPs of a site, with the mobile on the Employee Master for their Caliber ID. */
  function approversOf(list, code) {
    const siteHr = siteHrOf(code);
    return {siteHr: siteHr ? {name: siteHr.name, mobile: mobileOf(list, siteHr.employeeId)} : null,
      rhr: personFormRhr(code).map(r => ({name: r.name, mobile: mobileOf(list, PERSON_FORM_RHR[r.username]?.employeeId)}))};
  }
  const everyone = async () => { try { return (await people()).people || []; } catch { return []; } };

  /** The mandatory boxes that are blank or cannot be right: Employee ID, name and the boxes of the form; not the licence or the scans. */
  async function boxIssues(person, values) {
    const issues = [];
    if (placeholder(person.code)) issues.push('Employee ID');
    if (placeholder(values.name || person.name)) issues.push('Employee name');
    const pairs = pairProblems(values);
    for (const field of required) {
      if (field === 'refType') {
        if (!hasReferenceType(values[field])) issues.push(PERSON_FORM_FIELDS[field].label);
        continue;
      }
      if (placeholder(values[field]) || !heldValue(field, values[field]) || pairs[field]) issues.push(PERSON_FORM_FIELDS[field].label);
      else {
        try { cleanPersonField(field, values[field], indiaDay(), field === 'workingHours' ? await hours() : undefined); }
        catch { issues.push(PERSON_FORM_FIELDS[field].label); }
      }
    }
    return issues;
  }
  const licenceIssues = person => needsLicence(person) ? [...(placeholder(person.dlNo) ? ['Licence number'] : []), ...(!showDay(person.dlTill) ? ['Licence validity'] : [])] : [];
  /* Point 6 (31 Dec 2026): an expired licence stops no OTP of other details (salary work goes on), but the employee is not 100% complete. */
  const licenceExpired = person => needsLicence(person) && Boolean(showDay(person.dlTill)) && person.dlTill < indiaDay();
  async function completeness(db, person, values, missing) {
    // Owner, 30 Dec 2026 ("allow the driver or operator designation change with RHR OTP"): a person who is not a driver or
    // operator today may be given such a designation. The licence and its scan cannot be entered before that (they are asked
    // of drivers and operators only), so they are not asked here: they become missing once the RHR's OTP saves the change.
    const issues = [...missing, ...licenceIssues(person), ...await boxIssues(person, values)];
    if (issues.length) fail('Complete or correct ' + issues.join(', ') + ' before waiting list or OTP.', 409);
    for (const [field, hit] of Object.entries(await duplicatesOf(db, person, values)))
      if (DUPLICATE_FIELDS[field] === 'stop') fail(duplicateWords(field, hit), 409);
  }

  async function corrections(db, rows, lock = '') {
    const problems = new Map();
    if (!rows.length) return problems;
    const base = await people(), missing = await scans.lacking(rows.map(row => row.person_id));
    for (const row of rows) {
      const id = String(row.person_id), person = base.byId.get(id);
      try {
        if (!person || person.gone || keyOf(person) !== row.person_key || String(person.siteId || '') !== String(row.site_id || '')) fail('Check the employee and current site.');
        const {line, form} = await records(db, person, lock), {values} = personFormValues(line, form);
        for (const [field, change] of Object.entries(row.changes)) {
          if (values[field] !== text(change.from)) fail(PERSON_FORM_FIELDS[field].label + ' was changed meanwhile. Open the form and fill it again.');
          values[field] = change.to;
        }
        await completeness(db, person, values, missing.get(id) || []);
        if (isFinal(row) && licenceExpired(person)) fail('The driving licence has expired. Renew it with Update licence; the final approval comes after that.');
      } catch (error) {
        if (!error.status) throw error;
        problems.set(row.id, error.message);
      }
    }
    return problems;
  }

  /* Points 3 and 4 (31 Dec 2026): one draft for each employee, shared by every login that may edit that employee, complete or not.
     It carries who saved it, when, and a version: a login that opened the form before the last save is told so and nothing
     is written over. base: what each box held on record when the draft was saved, so a licence or another box saved
     meanwhile does not throw the draft away; only a box changed on record meanwhile is left out, and named. */
  const sharedDraft = async (db, id, lock = '') => (await db.query(`SELECT * FROM hr_person_form_shared_drafts WHERE person_id=$1 ${lock}`, [id])).rows[0] || null;
  const draftBy = row => row.saved_name || row.saved_by;
  /** Somebody saved a draft after this form was opened (an older page sends no version: then only another login's draft counts). */
  const draftClash = (profile, input, row) => {
    const seen = input?.draftVersion;
    if (seen === undefined ? !row || norm(row.saved_by) === actorOf(profile) : (row?.version ?? null) === seen) return null;
    return row ? {what: 'draft', by: draftBy(row), at: showTime(row.saved_at), message: `${draftBy(row)} saved a draft of this employee on ${showTime(row.saved_at)}, after you opened the form. Nothing was written over.`}
      : {what: 'draft', by: '', at: '', message: 'The draft of this employee was sent or discarded after you opened the form. Nothing was written over.'};
  };
  const requestClash = (input, held) => {
    if (input?.request === undefined || (held?.id || null) === input.request) return null;
    return held ? {what: 'request', by: held.requested_name || held.requested_by, at: showTime(held.requested_at), message: `${held.requested_name || held.requested_by} kept a change of this employee on ${showTime(held.requested_at)}, after you opened the form. Nothing was written over.`}
      : {what: 'request', by: '', at: '', message: 'The change that was waiting for this employee was saved or removed after you opened the form. Nothing was written over.'};
  };
  function draftFields(input) {
    const fields = input.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields) ||
        Object.entries(fields).some(([key,value]) => !Object.hasOwn(PERSON_FORM_FIELDS,key) || typeof value !== 'string' || value.length > 1000)) fail('Invalid draft.');
    return fields;
  }
  const reasonsOf = input => Object.fromEntries(LOCKED_FIELDS.map(field => [field, text(input?.reasons?.[field]).slice(0, DESIGNATION_REASON_MAX)]).filter(([, why]) => why));

  async function draft(profile, input) {
    const {person} = await personOf(profile, input.person);
    if (person.gone) fail('This employee has left.', 409);
    const fields = draftFields(input);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form:' + keyOf(person)]);
      const {line, form} = await records(db, person), {values} = personFormValues(line, form);
      const held = (await db.query("SELECT * FROM hr_person_form_requests WHERE person_key=$1 AND status='WAITING'", [keyOf(person)])).rows[0];
      const clash = requestClash({request: input.request || null}, held) || draftClash(profile, input, await sharedDraft(db, person.id, 'FOR UPDATE'));
      if (clash) return {conflict: clash};
      if ((line?.version ?? null) !== input.line || (form?.version ?? null) !== input.form) return {conflict: {what: 'record', by: '', at: '', message: 'The record of this employee was changed after you opened the form. Nothing was written over.'}};
      const missing = await boxIssues(person, {...values, ...fields}), at = new Date(now());
      const version = (await db.query(`INSERT INTO hr_person_form_shared_drafts(person_id,fields,base,reasons,missing,line_version,form_version,request_id,saved_by,saved_name,saved_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT(person_id) DO UPDATE SET fields=excluded.fields,base=excluded.base,reasons=excluded.reasons,missing=excluded.missing,line_version=excluded.line_version,form_version=excluded.form_version,request_id=excluded.request_id,
          saved_by=excluded.saved_by,saved_name=excluded.saved_name,saved_at=excluded.saved_at,version=hr_person_form_shared_drafts.version+1 RETURNING version`,
        [person.id, JSON.stringify(fields), JSON.stringify(Object.fromEntries(Object.keys(fields).map(field => [field, values[field] || '']))), JSON.stringify(reasonsOf(input)), JSON.stringify(missing), input.line, input.form, held?.id || null, actorOf(profile), nameOf(profile), at])).rows[0]?.version;
      await audit(db, profile.actor, 'PERSON_FORM_DRAFT', person.id, {code: person.code, name: person.name, fields: Object.keys(fields)});
      return {draft: true, version, by: nameOf(profile), at: showTime(at)};
    });
  }
  async function dropDraft(profile, input) {
    const {person} = await personOf(profile, input.person);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form:' + keyOf(person)]);
      const row = await sharedDraft(db, person.id, 'FOR UPDATE'), clash = draftClash(profile, {draftVersion: input.draftVersion ?? null}, row);
      if (clash) return {conflict: clash};
      if (!row) return {dropped: false};
      await db.query('DELETE FROM hr_person_form_shared_drafts WHERE person_id=$1', [person.id]);
      await audit(db, profile.actor, 'PERSON_FORM_DRAFT_DISCARDED', person.id, {code: person.code, name: person.name, savedBy: row.saved_by, fields: Object.keys(row.fields || {})});
      return {dropped: true};
    });
  }
  /** The saved draft as the form opens it: the boxes that still stand, the ones left out, and whether it can be used now. */
  function draftView(row, values, kept, line, form) {
    if (!row) return {draft: null, draftVersion: null};
    const about = {draftVersion: row.version, draftBy: draftBy(row), draftAt: showTime(row.saved_at)};
    // A change kept since, of which this draft knows nothing: the change is shown, the draft is not laid over it.
    if (kept && row.request_id !== kept.id) return {...about, draft: null, staleDraft: true};
    // A private draft from before 31 Dec 2026 has no base: it stands only while the record is the one it was typed on.
    if (!row.base && (row.line_version !== (line?.version ?? null) || row.form_version !== (form?.version ?? null))) return {...about, draft: null, staleDraft: true};
    const use = {}, left = [];
    for (const [field, value] of Object.entries(row.fields || {})) {
      if (!PERSON_FORM_FIELDS[field] || value === values[field]) continue;
      if (row.base && text(row.base[field]) !== text(values[field])) left.push(PERSON_FORM_FIELDS[field].label); else use[field] = value;
    }
    return {...about, draft: use, draftReasons: row.reasons || {}, draftLeft: left};
  }
  /** The drafts of the login's sites with the real progress: what was blank when saved, and the scans and licence as they are now. */
  async function draftList(ids) {
    const saved = (await pool.query('SELECT person_id,missing,saved_by,saved_name,saved_at FROM hr_person_form_shared_drafts ORDER BY saved_at DESC')).rows;
    if (!saved.length) return [];
    const base = await people(), sites = new Map(base.sites.map(site => [site.id, siteDisplayName(site.name, site.code || '')]));
    const mine = saved.map(row => ({row, person: base.byId.get(String(row.person_id))})).filter(({person}) => person && !person.gone && (ids === null || ids.map(String).includes(String(person.siteId))));
    const lacking = scans && mine.length ? await scans.lacking(mine.map(({person}) => person.id)) : new Map();
    return mine.map(({row, person}) => {
      const about = {person: person.id, code: person.code, name: person.name, designation: text(person.designation), site: sites.get(person.siteId) || text(person.site), by: draftBy(row), at: showTime(row.saved_at)};
      if (!Array.isArray(row.missing)) return about;
      const licence = needsLicence(person), missing = [...(lacking.get(String(person.id)) || []), ...row.missing, ...licenceIssues(person), ...(licenceExpired(person) ? [EXPIRED_WORDS] : [])];
      const total = required.length + 2 + (licence ? 2 : 0) + (scans ? licence ? 4 : 3 : 0);
      return {...about, total, filled: Math.max(0, total - missing.length), missing};
    });
  }

  async function waitingList(profile) {
    editor(profile);
    const ids = await siteIds(pool, profile), live = await liveBatches(pool), list = await everyone();
    const {rows} = await pool.query(`SELECT * FROM hr_person_form_requests WHERE status='WAITING' ORDER BY requested_at,id`);
    const mine = rows.filter(row => ids === null || ids.map(String).includes(String(row.site_id))), count = new Map();
    const problems = await corrections(pool, mine);
const shared = await draftList(ids), drafts = shared.map(one => one.person);
    for (const row of mine) if (!problems.has(row.id) && live.has(row.batch_id)) count.set(row.batch_id, (count.get(row.batch_id) || 0) + 1);
    const contacts = new Map(), byId = new Map(list.map(person => [String(person.id), person]));
    for (const row of mine) if (!contacts.has(row.site_name)) contacts.set(row.site_name, {site: row.site_name, ...approversOf(list, row.site_code)});
    return {drafts, shared, max: PERSON_OTP_MAX, minutes: PERSON_OTP_MINUTES, approvers: [...contacts.values()],
      rows: mine.map(row => ({id: row.id, person: row.person_id, code: row.employee_code, name: row.employee_name, site: row.site_name, rhr: personFormRhr(row.site_code).map(r => r.name), fields: labelsOf(row.changes),
        stage: stageOf(row), siteHr: siteHrOf(row.site_code)?.name || '', mayReject: mayReject(profile, row), correction: problems.get(row.id), mayEdit: problems.has(row.id) || mayEdit(row, live.has(row.batch_id)),
        region: personFormRegion(row.site_code), group: personFormGroup(byId.get(String(row.person_id))),
        designation: designationOf(row), locked: lockedChanges(row), final: isFinal(row),
        requestedBy: row.requested_name || row.requested_by, at: showTime(row.requested_at), note: row.note || '', batch: live.has(row.batch_id) ? row.batch_id : null})),
      batches: [...count].map(([id, n]) => batchView(live.get(id), profile, n))};
  }

  /* Site HR set-up check (owner, 23 Dec 2026: "check how many are not connected … check with their user id linked"): for each
     Site HR and RHR of the form, on the live tables: is the login known to HR Pulse, is it connected to CMLLHRBOT (the OTP
     goes there), does User Access give it Edit on Employee Master, are its sites linked, and is a mobile on the Employee
     Master for the Caliber ID. Pulse's own menus are not kept by HR Pulse: they are checked when the person signs in.
     For a login of every site and the two RHRs. */
  async function setupCheck(profile) {
    editor(profile);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !PERSON_FORM_RHR[actorOf(profile)]) fail('The set-up check is for the RHRs and logins of every site.', 403);
    const base = await people().catch(() => ({people: [], sites: []})), list = base.people || [], sites = base.sites || [];
    const nameOfCode = code => { const site = sites.find(one => String(one.code || '').toUpperCase() === code); return site ? siteDisplayName(site.name, site.code) : ''; };
    const known = new Set(sites.map(one => String(one.code || '').toUpperCase()).filter(Boolean));
    const who = [...PERSON_FORM_SITE_HR.map(one => ({role: 'Site HR', ...one})),
      ...Object.values(PERSON_FORM_RHR).map(one => ({role: 'RHR', ...one, site: 'Region', sites: [...known].filter(code => personFormRhr(code).some(r => r.username === one.username))}))];
    const quiet = sql => sql.catch(() => ({rows: []}));
    const logins = (await quiet(pool.query('SELECT actor,name,role,scope,sites,seen_at FROM hr_task_people'))).rows;
    const access = new Map((await quiet(pool.query('SELECT actor,role,access,sites,menus FROM hr_user_access'))).rows.map(row => [row.actor, row]));
    const roles = new Map((await quiet(pool.query('SELECT name,access FROM hr_user_access_roles'))).rows.map(row => [row.name, row.access]));
    const letters = value => norm(value).replace(/[^a-z]/g, '');
    const byActor = new Map(logins.map(row => [norm(row.actor), row]));
    let connected = new Set();
    try { connected = await mainBotConnected(pool, [...new Set([...who.map(one => one.username), ...logins.map(row => norm(row.actor))])]); } catch { /* no Telegram tables: nobody connected */ }
    const need = routeNeed('POST', '/api/person-form', {});
    const rows = who.map(one => {
      const login = byActor.get(one.username) || null, own = access.get(one.username);
      // Another login that may be the same person: the same name, or a login holding the same name's letters.
      const words = norm(one.name).split(/\s+/).filter(word => word.length > 2), first = words[0] || '', last = words[words.length - 1] || '';
      const others = login ? [] : logins.filter(row => norm(row.actor) !== one.username && (letters(row.name) === letters(one.name)
        || (first && last && first !== last && letters(row.name).includes(first) && letters(row.name).includes(last)) || (first && last && norm(row.actor).includes(first) && norm(row.actor).includes(last))))
        .slice(0, 3).map(row => ({login: norm(row.actor), name: row.name, telegram: connected.has(norm(row.actor))}));
      const governed = own && own.menus !== false, cells = governed ? effective(roles.get(own.role), own.access) : null;
      const edit = !governed ? {ok: null, text: 'Not set in User Access: Pulse\'s menus decide (Employee Master and Master Configuration)'}
        : refusal(cells, need) ? {ok: false, text: `Role "${own.role || 'none'}" in User Access has no Edit on Employee Master`} : {ok: true, text: `Role "${own.role}" gives Edit on Employee Master`};
      const loginSites = own?.sites?.length ? own.sites.map(code => String(code).toUpperCase()) : (login?.sites || []).map(code => String(code).toUpperCase());
      const every = !own?.sites?.length && login?.scope === 'all', wanted = one.sites.filter(code => known.has(code));
      const missing = every || !login && !own?.sites?.length ? [] : wanted.filter(code => !loginSites.includes(code));
      const mobile = mobileOf(list, one.employeeId);
      const problems = [];
      if (!login) problems.push(others.length ? `Login "${one.username}" has not signed in to HR Pulse; maybe ${others.map(o => o.login).join(' or ')}` : `Login "${one.username}" has not signed in to HR Pulse yet`);
      if (!connected.has(one.username)) problems.push('Not connected to CMLLHRBOT: OTPs will not reach this person');
      if (edit.ok === false) problems.push('No Edit on Employee Master in User Access');
      if (missing.length) problems.push('Site not linked to the login: ' + missing.map(code => nameOfCode(code) || code).join(', '));
      if (!mobile) problems.push('No mobile on the Employee Master for ' + one.employeeId);
      return {role: one.role, name: one.name, employeeId: one.employeeId, username: one.username,
        site: one.role === 'RHR' ? wanted.map(code => nameOfCode(code) || code).join(', ') : wanted.map(code => nameOfCode(code) || code).join(', ') || one.site,
        login: login ? {seen: showTime(login.seen_at), name: login.name, scope: login.scope, sites: every ? 'All sites' : loginSites.map(code => nameOfCode(code) || code).join(', ')} : null,
        others, telegram: connected.has(one.username), edit, sitesOk: Boolean(login || own?.sites?.length) && !missing.length, missing: missing.map(code => nameOfCode(code) || code), mobile, problems};
    });
    return {checked: showTime(now()), rows, notConnected: rows.filter(row => !row.telegram).length, noLogin: rows.filter(row => !row.login).length,
      noEdit: rows.filter(row => row.edit.ok === false).length, noSite: rows.filter(row => row.missing.length).length, noMobile: rows.filter(row => !row.mobile).length,
      ready: rows.filter(row => !row.problems.length).length};
  }

  async function personForm(profile, params) {
    if (params.get('check')) return setupCheck(profile);
    if (params.get('waiting')) return waitingList(profile);
    const {person, site, siteName} = await personOf(profile, params.get('person'));
    // The automatic Employee Status (employee-status.mjs), asked apart so that the form never waits for the attendance.
    if (params.get('status')) {
      // The Dashboard's one reading of everybody (kept ten minutes), so the form and the lists of Serial No. 1 say the same.
      try { const got = statusOf && await statusOf(person); if (got) return got; throw new Error('not read'); }
      catch { return {status: 'Not known', absent: 0, lastPresent: '', note: 'The attendance could not be read just now.'}; }
    }
    const {line, form} = await records(pool, person), {values} = personFormValues(line, form);
    const kept = (await pool.query(`SELECT * FROM hr_person_form_requests WHERE person_key=$1 AND status='WAITING' ORDER BY requested_at DESC LIMIT 1`, [keyOf(person)])).rows[0];
    const correction = kept && (await corrections(pool, [kept])).get(kept.id);
    const saved = draftView(await sharedDraft(pool, person.id), values, kept, line, form);
    // Approved = counted by Serial No. 1: a save with the RHR's OTP on the Employee Master line (driver-master.mjs MOVE_SOURCES,
    // MOVED_FROM); an employee with a joining form only: a change of this form that was saved.
    const approved = Boolean((line ? await pool.query(`SELECT 1 FROM hr_audit WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id IS NOT NULL AND record_id::text=$1 AND detail->>'source'=ANY($2) AND created_at>=$3::timestamptz LIMIT 1`, [line.id, APPROVED_SOURCES, APPROVED_FROM])
      : await pool.query("SELECT id FROM hr_person_form_requests WHERE person_key=$1 AND status='SAVED' LIMIT 1",[keyOf(person)])).rows.length);
    const batch = !correction && kept?.batch_id ? (await liveBatches(pool)).get(kept.batch_id) : null;
    return {person: {id: person.id, code: person.code, name: person.name, site: siteName, gone: Boolean(person.gone), source: form ? 'Joining form' : 'Excel import in HR'},
      designationLocked: true,
      // Bank accounts (30 Dec 2026): the bank boxes that hold a value are read only once an account no. is on record.
      bankLocked: Object.keys(bankLocks(values)),
      approved, ...saved, lockedFields: LOCKED_FIELDS.filter(field => values[field]), values, line: line?.version ?? null, form: form?.version ?? null, referenceTypes: REFERENCE_TYPES, residentTypes: RESIDENT_TYPES,
      // 26 Dec 2026: the boxes that are mandatory (starred; a blank one is listed, it never stops a save) and the lists of the boxes.
      mandatory: MANDATORY_FIELDS, lists: {marital: MARITAL_TYPES, category: SKILL_TYPES, accommodation: ACCOMMODATION_TYPES, local: LOCAL_TYPES, caste: CASTE_TYPES, policeVerification: POLICE_VERIFICATION_TYPES, cspRun: YES_NO, cspEligible: YES_NO, blood: BLOOD_GROUPS},
      workingHours: (await hours().catch(() => currentWorkingHours())).map(hoursLabel), today: indiaDay(), rhr: personFormRhr(site?.code || '').map(r => r.name),
      // The 1st OTP: the Site HR's, when this login is a junior HR of the site; null when the change goes straight to the RHR.
      siteHr: firstStage(actorOf(profile), site?.code || '', siteHrOf) === STAGE_SITE ? siteHrOf(site?.code).name : null,
      // The change waiting for the RHR's OTP: shown to this login because it may edit the form itself.
      waiting: kept ? {id: kept.id, stage: stageOf(kept), mayReject: mayReject(profile, kept), correction, mayEdit: Boolean(correction) || mayEdit(kept, batch), fields: labelsOf(kept.changes), designation: designationOf(kept), locked: lockedChanges(kept), final: isFinal(kept), values: Object.fromEntries(Object.entries(kept.changes).map(([field, change]) => [field, change.to])),
        requestedBy: kept.requested_name || kept.requested_by, at: showTime(kept.requested_at), note: kept.note || '', batch: batch ? batchView(batch, profile) : null} : null,
      // The driving licence of a driver or operator, shown on the form; it is changed in the Update licence box (licence-update.mjs).
      licence: needsLicence(person) ? {dlNo: text(person.dlNo), dlTillLabel: showDay(person.dlTill), expired: Boolean(person.dlTill && person.dlTill < indiaDay())} : null};
  }

  /** The boxes typed that differ from the record, cleaned; refuses what cannot be saved. */
  function plan(line, form, typed, allowed) {
    const {values: before, keys} = personFormValues(line, form), today = indiaDay(), changed = {};
    for (const field of Object.keys(PERSON_FORM_FIELDS)) {
      if (!Object.hasOwn(typed, field)) continue;
      const raw = text(typed[field]);
      if (raw === before[field]) continue;
      if (!raw) { if (before[field]) fail(`${PERSON_FORM_FIELDS[field].label} cannot be emptied here. Type the right value, or clear it in Employee Master › Edit.`); continue; }
      const value = cleanPersonField(field, raw, today, allowed);
      if (value !== before[field]) changed[field] = value;
    }
    if (!Object.keys(changed).length) fail('Make a change before saving.');
    // Bank accounts (30 Dec 2026): a bank box that holds a value is changed only under Bank accounts; a blank one is filled here.
    { const lock = bankLockProblem(before, changed); if (lock) fail(lock.replace(' here.', ' on this form.')); }
    bankWhole(before, changed);
    if ('joiningDate' in changed) { const why = joiningProblem(changed.joiningDate, changed.dob || before.dob); if (why) fail(why); }
    // 29 Dec 2026: two boxes that contradict each other stop the change when either of them is being changed.
    for (const [field, message] of Object.entries(pairProblems({...before, ...changed}))) if (field in changed || PAIRED_FIELDS[field] in changed) fail(message);
    return {before, keys, changed};
  }
  function bankWhole(before, changed) {
    const after = {...before, ...changed};
    if (['bankName', 'ifscCode', 'accountNo'].some(field => field in changed) && !(after.bankName && after.ifscCode && after.accountNo)) fail('Bank name, IFSC code and account no. go together. Enter all three.');
  }
  /* One number, one employee (29 Dec 2026: "duplicate check … wrong values stop the OTP"). The typed Aadhaar, UAN, bank
     account and mobile are looked for on everybody else who has not left (the kept reading of the people, minutes old)
     and in the changes of other employees that wait for their OTP: {field: {code, name, site, waiting}}. The same
     employee number at another site is the same person and is passed over; a person who left is too (a rejoining). */
  async function duplicatesOf(db, person, values) {
    const wanted = Object.entries(values || {}).filter(([field]) => DUPLICATE_FIELDS[field]).map(([field, value]) => [field, duplicateKey(field, value)]).filter(([, key]) => key.length >= 9);
    if (!wanted.length) return {};
    const out = {}, me = keyOf(person);
    for (const other of (await people()).people || []) {
      if (other.id === person.id || other.gone || keyOf(other) === me) continue;
      for (const [field, key] of wanted) if (!out[field] && duplicateKey(field, other[field]) === key) out[field] = {code: text(other.code), name: text(other.name), site: text(other.site)};
    }
    const rows = (await db.query(`SELECT employee_code,employee_name,site_name,changes FROM hr_person_form_requests WHERE status='WAITING' AND person_key<>$1`, [me])).rows || [];
    for (const row of rows) for (const [field, key] of wanted) if (!out[field] && duplicateKey(field, row.changes?.[field]?.to) === key) out[field] = {code: text(row.employee_code), name: text(row.employee_name), site: text(row.site_name), waiting: true};
    return out;
  }
  const duplicateWords = (field, hit) => `${PERSON_FORM_FIELDS[field].label} is already on ${hit.code} ${hit.name}${hit.site ? ` (${hit.site})` : ''}${hit.waiting ? ', in a change that waits for its OTP' : ''}.`
    + (DUPLICATE_FIELDS[field] === 'stop' ? ' One number cannot be on two employees: correct it, or correct the other employee first.' : ' Check that it is this employee\'s own number.');
  /** The form asks while a number is typed: who already holds it. Nothing is changed. */
  async function check(profile, input) {
    const {person} = await personOf(profile, input?.person);
    const fields = input?.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : fail('Invalid request.');
    const found = await duplicatesOf(pool, person, fields);
    return {duplicates: Object.fromEntries(Object.entries(found).map(([field, hit]) => [field, {stop: DUPLICATE_FIELDS[field] === 'stop', message: duplicateWords(field, hit)}]))};
  }

  /** Writes the changed boxes where the Employee Master reads them, with the audit; returns what was written. */
  async function write(db, profile, person, siteName, {line, form}, before, keys, changed, more = {}, extra = undefined) {
    const written = [];
    if (form) {
      if (!writeJoined) fail('Saving the joining form from here is not available on this server.', 503);
      const office = Object.fromEntries(Object.entries(changed).map(([field, value]) => [PERSON_FORM_FIELDS[field].office[0], value]));
      await (extra ? writeJoined(db, profile, form.id, form.version, office, extra) : writeJoined(db, profile, form.id, form.version, office));
      written.push('joining form');
    }
    if (line) {
      const patch = {}, over = {};
      for (const [field, value] of Object.entries(changed)) {
        const spec = PERSON_FORM_FIELDS[field];
        if (spec.line) patch[spec.line] = spec.lineDate ? showDay(value) : value; else over[keys[field]] = spec.date ? showDay(value) : value;
      }
      if (Object.keys(over).length) patch.sourceOverrides = {...(line.data?.sourceOverrides && typeof line.data.sourceOverrides === 'object' ? line.data.sourceOverrides : {}), ...over};
      // The Employee Master shows an Edit of the joining date before the line's own: a new date takes the old Edit away (as Update from Excel does).
      if (patch.joiningDate) { const edits = patch.sourceOverrides || line.data?.sourceOverrides;
        if (edits && typeof edits === 'object' && Object.keys(edits).some(key => JOINING_DATE_KEYS.includes(sourceKey(key)))) patch.sourceOverrides = Object.fromEntries(Object.entries(edits).filter(([key]) => !JOINING_DATE_KEYS.includes(sourceKey(key)))); }
      // The name stands on the line itself too: that is the one every list reads.
      await db.query('UPDATE hr_employee_master_register SET data=data||$2::jsonb,name=COALESCE($3,name),version=version+1 WHERE id::text=$1', [line.id, JSON.stringify(patch), patch.name || null]);
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE','employeeMasterRegister',$2,$3)",
        [profile.actor, line.id, {source: PERSON_OTP_SOURCE, fields: [...Object.keys(patch).filter(key => key !== 'sourceOverrides'), ...Object.keys(over).map(key => 'source:' + key)]}]);
      written.push('Employee Master line');
    }
    const plain = Object.fromEntries(Object.keys(changed).filter(field => !SENSITIVE.has(field)).map(field => [field, {from: before[field], to: changed[field]}]));
    await audit(db, profile.actor, 'PERSON_FORM_SAVED', person.id, {code: person.code, name: person.name, site: siteName, fields: labelsOf(changed), changes: plain, written, ...more});
    return written;
  }

  /** The form's button: the change goes to the waiting list; with send, its OTP is asked at once. */
  async function keep(profile, input) {
    const {person, site, siteName} = await personOf(profile, input?.person), final = input?.action === 'final';
    if (person.gone) fail('This employee has left. Their details are changed in Employee Master › Edit.', 409);
    const typed = final ? {} : input?.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : fail('Invalid request.');
    const key = keyOf(person), id = randomUUID(), allowed = Object.hasOwn(typed, 'workingHours') ? await hours() : undefined; let stage = firstStage(actorOf(profile), site?.code || '', siteHrOf);
    const out = await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form:' + key]);
      const {line, form} = await records(db, person, 'FOR UPDATE');
      if (line && input.line !== line.version) fail('This employee was changed while the form was open. Close it and open it again.', 409);
      if (form && input.form !== form.version) fail('The joining form of this employee changed while the form was open. Close it and open it again.', 409);
      // Two people on one employee (point 4): the second is told, and nothing of the first is written over.
      const waits = (await db.query(`SELECT * FROM hr_person_form_requests WHERE person_key=$1 AND status='WAITING' FOR UPDATE`, [key])).rows;
      const clash = requestClash(input, waits[0]) || draftClash(profile, input, await sharedDraft(db, person.id, 'FOR UPDATE'));
      if (clash) return {conflict: clash};
      if (final && waits.some(row => stageOf(row) !== STAGE_BACK)) fail('A change of this employee is already waiting for its OTP. That OTP approves the employee.', 409);
      if (final && licenceExpired(person)) fail('The driving licence has expired. Renew it with Update licence; the final approval comes after that.', 409);
      const {before, changed} = final ? {before: personFormValues(line, form).values, changed: {}} : plan(line, form, typed, allowed);
      await completeness(db, person, {...before,...changed}, (await scans.lacking([person.id])).get(String(person.id)) || []);
      const changes = Object.fromEntries(Object.entries(changed).map(([field, to]) => [field, {from: before[field], to}]));
      // The locked Designation of every employee, joined or from Excel (owner, 30 Dec 2026: "Lock for everyone"): only with its reason; alone, it needs only the RHR's OTP. Other boxes
      // in the same change keep their route (the Site HR's OTP first when a junior fills it), and the designation waits with them.
      // 31 Dec 2026, point 1: the name and the date of joining on record in the same way (a blank date is only filled).
      const locks = LOCKED_FIELDS.filter(field => field in changed && (field === 'designation' || before[field]));
      for (const field of locks) {
        const label = PERSON_FORM_FIELDS[field].label.toLowerCase(), reason = text(input.reasons?.[field] ?? (field === 'designation' ? input.designationReason : '')).replace(/\s+/g, ' ');
        if (reason.length < DESIGNATION_REASON_MIN) fail(`The ${label} is locked. Press Change ${field === 'joiningDate' ? 'joining date' : field} and give the reason; it is saved only after the RHR's OTP.`);
        if (reason.length > DESIGNATION_REASON_MAX) fail(`The reason for the ${label} change is too long (${DESIGNATION_REASON_MAX} letters at most).`);
        changes[field].reason = reason;
      }
      if (locks.length && locks.length === Object.keys(changed).length) stage = STAGE_RHR;
      // A change the Site HR's OTP has already passed on is not edited any more: the RHR sends it back, or it is removed.
      const held = waits.find(row => row.site_hr_ok && stageOf(row) !== STAGE_BACK);
      if (held && !(await corrections(db,[held])).size) fail('The Site HR\'s OTP was already given for the change of this employee, so it cannot be edited. The RHR can send it back with a reason, or remove the change and fill it again.', 409);
      // One change waits per employee: a new one replaces it (an OTP already out no longer saves the old one).
      await db.query(`UPDATE hr_person_form_requests SET status='REPLACED',batch_id=NULL WHERE person_key=$1 AND status='WAITING'`, [key]);
      await db.query(`INSERT INTO hr_person_form_requests(id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes,requested_by,requested_name,requested_at,stage)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, key, person.id, person.code, person.name, person.siteId || null, site?.code || '', siteName, JSON.stringify(changes), actorOf(profile), nameOf(profile), new Date(now()), stage]);
      await db.query('DELETE FROM hr_person_form_shared_drafts WHERE person_id=$1', [person.id]);
      await audit(db, profile.actor, 'PERSON_FORM_KEPT', id, {code: person.code, name: person.name, site: siteName, fields: labelsOf(changed), stage, ...Object.fromEntries(locks.map(field => [field, changes[field]])), ...(final ? {finalApproval: true} : {})});
      return {waiting: true, id, stage, code: person.code, name: person.name, fields: labelsOf(changed), rhr: personFormRhr(site?.code || '').map(r => r.name),
        siteHr: stage === STAGE_SITE ? siteHrOf(site?.code).name : null};
    });
    if (out.conflict || !input.send) return out;
    // The change is kept whatever happens to the OTP: a refusal (asked less than a minute ago) is said, not thrown.
    try { return {...out, batch: (await send(profile, {ids: [id]})).batches[0]}; } catch (error) { return {...out, notSent: error.message}; }
  }

  /** One OTP for the ticked changes: a list, and an OTP, for each Site HR (1st OTP) and each RHR (2nd OTP). */
  async function send(profile, input) {
    editor(profile);
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : []).map(String))];
    if (!ids.length || ids.length > 5000 || ids.some(id => !UUID.test(id))) fail('Tick the employees whose changes go to the RHR.');
    const allowed = await siteIds(pool, profile), actor = actorOf(profile);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form-otp:' + actor]);
      let rows = (await db.query(`SELECT * FROM hr_person_form_requests WHERE id=ANY($1::uuid[]) AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [ids])).rows;
      if (!rows.length) fail('These changes are not waiting any more. Read the list again.', 409);
      if (allowed !== null && rows.some(row => !allowed.map(String).includes(String(row.site_id)))) fail('An employee ticked is not at a site assigned to your login.', 403);
      const back = rows.find(row => stageOf(row) === STAGE_BACK);
      if (back) fail(`${back.employee_code} ${back.employee_name} was sent back. Open the form, correct it and send it again.`, 409);
      const problems = await corrections(db, rows, 'FOR UPDATE');
      const refused = rows.filter(row => problems.has(row.id)).map(row => ({code:row.employee_code,name:row.employee_name,reason:problems.get(row.id)}));
      rows = rows.filter(row => !problems.has(row.id));
      if (!rows.length) fail(refused.map(one => one.code + ' ' + one.reason).join(' '),409);
      // Owner, 25 Dec 2026: the Site HR's one OTP takes every ticked employee of his site, as the RHR's does (it was one
      // employee at a time). The ticked changes make one list, and one OTP, for each Site HR and each RHR.
      const last = (await db.query('SELECT requested_at FROM hr_person_form_batches WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < PERSON_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute; the changes stay in the waiting list.', 429);
      const groups = new Map();
      for (const row of rows) {
        const site = stageOf(row) === STAGE_SITE, siteHr = siteHrOf(row.site_code);
        const rhr = site ? [{name: siteHr.name, username: siteHr.username}] : personFormRhr(row.site_code), key = (site ? 'site:' : '') + rhr.map(r => r.username).sort().join(',');
        if (!groups.has(key)) groups.set(key, {rhr, step: site ? STAGE_SITE : STAGE_RHR, rows: []});
        groups.get(key).rows.push(row);
      }
      if (PERSON_OTP_MAX) for (const group of groups.values()) if (group.rows.length > PERSON_OTP_MAX) fail(`One OTP takes ${PERSON_OTP_MAX} employees at most. ${group.rows.length} are ticked for ${group.rhr.map(r => r.name).join(' / ')}: untick some and send them next.`);
      // A new request replaces the OTP these changes were sent with; the other changes of that list go back to waiting.
      const old = [...new Set(rows.map(row => row.batch_id).filter(Boolean))];
      if (old.length) {
        await db.query(`UPDATE hr_person_form_batches SET status='REPLACED',otp_hash=NULL WHERE id=ANY($1::uuid[]) AND status='PENDING'`, [old]);
        await db.query(`UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=ANY($1::uuid[]) AND status='WAITING'`, [old]);
      }
      const batches = [], requestedBy = nameOf(profile), at = new Date(now()), expires = new Date(now() + PERSON_OTP_MINUTES * 60_000);
      for (const group of groups.values()) {
        const id = randomUUID(), otp = String(randomInt(100000, 1000000)), mine = group.rows.map(row => row.id);
        await db.query(`INSERT INTO hr_person_form_batches(id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at,step) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [id, JSON.stringify(group.rhr), otpHash(id, otp), mine.length, expires, actor, requestedBy, at, group.step]);
        await db.query(`UPDATE hr_person_form_requests SET batch_id=$1,note='' WHERE id=ANY($2::uuid[])`, [id, mine]);
        const parts = personOtpMessages({rows: group.rows, otp, requestedBy, step: group.step});
        for (const [index, part] of parts.entries()) await notify(db, parts.length > 1 ? `person-form-otp:${id}:${index}` : `person-form-otp:${id}`, group.rhr.map(r => r.username), part);
        await audit(db, profile.actor, 'PERSON_FORM_OTP_REQUEST', id, {step: group.step, sentTo: group.rhr.map(r => r.username), employees: group.rows.map(row => ({code: row.employee_code, name: row.employee_name, site: row.site_name, fields: labelsOf(row.changes)}))});
        batches.push({id, step: group.step, sentTo: group.rhr.map(r => r.name), count: mine.length, requestedBy, expires: expires.toISOString(), triesLeft: PERSON_OTP_TRIES, mine: true});
      }
      return {batches, refused};
    });
  }

  /** One kept change, saved if its boxes still hold what they held when it was kept. */
  async function applyOne(db, profile, row, batch) {
    const base = await people(), person = base.byId.get(String(row.person_id));
    if (!person) fail('is not on the Employee Master any more.');
    if (person.gone) fail('has left; their details are changed in Employee Master › Edit.');
    const found = await records(db, person, 'FOR UPDATE'), {values: before, keys} = personFormValues(found.line, found.form), changed = {};
    for (const [field, change] of Object.entries(row.changes)) {
      if (!PERSON_FORM_FIELDS[field]) continue;
      if (before[field] !== text(change.from)) fail(`${PERSON_FORM_FIELDS[field].label} was changed meanwhile. Open the form and fill it again.`);
      changed[field] = change.to;
    }
    if (isFinal(row)) {
      // Point 2: the record is approved as it stands. The line's audit is what Serial No. 1 counts; no detail is written.
      if (found.line) await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE','employeeMasterRegister',$2,$3)", [profile.actor, found.line.id, {source: PERSON_OTP_SOURCE, fields: [], finalApproval: true}]);
      await audit(db, profile.actor, 'PERSON_FORM_SAVED', person.id, {code: person.code, name: person.name, site: row.site_name, fields: [], changes: {}, written: [], finalApproval: true, requestedBy: row.requested_by, rhr: batch.rhr.map(r => r.username), otpRequest: batch.id});
      await db.query(`UPDATE hr_person_form_requests SET status='SAVED',note='',saved_at=$2 WHERE id=$1`, [row.id, new Date(now())]);
      return ['approval'];
    }
    if (!Object.keys(changed).length) fail('has nothing to save.');
    // A change kept before Bank accounts that writes over a bank on record is not saved: it is made under Bank accounts.
    if (bankLockProblem(before, changed)) fail('holds a change of the bank on record. Remove this change, and change the bank under Bank accounts.');
    bankWhole(before, changed);
    const written = await write(db, profile, person, row.site_name, found, before, keys, changed, {requestedBy: row.requested_by, rhr: batch.rhr.map(r => r.username), otpRequest: batch.id, ...(lockedDesignation(row) ? {designationReason: row.changes.designation.reason} : {}), ...(row.changes.name?.reason ? {nameReason: row.changes.name.reason} : {}), ...(row.changes.joiningDate?.reason ? {joiningDateReason: row.changes.joiningDate.reason} : {})});
    await db.query(`UPDATE hr_person_form_requests SET status='SAVED',note='',saved_at=$2 WHERE id=$1`, [row.id, new Date(now())]);
    return written;
  }

  async function batchOf(db, profile, id) {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known.', 404);
    const row = (await db.query('SELECT * FROM hr_person_form_batches WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) fail('This OTP request is not known.', 404);
    const actor = actorOf(profile);
    if (actor !== norm(row.requested_by) && !row.rhr.some(r => norm(r.username) === actor)) fail('Only the person who asked, or the RHR the OTP was sent to, can do this.', 403);
    return row;
  }

  async function verify(profile, input) {
    editor(profile);
    const otp = String(input?.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP the RHR told you.');
    // A wrong try must stay counted, so it is saved before the refusal is thrown.
    const out = await tx(async db => {
      const batch = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {refuse: [batch.status === 'APPROVED' ? 'This OTP was already used.' : 'This OTP request is closed. Ask for a new OTP.', 409]};
      if (new Date(batch.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Ask for a new OTP.', 410]};
      if (otpHash(batch.id, otp) !== batch.otp_hash) {
        const wrong = batch.wrong + 1, closed = wrong >= PERSON_OTP_TRIES;
        await db.query(`UPDATE hr_person_form_batches SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [batch.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Ask for a new OTP.' : `Wrong OTP. ${PERSON_OTP_TRIES - wrong} attempt${PERSON_OTP_TRIES - wrong === 1 ? '' : 's'} left.`, closed ? 423 : 400]};
      }
      let rows = (await db.query(`SELECT * FROM hr_person_form_requests WHERE batch_id=$1 AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [batch.id])).rows;
      const problems = await corrections(db, rows, 'FOR UPDATE');
      const refused = rows.filter(row => problems.has(row.id)).map(row => ({code:row.employee_code,name:row.employee_name,reason:problems.get(row.id)}));
      for (const row of rows) if (problems.has(row.id)) await db.query("UPDATE hr_person_form_requests SET batch_id=NULL,note=$2 WHERE id=$1",[row.id,problems.get(row.id).slice(0,300)]);
      rows = rows.filter(row => !problems.has(row.id));
      if ((batch.step || STAGE_RHR) === STAGE_SITE) {
        // The Site HR's OTP saves nothing: the change goes on to the RHR for the 2nd OTP.
        const ok = {by: batch.rhr.map(r => r.username), name: batch.rhr.map(r => r.name).join(' / '), at: new Date(now()).toISOString(), enteredBy: actorOf(profile)};
        await db.query(`UPDATE hr_person_form_requests SET stage='RHR',batch_id=NULL,note='',site_hr_ok=$2 WHERE batch_id=$1 AND status='WAITING'`, [batch.id, JSON.stringify(ok)]);
        await db.query(`UPDATE hr_person_form_batches SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [batch.id, actorOf(profile), nameOf(profile), new Date(now())]);
        await audit(db, profile.actor, 'PERSON_FORM_SITE_HR_OTP_ACCEPTED', batch.id, {requestedBy: batch.requested_by, siteHr: ok.by, forwarded: rows.map(row => row.employee_code)});
        return {saved: [], refused, forwarded: rows.map(row => ({code: row.employee_code, name: row.employee_name, rhr: personFormRhr(row.site_code).map(r => r.name)}))};
      }
      const done = [];
      // Each employee on a savepoint of their own: one that cannot be saved is named and the rest go on.
      for (const row of rows) {
        await db.query('SAVEPOINT person_form_one');
        try { await applyOne(db, profile, row, batch); await db.query('RELEASE SAVEPOINT person_form_one'); done.push({code: row.employee_code, name: row.employee_name}); }
        catch (error) {
          await db.query('ROLLBACK TO SAVEPOINT person_form_one');
          const reason = error.status ? error.message : 'could not be saved just now.';
          await db.query(`UPDATE hr_person_form_requests SET batch_id=NULL,note=$2 WHERE id=$1`, [row.id, reason.slice(0, 300)]);
          refused.push({code: row.employee_code, name: row.employee_name, reason});
        }
      }
      await db.query(`UPDATE hr_person_form_batches SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [batch.id, actorOf(profile), nameOf(profile), new Date(now())]);
      await audit(db, profile.actor, 'PERSON_FORM_OTP_ACCEPTED', batch.id, {requestedBy: batch.requested_by, rhr: batch.rhr.map(r => r.username), saved: done.map(one => one.code), refused: refused.map(one => ({code: one.code, reason: one.reason}))});
      return {saved: done, refused};
    });
    if (out.refuse) fail(...out.refuse);
    if (out.saved.length) try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }

  async function cancel(profile, input) {
    editor(profile);
    return tx(async db => {
      const batch = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_person_form_batches SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [batch.id]);
      await db.query(`UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=$1 AND status='WAITING'`, [batch.id]);
      await audit(db, profile.actor, 'PERSON_FORM_OTP_CANCELLED', batch.id, {sentTo: batch.rhr.map(r => r.username)});
      return {cancelled: true};
    });
  }

  async function remove(profile, input) {
    editor(profile);
    if (!UUID.test(String(input?.id || ''))) fail('This change is not known.', 404);
    const allowed = await siteIds(pool, profile);
    return tx(async db => {
      const row = (await db.query('SELECT * FROM hr_person_form_requests WHERE id=$1 FOR UPDATE', [input.id])).rows[0];
      if (!row) fail('This change is not known.', 404);
      if (allowed !== null && !allowed.map(String).includes(String(row.site_id))) fail('This employee is not at a site assigned to your login.', 403);
      if (row.status !== 'WAITING') return {removed: false};
      await db.query(`UPDATE hr_person_form_requests SET status='REMOVED',batch_id=NULL WHERE id=$1`, [row.id]);
      await audit(db, profile.actor, 'PERSON_FORM_REMOVED', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name, fields: labelsOf(row.changes)});
      return {removed: true};
    });
  }

  /** Send back with a reason: the Site HR at the 1st OTP (one employee), the RHR at the 2nd (one or many). The change
      stays in the list as "Sent back" until it is corrected on the form and sent again; nothing is written. */
  async function reject(profile, input) {
    editor(profile);
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : [input?.id]).filter(Boolean).map(String))];
    if (!ids.length || ids.length > 5000 || ids.some(id => !UUID.test(id))) fail('Tick the changes to send back.');
    const reason = text(input?.reason).replace(/\s+/g, ' ');
    if (reason.length < 5) fail('Write the reason for sending it back (5 letters at least).');
    if (reason.length > 300) fail('The reason is too long (300 letters at most).');
    const actor = actorOf(profile), at = new Date(now());
    return tx(async db => {
      const rows = (await db.query(`SELECT * FROM hr_person_form_requests WHERE id=ANY($1::uuid[]) AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [ids])).rows;
      if (!rows.length) fail('These changes are not waiting any more. Read the list again.', 409);
      if (rows.some(row => !mayReject(profile, row))) fail('Only the Site HR of the site (at the 1st OTP) or the RHR (at the 2nd OTP) can send a change back.', 403);
      if (rows.length > 1 && rows.some(row => stageOf(row) === STAGE_SITE)) fail('The Site HR sends back one employee at a time.');
      // An OTP out for these changes stops working; the other changes of its list wait again.
      const old = [...new Set(rows.map(row => row.batch_id).filter(Boolean))];
      if (old.length) {
        await db.query(`UPDATE hr_person_form_batches SET status='CANCELLED',otp_hash=NULL WHERE id=ANY($1::uuid[]) AND status='PENDING'`, [old]);
        await db.query(`UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=ANY($1::uuid[]) AND status='WAITING'`, [old]);
      }
      const note = `Sent back by ${nameOf(profile)} on ${showTime(at)}: ${reason}`.slice(0, 300);
      const by = new Map();
      for (const row of rows) {
        await db.query(`UPDATE hr_person_form_requests SET stage='BACK',batch_id=NULL,note=$2,rejected=$3 WHERE id=$1`, [row.id, note, JSON.stringify({by: actor, name: nameOf(profile), at: at.toISOString(), reason, step: stageOf(row)})]);
        await audit(db, profile.actor, 'PERSON_FORM_SENT_BACK', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name, step: stageOf(row), reason});
        if (!by.has(row.requested_by)) by.set(row.requested_by, []);
        by.get(row.requested_by).push(row);
      }
      for (const [asker, mine] of by) if (norm(asker) !== actor) await notify(db, `person-form-back:${mine[0].id}:${at.getTime()}`, [asker],
        `↩️ Employee details sent back by ${nameOf(profile)}\nReason: ${reason}\n\n${mine.map((row, i) => `${i + 1}. ${row.employee_code} · ${row.employee_name} · ${row.site_name}`).join('\n')}\n\nOpen the employee's form in HR Pulse, correct it and send it again.`);
      return {sentBack: rows.map(row => ({code: row.employee_code, name: row.employee_name})), reason};
    });
  }

  async function personFormSave(profile, input) {
    const action = String(input?.action || '');
    if (action === 'draft') return draft(profile,input);
    if (action === 'dropDraft') return dropDraft(profile, input);
    if (!action || action === 'final') return keep(profile, input);
    if (action === 'send') return send(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    if (action === 'remove') return remove(profile, input);
    if (action === 'reject') return reject(profile, input);
    if (action === 'check') return check(profile, input);
    return fail('This action is not known.');
  }
  /* Bank accounts (bank-accounts.mjs): the account made Active is written where the Employee Master reads the bank, inside the
     caller's transaction, as this form writes a box. The one route that changes a bank on record. */
  async function writeBank(db, profile, person, siteName, bank, more = {}) {
    const found = await records(db, person, 'FOR UPDATE'), {values: before, keys} = personFormValues(found.line, found.form), changed = {};
    for (const field of ['bankName', 'ifscCode', 'branch', 'accountNo']) if (text(bank[field]) && text(bank[field]) !== before[field]) changed[field] = text(bank[field]);
    if (!Object.keys(changed).length) fail('This account is already the bank on record.', 409);
    return write(db, profile, person, siteName, found, before, keys, changed, {...more, bankAccounts: true}, {bankChange: true});
  }
  /** The bank on record of a person, as the form shows it: {bankName, ifscCode, branch, accountNo}. */
  async function bankOf(db, person) {
    const {line, form} = await records(db, person), {values} = personFormValues(line, form);
    return {bankName: values.bankName, ifscCode: values.ifscCode, branch: values.branch, accountNo: values.accountNo};
  }
  return {personForm, personFormSave, writeBank, bankOf};
}

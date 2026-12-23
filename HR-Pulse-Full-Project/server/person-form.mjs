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
   Nothing is written to the Employee Master before the right OTP. RHR: the Regional HR of the site's region
   (site-staff-routing.mjs); a site of no region sends it to both. The OTP: six digits, 15 minutes, five wrong tries, one
   request a minute for a login, single use, kept only as a hash; entered by whoever asked or by the RHR it was sent to.
   At the OTP an employee whose boxes changed meanwhile is named and stays in the list; the rest are saved. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {isProjectManager} from './pm-access.mjs';
import {refusal, routeNeed} from './user-access-catalog.mjs';
import {loadPeople, isoDate, needsLicence} from './dashboard-data.mjs';
import {reportBankDetails} from './employee-master-register.mjs';
import {SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {queueTelegram} from './telegram.mjs';
import {currentWorkingHours, hoursLabel, loadWorkingHours, normalizeWorkingHours, workingHoursProblem} from './working-hours.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = value => value === null || value === undefined ? '' : String(value).trim();
const sourceKey = label => String(label).toUpperCase().replace(/[^A-Z0-9]/g, '');
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const showDay = day => ISO.test(day || '') ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';

/** The boxes: label, the joining form's heading(s), the workbook columns that hold it (the first is the one written when the line has none). */
export const PERSON_FORM_FIELDS = Object.freeze({
  designation: {label: 'Designation', office: ['Designation *'], line: 'designation'},
  // Added on the owner's word, 21 Dec 2026 ("in this form also add working hours, resident employee category, department").
  department: {label: 'Department', office: ['Department *', 'Department'], line: 'department'},
  category: {label: 'Employee category', office: ['Employee Category'], line: 'category'},
  workingHours: {label: 'Working hours', office: ['Working Hours *'], line: 'workingHours'},
  resident: {label: 'Resident', office: ['Resident'], source: ['RESIDENT', 'RESIDENTTYPE', 'RESIDENTCATEGORY']},
  uan: {label: 'UAN', office: ['UAN', 'UAN No.'], source: ['UAN', 'UANNO', 'UANNUMBER']},
  pan: {label: 'PAN', office: ['PAN No.'], source: ['PANNO', 'PANCARDNUMBER', 'PAN', 'PANNUMBER', 'PANCARDNO', 'PANCRD']},
  bankName: {label: 'Bank name', office: ['Bank Name'], line: 'bankName'},
  ifscCode: {label: 'IFSC code', office: ['IFSC Code'], line: 'ifscCode'},
  branch: {label: 'Branch', office: ['Branch Name'], line: 'branch'},
  accountNo: {label: 'Account no.', office: ['New Account No', 'Bank Account No'], line: 'accountNo'},
  vtcNo: {label: 'VT certificate no.', office: ['VT Certificate No.'], source: ['VTCERTIFICATENO', 'VTCNO', 'VTCNUMBER']},
  vtcTill: {label: 'VTC valid upto', office: ['VTC Valid Upto'], source: ['VTCVALIDUPTO', 'VTCDATETO', 'VTCEXPREDDATE', 'VTCEXPIREDDATE'], date: true},
  refType: {label: 'Reference type', office: ['Reference Type'], source: ['REFERENCETYPE']},
  refName: {label: 'Reference name', office: ['Reference Name'], source: ['REFERENCENAME', 'REFERENCEBY', 'REFERREDBY', 'REFERENCE']},
});
export const REFERENCE_TYPES = Object.freeze(['Employee', 'Contractor', 'Local resident', 'Walk-in', 'Other']);
export const RESIDENT_TYPES = Object.freeze(['CAMP', 'LOCAL', 'Non-local']);
/* Working hours as the Working Hour Master names them ("12", "12 hrs" → "12 hours"); anything else as written. */
const hoursShown = value => { const m = text(value).toLowerCase().match(/^0?(\d{1,2})(?:\.0+)?\s*(?:h|hr|hrs|hour|hours)?\.?$/); return m && Number(m[1]) >= 1 && Number(m[1]) <= 24 ? hoursLabel(Number(m[1])) : text(value); };
const listed = (list, value) => list.find(one => one.toLowerCase() === text(value).toLowerCase());
const SENSITIVE = new Set(['uan', 'pan', 'accountNo', 'ifscCode']);

/** A typed box as it is kept; refuses what cannot be one. */
export function cleanPersonField(field, value, today = '', hours = currentWorkingHours()) {
  const raw = text(value).replace(/\s+/g, ' ');
  if (field === 'designation') { if (raw.length < 2 || raw.length > 80) fail('Choose the designation.'); return raw; }
  if (field === 'department') { if (raw.length < 2 || raw.length > 80) fail('Choose the department.'); return raw; }
  if (field === 'workingHours') { const v = normalizeWorkingHours(raw, hours); if (!v) fail(workingHoursProblem(raw, hours) || 'Choose the working hours.'); return v; }
  if (field === 'resident') { const hit = listed(RESIDENT_TYPES, raw); if (!hit) fail('Choose the resident type from the list: CAMP, LOCAL or Non-local.'); return hit; }
  if (field === 'uan') { const v = raw.replace(/\s/g, ''); if (!/^\d{12}$/.test(v)) fail('UAN is 12 digits.'); return v; }
  if (field === 'pan') { const v = raw.replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) fail('PAN is 5 letters, 4 digits and 1 letter, e.g. ABCPS1234K.'); return v; }
  if (field === 'ifscCode') { const v = raw.replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v)) fail('IFSC is 11 characters and its 5th is a zero, e.g. SBIN0001234.'); return v; }
  if (field === 'accountNo') { const v = raw.replace(/\s/g, ''); if (!/^\d{9,18}$/.test(v)) fail('Account no. is 9 to 18 digits.'); return v; }
  if (field === 'vtcTill') {
    if (!ISO.test(raw) || new Date(raw + 'T00:00:00Z').toISOString().slice(0, 10) !== raw) fail('Enter the VTC valid upto date.');
    if (today && raw > String(Number(today.slice(0, 4)) + 25) + today.slice(4)) fail('VTC valid upto is more than 25 years away. Check the year.');
    return raw;
  }
  if (field === 'refType') { const hit = REFERENCE_TYPES.find(one => one.toLowerCase() === raw.toLowerCase()); if (!hit) fail('Choose the reference type from the list.'); return hit; }
  if (raw.length > 80) fail(`${PERSON_FORM_FIELDS[field].label} is too long (80 letters at most).`);
  if (!/[A-Za-z0-9]/.test(raw)) fail(`Enter the ${PERSON_FORM_FIELDS[field].label.toLowerCase()}.`);
  return raw;
}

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
    if (field === 'designation' && form) value = text(form.data?.designationTitle) || value || text(form.designation);
    // As the Employee Master lists a joined employee: the department master's name first, the form's own category last.
    if (field === 'department' && form) value = text(form.department) || value;
    if (field === 'category' && form && !value) value = text(form.data?.category);
    if (!value && spec.line) value = text(spec.line in bank ? bank[spec.line] : data[spec.line]);
    if (spec.source) {
      const used = spec.source.find(key => over[key]) || spec.source.find(key => src[key]);
      keys[field] = used || spec.source[0];
      if (!value && used) value = over[used] || src[used];
    }
    values[field] = spec.date ? isoDate(value) : field === 'refType' ? (listed(REFERENCE_TYPES, value) || value) : field === 'resident' ? (listed(RESIDENT_TYPES, value) || value)
      : field === 'workingHours' ? hoursShown(value) : value;
  }
  return {values, keys};
}

export const PERSON_OTP_MINUTES = 15, PERSON_OTP_TRIES = 5, PERSON_OTP_RESEND_SECONDS = 60, PERSON_OTP_MAX = 60;
export const PERSON_OTP_SOURCE = 'HR Analytics person form (RHR OTP)';
const norm = value => String(value ?? '').trim().toLowerCase();
const UUID = /^[0-9a-f-]{36}$/i;
const otpHash = (id, otp) => createHash('sha256').update('person-form:' + id + ':' + otp).digest('hex');
/** The RHR who gets the OTP for a site: [{name,username}]. */
export function personFormRhr(siteCode) {
  const one = siteStaffRegionalHr(siteCode);
  return (one ? [one] : SITE_STAFF_REGIONAL_HR).map(r => ({name: r.name, username: r.username}));
}
/* A value as Telegram shows it: a bank, UAN or PAN number by its last 4 characters only. */
const told = (field, value) => !value ? '(blank)' : SENSITIVE.has(field) ? '••••' + String(value).slice(-4) : PERSON_FORM_FIELDS[field].date ? showDay(value) : value;
/** The parts of the RHR's message (Telegram takes 4,096 characters): the numbered employees, the OTP in the last part. */
export function personOtpMessages({rows, otp, requestedBy, minutes = PERSON_OTP_MINUTES, max = 3800}) {
  const blocks = ['🧾 Employee details: your OTP is needed\n' + `${rows.length} employee${rows.length === 1 ? '' : 's'} · asked by ${requestedBy}\n`,
    ...rows.map((row, index) => [`${index + 1}. ${row.employee_code} · ${row.employee_name} · ${row.site_name}`,
      ...Object.entries(row.changes).filter(([field]) => PERSON_FORM_FIELDS[field]).map(([field, change]) => `   ${PERSON_FORM_FIELDS[field].label}: ${told(field, change.from)} → ${told(field, change.to)}`)].join('\n')),
    `\nOTP: ${otp}\nValid for ${minutes} minutes. Tell the OTP only if the list is right. Nothing changes in the Employee Master until it is entered in HR Pulse.`];
  const parts = []; let part = '';
  for (const block of blocks) { if (part && (part + '\n' + block).length > max) { parts.push(part); part = block; } else part = part ? part + '\n' + block : block; }
  parts.push(part);
  return parts.length > 1 ? parts.map((text, index) => `${text}\n\n(part ${index + 1} of ${parts.length})`) : parts;
}

/** deps: hours() → the Working Hour Master's active hours; now(), people() → loadPeople's answer, saved() after the Employee Master changed, writeJoined (service.mjs writeJoinedFromMaster), notify(db,key,usernames,message). */
export function createPersonForm(pool, {now = () => Date.now(), people = () => loadPeople(pool), saved = () => {}, writeJoined, hours = () => loadWorkingHours(pool),
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt')} = {}) {
  const indiaDay = () => new Date(now() + 19_800_000).toISOString().slice(0, 10);
  const showTime = at => { const t = new Date(new Date(at).getTime() + 19_800_000).toISOString(); return `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}, ${t.slice(11, 16)}`; };
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => String(profile.name || profile.actor || '').trim().slice(0, 80);
  const keyOf = person => person.number ? 'n:' + person.number : 'id:' + person.id;
  const labelsOf = changes => Object.keys(changes).filter(field => PERSON_FORM_FIELDS[field]).map(field => PERSON_FORM_FIELDS[field].label);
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
    const line = person.source === 'register' ? (await db.query(`SELECT id::text AS id,version,data FROM hr_employee_master_register WHERE id::text=$1 ${lock}`, [person.id])).rows[0] : null;
    const formId = person.joinedId || (person.source === 'joining' ? person.id : '');
    const form = formId ? (await db.query(`SELECT e.id::text AS id,e.version,e.status,e.data,des.name AS designation,dep.name AS department FROM hr_records e
      LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
      LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=e.data->>'departmentId' WHERE e.id::text=$1 AND e.kind='employees'`, [formId])).rows[0] : null;
    if (!line && !form) fail('The Employee Master record of this employee was not found.', 404);
    return {line, form};
  }
  /** The OTPs that still work, by id. */
  const liveBatches = async db => new Map((await db.query(`SELECT * FROM hr_person_form_batches WHERE status='PENDING' AND expires_at>$1`, [new Date(now())])).rows.map(row => [row.id, row]));
  const batchView = (row, profile, count = row.people) => ({id: row.id, sentTo: row.rhr.map(r => r.name), count, requestedBy: row.requested_name || row.requested_by, expires: new Date(row.expires_at).toISOString(),
    triesLeft: Math.max(0, PERSON_OTP_TRIES - row.wrong), mine: actorOf(profile) === norm(row.requested_by) || row.rhr.some(r => norm(r.username) === actorOf(profile))});

  async function waitingList(profile) {
    editor(profile);
    const ids = await siteIds(pool, profile), live = await liveBatches(pool);
    const {rows} = await pool.query(`SELECT * FROM hr_person_form_requests WHERE status='WAITING' ORDER BY requested_at,id`);
    const mine = rows.filter(row => ids === null || ids.map(String).includes(String(row.site_id))), count = new Map();
    for (const row of mine) if (live.has(row.batch_id)) count.set(row.batch_id, (count.get(row.batch_id) || 0) + 1);
    return {max: PERSON_OTP_MAX, minutes: PERSON_OTP_MINUTES,
      rows: mine.map(row => ({id: row.id, person: row.person_id, code: row.employee_code, name: row.employee_name, site: row.site_name, rhr: personFormRhr(row.site_code).map(r => r.name), fields: labelsOf(row.changes),
        requestedBy: row.requested_name || row.requested_by, at: showTime(row.requested_at), note: row.note || '', batch: live.has(row.batch_id) ? row.batch_id : null})),
      batches: [...count].map(([id, n]) => batchView(live.get(id), profile, n))};
  }

  async function personForm(profile, params) {
    if (params.get('waiting')) return waitingList(profile);
    const {person, site, siteName} = await personOf(profile, params.get('person'));
    const {line, form} = await records(pool, person), {values} = personFormValues(line, form);
    const kept = (await pool.query(`SELECT * FROM hr_person_form_requests WHERE person_key=$1 AND status='WAITING' ORDER BY requested_at DESC LIMIT 1`, [keyOf(person)])).rows[0];
    const batch = kept?.batch_id ? (await liveBatches(pool)).get(kept.batch_id) : null;
    return {person: {id: person.id, code: person.code, name: person.name, site: siteName, gone: Boolean(person.gone), source: form ? 'Joining form' : 'Imported from Excel'},
      values, line: line?.version ?? null, form: form?.version ?? null, referenceTypes: REFERENCE_TYPES, residentTypes: RESIDENT_TYPES,
      workingHours: (await hours().catch(() => currentWorkingHours())).map(hoursLabel), today: indiaDay(), rhr: personFormRhr(site?.code || '').map(r => r.name),
      // The change waiting for the RHR's OTP: shown to this login because it may edit the form itself.
      waiting: kept ? {id: kept.id, fields: labelsOf(kept.changes), values: Object.fromEntries(Object.entries(kept.changes).map(([field, change]) => [field, change.to])),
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
    bankWhole(before, changed);
    return {before, keys, changed};
  }
  function bankWhole(before, changed) {
    const after = {...before, ...changed};
    if (['bankName', 'ifscCode', 'accountNo'].some(field => field in changed) && !(after.bankName && after.ifscCode && after.accountNo)) fail('Bank name, IFSC code and account no. go together. Enter all three.');
  }
  /** Writes the changed boxes where the Employee Master reads them, with the audit; returns what was written. */
  async function write(db, profile, person, siteName, {line, form}, before, keys, changed, more = {}) {
    const written = [];
    if (form) {
      if (!writeJoined) fail('Saving the joining form from here is not available on this server.', 503);
      const office = Object.fromEntries(Object.entries(changed).map(([field, value]) => [PERSON_FORM_FIELDS[field].office[0], value]));
      await writeJoined(db, profile, form.id, form.version, office);
      written.push('joining form');
    }
    if (line) {
      const patch = {}, over = {};
      for (const [field, value] of Object.entries(changed)) {
        const spec = PERSON_FORM_FIELDS[field];
        if (spec.line) patch[spec.line] = value; else over[keys[field]] = spec.date ? showDay(value) : value;
      }
      if (Object.keys(over).length) patch.sourceOverrides = {...(line.data?.sourceOverrides && typeof line.data.sourceOverrides === 'object' ? line.data.sourceOverrides : {}), ...over};
      await db.query('UPDATE hr_employee_master_register SET data=data||$2::jsonb,version=version+1 WHERE id::text=$1', [line.id, JSON.stringify(patch)]);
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
    const {person, site, siteName} = await personOf(profile, input?.person);
    if (person.gone) fail('This employee has left. Their details are changed in Employee Master › Edit.', 409);
    const typed = input?.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : fail('Invalid request.');
    const key = keyOf(person), id = randomUUID(), allowed = Object.hasOwn(typed, 'workingHours') ? await hours() : undefined;
    const out = await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form:' + key]);
      const {line, form} = await records(db, person);
      if (line && input.line !== line.version) fail('This employee was changed while the form was open. Close it and open it again.', 409);
      if (form && input.form !== form.version) fail('The joining form of this employee changed while the form was open. Close it and open it again.', 409);
      const {before, changed} = plan(line, form, typed, allowed);
      const changes = Object.fromEntries(Object.entries(changed).map(([field, to]) => [field, {from: before[field], to}]));
      // One change waits per employee: a new one replaces it (an OTP already out no longer saves the old one).
      await db.query(`UPDATE hr_person_form_requests SET status='REPLACED',batch_id=NULL WHERE person_key=$1 AND status='WAITING'`, [key]);
      await db.query(`INSERT INTO hr_person_form_requests(id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes,requested_by,requested_name,requested_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [id, key, person.id, person.code, person.name, person.siteId || null, site?.code || '', siteName, JSON.stringify(changes), actorOf(profile), nameOf(profile), new Date(now())]);
      await audit(db, profile.actor, 'PERSON_FORM_KEPT', id, {code: person.code, name: person.name, site: siteName, fields: labelsOf(changed)});
      return {waiting: true, id, code: person.code, name: person.name, fields: labelsOf(changed), rhr: personFormRhr(site?.code || '').map(r => r.name)};
    });
    if (!input.send) return out;
    // The change is kept whatever happens to the OTP: a refusal (asked less than a minute ago) is said, not thrown.
    try { return {...out, batch: (await send(profile, {ids: [id]})).batches[0]}; } catch (error) { return {...out, notSent: error.message}; }
  }

  /** One OTP for the ticked changes: a list, and an OTP, for each RHR. */
  async function send(profile, input) {
    editor(profile);
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : []).map(String))];
    if (!ids.length || ids.length > 500 || ids.some(id => !UUID.test(id))) fail('Tick the employees whose changes go to the RHR.');
    const allowed = await siteIds(pool, profile), actor = actorOf(profile);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['person-form-otp:' + actor]);
      const rows = (await db.query(`SELECT * FROM hr_person_form_requests WHERE id=ANY($1::uuid[]) AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [ids])).rows;
      if (!rows.length) fail('These changes are not waiting any more. Read the list again.', 409);
      if (allowed !== null && rows.some(row => !allowed.map(String).includes(String(row.site_id)))) fail('An employee ticked is not at a site assigned to your login.', 403);
      const last = (await db.query('SELECT requested_at FROM hr_person_form_batches WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < PERSON_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute; the changes stay in the waiting list.', 429);
      const groups = new Map();
      for (const row of rows) {
        const rhr = personFormRhr(row.site_code), key = rhr.map(r => r.username).sort().join(',');
        if (!groups.has(key)) groups.set(key, {rhr, rows: []});
        groups.get(key).rows.push(row);
      }
      for (const group of groups.values()) if (group.rows.length > PERSON_OTP_MAX) fail(`One OTP takes ${PERSON_OTP_MAX} employees at most. ${group.rows.length} are ticked for ${group.rhr.map(r => r.name).join(' / ')}: untick some and send them next.`);
      // A new request replaces the OTP these changes were sent with; the other changes of that list go back to waiting.
      const old = [...new Set(rows.map(row => row.batch_id).filter(Boolean))];
      if (old.length) {
        await db.query(`UPDATE hr_person_form_batches SET status='REPLACED',otp_hash=NULL WHERE id=ANY($1::uuid[]) AND status='PENDING'`, [old]);
        await db.query(`UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=ANY($1::uuid[]) AND status='WAITING'`, [old]);
      }
      const batches = [], requestedBy = nameOf(profile), at = new Date(now()), expires = new Date(now() + PERSON_OTP_MINUTES * 60_000);
      for (const group of groups.values()) {
        const id = randomUUID(), otp = String(randomInt(100000, 1000000)), mine = group.rows.map(row => row.id);
        await db.query(`INSERT INTO hr_person_form_batches(id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [id, JSON.stringify(group.rhr), otpHash(id, otp), mine.length, expires, actor, requestedBy, at]);
        await db.query(`UPDATE hr_person_form_requests SET batch_id=$1,note='' WHERE id=ANY($2::uuid[])`, [id, mine]);
        const parts = personOtpMessages({rows: group.rows, otp, requestedBy});
        for (const [index, part] of parts.entries()) await notify(db, parts.length > 1 ? `person-form-otp:${id}:${index}` : `person-form-otp:${id}`, group.rhr.map(r => r.username), part);
        await audit(db, profile.actor, 'PERSON_FORM_OTP_REQUEST', id, {sentTo: group.rhr.map(r => r.username), employees: group.rows.map(row => ({code: row.employee_code, name: row.employee_name, site: row.site_name, fields: labelsOf(row.changes)}))});
        batches.push({id, sentTo: group.rhr.map(r => r.name), count: mine.length, requestedBy, expires: expires.toISOString(), triesLeft: PERSON_OTP_TRIES, mine: true});
      }
      return {batches};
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
    if (!Object.keys(changed).length) fail('has nothing to save.');
    bankWhole(before, changed);
    const written = await write(db, profile, person, row.site_name, found, before, keys, changed, {requestedBy: row.requested_by, rhr: batch.rhr.map(r => r.username), otpRequest: batch.id});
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
      const rows = (await db.query(`SELECT * FROM hr_person_form_requests WHERE batch_id=$1 AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [batch.id])).rows;
      const done = [], refused = [];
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

  async function personFormSave(profile, input) {
    const action = String(input?.action || '');
    if (!action) return keep(profile, input);
    if (action === 'send') return send(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    if (action === 'remove') return remove(profile, input);
    return fail('This action is not known.');
  }
  return {personForm, personFormSave};
}

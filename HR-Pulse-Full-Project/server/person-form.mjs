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
     Employee Master tab's own column.
   A person with both gets both, so the two never disagree. No approval and no OTP: the audit says who changed what
   (PERSON_FORM_SAVED; bank, UAN and PAN by name only, never the number), and a changed bank account is told to the
   Directors by the Audit Trail as any bank change is. A box that holds a value cannot be emptied here. */
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {isProjectManager} from './pm-access.mjs';
import {refusal, routeNeed} from './user-access-catalog.mjs';
import {loadPeople, isoDate, needsLicence} from './dashboard-data.mjs';
import {reportBankDetails} from './employee-master-register.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = value => value === null || value === undefined ? '' : String(value).trim();
const sourceKey = label => String(label).toUpperCase().replace(/[^A-Z0-9]/g, '');
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const showDay = day => ISO.test(day || '') ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';

/** The boxes: label, the joining form's heading(s), the workbook columns that hold it (the first is the one written when the line has none). */
export const PERSON_FORM_FIELDS = Object.freeze({
  designation: {label: 'Designation', office: ['Designation *'], line: 'designation'},
  uan: {label: 'UAN', office: ['UAN', 'UAN No.'], source: ['UAN', 'UANNO', 'UANNUMBER']},
  pan: {label: 'PAN', office: ['PAN No.'], source: ['PANNO', 'PANCARDNUMBER', 'PAN', 'PANNUMBER', 'PANCARDNO']},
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
const SENSITIVE = new Set(['uan', 'pan', 'accountNo', 'ifscCode']);

/** A typed box as it is kept; refuses what cannot be one. */
export function cleanPersonField(field, value, today = '') {
  const raw = text(value).replace(/\s+/g, ' ');
  if (field === 'designation') { if (raw.length < 2 || raw.length > 80) fail('Choose the designation.'); return raw; }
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
    if (!value && spec.line) value = text(spec.line === 'designation' ? data.designation : bank[spec.line]);
    if (spec.source) {
      const used = spec.source.find(key => over[key]) || spec.source.find(key => src[key]);
      keys[field] = used || spec.source[0];
      if (!value && used) value = over[used] || src[used];
    }
    values[field] = spec.date ? isoDate(value) : field === 'refType' ? (REFERENCE_TYPES.find(one => one.toLowerCase() === value.toLowerCase()) || value) : value;
  }
  return {values, keys};
}

/** deps: now(), people() → loadPeople's answer, saved() after the Employee Master changed, writeJoined (service.mjs writeJoinedFromMaster). */
export function createPersonForm(pool, {now = () => Date.now(), people = () => loadPeople(pool), saved = () => {}, writeJoined} = {}) {
  const indiaDay = () => new Date(now() + 19_800_000).toISOString().slice(0, 10);
  async function personOf(profile, id) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to open this form.', 403);
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person) fail('This employee is not on the Employee Master any more.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This employee is not at a site assigned to your login.', 403);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
  }
  /** The two records of the person as they are now. */
  async function records(db, person, lock = '') {
    const line = person.source === 'register' ? (await db.query(`SELECT id::text AS id,version,data FROM hr_employee_master_register WHERE id::text=$1 ${lock}`, [person.id])).rows[0] : null;
    const formId = person.joinedId || (person.source === 'joining' ? person.id : '');
    const form = formId ? (await db.query(`SELECT e.id::text AS id,e.version,e.status,e.data,des.name AS designation FROM hr_records e
      LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId' WHERE e.id::text=$1 AND e.kind='employees'`, [formId])).rows[0] : null;
    if (!line && !form) fail('The Employee Master record of this employee was not found.', 404);
    return {line, form};
  }

  async function personForm(profile, params) {
    const {person, siteName} = await personOf(profile, params.get('person'));
    const {line, form} = await records(pool, person), {values} = personFormValues(line, form);
    return {person: {id: person.id, code: person.code, name: person.name, site: siteName, gone: Boolean(person.gone), source: form ? 'Joining form' : 'Imported from Excel'},
      values, line: line?.version ?? null, form: form?.version ?? null, referenceTypes: REFERENCE_TYPES, today: indiaDay(),
      // The driving licence of a driver or operator, shown on the form; it is changed in the Update licence box (licence-update.mjs).
      licence: needsLicence(person) ? {dlNo: text(person.dlNo), dlTillLabel: showDay(person.dlTill), expired: Boolean(person.dlTill && person.dlTill < indiaDay())} : null};
  }

  async function personFormSave(profile, input) {
    const {person, siteName} = await personOf(profile, input?.person);
    if (person.gone) fail('This employee has left. Their details are changed in Employee Master › Edit.', 409);
    const typed = input?.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : fail('Invalid request.');
    const db = await pool.connect();
    let out;
    try {
      await db.query('BEGIN');
      const {line, form} = await records(db, person, 'FOR UPDATE');
      if (line && input.line !== line.version) fail('This employee was changed while the form was open. Close it and open it again.', 409);
      if (form && input.form !== form.version) fail('The joining form of this employee changed while the form was open. Close it and open it again.', 409);
      const {values: before, keys} = personFormValues(line, form), today = indiaDay(), changed = {};
      for (const field of Object.keys(PERSON_FORM_FIELDS)) {
        if (!Object.hasOwn(typed, field)) continue;
        const raw = text(typed[field]);
        if (raw === before[field]) continue;
        if (!raw) { if (before[field]) fail(`${PERSON_FORM_FIELDS[field].label} cannot be emptied here. Type the right value, or clear it in Employee Master › Edit.`); continue; }
        const value = cleanPersonField(field, raw, today);
        if (value !== before[field]) changed[field] = value;
      }
      if (!Object.keys(changed).length) fail('Make a change before saving.');
      const after = {...before, ...changed};
      if (['bankName', 'ifscCode', 'accountNo'].some(field => field in changed) && !(after.bankName && after.ifscCode && after.accountNo)) fail('Bank name, IFSC code and account no. go together. Enter all three.');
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
          [profile.actor, line.id, {source: 'HR Analytics person form', fields: [...Object.keys(patch).filter(key => key !== 'sourceOverrides'), ...Object.keys(over).map(key => 'source:' + key)]}]);
        written.push('Employee Master line');
      }
      const plain = Object.fromEntries(Object.keys(changed).filter(field => !SENSITIVE.has(field)).map(field => [field, {from: before[field], to: changed[field]}]));
      await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'PERSON_FORM_SAVED','personForm',$2,$3)",
        [profile.actor, person.id, {code: person.code, name: person.name, site: siteName, fields: Object.keys(changed).map(field => PERSON_FORM_FIELDS[field].label), changes: plain, written}]);
      await db.query('COMMIT');
      out = {saved: true, code: person.code, name: person.name, fields: Object.keys(changed).map(field => PERSON_FORM_FIELDS[field].label), written};
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
    try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }
  return {personForm, personFormSave};
}

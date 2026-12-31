/* The Aadhaar card scan and the driving licence scan on the employee form of the person card (person-form.mjs).

   Owner, 29 December 2026, with the employee form of a Tipper Driver under "Excel import in HR": "while updating the
   employee i want to bring here the aadhaar as well as driving licence scan here also and first make it mandate and
   take the reference as it is already developed while employee joining"; shown six points with a suggested answer
   each and docs/Employee-Form-Aadhaar-Licence-Scan-Preview.html, "Yes, build it".

     GET  person-scans?person=<id>              → what is on record: {aadhaar, licence, bank, missing}
     GET  person-scans?person=<id>&file=<KIND>  → the file itself (AADHAAR, DL_COMPLETE, DL_FRONT, DL_BACK, PASSBOOK, PHOTO)
     POST person-scans {person,kind,file}       → keeps the scan; an earlier one of that kind is kept as REPLACED

   1. Mandatory: the Aadhaar card scan for everybody, the driving licence scan (front and back) for a driver or
      operator. Without them Send OTP is refused (person-form.mjs `send`, through `lacking`); Keep in waiting list
      is not.
   2. The scan is read by the joining form's own reader (/api/aadhaar/scan) in the browser; this file only keeps the
      picture. A picture is kept at once, with no OTP: it changes no box of the Employee Master. The boxes it fills
      on the form are saved as any box is, after the OTPs.
   3. A person with a joining form whose Document Checklist holds the Aadhaar or the driving licence has it on
      record already ("With the joining form").
   4. Kept by employee number (person_key), so it stays with the person when the line changes. Never in a purge.
   5. The bank passbook scan (29 Dec 2026, with the Scan documents block on the screen: "here also add upload passbook option. We
      also make that also mandate"; shown docs/Bank-Passbook-Mandatory-Preview.html with eight points, "Build as shown"): kind
      PASSBOOK, the first page of the passbook or a cancelled cheque, for everybody. Mandatory as the Aadhaar scan is: Send OTP is
      refused without it, Keep in waiting list is not. It is only kept, never read: the bank boxes are typed by HR as before. A
      person whose joining form's Document Checklist holds the bank proof has it on record already.
   6. The candidate photo (29 Dec 2026, with the Scan documents block on the screen: "in this also add upload candidate photo also
      at side of bank passbook scan plz discuss and implement it and make it live"; built without a preview, the choices are the
      build's): kind PHOTO, a JPG or PNG picture of the employee (never a PDF), for everybody. First released optional; asked whether it should be mandatory like the
      Aadhaar and passbook scans, he said the same day: "yes make candidate photo mandatory and make it live". So it is in
      `missing` ("Candidate photo") and Send OTP is refused without it; Keep in waiting list is not. Only kept, never read. A person whose joining form's Document Checklist holds the Candidate photo has it on
      record already.
   Who: a login that may edit Employee Master, for a person at a site of the login (as the form itself). */
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {loadPeople, needsLicence, employeeNumber} from './dashboard-data.mjs';
import {shotOf} from './licence-verify.mjs';
import {mayEditPerson} from './person-form.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const norm = value => String(value ?? '').trim().toLowerCase();

export const SCAN_KINDS = Object.freeze({AADHAAR: 'Aadhaar card', DL_COMPLETE: 'Driving licence (both sides)', DL_FRONT: 'Driving licence (front)', DL_BACK: 'Driving licence (back)', PASSBOOK: 'Bank passbook', PHOTO: 'Candidate photo'});
/* Employee Master › View › Document Checklist › Upload documents (31 Dec 2026, docs/Document-Scanner-Preview.html, "Build step 1"):
   every other line of the checklist may be kept here too, one ACTIVE file a person and document. They are not asked by the
   employee form (scansMissing), so nothing there changes. The names are the checklist's (employeeUpdateSections.ts). */
export const DOCUMENT_KINDS = Object.freeze({PAN: 'PAN', EDUCATION: 'Education certificates', EMPLOYMENT: 'Previous employment / experience proof', UAN_PF: 'UAN / PF details', ESIC: 'ESIC details', VTC: 'VTC certificate',
  MEDICAL: 'Medical fitness certificate', DL_CONSENT: 'Driving licence check consent', COMPETENCY: 'Operator competency certificate', ADDRESS: 'Address proof', POLICE: 'Police verification', SELF_DECLARATION: 'Self declaration form'});
export const AADHAAR_SCAN = 'Aadhaar card scan', LICENCE_SCAN = 'Driving licence scan', BANK_SCAN = 'Bank passbook scan', PHOTO_SCAN = 'Candidate photo';
/* The joining form's Document Checklist names (EmployeeLocation.tsx). */
const JOINING_AADHAAR = 'Aadhaar (masked display)', JOINING_LICENCE = 'Driving licence', JOINING_BANK = 'Bank proof / cancelled cheque', JOINING_PHOTO = 'Candidate photo';
const WORDS = {
  AADHAAR: {missing: 'Add the Aadhaar card (a photo or a scan).', big: 'The Aadhaar card file is larger than 2 MB. Take the photo again at a lower size.', kind: 'The Aadhaar card', fallback: 'aadhaar-card'},
  DL_COMPLETE: {missing: 'Add a driving licence showing both sides.', big: 'The driving licence file is larger than 2 MB.', kind: 'The driving licence', fallback: 'driving-licence'},
  DL_FRONT: {missing: 'Add the front of the driving licence (a photo or a scan).', big: 'The driving licence file is larger than 2 MB. Take the photo again at a lower size.', kind: 'The driving licence', fallback: 'driving-licence-front'},
  DL_BACK: {missing: 'Add the back of the driving licence (a photo or a scan).', big: 'The driving licence file is larger than 2 MB. Take the photo again at a lower size.', kind: 'The driving licence', fallback: 'driving-licence-back'},
  PASSBOOK: {missing: 'Add the first page of the bank passbook, or a cancelled cheque (a photo or a scan).', big: 'The bank passbook file is larger than 2 MB. Take the photo again at a lower size.', kind: 'The bank passbook', fallback: 'bank-passbook'},
  PHOTO: {missing: 'Add the photo of the employee (a JPG or PNG picture).', big: 'The photo is larger than 2 MB. Take it again at a lower size.', kind: 'The candidate photo', fallback: 'candidate-photo'},
};

const wordsOf = kind => WORDS[kind] || {missing: `Add the document: ${DOCUMENT_KINDS[kind]}.`, big: `The file of ${DOCUMENT_KINDS[kind]} is larger than 2 MB.`, kind: DOCUMENT_KINDS[kind], fallback: DOCUMENT_KINDS[kind].toLowerCase().replace(/[^a-z]+/g, '-')};

/** What is still missing of the scans, in the form's words. */
export function scansMissing(status) {
  return [...(status.aadhaar ? [] : [AADHAAR_SCAN]), ...(status.licence && !(status.licence.complete || status.licence.joining || (status.licence.front && status.licence.back)) ? [LICENCE_SCAN] : []), ...(status.bank ? [] : [BANK_SCAN]), ...(status.photo ? [] : [PHOTO_SCAN])];
}

/** deps: now(), people() → loadPeople's answer. */
export function createPersonScans(pool, {now = () => Date.now(), people = () => loadPeople(pool)} = {}) {
  const keyOf = person => person.number ? 'n:' + person.number : 'id:' + person.id;
  const formIdOf = person => person.joinedId || (person.source === 'joining' ? person.id : '');
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => String(profile.name || profile.actor || '').trim().slice(0, 80);
  async function personOf(profile, id) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to open this form.', 403);
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person) fail('This employee is not on the Employee Master any more.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This employee is not at a site assigned to your login.', 403);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
  }

  /** The scans of the people given: Map(person id → {aadhaar, licence, bank, photo, missing}). licence is null for a person who needs none. */
  async function statusOf(list) {
    const out = new Map(), keys = [...new Set(list.map(keyOf))], forms = [...new Set(list.map(formIdOf).filter(Boolean))];
    const kept = new Map(), joined = new Map();
    if (keys.length) {
      const {rows} = await pool.query(`SELECT person_key,kind,name,uploaded_by,uploaded_name,uploaded_at FROM hr_person_scans WHERE status='ACTIVE' AND person_key=ANY($1)`, [keys]);
      for (const row of rows) kept.set(row.person_key + '|' + row.kind, {source: 'UPLOAD', name: row.name, by: row.uploaded_name || row.uploaded_by, at: new Date(row.uploaded_at).toISOString()});
    }
    if (forms.length) {
      const names = [JOINING_AADHAAR, JOINING_LICENCE, JOINING_BANK, JOINING_PHOTO];
      const {rows} = await pool.query(`SELECT data->>'employeeId' AS id,data->>'documentType' AS type FROM hr_records WHERE kind='employeeDocuments' AND status='ACTIVE' AND data->>'employeeId'=ANY($1) AND data->>'documentType'=ANY($2)
        UNION SELECT e.id::text,t.type FROM hr_records e CROSS JOIN unnest($2::text[]) AS t(type) WHERE e.kind='employees' AND e.id::text=ANY($1) AND COALESCE(e.data->>t.type,e.data->'officeData'->>t.type,'')<>''`, [forms, names]);
      for (const row of rows) joined.set(row.id + '|' + row.type, {source: 'JOINING', name: '', by: '', at: ''});
    }
    for (const person of list) {
      const key = keyOf(person), form = formIdOf(person);
      const aadhaar = kept.get(key + '|AADHAAR') || (form && joined.get(form + '|' + JOINING_AADHAAR)) || null;
      const complete = kept.get(key + '|DL_COMPLETE') || null;
      const front = kept.get(key + '|DL_FRONT') || null, back = kept.get(key + '|DL_BACK') || null;
      const licence = needsLicence(person) ? {complete, front, back, joining: !complete && !(front && back) && Boolean(form && joined.get(form + '|' + JOINING_LICENCE))} : null;
      const bank = kept.get(key + '|PASSBOOK') || (form && joined.get(form + '|' + JOINING_BANK)) || null;
      const photo = kept.get(key + '|PHOTO') || (form && joined.get(form + '|' + JOINING_PHOTO)) || null;
      const status = {aadhaar, licence, bank, photo};
      out.set(String(person.id), {...status, missing: scansMissing(status)});
    }
    return out;
  }

  /** For Send OTP (person-form.mjs): Map(person id → the scans still missing), only for those who lack one. */
  async function lacking(ids) {
    const base = await people(), list = [...new Set(ids.map(String))].map(id => base.byId.get(id)).filter(person => person && !person.gone);
    const out = new Map();
    for (const [id, status] of await statusOf(list)) if (status.missing.length) out.set(id, status.missing);
    return out;
  }

  async function personScans(profile, params) {
    const {person} = await personOf(profile, params.get('person'));
    const kind = String(params.get('file') || '');
    if (kind) {
      if (!SCAN_KINDS[kind]) fail('This document is not known.', 404);
      const row = (await pool.query(`SELECT mime,name,data FROM hr_person_scans WHERE status='ACTIVE' AND person_key=$1 AND kind=$2 ORDER BY uploaded_at DESC LIMIT 1`, [keyOf(person), kind])).rows[0];
      if (!row) fail(formIdOf(person) ? 'This document was uploaded with the joining form: open it from the joining form\'s Document Checklist.' : 'This document is not on record for this employee.', 404);
      return {mime: row.mime, name: row.name, data: Buffer.from(row.data).toString('base64')};
    }
    return {person: person.id, ...(await statusOf([person])).get(String(person.id))};
  }

  async function personScanSave(profile, input) {
    const {person, siteName} = await personOf(profile, input?.person);
    if (person.gone) fail('This employee has left. Their details are changed in Employee Master › Edit.', 409);
    const kind = String(input?.kind || '');
    // checklist: the upload of the Document Checklist, which keeps any line of it, and the licence of other staff too.
    const checklist = input?.checklist === true, title = SCAN_KINDS[kind] || (checklist && DOCUMENT_KINDS[kind]);
    if (!title) fail('Choose the Aadhaar card, the driving licence, the bank passbook or the candidate photo.');
    if (!checklist && kind.startsWith('DL_') && !needsLicence(person)) fail('The driving licence scan is asked of drivers and operators only.');
    const file = shotOf(input?.file, wordsOf(kind)), id = randomUUID(), key = keyOf(person);
    if (kind === 'PHOTO' && file.mime === 'application/pdf') fail('The candidate photo must be a JPG or PNG picture, not a PDF.');
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // Keep one active licence format. A combined file is stored once, never copied as a back image.
      const replace=kind==='DL_COMPLETE'?['DL_COMPLETE','DL_FRONT','DL_BACK']:
        kind==='DL_FRONT'||kind==='DL_BACK'?['DL_COMPLETE',kind]:[kind];
      for(const old of replace)await db.query(`UPDATE hr_person_scans SET status='REPLACED' WHERE person_key=$1 AND kind=$2 AND status='ACTIVE'`, [key, old]);
      await db.query(`INSERT INTO hr_person_scans(id,person_key,person_id,site_id,employee_code,employee_name,kind,mime,name,size,data,uploaded_by,uploaded_name,uploaded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [id, key, person.id, String(person.siteId || ''), person.code || '', person.name || '', kind, file.mime, file.name, file.data.length, file.data, actorOf(profile), nameOf(profile), new Date(now())]);
      // The audit names the document and the file, never a number read from it.
      await db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [profile.actor, 'PERSON_SCAN_UPLOADED', 'personForm', person.id,
        {code: person.code, name: person.name, site: siteName, document: title, file: file.name, size: file.data.length, ...(checklist ? {source: 'Document Checklist upload'} : {})}]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
    return {person: person.id, ...(await statusOf([person])).get(String(person.id))};
  }

  return {personScans, personScanSave, lacking, statusOf};
}

/* Employee Master › View › Document Checklist reads these scans (29 Dec 2026: "after scanning Aadhaar card, driving
   license, and now the bank upload ... all three things should be saved in a document checklist which is there in
   employee master"; told it was not there, with three suggested answers, "Yes, build it").

     GET employee-master-register/<id>/scans             → {documents:[{kind,documentType,title,name,by,at,joiningNewer}]}
     GET employee-master-register/<id>/scans?kind=<KIND> → {name,mime,content}, with a VIEW_DOCUMENT line in the Audit Trail

   One copy: the file stays in hr_person_scans and is read from there, so "Scan again" on the form is what the
   checklist shows. Who: whoever may open that employee's View (the caller's `line` makes Employee Master's own
   check and answers the line's Employee ID and name). joiningNewer says the joining form holds a newer file of that
   checklist line: the View then shows the form's (the newer one shows). */
export const CHECKLIST_OF = Object.freeze({AADHAAR: JOINING_AADHAAR, DL_COMPLETE: JOINING_LICENCE, DL_FRONT: JOINING_LICENCE, DL_BACK: JOINING_LICENCE, PASSBOOK: JOINING_BANK, PHOTO: JOINING_PHOTO, ...DOCUMENT_KINDS});
/** The checklist's names a page of a pile can be (document-reader.mjs). */
export const PAGE_NAMES = Object.freeze([...new Set(Object.values(CHECKLIST_OF))]);
const titleOf = kind => SCAN_KINDS[kind] || DOCUMENT_KINDS[kind];
const ORDER = Object.keys(CHECKLIST_OF);

/** deps: line(profile,id) → {employeeId,name} or a refusal; formOf(id) → the joining form's record id, or ''. */
export function createEmployeeScans(pool, {line, formOf = async () => ''}) {
  return async function employeeScans(profile, id, params) {
    const who = await line(profile, id), number = employeeNumber(who.employeeId), key = number ? 'n:' + number : 'id:' + id;
    const kind = String(params?.get('kind') || '');
    if (kind) {
      if (!CHECKLIST_OF[kind]) fail('This document is not known.', 404);
      const row = (await pool.query(`SELECT id,mime,name,data FROM hr_person_scans WHERE status='ACTIVE' AND person_key=$1 AND kind=$2 ORDER BY uploaded_at DESC LIMIT 1`, [key, kind])).rows[0];
      if (!row) fail('This document is not on record for this employee.', 404);
      // Written before the file is handed over; if the line cannot be written, no file is. Never the file or a number.
      await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'VIEW_DOCUMENT','employeeDocuments',$2,$3)",
        [profile.actor, row.id, {employeeCode: who.employeeId || '', employeeName: who.name || '', documentType: CHECKLIST_OF[kind], scan: titleOf(kind), name: row.name || ''}]);
      return {name: row.name || titleOf(kind), mime: row.mime, content: Buffer.from(row.data).toString('base64')};
    }
    const {rows} = await pool.query(`SELECT kind,name,uploaded_by,uploaded_name,uploaded_at FROM hr_person_scans WHERE status='ACTIVE' AND person_key=$1 ORDER BY uploaded_at DESC`, [key]);
    const newest = new Map();
    for (const row of rows) if (CHECKLIST_OF[row.kind] && !newest.has(row.kind)) newest.set(row.kind, row);
    // mayAdd: this login may upload documents for the employee (the save checks it again, with the employee's site).
    const mayAdd = mayEditPerson(profile);
    if (!newest.size) return {documents: [], mayAdd};
    const form = await formOf(id), joinedAt = new Map();
    if (form) {
      const found = await pool.query(`SELECT data->>'documentType' AS type,max(updated_at) AS at FROM hr_records WHERE kind='employeeDocuments' AND data->>'employeeId'=$1 AND status='ACTIVE' AND data->>'documentType'=ANY($2) GROUP BY 1`,
        [String(form), [...new Set(Object.values(CHECKLIST_OF))]]);
      for (const row of found.rows) joinedAt.set(row.type, new Date(row.at).getTime());
    }
    return {mayAdd, documents: ORDER.filter(one => newest.has(one)).map(one => {
      const row = newest.get(one), at = new Date(row.uploaded_at);
      return {kind: one, documentType: CHECKLIST_OF[one], title: titleOf(one), name: row.name || titleOf(one), by: row.uploaded_name || row.uploaded_by || '', at: at.toISOString(),
        joiningNewer: (joinedAt.get(CHECKLIST_OF[one]) || 0) > at.getTime()};
    })};
  };
}

// Employee Master › Official Correspondence on the server (owner, 2 Jan 2027: "I want the bulk import option so that I can give the
// notices or letter to the bulk employees at a time … I want to see the history of that employee, what all notices and how many time";
// shown docs/Official-Correspondence-Bulk-And-History-Preview.html with 12 points, "Yes, build it … with all 12 suggested answers").
//
// - The wording stays in the letter form (public/official-correspondence.html): the browser makes every letter, one by one or in bulk,
//   with that one form, and sends the finished letter here. This file never writes a letter.
// - A letter belongs to the employee number. It is seen by whoever has the page, for the employees at the sites of the login.
// - Never deleted: withdrawn with a reason, kept in the history and not counted. A ref. no. is used once.
// - Suspension and termination: bulk keeps drafts only; they are issued from the single form, approved there.
// - 'import' takes the letters a PC kept in its browser before this, once each (import_key), with their replies and withdrawals.
import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {grantedMenus, selfOnly} from './modules.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber, samePerson} from './employee-number.mjs';
import {registerLines, shownSourceFields, displayEmployeeId} from './employee-master-register.mjs';
import {LETTER_TYPES, NEEDS_APPROVAL, NEEDS_REPLY, REPLIES, BULK_MAX, BACKDATE_DAYS, isDay, addDays, safeHtml, isImage} from './letter-rules.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = (value, max = 500) => value === null || value === undefined ? '' : String(value).replace(/\0/g, '').trim().slice(0, max);
const day = value => isDay(value) ? value : '';
const dmy = value => String(value || '').split('-').reverse().join('-');
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const LEFT = /^(left|exited|terminated|absconded|inactive|resigned)$/i;
const nameKey = name => String(name || '').toLowerCase().replace(/[^a-z]/g, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fy = date => { const y = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0); return `${String(y).slice(2)}-${String(y + 1).slice(2)}`; };

function access(profile) {
  if (selfOnly(profile) || isProjectManager(profile) || !grantedMenus(profile).has('Employee Master')) throw fail('Official Correspondence is not assigned to your account.', 403);
}

const COLUMNS = `l.id,l.ref,l.batch,l.employee_number AS number,l.employee_id AS "employeeId",l.name AS "employeeName",l.site_id::text AS "siteId",l.site,l.designation,l.department,
  l.type,to_char(l.letter_date,'YYYY-MM-DD') AS date,l.status,l.summary,l.reply_status AS "replyStatus",coalesce(to_char(l.reply_date,'YYYY-MM-DD'),'') AS "replyDate",
  coalesce(to_char(l.withdrawn_on,'YYYY-MM-DD'),'') AS "withdrawnOn",l.withdrawn_by AS "withdrawnBy",l.withdraw_reason AS "withdrawReason",l.emails,
  l.import_key IS NOT NULL AS imported,l.issued_by AS "issuedBy",l.issued_at AS "issuedAt"`;
const shape = ({summary, siteId: _site, number: _number, ...row}) => ({...summary, ...row, withdrawn: row.status === 'WITHDRAWN'});

/** The facts of a letter that lists and later letters read. Every date is a date, every word is cut: another login's page shows them. */
function summaryOf(record) {
  const charges = (Array.isArray(record.charges) ? record.charges : []).slice(0, 20).map(c => ({misconduct: text(c?.misconduct, 120), date: day(c?.date), place: text(c?.place, 300), details: text(c?.details, 4000)}));
  const months = Number(record.months), within = Number(record.replyWithin), d = record.details || {};
  return {charges, replyWithin: [1, 2, 3, 7].includes(within) ? within : null, months: [3, 6].includes(months) ? months : null,
    ...Object.fromEntries(['enquiryReportDate', 'extFrom', 'extTo', 'confirmFrom', 'absentSince', 'suspendFrom', 'revokeFrom'].map(k => [k, day(record[k]) || null])),
    enquiryBy: text(record.enquiryBy, 200) || null, closureOutcome: ['ACCEPTED', 'CAUTION', 'NOTPROVED'].includes(record.closureOutcome) ? record.closureOutcome : null,
    letterLang: /^[a-z]{2}$/.test(record.letterLang) ? record.letterLang : 'en', officeLang: record.officeLang === 'hi' ? 'hi' : 'en',
    prevRef: text(d.prevRef, 120), final: record.type === 'WRN' && d.warningLevel === 'FINAL', terminationType: text(d.terminationType, 10)};
}
/** The form as filled. Only the boxes the form prints as they are (its hand edits and pictures) can carry a tag. */
function detailsOf(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) throw fail('The letter is incomplete. Reload the page and make it again.');
  const out = {};
  for (const [key, value] of Object.entries(details).slice(0, 200)) {
    if (key === '__charges') { out[key] = (Array.isArray(value) ? value : []).slice(0, 20).map(c => ({misconduct: text(c?.misconduct, 120), date: day(c?.date), place: text(c?.place, 300), details: text(c?.details, 4000)})); continue; }
    if (!/^[A-Za-z_]\w{0,40}(:[^<>"]{0,60})?$/.test(key)) continue;
    if (typeof value === 'boolean') { out[key] = value; continue; }
    const words = String(value ?? '').replace(/\0/g, '');
    if (key === 'signatureImg' || key === 'sealImg') { if (!isImage(words) || words.length > 600_000) throw fail('The signature or seal picture must be a PNG or JPG under 300 KB.'); }
    else if (key.startsWith('editedCore')) { if (!safeHtml(words)) throw fail('The hand-edited letter holds something that cannot be kept. Press “Undo my edits” and edit it again.'); }
    else if (words.length > 8000) throw fail('One of the details of the letter is too long.');
    out[key] = words;
  }
  return out;
}
function checked(record, today, {draft = false, old = false} = {}) {
  const type = String(record?.type || ''), ref = text(record?.ref, 120), date = String(record?.date || '');
  if (!LETTER_TYPES[type]) throw fail('Choose the letter type.');
  const number = employeeNumber(String(record.employeeId || '').replace(/^\s*CML(?=\d)/i, 'CMLL'));
  if (!number) throw fail('Enter a valid Employee ID.');
  if (!isDay(date)) throw fail('Enter the letter date.');
  if (!draft && (!ref || /[<>"']/.test(ref))) throw fail('Enter the letter ref. no.');
  const details = detailsOf(record.details);
  if (!old) {
    if (date > today) throw fail('The letter date cannot be in the future.');
    if (date < addDays(today, -BACKDATE_DAYS)) throw fail(`The letter date cannot be more than ${BACKDATE_DAYS} days in the past.`);
    if (date < today && !text(details.backdateReason)) throw fail('Give the reason for backdating the letter.');
    if (!draft && NEEDS_APPROVAL.includes(type) && (details.approval !== 'Approved' || !text(details.approverName))) throw fail(`A ${LETTER_TYPES[type].toLowerCase()} must be approved before it is issued.`, 409);
  }
  const html = {employee: String(record.html?.employee || ''), office: String(record.html?.office || '')};
  if (!safeHtml(html.employee) || !safeHtml(html.office)) throw fail('The letter holds something that cannot be kept. Make it again from the form.');
  if (!old && !draft && (!html.employee || !html.office)) throw fail('The letter is incomplete. Reload the page and make it again.');
  return {type, ref, date, number, typedName: text(record.employeeName, 200), details, html, summary: summaryOf(record), designation: text(record.designation || details.designation, 200), department: text(record.department || details.department, 200)};
}

/** The Employee Master lines of the numbers, by number. */
async function linesOf(db, numbers) {
  const all = new Map(numbers.map(n => [n, []]));
  if (!numbers.length) return all;
  const {rows} = await db.query(`${registerLines(true)} SELECT id,site_id::text AS "siteId",site_name AS site,name,data,hr_employee_number(data->>'employeeId') AS number FROM lines
    WHERE hr_employee_number(data->>'employeeId')=ANY($1::text[]) ORDER BY id`, [numbers]);
  for (const row of rows) all.get(row.number)?.push(row);
  return all;
}
const inScope = (scope, siteId) => scope === null || scope.map(String).includes(String(siteId));
function personOf(row) {
  const data = row.data || {}, shown = shownSourceFields(data), source = shown.sourceValues || {};
  const gender = text(source.GENDER || data.officeData?.Gender || data.officeData?.['Gender *'], 20);
  return {employeeId: displayEmployeeId(text(data.employeeId, 40)), name: text(row.name, 200), region: text(data.region, 40), site: text(row.site, 120), siteId: row.siteId || '',
    department: text(data.department, 200), designation: text(data.designation, 200), status: text(data.status, 40), left: LEFT.test(text(data.status, 40)),
    contact: text(data.contact || shown.fallback?.contact, 20), email: text(data.email || shown.fallback?.email, 120), salutation: /^(f|female|woman|ms|mrs)/i.test(gender) ? 'Ms.' : /^(m|male|man|mr)/i.test(gender) ? 'Mr.' : '',
    sourceValues: {JOININGDATE: text(source.JOININGDATE, 40), PERMANENTADDRESS: text(source.PERMANENTADDRESS, 400)}};
}
/** One person of a number: {person} or {problem, status}. */
function pick(lines, scope) {
  if (!lines.length) return {problem: 'Not found in Employee Master', status: 404};
  const mine = lines.filter(l => inScope(scope, l.siteId));
  if (!mine.length) return {problem: 'This employee is at a site outside your login', status: 403};
  if (lines.some(l => nameKey(l.name) !== nameKey(lines[0].name) && !samePerson(l.name, lines[0].name))) return {problem: 'This Employee ID belongs to two people in Employee Master', status: 409};
  const people = mine.map(personOf);
  return {person: people.find(p => !p.left) || people[0]};
}

export function createLetters(pool, {today = indiaDay} = {}) {
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'letters',$3,$4)", [String(actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const result = await work(db); await db.query('COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  };
  const lettersOf = async (db, numbers) => (await db.query(`SELECT ${COLUMNS} FROM hr_letters l WHERE l.employee_number=ANY($1::text[]) AND l.status IN ('ISSUED','WITHDRAWN') ORDER BY l.letter_date DESC,l.added_at DESC`, [numbers])).rows;
  /** Every ref. no. already used that a new letter of these numbers could be given (an old letter used only the last 4 figures). */
  const takenOf = async (db, numbers) => (await db.query(`SELECT ref FROM hr_letters WHERE status IN ('ISSUED','WITHDRAWN') AND ref LIKE ANY($1::text[])`, [numbers.map(n => `%/${n.padStart(4, '0')}-%`)])).rows.map(r => r.ref);

  /** The person of a letter typed by hand: Employee Master's line when there is one, else only what was typed. */
  async function placed(db, scope, letter, {must = false} = {}) {
    const lines = (await linesOf(db, [letter.number])).get(letter.number), found = pick(lines, scope);
    if (found.person) return found.person;
    if (found.status === 403 || must) throw fail(`${found.problem}.`, found.status);
    if (lines.length) { // two people on one number: the one named on the letter
      const named = lines.filter(l => samePerson(l.name, letter.typedName));
      if (!named.length) throw fail('This Employee ID belongs to two people in Employee Master, and the name on the letter is neither. Correct the name.', 409);
      const mine = named.find(l => inScope(scope, l.siteId));
      if (!mine) throw fail('This employee is at a site outside your login.', 403);
      return personOf(mine);
    }
    return null;
  }
  const insert = (db, letter, person, actor, more = {}) => {
    const id = randomUUID();
    return db.query(`INSERT INTO hr_letters(id,ref,batch,employee_number,employee_id,name,site_id,site,designation,department,type,letter_date,status,summary,details,html,issued_by,issued_at,
        import_key,reply_status,reply_date,withdrawn_on,withdraw_reason,withdrawn_by,emails)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13,$14,$15,$16,$17,coalesce($18::timestamptz,now()),$19,$20,$21::date,$22::date,$23,$24,$25)`,
    [id, letter.ref, more.batch || '', letter.number, person?.employeeId || `CMLL${letter.number}`, letter.typedName || person?.name || '', person?.siteId || null, person?.site || '', letter.designation, letter.department,
      letter.type, letter.date, more.status || 'ISSUED', JSON.stringify(letter.summary), JSON.stringify(letter.details), JSON.stringify(letter.html), actor, more.issuedAt || null,
      more.importKey || null, more.replyStatus || '', more.replyDate || null, more.withdrawnOn || null, more.withdrawReason || '', more.withdrawnOn ? actor : '', JSON.stringify(more.emails || [])]).then(() => id);
  };
  const lock = db => db.query("SELECT pg_advisory_xact_lock(hashtext('hr-letters'))");
  const used = async (db, refs) => new Set((await db.query(`SELECT ref FROM hr_letters WHERE status IN ('ISSUED','WITHDRAWN') AND ref=ANY($1::text[])`, [refs])).rows.map(r => r.ref));

  /** One letter of the login's sites, locked. The site is the employee's now, or the one it was issued at. */
  async function open(db, profile, id, columns = COLUMNS, forUpdate = false) {
    if (!UUID.test(String(id || ''))) throw fail('Letter not found.', 404);
    const row = (await db.query(`SELECT ${columns} FROM hr_letters l WHERE l.id=$1${forUpdate ? ' FOR UPDATE' : ''}`, [id])).rows[0];
    if (!row) throw fail('Letter not found.', 404);
    const scope = await siteIds(db, profile);
    if (scope !== null && !inScope(scope, row.siteId) && !(!row.siteId && row.issuedBy === profile.actor)) {
      const lines = (await linesOf(db, [row.number])).get(row.number);
      if (!lines.some(l => inScope(scope, l.siteId))) throw fail('This letter is of a site outside your login.', 403);
    }
    return row;
  }

  return {
    async letters(profile, params) {
      access(profile);
      const view = params.get('view') || 'register', now = today(), scope = await siteIds(pool, profile);
      if (view === 'person') {
        const number = employeeNumber(String(params.get('employee') || '').replace(/^\s*CML(?=\d)/i, 'CMLL'));
        if (!number) throw fail('Enter a valid Employee ID.');
        const lines = (await linesOf(pool, [number])).get(number), found = pick(lines, scope);
        if (found.status === 403) throw fail(`${found.problem}.`, 403);
        const rows = (await lettersOf(pool, [number])).filter(l => scope === null || found.person || inScope(scope, l.siteId) || l.issuedBy === profile.actor);
        const last = rows[0];
        return {today: now, problem: found.problem || '', person: found.person || (last ? {employeeId: last.employeeId, name: last.employeeName, site: last.site, designation: last.designation, department: last.department, status: '', left: false, sourceValues: {}} : null),
          letters: rows.map(shape), taken: await takenOf(pool, [number])};
      }
      if (view === 'letter') {
        const row = await open(pool, profile, params.get('id'), `${COLUMNS},l.details,l.html`);
        const {details, html, ...rest} = row;
        return {...shape(rest), details, html};
      }
      if (view === 'batch') {
        const rows = (await pool.query(`SELECT ${COLUMNS},l.html FROM hr_letters l WHERE l.batch=$1 AND l.status='ISSUED' ORDER BY l.ref`, [text(params.get('batch'), 40)])).rows
          .filter(l => scope === null || inScope(scope, l.siteId));
        if (!rows.length) throw fail('Batch not found.', 404);
        return {letters: rows.map(({html, ...row}) => ({...shape(row), html}))};
      }
      if (view === 'none') { // the working employees of one site who have no letter
        const site = String(params.get('site') || '');
        if (!UUID.test(site) || !inScope(scope, site)) throw fail('Choose a site of your login.');
        const {rows} = await pool.query(`${registerLines(true)} SELECT DISTINCT ON (hr_employee_number(data->>'employeeId')) hr_employee_number(data->>'employeeId') AS number,name,site_name AS site,data->>'employeeId' AS "employeeId",
            coalesce(data->>'designation','') AS designation,coalesce(data->>'status','') AS status FROM lines WHERE site_id::text=$1 AND hr_employee_number(data->>'employeeId')<>''
            AND NOT EXISTS (SELECT 1 FROM hr_letters l WHERE l.employee_number=hr_employee_number(data->>'employeeId') AND l.status='ISSUED') ORDER BY hr_employee_number(data->>'employeeId'),id LIMIT 5000`, [site]);
        return {people: rows.filter(r => !LEFT.test(r.status.trim())).map(({number: _n, ...r}) => ({...r, employeeId: displayEmployeeId(r.employeeId)}))};
      }
      const rows = (await pool.query(`SELECT ${COLUMNS} FROM hr_letters l WHERE l.status<>'DISCARDED' ORDER BY l.letter_date DESC,l.added_at DESC LIMIT 50000`)).rows;
      const lines = await linesOf(pool, [...new Set(rows.map(r => r.number))]), people = new Map(), seen = [];
      for (const [number, of] of lines) { const found = pick(of, scope); if (found.person) people.set(number, found.person); }
      for (const row of rows) if (scope === null || people.has(row.number) || inScope(scope, row.siteId) || (!row.siteId && row.issuedBy === profile.actor)) {
        const p = people.get(row.number), {number} = row;
        seen.push({...shape(row), number, person: p ? {employeeId: p.employeeId, name: p.name, site: p.site, designation: p.designation, left: p.left} : {employeeId: row.employeeId, name: row.employeeName, site: row.site, designation: row.designation, left: false}});
      }
      const sites = (await pool.query(`SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name`, [scope])).rows;
      return {today: now, letters: seen.filter(l => l.status !== 'DRAFT'), drafts: seen.filter(l => l.status === 'DRAFT'), sites};
    },

    /** The bulk page's check of a file: each Employee ID with the person, the letters already given and the ref. nos. used. Reads only. */
    async letterCheck(profile, input) {
      access(profile);
      const ids = Array.isArray(input?.ids) ? input.ids : [];
      if (!ids.length || ids.length > BULK_MAX) throw fail(`Check 1 to ${BULK_MAX} employees at a time.`);
      const numbers = [...new Set(ids.map(id => employeeNumber(String(id).replace(/^\s*CML(?=\d)/i, 'CMLL'))).filter(Boolean))], scope = await siteIds(pool, profile);
      const lines = await linesOf(pool, numbers), letters = numbers.length ? await lettersOf(pool, numbers) : [], taken = numbers.length ? await takenOf(pool, numbers) : [];
      return {today: today(), people: Object.fromEntries(numbers.map(n => {
        const found = pick(lines.get(n), scope);
        return [n, {person: found.person || null, problem: found.problem || '', letters: found.person ? letters.filter(l => l.number === n).map(shape) : [], taken: found.person ? taken.filter(ref => ref.includes(`/${n.padStart(4, '0')}-`)) : []}];
      }))};
    },

    async letterAction(profile, input) {
      access(profile);
      const action = String(input?.action || ''), actor = profile.actor, now = today();
      if (action === 'issue') return transaction(async db => {
        const letter = checked(input.letter, now), scope = await siteIds(db, profile);
        await lock(db);
        let draft = null;
        if (input.draftId) {
          draft = await open(db, profile, input.draftId, COLUMNS, true);
          if (draft.status !== 'DRAFT') throw fail('This draft is already issued or discarded.', 409);
          if (draft.number !== letter.number || draft.type !== letter.type) draft = null; // the form was used for another letter meanwhile
        }
        if ((await used(db, [letter.ref])).has(letter.ref)) throw fail(`A letter with ref. no. ${letter.ref} has already been issued. Use a new ref. no.`, 409);
        const person = await placed(db, scope, letter), id = await insert(db, letter, person, actor, {batch: draft?.batch || ''});
        if (draft) await db.query("UPDATE hr_letters SET status='DISCARDED' WHERE id=$1", [draft.id]);
        await audit(db, actor, 'ISSUE', id, {employeeId: person?.employeeId || `CMLL${letter.number}`, name: letter.typedName, type: LETTER_TYPES[letter.type], ref: letter.ref, date: letter.date, ...(draft ? {fromDraft: draft.id} : {})});
        return {issued: true, letter: shape((await db.query(`SELECT ${COLUMNS} FROM hr_letters l WHERE l.id=$1`, [id])).rows[0])};
      });

      if (action === 'bulk') return transaction(async db => {
        const list = Array.isArray(input.letters) ? input.letters : [];
        if (!list.length || list.length > BULK_MAX) throw fail(`Issue 1 to ${BULK_MAX} letters at a time.`);
        const types = new Set(list.map(l => l?.type));
        if (types.size !== 1) throw fail('One batch holds one letter type.');
        const draft = NEEDS_APPROVAL.includes([...types][0]), scope = await siteIds(db, profile), refused = [], good = [], seen = new Set();
        // The signature and the seal are sent once and named in each letter, so 200 letters stay a small request.
        const pictures = Object.fromEntries(['signature', 'seal'].map(k => [k, String(input.pictures?.[k] || '')]));
        if (Object.values(pictures).some(p => !isImage(p) || p.length > 200_000)) throw fail('The signature or seal picture must be a PNG or JPG. Upload it again.');
        const whole = value => ['signature', 'seal'].reduce((words, k) => words.replace(`hr-picture-${k}`, () => pictures[k]), String(value || ''));
        const pictured = r => ({...r, html: {employee: whole(r?.html?.employee), office: whole(r?.html?.office)}, details: r?.details && typeof r.details === 'object' && !Array.isArray(r.details)
          ? {...r.details, signatureImg: whole(r.details.signatureImg), sealImg: whole(r.details.sealImg)} : r?.details});
        await lock(db);
        for (const record of list) {
          try {
            const letter = checked(pictured(record), now, {draft});
            if (draft) letter.ref = '';
            if (seen.has(letter.number)) throw fail('Same employee is twice in the batch.');
            if (letter.ref && seen.has(letter.ref)) throw fail(`Ref. no. ${letter.ref} is twice in the batch.`);
            seen.add(letter.number); if (letter.ref) seen.add(letter.ref); good.push(letter);
          } catch (error) { if (!error.status) throw error; refused.push({employeeId: text(record?.employeeId, 40), message: error.message}); }
        }
        const lines = await linesOf(db, good.map(l => l.number)), taken = await used(db, good.map(l => l.ref).filter(Boolean)), ready = [];
        for (const letter of good) {
          const found = pick(lines.get(letter.number), scope);
          const why = found.problem || (found.person.left ? 'This employee has left' : !samePerson(found.person.name, letter.typedName) && nameKey(found.person.name) !== nameKey(letter.typedName) && (nameKey(letter.typedName) || !letter.typedName) ? 'The name on the letter is not the one in Employee Master'
            : taken.has(letter.ref) ? `Ref. no. ${letter.ref} was used meanwhile. Check the file again` : '');
          if (why) refused.push({employeeId: `CMLL${letter.number}`, message: why}); else ready.push([letter, found.person]);
        }
        if (!ready.length) return {saved: [], refused, batch: ''};
        const no = (await db.query("SELECT nextval('hr_letter_batch_no')::int AS no")).rows[0].no, batch = `LB/${fy(now)}/${String(no).padStart(4, '0')}`, ids = [];
        for (const [letter, person] of ready) {
          const id = await insert(db, letter, person, actor, {batch, status: draft ? 'DRAFT' : 'ISSUED'});
          ids.push(id);
          await audit(db, actor, draft ? 'DRAFT' : 'ISSUE', id, {employeeId: person.employeeId, name: person.name, type: LETTER_TYPES[letter.type], ref: letter.ref, date: letter.date, batch, file: text(input.file, 200)});
        }
        const rows = (await db.query(`SELECT ${COLUMNS} FROM hr_letters l WHERE l.id=ANY($1::uuid[])`, [ids])).rows, at = new Map(ids.map((id, i) => [id, i]));
        return {saved: rows.sort((a, b) => at.get(a.id) - at.get(b.id)).map(shape), refused, batch, draft};
      });

      if (action === 'reply') return transaction(async db => {
        const row = await open(db, profile, input.id, COLUMNS, true), status = String(input.replyStatus || ''), on = status === REPLIES[2] ? '' : String(input.replyDate || '');
        if (row.status !== 'ISSUED') throw fail('This letter is withdrawn.', 409);
        if (!NEEDS_REPLY.includes(row.type)) throw fail('This letter asks for no reply.');
        if (!REPLIES.includes(status)) throw fail('Choose the reply.');
        if (status !== REPLIES[2] && (!isDay(on) || on > now || on < row.date)) throw fail(`Enter the reply date, from ${dmy(row.date)} to today.`);
        await db.query('UPDATE hr_letters SET reply_status=$2,reply_date=$3::date,reply_by=$4 WHERE id=$1', [row.id, status, on || null, actor]);
        await audit(db, actor, 'UPDATE', row.id, {ref: row.ref, employeeId: row.employeeId, reply: status, replyDate: on, before: row.replyStatus});
        return {saved: true};
      });
      if (action === 'withdraw') return transaction(async db => {
        const row = await open(db, profile, input.id, COLUMNS, true), reason = text(input.reason, 500);
        if (row.status !== 'ISSUED') throw fail('This letter is already withdrawn.', 409);
        if (reason.length < 5) throw fail('Write why the letter is withdrawn (5 letters at least).');
        await db.query("UPDATE hr_letters SET status='WITHDRAWN',withdrawn_by=$2,withdrawn_on=$3::date,withdraw_reason=$4 WHERE id=$1", [row.id, actor, now, reason]);
        await audit(db, actor, 'CANCEL', row.id, {ref: row.ref, employeeId: row.employeeId, name: row.employeeName, type: LETTER_TYPES[row.type], reason});
        return {saved: true};
      });
      if (action === 'discard') return transaction(async db => {
        const row = await open(db, profile, input.id, COLUMNS, true);
        if (row.status !== 'DRAFT') throw fail('This draft is already issued or discarded.', 409);
        await db.query("UPDATE hr_letters SET status='DISCARDED' WHERE id=$1", [row.id]);
        await audit(db, actor, 'CANCEL', row.id, {draft: true, employeeId: row.employeeId, name: row.employeeName, type: LETTER_TYPES[row.type], batch: row.batch});
        return {saved: true};
      });
      if (action === 'emailed') return transaction(async db => {
        const row = await open(db, profile, input.id, COLUMNS, true), entry = {to: text(input.to, 300), on: new Date().toISOString(), how: text(input.how, 40)};
        await db.query('UPDATE hr_letters SET emails=$2 WHERE id=$1', [row.id, JSON.stringify([...(row.emails || []), entry].slice(-20))]);
        await audit(db, actor, 'EMAIL_LETTER', row.id, {ref: row.ref, employeeId: row.employeeId, to: entry.to, how: entry.how});
        return {saved: true};
      });

      if (action === 'import') {
        const list = Array.isArray(input.letters) ? input.letters : [];
        if (!list.length || list.length > 20) throw fail('Send 1 to 20 letters at a time.');
        return transaction(async db => {
          const scope = await siteIds(db, profile), done = [], held = [];
          await lock(db);
          for (const entry of list) {
            const key = text(entry?.key, 200), record = entry?.record;
            await db.query('SAVEPOINT one_letter');
            try {
              if (key.length < 8) throw fail('This letter has no issue date.');
              if (!(await db.query('SELECT 1 FROM hr_letters WHERE import_key=$1', [key])).rows[0]) {
                const letter = checked({...record, html: {employee: '', office: record?.html?.office}}, now, {old: true}), person = await placed(db, scope, letter);
                const reply = REPLIES.includes(entry.reply?.replyStatus) ? entry.reply : {}, gone = entry.withdrawal?.withdrawn ? entry.withdrawal : null;
                const at = Date.parse(record.issuedAt), id = await insert(db, letter, person, actor, {importKey: key, issuedAt: Number.isFinite(at) ? new Date(at).toISOString() : null, status: gone ? 'WITHDRAWN' : 'ISSUED',
                  replyStatus: reply.replyStatus, replyDate: day(reply.replyDate), withdrawnOn: gone ? day(gone.withdrawnOn) || now : '', withdrawReason: gone ? text(gone.withdrawReason, 500) : '',
                  emails: (Array.isArray(entry.emails) ? entry.emails : []).slice(-20).map(m => ({to: text(m?.to, 300), on: Number.isFinite(Date.parse(m?.on)) ? new Date(m.on).toISOString() : new Date(0).toISOString(), how: text(m?.how, 40)}))});
                await audit(db, actor, 'IMPORT', id, {employeeId: person?.employeeId || `CMLL${letter.number}`, name: letter.typedName, type: LETTER_TYPES[letter.type], ref: letter.ref, date: letter.date, from: 'browser of a PC'});
              }
              done.push(key);
              await db.query('RELEASE SAVEPOINT one_letter');
            } catch (error) {
              await db.query('ROLLBACK TO SAVEPOINT one_letter');
              if (!error.status) throw error;
              held.push({key, ref: text(record?.ref, 120), employeeId: text(record?.employeeId, 40), message: error.message});
            }
          }
          return {done, held};
        });
      }
      throw fail('Unknown action.');
    },
  };
}

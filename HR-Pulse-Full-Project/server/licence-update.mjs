/* Update licence (owner, 21 Dec 2026, on the Expired list of License Compliance: "give the option of updating the new
   license number, and once that license number is updated, RHR has to verify with OTP … from everywhere, whether it is
   6 months, 4 months, expired, everywhere give this option").

   Every driving-licence line of the Dashboard / HR Analytics lists has Update licence. The new DL number and its DL
   Valid Upto are typed; nothing changes in the Employee Master until the RHR's OTP is entered.
   Many under one OTP (owner, 21 Dec 2026, "is this DL also should get edit in bulk"; shown Licence-Bulk-OTP-Preview.html
   with seven questions and a suggested answer each, "Yes, build it"): every change is a line of one waiting list
   (hr_licence_updates, WAITING); one OTP (hr_licence_batches) is one list of them for one RHR.
     GET  licence-updates?person=<id>   → the person's licence now, the change waiting (never its OTP), who the RHR is
     GET  licence-updates               → who waits at the login's sites (person ids): waiting (OTP out), kept (not sent)
     GET  licence-updates?list=1        → the waiting list of the login's sites and the OTPs out
     POST licence-updates {action:'request',person,dlNo,dlTill}  → keeps the change and asks its OTP at once (CMLLHRBOT)
     POST licence-updates {action:'keep',person,dlNo,dlTill}     → keeps the change in the waiting list
     POST licence-updates {action:'send',ids}                    → one OTP for the ticked changes, a list for each RHR
     POST licence-updates {action:'verify',batch,otp}            → right OTP: each person is checked again and saved
     POST licence-updates {action:'cancel',batch}                → the OTP stops working; the changes stay in the list
     POST licence-updates {action:'remove',id}                   → the change leaves the waiting list

   RHR: the Regional HR of the site's region (site-staff-routing.mjs: NCL Vinod Pinjarkar, WCL Virat Singh); a site of
   no region (an office, Lalpeth) sends it to both. The OTP: six digits, 15 minutes, five wrong tries, one request a
   minute for a login, single use, 60 people at most; entered by whoever asked or by the RHR. One change waits per
   person: a new one replaces it. A change waits any number of days; at the OTP a person whose licence on record is no
   longer what it was, who has left, or whose new date has passed is named and stays in the list, the rest are saved.

   Where it is written, as dashboard-data.mjs reads it (the joining form first, then an Edit of the line, then the
   workbook): the joining form's 'Driving Licence No.' and 'DL Valid Upto' when the person has one, and the Employee
   Master line's sourceOverrides (DLNUMBER, DLVALIDUPTO) when there is a line. Audit LICENCE_UPDATE_KEPT,
   LICENCE_UPDATE_OTP_REQUEST, LICENCE_UPDATED, LICENCE_UPDATE_OTP_ACCEPTED, LICENCE_UPDATE_CANCELLED, LICENCE_UPDATE_REMOVED.

   First entry (owner, 21 Dec 2026, Licence-Link-Preview.html point 4, so the RHRs are not asked once for each of the
   2,774 people with no DL date): when no DL valid upto is on record and the DL number on record, if any, is not
   changed, 'request' saves at once with no OTP ({saved:true,first:true}; audit LICENCE_UPDATED with firstEntry). Any
   change of what is on record still needs the RHR's OTP.

   Checked on Parivahan (owner, 23 Dec 2026, Parivahan-Check-Preview.html, "Yes, build it"; licence-verify.mjs):
     GET  licence-updates?parivahan=1   → the check list of the login's sites: drivers and operators, heavy vehicles first
     GET  licence-updates?shot=<check>  → the screenshot kept with a check
     POST licence-updates {action:'parivahan',person,found,name,status,till,tillTransport,classes,file:{name,data}}
   A problem (not found, not active, expired, no transport class) is told on CMLLHRBOT to the site's PM (Approval
   Master › Hierarchy) and the RHR, never to whoever recorded it. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {siteDisplayName} from './site-names.mjs';
import {queueTelegram, hierarchyRecipients} from './telegram.mjs';
import {loadPeople, licenceOnRecord, needsLicence} from './dashboard-data.mjs';
import {createLicenceCheck, checkLine, CHECK_MAX, PARIVAHAN_CLASSES, PARIVAHAN_STATUSES, PARIVAHAN_URL, PARIVAHAN_DAYS, needsTransport, isProblem, shotOf} from './licence-verify.mjs';
import {trialSite} from './trial-access.mjs';
import {hrSiteCode} from './mis-site-move.mjs';

export const LICENCE_OTP_MINUTES = 15, LICENCE_OTP_TRIES = 5, LICENCE_OTP_RESEND_SECONDS = 60, LICENCE_OTP_MAX = 60;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UUID = /^[0-9a-f-]{36}$/i;
const norm = value => String(value ?? '').trim().toLowerCase();
const otpHash = (id, otp) => createHash('sha256').update('licence-update:' + id + ':' + otp).digest('hex');
const indiaDay = at => new Date(at + 19_800_000).toISOString().slice(0, 10);
const showDay = day => ISO.test(day || '') ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';

/** A DL number as kept: capitals, single spaces. Refuses what cannot be one. */
export function cleanLicenceNumber(value) {
  const text = String(value ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!text) fail('Enter the new DL number.');
  if (!/^[A-Z0-9][A-Z0-9 /-]{4,24}$/.test(text) || !/\d/.test(text)) fail('The DL number has 5 to 25 letters and digits (spaces, - and / allowed), e.g. MP66 20210012345.');
  return text;
}
/** The new DL Valid Upto: a real date, not already over. */
export function cleanLicenceDate(value, today) {
  const day = String(value ?? '').trim();
  if (!ISO.test(day) || new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) fail('Enter the new DL Valid Upto date.');
  if (day < today) fail(`DL Valid Upto ${showDay(day)} is already over. Enter the date printed on the renewed licence.`);
  if (day > String(Number(today.slice(0, 4)) + 25) + today.slice(4)) fail('DL Valid Upto is more than 25 years away. Check the year.');
  return day;
}
/** The RHR who gets the OTP for a site: [{name,username}]. */
export function licenceRhr(siteCode) {
  const one = siteStaffRegionalHr(siteCode);
  return (one ? [one] : SITE_STAFF_REGIONAL_HR).map(r => ({name: r.name, username: r.username}));
}
const licenceText = (no, till) => `${no || 'number not entered'}, valid upto ${showDay(till) || 'not entered'}`;
/** The parts of the RHR's message (Telegram takes 4,096 characters): each person's licence now and the new one in full, the OTP in the last part. */
export function licenceOtpMessages({rows, otp, requestedBy, minutes = LICENCE_OTP_MINUTES, max = 3800}) {
  const blocks = ['🪪 Driving licence update: your OTP is needed\n' + `${rows.length} employee${rows.length === 1 ? '' : 's'} · asked by ${requestedBy}\n`,
    ...rows.map((row, index) => `${index + 1}. ${row.employee_code} · ${row.employee_name} · ${row.site_name}\n   Now: ${licenceText(row.old_no, row.old_till)}\n   New: ${licenceText(row.new_no, row.new_till)}${row.check ? '\n   ' + row.check : ''}`),
    `\nOTP: ${otp}\nValid for ${minutes} minutes. Check the renewed licence${rows.length === 1 ? '' : 's'} before you tell the OTP. Nothing changes in the Employee Master until it is entered in HR Pulse.`];
  const parts = []; let part = '';
  for (const block of blocks) { if (part && (part + '\n' + block).length > max) { parts.push(part); part = block; } else part = part ? part + '\n' + block : block; }
  parts.push(part);
  return parts.length > 1 ? parts.map((text, index) => `${text}\n\n(part ${index + 1} of ${parts.length})`) : parts;
}

const sameNo = (a, b) => String(a || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === String(b || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Nothing on record is changed: no DL date is held, and the DL number held (if any) is the one typed. */
export const isFirstEntry = (person, dlNo) => !person.dlTill && (!person.dlNo || sameNo(person.dlNo, dlNo));
export const FIRST_ENTRY_SOURCE = 'Update licence (first entry)', OTP_SOURCE = 'Update licence (RHR OTP)';
// A first entry never writes over a DL date saved a moment ago on another server: a year in the kept value means a date is there.
const NO_DATE = "!~ '[0-9]{4}'";

/** deps: now(), people() → loadPeople's answer, saved() called after the Employee Master changed, notify(db,key,usernames,message). */
export function createLicenceUpdate(pool, {now = () => Date.now(), people = () => loadPeople(pool), saved = () => {},
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt'), checker = createLicenceCheck(pool, {now}),
  pmsOf = async (db, site) => site ? (await hierarchyRecipients(db, 'result', {site: trialSite(site.name)?.code || hrSiteCode(site.name) || site.code || site.name})).map(r => r.actor) : []} = {}) {
  const access = profile => {
    const menus = grantedMenus(profile);
    if (!['Dashboard', 'Reports & MIS', 'Employee Master'].some(menu => menus.has(menu))) fail('Dashboard, Reports or Employee Master permission required', 403);
  };
  const base = people;
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => String(profile.name || profile.actor || '').trim().slice(0, 80);
  /** The person as the lists show them, only at a site of the login. */
  async function personOf(profile, id) {
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person || person.gone) fail('This employee is not an active line of the Employee Master.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This site is not assigned to your login.', 403);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, site, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
  }
  const showTime = at => { const t = new Date(new Date(at).getTime() + 19_800_000).toISOString(); return `${showDay(t.slice(0, 10))}, ${t.slice(11, 16)}`; };
  /** The OTPs that still work, by id. */
  const liveBatches = async db => new Map((await db.query(`SELECT * FROM hr_licence_batches WHERE status='PENDING' AND expires_at>$1`, [new Date(now())])).rows.map(row => [row.id, row]));
  const batchView = (row, profile, count) => ({id: row.id, sentTo: row.rhr.map(r => r.name), count, requestedBy: row.requested_name || row.requested_by, expires: new Date(row.expires_at).toISOString(),
    triesLeft: Math.max(0, LICENCE_OTP_TRIES - row.wrong), mine: actorOf(profile) === norm(row.requested_by) || row.rhr.some(r => norm(r.username) === actorOf(profile))});
  const view = (row, batch) => ({id: row.id, dlNo: row.new_no, dlTill: row.new_till, dlTillLabel: showDay(row.new_till), requestedBy: row.requested_name || row.requested_by, at: showTime(row.requested_at), note: row.note || '', batch});
  const waitingOf = async (db, key) => (await db.query(`SELECT * FROM hr_licence_updates WHERE person_key=$1 AND status='WAITING' ORDER BY requested_at DESC LIMIT 1`, [key])).rows[0];
  const sizeOf = async (db, batch) => (await db.query(`SELECT count(*)::int AS n FROM hr_licence_updates WHERE batch_id=$1 AND status='WAITING'`, [batch])).rows[0].n;
  /** The licence as the records hold it at this moment, not as the lists were last read. */
  async function onRecord(db, registerId, joinedId) {
    const line = registerId ? (await db.query('SELECT data FROM hr_employee_master_register WHERE id=$1', [registerId])).rows[0] : null;
    const form = joinedId ? (await db.query("SELECT data,status FROM hr_records WHERE id=$1 AND kind='employees'", [joinedId])).rows[0] : null;
    return line || form ? licenceOnRecord(line, form) : null;
  }
  const recordsOf = person => [person.source === 'register' ? person.id : null, person.joinedId || (person.source === 'joining' ? person.id : null)];
  const keyOf = person => person.number ? 'n:' + person.number : 'id:' + person.id;
  async function tx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }
  const audit = (db, actor, action, id, detail) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, 'licenceUpdates', id, detail]);

  async function licenceUpdates(profile, params) {
    access(profile);
    if (params.get('shot')) return checker.shotFile(String(params.get('shot')), await siteIds(pool, profile));
    if (params.get('parivahan')) return parivahanList(profile);
    if (params.get('consents')) return consentList(profile);
    if (params.get('consent')) return consentFile(profile, String(params.get('consent')));
    const id = String(params.get('person') || '');
    if (!id) {
      const ids = await siteIds(pool, profile), live = await liveBatches(pool);
      const {rows} = await pool.query(`SELECT * FROM hr_licence_updates WHERE status='WAITING' ORDER BY requested_at,id`);
      const mine = rows.filter(row => ids === null || ids.map(String).includes(String(row.site_id)));
      const people = some => [...new Set(some.flatMap(row => [row.person_id, row.register_id, row.joined_id]).filter(Boolean))];
      if (!params.get('list')) {
        const marks = {waiting: people(mine.filter(row => live.has(row.batch_id))), kept: people(mine.filter(row => !live.has(row.batch_id)))};
        // Checked on Parivahan or with the transport department (licence-verify.mjs). The marks must never stop the lists: a check that cannot be read is only left out.
        let checks = {};
        try { checks = await checker.marks(await base(), ids); } catch { /* shown as not checked */ }
        return {...marks, checks, parivahan: true, ...(checker.enabled ? {verify: {enabled: true, rate: checker.rate, max: checker.max}} : {})};
      }
      const count = new Map();
      for (const row of rows) if (live.has(row.batch_id)) count.set(row.batch_id, (count.get(row.batch_id) || 0) + 1);
      const shown = new Set(mine.map(row => row.batch_id).filter(one => live.has(one)));
      return {max: LICENCE_OTP_MAX, minutes: LICENCE_OTP_MINUTES,
        rows: mine.map(row => ({id: row.id, person: row.person_id, code: row.employee_code, name: row.employee_name, site: row.site_name, rhr: licenceRhr(row.site_code).map(r => r.name),
          fields: [`${licenceText(row.old_no, row.old_till)} → ${licenceText(row.new_no, row.new_till)}`], requestedBy: row.requested_name || row.requested_by, at: showTime(row.requested_at), note: row.note || '', batch: live.has(row.batch_id) ? row.batch_id : null})),
        batches: [...shown].map(one => batchView(live.get(one), profile, count.get(one)))};
    }
    const {person, site, siteName} = await personOf(profile, id);
    const last = (await checker.last(person, keyOf(person)).catch(() => null))?.view || null;
    const verify = checker.enabled ? {enabled: true, rate: checker.rate, dob: Boolean(person.dob), last} : undefined;
    const parivahan = {url: PARIVAHAN_URL, classes: PARIVAHAN_CLASSES, statuses: PARIVAHAN_STATUSES, dob: ISO.test(person.dob || '') ? person.dob : '', dobLabel: showDay(person.dob), transport: needsTransport(person), last};
    const rhr = licenceRhr(site?.code || ''), row = await waitingOf(pool, keyOf(person)), batch = row?.batch_id ? (await liveBatches(pool)).get(row.batch_id) : null;
    return {verify, parivahan, person: {id: person.id, code: person.code, name: person.name, site: siteName, designation: person.designation, dlNo: person.dlNo || '', dlTill: person.dlTill || '', dlTillLabel: showDay(person.dlTill)},
      rhr: rhr.map(r => r.name), pending: row ? view(row, batch ? batchView(batch, profile, await sizeOf(pool, batch.id)) : null) : null, minutes: LICENCE_OTP_MINUTES, today: indiaDay(now()), firstEntry: !person.dlTill};
  }

  /** Writes the licence where the Employee Master reads it; returns what was written. guard: only where no DL date is held. */
  async function write(db, profile, row, source, guard = false) {
    const patch = {'Driving Licence No.': row.new_no, 'DL Valid Upto': row.new_till}, written = [];
    if (row.joined_id) {
      const done = await db.query(`UPDATE hr_records SET data=jsonb_set(data,'{officeData}',COALESCE(CASE WHEN jsonb_typeof(data->'officeData')='object' THEN data->'officeData' END,'{}'::jsonb)||$2::jsonb),
        version=version+1,updated_by=$3,updated_at=now() WHERE id=$1 AND kind='employees'${guard ? ` AND COALESCE(data->'officeData'->>'DL Valid Upto','') ${NO_DATE}` : ''} RETURNING id`, [row.joined_id, JSON.stringify(patch), profile.actor]);
      if (done.rowCount) { written.push('joining form'); await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE','employees',$2,$3)", [profile.actor, row.joined_id, {code: row.employee_code, source, fields: Object.keys(patch)}]); }
    }
    if (row.register_id) {
      const over = {DLNUMBER: row.new_no, DLVALIDUPTO: showDay(row.new_till)};
      const done = await db.query(`UPDATE hr_employee_master_register SET data=jsonb_set(data,'{sourceOverrides}',COALESCE(CASE WHEN jsonb_typeof(data->'sourceOverrides')='object' THEN data->'sourceOverrides' END,'{}'::jsonb)||$2::jsonb),
        version=version+1 WHERE id=$1${guard ? ` AND COALESCE(data->'sourceOverrides'->>'DLVALIDUPTO','') ${NO_DATE}` : ''} RETURNING id`, [row.register_id, JSON.stringify(over)]);
      if (done.rowCount) { written.push('Employee Master line'); await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPDATE','employeeMasterRegister',$2,$3)", [profile.actor, row.register_id, {source, fields: Object.keys(over).map(key => 'source:' + key)}]); }
    }
    return written;
  }

  /** One change waits per person: a new one replaces it (an OTP already out no longer saves the old one). */
  const replaceWaiting = (db, key) => db.query(`UPDATE hr_licence_updates SET status='REPLACED',otp_hash=NULL,batch_id=NULL WHERE person_key=$1 AND status IN ('WAITING','PENDING')`, [key]);

  /** A first entry: saved at once, kept in hr_licence_updates as approved by whoever entered it. */
  async function firstEntry(profile, person, siteName, dlNo, dlTill) {
    const key = keyOf(person), id = randomUUID(), at = new Date(now());
    const row = {id, new_no: dlNo, new_till: dlTill, register_id: person.source === 'register' ? person.id : null, joined_id: person.joinedId || (person.source === 'joining' ? person.id : null), employee_code: person.code};
    const written = await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['licence-update:' + key]);
      await replaceWaiting(db, key);
      const done = await write(db, profile, row, FIRST_ENTRY_SOURCE, true);
      if (!done.length) return done;
      await db.query(`INSERT INTO hr_licence_updates(id,person_key,person_id,register_id,joined_id,employee_code,employee_name,site_id,site_name,old_no,old_till,new_no,new_till,rhr,status,expires_at,requested_by,requested_name,requested_at,approved_by,approved_name,approved_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'',$11,$12,'[]','APPROVED',$13,$14,$15,$13,$14,$15,$13)`,
        [id, key, person.id, row.register_id, row.joined_id, person.code, person.name, person.siteId || null, siteName, person.dlNo || '', dlNo, dlTill, at, actorOf(profile), nameOf(profile)]);
      await audit(db, profile.actor, 'LICENCE_UPDATED', id, {code: person.code, name: person.name, site: siteName, from: {dlNo: person.dlNo || '', dlTill: ''}, to: {dlNo, dlTill}, requestedBy: actorOf(profile), rhr: [], firstEntry: true, written: done});
      return done;
    });
    try { await saved(); } catch { /* the lists read again by themselves */ }
    if (!written.length) fail('A DL date was saved for this employee a moment ago. Press Update licence again: changing it needs the OTP of the RHR.', 409);
    return {saved: true, first: true, code: person.code, name: person.name, dlNo, dlTill, dlTillLabel: showDay(dlTill)};
  }

  /** The box's buttons: the change goes to the waiting list; with ask, its OTP is asked at once. A first entry is saved. */
  async function keep(profile, input, ask) {
    const found = await personOf(profile, input?.person), {site, siteName} = found;
    const today = indiaDay(now()), dlNo = cleanLicenceNumber(input?.dlNo), dlTill = cleanLicenceDate(input?.dlTill, today), records = recordsOf(found.person);
    const record = await onRecord(pool, ...records);
    if (!record || record.gone) fail('This employee is not an active line of the Employee Master.', 404);
    const person = {...found.person, dlNo: record.dlNo, dlTill: record.dlTill};
    if (dlNo === String(person.dlNo || '').toUpperCase().replace(/\s+/g, ' ').trim() && dlTill === person.dlTill) fail('This DL number and date are already on the Employee Master.');
    if (isFirstEntry(person, dlNo)) return firstEntry(profile, person, siteName, dlNo, dlTill);
    const key = keyOf(person), id = randomUUID(), at = new Date(now()), rhr = licenceRhr(site?.code || '');
    await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['licence-update:' + key]);
      await replaceWaiting(db, key);
      await db.query(`INSERT INTO hr_licence_updates(id,person_key,person_id,register_id,joined_id,employee_code,employee_name,site_id,site_code,site_name,old_no,old_till,new_no,new_till,rhr,status,expires_at,requested_by,requested_name,requested_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'WAITING',$16,$17,$18,$16)`,
        [id, key, person.id, ...records, person.code, person.name, person.siteId || null, site?.code || '', siteName, person.dlNo || '', person.dlTill || '', dlNo, dlTill, JSON.stringify(rhr), at, actorOf(profile), nameOf(profile)]);
      await audit(db, profile.actor, 'LICENCE_UPDATE_KEPT', id, {code: person.code, name: person.name, site: siteName, from: {dlNo: person.dlNo || '', dlTill: person.dlTill || ''}, to: {dlNo, dlTill}});
    });
    const out = {id, code: person.code, name: person.name, dlNo, dlTill, dlTillLabel: showDay(dlTill), requestedBy: nameOf(profile), at: showTime(at), note: '', batch: null};
    if (!ask) return out;
    // The change is kept whatever happens to the OTP: a refusal (asked less than a minute ago) is said, not thrown.
    try { return {...out, batch: (await send(profile, {ids: [id]})).batches[0]}; } catch (error) { if (!error.status) throw error; return {...out, notSent: error.message}; }
  }

  /** One OTP for the ticked changes: a list, and an OTP, for each RHR. */
  async function send(profile, input) {
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : []).map(String))];
    if (!ids.length || ids.length > 500 || ids.some(id => !UUID.test(id))) fail('Tick the employees whose licences go to the RHR.');
    const allowed = await siteIds(pool, profile), actor = actorOf(profile);
    // What the transport department said of each new licence, for the RHR's message; read before the transaction, and "not checked" when it cannot be read.
    const lines = new Map();
    {
      const all = await base().catch(() => null), today = indiaDay(now());
      for (const row of (await pool.query(`SELECT id,person_id,person_key,new_no,new_till FROM hr_licence_updates WHERE id=ANY($1::uuid[]) AND status='WAITING'`, [ids])).rows) {
        const person = all?.byId.get(String(row.person_id)) || {};
        const found = await checker.last(person, row.person_key, row.new_no).catch(() => null);
        lines.set(row.id, checkLine(person, found?.facts || null, today, row.new_till, found || {}));
      }
    }
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['licence-update-otp:' + actor]);
      const rows = (await db.query(`SELECT * FROM hr_licence_updates WHERE id=ANY($1::uuid[]) AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [ids])).rows;
      if (!rows.length) fail('These licence changes are not waiting any more. Read the list again.', 409);
      if (allowed !== null && rows.some(row => !allowed.map(String).includes(String(row.site_id)))) fail('An employee ticked is not at a site assigned to your login.', 403);
      const last = (await db.query('SELECT requested_at FROM hr_licence_batches WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < LICENCE_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute; the change stays in the waiting list.', 429);
      const groups = new Map();
      for (const row of rows) {
        const rhr = licenceRhr(row.site_code), key = rhr.map(r => r.username).sort().join(',');
        if (!groups.has(key)) groups.set(key, {rhr, rows: []});
        groups.get(key).rows.push(row);
      }
      for (const group of groups.values()) if (group.rows.length > LICENCE_OTP_MAX) fail(`One OTP takes ${LICENCE_OTP_MAX} employees at most. ${group.rows.length} are ticked for ${group.rhr.map(r => r.name).join(' / ')}: untick some and send them next.`);
      // A new request replaces the OTP these changes were sent with; the other changes of that list go back to waiting.
      const old = [...new Set(rows.map(row => row.batch_id).filter(Boolean))];
      if (old.length) {
        await db.query(`UPDATE hr_licence_batches SET status='REPLACED',otp_hash=NULL WHERE id=ANY($1::uuid[]) AND status='PENDING'`, [old]);
        await db.query(`UPDATE hr_licence_updates SET batch_id=NULL WHERE batch_id=ANY($1::uuid[]) AND status='WAITING'`, [old]);
      }
      const batches = [], requestedBy = nameOf(profile), at = new Date(now()), expires = new Date(now() + LICENCE_OTP_MINUTES * 60_000);
      for (const group of groups.values()) {
        const id = randomUUID(), otp = String(randomInt(100000, 1000000));
        await db.query('INSERT INTO hr_licence_batches(id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, JSON.stringify(group.rhr), otpHash(id, otp), group.rows.length, expires, actor, requestedBy, at]);
        await db.query(`UPDATE hr_licence_updates SET batch_id=$1,note='' WHERE id=ANY($2::uuid[])`, [id, group.rows.map(row => row.id)]);
        const parts = licenceOtpMessages({rows: group.rows.map(row => ({...row, check: lines.get(row.id) || checkLine({}, null, '', '', {source: 'PARIVAHAN'})})), otp, requestedBy});
        for (const [index, part] of parts.entries()) await notify(db, parts.length > 1 ? `licence-update-otp:${id}:${index}` : `licence-update-otp:${id}`, group.rhr.map(r => r.username), part);
        await audit(db, profile.actor, 'LICENCE_UPDATE_OTP_REQUEST', id, {sentTo: group.rhr.map(r => r.username), employees: group.rows.map(row => ({code: row.employee_code, name: row.employee_name, site: row.site_name, from: {dlNo: row.old_no, dlTill: row.old_till}, to: {dlNo: row.new_no, dlTill: row.new_till}}))});
        batches.push({id, sentTo: group.rhr.map(r => r.name), count: group.rows.length, requestedBy, expires: expires.toISOString(), triesLeft: LICENCE_OTP_TRIES, mine: true});
      }
      return {batches};
    });
  }

  /** The OTP request, only for whoever asked or its RHR, at a login that still has every site of the list. */
  async function batchOf(db, profile, id) {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known.', 404);
    const batch = (await db.query('SELECT * FROM hr_licence_batches WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!batch) fail('This OTP request is not known.', 404);
    const actor = actorOf(profile);
    if (actor !== norm(batch.requested_by) && !batch.rhr.some(r => norm(r.username) === actor)) fail('Only the person who asked, or the RHR the OTP was sent to, can do this.', 403);
    const rows = (await db.query(`SELECT * FROM hr_licence_updates WHERE batch_id=$1 AND status='WAITING' ORDER BY requested_at,id FOR UPDATE`, [batch.id])).rows, ids = await siteIds(db, profile);
    if (ids !== null && rows.some(row => !ids.map(String).includes(String(row.site_id)))) fail('This site is not assigned to your login.', 403);
    return {batch, rows};
  }

  /** One kept change, saved if the licence on record is still what it was when the change was kept. */
  async function applyOne(db, profile, row, batch) {
    const record = await onRecord(db, row.register_id, row.joined_id);
    if (!record) fail('The Employee Master record of this employee was not found.', 409);
    if (record.gone) fail('This employee has left.', 409);
    if (!sameNo(record.dlNo, row.old_no) || record.dlTill !== row.old_till) fail('The licence on record was changed meanwhile. Open Update licence and check it again.', 409);
    if (row.new_till < indiaDay(now())) fail(`The new DL valid upto ${showDay(row.new_till)} is over by now.`, 409);
    const written = await write(db, profile, row, OTP_SOURCE);
    if (!written.length) fail('The Employee Master record of this employee was not found.', 409);
    await db.query(`UPDATE hr_licence_updates SET status='APPROVED',note='',approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [row.id, actorOf(profile), nameOf(profile), new Date(now())]);
    await audit(db, profile.actor, 'LICENCE_UPDATED', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name, from: {dlNo: row.old_no, dlTill: row.old_till}, to: {dlNo: row.new_no, dlTill: row.new_till},
      requestedBy: row.requested_by, rhr: batch.rhr.map(r => r.username), otpRequest: batch.id, written});
  }

  async function verify(profile, input) {
    const otp = String(input?.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP the RHR told you.');
    // A wrong try must stay counted, so it is saved on its own before the refusal is thrown.
    const out = await tx(async db => {
      const {batch, rows} = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {refuse: [batch.status === 'APPROVED' ? 'This OTP was already used.' : 'This OTP request is closed. Ask for a new OTP.', 409]};
      if (new Date(batch.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Ask for a new OTP.', 410]};
      if (otpHash(batch.id, otp) !== batch.otp_hash) {
        const wrong = batch.wrong + 1, closed = wrong >= LICENCE_OTP_TRIES;
        await db.query(`UPDATE hr_licence_batches SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [batch.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Ask for a new OTP.' : `Wrong OTP. ${LICENCE_OTP_TRIES - wrong} attempt${LICENCE_OTP_TRIES - wrong === 1 ? '' : 's'} left.`, closed ? 423 : 400]};
      }
      const done = [], refused = [];
      // Each person on a savepoint of their own: one that cannot be saved is named and the rest go on.
      for (const row of rows) {
        await db.query('SAVEPOINT licence_one');
        try {
          await applyOne(db, profile, row, batch); await db.query('RELEASE SAVEPOINT licence_one');
          done.push({code: row.employee_code, name: row.employee_name, dlNo: row.new_no, dlTill: row.new_till, dlTillLabel: showDay(row.new_till)});
        } catch (error) {
          await db.query('ROLLBACK TO SAVEPOINT licence_one');
          const reason = error.status ? error.message : 'Could not be saved just now.';
          await db.query('UPDATE hr_licence_updates SET batch_id=NULL,note=$2 WHERE id=$1', [row.id, reason.slice(0, 300)]);
          refused.push({code: row.employee_code, name: row.employee_name, reason});
        }
      }
      await db.query(`UPDATE hr_licence_batches SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [batch.id, actorOf(profile), nameOf(profile), new Date(now())]);
      await audit(db, profile.actor, 'LICENCE_UPDATE_OTP_ACCEPTED', batch.id, {requestedBy: batch.requested_by, rhr: batch.rhr.map(r => r.username), saved: done.map(one => one.code), refused: refused.map(one => ({code: one.code, reason: one.reason}))});
      return {saved: done, refused};
    });
    if (out.refuse) fail(...out.refuse);
    // Read again also when one was refused: the lists then show what is really on record.
    try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }

  async function cancel(profile, input) {
    return tx(async db => {
      const {batch, rows} = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_licence_batches SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [batch.id]);
      await db.query(`UPDATE hr_licence_updates SET batch_id=NULL WHERE batch_id=$1 AND status='WAITING'`, [batch.id]);
      await audit(db, profile.actor, 'LICENCE_UPDATE_CANCELLED', batch.id, {sentTo: batch.rhr.map(r => r.username), employees: rows.map(row => row.employee_code)});
      return {cancelled: true};
    });
  }

  async function remove(profile, input) {
    if (!UUID.test(String(input?.id || ''))) fail('This change is not known.', 404);
    const ids = await siteIds(pool, profile);
    return tx(async db => {
      const row = (await db.query('SELECT * FROM hr_licence_updates WHERE id=$1 FOR UPDATE', [input.id])).rows[0];
      if (!row) fail('This change is not known.', 404);
      if (ids !== null && !ids.map(String).includes(String(row.site_id))) fail('This site is not assigned to your login.', 403);
      if (row.status !== 'WAITING') return {removed: false};
      await db.query(`UPDATE hr_licence_updates SET status='REMOVED',batch_id=NULL WHERE id=$1`, [row.id]);
      await audit(db, profile.actor, 'LICENCE_UPDATE_REMOVED', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name});
      return {removed: true};
    });
  }

  /** One person checked with the transport department; dlNo: the number typed in the box, else the one on record. Reads only. */
  async function check(profile, input) {
    const {person, siteName} = await personOf(profile, input?.person);
    const dlNo = String(input?.dlNo ?? '').trim() ? cleanLicenceNumber(input.dlNo) : String(person.dlNo || '');
    if (!dlNo) fail('No DL number is on record for this employee. Enter it with Update licence, then check.');
    return checker.run({actor: actorOf(profile), name: nameOf(profile)}, person, keyOf(person), siteName, dlNo);
  }
  /** The ticked people of a list, one after the other; a person who cannot be checked is named with the reason and the rest go on. */
  async function checkMany(profile, input) {
    const ids = [...new Set((Array.isArray(input?.people) ? input.people : []).map(String).filter(Boolean))];
    if (!ids.length) fail('Tick the employees to check.');
    if (ids.length > CHECK_MAX) fail(`At most ${CHECK_MAX} employees can be checked at a time.`);
    const results = [];
    for (const person of ids) {
      try { results.push({person, ...await check(profile, {person})}); }
      catch (error) { results.push({person, error: error.status ? error.message : 'Could not be checked.'}); }
    }
    return {results};
  }

  /** The check list of Serial No. 4: every driver and operator of the login's sites with what was last checked on Parivahan.
      Order (question 4): due first (never checked, the check older than 6 months, or another DL number since), heavy vehicles
      first, then licences expired or expiring within 6 months, then the rest; within each, never checked first, then checked longest ago. */
  async function parivahanList(profile) {
    const all = await base(), ids = await siteIds(pool, profile), today = indiaDay(now());
    const soon = new Date(new Date(today + 'T00:00:00Z').getTime() + 183 * 86_400_000).toISOString().slice(0, 10);
    const marks = await checker.marks(all, ids).catch(() => ({}));
    const consents = await consentsOf(all.people.filter(person => !person.gone && needsLicence(person) && (ids === null || ids.map(String).includes(String(person.siteId))))).catch(() => ({}));
    const siteName = new Map(all.sites.map(site => [site.id, siteDisplayName(site.name, site.code)]));
    const rows = [];
    for (const person of all.people) {
      if (person.gone || !needsLicence(person) || (ids !== null && !ids.map(String).includes(String(person.siteId)))) continue;
      const last = marks[person.id] || null, heavy = needsTransport(person), dob = ISO.test(person.dob || '');
      const due = !last || last.source !== 'PARIVAHAN' || !last.due || last.due <= today;
      const expiring = Boolean(person.dlTill) && person.dlTill <= soon;
      rows.push({id: person.id, code: person.code || '', name: person.name || '', site: siteName.get(person.siteId) || person.site || 'Unassigned', designation: person.designation || '',
        dlNo: person.dlNo || '', dlTill: person.dlTill || '', dlTillLabel: showDay(person.dlTill), heavy, expiring, dob, due, consent: Boolean(consents[person.id]),
        why: [heavy ? 'Heavy vehicle' : person.group === 'Operators' ? 'Operator' : 'Other driver', person.dlTill && person.dlTill < today ? 'expired' : expiring ? 'expires within 6 months' : ''].filter(Boolean).join(' · '),
        last: last ? {word: last.word, tone: last.tone, by: last.by, at: last.at, source: last.source, sourceLabel: last.sourceLabel, due: last.due, dueLabel: showDay(last.due), shot: last.shot, notes: last.notes} : null,
        rank: [due ? 0 : 1, !dob || !person.dlNo ? 1 : 0, heavy ? 0 : 1, expiring ? 0 : 1, last ? 1 : 0, last ? last.at : '', person.name || '']});
    }
    rows.sort((a, b) => { for (let i = 0; i < a.rank.length; i++) { if (a.rank[i] < b.rank[i]) return -1; if (a.rank[i] > b.rank[i]) return 1; } return 0; });
    const count = {all: rows.length, toCheck: rows.filter(row => row.due && row.dob && row.dlNo).length, verified: rows.filter(row => !row.due && row.last?.tone === 'good').length,
      differs: rows.filter(row => !row.due && row.last && row.last.tone === 'warn' && !isProblem(row.last)).length, problem: rows.filter(row => !row.due && row.last && isProblem(row.last)).length, noDob: rows.filter(row => !row.dob).length, noDl: rows.filter(row => !row.dlNo).length};
    return {today, url: PARIVAHAN_URL, days: PARIVAHAN_DAYS, count, rows: rows.map(({rank, ...row}) => row)};
  }

  /* The signed consent for the licence check (owner, 23 Dec 2026: "add consent upload for existing drivers in Employee Master").
     A new joiner's consent is on the joining form ('Driving licence check consent' of officeData); a person already in Employee
     Master gets it here. Kept by employee number, so it stays with the person when the line changes. */
  const CONSENT_KEY = 'Driving licence check consent';
  /** The consents of the people given: {person id: {at, by, signed, source}}. */
  async function consentsOf(list) {
    const out = {}, byKey = new Map();
    for (const person of list) { const key = keyOf(person); byKey.set(key, [...(byKey.get(key) || []), person]); }
    if (byKey.size) {
      const {rows} = await pool.query(`SELECT person_key,signed_on::text AS signed,uploaded_name,uploaded_by,uploaded_at FROM hr_licence_consents WHERE status='ACTIVE' AND person_key=ANY($1)`, [[...byKey.keys()]]);
      for (const row of rows) for (const person of byKey.get(row.person_key) || []) out[person.id] = {source: 'UPLOAD', signed: row.signed, signedLabel: showDay(row.signed), by: row.uploaded_name || row.uploaded_by, at: new Date(row.uploaded_at).toISOString()};
    }
    const joined = list.filter(person => !out[person.id] && (person.joinedId || person.source === 'joining'));
    if (joined.length) {
      const ids = joined.map(person => person.joinedId || person.id);
      const {rows} = await pool.query(`SELECT id::text AS id FROM hr_records WHERE kind='employees' AND id::text=ANY($1) AND COALESCE(data->'officeData'->>$2,'')<>''`, [ids, CONSENT_KEY]);
      const has = new Set(rows.map(row => row.id));
      for (const person of joined) if (has.has(person.joinedId || person.id)) out[person.id] = {source: 'JOINING', signed: '', signedLabel: '', by: '', at: ''};
    }
    return out;
  }
  /** The drivers and operators of the login's sites, and the consent of each. */
  async function consentList(profile) {
    const all = await base(), ids = await siteIds(pool, profile);
    const drivers = all.people.filter(person => !person.gone && needsLicence(person) && (ids === null || ids.map(String).includes(String(person.siteId))));
    return {drivers: drivers.map(person => person.id), consents: await consentsOf(drivers)};
  }
  async function consentFile(profile, id) {
    const {person} = await personOf(profile, id);
    const row = (await pool.query(`SELECT mime,name,data FROM hr_licence_consents WHERE status='ACTIVE' AND person_key=$1 ORDER BY uploaded_at DESC LIMIT 1`, [keyOf(person)])).rows[0];
    if (!row) fail(person.joinedId || person.source === 'joining' ? 'This consent was uploaded with the joining form: open it from the joining form\'s Document Checklist.' : 'No signed consent is on record for this employee.', 404);
    return {mime: row.mime, name: row.name, data: Buffer.from(row.data).toString('base64')};
  }
  /** Keeps the signed consent of a driver or operator; an earlier one is kept as REPLACED. */
  async function consent(profile, input) {
    const {person, siteName} = await personOf(profile, input?.person);
    if (!needsLicence(person)) fail('The licence check consent is asked of drivers and operators only.');
    const signed = String(input?.signed || ''), today = indiaDay(now());
    if (!ISO.test(signed)) fail('Enter the date the employee signed the consent.');
    if (signed > today) fail('The date signed cannot be after today.');
    const file = shotOf(input?.file, {missing: 'Add the signed consent form (a photo or a scan).', big: 'The signed consent form is larger than 2 MB. Take the photo again at a lower size.', kind: 'The signed consent form', fallback: 'licence-check-consent'});
    const id = randomUUID(), key = keyOf(person);
    await tx(async db => {
      await db.query(`UPDATE hr_licence_consents SET status='REPLACED' WHERE person_key=$1 AND status='ACTIVE'`, [key]);
      await db.query(`INSERT INTO hr_licence_consents(id,person_key,person_id,site_id,employee_code,employee_name,signed_on,mime,name,size,data,uploaded_by,uploaded_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [id, key, person.id, String(person.siteId || ''), person.code || '', person.name || '', signed, file.mime, file.name, file.data.length, file.data, actorOf(profile), nameOf(profile)]);
      await audit(db, actorOf(profile), 'LICENCE_CONSENT', person.id, {employeeCode: person.code, name: person.name, site: siteName, signedOn: signed, file: file.name, size: file.data.length});
    });
    return {person: person.id, consent: {source: 'UPLOAD', signed, signedLabel: showDay(signed), by: nameOf(profile), at: new Date(now()).toISOString()}};
  }

  /** One check made on Parivahan by hand; a problem is told to the site's PM and the RHR. Reads only. */
  async function parivahan(profile, input) {
    const {person, site, siteName} = await personOf(profile, input?.person);
    const dlNo = String(person.dlNo || '');
    if (!dlNo) fail('No DL number is on record for this employee. Enter it with Update licence, then check it on Parivahan.');
    const out = await checker.record({actor: actorOf(profile), name: nameOf(profile)}, person, keyOf(person), siteName, dlNo, input);
    if (out.problem) {
      // Never to whoever recorded it; a message that cannot be queued never undoes the check.
      try {
        const to = [...new Set([...(await pmsOf(pool, site)), ...licenceRhr(site?.code || '').map(r => r.username)].map(norm).filter(Boolean))].filter(one => one !== actorOf(profile));
        const text = [`🪪 Licence checked on Parivahan: ${out.word}`, `${person.code} · ${person.name} · ${siteName}`, `${person.designation || ''}`.trim(), `DL ${dlNo}, valid upto on record ${showDay(person.dlTill) || 'not entered'}`,
          ...out.notes.map(note => '• ' + note), `Checked by ${nameOf(profile)}. The screenshot of Parivahan's answer is kept in HR Pulse.`,
          out.word === 'No transport class' ? 'This driver should not drive a heavy vehicle on this licence.' : 'Please look into it with the Site HR.'].filter(Boolean).join('\n');
        if (to.length) await notify(pool, `licence-check:${out.checkId}`, to, text);
        out.told = to.length;
      } catch { out.told = 0; }
    }
    return out;
  }

  async function licenceUpdateAction(profile, input) {
    access(profile);
    const action = String(input?.action || '');
    if (action === 'request' || action === 'keep') return keep(profile, input, action === 'request');
    if (action === 'send') return send(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    if (action === 'remove') return remove(profile, input);
    if (action === 'check') return check(profile, input);
    if (action === 'checkMany') return checkMany(profile, input);
    if (action === 'parivahan') return parivahan(profile, input);
    if (action === 'consent') return consent(profile, input);
    return fail('This action is not known.');
  }
  return {licenceUpdates, licenceUpdateAction};
}

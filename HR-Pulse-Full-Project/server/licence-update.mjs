/* Update licence (owner, 21 Dec 2026, on the Expired list of License Compliance: "give the option of updating the new
   license number, and once that license number is updated, RHR has to verify with OTP … from everywhere, whether it is
   6 months, 4 months, expired, everywhere give this option").

   Every driving-licence line of the Dashboard / HR Analytics lists has Update licence. The new DL number and its DL
   Valid Upto are typed; nothing changes in the Employee Master until the RHR's OTP is entered:
     GET  licence-updates?person=<id>   → the person's licence now, the request waiting (never its OTP), who the RHR is
     GET  licence-updates               → the requests waiting at the login's sites (person ids), for the lists' marks
     POST licence-updates {action:'request',person,dlNo,dlTill}  → saves the request, sends the OTP to the RHR (CMLLHRBOT)
     POST licence-updates {action:'verify',id,otp}               → right OTP: writes the Employee Master
     POST licence-updates {action:'cancel',id}                   → the OTP stops working

   RHR: the Regional HR of the site's region (site-staff-routing.mjs: NCL Vinod Pinjarkar, WCL Virat Singh); a site of
   no region (an office, Lalpeth) sends it to both. The OTP: six digits, 15 minutes, five wrong tries, one request a
   minute for a person, single use; entered by whoever asked or by the RHR. One request waits per person: a new one
   replaces it.

   Where it is written, as dashboard-data.mjs reads it (the joining form first, then an Edit of the line, then the
   workbook): the joining form's 'Driving Licence No.' and 'DL Valid Upto' when the person has one, and the Employee
   Master line's sourceOverrides (DLNUMBER, DLVALIDUPTO) when there is a line. Audit LICENCE_UPDATE_OTP_REQUEST,
   LICENCE_UPDATED, LICENCE_UPDATE_CANCELLED.

   First entry (owner, 21 Dec 2026, Licence-Link-Preview.html point 4, so the RHRs are not asked once for each of the
   2,774 people with no DL date): when no DL valid upto is on record and the DL number on record, if any, is not
   changed, 'request' saves at once with no OTP ({saved:true,first:true}; audit LICENCE_UPDATED with firstEntry). Any
   change of what is on record still needs the RHR's OTP. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {siteDisplayName} from './site-names.mjs';
import {queueTelegram} from './telegram.mjs';
import {loadPeople} from './dashboard-data.mjs';
import {createLicenceCheck, checkLine, CHECK_MAX} from './licence-verify.mjs';

export const LICENCE_OTP_MINUTES = 15, LICENCE_OTP_TRIES = 5, LICENCE_OTP_RESEND_SECONDS = 60;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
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
export function licenceOtpMessage({person, site, oldNo, oldTill, dlNo, dlTill, otp, requestedBy, minutes = LICENCE_OTP_MINUTES, check = ''}) {
  return ['🪪 Driving licence update: your OTP is needed', '',
    `${person.code} · ${person.name}`, [person.designation, site].filter(Boolean).join(' · '), '',
    `DL number now: ${oldNo || 'not entered'}`, `DL valid upto now: ${showDay(oldTill) || 'not entered'}`, '',
    `New DL number: ${dlNo}`, `New DL valid upto: ${showDay(dlTill)}`, ...(check ? [check] : []), '',
    `Asked by: ${requestedBy}`, '',
    `OTP: ${otp}`, `Valid for ${minutes} minutes. Check the renewed licence before you tell the OTP. Nothing changes in the Employee Master until it is entered in HR Pulse.`].join('\n');
}

const sameNo = (a, b) => String(a || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === String(b || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Nothing on record is changed: no DL date is held, and the DL number held (if any) is the one typed. */
export const isFirstEntry = (person, dlNo) => !person.dlTill && (!person.dlNo || sameNo(person.dlNo, dlNo));
export const FIRST_ENTRY_SOURCE = 'Update licence (first entry)', OTP_SOURCE = 'Update licence (RHR OTP)';
// A first entry never writes over a DL date saved a moment ago on another server: a year in the kept value means a date is there.
const NO_DATE = "!~ '[0-9]{4}'";

/** deps: now(), people() → loadPeople's answer, saved() called after the Employee Master changed, notify(db,key,usernames,message),
    checker: licence-verify.mjs createLicenceCheck's answer (the check with the transport department). */
export function createLicenceUpdate(pool, {now = () => Date.now(), people = () => loadPeople(pool), saved = () => {},
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt'), checker = createLicenceCheck(pool, {now})} = {}) {
  const access = profile => {
    const menus = grantedMenus(profile);
    if (!['Dashboard', 'Reports & MIS', 'Employee Master'].some(menu => menus.has(menu))) fail('Dashboard, Reports or Employee Master permission required', 403);
  };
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
  const view = row => row ? {id: row.id, dlNo: row.new_no, dlTill: row.new_till, dlTillLabel: showDay(row.new_till), sentTo: row.rhr.map(r => r.name),
    requestedBy: row.requested_name || row.requested_by, expires: new Date(row.expires_at).toISOString(), triesLeft: Math.max(0, LICENCE_OTP_TRIES - row.wrong)} : null;
  const waitingOf = async (db, key) => (await db.query(`SELECT * FROM hr_licence_updates WHERE person_key=$1 AND status='PENDING' AND expires_at>$2 ORDER BY requested_at DESC LIMIT 1`, [key, new Date(now())])).rows[0];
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
    const id = String(params.get('person') || '');
    if (!id) {
      const ids = await siteIds(pool, profile);
      const {rows} = await pool.query(`SELECT person_id,register_id,joined_id,site_id FROM hr_licence_updates WHERE status='PENDING' AND expires_at>$1`, [new Date(now())]);
      const mine = rows.filter(row => ids === null || ids.map(String).includes(String(row.site_id)));
      const waiting = [...new Set(mine.flatMap(row => [row.person_id, row.register_id, row.joined_id]).filter(Boolean))];
      if (!checker.enabled) return {waiting};
      // The marks of the lists must never stop the lists: a check that cannot be read is only left out.
      let checks = {};
      try { checks = await checker.marks(await people(), ids); } catch { /* shown as not checked */ }
      return {waiting, checks, verify: {enabled: true, rate: checker.rate, max: checker.max}};
    }
    const {person, site, siteName} = await personOf(profile, id);
    const rhr = licenceRhr(site?.code || '');
    const verify = checker.enabled ? {enabled: true, rate: checker.rate, dob: Boolean(person.dob), last: (await checker.last(person, keyOf(person)).catch(() => null))?.view || null} : undefined;
    return {verify, person: {id: person.id, code: person.code, name: person.name, site: siteName, designation: person.designation, dlNo: person.dlNo || '', dlTill: person.dlTill || '', dlTillLabel: showDay(person.dlTill)},
      rhr: rhr.map(r => r.name), pending: view(await waitingOf(pool, keyOf(person))), minutes: LICENCE_OTP_MINUTES, today: indiaDay(now()), firstEntry: !person.dlTill};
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

  /** A first entry: saved at once, kept in hr_licence_updates as approved by whoever entered it. */
  async function firstEntry(profile, person, siteName, dlNo, dlTill) {
    const key = keyOf(person), id = randomUUID(), at = new Date(now());
    const row = {id, new_no: dlNo, new_till: dlTill, register_id: person.source === 'register' ? person.id : null, joined_id: person.joinedId || (person.source === 'joining' ? person.id : null), employee_code: person.code};
    const written = await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['licence-update:' + key]);
      await db.query(`UPDATE hr_licence_updates SET status='REPLACED',otp_hash=NULL WHERE person_key=$1 AND status='PENDING'`, [key]);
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

  async function request(profile, input) {
    const {person, site, siteName} = await personOf(profile, input?.person);
    const today = indiaDay(now()), dlNo = cleanLicenceNumber(input?.dlNo), dlTill = cleanLicenceDate(input?.dlTill, today);
    if (dlNo === String(person.dlNo || '').toUpperCase().replace(/\s+/g, ' ').trim() && dlTill === person.dlTill) fail('This DL number and date are already on the Employee Master.');
    if (isFirstEntry(person, dlNo)) return firstEntry(profile, person, siteName, dlNo, dlTill);
    const rhr = licenceRhr(site?.code || ''), key = keyOf(person);
    const id = randomUUID(), otp = String(randomInt(100000, 1000000)), expires = new Date(now() + LICENCE_OTP_MINUTES * 60_000);
    // What the transport department said of the number being sent, for the RHR; a check that cannot be read is said as not checked.
    const checked = checker.enabled ? await checker.last(person, key, dlNo).catch(() => null) : null;
    const check = checker.enabled ? checkLine(person, checked?.facts || null, today, dlTill) : '';
    await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['licence-update:' + key]);
      const last = (await db.query('SELECT requested_at FROM hr_licence_updates WHERE person_key=$1 ORDER BY requested_at DESC LIMIT 1', [key])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < LICENCE_OTP_RESEND_SECONDS * 1000) fail('An OTP for this employee was sent less than a minute ago. Wait a minute before asking again.', 429);
      await db.query(`UPDATE hr_licence_updates SET status='REPLACED',otp_hash=NULL WHERE person_key=$1 AND status='PENDING'`, [key]);
      await db.query(`INSERT INTO hr_licence_updates(id,person_key,person_id,register_id,joined_id,employee_code,employee_name,site_id,site_name,old_no,old_till,new_no,new_till,rhr,otp_hash,expires_at,requested_by,requested_name,requested_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [id, key, person.id, person.source === 'register' ? person.id : null, person.joinedId || null, person.code, person.name, person.siteId || null, siteName, person.dlNo || '', person.dlTill || '', dlNo, dlTill,
          JSON.stringify(rhr), otpHash(id, otp), expires, actorOf(profile), nameOf(profile), new Date(now())]);
      await notify(db, `licence-update-otp:${id}`, rhr.map(r => r.username), licenceOtpMessage({person, site: siteName, oldNo: person.dlNo, oldTill: person.dlTill, dlNo, dlTill, otp, requestedBy: nameOf(profile), check}));
      await audit(db, profile.actor, 'LICENCE_UPDATE_OTP_REQUEST', id, {code: person.code, name: person.name, site: siteName, from: {dlNo: person.dlNo || '', dlTill: person.dlTill || ''}, to: {dlNo, dlTill}, sentTo: rhr.map(r => r.username), ...(checker.enabled ? {checked: checked?.view.word || 'Not checked'} : {})});
    });
    return {id, dlNo, dlTill, dlTillLabel: showDay(dlTill), sentTo: rhr.map(r => r.name), requestedBy: nameOf(profile), expires: expires.toISOString(), triesLeft: LICENCE_OTP_TRIES};
  }

  /** The request, only for a login of its site. */
  async function mine(db, profile, id, lock = '') {
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) fail('This request is not known.', 404);
    const row = (await db.query(`SELECT * FROM hr_licence_updates WHERE id=$1 ${lock}`, [id])).rows[0];
    if (!row) fail('This request is not known.', 404);
    const ids = await siteIds(db, profile);
    if (ids !== null && !ids.map(String).includes(String(row.site_id))) fail('This site is not assigned to your login.', 403);
    return row;
  }

  async function verify(profile, input) {
    const otp = String(input?.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP the RHR told you.');
    // A wrong try must stay counted, so it is saved on its own before the refusal is thrown.
    const out = await tx(async db => {
      const row = await mine(db, profile, input?.id, 'FOR UPDATE');
      const actor = actorOf(profile);
      if (actor !== norm(row.requested_by) && !row.rhr.some(r => norm(r.username) === actor)) return {refuse: ['Only the person who asked, or the RHR the OTP was sent to, can enter this OTP.', 403]};
      if (row.status !== 'PENDING') return {refuse: [row.status === 'APPROVED' ? 'This licence update is already saved.' : 'This request is closed. Ask for a new OTP.', 409]};
      if (new Date(row.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Ask for a new OTP.', 410]};
      if (otpHash(row.id, otp) !== row.otp_hash) {
        const wrong = row.wrong + 1, closed = wrong >= LICENCE_OTP_TRIES;
        await db.query(`UPDATE hr_licence_updates SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [row.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Ask for a new OTP.' : `Wrong OTP. ${LICENCE_OTP_TRIES - wrong} attempt${LICENCE_OTP_TRIES - wrong === 1 ? '' : 's'} left.`, closed ? 423 : 400]};
      }
      const written = await write(db, profile, row, OTP_SOURCE);
      if (!written.length) return {refuse: ['The Employee Master record of this employee was not found. Nothing was changed.', 409]};
      await db.query(`UPDATE hr_licence_updates SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [row.id, actor, nameOf(profile), new Date(now())]);
      await audit(db, profile.actor, 'LICENCE_UPDATED', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name, from: {dlNo: row.old_no, dlTill: row.old_till}, to: {dlNo: row.new_no, dlTill: row.new_till},
        requestedBy: row.requested_by, rhr: row.rhr.map(r => r.username), written});
      return {saved: true, code: row.employee_code, name: row.employee_name, dlNo: row.new_no, dlTill: row.new_till, dlTillLabel: showDay(row.new_till)};
    });
    if (out.refuse) fail(...out.refuse);
    try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }

  async function cancel(profile, input) {
    return tx(async db => {
      const row = await mine(db, profile, input?.id, 'FOR UPDATE');
      if (row.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_licence_updates SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [row.id]);
      await audit(db, profile.actor, 'LICENCE_UPDATE_CANCELLED', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name});
      return {cancelled: true};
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

  async function licenceUpdateAction(profile, input) {
    access(profile);
    const action = String(input?.action || '');
    if (action === 'request') return request(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    if (action === 'check') return check(profile, input);
    if (action === 'checkMany') return checkMany(profile, input);
    return fail('This action is not known.');
  }
  return {licenceUpdates, licenceUpdateAction};
}

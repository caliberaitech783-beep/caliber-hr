/* Working at another site (owner, 8 Dec 2026): "if any user id from dudhichua east ob goes to work in jayant ob and he
   does punch there ... i need that punches ... shifting to his location", then "yes start a & b but dont change any thing
   else...it should not effect other thing".

   HR saves, with the OTP of the home site's PM (owner, 14 Dec 2026: "otp use ke site ka PM approve karega"; a Director's
   before that), that an employee of one site (home) works at another site (work site) from one date to
   another, and the machine user ID he punches with on the work site's machines. On those dates, and only for that ID:
   - the home site's DAT attendance (datRegister) reads his punches from the work site's machines as his own;
   - the work site's DAT attendance leaves them out (listed as deputedOut, never an Unknown ID, never another person);
   - Pulse-II's punch feed (mis-biometric-punches.mjs) sends them under the home site.
   Everything else is as before: with no entry, nothing reads differently. Locked days do not change.

   A driver or operator may leave the machine user ID blank (owner, 17 Dec 2026, on CMLL12752, a Diesel Bowser Driver on
   trip cards: "Yes, make it optional"). Such an entry (machine_id and match_key '') moves only his trip card duties
   (Pulse-II reads mis-deputations.mjs, which never sends the machine ID) and no biometric punch: deputationOn and the home
   site's read never match a blank key. Everyone else still needs the ID.

   The entry is asked by the home site's Office HR (Approval Master › Rectification OTP) or an HR administrator, and saved
   when the OTP the PM (Approval Master › Hierarchy, Project Manager) gets on CMLLHRBOT is entered (hr_dat_edit_requests action DEPUTE; ending early: DEPUTE_END).

   GET  attendance/dat/deputation?site=                                    → the site's entries (home or work), Office HR, PMs, open requests
   GET  attendance/dat/deputation/employee?site=&id=                       → the one Employee Master line of the Employee ID at the site
   GET  attendance/dat/deputation/check?site=&workSite=&machineId=&from=&to= → who the machine ID is at the work site, punches found
   POST attendance/dat/deputation/otp {site,employeeId,workSite,machineId,from,to,reason}
   POST attendance/dat/deputation/end/otp {site,id,endDate,reason}
   POST attendance/dat/deputation/verify {site,id,otp}                     → saves (or ends) the entry
   POST attendance/dat/deputation/cancel {site,id}                         → the waiting OTP stops working
   POST attendance/dat/deputation/bulk/otp {site,reason,lines:[{employeeId,workSite,machineId,from,to}]}
        → one OTP of the home site's PM for every line that can be saved (owner, 17 Dec 2026, on Trip card and logbook ›
          At another site: "i need the bulk option selection here....and the same multiple option for approval").
          Each line is checked as one entry is; a line that cannot be saved is named and left out. verify then saves each
          line on its own savepoint: one refused meanwhile is named, the rest are saved (hr_dat_edit_requests action DEPUTE_BULK). */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {employeeNumber} from './employee-number.mjs';
import {datRegisterWorkingHours} from './dat-people.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';
import {splitMessage} from './dat-rectification.mjs';

export const DEPUTATION_MAX_DAYS = 92, DEPUTATION_BACK_DAYS = 92, DEPUTATION_AHEAD_DAYS = 92;
export const DEPUTE_BULK_MAX = 60;
export const DEPUTE_OTP_MINUTES = 15, DEPUTE_OTP_TRIES = 5, DEPUTE_ASK_GAP_SECONDS = 60;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = value => String(value ?? '').trim().toLowerCase();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = v => typeof v === 'string' && DAY.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const dmy = day => String(day).split('-').reverse().join('-');
const otpHash = (id, otp) => createHash('sha256').update('dat-depute:' + id + ':' + otp).digest('hex');
const dayText = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10);

/** The entries in force on any of the dates from … to, with the Employee Master line as it is now. An entry whose line is
    gone or no longer at the home site is not used (the system does not guess). A database without the table: none. */
export const DEPUTATIONS_SQL = `SELECT d.id::text AS id,d.register_id::text AS register_id,d.employee_code,d.name,
  d.home_site_id::text AS home_site_id,d.work_site_id::text AS work_site_id,d.machine_id,d.match_key,
  to_char(d.from_date,'YYYY-MM-DD') AS from_date,to_char(d.to_date,'YYYY-MM-DD') AS to_date,
  coalesce(h.name,'') AS home_site,coalesce(h.code,'') AS home_code,coalesce(w.name,'') AS work_site,coalesce(w.code,'') AS work_code,
  e.site_id::text AS line_site_id,coalesce(e.data->>'employeeId','') AS line_code,coalesce(e.name,'') AS line_name,
  coalesce(e.data->>'designation','') AS designation,coalesce(e.data->>'department','') AS department,${datRegisterWorkingHours('e')} AS working_hours
 FROM hr_dat_deputations d
 LEFT JOIN hr_records h ON h.id=d.home_site_id AND h.kind='sites'
 LEFT JOIN hr_records w ON w.id=d.work_site_id AND w.kind='sites'
 LEFT JOIN hr_employee_master_register e ON e.id=d.register_id
 WHERE d.status='ACTIVE' AND d.from_date<=$2::date AND d.to_date>=$1::date`;
export async function readDeputations(db, from, to) {
  let rows;
  try { rows = (await db.query(DEPUTATIONS_SQL, [from, to]))?.rows; }
  catch (error) { if (error?.code === '42P01') return []; throw error; }
  return (Array.isArray(rows) ? rows : []).filter(r => r.line_site_id && r.line_site_id === r.home_site_id).map(r => ({
    id: r.id, registerId: r.register_id, code: r.line_code || r.employee_code, name: r.line_name || r.name,
    designation: r.designation || '', department: r.department || '', workingHours: r.working_hours || '',
    homeSiteId: r.home_site_id, homeSite: r.home_site, homeCode: r.home_code, workSiteId: r.work_site_id, workSite: r.work_site, workCode: r.work_code,
    machineId: r.machine_id, matchKey: r.match_key, from: r.from_date, to: r.to_date}));
}
/** The entry under which a punch of this machine ID (as the work site compares it) on this date belongs to another site. */
export const deputationOn = (list, matchKey, day) => matchKey ? list.find(d => d.matchKey && d.matchKey === matchKey && d.from <= day && day <= d.to) || null : null;
/** A driver or operator may leave the machine ID blank: his attendance is the trip card, not a machine. */
export const tripCardOnly = line => isDriverOrOperator(line?.designation, line?.department);

export function deputeMessage({kind = 'add', home, work, line, machineId, from, to, endDate = '', reason, others = [], otp, requestedBy, minutes = DEPUTE_OTP_MINUTES}) {
  const head = kind === 'end' ? '⏹ OTP TO END WORKING AT ANOTHER SITE' : '🔀 OTP: WORKING AT ANOTHER SITE';
  const dates = kind !== 'end' ? `Dates: ${dmy(from)} to ${dmy(to)}`
    : endDate < from ? `Ends before it begins: the entry of ${dmy(from)} to ${dmy(to)} is cancelled` : `Ends: ${dmy(endDate)} (was ${dmy(from)} to ${dmy(to)})`;
  return [head, '', `Employee: ${line.code} ${line.name}`, `Home site: ${home}`, `Working at: ${work}`,
    machineId ? `Machine user ID at ${work}: ${machineId}` : `Machine user ID at ${work}: none (trip cards only)`, dates,
    `Reason: ${reason}`, `Requested by: ${requestedBy}`, '',
    kind === 'end' ? (machineId ? `After this, his punches on ${work}'s machines count at ${work} again.` : `After this, his trip card duties at ${work} count at ${work} again.`)
      : machineId ? `On these dates his punches on ${work}'s machines count at ${home}, not at ${work}.`
        : `On these dates his trip card duties at ${work} count at ${home}, not at ${work}. No machine punch is moved.`,
    ...(others.length ? ['', `⚠️ At ${work} this machine ID is also Employee Master line ${others.map(o => `${o.code} ${o.name}`).join(', ')}: on these dates those punches go to ${line.code}.`] : []),
    '', `OTP: ${otp} (valid ${minutes} min)`, 'Tell this OTP only to the HR who asked.'].join('\n');
}

/** One OTP for many entries of one home site; the PM gets the list, numbered (split by splitMessage before a number). */
export function deputeBulkMessage({home, lines, reason, otp, requestedBy, minutes = DEPUTE_OTP_MINUTES}) {
  const named = lines.filter(l => l.others?.length);
  return [`🔀 OTP: WORKING AT ANOTHER SITE (${lines.length} ${lines.length === 1 ? 'entry' : 'entries'})`, '', `Home site: ${home}`, `Reason: ${reason}`, `Requested by: ${requestedBy}`, '',
    ...lines.map((l, i) => `${i + 1}. ${l.code} ${l.name} → ${l.workSite}, ${dmy(l.from)} to ${dmy(l.to)}, machine ID ${l.machineId || 'none (trip cards only)'}`), '',
    `On these dates each one's trip card duties (and his punches on that site's machines, where a machine ID is given) count at ${home}, not at the site he works at.`,
    ...(named.length ? ['', ...named.map(l => `⚠️ At ${l.workSite} machine ID ${l.machineId} is also ${l.others.map(o => `${o.code} ${o.name}`).join(', ')}: on these dates those punches go to ${l.code}.`)] : []),
    '', `OTP: ${otp} (valid ${minutes} min)`, 'One OTP saves the whole list. Tell it only to the HR who asked.'].join('\n');
}

/** deps: findSite(db,name), tx, audit, notify(db,key,usernames,message), routeOf(db,site) → {officeHr},
    pmsOf(db,site) → [{username,connected}] the PMs of the site and whether CMLLHRBOT can reach them,
    idCandidates(db,site,id), usesAForm(name), canonical(id,aForm), canManage(profile), today() 'YYYY-MM-DD'. */
export function createDeputation(pool, {findSite, tx, audit, notify, routeOf, pmsOf, idCandidates, usesAForm, canonical, canManage = () => false, today}) {
  const holdAll = db => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr_dat_deputations']);
  async function who(db, site, profile) {
    const route = await routeOf(db, site), office = [...new Set(route.officeHr.map(norm).filter(Boolean))];
    return {route, office, canRequest: office.includes(norm(profile.actor)) || canManage(profile)};
  }
  async function askerOnly(db, site, profile) {
    const w = await who(db, site, profile);
    if (!w.canRequest) fail(`Only the Office HR of ${site.name} or an HR administrator can ask for this OTP.`, 403);
    return w.route;
  }
  /** The PMs of the home site who get the OTP; any one tells it. Nobody gets the OTP of his own request. */
  async function approvers(db, site, profile) {
    const all = await pmsOf(db, site);
    if (!all.length) fail(`No PM is set for ${site.name}. Set the Project Manager in Approval Master › Hierarchy first.`, 409);
    const others = all.filter(p => norm(p.username) !== norm(profile.actor));
    if (!others.length) fail(`You are the PM of ${site.name}: you cannot approve your own request. Ask the Office HR to request it.`, 403);
    const reached = others.filter(p => p.connected);
    if (!reached.length) fail(`The PM of ${site.name} (${others.map(p => p.username).join(', ')}) has not joined CMLLHRBOT on Telegram, so no OTP can be sent.`, 409);
    return reached;
  }
  const machineIdOf = value => { const id = clean(value, 24); if (!/^[A-Za-z0-9_.-]{1,24}$/.test(id)) fail('Type the machine user ID he punches with at the other site.'); return id; };
  const reasonOf = value => { const r = clean(value, 200); if (r.length < 5) fail('Write the reason (5 letters at least).'); return r; };

  /** The one Employee Master line of this Employee ID at the home site. */
  async function lineOf(db, site, id) {
    const number = employeeNumber(id);
    if (!number) fail('Type the Employee ID (for example CMLL12345).');
    const rows = (await db.query(`SELECT id::text AS id,name,data->>'employeeId' AS code,coalesce(data->>'designation','') AS designation,
       coalesce(data->>'department','') AS department,coalesce(data->>'status','') AS status
      FROM hr_employee_master_register WHERE site_id=$1 AND hr_employee_number(data->>'employeeId')=$2 ORDER BY name`, [site.id, number])).rows;
    if (!rows.length) fail(`${clean(id, 30)} is not in Employee Master at ${site.name}.`, 404);
    if (rows.length > 1) fail(`${clean(id, 30)} is on ${rows.length} Employee Master lines at ${site.name}. Remove the extra line first.`, 409);
    const r = rows[0];
    if (/^left$/i.test(String(r.status).trim())) fail(`${r.code} ${r.name} has left.`, 409);
    const line = {registerId: r.id, code: r.code || '', name: r.name || '', designation: r.designation, department: r.department};
    return {...line, tripCard: tripCardOnly(line)};
  }
  async function workSiteOf(db, home, name) {
    const work = await findSite(db, name);
    if (String(work.id) === String(home.id)) fail('Choose the other site where he works, not his own site.');
    const n = Number((await db.query('SELECT count(*)::int AS n FROM hr_dat_machines WHERE site_id=$1', [work.id])).rows[0]?.n) || 0;
    if (!n) fail(`${work.name} has no biometric machine in Manual Biometric yet.`, 409);
    return work;
  }
  function datesOf(from, to) {
    if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid From date and To date.');
    if (daysBetween(from, to) + 1 > DEPUTATION_MAX_DAYS) fail(`Choose up to ${DEPUTATION_MAX_DAYS} days.`);
    const now = today();
    if (from < dayAfter(now, -DEPUTATION_BACK_DAYS)) fail(`The From date can be at most ${DEPUTATION_BACK_DAYS} days back.`);
    if (to > dayAfter(now, DEPUTATION_AHEAD_DAYS)) fail(`The To date can be at most ${DEPUTATION_AHEAD_DAYS} days ahead.`);
  }
  /** Who else the machine ID is at the work site. At a WCL site the ID is the Employee ID: another person's number is refused. */
  async function othersOf(db, work, machineId, line) {
    if (!machineId) return [];
    const found = await idCandidates(db, work, machineId);
    const others = found.lines.filter(l => l.registerId !== line.registerId);
    if (!usesAForm(work.name) && others.length && !found.lines.some(l => l.registerId === line.registerId))
      fail(`Machine ID ${machineId} is the Employee ID of ${others.map(o => `${o.code} ${o.name} (${o.site})`).join(', ')} at ${work.name}'s machines, not of ${line.code}. Check the ID.`, 409);
    return others;
  }
  async function overlaps(db, {registerId, workSiteId, matchKey, from, to, skip = ''}) {
    const rows = (await db.query(`SELECT id::text AS id,employee_code,name,register_id::text AS register_id,to_char(from_date,'YYYY-MM-DD') AS from_date,to_char(to_date,'YYYY-MM-DD') AS to_date
      FROM hr_dat_deputations WHERE status='ACTIVE' AND from_date<=$2::date AND to_date>=$1::date
       AND (register_id=$3::uuid OR (work_site_id=$4::uuid AND match_key=$5 AND $5<>'')) AND id::text<>$6`, [from, to, registerId, workSiteId, matchKey, skip])).rows;
    const mine = rows.find(r => r.register_id === registerId);
    if (mine) fail(`${mine.employee_code} ${mine.name} is already working at another site from ${dmy(mine.from_date)} to ${dmy(mine.to_date)}. End that entry first.`, 409);
    if (rows.length) fail(`Machine ID ${matchKey} at that site is already given to ${rows[0].employee_code} ${rows[0].name} from ${dmy(rows[0].from_date)} to ${dmy(rows[0].to_date)}.`, 409);
  }
  async function punchesAt(db, work, machineId, from, to) {
    const aForm = usesAForm(work.name), key = canonical(machineId, aForm);
    const rows = (await db.query(`SELECT p.biometric_id,count(*)::int AS n FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
      WHERE m.site_id=$1 AND p.punched_at>=$2::date AND p.punched_at<$3::date+1 GROUP BY p.biometric_id`, [work.id, from, to])).rows;
    return rows.filter(r => canonical(r.biometric_id, aForm) === key).reduce((n, r) => n + (Number(r.n) || 0), 0);
  }
  async function askedJustNow(db, site, action, actor) {
    const {rows} = await db.query(`SELECT 1 FROM hr_dat_edit_requests WHERE site_id=$1 AND action=$2 AND requested_by=$3 AND requested_at>now()-make_interval(secs=>$4) LIMIT 1`,
      [site.id, action, actor, DEPUTE_ASK_GAP_SECONDS]);
    if (rows.length) fail('An OTP was sent less than a minute ago. Wait a minute, then ask again.', 429);
  }
  /** One entry as it would be saved: the line, the work site, the machine ID, the dates; refused as the form refuses it. */
  async function planOne(db, home, input) {
    const line = await lineOf(db, home, input?.employeeId), work = await workSiteOf(db, home, input?.workSite);
    const blank = !clean(input?.machineId, 24);
    if (blank && !line.tripCard) fail(`Type the machine user ID he punches with at the other site. Only a driver or operator (on trip cards) may leave it blank; ${line.code} is ${line.designation || 'not a driver or operator'}.`);
    const machineId = blank ? '' : machineIdOf(input?.machineId), from = input?.from, to = input?.to;
    datesOf(from, to);
    const matchKey = blank ? '' : canonical(machineId, usesAForm(work.name));
    if (!blank && !matchKey) fail('Type the machine user ID he punches with at the other site.');
    const others = await othersOf(db, work, machineId, line);
    await overlaps(db, {registerId: line.registerId, workSiteId: work.id, matchKey, from, to});
    return {line, work, machineId, matchKey, from, to, others};
  }
  /** Two lines of one list that would clash once saved: the same person, or the same machine ID at one site, on overlapping dates. */
  const clashIn = (list, p) => list.find(o => o.from <= p.to && o.to >= p.from && (o.registerId === p.line.registerId || (o.workSiteId === String(p.work.id) && p.matchKey && o.matchKey === p.matchKey)));
  async function saveRequest(db, {site, action, changes, picked, profile, message, key}) {
    /* Security audit, 8 Dec 2026, finding 15: the one-a-minute check ran before this transaction, so two presses at the same
       moment both passed. One asker at a time here, and the check again. */
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr_dat_depute_ask:' + profile.actor]);
    await askedJustNow(db, site, action, profile.actor);
    const id = randomUUID(), otp = String(randomInt(100000, 1000000)), requestedBy = clean(profile.name, 80) || profile.actor;
    const expires = new Date(Date.now() + DEPUTE_OTP_MINUTES * 60_000), day = today();
    // One open request per employee: a new one replaces the old, whose OTP stops working.
    // A list (DEPUTE_BULK) replaces nothing and is not replaced: its OTP saves each line only if it can still be saved.
    if (changes.registerId) await db.query(`UPDATE hr_dat_edit_requests SET status='REPLACED',otp_hash=NULL WHERE site_id=$1 AND status='PENDING' AND action IN ('DEPUTE','DEPUTE_END') AND changes->>'registerId'=$2`,
      [site.id, changes.registerId]);
    await db.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,directors,otp_hash,expires_at,requested_by,requested_name,action)
      VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11)`, [id, site.id, day, day, JSON.stringify(changes), JSON.stringify(picked.map(d => d.username)), otpHash(id, otp),
      expires.toISOString(), profile.actor, requestedBy, action]);
    const parts = splitMessage(message({otp, requestedBy}));
    for (const [i, part] of parts.entries())
      await notify(db, parts.length > 1 ? `${key}:${id}:${i}` : `${key}:${id}`, picked.map(d => d.username), parts.length > 1 ? `${part}\n\n(part ${i + 1} of ${parts.length})` : part);
    return {id, expires: expires.toISOString(), sentTo: picked.map(d => d.username)};
  }
  /* A list carries its lines; the first line's person also fills code and name, so a tab opened before 17 Dec 2026 still shows it. */
  const pendingOf = r => {
    if (r.action !== 'DEPUTE_BULK') return r.changes;
    const lines = (r.changes?.lines || []).map(l => ({code: l.code, name: l.name, workSite: l.workSite, machineId: l.machineId, from: l.from, to: l.to}));
    const first = lines[0] || {code: '', name: '', workSite: '', machineId: '', from: '', to: ''};
    return {...first, name: lines.length > 1 ? `${first.name} and ${lines.length - 1} more` : first.name, reason: r.changes?.reason || '', lines};
  };
  const entryRow = r => ({id: r.id, code: r.employee_code, name: r.name, homeSite: r.home_site, workSite: r.work_site, machineId: r.machine_id,
    from: dayText(r.from_date), to: dayText(r.to_date), reason: r.reason || '', status: r.status, addedBy: r.added_by, addedAt: r.added_at,
    endedBy: r.ended_by || '', endedAt: r.ended_at || null, endReason: r.end_reason || '', registerId: r.register_id});

  return async function deputation(profile, route, method, input, params) {
    if (route === 'dat/deputation' && method === 'GET') {
      const site = await findSite(pool, params.get('site')), w = await who(pool, site, profile), pms = await pmsOf(pool, site);
      const entries = (await pool.query(`SELECT d.id::text AS id,d.register_id::text AS register_id,d.employee_code,d.name,d.machine_id,d.from_date,d.to_date,d.reason,d.status,
         d.added_by,d.added_at,d.ended_by,d.ended_at,d.end_reason,coalesce(h.name,'') AS home_site,coalesce(w.name,'') AS work_site
        FROM hr_dat_deputations d LEFT JOIN hr_records h ON h.id=d.home_site_id AND h.kind='sites' LEFT JOIN hr_records w ON w.id=d.work_site_id AND w.kind='sites'
        WHERE d.home_site_id=$1 OR d.work_site_id=$1 ORDER BY d.from_date DESC,d.added_at DESC LIMIT 300`, [site.id])).rows.map(entryRow);
      const open = (await pool.query(`SELECT id,action,changes,directors,requested_by,requested_name,expires_at FROM hr_dat_edit_requests
        WHERE site_id=$1 AND status='PENDING' AND action IN ('DEPUTE','DEPUTE_END','DEPUTE_BULK') AND expires_at>now() ORDER BY requested_at DESC`, [site.id])).rows;
      const machineSites = (await pool.query(`SELECT DISTINCT s.name FROM hr_dat_machines m JOIN hr_records s ON s.id=m.site_id AND s.kind='sites'
        WHERE s.status IN ('ACTIVE','APPROVED') ORDER BY s.name`)).rows.map(r => r.name).filter(n => n && n !== site.name);
      return {site: site.name, today: today(), entries, machineSites,
        approval: {canRequest: w.canRequest, officeHr: w.office, pms, directors: [], // directors: an HR Pulse tab opened before 14 Dec 2026 still reads it
         
          pending: open.map(r => ({id: r.id, kind: r.action === 'DEPUTE_END' ? 'end' : r.action === 'DEPUTE_BULK' ? 'bulk' : 'add', ...pendingOf(r), directors: r.directors,
            sentTo: r.directors, requestedBy: r.requested_name || r.requested_by, expires: new Date(r.expires_at).toISOString()}))}};
    }
    if (route === 'dat/deputation/employee' && method === 'GET') {
      const site = await findSite(pool, params.get('site'));
      return lineOf(pool, site, params.get('id'));
    }
    if (route === 'dat/deputation/check' && method === 'GET') {
      const home = await findSite(pool, params.get('site')), work = await workSiteOf(pool, home, params.get('workSite'));
      const machineId = machineIdOf(params.get('machineId')), from = params.get('from'), to = params.get('to');
      if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid From date and To date.');
      const found = await idCandidates(pool, work, machineId);
      return {workSite: work.name, machineId, lines: found.lines, punches: await punchesAt(pool, work, machineId, from, to)};
    }
    if (route === 'dat/deputation/otp' && method === 'POST') {
      const home = await findSite(pool, input?.site);
      await askerOnly(pool, home, profile);
      const picked = await approvers(pool, home, profile);
      const reason = reasonOf(input?.reason);
      const {line, work, machineId, matchKey, from, to, others} = await planOne(pool, home, input);
      await askedJustNow(pool, home, 'DEPUTE', profile.actor);
      const changes = {registerId: line.registerId, code: line.code, name: line.name, workSiteId: String(work.id), workSite: work.name, machineId, matchKey, from, to, reason,
        others: others.map(o => ({code: o.code, name: o.name}))};
      const out = await tx(async db => {
        const saved = await saveRequest(db, {site: home, action: 'DEPUTE', changes, picked, profile, key: 'dat-depute-otp',
          message: ({otp, requestedBy}) => deputeMessage({home: home.name, work: work.name, line, machineId, from, to, reason, others: changes.others, otp, requestedBy})});
        await audit(db, profile.actor, 'DAT_DEPUTATION_OTP_REQUEST', {site: home.name, id: saved.id, code: line.code, name: line.name, workSite: work.name, machineId, from, to, reason,
          others: changes.others, approvers: saved.sentTo});
        return saved;
      });
      return {...out, code: line.code, name: line.name, workSite: work.name, from, to, others: changes.others};
    }
    if (route === 'dat/deputation/end/otp' && method === 'POST') {
      const home = await findSite(pool, input?.site);
      await askerOnly(pool, home, profile);
      const picked = await approvers(pool, home, profile);
      const id = String(input?.id || ''), endDate = input?.endDate, reason = reasonOf(input?.reason);
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Choose the entry to end.');
      if (!validDay(endDate)) fail('Choose the last date he works at the other site.');
      const row = (await pool.query(`SELECT d.*,coalesce(w.name,'') AS work_site FROM hr_dat_deputations d LEFT JOIN hr_records w ON w.id=d.work_site_id AND w.kind='sites'
        WHERE d.id=$1 AND d.home_site_id=$2`, [id, home.id])).rows[0];
      if (!row || row.status !== 'ACTIVE') fail('This entry is not in force at this site.', 404);
      const from = dayText(row.from_date), to = dayText(row.to_date);
      if (endDate >= to) fail(`Choose a date before ${dmy(to)}: the entry already ends then.`);
      if (endDate < dayAfter(from, -1)) fail(`Choose ${dmy(dayAfter(from, -1))} or later.`);
      await askedJustNow(pool, home, 'DEPUTE_END', profile.actor);
      const changes = {id, registerId: String(row.register_id), code: row.employee_code, name: row.name, workSite: row.work_site, machineId: row.machine_id, from, to, endDate, reason};
      const out = await tx(async db => {
        const saved = await saveRequest(db, {site: home, action: 'DEPUTE_END', changes, picked, profile, key: 'dat-depute-end-otp',
          message: ({otp, requestedBy}) => deputeMessage({kind: 'end', home: home.name, work: row.work_site, line: {code: row.employee_code, name: row.name}, machineId: row.machine_id,
            from, to, endDate, reason, otp, requestedBy})});
        await audit(db, profile.actor, 'DAT_DEPUTATION_END_OTP_REQUEST', {site: home.name, id: saved.id, entry: id, code: row.employee_code, name: row.name, endDate, reason, approvers: saved.sentTo});
        return saved;
      });
      return {...out, code: row.employee_code, name: row.name, endDate};
    }
    if (route === 'dat/deputation/bulk/otp' && method === 'POST') {
      const home = await findSite(pool, input?.site);
      await askerOnly(pool, home, profile);
      const items = Array.isArray(input?.lines) ? input.lines : [];
      if (!items.length) fail('Tick the duties to count at the own site first.');
      if (items.length > DEPUTE_BULK_MAX) fail(`Tick up to ${DEPUTE_BULK_MAX} entries for one OTP.`);
      const reason = reasonOf(input?.reason), picked = await approvers(pool, home, profile);
      const lines = [], refused = [];
      for (const item of items) {
        const who = {code: clean(item?.employeeId, 30), name: clean(item?.name, 80), workSite: clean(item?.workSite, 80), from: String(item?.from || ''), to: String(item?.to || '')};
        try {
          const p = await planOne(pool, home, item), twin = clashIn(lines, p);
          if (twin) fail(twin.registerId === p.line.registerId ? `${p.line.code} is twice in this list on overlapping dates.` : `Machine ID ${p.machineId} at ${p.work.name} is also given to ${twin.code} in this list.`, 409);
          lines.push({registerId: p.line.registerId, code: p.line.code, name: p.line.name, workSiteId: String(p.work.id), workSite: p.work.name, machineId: p.machineId,
            matchKey: p.matchKey, from: p.from, to: p.to, others: p.others.map(o => ({code: o.code, name: o.name}))});
        } catch (error) {
          if (!error?.status) throw error;
          refused.push({...who, reason: error.message});
        }
      }
      if (!lines.length) return {id: '', sentTo: [], lines, refused};
      await askedJustNow(pool, home, 'DEPUTE_BULK', profile.actor);
      const changes = {bulk: true, reason, registerIds: lines.map(l => l.registerId), lines};
      const out = await tx(async db => {
        const saved = await saveRequest(db, {site: home, action: 'DEPUTE_BULK', changes, picked, profile, key: 'dat-depute-bulk-otp',
          message: ({otp, requestedBy}) => deputeBulkMessage({home: home.name, lines, reason, otp, requestedBy})});
        await audit(db, profile.actor, 'DAT_DEPUTATION_OTP_REQUEST', {site: home.name, id: saved.id, bulk: true, reason, approvers: saved.sentTo,
          lines: lines.map(l => ({code: l.code, name: l.name, workSite: l.workSite, machineId: l.machineId, from: l.from, to: l.to, others: l.others})), refused});
        return saved;
      });
      return {...out, lines: lines.map(({registerId, workSiteId, matchKey, ...l}) => l), refused};
    }
    if (route === 'dat/deputation/verify' && method === 'POST') {
      const id = String(input?.id || ''), otp = String(input?.otp || '').replace(/\D/g, '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const home = await findSite(pool, input?.site);
      await askerOnly(pool, home, profile);
      const out = await tx(async db => {
        await holdAll(db);
        const req = (await db.query('SELECT * FROM hr_dat_edit_requests WHERE id=$1 FOR UPDATE', [id])).rows[0];
        if (!req || String(req.site_id) !== String(home.id) || !['DEPUTE', 'DEPUTE_END', 'DEPUTE_BULK'].includes(req.action)) fail('Request the OTP first.', 404);
        if (req.status === 'APPROVED') fail('This OTP was already used.', 409);
        if (req.status === 'CANCELLED') fail('This request was cancelled. Request a new OTP.', 409);
        if (req.status === 'REPLACED') fail('A newer OTP was requested for this employee. Use the newest OTP.', 409);
        if (new Date(req.expires_at) < new Date()) fail('OTP expired. Request a new OTP.', 410);
        if (req.attempts >= DEPUTE_OTP_TRIES) fail('Too many wrong attempts. Request a new OTP.', 429);
        if (otp.length !== 6 || otpHash(id, otp) !== req.otp_hash) {
          const left = DEPUTE_OTP_TRIES - req.attempts - 1;
          await db.query('UPDATE hr_dat_edit_requests SET attempts=attempts+1 WHERE id=$1', [id]);
          return {wrong: left};
        }
        // The column is named directors; since 14 Dec 2026 it holds the PMs the OTP went to.
        const c = req.changes, by = `${profile.actor} (PM's OTP)`;
        let result;
        if (req.action === 'DEPUTE_BULK') {
          // Each line checked again and saved on its own savepoint: one that can no longer be saved is named, the rest go in.
          const saved = [], refused = [];
          for (const l of c.lines || []) {
            await db.query('SAVEPOINT depute_bulk_line');
            try {
              const line = await lineOf(db, home, l.code);
              if (line.registerId !== l.registerId) fail(`The Employee Master line of ${l.code} ${l.name} changed after the OTP was requested.`, 409);
              await overlaps(db, {registerId: l.registerId, workSiteId: l.workSiteId, matchKey: l.matchKey, from: l.from, to: l.to});
              const entry = randomUUID();
              await db.query(`INSERT INTO hr_dat_deputations(id,register_id,employee_code,name,home_site_id,work_site_id,machine_id,match_key,from_date,to_date,reason,request_id,added_by)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$11,$12,$13)`, [entry, l.registerId, line.code, line.name, home.id, l.workSiteId, l.machineId, l.matchKey, l.from, l.to, c.reason, id, by]);
              await audit(db, profile.actor, 'DAT_DEPUTATION_ADDED', {site: home.name, entry, request: id, bulk: true, code: line.code, name: line.name, workSite: l.workSite, machineId: l.machineId,
                from: l.from, to: l.to, reason: c.reason, approvers: req.directors});
              await db.query('RELEASE SAVEPOINT depute_bulk_line');
              saved.push({id: entry, code: line.code, name: line.name, workSite: l.workSite, machineId: l.machineId, from: l.from, to: l.to});
            } catch (error) {
              await db.query('ROLLBACK TO SAVEPOINT depute_bulk_line');
              if (!error?.status) throw error;
              refused.push({code: l.code, name: l.name, workSite: l.workSite, from: l.from, to: l.to, reason: error.message});
            }
          }
          result = {kind: 'bulk', saved, refused};
        } else if (req.action === 'DEPUTE') {
          // Checked again: the line, the work site and the dates may have changed since the OTP was asked.
          const line = await lineOf(db, home, c.code);
          if (line.registerId !== c.registerId) fail(`The Employee Master line of ${c.code} ${c.name} changed after the OTP was requested. Request a new OTP.`, 409);
          await overlaps(db, {registerId: c.registerId, workSiteId: c.workSiteId, matchKey: c.matchKey, from: c.from, to: c.to});
          const entry = randomUUID();
          await db.query(`INSERT INTO hr_dat_deputations(id,register_id,employee_code,name,home_site_id,work_site_id,machine_id,match_key,from_date,to_date,reason,request_id,added_by)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$11,$12,$13)`, [entry, c.registerId, line.code, line.name, home.id, c.workSiteId, c.machineId, c.matchKey, c.from, c.to, c.reason, id, by]);
          await audit(db, profile.actor, 'DAT_DEPUTATION_ADDED', {site: home.name, entry, request: id, code: line.code, name: line.name, workSite: c.workSite, machineId: c.machineId,
            from: c.from, to: c.to, reason: c.reason, approvers: req.directors});
          result = {kind: 'add', id: entry, code: line.code, name: line.name, workSite: c.workSite, machineId: c.machineId, from: c.from, to: c.to};
        } else {
          const row = (await db.query('SELECT id,status,to_char(from_date,\'YYYY-MM-DD\') AS from_date,to_char(to_date,\'YYYY-MM-DD\') AS to_date FROM hr_dat_deputations WHERE id=$1 AND home_site_id=$2 FOR UPDATE', [c.id, home.id])).rows[0];
          if (!row || row.status !== 'ACTIVE' || row.to_date !== c.to || row.from_date !== c.from) fail('This entry changed after the OTP was requested. Request a new OTP.', 409);
          const cancelled = c.endDate < row.from_date;
          await db.query(`UPDATE hr_dat_deputations SET ${cancelled ? "status='CANCELLED'" : 'to_date=$2::date'},ended_by=$3,ended_at=now(),end_reason=$4 WHERE id=$1`,
            [c.id, cancelled ? null : c.endDate, by, c.reason]);
          await audit(db, profile.actor, 'DAT_DEPUTATION_ENDED', {site: home.name, entry: c.id, request: id, code: c.code, name: c.name, workSite: c.workSite,
            from: c.from, before: c.to, after: cancelled ? 'cancelled' : c.endDate, reason: c.reason, approvers: req.directors});
          result = {kind: 'end', id: c.id, code: c.code, name: c.name, workSite: c.workSite, endDate: c.endDate, cancelled};
        }
        await db.query(`UPDATE hr_dat_edit_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [id, profile.actor]);
        return result;
      });
      if (out.wrong !== undefined) fail(`Wrong OTP (${out.wrong} attempt${out.wrong === 1 ? '' : 's'} left).`, 400);
      return out;
    }
    if (route === 'dat/deputation/cancel' && method === 'POST') {
      const id = String(input?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const home = await findSite(pool, input?.site);
      await askerOnly(pool, home, profile);
      const gone = (await pool.query(`UPDATE hr_dat_edit_requests SET status='CANCELLED',otp_hash=NULL WHERE id=$1 AND site_id=$2 AND status='PENDING' AND action IN ('DEPUTE','DEPUTE_END','DEPUTE_BULK') RETURNING action`,
        [id, home.id])).rows[0];
      if (!gone) fail('This request is no longer waiting: it was used, replaced or cancelled already.', 409);
      await audit(pool, profile.actor, 'CANCEL_OTP_REQUEST', {site: home.name, id, action: gone.action});
      return {cancelled: true};
    }
    fail('Not found', 404);
  };
}

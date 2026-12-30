/* A rejected candidate waits 3 months, then is taken again only with the Directors' or Regional HR's OTP (owner, 30 Dec 2026; the rule
   and its reads are in candidate-block-rules.mjs). This file is the Directors' OTP, the list and the route.

     GET  candidate-block                                   → Employee Management › Rejected candidates (the login's sites)
     POST candidate-block {action:'check',aadhaar}          → where this Aadhaar stands (nothing is written)
     POST candidate-block {action:'request',aadhaar,site|siteId,formKind,reason} → the Directors' OTP is sent (CMLLHRBOT)
     POST candidate-block {action:'verify',id,otp}          → right OTP: one form is opened for the person
     POST candidate-block {action:'cancel',id}              → the OTP stops working
     POST candidate-block {action:'mark',id}                → a Director or Regional HR marks a joining form rejected
                                                              before the rule "Candidate rejected" (point 10)

   Who asks (point 6): the Site HR filling the form (a login that may write employees), with a written reason, only
   once the 3 months are over. The OTP goes to the three Directors on CMLLHRBOT; any one tells it; only whoever asked
   enters it. Six digits, 1 hour, five wrong tries (a wrong try stays counted), one request a minute for a login,
   single use, kept only as a hash. The OTP opens the form and approves nothing: the form then goes through every
   approval step. What another site's login sees of a rejection: name, last 4 of the Aadhaar, date, site, which form,
   which step, the reason. The full Aadhaar is never sent to the browser or kept in the audit. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {grantedMenus, selfOnly, canWrite} from './modules.mjs';
import {assignedSites} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {SITE_STAFF_DIRECTORS, SITE_STAFF_REGIONAL_HR, siteStaffRegionalHr} from './site-staff-routing.mjs';
import {approvalSteps} from './joining-hierarchy.mjs';
import {queueTelegram, mainBotConnected, closeTelegramMessages} from './telegram.mjs';
import {BLOCK_MONTHS, CLEARANCE_DAYS, aadhaarDigits, maskedAadhaar, indiaDay, addMonths, dayText, siteKey, loadCandidateHistory, candidateStateOf,
  noteCandidateRejection} from './candidate-block-rules.mjs';

/* 1 hour (owner, 30 Dec 2026: "it should be valid for 1 hour"; 15 minutes in the first release). Only this OTP. */
export const CANDIDATE_OTP_MINUTES = 60, CANDIDATE_OTP_TRIES = 5, CANDIDATE_OTP_RESEND_SECONDS = 60;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = value => String(value ?? '').trim().toLowerCase();
const text = value => String(value ?? '').trim();
const otpHash = (id, otp) => createHash('sha256').update('candidate-block:' + id + ':' + otp).digest('hex');
const istTime = at => new Date(at).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'});
const FORM_KIND = {trial: 'Vehicle trial form', joining: 'Joining form', rejoining: 'Rejoining form'};
const JOIN_AADHAAR = "regexp_replace(COALESCE(e.data->'officeData'->>'Aadhaar No. *',e.data->'officeData'->>'Aadhaar No.',''),'[^0-9]','','g')";

/** Why the person is taken again: 5 to 300 letters. */
export function cleanAgainReason(value) {
  const reason = text(value).replace(/\s+/g, ' ');
  if (reason.replace(/[^A-Za-z]/g, '').length < 5) fail('Write why this person is being taken again (5 letters at least).');
  if (reason.length > 300) fail('The reason is too long (300 letters at most).');
  return reason;
}

/** The Directors' message. The OTP line and the line under it are taken out once the OTP is used, cancelled or replaced. */
export function candidateOtpMessage({role = 'Directors', name, aadhaar, formKind, site, last, times, until, requestedBy, at, reason, otp, minutes = CANDIDATE_OTP_MINUTES}) {
  return [`🔐 OTP: take a rejected candidate again${role === 'Regional HR' ? ' (Regional HR, the 3 months are over)' : ''}`, '',
    `Candidate: ${name}`, `Aadhaar: ${maskedAadhaar(aadhaar)}`, `For: ${FORM_KIND[formKind] || 'Trial or joining form'}`, `Site: ${site || '–'}`, '',
    'Earlier rejection', `${dayText(indiaDay(last.at))} · ${last.site || '–'} · ${last.what}`, `Rejected by: ${last.step}${last.by ? ' (' + last.by + ')' : ''}`, `Reason: ${last.reason || '–'}`,
    `Rejected before: ${times} time${times === 1 ? '' : 's'} · ${indiaDay(at) < until ? '⚠️ still inside the 3 months, which end on' : '3 months over on'} ${dayText(until)}`, '',
    `Asked by: ${requestedBy}, ${istTime(at)}`, `Why again: ${reason}`, '',
    `OTP: ${otp}`,
    `Valid for ${minutes >= 60 && minutes % 60 === 0 ? (minutes === 60 ? '1 hour' : minutes / 60 + ' hours') : minutes + ' minutes'}. Tell it to ${requestedBy} only if you agree; if you do not agree, do nothing. The OTP only opens the form: the candidate still goes through every approval step.`].join('\n');
}

/** deps: now(), notify(db,key,usernames,message), connected(db,usernames) → Set of those on the bot, close(pool,{like,note}). */
export function createCandidateBlock(pool, {now = () => Date.now(),
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt'),
  connected = (db, usernames) => mainBotConnected(db, usernames),
  close = (db, options) => closeTelegramMessages(db, options)} = {}) {
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => text(profile.name || profile.actor).slice(0, 80);
  const directors = SITE_STAFF_DIRECTORS.map(person => person.username);
  const mayRead = profile => !selfOnly(profile) && ['Employee Master', 'Employee Onboarding', 'Approval Management'].some(menu => grantedMenus(profile).has(menu));
  const mayMark = profile => [...directors, ...SITE_STAFF_REGIONAL_HR.map(person => person.username)].includes(actorOf(profile));
  const access = profile => { if (!mayRead(profile)) fail('Employee Master permission required', 403); };
  const audit = (db, actor, action, id, detail) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, 'candidateBlock', id, detail]);
  const later = (like, note) => { Promise.resolve().then(() => close(pool, {like, note})).catch(error => console.error('Candidate OTP message not closed', error instanceof Error ? error.message : error)); };
  async function tx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }

  const eventView = last => ({name: last.name, at: last.at, day: dayText(indiaDay(last.at)), site: last.site, form: last.what, code: last.code, step: last.step, reason: last.reason});
  const requestView = row => ({id: row.id, expires: new Date(row.expires_at).toISOString(), triesLeft: Math.max(0, CANDIDATE_OTP_TRIES - row.wrong), reason: row.reason, site: row.site_name,
    sentTo: (row.sent_to || []).map(person => person.name), from: roleOf(row)});
  const clearanceView = row => ({openedAt: new Date(row.opened_at).toISOString(), openedDay: dayText(indiaDay(row.opened_at)), validTill: dayText(indiaDay(row.valid_till)), site: row.site_name, usedForm: row.used_form || '', from: roleOf(row)});

  async function standing(db, digits) {
    const person = (await loadCandidateHistory(db, digits)).get(digits) || {events: [], lifts: []};
    const clearances = person.events.length ? (await db.query(`SELECT * FROM hr_candidate_clearances WHERE aadhaar=$1 AND status IN ('OPEN','PENDING') ORDER BY requested_at DESC`, [digits])).rows : [];
    return {person, clearances, state: candidateStateOf(person, clearances, now())};
  }

  /** Where the Aadhaar stands, for the Aadhaar check of a form. */
  async function check(profile, input) {
    const digits = aadhaarDigits(input?.aadhaar);
    if (!digits) fail('Enter the 12-digit Aadhaar number.');
    const {state, clearances} = await standing(pool, digits);
    if (state.state === 'free') return {state: 'free', times: state.times || 0};
    const mine = ['otp', 'blocked'].includes(state.state) ? clearances.find(row => row.status === 'PENDING' && norm(row.requested_by) === actorOf(profile) && new Date(row.expires_at).getTime() > now()) : null;
    return {state: state.state, times: state.times, aadhaar: maskedAadhaar(digits), until: state.until, untilText: dayText(state.until), daysLeft: state.daysLeft || 0, last: eventView(state.last),
      canAsk: canWrite(profile, 'employees'), otpFrom: state.state === 'blocked' ? 'Directors' : state.state === 'otp' ? 'Regional HR' : '', ...(mine ? {request: requestView(mine)} : {}), ...(state.clearance ? {clearance: clearanceView(state.clearance)} : {})};
  }

  async function siteOf(db, input) {
    const id = text(input?.siteId), name = text(input?.site).slice(0, 80);
    const row = UUID.test(id) ? (await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND id=$1", [id])).rows[0]
      : name ? (await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND (lower(code)=lower($1) OR lower(name)=lower($1)) ORDER BY status='ACTIVE' DESC LIMIT 1", [name])).rows[0] : null;
    const shown = row ? siteDisplayName(row.name, row.code) : siteDisplayName(name);
    return {key: row ? siteKey(row.name, row.code) : siteKey(name), name: shown || name, code: row?.code || ''};
  }

  /** Who gets the OTP (owner, 30 Dec 2026: "if the … joining form has been start filling after 3 months of his rejection,
      that OTP should be going to RHR, not director"). Inside the 3 months: the three Directors. After them: the Regional
      HR of the site's region (NCL Vinod Pinjarkar, WCL Virat Singh; a site of no region, both), never the login that
      asks; when that leaves nobody (the Regional HR fills the form himself), the Directors. */
  function approversFor(state, siteCode, actor) {
    if (state.state === 'otp') {
      const one = siteStaffRegionalHr(siteCode), people = (one ? [one] : SITE_STAFF_REGIONAL_HR).filter(person => person.username !== actor).map(person => ({name: person.name, username: person.username}));
      if (people.length) return {role: 'Regional HR', people};
    }
    return {role: 'Directors', people: SITE_STAFF_DIRECTORS.map(person => ({name: person.name, username: person.username}))};
  }
  const roleOf = row => text(row?.rejection?.otpFrom) || 'Directors';

  /** The OTP for one rejected candidate: the Directors' inside the 3 months, the Regional HR's after them. */
  async function request(profile, input) {
    if (!canWrite(profile, 'employees')) fail('Only the Site HR who fills the form can ask for the OTP.', 403);
    const digits = aadhaarDigits(input?.aadhaar), actor = actorOf(profile);
    if (!digits) fail('Enter the 12-digit Aadhaar number.');
    const reason = cleanAgainReason(input?.reason), formKind = Object.hasOwn(FORM_KIND, text(input?.formKind)) ? text(input.formKind) : '';
    const out = await tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['candidate-block-otp:' + actor]);
      const recent = (await db.query('SELECT requested_at FROM hr_candidate_clearances WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (recent && now() - new Date(recent.requested_at).getTime() < CANDIDATE_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute and ask again.', 429);
      const {state} = await standing(db, digits);
      if (state.state === 'free') fail('No rejection is on record for this Aadhaar: no OTP is needed.', 409);
      if (state.state === 'open') fail(`An OTP already opened a form for this candidate on ${dayText(indiaDay(state.clearance.opened_at))}.`, 409);
      const site = await siteOf(db, input), last = state.last, name = text(input?.name).slice(0, 120) || last.name;
      const {role, people} = approversFor(state, site.code, actor), usernames = people.map(person => person.username);
      const onBot = await connected(db, usernames), notOnBot = people.filter(person => !onBot.has(person.username)).map(person => person.name);
      if (notOnBot.length === people.length) fail(`${role === 'Directors' ? 'None of the Directors is' : people.map(person => person.name).join(' and ') + ' (Regional HR) ' + (people.length > 1 ? 'are' : 'is') + ' not'} connected to CMLLHRBOT on Telegram, so the OTP cannot reach anybody. Nothing was sent.`, 409);
      // One OTP waits for a person: asking again stops the earlier one.
      const replaced = (await db.query(`UPDATE hr_candidate_clearances SET status='REPLACED',otp_hash=NULL WHERE aadhaar=$1 AND status='PENDING' RETURNING id`, [digits])).rows.map(row => row.id);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), at = new Date(now()), expires = new Date(now() + CANDIDATE_OTP_MINUTES * 60_000);
      await db.query(`INSERT INTO hr_candidate_clearances(id,aadhaar,candidate_name,site_key,site_name,form_kind,reason,rejection,otp_hash,sent_to,expires_at,requested_by,requested_name,requested_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, digits, name, site.key, site.name, formKind, reason, JSON.stringify({...eventView(last), times: state.times, until: state.until, otpFrom: role}),
        otpHash(id, otp), JSON.stringify(people), expires, actor, nameOf(profile), at]);
      await notify(db, `candidate-otp:${id}`, usernames, candidateOtpMessage({role, name, aadhaar: digits, formKind, site: site.name, last, times: state.times, until: state.until, requestedBy: nameOf(profile), at, reason, otp}));
      await audit(db, profile.actor, 'CANDIDATE_OTP_REQUEST', id, {aadhaar: maskedAadhaar(digits), name, site: site.name, formKind, reason, otpFrom: role, sentTo: usernames, notOnBot,
        rejection: {on: last.at, form: last.what, code: last.code, site: last.site, step: last.step, reason: last.reason}, times: state.times});
      return {replaced, request: {...requestView({id, expires_at: expires, wrong: 0, reason, site_name: site.name, sent_to: people, rejection: {otpFrom: role}}), notOnBot}};
    });
    for (const id of out.replaced) later(`candidate-otp:${id}%`, `♻️ This OTP no longer works: a new OTP was asked on ${istTime(now())}.`);
    return {request: out.request};
  }

  /** The request, only for whoever asked. */
  async function requestOf(db, profile, id) {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known.', 404);
    const row = (await db.query('SELECT * FROM hr_candidate_clearances WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) fail('This OTP request is not known.', 404);
    if (actorOf(profile) !== norm(row.requested_by)) fail('Only ' + (row.requested_name || row.requested_by) + ', who asked for this OTP, can enter or cancel it.', 403);
    return row;
  }

  async function verify(profile, input) {
    const otp = text(input?.otp);
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP a Director told you.');
    // A wrong try must stay counted, so it is saved before the refusal is thrown.
    const out = await tx(async db => {
      const row = await requestOf(db, profile, input?.id);
      if (row.status !== 'PENDING') return {refuse: [row.status === 'OPEN' ? 'This OTP was already used.' : 'This OTP request is closed. Ask for a new OTP.', 409]};
      if (new Date(row.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Ask for a new OTP.', 410]};
      if (otpHash(row.id, otp) !== row.otp_hash) {
        const wrong = row.wrong + 1, closed = wrong >= CANDIDATE_OTP_TRIES;
        await db.query(`UPDATE hr_candidate_clearances SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [row.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Ask for a new OTP.' : `Wrong OTP. ${CANDIDATE_OTP_TRIES - wrong} attempt${CANDIDATE_OTP_TRIES - wrong === 1 ? '' : 's'} left.`, closed ? 423 : 400], closedId: closed ? row.id : ''};
      }
      // Rejected again, or opened by another request, while the OTP waited: nothing is opened.
      const {state} = await standing(db, row.aadhaar);
      const again = state.last && state.last.at > new Date(row.requested_at).toISOString();
      if (!['otp', 'blocked'].includes(state.state) || again) {
        await db.query(`UPDATE hr_candidate_clearances SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [row.id]);
        return {refuse: [again ? 'This candidate was rejected again after this OTP was asked. Ask for a new OTP.' : 'This candidate no longer needs this OTP. Check the Aadhaar again.', 409], closedId: row.id};
      }
      const opened = new Date(now()), till = new Date(now() + CLEARANCE_DAYS * 86_400_000);
      await db.query(`UPDATE hr_candidate_clearances SET status='OPEN',otp_hash=NULL,opened_by=$2,opened_at=$3,valid_till=$4 WHERE id=$1`, [row.id, actorOf(profile), opened, till]);
      await audit(db, profile.actor, 'CANDIDATE_OTP_ACCEPTED', row.id, {aadhaar: maskedAadhaar(row.aadhaar), name: row.candidate_name, site: row.site_name, formKind: row.form_kind, reason: row.reason,
        requestedBy: row.requested_by, otpFrom: roleOf(row), otpSentTo: (row.sent_to || []).map(person => person.username), validTill: till.toISOString()});
      // Everybody the OTP went to is told what it did, so an OTP given by one is known to all.
      await db.query('SAVEPOINT candidate_told');
      try {
        await notify(db, `candidate-otp-done:${row.id}`, (row.sent_to || []).map(person => person.username).filter(Boolean), `🔓 Opened with ${roleOf(row) === 'Regional HR' ? 'the Regional HR\'s' : 'a Director\'s'} OTP (asked and entered by ${row.requested_name || row.requested_by}): one form for ${row.candidate_name} (${maskedAadhaar(row.aadhaar)}) at ${row.site_name || '–'}, to be started by ${dayText(indiaDay(till))}. It goes through every approval step.`);
        await db.query('RELEASE SAVEPOINT candidate_told');
      } catch { await db.query('ROLLBACK TO SAVEPOINT candidate_told'); }
      return {opened: {...clearanceView({opened_at: opened, valid_till: till, site_name: row.site_name, used_form: '', rejection: row.rejection}), name: row.candidate_name}, id: row.id, by: nameOf(profile)};
    });
    if (out.closedId) later(`candidate-otp:${out.closedId}`, '🔒 This OTP is closed. Nothing was opened.');
    if (out.refuse) fail(...out.refuse);
    later(`candidate-otp:${out.id}`, `✅ OTP used by ${out.by} on ${istTime(now())}. One form is open for this candidate.`);
    return {opened: out.opened};
  }

  async function cancel(profile, input) {
    const out = await tx(async db => {
      const row = await requestOf(db, profile, input?.id);
      if (row.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_candidate_clearances SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [row.id]);
      await audit(db, profile.actor, 'CANDIDATE_OTP_CANCELLED', row.id, {aadhaar: maskedAadhaar(row.aadhaar), name: row.candidate_name});
      return {cancelled: true, id: row.id, by: nameOf(profile)};
    });
    if (out.cancelled) later(`candidate-otp:${out.id}`, `🚫 Cancelled by ${out.by} on ${istTime(now())}. This OTP no longer works.`);
    return {cancelled: out.cancelled};
  }

  /** The site keys of the login, or null for every site. */
  async function allowedKeys(db, profile) {
    const scope = assignedSites(profile);
    if (scope === null) return null;
    const rows = (await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND (lower(code)=ANY($1) OR lower(name)=ANY($1) OR id::text=ANY($1))", [scope])).rows;
    return new Set([...scope.map(value => siteKey(value)), ...rows.map(row => siteKey(row.name, row.code))]);
  }

  /** Employee Management › Rejected candidates: one line a person, the latest rejection, and where it stands. */
  async function candidateBlock(profile) {
    access(profile);
    const allowed = await allowedKeys(pool, profile), history = await loadCandidateHistory(pool), rows = [];
    const clearances = new Map();
    for (const row of (await pool.query(`SELECT * FROM hr_candidate_clearances WHERE status='OPEN' ORDER BY opened_at DESC`)).rows) clearances.set(row.aadhaar, [...(clearances.get(row.aadhaar) || []), row]);
    for (const [aadhaar, person] of history) {
      if (!person.events.length) continue;
      const state = candidateStateOf(person, clearances.get(aadhaar) || [], now()), last = state.last;
      if (allowed && !allowed.has(last.siteKey)) continue;
      rows.push({key: last.kind + ':' + last.id + ':' + last.at, name: last.name, aadhaar: maskedAadhaar(aadhaar).replace('XXXX XXXX', 'XXXX'), site: last.site, form: last.what, code: last.code,
        at: last.at, step: last.step, by: last.by, reason: last.reason, times: state.times, until: state.until, untilText: dayText(state.until),
        status: state.state === 'free' ? 'taken' : state.state, daysLeft: state.daysLeft || 0,
        ...(state.clearance ? {openedDay: dayText(indiaDay(state.clearance.opened_at)), usedForm: state.clearance.used_form || ''} : {})});
    }
    // Joining forms rejected with nobody choosing "Reject the candidate": not blocked; a Director or Regional HR may mark one.
    const sentBack = (await pool.query(`SELECT e.id::text AS id,e.code,e.name,e.updated_at,right(${JOIN_AADHAAR},4) AS last4,COALESCE(s.name,'') AS site_name,COALESCE(s.code,'') AS site_code
      FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
      WHERE e.kind='employees' AND e.status='REJECTED' AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(e.data->'candidateRejections')='array' THEN e.data->'candidateRejections' END),0)=0
      ORDER BY e.updated_at DESC LIMIT 2000`)).rows;
    // The rejected approval of each, in one read (the approvals have no index by form).
    if (sentBack.length) {
      const last = new Map();
      for (const row of (await pool.query(`SELECT record_id::text AS id,history,approval_steps,approvers FROM hr_approvals WHERE state='REJECTED' AND record_id=ANY($1::uuid[]) ORDER BY updated_at DESC`, [sentBack.map(row => row.id)])).rows)
        if (!last.has(row.id)) last.set(row.id, row);
      for (const row of sentBack) Object.assign(row, last.get(row.id) || {});
    }
    for (const row of sentBack) {
      if (allowed && !allowed.has(siteKey(row.site_name, row.site_code))) continue;
      const entry = lastRejection(row);
      rows.push({key: 'form:' + row.id, id: row.id, name: text(row.name), aadhaar: row.last4 ? 'XXXX ' + row.last4 : '', site: siteDisplayName(row.site_name, row.site_code) || row.site_name, form: 'Joining form', code: row.code,
        at: entry.at || new Date(row.updated_at).toISOString(), step: entry.step, by: entry.by, reason: entry.reason, times: 0, until: '', untilText: '', daysLeft: 0,
        status: 'notblocked', note: entry.kind === 'correction' ? 'Sent back for correction' : 'Rejected before the rule of 30 Dec 2026'});
    }
    rows.sort((a, b) => b.at.localeCompare(a.at));
    return {rows, canMark: mayMark(profile), months: BLOCK_MONTHS, days: CLEARANCE_DAYS};
  }

  /** The last REJECTED entry of a joining form's approval: when, at which step, by whom, why. */
  function lastRejection(row) {
    const entry = [...(Array.isArray(row.history) ? row.history : [])].reverse().find(item => item?.decision === 'REJECTED') || {};
    let step = '';
    try { step = row.approvers ? text(approvalSteps(row)[Number(entry.stage) - 1]?.label).replace(/ — .*/, '') : ''; } catch { step = ''; }
    return {at: Number.isFinite(Date.parse(entry.at)) ? new Date(entry.at).toISOString() : '', step: step || (entry.stage ? 'Step ' + entry.stage : 'Approver'), by: text(entry.actor), reason: text(entry.comments), kind: text(entry.kind)};
  }

  /** Point 10: a joining form rejected before the rule (or sent back) is marked "Candidate rejected" by a Director or Regional HR. */
  async function mark(profile, input) {
    if (!mayMark(profile)) fail('Only a Director or the Regional HR can mark a rejected joining form "Candidate rejected".', 403);
    if (!UUID.test(text(input?.id))) fail('This joining form is not known.', 404);
    return tx(async db => {
      const record = (await db.query(`SELECT e.id::text AS id,e.code,e.name,e.status,e.updated_at,e.data->'candidateRejections' AS rejections,${JOIN_AADHAAR} AS aadhaar FROM hr_records e WHERE e.id=$1 AND e.kind='employees' FOR UPDATE OF e`, [input.id])).rows[0];
      if (!record) fail('This joining form is not known.', 404);
      if (record.status !== 'REJECTED') fail('Only a rejected joining form can be marked. This one has been sent again or approved.', 409);
      if (Array.isArray(record.rejections) && record.rejections.length) fail('This joining form is already marked "Candidate rejected".', 409);
      if (!aadhaarDigits(record.aadhaar)) fail('This joining form holds no 12-digit Aadhaar number, so the person cannot be blocked by it.', 409);
      const approval = (await db.query(`SELECT * FROM hr_approvals WHERE record_id=$1 AND state='REJECTED' ORDER BY updated_at DESC LIMIT 1`, [record.id])).rows[0];
      const entry = lastRejection(approval || {}), at = entry.at || new Date(record.updated_at).toISOString();
      const saved = await noteCandidateRejection(db, record.id, {at, by: entry.by, step: entry.step, reason: entry.reason, markedBy: profile.actor, markedAt: new Date(now()).toISOString()});
      await audit(db, profile.actor, 'CANDIDATE_REJECTION_MARKED', record.id, {code: record.code, name: record.name, aadhaar: maskedAadhaar(record.aadhaar), rejectedOn: at, step: entry.step, by: entry.by, until: saved.until});
      return {marked: true, until: saved.until, untilText: dayText(saved.until)};
    });
  }

  async function candidateBlockAction(profile, input) {
    access(profile);
    const action = text(input?.action);
    if (action === 'check') return check(profile, input);
    if (action === 'request') return request(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    if (action === 'mark') return mark(profile, input);
    return fail('This action is not known.');
  }
  return {candidateBlock, candidateBlockAction};
}

export {addMonths};

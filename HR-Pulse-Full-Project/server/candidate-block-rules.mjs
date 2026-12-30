/* A rejected candidate waits 3 months, then is taken again only with the Directors' or Regional HR's OTP (owner, 30 Dec 2026, with
   Employee Verify full of REJECTED joining forms: "any employee … whose trial has been rejected or his joining has been
   rejected due to some reason … should not be allowed to join till 3 months. After 3 months he will be eligible to get
   joined, but with the director OTP"; shown docs/Rejected-Candidate-3-Month-Preview.html with twelve points and a
   suggested answer each, he said "Yes, build it. Build all twelve points as suggested in the preview").

   This file is the rule and its reads, with no Telegram in it, so the trial routes (telegram.mjs) and the joining routes
   (service.mjs) can both ask it. The OTP, the list and the route are in candidate-block.mjs.

   The person is the Aadhaar number (point 1). What counts as a rejection (points 2, 3, 8, 10), read from the forms
   themselves, never copied:
     • a vehicle trial form REJECTED at any step (PM, Office HR, Regional HR, Director), unless the approver chose
       "Send back for correction" (lastDecision.kind 'correction'); a trial rejected before the rule has no kind and counts;
     • a vehicle trial marked FAIL by the Driver Trainer;
     • a joining form on which an approver chose "Reject the candidate", or that a Director or Regional HR marked so
       later (data.candidateRejections). A joining form rejected with no such entry was sent back for correction.
   The 3 months are calendar months from the India day of the latest rejection (point 4). Inside them and after them
   (owner, 30 Dec 2026, the same evening: "if the employee comes before 3 months also, he should be eligible to join",
   and of three ways he chose "With Directors' OTP"; this replaced point 5, "nobody opens it before that day") a form
   is saved only under a clearance the Directors' OTP opened: one form, at the site
   it was asked for, started within 30 days (point 7). A rejection after it starts a fresh 3 months (point 9).
   The block ends by itself once the Directors cleared a trial of the person, or a joining form of the person was
   approved, after the latest rejection: the joining form that follows a cleared trial needs no second OTP. */
import {siteDisplayName} from './site-names.mjs';

export const BLOCK_MONTHS = 3, CLEARANCE_DAYS = 30;

const fail = (message, status = 400, code = '') => { throw Object.assign(new Error(message), {status, ...(code ? {code} : {})}); };
const text = value => String(value ?? '').trim();
const norm = value => text(value).toLowerCase();

/** The 12 digits of an Aadhaar number, or '' when it is not one. */
export const aadhaarDigits = value => { const digits = String(value ?? '').replace(/\D/g, ''); return /^\d{12}$/.test(digits) ? digits : ''; };
export const maskedAadhaar = value => { const digits = aadhaarDigits(value); return digits ? 'XXXX XXXX ' + digits.slice(8) : ''; };
export const officeAadhaar = office => aadhaarDigits(office?.['Aadhaar No. *'] || office?.['Aadhaar No.']);
export const trialAadhaar = fields => aadhaarDigits(fields?.['Aadhaar no.'] || fields?.['Aadhaar No.'] || fields?.['Aadhaar No. *']);

/** The India day (YYYY-MM-DD) of a moment. */
export const indiaDay = at => new Date(new Date(at).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
/** Calendar months on a day: 14 Dec + 3 = 14 Mar; 30 Nov + 3 = 28 Feb. */
export function addMonths(day, count) {
  const [year, month, date] = day.split('-').map(Number), first = new Date(Date.UTC(year, month - 1 + count, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(date, last))).toISOString().slice(0, 10);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2027-03-14 → 14 Mar 2027. */
export const dayText = day => { const [year, month, date] = String(day).split('-'); return `${date} ${MONTHS[Number(month) - 1]} ${year}`; };
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** One key for a site however it is written (Jayant OB East = Jayant OB; Gauri Pauni OC = Gauri Pauni OB 2nd). */
export const siteKey = (name, code = '') => norm(siteDisplayName(text(name), text(code)));

const TRIAL_STEP = {pm: 'Project Manager', ohr: 'Office HR', rhr: 'Regional HR', director: 'Director'};
const TRIAL_AADHAAR = "regexp_replace(COALESCE(NULLIF(t.data->'fields'->>'Aadhaar no.',''),NULLIF(t.data->'fields'->>'Aadhaar No.',''),t.data->'fields'->>'Aadhaar No. *',''),'[^0-9]','','g')";
const JOIN_AADHAAR = "regexp_replace(COALESCE(NULLIF(e.data->'officeData'->>'Aadhaar No. *',''),e.data->'officeData'->>'Aadhaar No.',''),'[^0-9]','','g')";
const moment = (...values) => { for (const value of values) { const at = value instanceof Date ? value.getTime() : Date.parse(value); if (Number.isFinite(at)) return new Date(at).toISOString(); } return ''; };

/** What a saved trial form says: a rejection (event), or the Directors' clearance (lift). */
export function trialHistoryOf(row) {
  const history = Array.isArray(row.history) ? row.history : [], last = row.last && typeof row.last === 'object' ? row.last : {};
  const base = {kind: 'trial', id: row.id, code: row.code, name: text(row.candidate || row.name), site: siteDisplayName(text(row.site)) || text(row.site), siteKey: siteKey(row.site)};
  if (row.status === 'REJECTED' || row.stage === 'REJECTED') {
    const entry = [...history].reverse().find(h => h?.action === 'Rejected') || {};
    if ((last.kind || entry.kind) === 'correction') return {};
    const role = last.reviewer || entry.role || '';
    const at = moment(entry.at, last.at, row.saved_at, row.updated_at);
    return at ? {event: {...base, what: 'Vehicle trial', at, step: TRIAL_STEP[role] || 'Approver', by: text(entry.by || last.by), reason: text(entry.note || last.note)}} : {};
  }
  if (row.stage === 'CLEARED') {
    const at = moment([...history].reverse().find(h => h?.role === 'director' && h?.action === 'Approved')?.at, last.at, row.saved_at, row.updated_at);
    return at ? {lift: at} : {};
  }
  if (row.result === 'FAIL') {
    const at = moment(row.result_at, row.saved_at, row.updated_at);
    return at ? {event: {...base, what: 'Vehicle trial · FAIL', at, step: 'Driver Trainer', by: text(row.conducted || row.examiner || row.trial_by), reason: text(row.fail_reason || row.fail_reason2)}} : {};
  }
  return {};
}

/** What a joining form says: each "Reject the candidate" on it, and its approval (lift). */
export function joiningHistoryOf(row) {
  const site = siteDisplayName(row.site_name, row.site_code) || text(row.site_name);
  const events = (Array.isArray(row.rejections) ? row.rejections : []).filter(entry => moment(entry?.at)).map(entry => ({kind: 'joining', id: row.id, code: row.code, name: text(row.name), site,
    siteKey: siteKey(row.site_name, row.site_code), what: 'Joining form', at: moment(entry.at), step: text(entry.step) || 'Approver', by: text(entry.byName || entry.by), reason: text(entry.reason),
    ...(entry.markedBy ? {markedBy: text(entry.markedBy)} : {})}));
  const lifts = ['ACTIVE', 'APPROVED', 'INACTIVE'].includes(row.status) ? [moment(row.approved_at), moment(row.created_at)].filter(Boolean) : [];
  return {events, lifts};
}

/** Every rejection and every lift, by Aadhaar: of one person, or (aadhaar null) of everybody for the list. */
export async function loadCandidateHistory(db, aadhaar = null) {
  const out = new Map(), of = key => out.get(key) || out.set(key, {events: [], lifts: []}).get(key);
  const TRIAL = `SELECT t.id::text AS id,t.code,t.name,t.status,t.updated_at,${TRIAL_AADHAAR} AS aadhaar,t.data->>'site' AS site,t.data->>'stage' AS stage,
     t.data->'lastDecision' AS last,t.data->'history' AS history,t.data->>'resultAt' AS result_at,t.data->>'savedAt' AS saved_at,t.data->>'trialBy' AS trial_by,
     t.data->'fields'->>'Result' AS result,t.data->'fields'->>'Name of candidate' AS candidate,t.data->'fields'->>'If FAIL – reason' AS fail_reason,
     t.data->'fields'->>'Reason for fail' AS fail_reason2,t.data->'fields'->>'Trial conducted by' AS conducted,t.data->'fields'->>'Examiner name' AS examiner
    FROM hr_records t WHERE t.kind='trialForms' AND t.code<>'SETTINGS'`;
  const FORM = `SELECT e.id::text AS id,e.code,e.name,e.status,e.created_at,${JOIN_AADHAAR} AS aadhaar,e.data->'candidateRejections' AS rejections,
     COALESCE(s.name,'') AS site_name,COALESCE(s.code,'') AS site_code
    FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId' WHERE e.kind='employees'`;
  const REJECTED_TRIAL = `(t.status='REJECTED' OR t.data->>'stage'='REJECTED' OR t.data->'fields'->>'Result'='FAIL')`, REJECTED_FORM = `jsonb_typeof(e.data->'candidateRejections')='array'`;
  const TAKEN_TRIAL = `t.data->>'stage'='CLEARED'`, TAKEN_FORM = `e.status IN ('ACTIVE','APPROVED','INACTIVE')`;
  /* The list (aadhaar null) reads the rejections first and then, only for those people, whether they were taken again:
     reading every cleared trial and every employee with its approvals in one statement ran past the 5 seconds a
     statement gets on the live database (30 Dec 2026, "Unable to complete the request" on Rejected Candidates). */
  const one = aadhaar != null;
  const trials = (await db.query(`${TRIAL} AND ${one ? `(${REJECTED_TRIAL} OR ${TAKEN_TRIAL}) AND ${TRIAL_AADHAAR}=$1` : REJECTED_TRIAL}`, one ? [aadhaar] : [])).rows;
  const forms = (await db.query(`${FORM} AND ${one ? `(${REJECTED_FORM} OR ${TAKEN_FORM}) AND ${JOIN_AADHAAR}=$1` : REJECTED_FORM}`, one ? [aadhaar] : [])).rows;
  if (!one) {
    const people = [...new Set([...trials, ...forms].map(row => row.aadhaar).filter(aadhaarDigits))];
    if (people.length) {
      trials.push(...(await db.query(`${TRIAL} AND ${TAKEN_TRIAL} AND ${TRIAL_AADHAAR}=ANY($1::text[])`, [people])).rows);
      const seen = new Set(forms.map(row => row.id));
      forms.push(...(await db.query(`${FORM} AND ${TAKEN_FORM} AND ${JOIN_AADHAAR}=ANY($1::text[])`, [people])).rows.filter(row => !seen.has(row.id)));
    }
  }
  // When each taken form was approved: one read of the approvals of those forms, never one read a form.
  const taken = forms.filter(row => ['ACTIVE', 'APPROVED', 'INACTIVE'].includes(row.status)).map(row => row.id);
  if (taken.length) {
    const approved = new Map((await db.query(`SELECT record_id::text AS id,max(updated_at) AS at FROM hr_approvals WHERE state='APPROVED' AND record_id=ANY($1::uuid[]) GROUP BY record_id`, [taken])).rows.map(row => [row.id, row.at]));
    for (const row of forms) row.approved_at = approved.get(row.id) || null;
  }
  for (const row of trials) {
    if (!aadhaarDigits(row.aadhaar)) continue;
    const {event, lift} = trialHistoryOf(row), person = of(row.aadhaar);
    if (event) person.events.push(event);
    if (lift) person.lifts.push(lift);
  }
  for (const row of forms) {
    if (!aadhaarDigits(row.aadhaar)) continue;
    const {events, lifts} = joiningHistoryOf(row), person = of(row.aadhaar);
    person.events.push(...events); person.lifts.push(...lifts);
  }
  for (const person of out.values()) person.events.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

/** Where the person stands today.
    free (never rejected, or taken again since) · blocked (inside the 3 months) · otp (3 months over, the Directors' OTP
    is needed) · open (the Directors' OTP opened a form). clearances: the person's rows of hr_candidate_clearances. */
export function candidateStateOf({events = [], lifts = []} = {}, clearances = [], now = Date.now()) {
  if (!events.length) return {state: 'free', times: 0};
  const last = events.at(-1), times = events.length, until = addMonths(indiaDay(last.at), BLOCK_MONTHS), today = indiaDay(now);
  if (lifts.some(at => at > last.at)) return {state: 'free', taken: true, last, times, until};
  /* Owner, 30 Dec 2026 (the same evening): the Directors' OTP opens a form inside the 3 months too. So an OTP entered
     after the last rejection is looked at first; "blocked" now means only "inside the 3 months, the OTP is needed". */
  const after = clearances.filter(row => row.status === 'OPEN' && new Date(row.opened_at).toISOString() > last.at);
  const clearance = after.find(row => row.used_form) || after.find(row => new Date(row.valid_till).getTime() >= now);
  if (clearance) return {state: 'open', last, times, until, clearance};
  if (today < until) return {state: 'blocked', last, times, until, daysLeft: daysBetween(today, until)};
  return {state: 'otp', last, times, until};
}

/** exceptTrial: a trial form's own number; a form is never stopped by its own FAIL or rejection (its result is saved on it). */
export async function candidateState(db, aadhaar, now = Date.now(), exceptTrial = '') {
  const digits = aadhaarDigits(aadhaar);
  if (!digits) return {state: 'free', times: 0};
  const person = (await loadCandidateHistory(db, digits)).get(digits);
  if (person && exceptTrial) person.events = person.events.filter(event => !(event.kind === 'trial' && norm(event.code) === norm(exceptTrial)));
  if (!person?.events.length) return {state: 'free', times: 0};
  const clearances = (await db.query(`SELECT * FROM hr_candidate_clearances WHERE aadhaar=$1 AND status='OPEN' ORDER BY opened_at DESC`, [digits])).rows;
  return candidateStateOf(person, clearances, now);
}

const rejectedLine = last => `rejected on ${dayText(indiaDay(last.at))} (${last.what}${last.site ? ' at ' + last.site : ''}, by ${last.step})`;
export const blockedMessage = (who, state) => `${who} was ${rejectedLine(state.last)}; the 3 months end on ${dayText(state.until)}. The form opens only with the Directors' OTP: ask for it at the Aadhaar check of the form.`;
export const otpNeededMessage = (who, state) => `${who} was ${rejectedLine(state.last)}. The 3 months are over, but the form opens only with the Regional HR's OTP: ask for it at the Aadhaar check of the form.`;

/** Refuses a trial, joining or rejoining form of a rejected candidate. form: the form's own number (trial form no.,
    Employee Code); the clearance is kept for that one form. Returns the clearance id used, or null. */
export async function assertCandidateFree(db, {aadhaar, name = '', siteName = '', siteCode = '', form = '', actor = '', now = Date.now(), exceptTrial = ''} = {}) {
  const digits = aadhaarDigits(aadhaar);
  if (!digits) return null;
  const state = await candidateState(db, digits, now, exceptTrial);
  if (state.state === 'free') return null;
  const who = text(name) || state.last.name || 'This candidate';
  if (state.state === 'blocked') fail(blockedMessage(who, state), 409, 'CANDIDATE_BLOCKED');
  if (state.state === 'otp') fail(otpNeededMessage(who, state), 409, 'CANDIDATE_OTP_NEEDED');
  const clearance = state.clearance, code = text(form), key = siteKey(siteName, siteCode);
  if (clearance.used_form) {
    if (code && norm(clearance.used_form) === norm(code)) return clearance.id;
    fail(`The OTP of ${dayText(indiaDay(clearance.opened_at))} opened one form for ${who} (${clearance.used_form}). Another form needs a new OTP.`, 409, 'CANDIDATE_OTP_NEEDED');
  }
  if (clearance.site_key && key && clearance.site_key !== key) fail(`The OTP opened ${who} for ${clearance.site_name || 'another site'} only. Ask for a new OTP for this site.`, 409, 'CANDIDATE_OTP_NEEDED');
  if (!code) return clearance.id;
  await db.query('UPDATE hr_candidate_clearances SET used_form=$2,used_at=$3,used_by=$4 WHERE id=$1 AND used_form IS NULL', [clearance.id, code, new Date(now), text(actor)]);
  await db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [text(actor) || 'system', 'CANDIDATE_CLEARANCE_USED', 'candidateBlock', clearance.id,
    {aadhaar: maskedAadhaar(digits), name: who, form: code, site: text(siteName)}]);
  return clearance.id;
}

/** "Reject the candidate" on a joining form: kept on the form itself, one entry a rejection. */
export async function noteCandidateRejection(db, recordId, {at, by, byName = '', step = '', reason = '', markedBy = '', markedAt = ''}) {
  const entry = {at, by: text(by), byName: text(byName), step: text(step).replace(/ — .*/, ''), reason: text(reason).slice(0, 2000), ...(markedBy ? {markedBy: text(markedBy), markedAt} : {})};
  await db.query(`UPDATE hr_records SET data=jsonb_set(data,'{candidateRejections}',COALESCE(CASE WHEN jsonb_typeof(data->'candidateRejections')='array' THEN data->'candidateRejections' END,'[]'::jsonb)||$1::jsonb) WHERE id=$2 AND kind='employees'`,
    [JSON.stringify([entry]), recordId]);
  return {...entry, until: addMonths(indiaDay(at), BLOCK_MONTHS)};
}

/** 'candidate' or 'correction', as the approver chose; anything else is the way of before (a correction). */
export const rejectKindOf = value => (norm(value) === 'candidate' ? 'candidate' : 'correction');

/** What a rejection message says about the block, by the kind the approver chose. */
export const rejectionNote = (kind, at) => kind === 'correction' ? 'Sent back for correction: the candidate is not blocked.'
  : `Candidate rejected: can be put up again only with an OTP: the Directors' till ${dayText(addMonths(indiaDay(at || Date.now()), BLOCK_MONTHS))}, the Regional HR's after that.`;

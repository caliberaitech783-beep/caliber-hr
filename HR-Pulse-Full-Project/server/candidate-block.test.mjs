/* A rejected candidate waits 3 months, then is taken again only with the Directors' or Regional HR's OTP (owner, 30 Dec 2026). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {addMonths, indiaDay, dayText, siteKey, maskedAadhaar, trialHistoryOf, joiningHistoryOf, candidateStateOf, assertCandidateFree, rejectKindOf, rejectionNote, BLOCK_MONTHS, CLEARANCE_DAYS}
  from './candidate-block-rules.mjs';
import {createCandidateBlock, candidateOtpMessage, cleanAgainReason, CANDIDATE_OTP_TRIES} from './candidate-block.mjs';

const AADHAAR = '663044717736', DAY = 86_400_000;
const NOW = Date.parse('2026-12-30T05:17:00Z');   // 30 Dec 2026, 10:47 am in India
const ago = days => new Date(NOW - days * DAY).toISOString();
const siteHr = {actor: 'sitehr', name: 'Site HR', permissions: {hrDesktopAccess: ['Employee Master', 'Approval Management'], site: 'NCL-DUDE'}};
const other = {actor: 'otherhr', name: 'Other HR', permissions: {hrDesktopAccess: ['Employee Master'], site: 'WCL-MAJRI'}};
const pm = {actor: 'pm1', name: 'PM', role: 'PM', permissions: {hrDesktopAccess: ['Approval Management'], site: 'NCL-DUDE'}};
const director = {actor: 'mohitchadda', name: 'Mohit Chadda', permissions: {hrDesktopAccess: ['Employee Master', 'Approval Management']}};

const trialRow = (extra = {}) => ({id: 't1', code: 'TF/2026-27/014', name: 'Sample B', status: 'REJECTED', aadhaar: AADHAAR, site: 'Dudhichua OB East', stage: 'REJECTED', result: 'PASS', candidate: 'Sample B',
  last: {reviewer: 'rhr', at: ago(120)}, history: [{role: 'pm', action: 'Approved', at: ago(125)}, {role: 'rhr', action: 'Rejected', by: 'Vinod Pinjarkar', at: ago(120), note: 'Behaviour'}], ...extra});

/** A stand-in database holding trial forms, joining forms and the clearances table. */
function world({trials = [], forms = [], onBot = ['mohitchadda', 'manishchadda', 'rahulchadda', 'vinodpinjarkar', 'viratsingh']} = {}) {
  const clearances = [], audits = [], sent = [], closed = [], marks = [];
  let clock = NOW;
  const query = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(q) || q.includes('pg_advisory_xact_lock')) return {rows: []};
    if (q.includes("t.data->'lastDecision' AS last")) { const who = params[0], cleared = row => row.stage === 'CLEARED';
      return {rows: trials.filter(row => typeof who === 'string' ? row.aadhaar === who : Array.isArray(who) ? who.includes(row.aadhaar) && cleared(row) : !cleared(row))}; }
    // One person: params[0] is the Aadhaar. The list: first the rejected forms (no params), then the taken forms of those people (params[0] is their Aadhaars).
    if (q.includes("e.data->'candidateRejections' AS rejections") && !q.includes('FOR UPDATE')) { const taken = row => ['ACTIVE', 'APPROVED', 'INACTIVE'].includes(row.status), who = params[0];
      return {rows: forms.filter(row => typeof who === 'string' ? row.aadhaar === who && (Array.isArray(row.rejections) || taken(row)) : Array.isArray(who) ? who.includes(row.aadhaar) && taken(row) : Array.isArray(row.rejections)).map(row => ({...row}))}; }
    if (q.startsWith("SELECT record_id::text AS id,max(updated_at) AS at FROM hr_approvals")) return {rows: forms.filter(row => params[0].includes(row.id) && row.approved_at).map(row => ({id: row.id, at: row.approved_at}))};
    if (q.startsWith("SELECT record_id::text AS id,history,approval_steps,approvers FROM hr_approvals")) return {rows: forms.filter(row => params[0].includes(row.id)).map(row => ({id: row.id, history: row.history, approvers: row.approvers, approval_steps: row.approval_steps}))};
    if (q.startsWith('INSERT INTO hr_audit')) { audits.push({actor: params[0], action: params[1], id: params[3], detail: params[4]}); return {rows: []}; }
    if (q.includes("e.kind='employees' AND e.status='REJECTED'")) return {rows: forms.filter(row => row.status === 'REJECTED' && !(row.rejections || []).length).map(row => ({...row, last4: row.aadhaar.slice(8)}))};
    if (q.includes("kind='sites'")) return {rows: [{code: 'NCL-DUDE', name: 'Dudhichua OB East'}]};
    if (q.startsWith('SELECT requested_at FROM hr_candidate_clearances')) return {rows: clearances.filter(row => row.requested_by === params[0]).sort((a, b) => b.requested_at - a.requested_at).slice(0, 1)};
    if (q.startsWith("SELECT * FROM hr_candidate_clearances WHERE aadhaar=$1 AND status IN ('OPEN','PENDING')")) return {rows: clearances.filter(row => row.aadhaar === params[0] && ['OPEN', 'PENDING'].includes(row.status))};
    if (q.startsWith("SELECT * FROM hr_candidate_clearances WHERE aadhaar=$1 AND status='OPEN'")) return {rows: clearances.filter(row => row.aadhaar === params[0] && row.status === 'OPEN')};
    if (q.startsWith("SELECT * FROM hr_candidate_clearances WHERE status='OPEN'")) return {rows: clearances.filter(row => row.status === 'OPEN')};
    if (q.startsWith('SELECT * FROM hr_candidate_clearances WHERE id=$1')) return {rows: clearances.filter(row => row.id === params[0])};
    if (q.startsWith("UPDATE hr_candidate_clearances SET status='REPLACED'")) { const hit = clearances.filter(row => row.aadhaar === params[0] && row.status === 'PENDING'); hit.forEach(row => { row.status = 'REPLACED'; row.otp_hash = null; }); return {rows: hit.map(row => ({id: row.id}))}; }
    if (q.startsWith('INSERT INTO hr_candidate_clearances')) {
      const [id, aadhaar, candidate_name, site_key, site_name, form_kind, reason, rejection, otp_hash, sent_to, expires_at, requested_by, requested_name, requested_at] = params;
      clearances.push({id, aadhaar, candidate_name, site_key, site_name, form_kind, reason, rejection: JSON.parse(rejection), otp_hash, sent_to: JSON.parse(sent_to), expires_at, requested_by, requested_name, requested_at, wrong: 0, status: 'PENDING', used_form: null});
      return {rows: []};
    }
    if (q.startsWith('UPDATE hr_candidate_clearances SET wrong=$2')) { const row = clearances.find(one => one.id === params[0]); row.wrong = params[1]; row.status = params[2]; if (params[3]) row.otp_hash = null; return {rows: []}; }
    if (q.startsWith("UPDATE hr_candidate_clearances SET status='OPEN'")) { Object.assign(clearances.find(one => one.id === params[0]), {status: 'OPEN', otp_hash: null, opened_by: params[1], opened_at: params[2], valid_till: params[3]}); return {rows: []}; }
    if (q.startsWith("UPDATE hr_candidate_clearances SET status='CANCELLED'")) { Object.assign(clearances.find(one => one.id === params[0]), {status: 'CANCELLED', otp_hash: null}); return {rows: []}; }
    if (q.startsWith('UPDATE hr_candidate_clearances SET used_form=$2')) { const row = clearances.find(one => one.id === params[0]); if (!row.used_form) Object.assign(row, {used_form: params[1], used_at: params[2], used_by: params[3]}); return {rows: []}; }
    if (q.includes("FROM hr_records e WHERE e.id=$1 AND e.kind='employees' FOR UPDATE")) return {rows: forms.filter(row => row.id === params[0])};
    if (q.startsWith("SELECT * FROM hr_approvals WHERE record_id=$1")) return {rows: forms.filter(row => row.id === params[0]).map(row => ({history: row.history, approvers: row.approvers, approval_steps: row.approval_steps}))};
    if (q.startsWith('UPDATE hr_records SET data=jsonb_set(data,\'{candidateRejections}\'')) { const row = forms.find(one => one.id === params[1]); row.rejections = [...(row.rejections || []), ...JSON.parse(params[0])]; marks.push(row.id); return {rows: []}; }
    throw new Error('Unexpected query: ' + q.slice(0, 120));
  };
  const pool = {query, connect: async () => ({query, release() {}})};
  const api = createCandidateBlock(pool, {now: () => clock, notify: async (_db, key, usernames, message) => { sent.push({key, usernames, message}); },
    connected: async (_db, usernames) => new Set(usernames.filter(name => onBot.includes(name))), close: async (_db, options) => { closed.push(options); return {closed: 1, edited: 1}; }});
  return {pool, api, clearances, audits, sent, closed, marks, forms, trials, tick: ms => { clock += ms; }, now: () => clock, act: (profile, input) => api.candidateBlockAction(profile, input)};
}
const otpOf = message => message.match(/^OTP: (\d{6})$/m)[1];

test('3 calendar months from the India day of the rejection', () => {
  assert.equal(BLOCK_MONTHS, 3); assert.equal(CLEARANCE_DAYS, 30);
  assert.equal(addMonths('2026-12-14', 3), '2027-03-14');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addMonths('2026-09-22', 3), '2026-12-22');
  assert.equal(indiaDay('2026-12-13T19:00:00Z'), '2026-12-14', 'half past midnight in India is the next day');
  assert.equal(dayText('2027-03-14'), '14 Mar 2027');
  assert.equal(siteKey('Jayant OB East'), siteKey('Jayant OB'));
  assert.equal(maskedAadhaar(AADHAAR), 'XXXX XXXX 7736');
});

test('what counts as a rejection on a trial form and on a joining form', () => {
  assert.equal(trialHistoryOf(trialRow()).event.step, 'Regional HR', 'a trial rejected before the rule (no kind) counts');
  assert.equal(trialHistoryOf(trialRow({last: {reviewer: 'director', kind: 'candidate', at: ago(5)}, history: [{role: 'director', action: 'Rejected', at: ago(5), kind: 'candidate'}]})).event.step, 'Director');
  assert.deepEqual(trialHistoryOf(trialRow({last: {reviewer: 'pm', kind: 'correction', at: ago(5)}})), {}, 'sent back for correction is not a rejection');
  const failed = trialHistoryOf(trialRow({status: 'ACTIVE', stage: 'RESULT', result: 'FAIL', last: null, history: [], result_at: ago(19), fail_reason: 'Unsafe handling', conducted: 'Trainer One'}));
  assert.deepEqual([failed.event.what, failed.event.step, failed.event.reason, failed.event.at], ['Vehicle trial · FAIL', 'Driver Trainer', 'Unsafe handling', ago(19)]);
  assert.equal(trialHistoryOf(trialRow({status: 'ACTIVE', stage: 'CLEARED', history: [{role: 'director', action: 'Approved', at: ago(2)}]})).lift, ago(2));
  assert.deepEqual(trialHistoryOf(trialRow({status: 'ACTIVE', stage: 'APPROVAL', history: []})), {});
  const joined = joiningHistoryOf({id: 'e1', code: 'CMLL22873', name: 'Sample A', status: 'REJECTED', site_name: 'Jayant OB East', site_code: 'NCL-JAYANT', rejections: [{at: ago(16), by: 'pm1', step: 'Project Manager — any one', reason: 'Documents not genuine'}]});
  assert.equal(joined.events.length, 1); assert.equal(joined.events[0].site, 'Jayant OB'); assert.deepEqual(joined.lifts, []);
  assert.deepEqual(joiningHistoryOf({id: 'e2', status: 'REJECTED', rejections: null}).events, [], 'a joining form rejected with no entry was sent back for correction');
  assert.equal(rejectKindOf('candidate'), 'candidate'); assert.equal(rejectKindOf(''), 'correction'); assert.equal(rejectKindOf(undefined), 'correction');
  assert.match(rejectionNote('candidate', '2026-12-14T03:58:00Z'), /the Directors' till 14 Mar 2027, the Regional HR's after that/); assert.match(rejectionNote('correction'), /not blocked/);
});

test('blocked for 3 months, then the OTP, then one open form; a later rejection starts again', () => {
  const event = at => ({kind: 'trial', code: 'TF/1', name: 'B', site: 'S', siteKey: 's', what: 'Vehicle trial', at, step: 'PM', by: '', reason: ''});
  assert.equal(candidateStateOf({events: [], lifts: []}, [], NOW).state, 'free');
  const blocked = candidateStateOf({events: [event(ago(16))], lifts: []}, [], NOW);
  assert.deepEqual([blocked.state, blocked.until, blocked.daysLeft], ['blocked', '2027-03-14', 74]);
  assert.equal(candidateStateOf({events: [event('2026-09-30T06:00:00Z')], lifts: []}, [], NOW).state, 'otp', 'the day the 3 months end is already eligible');
  assert.equal(candidateStateOf({events: [event('2026-10-01T06:00:00Z')], lifts: []}, [], NOW).state, 'blocked');
  const open = {id: 'c1', status: 'OPEN', opened_at: ago(2), valid_till: new Date(NOW + 28 * DAY), used_form: null};
  assert.equal(candidateStateOf({events: [event(ago(120))], lifts: []}, [open], NOW).state, 'open');
  assert.equal(candidateStateOf({events: [event(ago(120))], lifts: []}, [{...open, opened_at: ago(40), valid_till: new Date(NOW - 10 * DAY)}], NOW).state, 'otp', 'not started within 30 days: a new OTP');
  assert.equal(candidateStateOf({events: [event(ago(120))], lifts: []}, [{...open, opened_at: ago(40), valid_till: new Date(NOW - 10 * DAY), used_form: 'TF/9'}], NOW).state, 'open', 'a form started in time stays open');
  const again = candidateStateOf({events: [event(ago(200)), event(ago(1))], lifts: []}, [{...open, opened_at: ago(30)}], NOW);
  assert.deepEqual([again.state, again.times], ['blocked', 2], 'rejected again after being taken back: a fresh 3 months');
  assert.equal(candidateStateOf({events: [event(ago(120))], lifts: [ago(100)]}, [], NOW).state, 'free', 'cleared by the Directors since: the joining form needs no second OTP');
  assert.equal(candidateStateOf({events: [event(ago(20))], lifts: [ago(100)]}, [], NOW).state, 'blocked', 'a clearance before the rejection does not lift it');
});

/* Owner, 30 Dec 2026 (the same evening): "if the employee comes before 3 months also, he should be eligible to join", with the Directors' OTP. */
test('inside the 3 months the form is refused without the OTP, and the Directors\' OTP opens it there too', async () => {
  const w = world({trials: [trialRow({last: {reviewer: 'rhr', at: ago(16)}, history: [{role: 'rhr', action: 'Rejected', at: ago(16), note: 'Behaviour'}]})]});
  const seen = await w.act(other, {action: 'check', aadhaar: '6630 4471 7736'});
  assert.deepEqual([seen.state, seen.untilText, seen.daysLeft, seen.aadhaar, seen.last.site, seen.last.step, seen.last.reason], ['blocked', '14 Mar 2027', 74, 'XXXX XXXX 7736', 'Dudhichua OB East', 'Regional HR', 'Behaviour']);
  assert.ok(!JSON.stringify(seen).includes(AADHAAR), 'the full Aadhaar is never sent back');
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, name: 'Sample B', form: 'TF/2026-27/020', now: NOW}), e => e.status === 409 && e.code === 'CANDIDATE_BLOCKED' && /3 months end on 14 Mar 2027/.test(e.message) && /only with the Directors' OTP/.test(e.message));
  const asked = await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, site: 'Dudhichua OB East', formKind: 'trial', reason: 'Shortage of operators'});
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].message, /still inside the 3 months, which end on 14 Mar 2027/); assert.match(w.sent[0].message, /Valid for 1 hour\./);
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).request.id, asked.request.id, 'the OTP box is there inside the 3 months too');
  assert.deepEqual([asked.request.from, w.sent[0].usernames], ['Directors', ['mohitchadda', 'manishchadda', 'rahulchadda']], 'inside the 3 months the Directors give it');
  await w.act(siteHr, {action: 'verify', id: asked.request.id, otp: otpOf(w.sent[0].message)});
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).state, 'open');
  assert.equal(await assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'TF/2026-27/020', actor: 'sitehr', now: NOW}), asked.request.id);
  // Rejected again after that OTP: the OTP is spent, a new one is needed.
  w.trials.push(trialRow({id: 't2', code: 'TF/2026-27/020', last: {reviewer: 'pm', at: new Date(NOW + DAY).toISOString()}, history: [{role: 'pm', action: 'Rejected', at: new Date(NOW + DAY).toISOString(), note: 'Again'}]}));
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'TF/2026-27/031', now: NOW + 2 * DAY}), e => e.code === 'CANDIDATE_BLOCKED');
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: '111122223333'})).state, 'free');
  await assert.rejects(w.act(siteHr, {action: 'check', aadhaar: '123'}), e => e.status === 400);
});

/* Owner, 30 Dec 2026: once the 3 months are over the OTP goes to the Regional HR of the site, not to the Directors. */
test('after 3 months: the Site HR asks, the Regional HR of the site gets the OTP, and the right OTP opens one form at that site', async () => {
  const w = world({trials: [trialRow()]});
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).state, 'otp');
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, form: 'TF/2026-27/020', now: NOW}), e => e.code === 'CANDIDATE_OTP_NEEDED');
  await assert.rejects(w.act(pm, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'}), e => e.status === 403, 'a PM login does not ask');
  await assert.rejects(w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'ok'}), e => e.status === 400, 'a reason is needed');
  const asked = await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, site: 'Dudhichua OB East', formKind: 'trial', reason: 'Shortage of dumper operators'});
  assert.deepEqual([asked.request.sentTo, asked.request.from], [['Vinod Pinjarkar'], 'Regional HR'], 'Dudhichua is NCL: Vinod Pinjarkar, and no Director'); assert.equal(asked.request.triesLeft, CANDIDATE_OTP_TRIES);
  assert.equal(w.sent.length, 1); assert.deepEqual(w.sent[0].usernames, ['vinodpinjarkar']);
  assert.match(w.sent[0].message, /Regional HR, the 3 months are over/);
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).otpFrom, 'Regional HR');
  // The Regional HR fills the form himself: he does not get his own OTP, the Directors do.
  const own = world({trials: [trialRow()]});
  const self = await own.act({actor: 'vinodpinjarkar', name: 'Vinod Pinjarkar', permissions: {hrDesktopAccess: ['Employee Master', 'Approval Management']}}, {action: 'request', aadhaar: AADHAAR, site: 'Dudhichua OB East', reason: 'Shortage of dumper operators'});
  assert.deepEqual([self.request.from, own.sent[0].usernames], ['Directors', ['mohitchadda', 'manishchadda', 'rahulchadda']]);
  const message = w.sent[0].message, otp = otpOf(message);
  assert.ok(message.includes('XXXX XXXX 7736') && !message.includes(AADHAAR), 'the last 4 of the Aadhaar only');
  assert.match(message, /Rejected by: Regional HR \(Vinod Pinjarkar\)/); assert.match(message, /Why again: Shortage of dumper operators/); assert.match(message, /For: Vehicle trial form/);
  assert.ok(!JSON.stringify(w.audits).includes(AADHAAR) && !JSON.stringify(w.audits).includes(otp), 'neither the Aadhaar nor the OTP is in the audit');
  assert.equal(w.clearances[0].otp_hash.length, 64, 'kept only as a hash');
  await assert.rejects(w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of dumper operators'}), e => e.status === 429, 'one request a minute for a login');
  const id = asked.request.id;
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).request.id, id, 'the OTP box is there when the form is opened again');
  await assert.rejects(w.act(other, {action: 'verify', id, otp}), e => e.status === 403, 'only whoever asked enters it');
  const wrong = otp === '000000' ? '000001' : '000000';
  await assert.rejects(w.act(siteHr, {action: 'verify', id, otp: wrong}), e => e.status === 400 && /4 attempts left/.test(e.message));
  assert.equal(w.clearances[0].wrong, 1, 'a wrong try stays counted');
  const done = await w.act(siteHr, {action: 'verify', id, otp});
  assert.equal(done.opened.validTill, '29 Jan 2027');
  assert.equal(w.clearances[0].status, 'OPEN'); assert.equal(w.clearances[0].otp_hash, null);
  await assert.rejects(w.act(siteHr, {action: 'verify', id, otp}), e => e.status === 409, 'single use');
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(w.closed.some(one => one.like === 'candidate-otp:' + id && /OTP used by Site HR/.test(one.note)), 'the Directors\' message is closed with the result');
  assert.ok(w.sent.some(one => one.key === 'candidate-otp-done:' + id), 'all three Directors are told it was used');
  assert.equal((await w.act(siteHr, {action: 'check', aadhaar: AADHAAR})).state, 'open');
  // One form, at that site.
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Majri OB', form: 'TF/2026-27/020', now: NOW}), e => e.status === 409 && /for Dudhichua OB East only/.test(e.message));
  assert.equal(await assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'TF/2026-27/020', actor: 'sitehr', now: NOW}), id);
  assert.equal(w.clearances[0].used_form, 'TF/2026-27/020');
  assert.equal(await assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'TF/2026-27/020', now: NOW + 60 * DAY}), id, 'the same form goes on after the 30 days');
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'CMLL22999', now: NOW}), e => /opened one form/.test(e.message));
  // Failed on the new trial: a fresh 3 months from that day, whatever was opened before.
  w.trials.push(trialRow({id: 't2', code: 'TF/2026-27/020', status: 'ACTIVE', stage: 'RESULT', result: 'FAIL', last: null, history: [], result_at: new Date(NOW + DAY).toISOString()}));
  await assert.rejects(assertCandidateFree(w.pool, {aadhaar: AADHAAR, form: 'TF/2026-27/031', now: NOW + 2 * DAY}), e => e.code === 'CANDIDATE_BLOCKED');
  assert.equal(await assertCandidateFree(w.pool, {aadhaar: AADHAAR, siteName: 'Dudhichua OB East', form: 'TF/2026-27/020', exceptTrial: 'TF/2026-27/020', now: NOW + 2 * DAY}), id, 'a trial form is not stopped by its own FAIL');
});

test('five wrong tries close the OTP; Cancel stops it; asking again replaces it; no Director on the bot sends nothing', async () => {
  const w = world({trials: [trialRow()]});
  const first = (await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'})).request, otp = otpOf(w.sent[0].message), wrong = otp === '111111' ? '222222' : '111111';
  for (let i = 1; i < CANDIDATE_OTP_TRIES; i++) await assert.rejects(w.act(siteHr, {action: 'verify', id: first.id, otp: wrong}), e => e.status === 400);
  await assert.rejects(w.act(siteHr, {action: 'verify', id: first.id, otp: wrong}), e => e.status === 423);
  await assert.rejects(w.act(siteHr, {action: 'verify', id: first.id, otp}), e => e.status === 409, 'the right OTP is refused once it is closed');
  w.tick(61_000);
  const second = (await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'})).request;
  w.tick(61_000);
  const third = (await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'})).request;
  assert.equal(w.clearances.find(row => row.id === second.id).status, 'REPLACED');
  await assert.rejects(w.act(siteHr, {action: 'verify', id: second.id, otp: otpOf(w.sent[1].message)}), e => e.status === 409);
  assert.deepEqual(await w.act(siteHr, {action: 'cancel', id: third.id}), {cancelled: true});
  await assert.rejects(w.act(siteHr, {action: 'verify', id: third.id, otp: otpOf(w.sent[2].message)}), e => e.status === 409);
  w.tick(16 * 60_000);
  const late = (await w.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'})).request; w.tick(59 * 60_000);
  await assert.rejects(w.act(siteHr, {action: 'verify', id: late.id, otp: wrong}), e => e.status === 400, 'still valid after 59 minutes: a wrong OTP is told as wrong, not as expired');
  w.tick(2 * 60_000);
  await assert.rejects(w.act(siteHr, {action: 'verify', id: late.id, otp: otpOf(w.sent[3].message)}), e => e.status === 410, 'valid for 1 hour');
  const silent = world({trials: [trialRow()], onBot: []});
  await assert.rejects(silent.act(siteHr, {action: 'request', aadhaar: AADHAAR, reason: 'Shortage of operators'}), e => e.status === 409 && /Nothing was sent/.test(e.message));
  assert.equal(silent.clearances.length, 0);
  assert.throws(() => cleanAgainReason('x'.repeat(301)), /too long/);
  assert.match(candidateOtpMessage({name: 'B', aadhaar: AADHAAR, formKind: 'joining', site: 'S', last: {at: ago(120), site: 'S', what: 'Joining form', step: 'Director', by: '', reason: ''}, times: 2, until: '2026-12-01', requestedBy: 'Site HR', at: NOW, reason: 'r', otp: '123456'}), /Rejected before: 2 times · 3 months over on 01 Dec 2026/);
});

test('the list: the login\'s own sites, where each person stands, and joining forms rejected before the rule', async () => {
  const forms = [
    {id: '0f8fad5b-d9cb-469f-a165-70867728950e', code: 'CMLL22873', name: 'Sample A', status: 'REJECTED', aadhaar: '551200984821', site_name: 'Dudhichua OB East', site_code: 'NCL-DUDE', rejections: null, updated_at: ago(16),
      history: [{actor: 'pm1', stage: 2, decision: 'REJECTED', comments: 'Bank passbook missing', at: ago(16)}], approvers: [], approval_steps: [{label: 'HR Manager'}, {label: 'Project Manager — any one', approvers: ['pm1']}]},
    {id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', code: 'CMLL22830', name: 'Sample E', status: 'REJECTED', aadhaar: '778122055502', site_name: 'Majri OC', site_code: 'WCL-MAJRI', rejections: [{at: ago(5), by: 'viratsingh', step: 'Regional HR', reason: 'Medically unfit'}], updated_at: ago(5)}];
  const w = world({trials: [trialRow()], forms});
  const mine = await w.api.candidateBlock(siteHr);
  assert.deepEqual(mine.rows.map(row => [row.name, row.status]), [['Sample A', 'notblocked'], ['Sample B', 'otp']], 'Majri is not a site of this login');
  assert.equal(mine.canMark, false); assert.equal(mine.rows[0].aadhaar, 'XXXX 4821'); assert.equal(mine.rows[0].step, 'Project Manager'); assert.match(mine.rows[0].note, /before the rule/);
  assert.ok(!JSON.stringify(mine).includes(AADHAAR));
  const all = await w.api.candidateBlock(director);
  assert.deepEqual(all.rows.map(row => [row.name, row.status, row.site]), [['Sample E', 'blocked', 'Majri OB'], ['Sample A', 'notblocked', 'Dudhichua OB East'], ['Sample B', 'otp', 'Dudhichua OB East']]);
  assert.equal(all.canMark, true);
  // Point 10: only a Director or Regional HR marks a joining form rejected before the rule; it counts from its own date.
  await assert.rejects(w.act(siteHr, {action: 'mark', id: forms[0].id}), e => e.status === 403);
  const marked = await w.act(director, {action: 'mark', id: forms[0].id});
  assert.equal(marked.untilText, '14 Mar 2027');
  assert.deepEqual([forms[0].rejections[0].at, forms[0].rejections[0].step, forms[0].rejections[0].reason, forms[0].rejections[0].markedBy], [ago(16), 'Project Manager', 'Bank passbook missing', 'mohitchadda']);
  await assert.rejects(w.act(director, {action: 'mark', id: forms[0].id}), e => e.status === 409);
  assert.equal((await w.api.candidateBlock(siteHr)).rows.find(row => row.name === 'Sample A').status, 'blocked');
  await assert.rejects(w.api.candidateBlock({actor: 'emp', permissions: {hrDesktopAccess: ['Leave / OD / Gatepass']}}), e => e.status === 403);
});

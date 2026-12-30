// A rejected candidate waits 3 months, then needs the Directors' OTP (candidate-block.mjs), on a real database: the reads
// of the trial and joining forms, the OTP request, the one form it opens, the list and the mark. The people are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createCandidateBlock} from './candidate-block.mjs';
import {assertCandidateFree, candidateState, noteCandidateRejection} from './candidate-block-rules.mjs';

const schema = name => readFile(new URL('./' + name, import.meta.url), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = 86_400_000, NOW = Date.parse('2026-12-30T05:17:00Z');
const ago = days => new Date(NOW - days * DAY).toISOString();
const MENUS = ['Dashboard', 'Employee Master', 'Approval Management'];
const siteHr = {actor: 'site.hr', name: 'Site HR', permissions: {application: 'HR', site: 'WCL-MAJRI', hrDesktopAccess: MENUS}};
const director = {actor: 'mohitchadda', name: 'Mohit Chadda', permissions: {application: 'HR', adminLevel: 'Super Admin', hrDesktopAccess: MENUS}};
const TRIAL = '663044717736', FAILED = '551200984821', JOINED = '778122055502', SENT_BACK = '440011223344', FRESH = '990011223344';

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function candidateBlockScenario(pool) {
  const base = (await schema('schema.sql')).split('\n'), later = base.filter(row => /^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row => !later.includes(row)).join('\n'));
  await pool.query(await schema('telegram-schema.sql'));
  if (later.length) await pool.query(later.join('\n'));
  const majri = (await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code='WCL-MAJRI'")).rows[0];
  const sasti = (await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code='WCL-SASTI'")).rows[0];
  assert.ok(majri && sasti, 'the seeded sites');
  const record = (n, kind, code, name, data, status) => pool.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)', [id(n), kind, code, name, JSON.stringify(data), status, 'test']);
  const trial = (n, code, name, aadhaar, more, status = 'ACTIVE') => record(n, 'trialForms', code, name, {formNo: code, site: majri.name, fields: {'Name of candidate': name, 'Aadhaar no.': aadhaar.replace(/(\d{4})(?=\d)/g, '$1 '), ...more.fields}, ...more, fields: {'Name of candidate': name, 'Aadhaar no.': aadhaar.replace(/(\d{4})(?=\d)/g, '$1 '), ...more.fields}}, status);
  const joining = (n, code, name, aadhaar, status, where = majri) => record(n, 'employees', code, name, {siteId: where.id, officeData: {'Aadhaar No. *': aadhaar}}, status);

  // A trial the Regional HR rejected 120 days ago (before the rule: no kind), a FAIL 19 days ago, a joining form the PM
  // rejected 16 days ago with nobody choosing a kind, and a person never rejected.
  await trial(1, 'TF/2026-27/014', 'Sample Trial', TRIAL, {stage: 'REJECTED', lastDecision: {reviewer: 'rhr', at: ago(120)}, history: [{role: 'rhr', action: 'Rejected', by: 'Vinod Pinjarkar', at: ago(120), note: 'Behaviour'}], fields: {Result: 'PASS'}}, 'REJECTED');
  await trial(2, 'TF/2026-27/015', 'Sample Failed', FAILED, {stage: 'RESULT', resultAt: ago(19), history: [], fields: {Result: 'FAIL', 'If FAIL – reason': 'Unsafe handling'}});
  await joining(3, 'CMLL22873', 'Sample Sent Back', SENT_BACK, 'REJECTED');
  await pool.query(`INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,stage,state,requested_by,history,approval_steps,updated_at)
    VALUES($1,$2,'["pm.one"]','{}',1,'REJECTED','site.hr',$3,$4,$5)`, [id(31), id(3), JSON.stringify([{actor: 'pm.one', stage: 2, decision: 'REJECTED', comments: 'Bank passbook missing', at: ago(16)}]),
    JSON.stringify([{label: 'HR Manager', approvers: ['site.hr']}, {label: 'Project Manager — any one', approvers: ['pm.one']}]), ago(16)]);
  await joining(4, 'CMLL22830', 'Sample Joining', JOINED, 'REJECTED', sasti);

  const state = async (aadhaar, at = NOW) => (await candidateState(pool, aadhaar, at)).state;
  assert.deepEqual([await state(TRIAL), await state(FAILED), await state(SENT_BACK), await state(FRESH)], ['otp', 'blocked', 'free', 'free']);
  assert.equal(await state(FAILED, NOW + 80 * DAY), 'otp', 'the FAIL of 19 days ago is over 3 months later');
  await assert.rejects(assertCandidateFree(pool, {aadhaar: FAILED, siteName: majri.name, form: 'TF/2026-27/020', now: NOW}), e => e.status === 409 && e.code === 'CANDIDATE_BLOCKED');
  assert.equal(await assertCandidateFree(pool, {aadhaar: FAILED, siteName: majri.name, form: 'TF/2026-27/015', exceptTrial: 'TF/2026-27/015', now: NOW}), null, 'a trial form is not stopped by its own FAIL');
  assert.equal(await assertCandidateFree(pool, {aadhaar: FRESH, siteName: majri.name, form: 'CMLL23100', now: NOW}), null);

  // "Reject the candidate" on a joining form: written on the form, read back as a rejection of today.
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const noted = await noteCandidateRejection(db, id(4), {at: ago(0), by: 'viratsingh', byName: 'Virat Singh', step: 'Regional HR', reason: 'Medically unfit'});
    await db.query('COMMIT');
    assert.equal(noted.until, '2027-03-30');
  } finally { db.release(); }
  assert.equal(await state(JOINED), 'blocked');

  // After 3 months: the Site HR asks, a Director's OTP opens one form at that site.
  let clock = NOW;
  const sent = [];
  const api = createCandidateBlock(pool, {now: () => clock, notify: async (_db, key, usernames, message) => { sent.push({key, usernames, message}); },
    connected: async (_db, usernames) => new Set(usernames), close: async () => ({closed: 0, edited: 0})});
  const act = (profile, input) => api.candidateBlockAction(profile, input);
  const seen = await act(siteHr, {action: 'check', aadhaar: TRIAL});
  assert.deepEqual([seen.state, seen.aadhaar, seen.canAsk], ['otp', 'XXXX XXXX 7736', true]);
  const asked = await act(siteHr, {action: 'request', aadhaar: TRIAL, name: 'Sample Trial', siteId: majri.id, formKind: 'joining', reason: 'Shortage of dumper operators'});
  assert.equal(sent.length, 1);
  const otp = sent[0].message.match(/^OTP: (\d{6})$/m)[1];
  assert.ok(!sent[0].message.includes(TRIAL), 'the last 4 of the Aadhaar only');
  // After the 3 months the Regional HR of the site's region gives the OTP (owner, 30 Dec 2026): Majri is WCL.
  assert.deepEqual([sent[0].usernames, asked.request.from], [['viratsingh'], 'Regional HR']);
  await assert.rejects(act(siteHr, {action: 'request', aadhaar: TRIAL, siteId: majri.id, reason: 'Shortage of dumper operators'}), e => e.status === 429, 'one request a minute for a login');
  await assert.rejects(act(siteHr, {action: 'verify', id: asked.request.id, otp: otp === '000000' ? '000001' : '000000'}), e => e.status === 400);
  assert.equal((await pool.query('SELECT wrong FROM hr_candidate_clearances WHERE id=$1', [asked.request.id])).rows[0].wrong, 1, 'a wrong try stays counted');
  await act(siteHr, {action: 'verify', id: asked.request.id, otp});
  assert.equal((await act(siteHr, {action: 'check', aadhaar: TRIAL})).state, 'open');
  await assert.rejects(assertCandidateFree(pool, {aadhaar: TRIAL, siteName: sasti.name, form: 'CMLL23101', now: clock}), e => e.status === 409, 'for that site only');
  assert.equal(await assertCandidateFree(pool, {aadhaar: TRIAL, siteName: majri.name, siteCode: 'WCL-MAJRI', form: 'CMLL23101', actor: 'site.hr', now: clock}), asked.request.id);
  await assert.rejects(assertCandidateFree(pool, {aadhaar: TRIAL, siteName: majri.name, form: 'CMLL23102', now: clock}), e => e.status === 409, 'one form only');
  assert.equal(await assertCandidateFree(pool, {aadhaar: TRIAL, siteName: majri.name, form: 'CMLL23101', now: clock + 60 * DAY}), asked.request.id, 'the same form goes on after the 30 days');
  const audit = (await pool.query("SELECT action,detail::text AS detail FROM hr_audit WHERE kind='candidateBlock' ORDER BY id")).rows;
  assert.deepEqual(audit.map(row => row.action), ['CANDIDATE_OTP_REQUEST', 'CANDIDATE_OTP_ACCEPTED', 'CANDIDATE_CLEARANCE_USED']);
  assert.ok(!audit.some(row => row.detail.includes(TRIAL) || row.detail.includes(otp)), 'neither the Aadhaar nor the OTP is in the audit');

  // Inside the 3 months too (owner, 30 Dec 2026, the same evening): the Directors' OTP opens the failed candidate's form.
  clock += 61_000;
  const early = await act(siteHr, {action: 'request', aadhaar: FAILED, site: majri.name, formKind: 'trial', reason: 'Shortage of operators'});
  assert.deepEqual([sent.at(-1).usernames, early.request.from], [['mohitchadda', 'manishchadda', 'rahulchadda'], 'Directors'], 'inside the 3 months the Directors');
  assert.match(sent.at(-1).message, /still inside the 3 months/); assert.match(sent.at(-1).message, /Valid for 1 hour\./);
  clock += 59 * 60_000;
  await act(siteHr, {action: 'verify', id: early.request.id, otp: sent.at(-1).message.match(/^OTP: (\d{6})$/m)[1]});
  assert.equal(await assertCandidateFree(pool, {aadhaar: FAILED, siteName: majri.name, form: 'TF/2026-27/040', actor: 'site.hr', now: clock}), early.request.id);

  // Taken again: an Active joining form made after the rejection ends the block for good.
  await joining(5, 'CMLL23101', 'Sample Trial', TRIAL, 'ACTIVE');
  assert.equal(await state(TRIAL, clock + 5 * DAY), 'free');

  // As many joined employees and approvals as the live database holds and more: the list must still answer inside the
  // 5 seconds a statement gets (30 Dec 2026: the first release read every employee with its approvals in one statement,
  // and the live tab said "Unable to complete the request").
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
    SELECT gen_random_uuid(),'employees','BULK'||n,'Bulk '||n,jsonb_build_object('siteId',$1::text,'officeData',jsonb_build_object('Aadhaar No. *',(300000000000+n)::text)),'ACTIVE','test','test' FROM generate_series(1,6000) n`, [majri.id]);
  await pool.query(`INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,stage,state,requested_by,history)
    SELECT gen_random_uuid(),e.id,'[]','{}',1,s.state,'test','[]' FROM hr_records e CROSS JOIN (VALUES('APPROVED'),('RESUBMITTED'),('REJECTED')) s(state) WHERE e.kind='employees' AND e.code LIKE 'BULK%'`);
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
    SELECT gen_random_uuid(),'trialForms','TFB/'||n,'Bulk trial '||n,jsonb_build_object('stage','CLEARED','site','Majri OB','fields',jsonb_build_object('Result','PASS','Aadhaar no.',(300000000000+n)::text),'history','[]'::jsonb),'ACTIVE','test','test' FROM generate_series(1,3000) n`);
  const began = Date.now();
  assert.equal((await api.candidateBlock(director)).rows.length, 4, 'the bulk employees were never rejected, so they are not listed');
  assert.ok(Date.now() - began < 4000, `the list took ${Date.now() - began} ms`);
  assert.equal(await state(TRIAL, clock + 5 * DAY), 'free');

  // The list: the login's own sites; a Director sees all and marks the joining form nobody gave a kind.
  const mine = await api.candidateBlock(siteHr);
  assert.deepEqual(mine.rows.map(row => [row.name, row.status]).sort(), [['Sample Failed', 'open'], ['Sample Sent Back', 'notblocked'], ['Sample Trial', 'taken']]);
  assert.equal(mine.canMark, false);
  assert.ok(![TRIAL, FAILED, SENT_BACK].some(number => JSON.stringify(mine).includes(number)), 'no full Aadhaar reaches the browser');
  const all = await api.candidateBlock(director);
  assert.equal(all.rows.length, 4); assert.equal(all.canMark, true);
  await assert.rejects(act(siteHr, {action: 'mark', id: id(3)}), e => e.status === 403);
  const marked = await act(director, {action: 'mark', id: id(3)});
  assert.equal(marked.until, '2027-03-14', 'counted from the day it was rejected');
  assert.equal(await state(SENT_BACK), 'blocked');
  await assert.rejects(act(director, {action: 'mark', id: id(3)}), e => e.status === 409);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('a rejected candidate waits 3 months and is then taken again only with the Directors\' or Regional HR\'s OTP', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 120000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const setup = new pg.Pool({max: 1});
  await setup.query('DROP SCHEMA IF EXISTS candidate_block_test CASCADE; CREATE SCHEMA candidate_block_test'); await setup.end();
  const pool = new pg.Pool({max: 5, statement_timeout: 5000, query_timeout: 6000, options: '-c search_path=candidate_block_test'});
  try { await candidateBlockScenario(pool); } finally { await pool.end(); }
});

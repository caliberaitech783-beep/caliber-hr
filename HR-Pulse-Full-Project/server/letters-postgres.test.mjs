import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createLetters} from './letters.mjs';

/* Official Correspondence (owner, 2 Jan 2027) on a real PostgreSQL (CI's disposable service, never production): issue, the history and
   its site rule, bulk with lines left out, drafts of a suspension, reply, withdrawal, the register and the letters a PC kept. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (actor, site = '') => ({actor, permissions: {hrDesktopAccess: ['Employee Master'], site}});
const q = text => new URLSearchParams(text);
const html = {employee: '<div class="to">To, <b>A</b></div>', office: '<div class="to">Office</div>'};
const letter = (type, employeeId, employeeName, ref, more = {}) => ({type, employeeId, employeeName, ref, date: '2027-01-02', charges: [{misconduct: 'Negligence of duty', date: '2026-12-30', details: 'you slept'}], replyWithin: 2, details: {letterType: type}, html, ...more});

export async function lettersScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now())`);
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8'), at = changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number');
  await pool.query(changes.slice(at, changes.indexOf('$fn$;', at) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8'), schema = attendance.slice(attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_letter_batch_no'), attendance.indexOf(';', attendance.indexOf('hr_letters_batch ON')) + 1);
  await pool.query(schema); await pool.query(schema);
  for (const [n, code, name] of [[1, 'WCL-MAJRI', 'Majri OC'], [2, 'NCL-JAYANT', 'Jayant OB East']]) await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites',$2,$3,'{}','ACTIVE','t','t')", [id(n), code, name]);
  const line = (n, site, employeeId, name, data = {}) => pool.query('INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [id(n), 'k' + n, id(site), site === 1 ? 'WCL-MAJRI' : 'NCL-JAYANT', site === 1 ? 'Majri OC' : 'Jayant OB East', name, JSON.stringify({employeeId, status: 'ACTIVE', region: 'WCL', designation: 'Helper', department: 'Operations', ...data}), 't']);
  await line(10, 1, 'CMPL10001', 'Ramesh Kumar', {sources: [{fields: [['DOJ', '01/05/2019'], ['GENDER', 'MALE']]}]});
  await line(11, 1, 'CMLL10002', 'Sunita Devi', {sources: [{fields: [['GENDER', 'FEMALE']]}]});
  await line(12, 1, 'CMLL10003', 'Left Person', {status: 'LEFT'});
  await line(13, 2, 'CMLL20001', 'Jayant Person');
  await line(14, 1, 'CMLL10004', 'One Man'); await line(15, 2, 'CMLL10004', 'Other Woman');
  await line(16, 1, 'CMLL10005', 'No Letter');
  const service = createLetters(pool, {today: () => '2027-01-02'}), majri = P('majrihr', 'WCL-MAJRI'), jayant = P('jayanthr', 'NCL-JAYANT'), head = P('head');
  const refused = (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });
  const issue = (profile, l, more = {}) => service.letterAction(profile, {action: 'issue', letter: l, ...more});
  const person = async (profile, code) => service.letters(profile, q(`view=person&employee=${code}`));

  /* One letter, and what is refused */
  const first = (await issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'CML/HR/SCN/2026-27/10001-1'))).letter;
  assert.deepEqual([first.status, first.employeeId, first.date, first.replyWithin, first.charges[0].misconduct], ['ISSUED', 'CMLL10001', '2027-01-02', 2, 'Negligence of duty']);
  await refused(issue(majri, letter('SCN', 'CMPL10001', 'Ramesh Kumar', first.ref)), /already been issued/, 409);
  await refused(issue(majri, letter('SCN', 'CMLL20001', 'Jayant Person', 'X-1')), /outside your login/, 403);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'X-1', {date: '2027-01-03'})), /future/);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'X-1', {date: '2026-12-25'})), /more than 7 days/);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'X-1', {date: '2027-01-01'})), /backdating/);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'X-1', {html: {employee: '<img src=x onerror=a>', office: 'x'}})), /cannot be kept/);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', 'X-1', {details: {editedCore: '<script>a</script>'}})), /hand-edited/);
  await refused(issue(majri, letter('SUS', 'CMLL10001', 'Ramesh Kumar', 'X-1')), /must be approved/, 409);
  await refused(issue(majri, letter('SCN', 'CMLL10004', 'Somebody Else', 'X-1')), /two people/, 409);
  const unknown = (await issue(majri, letter('WRN', 'CMLL99999', 'Typed By Hand', 'CML/HR/WRN/2026-27/99999-1'))).letter;
  assert.equal(unknown.employeeName, 'Typed By Hand');

  /* The history, by site */
  const ramesh = await person(majri, 'cmpl010001');
  assert.deepEqual([ramesh.person.employeeId, ramesh.person.salutation, ramesh.letters.length, ramesh.taken], ['CMLL10001', 'Mr.', 1, [first.ref]]);
  assert.match(ramesh.person.sourceValues.JOININGDATE, /2019/);
  await refused(person(jayant, 'CMLL10001'), /outside your login/, 403);
  await refused(service.letters(jayant, q(`view=letter&id=${first.id}`)), /outside your login/, 403);
  assert.equal((await service.letters(head, q(`view=letter&id=${first.id}`))).html.employee, html.employee);
  await refused(service.letters(jayant, q(`view=letter&id=${unknown.id}`)), /outside your login/, 403);
  assert.equal((await service.letters(majri, q(`view=letter&id=${unknown.id}`))).ref, unknown.ref);

  /* The check of a file */
  const check = await service.letterCheck(majri, {ids: ['CMLL10001', '10003', 'CMLL20001', 'CMLL10004', 'CMLL77777', 'abc']});
  assert.deepEqual(Object.entries(check.people).map(([n, p]) => [n, p.problem, p.letters.length]), [['10001', '', 1], ['10003', '', 0], ['10004', 'This Employee ID belongs to two people in Employee Master', 0], ['20001', 'This employee is at a site outside your login', 0], ['77777', 'Not found in Employee Master', 0]]);
  assert.equal(check.people['10003'].person.left, true);
  await refused(service.letterCheck(majri, {ids: Array(201).fill('1')}), /1 to 200/);

  /* Bulk: what cannot be issued is named, the rest is one batch */
  const bulk = await service.letterAction(majri, {action: 'bulk', file: 'notices.xlsx', letters: [letter('WRN', 'CMLL10001', 'Ramesh Kumar', 'CML/HR/WRN/2026-27/10001-1'), letter('WRN', 'CMLL10002', 'Sunita Devi', 'CML/HR/WRN/2026-27/10002-1'),
    letter('WRN', 'CMLL10003', 'Left Person', 'R3'), letter('WRN', 'CMLL20001', 'Jayant Person', 'R4'), letter('WRN', 'CMLL10001', 'Ramesh Kumar', 'R5'), letter('WRN', 'CMLL10005', 'Wrong Name', 'R6')]});
  assert.deepEqual([bulk.batch, bulk.saved.map(l => l.employeeId), bulk.refused.map(r => r.employeeId).sort()], ['LB/26-27/0001', ['CMLL10001', 'CMLL10002'], ['CMLL10001', 'CMLL10003', 'CMLL10005', 'CMLL20001']]);
  /* The signature is sent once, named in each letter and put back; a ref. no. is used once in a batch; a name in Hindi is not compared */
  const signature = 'data:image/png;base64,iVBORw0KGgo=', signed = {html: {employee: '<img src="hr-picture-signature" alt="Signature">', office: '<div>x</div>'}};
  const pictured = await service.letterAction(majri, {action: 'bulk', pictures: {signature}, letters: [letter('ABS', 'CMLL10001', 'रमेश कुमार', 'T-1', {...signed, details: {letterType: 'ABS', signatureImg: 'hr-picture-signature'}}), letter('ABS', 'CMLL10002', 'Sunita Devi', 'T-1')]});
  assert.equal(pictured.saved.length, 1); assert.match(pictured.refused[0].message, /twice in the batch/);
  const whole = await service.letters(majri, q(`view=letter&id=${pictured.saved[0].id}`));
  assert.ok(whole.html.employee.includes(`src="${signature}"`)); assert.equal(whole.details.signatureImg, signature);
  await pool.query('DELETE FROM hr_letters WHERE id=$1', [pictured.saved[0].id]);await pool.query("SELECT setval('hr_letter_batch_no',1)");
  await refused(service.letterAction(majri, {action: 'bulk', pictures: {signature: 'javascript:x'}, letters: [letter('ABS', 'CMLL10001', 'Ramesh Kumar', 'T-2')]}), /PNG or JPG/);
  await refused(service.letterAction(majri, {action: 'bulk', letters: [letter('WRN', 'CMLL10001', 'a', 'b'), letter('SCN', 'CMLL10002', 'a', 'c')]}), /one letter type/);
  assert.equal((await service.letters(majri, q('view=batch&batch=LB/26-27/0001'))).letters.length, 2);
  await refused(service.letters(jayant, q('view=batch&batch=LB/26-27/0001')), /not found/, 404);

  /* A suspension in bulk is a draft; the single form issues it, approved, and the draft goes */
  const sus = await service.letterAction(majri, {action: 'bulk', letters: [letter('SUS', 'CMLL10002', 'Sunita Devi', 'ignored')]});
  assert.deepEqual([sus.draft, sus.saved[0].status, sus.saved[0].ref], [true, 'DRAFT', '']);
  assert.equal((await person(majri, 'CMLL10002')).letters.length, 1);
  const approved = letter('SUS', 'CMLL10002', 'Sunita Devi', 'CML/HR/SUS/2026-27/10002-1', {details: {approval: 'Approved', approverName: 'Mr. Director'}});
  const issued = (await issue(majri, approved, {draftId: sus.saved[0].id})).letter;
  assert.deepEqual([issued.batch, issued.status], ['LB/26-27/0002', 'ISSUED']);
  await refused(issue(majri, {...approved, ref: 'again'}, {draftId: sus.saved[0].id}), /already issued or discarded/, 409);

  /* Reply and withdrawal */
  const act = (profile, action, more) => service.letterAction(profile, {action, id: first.id, ...more});
  await refused(act(jayant, 'reply', {replyStatus: 'No reply received'}), /outside your login/, 403);
  await refused(act(majri, 'reply', {replyStatus: 'Reply received – satisfactory', replyDate: '2027-01-05'}), /reply date/);
  await act(majri, 'reply', {replyStatus: 'Reply received – satisfactory', replyDate: '2027-01-02'});
  await refused(act(majri, 'withdraw', {reason: 'no'}), /5 letters/);
  await act(majri, 'withdraw', {reason: 'Issued to the wrong person'});
  await refused(act(majri, 'withdraw', {reason: 'Issued to the wrong person'}), /already withdrawn/, 409);
  const after = (await person(majri, '10001')).letters.find(l => l.id === first.id);
  assert.deepEqual([after.withdrawn, after.withdrawReason, after.withdrawnOn, after.replyStatus], [true, 'Issued to the wrong person', '2027-01-02', 'Reply received – satisfactory']);
  await refused(issue(majri, letter('SCN', 'CMLL10001', 'Ramesh Kumar', first.ref)), /already been issued/, 409);

  /* The register */
  const reg = await service.letters(majri, q(''));
  assert.deepEqual([reg.letters.length, reg.drafts.length, reg.sites.map(s => s.code)], [5, 0, ['WCL-MAJRI']]);
  assert.deepEqual((await service.letters(jayant, q(''))).letters, []);
  assert.deepEqual((await service.letters(majri, q(`view=none&site=${id(1)}`))).people.map(p => p.employeeId).sort(), ['CMLL10004', 'CMLL10005']);
  await refused(service.letters(majri, q(`view=none&site=${id(2)}`)), /site of your login/);

  /* A PC's own letters, sent twice: kept once, old numbers may repeat */
  const old = {key: 'CML/HR/WRN/2025-26/0001-1|2026-03-04T05:06:07.000Z', record: {...letter('WRN', 'CMLL10001', 'Ramesh Kumar', 'CML/HR/WRN/2025-26/0001-1', {date: '2026-03-04', issuedAt: '2026-03-04T05:06:07.000Z'}), html: {office: 'kept'}}, withdrawal: {withdrawn: true, withdrawnOn: '2026-03-05', withdrawReason: 'Mistake'}, emails: [{to: 'a@b.c', on: '2026-03-04T06:00:00Z'}]};
  const twin = {...old, key: 'CML/HR/WRN/2025-26/0001-1|2026-04-04T05:06:07.000Z', withdrawal: undefined, record: {...old.record, employeeId: 'CMLL10002', employeeName: 'Sunita Devi'}};
  const away = {...old, key: 'away|2026-04-04', record: {...old.record, employeeId: 'CMLL20001', employeeName: 'Jayant Person'}};
  const sent = await service.letterAction(majri, {action: 'import', letters: [old, twin, away]});
  assert.deepEqual([sent.done, sent.held.map(h => h.employeeId)], [[old.key, twin.key], ['CMLL20001']]);
  assert.equal((await service.letterAction(majri, {action: 'import', letters: [old, twin]})).done.length, 2);
  const mine = (await person(majri, '10001')).letters.filter(l => l.imported);
  assert.deepEqual([mine.length, mine[0].withdrawn, mine[0].withdrawReason, mine[0].emails[0].to, new Date(mine[0].issuedAt).toISOString()], [1, true, 'Mistake', 'a@b.c', '2026-03-04T05:06:07.000Z']);

  const counts = Object.fromEntries((await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='letters' GROUP BY 1")).rows.map(r => [r.action, r.n]));
  assert.deepEqual(counts, {ISSUE: 6, DRAFT: 1, UPDATE: 1, CANCEL: 1, IMPORT: 2});
}

test('Official Correspondence on PostgreSQL: issue, bulk, drafts, history, register, a PC’s letters', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=letters_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS letters_test CASCADE;CREATE SCHEMA letters_test');
    await lettersScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS letters_test CASCADE').catch(() => {});
    await pool.end();
  }
});

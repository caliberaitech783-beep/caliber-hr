import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createProbation} from './probation.mjs';
import {HR_STATUS} from './probation-rules.mjs';

/* Probation Evaluation (owner, 23 Dec 2026) on a real PostgreSQL (CI's disposable service, never production): the
   Employee Master lookup, a draft, a submit, the route (the site's PM as HOD, then a Director, on the page and on Telegram),
   HR closing it, the next evaluation after an extension, an office's picked HOD, and what is refused. */
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HR = (actor, site) => ({actor, permissions: {hrDesktopAccess: ['Employee Master'], ...(site ? {site} : {})}});
const APPROVER = actor => ({actor, permissions: {hrDesktopAccess: []}});
const q = text => new URLSearchParams(text);

/** Runs the whole flow on a pool (pg.Pool, or anything with query / connect). Exported for a local run on PGlite. */
export async function probationScenario(pool) {
  await pool.query(`CREATE TABLE hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text NOT NULL,name text NOT NULL,
     data jsonb NOT NULL,status text NOT NULL,version integer NOT NULL DEFAULT 1,created_by text NOT NULL,updated_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(kind,code));
    CREATE TABLE hr_employee_master_register(id uuid PRIMARY KEY,import_key text NOT NULL UNIQUE,site_id uuid NOT NULL,
     site_code text NOT NULL,site_name text NOT NULL,name text NOT NULL,data jsonb NOT NULL,created_by text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1);
    CREATE TABLE hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,
     record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE hr_telegram_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_key text NOT NULL,actor text NOT NULL,message text NOT NULL,
     bot text NOT NULL,markup jsonb,files jsonb,UNIQUE(event_key,actor))`);
  const changes = await readFile(new URL('./employee-changes-schema.sql', import.meta.url), 'utf8');
  await pool.query(changes.slice(changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number'), changes.indexOf('$fn$;', changes.indexOf('CREATE OR REPLACE FUNCTION hr_employee_number')) + 5));
  const register = await readFile(new URL('./employee-register-query-schema.sql', import.meta.url), 'utf8');
  await pool.query(register.slice(0, register.indexOf('CREATE INDEX CONCURRENTLY')));
  const attendance = await readFile(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  await pool.query(attendance.slice(attendance.indexOf('CREATE SEQUENCE IF NOT EXISTS hr_probation_form_no')));

  for (const [n, code, name] of [[1, 'WCL-MAJRI', 'Majri OC'], [2, 'WCL-SASTI', 'Sasti OC'], [3, 'CMLL-CO', 'Nagpur Corporate Office']])
    await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites',$2,$3,'{}','ACTIVE','t','t')", [id(n), code, name]);
  // Approval Master › Hierarchy: Majri's Project Manager is the HOD of its evaluations; Sasti has none set.
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'joiningHierarchies','WCL-MAJRI','Majri',$2,'ACTIVE','t','t')",
    [id(5), JSON.stringify({steps: [{label: 'HR Manager', approvers: ['majri-hr']}, {label: 'Project Manager', approvers: ['MajriPM']}]})]);
  const line = (n, site, name, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,'t')`, [id(n), 'k' + n, id(site), ['WCL-MAJRI', 'WCL-SASTI', 'CMLL-CO'][site - 1], ['Majri OC', 'Sasti OC', 'Nagpur Corporate Office'][site - 1], name, JSON.stringify({status: 'ACTIVE', ...data})]);
  await line(10, 1, 'Ramesh Kumar', {employeeId: 'CMPL1001', designation: 'Dumper Operator', department: 'Operations', joiningDate: '2026-05-25', reportingTo: 'S. K. Mishra'});
  await line(11, 1, 'S. K. Mishra', {employeeId: 'CMLL201', designation: 'Site Supervisor'});
  await line(12, 2, 'P. Nayak', {employeeId: 'CMLL102', designation: 'Head – Logistics', department: 'Logistics', joiningDate: '2026-07-01'});
  await line(13, 1, 'Gone Person', {employeeId: 'CMLL1005', status: 'LEFT'});
  await line(14, 1, 'No Date', {employeeId: 'CMLL1006', designation: 'Helper', department: 'Mining'});
  await line(15, 1, 'Twice', {employeeId: 'CMLL1007'});
  await line(16, 1, 'Twice Again', {employeeId: 'CMLL1007'});
  await line(17, 3, 'Office Person', {employeeId: 'CMLL1010', designation: 'Accountant', department: 'Accounts', joiningDate: '2026-07-01'});

  const closed = [];
  const service = createProbation(pool, {today: () => '2026-12-23', closeMessages: async (_pool, input) => { closed.push(input); }});
  const outbox = async actor => (await pool.query('SELECT message,markup FROM hr_telegram_outbox WHERE actor=$1 ORDER BY id', [actor])).rows;
  const refused = async (work, pattern, status) => assert.rejects(work, error => { assert.match(error.message, pattern); if (status) assert.equal(error.status, status); return true; });
  const majri = HR('majri-hr', 'WCL-MAJRI'), sasti = HR('sasti-hr', 'WCL-SASTI'), head = HR('ho-hr');
  const save = (profile, input) => service.probationAction(profile, {action: 'save', ...input});

  /* Lookup: the employee at the login's sites; an approver anywhere, name and designation only */
  const found = await service.probation(majri, q('find=cmll1001&kind=employee'));
  assert.deepEqual(found.person, {employeeId: 'CMLL1001', name: 'Ramesh Kumar', site: 'Majri OC', department: 'Operations', designation: 'Dumper Operator', status: 'ACTIVE', left: false,
    joiningDate: '2026-05-25', reportingTo: 'S. K. Mishra'});
  assert.deepEqual([found.extensions, found.open, found.hod.logins], [[], null, ['majripm']]);
  await refused(service.probation(sasti, q('find=CMLL1001&kind=employee')), /not in Employee Master, or is outside your sites/, 404);
  await refused(service.probation(majri, q('find=CMLL1007&kind=employee')), /more than one line/, 409);
  assert.deepEqual((await service.probation(majri, q('find=CMLL102&kind=hod'))).person, {employeeId: 'CMLL102', name: 'P. Nayak', designation: 'Head – Logistics'});
  assert.equal((await service.probation(majri, q('find=CMLL999&kind=hr'))).found, false);
  assert.match((await service.probation(majri, q('find=CMLL1007&kind=hr'))).reason, /different names/);

  /* Draft: not checked; Employee Master's details win over what was typed */
  const draft = (await save(majri, {submit: false, fields: {employeeId: 'cmpl1001', employeeName: 'Typed Wrong', location: 'Elsewhere', dateOfJoining: '2020-01-01', progressInWork: '4', junk: 'x'}})).evaluation;
  assert.deepEqual([draft.no, draft.status, draft.name, draft.site, draft.total, draft.finalStatus, draft.version], ['PE/26-27/0001', 'DRAFT', 'Ramesh Kumar', 'Majri OC', 4, 'Draft', 1]);
  assert.deepEqual([draft.fields.employeeName, draft.fields.location, draft.fields.dateOfJoining, draft.fields.employeeId, 'junk' in draft.fields], ['Ramesh Kumar', 'Majri OC', '2026-05-25', 'CMLL1001', false]);
  assert.equal((await service.probation(majri, q('find=CMLL1001&kind=employee'))).open.no, 'PE/26-27/0001');
  await refused(save(majri, {submit: false, fields: {employeeId: 'CMLL1001'}}), /already in progress \(PE\/26-27\/0001\)/, 409);
  await refused(save(majri, {submit: false, fields: {employeeId: 'CMLL1005'}}), /is LEFT in Employee Master/, 409);
  await refused(save(sasti, {id: draft.id, version: 1, submit: false, fields: {employeeId: 'CMLL1001'}}), /not in Employee Master, or is outside your sites/, 404);

  /* Submit: every rule holds; the server works out the score, the dates and the stage, and asks the site's PM as HOD */
  const fields = {...draft.fields, probationMonths: '6', appraiserEmpId: 'CMLL201', appraiserName: 'S. K. Mishra', extendedEarlier: 'No', disciplinary: 'None', training: 'Completed',
    progressInWork: '3', abilityToLearn: '3', initiativeDisplayed: '2', communicationSkill: '2', behaviourConduct: '3', punctualityRegularity: '2',
    remarks: 'Needs more time on the dumper.', recommendation: 'Extend', extensionPeriod: '3'};
  await refused(save(majri, {id: draft.id, version: 1, submit: true, fields}), /Select the reason for extension\./);
  fields.extensionReason = 'Needs more time to assess';
  await refused(save(majri, {id: draft.id, version: 7, submit: true, fields}), /changed by someone else/, 409);
  // What is typed into the HOD's boxes is never kept: only the HOD's own decision writes them.
  const sent = await save(majri, {id: draft.id, version: 1, submit: true, fields: {...fields, hodDecision: 'Approved', hodName: 'Me Myself'}});
  const open = sent.evaluation;
  assert.deepEqual([open.status, open.total, open.recommendation, open.finalDecision, open.finalStatus, open.dueDate, open.submittedBy, open.version, open.waiting, open.waitingWith, open.canDecide, open.fields.hodDecision],
    ['OPEN', 15, 'Extend', '', 'Pending HOD approval', '2026-11-24', 'majri-hr', 2, 'hod', ['majripm'], false, '']);
  assert.deepEqual(sent.sentTo, ['majripm']);
  const asked = await outbox('majripm');
  assert.equal(asked.length, 1);
  assert.match(asked[0].message, /PROBATION EVALUATION – HOD APPROVAL\nPE\/26-27\/0001 · Ramesh Kumar \(CMLL1001\) · Majri OC\nDumper Operator\nScore 15 \/ 24 · suggested: Extend probation\nAppraiser \(S\. K\. Mishra\) recommends: Extend probation by 3 months/);
  assert.equal(asked[0].markup.inline_keyboard[0][0].callback_data, `pe:a:${open.id}:H:1`);
  await refused(save(majri, {id: open.id, version: 2, submit: false, fields}), /already submitted/, 409);
  await refused(save(majri, {id: open.id, version: 2, submit: true, fields: {...fields, employeeId: 'CMLL1006'}}), /employee of a saved evaluation cannot be changed/, 409);
  await refused(service.probationAction(majri, {action: 'delete', id: open.id}), /Only a draft can be deleted/, 409);
  // HR cannot verify before the approvals.
  await refused(save(majri, {id: open.id, version: 2, submit: true, fields: {...fields, hrStatus: HR_STATUS[1]}}), /HR can verify only after all required approvals/);

  /* Who decides: the HOD of the route (or a Director), never the one who submitted, nobody else */
  const decide = (profile, input) => service.probationAction(profile, {action: 'decide', id: open.id, ...input});
  await refused(decide(majri, {decision: 'Approved'}), /You submitted PE\/26-27\/0001/, 403);
  await refused(decide(sasti, {decision: 'Approved'}), /No such probation evaluation/, 404);
  await refused(decide(APPROVER('someone'), {decision: 'Approved'}), /No such probation evaluation/, 404);
  await refused(decide(head, {decision: 'Approved'}), /waiting for the HOD: majripm\. You are not listed/, 403);
  await refused(decide(APPROVER('majripm'), {decision: 'Sent back'}), /why it is sent back/);
  await refused(decide(APPROVER('majripm'), {decision: 'Changed recommendation', remarks: 'Too early'}), /revised recommendation/);
  await refused(decide(APPROVER('majripm'), {step: 'director', decision: 'Approved'}), /waiting for the HOD, not the Director/, 409);
  // The PM has no Employee Master menu: it sees only what it is on, and decides there.
  const pmList = await service.probation(APPROVER('majripm'), q(''));
  assert.deepEqual([pmList.approverOnly, pmList.evaluations.map(e => [e.no, e.canDecide])], [true, [['PE/26-27/0001', true]]]);
  assert.equal((await service.probation(APPROVER('majripm'), q('id=' + open.id))).evaluation.fields.remarks, 'Needs more time on the dumper.');
  await refused(service.probation(APPROVER('majripm'), q('find=CMLL1001&kind=employee')), /Employee Master access/, 403);
  await refused(save(APPROVER('majripm'), {submit: false, fields: {employeeId: 'CMLL1006'}}), /Employee Master access/, 403);
  const ready = (await decide({...APPROVER('majripm'), name: 'Majri PM'}, {step: 'hod', version: 2, decision: 'Approved'})).evaluation;
  assert.deepEqual([ready.status, ready.finalDecision, ready.finalStatus, ready.effectiveDate, ready.waiting, ready.fields.hodName, ready.fields.hodDesignation, ready.fields.hodDate, ready.submittedBy],
    ['OPEN', 'Extend', 'Ready for HR', '2026-11-25', '', 'Majri PM', 'HOD', '2026-12-23', 'majri-hr']);
  assert.match((await outbox('majri-hr')).at(-1).message, /APPROVED – READY FOR HR[\s\S]*HOD \(Majri PM\): Approved[\s\S]*Final decision: Extend probation by 3 months from 25-11-2026 · Extension letter\nApproved by majripm/);
  assert.match(closed.at(-1).note, /✅ Approved by majripm \(HOD\)/);
  await refused(decide(APPROVER('majripm'), {decision: 'Approved'}), /not waiting for an approval: Ready for HR/, 409);

  /* HR verifies on the same form; "Verified" closes it */
  const hod = ready.fields;
  await refused(save(head, {id: open.id, version: 3, submit: true, fields: {...hod, hrStatus: HR_STATUS[0]}}), /Enter the letter ref\. no\./);
  const done = (await save(head, {id: open.id, version: 3, submit: true, fields: {...hod, hrStatus: HR_STATUS[0], letterRef: 'HR/EXT/014', hrName: 'M. Behera'}})).evaluation;
  assert.deepEqual([done.status, done.statusText, done.version, done.fields.hodDecision], ['CLOSED', 'Closed', 4, 'Approved']);
  await refused(save(head, {id: open.id, version: 4, submit: true, fields: hod}), /verified by HR and closed/, 409);

  /* The next evaluation of the same person knows of the extension */
  const again = await service.probation(majri, q('find=CMLL1001&kind=employee'));
  assert.deepEqual([again.extensions, again.open, again.hod], [[{from: '2026-11-25', to: '2027-02-24'}], null, {office: false, logins: ['majripm'], choices: []}]);
  const second = (await save(majri, {submit: false, fields: {employeeId: 'CMLL1001'}})).evaluation;
  assert.equal(second.no, 'PE/26-27/0002');

  /* A termination: HOD on Telegram, then a Director; sent back, it starts again at the HOD */
  const term = {employeeId: 'CMLL1006', dateOfJoining: '2026-07-01', probationMonths: '3', appraiserEmpId: 'CMLL201', appraiserName: 'S. K. Mishra', extendedEarlier: 'No', disciplinary: 'None', training: 'Completed',
    progressInWork: '2', abilityToLearn: '2', initiativeDisplayed: '1', initiativeDisplayedComment: 'Waits to be told', communicationSkill: '2', behaviourConduct: '2', punctualityRegularity: '1',
    punctualityRegularityComment: 'Late on most days', remarks: 'Not fit for the work.', recommendation: 'Terminate', terminationReason: 'Not fit for the role', lastWorkingDate: '2026-12-31'};
  const t1 = (await save(majri, {submit: true, fields: term})).evaluation;
  assert.deepEqual([t1.no, t1.fields.dateOfJoining, t1.finalStatus], ['PE/26-27/0003', '2026-07-01', 'Pending HOD approval']);   // no date in Employee Master: the typed one is kept
  assert.match((await service.probationTap('majri-hr', `pe:a:${t1.id}:H:1`)).text, /No such probation evaluation/);   // not on the route
  assert.match((await service.probationTap('majripm', `pe:a:${t1.id}:H:1`)).text, /approved\. Sent to the Director\./);
  assert.match((await service.probationTap('majripm', `pe:a:${t1.id}:H:1`)).text, /Already decided: Approved by majripm/);
  const forDirector = await outbox('mohitchadda');
  assert.match(forDirector.at(-1).message, /DIRECTOR APPROVAL[\s\S]*HOD \(majripm\): Approved/);
  assert.equal((await outbox('rahulchadda')).length, 1);
  const confirm = await service.probationTap('mohitchadda', `pe:s:${t1.id}:D:2`);
  assert.equal(confirm.markup.inline_keyboard[0][0].callback_data, `pe:S:${t1.id}:D:2`);
  assert.match((await service.probationTap('mohitchadda', `pe:S:${t1.id}:D:2`)).text, /sent back\. Sent back by Director\./);
  assert.match((await outbox('majri-hr')).at(-1).message, /SENT BACK[\s\S]*Remark: Sent back on Telegram/);
  const back = (await service.probation(majri, q('id=' + t1.id))).evaluation;
  assert.deepEqual([back.finalStatus, back.waiting, back.fields.directorDecision, back.fields.directorRemarks], ['Sent back by Director', '', 'Sent back', 'Sent back on Telegram']);
  // Submitted again: the earlier decisions are void and the HOD is asked anew; the older message is closed.
  const t2 = (await save(majri, {id: t1.id, version: back.version, submit: true, fields: {...back.fields, remarks: 'Not fit for the work, see the two warnings.'}})).evaluation;
  assert.deepEqual([t2.finalStatus, t2.fields.hodDecision, t2.fields.directorDecision, t2.waitingWith], ['Pending HOD approval', '', '', ['majripm']]);
  assert.match(closed.at(-1).note, /Submitted again by majri-hr/);
  assert.ok(closed.at(-1).except);
  // The HOD changes the recommendation on the page: a first extension needs no Director.
  const changed = (await service.probationAction(APPROVER('majripm'), {action: 'decide', id: t1.id, decision: 'Changed recommendation', recommendation: 'Extend', extensionPeriod: '3', remarks: 'Give him three more months'})).evaluation;
  assert.deepEqual([changed.finalDecision, changed.finalStatus, changed.fields.hodRecommendation], ['Extend', 'Ready for HR', 'Extend']);
  // Changed after it was approved: it goes to the HOD again.
  const edited = (await save(majri, {id: t1.id, version: changed.version, submit: true, fields: {...changed.fields, strengths: 'Honest'}})).evaluation;
  assert.deepEqual([edited.finalStatus, edited.fields.hodDecision], ['Pending HOD approval', '']);
  // A Director may decide at the HOD step.
  assert.equal((await service.probationAction(APPROVER('manishchadda'), {action: 'decide', id: t1.id, decision: 'Approved'})).evaluation.finalStatus, 'Pending Director approval');

  /* An office: HR picks the HOD's login. A site with no Project Manager cannot send one. */
  const office = {...term, employeeId: 'CMLL1010', recommendation: 'Confirm', terminationReason: '', lastWorkingDate: '', progressInWork: '4', abilityToLearn: '4', initiativeDisplayed: '3', initiativeDisplayedComment: '',
    communicationSkill: '3', behaviourConduct: '3', punctualityRegularity: '3', punctualityRegularityComment: ''};
  assert.deepEqual((await service.probation(head, q('find=CMLL1010&kind=employee'))).hod.office, true);
  await refused(save(head, {submit: true, fields: office}), /Choose the HOD who approves/);
  await refused(save(head, {submit: true, fields: office, hod: 'ho-hr'}), /Choose another HOD/);
  const o1 = await save(head, {submit: true, fields: office, hod: 'OfficeHod'});
  assert.deepEqual([o1.sentTo, o1.evaluation.office, o1.evaluation.approval.route.hodPicked], [['officehod'], true, 'officehod']);
  await refused(save(sasti, {submit: true, fields: {...office, employeeId: 'CMLL102'}}), /Set the Site PM \(Project Manager\) of Sasti OC/, 409);

  /* The register: the login's sites; one evaluation with its boxes; a draft is deleted */
  assert.deepEqual((await service.probation(majri, q(''))).evaluations.map(e => e.no).sort(), ['PE/26-27/0001', 'PE/26-27/0002', 'PE/26-27/0003']);
  assert.deepEqual((await service.probation(sasti, q(''))).evaluations, []);
  assert.equal((await service.probation(head, q(''))).evaluations.length, 4);
  const one = (await service.probation(majri, q('id=' + open.id))).evaluation;
  assert.deepEqual([one.no, one.fields.letterRef, one.fields.hodName], ['PE/26-27/0001', 'HR/EXT/014', 'Majri PM']);
  await refused(service.probation(sasti, q('id=' + open.id)), /No such probation evaluation/, 404);
  await refused(service.probationAction(sasti, {action: 'delete', id: second.id}), /No such probation evaluation/, 404);
  assert.deepEqual(await service.probationAction(majri, {action: 'delete', id: second.id}), {deleted: true, no: 'PE/26-27/0002'});
  await refused(service.probationAction(majri, {action: 'dance'}), /Unknown action/);

  /* Reminders: an evaluation nobody touched for 24 hours is told again, once a day, in the day only, to whoever must act */
  const at = text => new Date(text);
  assert.deepEqual(await service.probationReminders(at('2026-12-23T08:00:00+05:30')), {reminded: 0, quiet: true});   // night
  assert.deepEqual(await service.probationReminders(at(new Date().toISOString().slice(0, 10) + 'T12:00:00+05:30')), {reminded: 0, escalated: 0, directors: 0});   // nothing has waited a day
  // Wait four days: the termination waits for a Director, the office confirmation for its HOD; drafts and closed ones are left alone.
  await pool.query("UPDATE hr_probation_evaluations SET saved_at=saved_at-interval '4 days' WHERE status='OPEN'");
  const noon = new Date(new Date().toISOString().slice(0, 10) + 'T12:00:00+05:30'), before = {d: (await outbox('mohitchadda')).length, h: (await outbox('officehod')).length, pm: (await outbox('majripm')).length};
  // Past 3 days the Regional HR is told too, once: Majri's (WCL) for the site, both for the office.
  assert.deepEqual(await service.probationReminders(noon), {reminded: 2, escalated: 2, directors: 0});
  const virat = await outbox('viratsingh'), vinod = await outbox('vinodpinjarkar');
  assert.deepEqual([virat.length, vinod.length], [2, 1]);
  assert.match(virat.find(m => /0003/.test(m.message)).message, /^⚠️ PROBATION EVALUATION WAITING [34] DAYS – FOR THE REGIONAL HR\nPE\/26-27\/0003 · .* \(CMLL1006\) · Majri OC\nWaiting for a Director’s approval, with mohitchadda, manishchadda, rahulchadda\nWaiting since [\s\S]*Please follow it up\.$/);
  assert.match(vinod[0].message, /PE\/26-27\/0004[\s\S]*Waiting for the HOD’s approval, with officehod/);
  assert.equal(virat[0].markup.inline_keyboard.flat().some(b => b.callback_data), false);
  const dMsg = (await outbox('mohitchadda')).at(-1), hMsg = (await outbox('officehod')).at(-1);
  assert.equal((await outbox('mohitchadda')).length, before.d + 1);
  assert.match(dMsg.message, /^⏰ PROBATION EVALUATION WAITING – DIRECTOR APPROVAL\nPE\/26-27\/0003 · .* \(CMLL1006\) · Majri OC\nWaiting since \d\d-\d\d-\d{4} \d\d:\d\d \([34] days\)\nScore \d+ \/ 24 · appraiser recommends: Terminate/);
  assert.match(dMsg.markup.inline_keyboard[0][0].callback_data, new RegExp(`^pe:a:${t1.id}:D:\\d+$`));
  assert.match(hMsg.message, /WAITING – HOD APPROVAL\nPE\/26-27\/0004/);
  assert.equal((await outbox('majripm')).length, before.pm);          // the HOD who already decided is not told
  assert.deepEqual(await service.probationReminders(noon), {reminded: 0, escalated: 0, directors: 0});   // once in 24 hours
  assert.deepEqual(await service.probationReminders(new Date(noon.getTime() + 25 * 3600e3)), {reminded: 2, escalated: 0, directors: 0});   // the Regional HR is not told again for the same wait
  // The reminder's button is the step's own: the Director approves from it, and the submitter is then reminded for HR.
  assert.match((await service.probationTap('mohitchadda', dMsg.markup.inline_keyboard[0][0].callback_data)).text, /approved\. Ready for HR\./);
  assert.match(closed.at(-1).like, new RegExp(`^probation:${t1.id}:ask:`));
  await pool.query("UPDATE hr_probation_evaluations SET saved_at=saved_at-interval '1 day 2 hours',reminded_at=NULL WHERE id=$1", [t1.id]);
  assert.deepEqual(await service.probationReminders(new Date(noon.getTime() + 26 * 3600e3)), {reminded: 1, escalated: 0, directors: 0});
  assert.match((await outbox('majri-hr')).at(-1).message, /^⏰ PROBATION EVALUATION WAITING – HR VERIFICATION\nPE\/26-27\/0003[\s\S]*Final decision: Terminate[\s\S]*HR verifies it/);
  assert.equal((await outbox('majri-hr')).at(-1).markup.inline_keyboard.flat().some(b => b.callback_data), false);
  assert.equal((await pool.query('SELECT reminders FROM hr_probation_evaluations WHERE id=$1', [t1.id])).rows[0].reminders, 3);
  // A new wait of 3 days (now for HR) is told to the Regional HR again.
  await pool.query("UPDATE hr_probation_evaluations SET saved_at=saved_at-interval '4 days',escalated_at=escalated_at-interval '10 days' WHERE id=$1", [t1.id]);   // the earlier telling was before this wait began
  assert.equal((await service.probationReminders(new Date(noon.getTime() + 27 * 3600e3))).escalated, 1);
  assert.match((await outbox('viratsingh')).at(-1).message, /FOR THE REGIONAL HR\nPE\/26-27\/0003[\s\S]*Waiting for HR’s verification, with majri-hr/);

  /* After 7 days of the same wait the Directors are told, once; not when it waits for the Directors themselves */
  const dBefore = (await outbox('rahulchadda')).length;
  await pool.query("UPDATE hr_probation_evaluations SET saved_at=saved_at-interval '8 days',escalated_at=now(),reminded_at=now()+interval '3 days' WHERE status='OPEN'");
  const later = new Date(noon.getTime() + 28 * 3600e3);
  const run = await service.probationReminders(later);
  // PE 0003 waits for HR (majri-hr) and PE 0004 for its HOD: both go to the three Directors.
  assert.deepEqual([run.reminded, run.escalated, run.directors], [0, 0, 2]);
  const dNow = await outbox('rahulchadda');
  assert.equal(dNow.length, dBefore + 2);
  assert.match(dNow.find(m => /0004/.test(m.message)).message, /^⚠️ PROBATION EVALUATION WAITING \d+ DAYS – FOR THE DIRECTORS\nPE\/26-27\/0004 · .*\nWaiting for the HOD’s approval, with officehod\n[\s\S]*the Regional HR was told after 3 days\. Please follow it up\.$/);
  assert.equal(dNow.at(-1).markup.inline_keyboard.flat().some(b => b.callback_data), false);
  assert.equal((await service.probationReminders(later)).directors, 0);
  // Waiting for a Director: they have the daily reminder, so no second message.
  await pool.query("UPDATE hr_probation_evaluations SET final_status='Pending Director approval',escalated_directors_at=NULL WHERE form_no=4");
  assert.equal((await service.probationReminders(later)).directors, 0);
  assert.equal((await outbox('rahulchadda')).length, dBefore + 2);

  const audit = (await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='probation' GROUP BY 1")).rows;
  const count = action => audit.find(a => a.action === action)?.n || 0;
  assert.deepEqual([count('SAVE_DRAFT'), count('SUBMIT'), count('UPDATE'), count('CLOSE'), count('APPROVE'), count('SEND_BACK'), count('CHANGE'), count('DELETE_DRAFT')], [2, 3, 2, 1, 4, 1, 1, 1]);
}

test('probation evaluation on PostgreSQL: lookup, draft, submit, HOD and HR on the same form, closing, the next one', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 60000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const pool = new pg.Pool({max: 5, options: '-c search_path=probation_test,public'});
  try {
    await pool.query('DROP SCHEMA IF EXISTS probation_test CASCADE;CREATE SCHEMA probation_test');
    await probationScenario(pool);
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS probation_test CASCADE').catch(() => {});
    await pool.end();
  }
});

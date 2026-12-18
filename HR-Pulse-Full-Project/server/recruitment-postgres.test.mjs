// Recruitment Management on a real database (owner, 15 Dec 2026): requisition → PM / HOD → Regional HR → Director →
// published → applications → rounds → offer approved by a Director → Final → the posts are filled → closed, the rest
// to the talent pool. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRecruitment,FINAL,OFFER_SENT,OFFER_WAITING,TECH_ROUND} from './recruitment.mjs';

const schema = name => readFile(new URL('./' + name, import.meta.url), 'utf8');
const login = (actor, menus = ['Recruitment Management'], site) => ({actor, name: actor.toUpperCase(), permissions: {application: 'HR', hrDesktopAccess: menus, ...(site ? {site} : {})}});
const sitehr = login('jayantsitehr', ['Recruitment Management'], 'NCL-JAYANT'), pm = login('pmjayant', []), rhr = login('vinodpinjarkar', []);
const director = login('mohitchadda', []), director2 = login('manishchadda', []), majri = login('majrihr', ['Recruitment Management'], 'WCL-MAJRI');

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function recruitmentScenario(pool) {
  const base = (await schema('schema.sql')).split('\n'), later = base.filter(row => /^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row => !later.includes(row)).join('\n'));
  for (const file of ['asset-schema.sql', 'telegram-schema.sql']) await pool.query(await schema(file));
  if (later.length) await pool.query(later.join('\n'));
  await pool.query(await schema('recruitment-schema.sql'));
  await pool.query(await schema('recruitment-schema.sql')); // twice: the server runs it at every start
  const site = (await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code='NCL-JAYANT'")).rows[0];
  assert.ok(site, 'schema.sql adds the Jayant site');
  const hierarchy = {steps: [{label: 'HR Manager', approvers: ['jayantsitehr']}, {label: 'Project Manager', approvers: ['pmjayant']}]};
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'joiningHierarchies','NCL-JAYANT','Jayant',$1,'ACTIVE','t','t')
    ON CONFLICT DO NOTHING`, [JSON.stringify(hierarchy)]);
  await pool.query("UPDATE hr_records SET data=$1,status='ACTIVE' WHERE kind='joiningHierarchies' AND code='NCL-JAYANT'", [JSON.stringify(hierarchy)]);
  const closedMessages = [];
  const service = createRecruitment(pool, {today: () => '2026-12-15', closeMessages: async (p, item) => { closedMessages.push(item); }});
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));
  const act = (profile, input) => service.recruitmentAction(profile, input);
  const list = async profile => (await service.recruitment(profile, new URLSearchParams())).openings;
  const one = async (profile, id) => service.recruitment(profile, new URLSearchParams({opening: id}));
  const outbox = async like => (await pool.query('SELECT actor,message,markup FROM hr_telegram_outbox WHERE event_key LIKE $1 ORDER BY id', [like])).rows;
  const buttons = row => row.markup.inline_keyboard.flat().map(b => b.callback_data || b.url);

  // Raise. A site login may only use its own site; the PM is read from the Hierarchy.
  const form = {siteId: site.id, designation: 'Manager – Mining', department: 'Production', posts: 2, reason: 'New post', needBy: '2027-01-31',
    scheme: 'Non-HPC', salary: '₹85,000 a month', qualification: 'B.E. Mining', experience: '10 years', rounds: ['HR round', 'Director round']};
  await assert.rejects(act(majri, {action: 'create', ...form}), {status: 403});
  const raised = await act(sitehr, {action: 'create', ...form});
  assert.deepEqual([raised.number, raised.waitingFor], ['REQ/26-27/001', 'PM / HOD']);
  assert.equal((await act(sitehr, {action: 'create', ...form, posts: 1})).number, 'REQ/26-27/002', 'numbers run on');
  const asked = await outbox(`recruitment:${raised.id}:ask:0:%`);
  assert.deepEqual(asked.map(r => r.actor), ['pmjayant'], 'only the PM is told, never the sender');
  assert.deepEqual(buttons(asked[0]), [`rc:a:${raised.id}:0`, `rc:r:${raised.id}:0`, 'https://hrpulse.cmll.in/#Recruitment%20Management'], 'Approve / Reject on Telegram');
  assert.deepEqual((await list(majri)).map(o => o.number), [], 'another site sees nothing');

  // Approvals, one step at a time, by the person of the step only.
  let o = (await list(pm)).find(x => x.id === raised.id);
  assert.equal(o.canApprove, true, 'the PM sees it without the menu');
  await assert.rejects(act(rhr, {action: 'approve', id: raised.id, version: o.version}), {status: 404}, 'not yet his step: not even shown');
  await assert.rejects(act(pm, {action: 'approve', id: raised.id, version: o.version + 1}), {status: 409});
  // The PM taps on Telegram: another login's tap changes nothing; Reject asks again; Back; Approve.
  const tap = (who, data) => service.recruitmentTap(who, data);
  assert.match((await tap('vinodpinjarkar', `rc:a:${raised.id}:0`)).text, /not open to your login/);
  assert.equal((await tap('pmjayant', 'rc:a:junk')).text, 'Unknown action.');
  const ask = await tap('pmjayant', `rc:r:${raised.id}:0`);
  assert.deepEqual(ask.markup.inline_keyboard[0].map(b => b.callback_data), [`rc:R:${raised.id}:0`, `rc:b:${raised.id}:0`]);
  assert.deepEqual((await tap('pmjayant', `rc:b:${raised.id}:0`)).markup.inline_keyboard[0].map(b => b.callback_data), [`rc:a:${raised.id}:0`, `rc:r:${raised.id}:0`]);
  assert.equal((await list(sitehr)).find(x => x.id === raised.id).status, 'PENDING', 'asking again rejects nothing');
  assert.equal((await tap('pmjayant', `rc:a:${raised.id}:0`)).text, 'REQ/26-27/001 approved. Sent to the next step.');
  await settle();
  assert.equal(closedMessages.at(-1).like, `recruitment:${raised.id}:ask:0:%`, 'every message of the step loses its buttons');
  assert.match(closedMessages.at(-1).note, /^✅ Approved as PM \/ HOD by pmjayant on .* \(Telegram\)\./);
  assert.equal((await tap('pmjayant', `rc:a:${raised.id}:0`)).text, 'Already decided: Approved as PM / HOD by pmjayant.', 'a second tap does nothing');
  assert.deepEqual((await outbox(`recruitment:${raised.id}:ask:1:%`)).map(r => r.actor), ['vinodpinjarkar']);
  o = (await list(rhr)).find(x => x.id === raised.id);
  await act(rhr, {action: 'approve', id: raised.id, version: o.version});
  o = (await list(director)).find(x => x.id === raised.id);
  assert.deepEqual(o.waitingFor, ['mohitchadda', 'manishchadda', 'rahulchadda']);
  await act(director, {action: 'approve', id: raised.id, version: o.version});
  o = (await list(sitehr)).find(x => x.id === raised.id);
  assert.equal(o.status, 'APPROVED');
  assert.deepEqual((await outbox(`recruitment:${raised.id}:approved:%`)).map(r => r.actor), ['jayantsitehr']);

  // A rejection needs a reason and ends the requisition.
  const second = (await list(pm)).find(x => x.number === 'REQ/26-27/002');
  await assert.rejects(act(pm, {action: 'reject', id: second.id, version: second.version, reason: 'no'}), /at least 5 letters/);
  await act(pm, {action: 'reject', id: second.id, version: second.version, reason: 'Not in this year\'s budget'});
  assert.equal((await list(sitehr)).find(x => x.id === second.id).status, 'REJECTED');

  // Publish: the careers page lists it; nobody can apply before.
  await assert.rejects(service.careersApply({job: 'REQ-26-27-001', name: 'Early Bird', mobile: '9000000001'}, '1'), {status: 409});
  await act(sitehr, {action: 'publish', id: raised.id, version: o.version, channels: ['Naukri.com', 'Bogus']});
  o = (await list(sitehr)).find(x => x.id === raised.id);
  assert.deepEqual([o.status, o.channels], ['OPEN', ['Caliber careers page', 'Naukri.com']]);
  const jobs = await service.careersJobs(new URLSearchParams());
  assert.deepEqual(jobs.jobs.map(j => [j.job, j.status]), [['REQ-26-27-001', 'Open']]);
  assert.equal(JSON.stringify(jobs).includes('jayantsitehr'), false, 'no login or approver on the careers page');

  // Applications: from the careers page and from HR. One mobile once per opening.
  await service.careersApply({job: 'REQ-26-27-001', name: 'Anil Verma', mobile: '9000000001', email: 'anil@example.com'}, '1');
  await assert.rejects(service.careersApply({job: 'REQ-26-27-001', name: 'Anil Again', mobile: '9000000001'}, '1'), {status: 409});
  // A phone's autofill once filled the old off-screen "website" box and the application was dropped: it is kept now.
  await service.careersApply({job: 'REQ-26-27-001', name: 'Arjun Autofill', mobile: '9000000008', website: 'https://example.com'}, '1');
  assert.ok((await pool.query("SELECT 1 FROM hr_recruitment_candidates WHERE mobile='9000000008'")).rows.length, 'an autofilled website box never drops a real application');
  await pool.query("DELETE FROM hr_recruitment_candidates WHERE mobile='9000000008'");
  for (const [name, mobile] of [['Bina Sahu', '9000000002'], ['Chetan Pal', '9000000003'], ['Deepa Rao', '9000000004']]) await act(sitehr, {action: 'addCandidate', openingId: raised.id, name, mobile, source: 'Walk-in'});
  let view = await one(sitehr, raised.id);
  assert.deepEqual(view.stages, ['Applied', 'Shortlisted', TECH_ROUND, 'HR round', 'Director round', OFFER_WAITING, OFFER_SENT, FINAL]);
  const id = name => view.candidates.find(c => c.name === name);
  const move = async (name, extra = {}) => { const c = id(name); const r = await act(sitehr, {action: 'move', openingId: raised.id, candidateId: c.id, version: c.version, ...extra}); view = await one(sitehr, raised.id); return r; };
  assert.equal(id('Anil Verma').source, 'Caliber careers page');

  // Through the rounds to the offer, which waits for a Director; HR cannot send it.
  // The Technical round (owner, 15 Dec 2026): only the site's PM (its HOD) or a Director passes it; then HR's round.
  for (const name of ['Anil Verma', 'Bina Sahu', 'Deepa Rao']) for (let i = 0; i < 2; i++) await move(name);
  assert.deepEqual([id('Anil Verma').stage, id('Anil Verma').interview.hods, id('Anil Verma').interview.sent], [TECH_ROUND, ['pmjayant'], 1]);
  const interviewAsk = await outbox(`recruitment:${raised.id}:interview:${id('Anil Verma').id}:%`);
  assert.deepEqual(interviewAsk.map(r => r.actor), ['pmjayant'], 'the HOD is told, never the sender');
  assert.deepEqual(buttons(interviewAsk[0]).slice(0, 2), [`rc:p:${id('Anil Verma').id}:1`, `rc:f:${id('Anil Verma').id}:1`]);
  await assert.rejects(move('Anil Verma'), /passed only by pmjayant \(HOD\) or a Director/, 'HR cannot move it on');
  await assert.rejects(act(sitehr, {action: 'interview', openingId: raised.id, candidateId: id('Anil Verma').id, result: 'PASS'}), {status: 403});
  assert.equal((await list(pm)).find(x => x.id === raised.id).interviewsMine, 3, 'the PM sees the rounds waiting for him without the menu');
  assert.match((await tap('vinodpinjarkar', `rc:p:${id('Anil Verma').id}:1`)).text, /not open to your login/);
  assert.equal((await tap('pmjayant', `rc:p:${id('Anil Verma').id}:1`)).text, 'Anil Verma passed the Technical round. The HR round is next.');
  await settle();
  assert.equal(closedMessages.at(-1).like, `recruitment:${raised.id}:interview:${id('Anil Verma').id}:%`);
  const due = await outbox(`recruitment:${raised.id}:interviewed:%`);
  assert.deepEqual(due.map(r => r.actor), ['jayantsitehr'], 'HR hears the HR round is due: the site HR Manager, the raiser and the sender (one person here), never the HOD');
  assert.match(due[0].message, /^🗓️ HR round due: Anil Verma\n.*\nMobile: 9000000001\nTechnical round passed by pmjayant/);
  assert.match((await tap('pmjayant', `rc:f:${id('Anil Verma').id}:1`)).text, /^Already decided: Technical round passed by pmjayant/);
  // A Director passes without the menu; a fail on Telegram asks again and takes the candidate out.
  await act(director2, {action: 'interview', openingId: raised.id, candidateId: id('Bina Sahu').id, version: id('Bina Sahu').version, result: 'PASS'});
  const deepa = id('Deepa Rao');
  assert.deepEqual((await tap('pmjayant', `rc:f:${deepa.id}:1`)).markup.inline_keyboard[0].map(b => b.callback_data), [`rc:F:${deepa.id}:1`, `rc:k:${deepa.id}:1`]);
  assert.equal((await tap('pmjayant', `rc:F:${deepa.id}:1`)).text, 'Deepa Rao failed the Technical round.');
  view = await one(sitehr, raised.id);
  assert.deepEqual([id('Bina Sahu').stage, id('Bina Sahu').interview.by, id('Deepa Rao').rejected], ['HR round', 'manishchadda', 'Technical round (HOD): Failed on Telegram']);
  for (const name of ['Anil Verma', 'Bina Sahu']) await move(name);
  assert.equal(id('Anil Verma').stage, 'Director round');
  await assert.rejects(move('Anil Verma', {salary: '₹85,000', joiningDate: '2026-12-01'}), /joining date from today/);
  await move('Anil Verma', {salary: '₹85,000 a month', joiningDate: '2027-01-02'});
  await move('Bina Sahu', {salary: '₹80,000 a month', joiningDate: '2027-01-05'});
  assert.equal(id('Anil Verma').stage, OFFER_WAITING);
  assert.deepEqual(await outbox(`recruitment:${raised.id}:offer%`), [], 'no offer on Telegram (owner, 15 Dec 2026)');
  await assert.rejects(move('Anil Verma'), /A Director approves the offer/);
  await assert.rejects(act(sitehr, {action: 'approveOffer', openingId: raised.id, candidateId: id('Anil Verma').id}), {status: 403});
  assert.equal((await list(director2)).find(x => x.id === raised.id)?.offersWaiting, 2, 'a Director sees the offers without the menu');
  assert.match((await service.recruitmentTap('jayantsitehr', `rc:o:${id('Anil Verma').id}`)).text, /not open to your login/, 'only a Director');
  assert.equal((await service.recruitmentTap('manishchadda', `rc:o:${id('Anil Verma').id}`)).text, 'Offer for Anil Verma approved.');
  await settle();
  assert.equal(closedMessages.at(-1).like, `recruitment:${raised.id}:offer:${id('Anil Verma').id}:%`);
  assert.match((await service.recruitmentTap('rahulchadda', `rc:x:${id('Anil Verma').id}`)).text, /^Already decided: Offer approved by Director by manishchadda/);
  await act(director2, {action: 'approveOffer', openingId: raised.id, candidateId: id('Bina Sahu').id, version: id('Bina Sahu').version});
  assert.deepEqual(await outbox(`recruitment:${raised.id}:offer%`), [], 'an approved offer is not sent on Telegram either');
  view = await one(sitehr, raised.id);
  assert.equal(id('Anil Verma').stage, OFFER_SENT);
  assert.equal(id('Anil Verma').offer.approvedBy, 'manishchadda');

  // Final: the first does not fill both posts; the second does, and the popup comes.
  let moved = await move('Anil Verma');
  assert.deepEqual([moved.stage, moved.finals, moved.filled], [FINAL, 1, false]);
  moved = await move('Bina Sahu');
  assert.deepEqual([moved.finals, moved.posts, moved.filled], [2, 2, true]);
  assert.equal((await list(sitehr)).find(x => x.id === raised.id).filled, true);
  await assert.rejects(act(sitehr, {action: 'keepOpen', id: raised.id, reason: 'x'}), /at least 5 letters/);

  // Close: off the careers page ("Position filled"), Chetan to the talent pool, nobody can apply.
  o = (await list(sitehr)).find(x => x.id === raised.id);
  const closed = await act(sitehr, {action: 'close', id: raised.id, version: o.version});
  assert.equal(closed.pooled, 1);
  view = await one(sitehr, raised.id);
  assert.deepEqual([view.opening.status, id('Chetan Pal').pool], ['CLOSED', true]);
  assert.equal((await service.careersJobs(new URLSearchParams('job=REQ-26-27-001'))).jobs[0].status, 'Position filled');
  await assert.rejects(service.careersApply({job: 'REQ-26-27-001', name: 'Late Comer', mobile: '9000000009'}, '2'), {status: 409});
  await act(sitehr, {action: 'sentToJoining', openingId: raised.id, candidateId: id('Anil Verma').id});
  await assert.rejects(act(sitehr, {action: 'sentToJoining', openingId: raised.id, candidateId: id('Chetan Pal').id}), /Only a Final candidate/);

  // A Final candidate who does not join frees the post; reopen puts the job back.
  await act(sitehr, {action: 'rejectCandidate', openingId: raised.id, candidateId: id('Bina Sahu').id, reason: 'Took another job'});
  o = (await list(sitehr)).find(x => x.id === raised.id);
  assert.equal(o.finals, 1);
  await act(sitehr, {action: 'reopen', id: raised.id, version: o.version, reason: 'One selected candidate did not join'});
  assert.equal((await service.careersJobs(new URLSearchParams())).jobs[0].status, 'Open');

  // Drivers: the vehicle trial needs the Trial Form number to pass.
  const drive = await act(sitehr, {action: 'create', ...form, designation: 'LMV Driver', department: 'Driver', posts: 1});
  for (const who of [pm, rhr, director]) { const x = (await list(who)).find(y => y.id === drive.id); await act(who, {action: 'approve', id: drive.id, version: x.version}); }
  const d = (await list(sitehr)).find(y => y.id === drive.id);
  await act(sitehr, {action: 'publish', id: drive.id, version: d.version});
  await act(sitehr, {action: 'addCandidate', openingId: drive.id, name: 'Dinesh Uike', mobile: '9000000011', licence: 'MH3420110012345'});
  let dv = await one(sitehr, drive.id);
  const step = async extra => { const c = dv.candidates[0]; await act(sitehr, {action: 'move', openingId: drive.id, candidateId: c.id, version: c.version, ...extra}); dv = await one(sitehr, drive.id); };
  // Document check, then the oral / written test (Question Library, 15 Dec 2026), then the vehicle trial.
  await step(); await step();
  assert.equal(dv.candidates[0].stage, 'Oral / written test');
  await step();
  assert.match(dv.candidates[0].history.at(-1).note, /Oral \/ written test: no marks written/);
  assert.equal(dv.candidates[0].stage, 'Vehicle trial');
  // The Trial Form to pick: PASS forms of the opening's site only, name and date, never an identity number.
  const trial = (code, siteName, result, name) => pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'trialForms',$1,$2,$3,'ACTIVE','t','t')",
    [code, name, JSON.stringify({site: siteName, stage: 'APPROVAL', fields: {'Name of candidate': name, Result: result, 'Trial date & time': '2026-12-10T10:00', 'Aadhaar no.': '123412341234'}})]);
  await trial('TF/2026-27/015', 'Jayant OB', 'PASS', 'Dinesh Uike');
  await trial('TF/2026-27/016', 'Jayant OB', 'FAIL', 'Failed Person');
  await trial('TF/2026-27/017', 'Majri OC', 'PASS', 'Other Site Person');
  const picked = await service.recruitment(sitehr, new URLSearchParams({trials: drive.id}));
  assert.deepEqual(picked, {trials: [{number: 'TF/2026-27/015', name: 'Dinesh Uike', on: '2026-12-10'}]}, 'the site\'s passed trials only, no Aadhaar');
  await assert.rejects(service.recruitment(pm, new URLSearchParams({trials: drive.id})), {status: 403}, 'only a login with the menu');
  await assert.rejects(step(), /Trial Form number/);
  await assert.rejects(step({tfNumber: 'TF-15'}), /Trial Form number/);
  await step({tfNumber: 'tf/2026-27/015'});
  assert.deepEqual([dv.candidates[0].stage, dv.candidates[0].tfNumber], ['Medical / VT', 'TF/2026-27/015']);
  assert.equal(dv.candidates[0].interview, null, 'a driver post has no Technical round');

  // An office (Nagpur CO): HR picks the HOD who takes the Technical round, and can change him.
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'sites','CMLL-CO','Nagpur CO','{}','ACTIVE','t','t') ON CONFLICT DO NOTHING");
  const officeSite = (await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code='CMLL-CO'")).rows[0];
  const nagpurhr = login('nagpurhr', ['Recruitment Management'], 'CMLL-CO');
  const office = await act(nagpurhr, {action: 'create', ...form, siteId: officeSite.id, designation: 'Executive', department: 'Administration', posts: 1, rounds: ['Trade test']});
  await pool.query("UPDATE hr_recruitment_openings SET status='OPEN' WHERE id=$1", [office.id]);
  await act(nagpurhr, {action: 'addCandidate', openingId: office.id, name: 'Anoop Paul', mobile: '9000000021'});
  let ov = await one(nagpurhr, office.id);
  assert.deepEqual(ov.stages.slice(2, 5), [TECH_ROUND, 'HR round', 'Trade test']);
  assert.ok(Array.isArray(ov.hodChoices), 'the HOD list for an office');
  const officeMove = async extra => { const c = ov.candidates[0]; const r = await act(nagpurhr, {action: 'move', openingId: office.id, candidateId: c.id, version: c.version, ...extra}); ov = await one(nagpurhr, office.id); return r; };
  await officeMove();
  await assert.rejects(officeMove(), /Choose the HOD/);
  await assert.rejects(officeMove({hod: 'nagpurhr'}), /Choose another HOD/);
  await officeMove({hod: 'DeptHeadNagpur'});
  assert.deepEqual(ov.candidates[0].interview.hods, ['deptheadnagpur']);
  assert.deepEqual((await outbox(`recruitment:${office.id}:interview:%`)).map(r => r.actor), ['deptheadnagpur']);
  const changed = await act(nagpurhr, {action: 'changeHod', openingId: office.id, candidateId: ov.candidates[0].id, hod: 'otherhod'});
  assert.deepEqual(changed.hods, ['otherhod']);
  await settle();
  assert.equal(closedMessages.at(-1).like, `recruitment:${office.id}:interview:${ov.candidates[0].id}:1:%`, 'the first HOD\'s message stops working');
  await assert.rejects(act(login('deptheadnagpur', []), {action: 'interview', openingId: office.id, candidateId: ov.candidates[0].id, result: 'PASS'}), {status: 404});
  ov = await one(nagpurhr, office.id);
  await act(login('otherhod', []), {action: 'interview', openingId: office.id, candidateId: ov.candidates[0].id, version: ov.candidates[0].version, result: 'PASS', remark: 'Good grip on the work'});
  ov = await one(nagpurhr, office.id);
  assert.deepEqual([ov.candidates[0].stage, ov.candidates[0].interview.note], ['HR round', 'Good grip on the work']);
  assert.deepEqual((await outbox(`recruitment:${office.id}:interviewed:%`)).map(r => r.actor), ['nagpurhr'], 'the office HR hears the HR round is due');

  // Running openings take the new rounds at the start of the server (owner: "Apply to them too"): one passed by HR
  // alone goes back to the Technical round; one never asked is asked; a second start changes nothing.
  await pool.query("UPDATE hr_recruitment_openings SET rounds=$2 WHERE id=$1", [office.id, JSON.stringify(['Technical round', 'Trade test'])]);
  const old = await pool.query("UPDATE hr_recruitment_openings SET rounds=$2 WHERE id=$1 RETURNING id", [raised.id, JSON.stringify(['HR round', 'Technical round', 'Director round'])]);
  assert.equal(old.rowCount, 1);
  for (const [name, mobile, stage] of [['Esha Kale', '9000000031', 'Director round'], ['Farid Khan', '9000000032', 'Technical round'], ['Gopal Das', '9000000033', 'Shortlisted']])
    await pool.query("INSERT INTO hr_recruitment_candidates(id,opening_id,name,mobile,stage,added_by) VALUES(gen_random_uuid(),$1,$2,$3,$4,'t')", [raised.id, name, mobile, stage]);
  await pool.query("INSERT INTO hr_recruitment_candidates(id,opening_id,name,mobile,stage,added_by) VALUES(gen_random_uuid(),$1,'Hari Office','9000000034','Trade test','t')", [office.id]);
  assert.deepEqual(await service.alignRecruitmentRounds(), {changed: 2, moved: 3});
  view = await one(sitehr, raised.id);
  assert.deepEqual(view.opening.rounds, [TECH_ROUND, 'HR round', 'Director round']);
  assert.deepEqual(['Esha Kale', 'Farid Khan', 'Gopal Das', 'Anil Verma'].map(n => id(n).stage), [TECH_ROUND, TECH_ROUND, 'Shortlisted', FINAL]);
  assert.deepEqual(id('Esha Kale').interview.hods, ['pmjayant']);
  assert.equal((await outbox(`recruitment:${raised.id}:interview:${id('Esha Kale').id}:%`)).length, 1, 'the site PM is asked');
  ov = await one(nagpurhr, office.id);
  const hari = ov.candidates.find(c => c.name === 'Hari Office');
  assert.deepEqual([hari.stage, hari.interview.chooseHod, ov.candidates.find(c => c.name === 'Anoop Paul').stage], [TECH_ROUND, true, 'HR round'], 'an office waits for HR to pick the HOD');
  assert.deepEqual(await service.alignRecruitmentRounds(), {changed: 0, moved: 0});

  // Every change is in the audit.
  const audit = (await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='recruitment' GROUP BY action ORDER BY action")).rows;
  assert.deepEqual(audit.map(a => a.action), ['ALIGN_ROUNDS', 'APPROVE', 'APPROVE_OFFER', 'CHANGE_HOD', 'CLOSE', 'CREATE', 'INTERVIEW_FAIL', 'INTERVIEW_PASS', 'MOVE', 'PUBLISH', 'REJECT', 'REJECT_CANDIDATE', 'REOPEN', 'TO_JOINING']);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('recruitment from the requisition to the filled posts', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 120000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const setup = new pg.Pool({max: 1});
  await setup.query('DROP SCHEMA IF EXISTS recruitment_test CASCADE; CREATE SCHEMA recruitment_test'); await setup.end();
  const pool = new pg.Pool({max: 5, statement_timeout: 5000, query_timeout: 6000, options: '-c search_path=recruitment_test'});
  try { await recruitmentScenario(pool); } finally { await pool.end(); }
});

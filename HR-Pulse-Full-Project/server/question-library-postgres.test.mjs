// Recruitment Management › Question Library on a real database (owner, 15 Dec 2026, "yes as recommended, build it in HR
// Pulse"): the seed at start, HR and a named department head changing and checking questions, an opening whose paper is
// fixed the first time it is opened (the same paper for every candidate), the marks of a round, and a candidate below
// the pass mark moved on only with a written reason. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRecruitment} from './recruitment.mjs';
import {seedQuestionLibrary} from './question-library.mjs';

const schema = name => readFile(new URL('./' + name, import.meta.url), 'utf8');
const login = (actor, menus = ['Recruitment Management'], site) => ({actor, name: actor.toUpperCase(), permissions: {application: 'HR', hrDesktopAccess: menus, ...(site ? {site} : {})}});
const sitehr = login('jayantsitehr', ['Recruitment Management'], 'NCL-JAYANT'), pm = login('pmjayant', []), head = login('accountshead', []), stranger = login('nobody', []);

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function questionLibraryScenario(pool) {
  const base = (await schema('schema.sql')).split('\n'), later = base.filter(row => /^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row => !later.includes(row)).join('\n'));
  for (const file of ['asset-schema.sql', 'telegram-schema.sql']) await pool.query(await schema(file));
  if (later.length) await pool.query(later.join('\n'));
  await pool.query(await schema('recruitment-schema.sql'));
  assert.equal(await seedQuestionLibrary(pool), 196, '195 designations and the common HR round');
  await pool.query(await schema('recruitment-schema.sql')); // the server runs both at every start
  assert.equal(await seedQuestionLibrary(pool), 0, 'nothing is added twice');

  const service = createRecruitment(pool, {today: () => '2026-12-15', closeMessages: async () => {}});
  const act = (profile, input) => service.recruitmentAction(profile, input);
  const read = (profile, params) => service.recruitment(profile, new URLSearchParams(params));
  const entry = async (profile, department, designation) => (await read(profile, {library: 'entry', department, designation})).entry;

  // HR reads the whole library; a login with neither the menu nor a department sees nothing.
  const list = await read(sitehr, {library: 'list'});
  assert.equal(list.library.length, 196);
  assert.equal(list.canEditAll, true);
  const accountant = list.library.find(r => r.department === 'Accounts' && r.designation === 'Accountant');
  assert.equal(accountant.profile.minYears, 3);
  assert.equal(list.library.find(r => r.designation === 'PROJECT MANAGER').profile.minYears, 15);
  await assert.rejects(read(stranger, {library: 'list'}), {status: 403});
  assert.equal((await read(stranger, {})).library, false, 'no Question Library tab');

  // A change by HR saved again is never overwritten by the seed, and puts the designation back to a draft.
  let acc = await entry(sitehr, 'Accounts', 'Accountant');
  assert.equal(acc.status, 'DRAFT');
  assert.equal(acc.commonHr.length, 8, 'the common HR questions of an executive');
  await act(sitehr, {action: 'libCheck', department: 'Accounts', designation: 'Accountant', version: acc.version});
  acc = await entry(sitehr, 'Accounts', 'Accountant');
  assert.deepEqual([acc.status, acc.checkedBy], ['CHECKED', 'jayantsitehr']);
  const written = acc.questions.filter(q => q.set === 'W').length;
  await act(sitehr, {action: 'libQuestion', department: 'Accounts', designation: 'Accountant', version: acc.version, index: -1, set: 'W',
    question: {type: 'MCQ', lv: 'M', en: 'GST on a tax invoice of ₹1,000 at 18% is:', opts: [['₹18'], ['₹180'], ['₹118'], ['₹1,180']], ans: 1}});
  acc = await entry(sitehr, 'Accounts', 'Accountant');
  assert.equal(acc.questions.filter(q => q.set === 'W').length, written + 1);
  assert.equal(acc.status, 'DRAFT', 'a change needs checking again');
  await assert.rejects(act(sitehr, {action: 'libQuestion', department: 'Accounts', designation: 'Accountant', version: acc.version - 1, index: -1, set: 'W',
    question: {type: 'MCQ', en: 'Old version', opts: [['a'], ['b'], ['c'], ['d']], ans: 0}}), {status: 409});
  await seedQuestionLibrary(pool);
  assert.equal((await entry(sitehr, 'Accounts', 'Accountant')).questions.filter(q => q.set === 'W').length, written + 1, 'the seed never overwrites');

  // HR names the head of Accounts: the head changes and checks Accounts only, and gets the tab without the menu.
  await assert.rejects(act(pm, {action: 'libHeads', department: 'Accounts', logins: ['accountshead']}), {status: 403});
  await act(sitehr, {action: 'libHeads', department: 'Accounts', logins: ['AccountsHead']});
  const headList = await read(head, {library: 'list'});
  assert.deepEqual([headList.canEditAll, headList.myDepartments], [false, ['Accounts']]);
  assert.equal((await read(head, {})).library, true);
  acc = await entry(head, 'Accounts', 'Accountant');
  await act(head, {action: 'libProfile', department: 'Accounts', designation: 'Accountant', version: acc.version,
    profile: {...acc.profile, minYears: 4}});
  acc = await entry(head, 'Accounts', 'Accountant');
  assert.equal(acc.profile.minYears, 4);
  await act(head, {action: 'libCheck', department: 'Accounts', designation: 'Accountant', version: acc.version});
  const store = await entry(head, 'Store', 'STORE MANAGER').catch(() => null) || await entry(sitehr, 'Store', 'Manager');
  await assert.rejects(act(head, {action: 'libQuestion', department: store.department, designation: store.designation, version: store.version, index: 0, remove: true}), {status: 403});
  const common = await entry(sitehr, '*', 'Common HR round');
  await assert.rejects(act(head, {action: 'libQuestion', department: '*', designation: 'Common HR round', version: common.version, index: 0, remove: true}), {status: 403});

  // An opening for an Accountant: raised, approved, published.
  const site = (await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code='NCL-JAYANT'")).rows[0];
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'joiningHierarchies','NCL-JAYANT','Jayant',$1,'ACTIVE','t','t')
    ON CONFLICT DO NOTHING`, [JSON.stringify({steps: [{label: 'Project Manager', approvers: ['pmjayant']}]})]);
  await pool.query("UPDATE hr_records SET data=$1,status='ACTIVE' WHERE kind='joiningHierarchies' AND code='NCL-JAYANT'", [JSON.stringify({steps: [{label: 'Project Manager', approvers: ['pmjayant']}]})]);
  const raised = await act(sitehr, {action: 'create', siteId: site.id, department: 'Accounts', designation: 'Accountant', posts: 1, reason: 'New post', needBy: '2027-01-31',
    scheme: 'Non-HPC', salary: '₹35,000 a month', qualification: 'BCom', experience: '4 years', rounds: ['Written test']});
  assert.deepEqual((await read(sitehr, {opening: raised.id})).opening.rounds, ['Technical round (HOD)', 'HR round', 'Written test'], 'the owner\'s Technical round and HR round first');
  for (const approver of [pm, login('vinodpinjarkar', []), login('mohitchadda', [])]) {
    const o = (await read(approver, {opening: raised.id})).opening;
    await act(approver, {action: 'approve', id: raised.id, version: o.version});
  }
  let view = await read(sitehr, {opening: raised.id});
  await act(sitehr, {action: 'publish', id: raised.id, version: view.opening.version, channels: []});
  for (const [name, mobile] of [['Anita Rao', '9000000011'], ['Babu Lal', '9000000012']]) await act(sitehr, {action: 'addCandidate', openingId: raised.id, name, mobile});
  view = await read(sitehr, {opening: raised.id});
  const id = name => view.candidates.find(c => c.name === name);
  const move = async (name, extra = {}) => { const c = id(name); await act(sitehr, {action: 'move', openingId: raised.id, candidateId: c.id, version: c.version, ...extra}); view = await read(sitehr, {opening: raised.id}); };
  for (const name of ['Anita Rao', 'Babu Lal']) { await move(name); await move(name); } // Applied → Shortlisted → Technical round (HOD)
  assert.equal(id('Anita Rao').stage, 'Technical round (HOD)');
  // The Technical round keeps the owner's rule: HR has no Next there, the site PM (HOD) passes it; its paper is there to use.
  await assert.rejects(move('Anita Rao'), /passed only by/);
  assert.equal((await act(sitehr, {action: 'paper', openingId: raised.id, round: 'Technical round (HOD)'})).paper.set, 'T');
  for (const name of ['Anita Rao', 'Babu Lal']) { await act(pm, {action: 'interview', openingId: raised.id, candidateId: id(name).id, version: id(name).version, result: 'PASS'}); view = await read(sitehr, {opening: raised.id}); }
  assert.equal(id('Anita Rao').stage, 'HR round');
  await assert.rejects(act(sitehr, {action: 'paper', openingId: raised.id, round: 'Director round'}), /not held with a question paper/);

  // The HR round: no marks needed to move on (noted); then the Written test, whose paper is fixed the first time.
  await move('Anita Rao');
  assert.match(id('Anita Rao').history.at(-1).note, /HR round: no marks written/);
  await move('Babu Lal');
  const first = await act(sitehr, {action: 'paper', openingId: raised.id, round: 'Written test'});
  assert.equal(first.fixed, false);
  assert.equal(first.paper.questions.length, written + 1, 'the question HR added is on the paper');
  assert.equal(first.paper.passMark, 60);
  // The library changes after the paper is fixed: the opening keeps the same paper for every candidate.
  acc = await entry(sitehr, 'Accounts', 'Accountant');
  await act(sitehr, {action: 'libQuestion', department: 'Accounts', designation: 'Accountant', version: acc.version, index: acc.questions.findIndex(q => q.set === 'W'), remove: true});
  const again = await act(sitehr, {action: 'paper', openingId: raised.id, round: 'Written test'});
  assert.equal(again.fixed, true);
  assert.deepEqual(again.paper.questions, first.paper.questions);

  // Marks: only for the round the candidate is in, every question, a multiple choice right or wrong.
  const paper = first.paper, full = paper.questions.map(q => q.marks), none = paper.questions.map(() => 0);
  await assert.rejects(act(sitehr, {action: 'score', openingId: raised.id, candidateId: id('Anita Rao').id, round: 'HR round', marks: none}), /marks are written for that round/);
  await assert.rejects(act(sitehr, {action: 'score', openingId: raised.id, candidateId: id('Anita Rao').id, round: 'Written test', marks: none.slice(1)}), /Write the marks of all/);
  await act(sitehr, {action: 'score', openingId: raised.id, candidateId: id('Anita Rao').id, version: id('Anita Rao').version, round: 'Written test', marks: full});
  await act(sitehr, {action: 'score', openingId: raised.id, candidateId: id('Babu Lal').id, version: id('Babu Lal').version, round: 'Written test', marks: none, note: 'Could not read the paper'});
  view = await read(sitehr, {opening: raised.id});
  assert.deepEqual([id('Anita Rao').scores['Written test'].percent, id('Anita Rao').scores['Written test'].pass], [100, true]);
  assert.deepEqual([id('Babu Lal').scores['Written test'].percent, id('Babu Lal').scores['Written test'].pass], [0, false]);

  // Passed: moves on. Below the pass mark: only with a written reason of 10 letters, kept in the history.
  await move('Anita Rao', {salary: '₹35,000 a month', joiningDate: '2027-01-04'});
  assert.equal(id('Anita Rao').stage, 'Offer for approval');
  assert.match(id('Anita Rao').history.at(-1).note, /Written test: 100%/);
  await assert.rejects(move('Babu Lal', {salary: '₹35,000 a month', joiningDate: '2027-01-04'}), /below the pass mark of 60%/);
  await assert.rejects(move('Babu Lal', {salary: '₹35,000 a month', joiningDate: '2027-01-04', belowReason: 'ok'}), /at least 10 letters/);
  await move('Babu Lal', {salary: '₹35,000 a month', joiningDate: '2027-01-04', belowReason: 'Language difficulty, answered well when asked orally'});
  assert.equal(id('Babu Lal').stage, 'Offer for approval');
  assert.match(id('Babu Lal').history.at(-1).note, /Below the pass mark \(0% of 60%\): Language difficulty/);
  const audit = (await pool.query("SELECT action FROM hr_audit WHERE kind='recruitment' AND action IN ('PAPER','SCORE','LIBRARY_ADD','LIBRARY_CHECK','LIBRARY_HEADS','LIBRARY_PROFILE','LIBRARY_REMOVE')")).rows.map(r => r.action);
  for (const action of ['PAPER', 'SCORE', 'LIBRARY_ADD', 'LIBRARY_CHECK', 'LIBRARY_HEADS', 'LIBRARY_PROFILE', 'LIBRARY_REMOVE']) assert.ok(audit.includes(action), action);
}

test('Question Library: seed, changes, the fixed paper, marks and the pass mark', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 120000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const setup = new pg.Pool({max: 1});
  await setup.query('DROP SCHEMA IF EXISTS question_library_test CASCADE; CREATE SCHEMA question_library_test'); await setup.end();
  const pool = new pg.Pool({max: 5, statement_timeout: 5000, query_timeout: 6000, options: '-c search_path=question_library_test'});
  try { await questionLibraryScenario(pool); } finally { await pool.end(); }
});

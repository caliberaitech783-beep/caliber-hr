// Recruitment Management (owner, 15 Dec 2026): the rules that need no database. The whole flow on a real database is
// recruitment-postgres.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvalRoute,checkOpening,checkCandidate,stagesOf,nextStage,postsFilled,financialYear,openingNumber,numberOfSlug,applyLink,
  defaultRounds,createRecruitment,DIRECTORS,FINAL,OFFER_SENT,OFFER_WAITING} from './recruitment.mjs';

const TODAY = '2026-12-15';
const opening = (extra = {}) => ({designation: 'Manager – Mining', department: 'Production', posts: 1, reason: 'New post', needBy: '2027-01-15',
  scheme: 'Non-HPC', salary: '₹85,000 a month', qualification: 'B.E. Mining with First Class Manager certificate', experience: '10 years', work: '', ...extra});

test('the requisition number runs by financial year', () => {
  assert.equal(financialYear('2026-12-15'), '26-27');
  assert.equal(financialYear('2027-03-31'), '26-27');
  assert.equal(financialYear('2027-04-01'), '27-28');
  assert.equal(openingNumber('26-27', 7), 'REQ/26-27/007');
  assert.equal(openingNumber('26-27', 1234), 'REQ/26-27/1234');
  assert.equal(numberOfSlug('REQ-26-27-007'), 'REQ/26-27/007');
  assert.equal(numberOfSlug('req-26-27-007'), 'REQ/26-27/007');
  assert.equal(numberOfSlug('REQ/26-27/007'), 'REQ/26-27/007');
  assert.equal(numberOfSlug("REQ-26-27-007' OR 1=1"), '');
  assert.equal(numberOfSlug(''), '');
  assert.equal(applyLink('REQ/26-27/007'), 'https://hrpulse.cmll.in/careers.html?job=REQ-26-27-007');
});

test('a site requisition goes PM / HOD → Regional HR → Director; an office one Regional HR → Director', () => {
  const route = approvalRoute({code: 'WCL-MAJRI', pm: ['GulNawaz', 'gulnawaz'], requester: 'sitehr'});
  assert.deepEqual(route.map(s => [s.label, s.approvers]), [['PM / HOD', ['gulnawaz']], ['Regional HR', ['viratsingh']], ['Director', DIRECTORS]]);
  assert.deepEqual(approvalRoute({code: 'CMLL-CO'}).map(s => [s.label, s.approvers]), [['Regional HR', ['vinodpinjarkar']], ['Director', DIRECTORS]]);
  assert.deepEqual(approvalRoute({code: 'CMLL-HO'})[0].approvers, ['viratsingh']);
  assert.throws(() => approvalRoute({code: 'NCL-JAYANT', pm: []}), /Set the Site PM/);
  assert.equal(approvalRoute({code: 'XYZ', pm: ['a']}), null, 'a site with no route');
});

test('nobody approves their own requisition', () => {
  const byRhr = approvalRoute({code: 'CMLL-CO', requester: 'vinodpinjarkar'});
  assert.deepEqual(byRhr.map(s => s.label), ['Director'], 'the Regional HR step is left out');
  const byDirector = approvalRoute({code: 'NCL-JAYANT', pm: ['pmjayant'], requester: 'mohitchadda'});
  assert.deepEqual(byDirector.at(-1).approvers, ['manishchadda', 'rahulchadda']);
});

test('the requisition is checked before it is saved', () => {
  const ok = checkOpening(opening(), TODAY);
  assert.deepEqual([ok.track, ok.rounds], ['staff', ['Technical round (HOD)', 'HR round', 'Director round']]);
  const refused = (extra, pattern) => assert.throws(() => checkOpening(opening(extra), TODAY), pattern);
  refused({posts: 0}, /whole number from 1/);
  refused({posts: 2.5}, /whole number/);
  refused({reason: 'Because'}, /Choose the reason/);
  refused({reason: 'Replacement', replacing: ''}, /whom this post replaces/);
  refused({needBy: '2026-12-01'}, /cannot be in the past/);
  refused({needBy: '2026-02-30'}, /Choose the date/);
  refused({scheme: 'Gold'}, /salary scheme/);
  refused({designation: 'x'}, /Designation/);
  refused({rounds: ['Written test', 'Trade test', 'Director round', 'Medical check']}, /at most 3 more/);
  refused({rounds: ['Trade test', 'Trade test']}, /same name/);
  refused({rounds: ['Final']}, /not a stage name/);
  // Owner, 15 Dec 2026: the Technical round (HOD) always comes first and the HR round after it, whatever HR sends.
  assert.deepEqual(checkOpening(opening({designation: 'Helper', rounds: []}), TODAY).rounds, ['Technical round (HOD)', 'HR round']);
  assert.deepEqual(checkOpening(opening({designation: 'Helper', rounds: ['Trade test', 'HR round', 'Technical round']}), TODAY).rounds, ['Technical round (HOD)', 'HR round', 'Trade test']);
  assert.deepEqual(defaultRounds('Accountant'), ['Technical round (HOD)', 'HR round']);
});

test('drivers and operators take the trial track, whatever rounds are sent', () => {
  const driver = checkOpening(opening({designation: 'LMV Driver', department: 'Driver', rounds: ['HR round']}), TODAY);
  // Question Library (15 Dec 2026): an oral / written test before the vehicle trial.
  assert.deepEqual([driver.track, driver.rounds], ['driver', ['Document check', 'Oral / written test', 'Vehicle trial', 'Medical / VT']]);
  assert.equal(checkOpening(opening({designation: 'Dumper Operator', department: 'Operator'}), TODAY).track, 'driver');
  assert.equal(checkOpening(opening({designation: 'Data Entry OP', department: 'MIS'}), TODAY).track, 'staff', 'a data entry operator is staff');
});

test('the stages of a candidate and the popup', () => {
  const staff = {track: 'staff', rounds: ['HR round'], status: 'OPEN', posts: 2};
  assert.deepEqual(stagesOf(staff), ['Applied', 'Shortlisted', 'HR round', OFFER_WAITING, OFFER_SENT, FINAL]);
  assert.equal(nextStage(staff, 'HR round'), OFFER_WAITING);
  assert.equal(nextStage(staff, FINAL), '');
  assert.equal(nextStage(staff, 'Nowhere'), '');
  assert.deepEqual(stagesOf({track: 'driver', rounds: []}).slice(0, 5), ['Applied', 'Document check', 'Oral / written test', 'Vehicle trial', 'Medical / VT']);
  // A driver opening raised before the oral / written test keeps its three rounds.
  assert.deepEqual(stagesOf({track: 'driver', rounds: ['Document check', 'Vehicle trial', 'Medical / VT']}).slice(0, 4), ['Applied', 'Document check', 'Vehicle trial', 'Medical / VT']);
  assert.equal(postsFilled(staff, 1), false);
  assert.equal(postsFilled(staff, 2), true);
  assert.equal(postsFilled({...staff, status: 'CLOSED'}, 2), false, 'no popup once closed');
});

test('a candidate needs a name and an Indian mobile number', () => {
  const c = checkCandidate({name: 'Ravi Kumar', mobile: '+91 98765-43210', email: 'Ravi@Example.com'}, {publicForm: true});
  assert.deepEqual([c.mobile, c.email, c.source], ['9876543210', 'ravi@example.com', 'Caliber careers page']);
  assert.equal(checkCandidate({name: 'Ravi Kumar', mobile: '9876543210', source: 'Naukri.com'}).source, 'Naukri.com');
  assert.equal(checkCandidate({name: 'Ravi Kumar', mobile: '9876543210', source: '<script>'}).source, 'Other');
  assert.throws(() => checkCandidate({name: 'R', mobile: '9876543210'}), /Name/);
  assert.throws(() => checkCandidate({name: 'Ravi <b>', mobile: '9876543210'}), /letters, spaces/);
  assert.throws(() => checkCandidate({name: 'Ravi', mobile: '12345'}), /10-digit/);
  assert.throws(() => checkCandidate({name: 'Ravi', mobile: '5876543210'}), /10-digit/);
  assert.throws(() => checkCandidate({name: 'Ravi', mobile: '9876543210', email: 'ravi'}), /E-mail/);
});

test('the careers page answers a robot without keeping it, and refuses a job it does not know', async () => {
  const statements = [];
  const pool = {query: async sql => { statements.push(sql); return {rows: []}; }, connect: async () => ({query: async sql => { statements.push(sql); return {rows: [], rowCount: 0}; }, release() {}})};
  const service = createRecruitment(pool);
  assert.deepEqual(await service.careersApply({hp_note: 'spam', name: 'Bot', mobile: '9876543210', job: 'REQ-26-27-001'}, '1.2.3.4'), {applied: true});
  assert.equal(statements.length, 0, 'nothing read or written for a robot');
  await assert.rejects(service.careersApply({name: 'Ravi Kumar', mobile: '9876543210', job: 'nothing'}, '1.2.3.5'), {status: 404});
  assert.deepEqual((await service.careersJobs(new URLSearchParams('job=junk'))).jobs, [], 'an unknown link lists nothing and reads nothing');
  for (let i = 0; i < 10; i++) await service.careersApply({name: 'Ravi Kumar', mobile: '9876543210', job: 'nothing'}, '5.5.5.5').catch(() => {});
  await assert.rejects(service.careersApply({name: 'Ravi Kumar', mobile: '9876543210', job: 'REQ-26-27-001'}, '5.5.5.5'), {status: 429});
});

test('a login without Recruitment Management sees only what waits for it, and the tables are never purged', async () => {
  const asked = [];
  const pool = {query: async (sql, params) => { asked.push(params); return {rows: []}; }};
  const answer = await createRecruitment(pool).recruitment({actor: 'someone', permissions: {hrDesktopAccess: ['Employee Master']}}, new URLSearchParams());
  assert.deepEqual([answer.openings, answer.sites, answer.canManage], [[], [], false]);
  assert.deepEqual(asked[0], [[], 'someone', false], 'no site of its own: only the requisitions waiting for it');
  await assert.rejects(createRecruitment({query: async () => ({rows: []})}).recruitmentAction({actor: 'someone', permissions: {hrDesktopAccess: []}}, {action: 'drop'}), /Unknown recruitment action/);
  const purge = readFileSync(new URL('./attendance-schema.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(purge, /hr_recruitment_/);
  assert.match(readFileSync(new URL('./index.mjs', import.meta.url), 'utf8'), /recruitment-schema\.sql/);
});

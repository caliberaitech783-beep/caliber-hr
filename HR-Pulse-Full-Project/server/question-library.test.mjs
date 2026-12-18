// Recruitment Management › Question Library (owner, 15 Dec 2026, "yes as recommended, build it in HR Pulse"): the seed of
// profiles and questions, and the rules that need no database. The flow on a real database is
// question-library-postgres.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PASS_MARK,TYPES,ROUND_SET,setOfRound,libraryKey,experienceOf,roundsOfProfile,commonFor,paperOf,scorePaper,checkQuestion,checkProfile} from './question-library.mjs';

const seed = JSON.parse(readFileSync(new URL('./question-library-seed.json', import.meta.url), 'utf8'));
const find = (department, designation) => seed.entries.find(e => libraryKey(e.department, e.designation) === libraryKey(department, designation));

test('the seed holds every designation of the department master, once', () => {
  assert.equal(seed.entries.length, 195);
  assert.equal(seed.entries.reduce((s, e) => s + e.questions.length, 0), 2494);
  assert.equal(new Set(seed.entries.map(e => libraryKey(e.department, e.designation))).size, 195);
  assert.equal(seed.common.length, 14);
  // The department master of the joining form: every pair of it is in the seed.
  const master = readFileSync(new URL('../src/joiningDepartments.ts', import.meta.url), 'utf8');
  for (const e of seed.entries) assert.ok(master.includes(`'${e.designation}'`) || master.includes(`"${e.designation}"`), `${e.designation} is a designation of the master`);
});

test("the owner's anchors: a Manager at least 10 years, a Project Manager at least 15", () => {
  assert.equal(find('Production', 'Manager').profile.minYears, 10);
  assert.equal(find('PROJECT HEAD', 'PROJECT MANAGER').profile.minYears, 15);
  for (const e of seed.entries.filter(e => /^manager$|^[a-z ]+ manager$/i.test(e.designation) && !/asst|sr\.|general|deputy|project/i.test(e.designation))) {
    assert.equal(e.profile.minYears, 10, `${e.department} · ${e.designation}`);
  }
  for (const e of seed.entries) {
    assert.ok(Number.isInteger(e.profile.minYears) && e.profile.minYears >= 0 && e.profile.minYears <= 30, e.designation);
    assert.ok(e.profile.qualification && e.profile.work.length >= 1, `${e.designation} has a profile`);
    assert.ok(['worker', 'supervisor', 'executive', 'manager'].includes(e.level), e.designation);
  }
});

test('every question can be marked: four options and the right one, or what to look for', () => {
  for (const e of seed.entries) for (const q of e.questions) {
    const where = `${e.department} · ${e.designation}: ${q.en.slice(0, 50)}`;
    assert.ok(Object.hasOwn(TYPES[q.set], q.type), where);
    assert.equal(q.marks, TYPES[q.set][q.type], where);
    assert.ok(['E', 'M', 'H'].includes(q.lv), where);
    if (q.type === 'MCQ') { assert.equal(q.opts.length, 4, where); assert.ok(Number.isInteger(q.ans) && q.ans >= 0 && q.ans < 4, where); }
    else assert.ok(q.look?.[0], where);
    // Hindi for workers, drivers, operators and supervisors.
    if (e.hindi) assert.match(q.hi || '', /[ऀ-ॿ]/, where);
  }
  assert.ok(seed.entries.filter(e => e.hindi).length >= 100);
});

test('more experience, harder questions', () => {
  const share = level => { const qs = seed.entries.filter(e => level(e.profile.minYears)).flatMap(e => e.questions); return qs.filter(q => q.lv === 'H').length / qs.length; };
  assert.ok(share(y => y >= 10) > 0.4);
  assert.ok(share(y => y === 0) < 0.1);
  for (const e of seed.entries.filter(e => e.profile.minYears >= 10)) assert.ok(e.questions.some(q => q.set === 'H'), `${e.designation}: HR questions of the role`);
});

test('the rounds held with a paper, and what the profile fills on an opening', () => {
  assert.equal(setOfRound('Written test'), 'W');
  assert.equal(setOfRound('Oral / written test'), 'W');
  assert.equal(setOfRound('Technical round (HOD)'), 'T');
  assert.equal(setOfRound('HR round'), 'H');
  assert.equal(setOfRound('Vehicle trial'), '');
  assert.equal(setOfRound('Director round'), '');
  assert.equal(Object.keys(ROUND_SET).length, 6);
  assert.deepEqual([0, 1, 3, 6, 9, 10, 15, 25].map(experienceOf), ['Fresher', '1 year', '3 years', '6 – 8 years', '8 – 10 years', '10 – 15 years', '15 years and more', '15 years and more']);
  assert.deepEqual(roundsOfProfile(10), ['Technical round (HOD)', 'HR round', 'Written test', 'Director round']);
  assert.deepEqual(roundsOfProfile(3), ['Technical round (HOD)', 'HR round', 'Written test']);
});

test('the HR round takes the common questions of the level and the role', () => {
  const manager = find('Production', 'Manager'), helper = find('Production', 'HELPER') || seed.entries.find(e => e.level === 'worker');
  assert.equal(commonFor(seed.common, 'manager').length, 8);
  const hr = paperOf({...manager, status: 'DRAFT'}, seed.common, 'H');
  assert.equal(hr.questions.length, 8 + manager.questions.filter(q => q.set === 'H').length);
  assert.equal(hr.passMark, PASS_MARK.H);
  const written = paperOf(helper, seed.common, 'W');
  assert.equal(written.questions.length, helper.questions.filter(q => q.set === 'W').length);
  assert.equal(written.max, written.questions.reduce((s, q) => s + q.marks, 0));
  assert.equal(paperOf({...helper, pass: {W: 70}}, seed.common, 'W').passMark, 70);
});

test('marks: one whole number a question, a multiple choice right or wrong, the pass mark', () => {
  const paper = {passMark: 60, max: 16, questions: [{type: 'MCQ', marks: 2}, {type: 'Short', marks: 4}, {type: 'Oral', marks: 10}]};
  assert.deepEqual(scorePaper(paper, [2, 3, 6]), {marks: [2, 3, 6], total: 11, max: 16, percent: 69, passMark: 60, pass: true});
  assert.equal(scorePaper(paper, [0, 2, 6]).pass, false);
  assert.throws(() => scorePaper(paper, [2, 3]), /all 3 questions/);
  assert.throws(() => scorePaper(paper, [1, 3, 6]), /multiple choice/);
  assert.throws(() => scorePaper(paper, [2, 5, 6]), /0 to 4/);
  assert.throws(() => scorePaper(paper, [2, 2.5, 6]), /0 to 4/);
});

test('a question and a profile are checked before they are saved', () => {
  const mcq = checkQuestion({type: 'MCQ', lv: 'E', en: 'The red flag means:', opts: [['Go'], ['Stop', 'रुको'], ['Slow'], ['Left']], ans: 1}, 'W');
  assert.deepEqual(mcq, {set: 'W', type: 'MCQ', lv: 'E', marks: 2, en: 'The red flag means:', opts: [['Go'], ['Stop', 'रुको'], ['Slow'], ['Left']], ans: 1});
  assert.throws(() => checkQuestion({type: 'MCQ', en: 'The red flag means:', opts: [['Go'], ['Stop']], ans: 1}, 'W'), /four options/);
  assert.throws(() => checkQuestion({type: 'MCQ', en: 'The red flag means:', opts: [['a'], ['b'], ['c'], ['d']]}, 'W'), /right option/);
  assert.throws(() => checkQuestion({type: 'Oral', en: 'Show the daily check.'}, 'T'), /What to look for/);
  assert.throws(() => checkQuestion({type: 'MCQ', en: 'Rate his honesty'}, 'H'), /Rating/);
  assert.equal(checkQuestion({type: 'Oral', en: 'Show the daily check.', look: ['Tyres, oil, brakes', '']}, 'T').marks, 10);
  assert.deepEqual(checkProfile({minYears: 15, qualification: 'BE Mining', licence: '', work: ['Heads a project'], judged: []}),
    {minYears: 15, qualification: 'BE Mining', licence: 'Not needed', work: ['Heads a project'], judged: []});
  assert.throws(() => checkProfile({minYears: 2.5, qualification: 'BE', work: ['x']}), /whole years/);
  assert.throws(() => checkProfile({minYears: 2, qualification: 'BE', work: []}), /Main work/);
});

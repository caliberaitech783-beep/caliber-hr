// Recruitment Management › Question Library (owner, 15 Dec 2026): "I need the interview questions for all designations as
// per the role ... it should work while the recruitment process if written test or technical test is needed or hr round
// is needed", then "make the question as per the profile and designations and working ... manager min 10 years, PM min 15
// years", and to the points of the Word file (docs/Question-Library-for-Recruitment.docx): "yes as recommended, build it".
//
// Every designation of the department master has a profile (minimum experience, qualification, licence, main work) and
// three sets: Written test, Technical round and HR round. The HR round also takes the common HR questions of the post's
// level. What was recommended and built:
//   - Who changes the questions: HR (a login with Recruitment Management) every department; a department head that HR
//     names for a department, that department only. Any change puts the designation back to "Draft, not checked".
//   - Below the pass mark: a warning; the candidate moves on only with a written reason (recruitment.mjs `move`).
//   - Drivers and operators: an oral / written test before the vehicle trial, read in Hindi where it is written.
//   - The same paper for every candidate of an opening: the paper of a round is fixed on the opening the first time it
//     is opened, and a later change of the library does not change it.
//   - A printed paper first: the paper is printed; marks are written in HR Pulse.
// The questions were written as a draft (15 Dec 2026). A question that rests on a law or a number carries `check`: what a
// qualified person must confirm before it is used.
import {readFile} from 'node:fs/promises';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();

export const SETS = {W: 'Written test', T: 'Technical round', H: 'HR round'};
export const PASS_MARK = {W: 60, T: 60, H: 50};
export const LEVELS = ['worker', 'supervisor', 'executive', 'manager'];
/** The question types of each set and the marks they normally carry. */
export const TYPES = {W: {MCQ: 2, Short: 4, Practical: 6}, T: {Oral: 10, Practical: 10}, H: {Rating: 5}};
export const QUESTION_LEVELS = {E: 'Easy', M: 'Medium', H: 'Hard'};
/** The round of an opening that is held with a question paper, and its set. Other rounds (document check, vehicle
    trial, medical, Director round) have no paper. */
export const ROUND_SET = {'Written test': 'W', 'Oral / written test': 'W', 'Trade test': 'T', 'Technical round (HOD)': 'T',
  'Project Manager round': 'T', 'HR round': 'H'};
export const setOfRound = round => ROUND_SET[text(round)] || '';
export const COMMON = {department: '*', designation: 'Common HR round'};
export const LIMITS = {questions: 60, words: 1200, profileWork: 8, heads: 10};

/** One key for a department and designation, whatever the case and spaces. */
export const libraryKey = (department, designation) => `${text(department)}|${text(designation)}`.toLowerCase().replace(/\s+/g, ' ');
/** The opening's Experience from the minimum years of the profile (the opening's list of experiences). */
export function experienceOf(minYears) {
  const y = Number(minYears);
  if (!Number.isFinite(y) || y <= 0) return 'Fresher';
  if (y === 1) return '1 year';
  if (y <= 5) return `${y} years`;
  if (y < 8) return '6 – 8 years';
  if (y < 10) return '8 – 10 years';
  if (y < 15) return '10 – 15 years';
  return '15 years and more';
}
/** The rounds an opening of the designation starts with: a post of 10 years and more also meets a Director. */
export const roundsOfProfile = minYears => Number(minYears) >= 10
  ? ['HR round', 'Written test', 'Technical round (HOD)', 'Director round'] : ['HR round', 'Written test', 'Technical round (HOD)'];

/** The common HR questions a level takes: those for everyone and those of the level. */
export const commonFor = (common, level) => (common || []).filter(q => q.for === 'all' || q.for === level);

/** The paper of one set of a designation, as it is printed and marked. */
export function paperOf(entry, common, set) {
  if (!SETS[set]) throw fail('Unknown question set.');
  const own = (entry.questions || []).filter(q => q.set === set);
  const questions = set === 'H' ? [...commonFor(common, entry.level), ...own] : own;
  const shown = questions.map(q => ({type: q.type, lv: q.lv, marks: q.marks, en: q.en, ...(q.hi ? {hi: q.hi} : {}), ...(q.opts ? {opts: q.opts} : {}),
    ...(q.ans !== undefined ? {ans: q.ans} : {}), ...(q.look ? {look: q.look} : {}), ...(q.check ? {check: q.check} : {})}));
  const passMark = Number(entry.pass?.[set]) || PASS_MARK[set];
  return {set, title: SETS[set], department: entry.department, designation: entry.designation, hindi: !!entry.hindi, passMark,
    max: shown.reduce((s, q) => s + q.marks, 0), questions: shown, status: entry.status || 'DRAFT'};
}

/** The marks of a paper checked: one whole number per question, 0 to its marks; a multiple choice is right or wrong. */
export function scorePaper(paper, marks) {
  if (!Array.isArray(marks) || marks.length !== paper.questions.length) throw fail(`Write the marks of all ${paper.questions.length} questions.`);
  const given = marks.map((m, i) => {
    const q = paper.questions[i], n = Number(m);
    if (!Number.isInteger(n) || n < 0 || n > q.marks) throw fail(`Question ${i + 1}: marks from 0 to ${q.marks}.`);
    if (q.type === 'MCQ' && n !== 0 && n !== q.marks) throw fail(`Question ${i + 1} is multiple choice: ${q.marks} if right, 0 if wrong.`);
    return n;
  });
  const total = given.reduce((s, n) => s + n, 0), max = paper.max || 1, percent = Math.round(total * 100 / max);
  return {marks: given, total, max, percent, passMark: paper.passMark, pass: percent >= paper.passMark};
}

const words = (value, label, max, min = 0) => {
  const v = text(value);
  if (v.length < min) throw fail(min > 1 ? `${label}: write at least ${min} letters.` : `${label} is required.`);
  if (v.length > max || v.includes('\0')) throw fail(`${label}: at most ${max} letters.`);
  return v;
};
const pair = (value, label, max) => {
  const [en, hi] = Array.isArray(value) ? value : [value];
  const e = words(en, label, max, 1), h = words(hi, `${label} (Hindi)`, max);
  return h ? [e, h] : [e];
};
/** A question as HR or a department head writes it. */
export function checkQuestion(input, set) {
  if (!SETS[set]) throw fail('Choose the set: Written test, Technical round or HR round.');
  const type = text(input?.type);
  if (!Object.hasOwn(TYPES[set], type)) throw fail(`${SETS[set]}: the question type is ${Object.keys(TYPES[set]).join(', ')}.`);
  const lv = Object.hasOwn(QUESTION_LEVELS, text(input?.lv)) ? text(input.lv) : 'M';
  const marks = Number(input?.marks ?? TYPES[set][type]);
  if (!Number.isInteger(marks) || marks < 1 || marks > 20) throw fail('Marks: a whole number from 1 to 20.');
  const question = {set, type, lv, marks, en: words(input?.en, 'Question', LIMITS.words, 5)};
  const hi = words(input?.hi, 'Question (Hindi)', LIMITS.words);
  if (hi) question.hi = hi;
  if (type === 'MCQ') {
    const opts = Array.isArray(input?.opts) ? input.opts : [];
    if (opts.length !== 4) throw fail('A multiple choice question has four options.');
    question.opts = opts.map((o, i) => pair(o, `Option ${'abcd'[i]}`, 300));
    const ans = Number(input?.ans);
    if (!Number.isInteger(ans) || ans < 0 || ans > 3) throw fail('Choose the right option.');
    question.ans = ans;
  }
  const look = input?.look;
  if (type !== 'MCQ') {
    if (!look || !text(Array.isArray(look) ? look[0] : look)) throw fail('Write "What to look for" so the examiner can mark it.');
  }
  if (look && text(Array.isArray(look) ? look[0] : look)) question.look = pair(look, 'What to look for', 600);
  const check = words(input?.check, 'To confirm', 400);
  if (check) question.check = check;
  return question;
}

/** A profile as HR or a department head writes it. */
export function checkProfile(input) {
  const minYears = Number(input?.minYears);
  if (!Number.isInteger(minYears) || minYears < 0 || minYears > 40) throw fail('Minimum experience: whole years from 0 to 40.');
  const list = (value, label, min) => {
    const items = (Array.isArray(value) ? value : []).map(text).filter(Boolean);
    if (items.length < min) throw fail(`${label}: at least ${min} line${min > 1 ? 's' : ''}.`);
    if (items.length > LIMITS.profileWork) throw fail(`${label}: at most ${LIMITS.profileWork} lines.`);
    return items.map(item => words(item, label, 300));
  };
  return {minYears, qualification: words(input?.qualification, 'Qualification', 300, 2), licence: words(input?.licence, 'Licence / certificate', 200) || 'Not needed',
    work: list(input?.work, 'Main work', 1), judged: list(input?.judged, 'What the questions check', 0)};
}

const SEED = new URL('./question-library-seed.json', import.meta.url);
/** Puts every designation of the seed that is not in the library yet (at every start; a change made in HR Pulse is never
    overwritten). Returns how many were added. */
export async function seedQuestionLibrary(pool, {file = SEED} = {}) {
  const seed = JSON.parse(await readFile(file, 'utf8'));
  const rows = [{key: libraryKey(COMMON.department, COMMON.designation), department: COMMON.department, designation: COMMON.designation, level: 'all',
    track: 'staff', hindi: true, profile: {}, questions: seed.common}, ...seed.entries.map(e => ({key: libraryKey(e.department, e.designation),
    department: e.department, designation: e.designation, level: e.level, track: e.track, hindi: e.hindi, profile: e.profile, questions: e.questions}))];
  const added = await pool.query(`INSERT INTO hr_question_library(key,department,designation,level,track,hindi,profile,questions,history)
    SELECT r.key,r.department,r.designation,r.level,r.track,r.hindi,r.profile,r.questions,
      jsonb_build_array(jsonb_build_object('at',now(),'by','seed','action','Written as a draft ('||$2||')'))
    FROM jsonb_to_recordset($1::jsonb) AS r(key text,department text,designation text,level text,track text,hindi boolean,profile jsonb,questions jsonb)
    ON CONFLICT (key) DO NOTHING`, [JSON.stringify(rows), seed.version]);
  return added.rowCount;
}

const entryColumns = `key,department,designation,level,track,hindi,profile,questions,pass,status,checked_by AS "checkedBy",checked_at AS "checkedAt",
  history,updated_by AS "updatedBy",updated_at AS "updatedAt",version`;
const event = (by, action, note = '') => ({at: new Date().toISOString(), by, action, ...(note ? {note} : {})});
const counts = questions => ({W: 0, T: 0, H: 0, ...Object.fromEntries(['W', 'T', 'H'].map(s => [s, questions.filter(q => q.set === s).length]))});

/**
 * The library's reads and actions, for recruitment.mjs. `menu` is true for a login with Recruitment Management (HR).
 * A department head HR names may change and check the sets of that department only.
 */
export function createQuestionLibrary({audit}) {
  const headsOf = async db => (await db.query('SELECT department,login FROM hr_question_library_heads ORDER BY department,login')).rows;
  const mayEdit = (menu, heads, actor, department) => menu || heads.some(h => h.department.toLowerCase() === text(department).toLowerCase() && h.login === actor);
  async function lockEntry(db, input) {
    const row = (await db.query(`SELECT ${entryColumns} FROM hr_question_library WHERE key=$1 FOR UPDATE`, [libraryKey(input?.department, input?.designation)])).rows[0];
    if (!row) throw fail('This designation is not in the Question Library.', 404);
    if (input?.version !== undefined && Number(input.version) !== row.version) throw fail('Someone changed these questions a moment ago. They are shown again; check them and try once more.', 409);
    return row;
  }
  const save = (db, row, fields, history) => db.query(`UPDATE hr_question_library SET ${Object.keys(fields).map((k, i) => `${k}=$${i + 3}`).join(',')}${Object.keys(fields).length ? ',' : ''}
      history=history||$2::jsonb,updated_at=now(),version=version+1 WHERE key=$1`, [row.key, JSON.stringify([history]), ...Object.values(fields).map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : v)]);
  const guard = async (db, menu, actor, row) => {
    const common = row.department === COMMON.department;
    if (common ? !menu : !mayEdit(menu, await headsOf(db), actor, row.department)) throw fail(common ? 'Only HR changes the common HR round.' : `Only HR or a named head of ${row.department} changes these questions.`, 403);
  };
  const draft = row => row.status === 'CHECKED' ? {status: 'DRAFT', checked_by: '', checked_at: null} : {};

  return {
    async read(db, {menu, actor}, params) {
      const heads = await headsOf(db), mine = [...new Set(heads.filter(h => h.login === actor).map(h => h.department))];
      if (!menu && !mine.length) throw fail('Recruitment Management access is required.', 403);
      const which = text(params.get('library'));
      if (which === 'entry') {
        const key = libraryKey(params.get('department'), params.get('designation'));
        const row = (await db.query(`SELECT ${entryColumns} FROM hr_question_library WHERE key=$1`, [key])).rows[0];
        if (!row) throw fail('This designation is not in the Question Library.', 404);
        const common = row.department === COMMON.department ? [] : (await db.query("SELECT questions FROM hr_question_library WHERE key=$1", [libraryKey(COMMON.department, COMMON.designation)])).rows[0]?.questions || [];
        return {entry: {...row, commonHr: commonFor(common, row.level)}, canEdit: row.department === COMMON.department ? menu : mayEdit(menu, heads, actor, row.department)};
      }
      const rows = (await db.query(`SELECT key,department,designation,level,track,hindi,profile,questions,pass,status,checked_by AS "checkedBy",checked_at AS "checkedAt",version
        FROM hr_question_library ORDER BY department='${COMMON.department}' DESC,lower(department),lower(designation)`)).rows;
      return {library: rows.map(({questions, ...row}) => ({...row, counts: counts(questions), toConfirm: questions.filter(q => q.check).length})),
        heads, canEditAll: menu, myDepartments: mine, sets: SETS, passMarks: PASS_MARK, types: TYPES, levels: QUESTION_LEVELS, roundSets: ROUND_SET};
    },
    actions: {
      /** Adds (index −1), changes or removes (remove: true) one question of a designation. */
      async libQuestion(db, {menu, actor}, input) {
        const row = await lockEntry(db, input); await guard(db, menu, actor, row);
        const questions = [...row.questions], index = Number(input?.index ?? -1);
        if (input?.remove) {
          if (!Number.isInteger(index) || !questions[index]) throw fail('This question is not in the set.', 404);
          const [gone] = questions.splice(index, 1);
          await save(db, row, {questions, ...draft(row)}, event(actor, `Question removed (${SETS[gone.set] || gone.set})`, gone.en.slice(0, 120)));
          await audit(db, actor, 'LIBRARY_REMOVE', null, {key: row.key, department: row.department, designation: row.designation, question: gone});
          return {saved: true};
        }
        const set = text(input?.set || questions[index]?.set);
        const question = checkQuestion(input?.question, set);
        if (row.department === COMMON.department) {
          const forLevel = text(input?.question?.for) || questions[index]?.for || 'all';
          if (!['all', ...LEVELS].includes(forLevel)) throw fail('Choose the level the question is for.');
          question.for = forLevel;
        }
        if (index === -1) {
          if (questions.length >= LIMITS.questions * 3) throw fail('This designation has the most questions it can hold.');
          questions.push(question);
        } else {
          if (!Number.isInteger(index) || !questions[index]) throw fail('This question is not in the set.', 404);
          questions[index] = question;
        }
        await save(db, row, {questions, ...draft(row)}, event(actor, index === -1 ? `Question added (${SETS[set]})` : `Question changed (${SETS[set]})`, question.en.slice(0, 120)));
        await audit(db, actor, index === -1 ? 'LIBRARY_ADD' : 'LIBRARY_EDIT', null, {key: row.key, department: row.department, designation: row.designation, question});
        return {saved: true};
      },
      async libProfile(db, {menu, actor}, input) {
        const row = await lockEntry(db, input); await guard(db, menu, actor, row);
        if (row.department === COMMON.department) throw fail('The common HR round has no profile.');
        const profile = checkProfile(input?.profile);
        await save(db, row, {profile, ...draft(row)}, event(actor, 'Profile changed', `minimum ${profile.minYears} years`));
        await audit(db, actor, 'LIBRARY_PROFILE', null, {key: row.key, department: row.department, designation: row.designation, before: row.profile, profile});
        return {saved: true};
      },
      async libPass(db, {menu, actor}, input) {
        const row = await lockEntry(db, input); await guard(db, menu, actor, row);
        const set = text(input?.set), mark = Number(input?.passMark);
        if (!SETS[set]) throw fail('Choose the set.');
        if (!Number.isInteger(mark) || mark < 30 || mark > 90) throw fail('Pass mark: a whole percent from 30 to 90.');
        await save(db, row, {pass: {...PASS_MARK, ...row.pass, [set]: mark}}, event(actor, `Pass mark of the ${SETS[set]}`, `${mark}%`));
        await audit(db, actor, 'LIBRARY_PASS', null, {key: row.key, department: row.department, designation: row.designation, set, passMark: mark});
        return {saved: true};
      },
      /** The head (or HR) has read every question of the designation: "Checked". */
      async libCheck(db, {menu, actor}, input) {
        const row = await lockEntry(db, input); await guard(db, menu, actor, row);
        if (row.status === 'CHECKED') throw fail(`Already checked by ${row.checkedBy}.`, 409);
        await db.query("UPDATE hr_question_library SET status='CHECKED',checked_by=$2,checked_at=now(),history=history||$3::jsonb,version=version+1 WHERE key=$1",
          [row.key, actor, JSON.stringify([event(actor, 'Checked')])]);
        await audit(db, actor, 'LIBRARY_CHECK', null, {key: row.key, department: row.department, designation: row.designation});
        return {checked: true};
      },
      /** HR names the logins of a department's head (who may change and check that department's questions). */
      async libHeads(db, {menu, actor}, input) {
        if (!menu) throw fail('Only HR names the department heads.', 403);
        const department = words(input?.department, 'Department', 120, 2);
        const known = (await db.query('SELECT 1 FROM hr_question_library WHERE lower(department)=lower($1) LIMIT 1', [department])).rowCount;
        if (!known || department === COMMON.department) throw fail('This department is not in the Question Library.', 404);
        const logins = [...new Set((Array.isArray(input?.logins) ? input.logins : []).map(l => text(l).toLowerCase()).filter(Boolean))];
        if (logins.length > LIMITS.heads) throw fail(`At most ${LIMITS.heads} logins a department.`);
        if (logins.some(l => !/^[a-z0-9._@-]{2,60}$/.test(l))) throw fail('A login: letters, numbers, dot, dash or underscore.');
        await db.query('DELETE FROM hr_question_library_heads WHERE lower(department)=lower($1)', [department]);
        for (const login of logins) await db.query('INSERT INTO hr_question_library_heads(department,login,added_by) VALUES($1,$2,$3)', [department, login, actor]);
        await audit(db, actor, 'LIBRARY_HEADS', null, {department, logins});
        return {saved: true, logins};
      },
    },
    /** A department head HR named (false when the table cannot be read). */
    isHead: (db, actor) => db.query('SELECT 1 FROM hr_question_library_heads WHERE login=$1 LIMIT 1', [actor]).then(r => r.rowCount > 0, () => false),
    /** The library entry of an opening's designation and the common HR round, or nulls. */
    async entryOf(db, department, designation) {
      const rows = (await db.query(`SELECT ${entryColumns} FROM hr_question_library WHERE key=ANY($1)`, [[libraryKey(department, designation), libraryKey(COMMON.department, COMMON.designation)]])).rows;
      return {entry: rows.find(r => r.department !== COMMON.department) || null, common: rows.find(r => r.department === COMMON.department)?.questions || []};
    },
  };
}

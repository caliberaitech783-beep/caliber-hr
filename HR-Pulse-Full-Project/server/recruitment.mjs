// Recruitment Management (owner, 15 Dec 2026): "build it and deploy it", after the clickable preview
// (docs/Recruitment-Module-Preview.html) and the process documentation. An opening goes from the manpower requisition
// to joining:
//   requisition → approval (site: PM / HOD → Regional HR → Director; office: Regional HR → Director) → publish to the
//   job portal → applications → screening → interview rounds (staff) or document check, vehicle trial, medical / VT
//   (drivers and operators) → offer (a Director approves it) → Final (offer accepted) → the popup "all posts are
//   filled, close the opening" → joining form.
// Decided while building, with the owner's open points taken as the documentation proposed them:
//   - The popup comes when the Final candidates (offer accepted) reach the number of posts.
//   - Approvals and the Director's offer approval are given in HR Pulse; Telegram (CMLLHRBOT) only tells the next
//     person, never the one who acted. No Telegram buttons yet.
//   - Job boards (Naukri, Indeed, LinkedIn…) get the apply link to share; nothing is posted into them.
//   - The careers page is HR Pulse's own public page (careers.html): no login, no résumé upload, a mobile number once
//     per opening, a few applications an hour from one address.
//   - The vehicle trial stays the existing Vehicle Trial Form: HR writes its TF number on the candidate before the
//     trial can be passed here.
// Nothing here changes an employee: the joining form, its route and the Employee ID are as before.
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {queueTelegram,closeTelegramMessages} from './telegram.mjs';
import {PM_LABEL,SITE_HR_LABEL,siteStaffRegionalHr,SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {OFFICE_SITES,isOfficeSite} from './office-staff-routing.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';
import {siteMatcher} from './talent-pool.mjs';
import {createQuestionLibrary,setOfRound,paperOf,scorePaper} from './question-library.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const plain = (value, max) => !value.includes('\0') && value.length <= max;
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

export const MENU = 'Recruitment Management';
export const HR_URL = 'https://hrpulse.cmll.in/#Recruitment%20Management';
export const CAREERS_URL = 'https://hrpulse.cmll.in/careers.html';
export const DIRECTORS = SITE_STAFF_DIRECTORS.map(d => d.username);
export const CHANNELS = ['Caliber careers page', 'Naukri.com', 'Indeed', 'LinkedIn', 'WhatsApp share', 'Telegram channel', 'Walk-in poster (QR)', 'Employee referral'];
export const SOURCES = [...CHANNELS, 'Walk-in', 'Other'];
export const REASONS = ['New post', 'Replacement', 'Project expansion'];
export const SCHEMES = ['HPC', 'Non-HPC', 'Site Staff', 'Standard'];
/* Owner, 15 Dec 2026 (Question Library, "as recommended"): drivers and operators take a short oral / written test before
   the vehicle trial. An opening raised before keeps the three rounds it was raised with (`stagesOf`). */
export const DRIVER_ROUNDS = ['Document check', 'Oral / written test', 'Vehicle trial', 'Medical / VT'];
export const OFFER_WAITING = 'Offer for approval', OFFER_SENT = 'Offer sent', FINAL = 'Final';
export const POSTS_MAX = 500, ROUNDS_MAX = 5;
const TF_NUMBER = /^TF\/\d{4}-\d{2}\/\d{3,}$/i;
/* Owner, 15 Dec 2026: "i need the technical round to be conducted by HOD or Director and than only it should move to
   next level, I also need the HR round in mid of it". Every staff opening starts with the Technical round (HOD), which
   only its HOD or a Director passes, then the HR round; any other round follows. At an office (Nagpur CO, Chandrapur HO)
   HR picks the HOD; at a site the HOD is its PM in Approval Master › Hierarchy. */
export const TECH_ROUND = 'Technical round (HOD)', HR_ROUND = 'HR round';
const isTechRound = round => /technical/i.test(text(round));
const isHrRound = round => text(round).toLowerCase() === HR_ROUND.toLowerCase();
/** The rounds of a staff opening: the Technical round (HOD), the HR round, then the others in their order. */
export const withFixedRounds = rounds => [TECH_ROUND, HR_ROUND, ...(rounds || []).map(text).filter(r => r && !isTechRound(r) && !isHrRound(r))];
const LOGIN = /^[a-z0-9][a-z0-9._@-]{1,59}$/;

/** Financial year of a date, as HR Pulse numbers its forms: 2026-12-15 → 26-27, 2027-02-01 → 26-27. */
export function financialYear(day) {
  const [year, month] = day.split('-').map(Number), from = month >= 4 ? year : year - 1;
  return `${String(from % 100).padStart(2, '0')}-${String((from + 1) % 100).padStart(2, '0')}`;
}
export const openingNumber = (fy, serial) => `REQ/${fy}/${String(serial).padStart(3, '0')}`;

/** The interview rounds a staff designation starts with when no profile is read; a manager or head also meets a Director.
    The page takes the other rounds (a Written test, a Director round) from the designation's Question Library profile. */
export function defaultRounds(designation) {
  return /manager|head|\bgm\b|\bagm\b|\bdgm\b|in-?charge|superintendent/i.test(designation)
    ? [TECH_ROUND, HR_ROUND, 'Director round'] : [TECH_ROUND, HR_ROUND];
}
/** Every stage a candidate of the opening passes, in order. */
export const stagesOf = opening => opening.track === 'driver'
  ? ['Applied', ...(opening.rounds?.length ? opening.rounds : DRIVER_ROUNDS), OFFER_WAITING, OFFER_SENT, FINAL]
  : ['Applied', 'Shortlisted', ...opening.rounds, OFFER_WAITING, OFFER_SENT, FINAL];
/** The stage after this one, or '' at the end. */
export function nextStage(opening, stage) {
  const stages = stagesOf(opening), index = stages.indexOf(stage);
  return index >= 0 && index < stages.length - 1 ? stages[index + 1] : '';
}
/** All posts have a Final candidate: the popup asks to close the opening. */
export const postsFilled = (opening, finals) => opening.status === 'OPEN' && finals >= opening.posts;

/**
 * The approval route of a requisition. Site: PM / HOD (the site's Project Manager in Approval Master › Hierarchy) →
 * Regional HR of the region → Director (any one). Office: its HR Manager → Director. Nobody approves their own
 * requisition: the requester leaves every step, and a step left with nobody is skipped (the Directors' step never is,
 * since three Directors are on it).
 */
export function approvalRoute({code, pm = [], requester = ''}) {
  const actor = text(requester).toLowerCase();
  let steps;
  if (isOfficeSite(code)) steps = [{label: 'Regional HR', approvers: OFFICE_SITES[code].defaultHrManager}, {label: 'Director', approvers: DIRECTORS}];
  else {
    const regional = siteStaffRegionalHr(code);
    if (!regional) return null;
    if (!pm.length) throw fail('Set the Site PM (Project Manager) for this site in Approval Master › Hierarchy before raising a requisition.', 409);
    steps = [{label: 'PM / HOD', approvers: pm}, {label: 'Regional HR', approvers: [regional.username]}, {label: 'Director', approvers: DIRECTORS}];
  }
  return steps.map(step => ({...step, approvers: [...new Set(step.approvers.map(a => text(a).toLowerCase()))].filter(a => a && a !== actor)}))
    .filter(step => step.approvers.length);
}

const one = (value, list, message) => { if (!list.includes(value)) throw fail(message); return value; };
const words = (input, key, label, max, min = 0) => {
  const value = text(input?.[key]);
  if (value.length < min) throw fail(min > 1 ? `${label}: write at least ${min} letters.` : `${label} is required.`);
  if (!plain(value, max)) throw fail(`${label}: at most ${max} letters.`);
  return value;
};
/** The checked requisition, or an error naming the first thing to correct. */
export function checkOpening(input, today) {
  const designation = words(input, 'designation', 'Designation', 120, 2), department = words(input, 'department', 'Department', 120, 2);
  const posts = Number(input?.posts);
  if (!Number.isInteger(posts) || posts < 1 || posts > POSTS_MAX) throw fail(`Number of posts: a whole number from 1 to ${POSTS_MAX}.`);
  const reason = one(text(input?.reason), REASONS, 'Choose the reason: new post, replacement or project expansion.');
  const replacing = words(input, 'replacing', 'Replacing', 200);
  if (reason === 'Replacement' && replacing.length < 2) throw fail('Write whom this post replaces (Employee ID or name).');
  const needBy = text(input?.needBy);
  if (!isDate(needBy)) throw fail('Choose the date the post is needed by.');
  if (needBy < today) throw fail('The required-by date cannot be in the past.');
  const scheme = one(text(input?.scheme), SCHEMES, 'Choose the salary scheme.');
  const track = isDriverOrOperator(designation, department) ? 'driver' : 'staff';
  let rounds = withFixedRounds(Array.isArray(input?.rounds) ? input.rounds.map(text).filter(Boolean) : defaultRounds(designation));
  if (track === 'driver') rounds = [...DRIVER_ROUNDS];
  else {
    if (rounds.length > ROUNDS_MAX) throw fail(`Interview rounds: the Technical round, the HR round and at most ${ROUNDS_MAX - 2} more.`);
    if (rounds.some(r => !plain(r, 40) || [OFFER_WAITING, OFFER_SENT, FINAL, 'Applied', 'Shortlisted'].includes(r))) throw fail('Interview round names: at most 40 letters, and not a stage name.');
    if (new Set(rounds).size !== rounds.length) throw fail('Two interview rounds have the same name.');
  }
  return {designation, department, posts, reason, replacing: reason === 'Replacement' ? replacing : '', needBy, scheme, track, rounds,
    salary: words(input, 'salary', 'Salary', 120, 2), qualification: words(input, 'qualification', 'Qualification', 300, 2),
    experience: words(input, 'experience', 'Experience', 120, 1), work: words(input, 'work', 'Work', 600)};
}

/** The checked candidate (from HR or from the careers page). */
export function checkCandidate(input, {publicForm = false} = {}) {
  const name = words(input, 'name', 'Name', 80, 2);
  if (!/^[\p{L} .'-]+$/u.test(name)) throw fail('Name: letters, spaces, dots and hyphens only.');
  const mobile = text(input?.mobile).replace(/[\s-]/g, '').replace(/^(\+91|0)/, '');
  if (!/^[6-9]\d{9}$/.test(mobile)) throw fail('Mobile: a 10-digit Indian mobile number.');
  const email = text(input?.email).toLowerCase();
  if (email && (!plain(email, 120) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw fail('E-mail is not valid.');
  const source = text(input?.source) || (publicForm ? 'Caliber careers page' : 'Walk-in');
  return {name, mobile, email, place: words(input, 'place', 'Current place', 80), experience: words(input, 'experience', 'Experience', 80),
    expectedSalary: words(input, 'expectedSalary', 'Expected salary', 40), licence: words(input, 'licence', 'Licence', 60),
    source: SOURCES.includes(source) ? source : publicForm ? 'Caliber careers page' : 'Other'};
}

/* ---------- reading ---------- */
const openingColumns = `o.id,o.number,o.site_id AS "siteId",o.site,o.site_code AS "siteCode",o.employee_group AS "group",o.department,o.designation,
  o.track,o.posts,o.reason,o.replacing,to_char(o.need_by,'YYYY-MM-DD') AS "needBy",o.scheme,o.salary,o.qualification,o.experience,o.work,
  o.rounds,o.steps,o.stage,o.status,o.channels,o.kept_open AS "keptOpen",o.history,o.created_by AS "createdBy",o.created_at AS "createdAt",
  o.version,o.papers,(SELECT count(*)::int FROM hr_recruitment_candidates c WHERE c.opening_id=o.id AND c.stage='${FINAL}' AND c.rejected='') AS finals,
  (SELECT count(*)::int FROM hr_recruitment_candidates c WHERE c.opening_id=o.id AND c.stage<>'${FINAL}' AND c.rejected='' AND NOT c.pool) AS active,
  (SELECT count(*)::int FROM hr_recruitment_candidates c WHERE c.opening_id=o.id AND c.stage='${OFFER_WAITING}' AND c.rejected='') AS "offersWaiting"`;
const candidateColumns = `c.id,c.opening_id AS "openingId",c.name,c.mobile,c.email,c.place,c.experience,c.expected_salary AS "expectedSalary",c.licence,
  c.source,c.stage,c.tf_number AS "tfNumber",c.offer,c.interview,c.rejected,c.pool,c.joining_sent_at AS "joiningSentAt",c.history,c.added_by AS "addedBy",
  c.added_at AS "addedAt",c.version,c.scores`;
/** The Technical rounds waiting for the login ($2; $3 = a Director, who passes those with no HOD). */
const mineColumn = `(SELECT count(*)::int FROM hr_recruitment_candidates c WHERE c.opening_id=o.id AND c.stage='${TECH_ROUND}' AND c.rejected='' AND NOT c.pool
  AND c.interview->>'result' IS NULL AND (c.interview->'hods' ? $2 OR ($3 AND coalesce(jsonb_array_length(c.interview->'hods'),0)=0))) AS "interviewsMine"`;
const stepAt = opening => opening.status === 'PENDING' ? opening.steps[opening.stage] : null;
const waitingFor = opening => stepAt(opening)?.approvers || [];
const slug = number => number.replace(/\//g, '-');
/** REQ-26-27-001 (the link) → REQ/26-27/001; anything else → ''. */
export const numberOfSlug = value => { const m = /^REQ[-/](\d{2})-(\d{2})[-/](\d{3,})$/i.exec(text(value)); return m ? `REQ/${m[1]}-${m[2]}/${m[3]}` : ''; };
export const applyLink = number => `${CAREERS_URL}?job=${encodeURIComponent(slug(number))}`;

function shape(row, actor) {
  const opening = {...row, filled: postsFilled(row, row.finals), applyLink: row.status === 'OPEN' ? applyLink(row.number) : ''};
  opening.waitingFor = waitingFor(opening);
  opening.canApprove = opening.waitingFor.includes(actor);
  return opening;
}
const event = (by, action, note = '') => ({at: new Date().toISOString(), by, action, ...(note ? {note} : {})});

/* Telegram buttons (owner, 15 Dec 2026: "Telegram me approve button bhi do"): the requisition step and the Director's
   offer approval can be decided on CMLLHRBOT. callback_data (64 bytes at most): rc:<kind>:<uuid>[:<step>].
   a / r / R / b: approve, reject (asks again), reject confirmed, back; o / x / X / B the same for an offer. */
const tap = (text, data) => ({text, callback_data: data});
const openLine = [{text: 'Open Caliber HR', url: HR_URL}];
export const askMarkup = (id, stage) => ({inline_keyboard: [[tap('✅ Approve', `rc:a:${id}:${stage}`), tap('❌ Reject', `rc:r:${id}:${stage}`)], openLine]});
export const interviewMarkup = (id, sent) => ({inline_keyboard: [[tap('✅ Pass', `rc:p:${id}:${sent}`), tap('❌ Fail', `rc:f:${id}:${sent}`)], openLine]});
const failMarkup = (id, sent) => ({inline_keyboard: [[tap('❌ Yes, fail', `rc:F:${id}:${sent}`), tap('↩ Back', `rc:k:${id}:${sent}`)], openLine]});
export const offerMarkup = id => ({inline_keyboard: [[tap('✅ Approve offer', `rc:o:${id}`), tap('❌ Reject offer', `rc:x:${id}`)], openLine]});
const confirmMarkup = (yes, back) => ({inline_keyboard: [[tap('❌ Yes, reject', yes), tap('↩ Back', back)], openLine]});
const openOnly = {inline_keyboard: [openLine]};
const stamp = () => new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date()).replace(/\//g, '-');
/** The event keys of the messages that ask one requisition step, and one offer. */
export const askKey = (id, stage) => `recruitment:${id}:ask:${stage}:`;
export const offerKey = (openingId, candidateId) => `recruitment:${openingId}:offer:${candidateId}:`;
/** The messages asking the HOD for one candidate's Technical round: all of them, or those of one asking (sent). */
export const interviewKey = (openingId, candidateId, sent) => `recruitment:${openingId}:interview:${candidateId}:${sent === undefined ? '' : sent + ':'}`;

export function createRecruitment(pool, {today = indiaDay, closeMessages = closeTelegramMessages} = {}) {
  /** The login's sites (null = all), or a 403 when the login has no Recruitment Management. Directors and approvers
      named on a requisition may act on it without the menu. */
  const scopeOf = async (db, profile) => grantedMenus(profile).has(MENU) ? {sites: await siteIds(db, profile), menu: true} : {sites: [], menu: false};
  const actorOf = profile => text(profile?.actor).toLowerCase();
  const visible = `(o.site_id=ANY($1::uuid[]) OR $1::uuid[] IS NULL OR o.steps->o.stage->'approvers' ? $2 OR ($3 AND EXISTS(SELECT 1 FROM hr_recruitment_candidates w WHERE w.opening_id=o.id AND w.stage='${OFFER_WAITING}' AND w.rejected=''))
    OR EXISTS(SELECT 1 FROM hr_recruitment_candidates v WHERE v.opening_id=o.id AND v.stage='${TECH_ROUND}' AND v.rejected='' AND NOT v.pool
      AND v.interview->>'result' IS NULL AND (v.interview->'hods' ? $2 OR $3)))`;
  const scopeArgs = (scope, actor) => [scope.menu ? scope.sites : [], actor, DIRECTORS.includes(actor)];

  async function lockOpening(db, profile, id, version) {
    const scope = await scopeOf(db, profile), actor = actorOf(profile);
    await db.query('SELECT id FROM hr_recruitment_openings WHERE id::text=$1 FOR UPDATE', [id]);
    const row = (await db.query(`SELECT ${openingColumns} FROM hr_recruitment_openings o WHERE o.id::text=$4 AND ${visible}`, [...scopeArgs(scope, actor), id])).rows[0];
    if (!row) throw fail('This opening is not open to your login.', 404);
    if (version !== undefined && Number(version) !== row.version) throw fail('Someone changed this opening a moment ago. It is shown again; check it and try once more.', 409);
    return {opening: row, scope, actor};
  }
  const needMenu = scope => { if (!scope.menu) throw fail('Recruitment Management access is required.', 403); };
  const save = (db, opening, fields, history) => db.query(`UPDATE hr_recruitment_openings SET ${Object.keys(fields).map((k, i) => `${k}=$${i + 3}`).join(',')}${Object.keys(fields).length ? ',' : ''}
      history=history||$2::jsonb,updated_at=now(),version=version+1 WHERE id=$1`, [opening.id, JSON.stringify([history]), ...Object.values(fields).map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : v)]);
  const audit = (db, actor, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'recruitment',$3,$4)", [actor, action, id, detail]);
  const tell = (db, opening, key, actors, lines, actor, markup = null) => {
    const to = [...new Set(actors)].filter(a => a && a !== actor);
    return to.length ? queueTelegram(db, `recruitment:${opening.id}:${key}`, to, [...lines, '', markup ? 'Approve here or in Caliber HR.' : `Open Caliber HR: ${HR_URL}`].join('\n'), 'mt', markup || openOnly) : null;
  };
  const library = createQuestionLibrary({audit});
  const libraryAs = async (db, profile) => ({menu: (await scopeOf(db, profile)).menu, actor: actorOf(profile)});
  const hierarchyStep = async (db, code, label) => {
    const hierarchy = (await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1 AND status='ACTIVE'", [code])).rows[0];
    return [...new Set((hierarchy?.data?.steps || []).filter(s => s.label === label).flatMap(s => s.approvers || []).map(a => text(a).toLowerCase()).filter(Boolean))];
  };
  const sitePm = (db, code) => hierarchyStep(db, code, PM_LABEL);
  /** Who passes the Technical round: the HOD HR picks at an office, the site's PM at a site (none = a Director). */
  async function hodsFor(db, opening, input, actor) {
    if (isOfficeSite(opening.siteCode)) {
      const hod = text(input?.hod).toLowerCase();
      if (!LOGIN.test(hod)) throw fail('Choose the HOD who takes the Technical round (their Pulse login).');
      if (hod === actor) throw fail('Choose another HOD: the person who sends the candidate does not pass the round.');
      return [hod];
    }
    return (await sitePm(db, opening.siteCode)).filter(a => a !== actor);
  }
  const hodText = interview => interview?.hods?.length ? `${interview.hods.join(', ')} (HOD) or a Director` : 'a Director';
  /** The Technical round asked anew: CMLLHRBOT tells the HOD (with Pass / Fail), or the Directors when there is none. */
  async function askInterview(db, opening, candidate, hods, actor) {
    const sent = (Number(candidate.interview?.sent) || 0) + 1, interview = {hods, sent, sentBy: actor, sentAt: new Date().toISOString()};
    await tell(db, opening, `interview:${candidate.id}:${sent}:ask`, hods.length ? hods : DIRECTORS, ['🧑‍💼 Technical round waiting for you', head(opening),
      `Candidate: ${candidate.name}${candidate.experience ? ' · ' + candidate.experience : ''}`, `Sent by ${actor}`, 'Pass the candidate to the HR round, or fail (a reason is needed).'], actor, interviewMarkup(candidate.id, sent));
    return interview;
  }
  const loginChoices = async () => {
    const out = new Map();
    for (const sql of ["SELECT actor,name FROM hr_task_people", "SELECT actor,'' AS name FROM hr_telegram_accounts"]) {
      try { for (const r of (await pool.query(sql + ' LIMIT 2000')).rows) { const actor = text(r.actor).toLowerCase(); if (LOGIN.test(actor) && !out.get(actor)) out.set(actor, text(r.name)); } } catch { /* the table is not there */ }
    }
    return [...out].map(([actor, name]) => ({actor, name})).sort((a, b) => a.actor.localeCompare(b.actor));
  };
  const head = opening => `${opening.number} · ${opening.designation} · ${opening.site} · ${opening.posts} post${opening.posts === 1 ? '' : 's'}`;

  async function transaction(work) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await work(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
  }

  async function lockCandidate(db, profile, input) {
    const {opening, scope, actor} = await lockOpening(db, profile, text(input?.openingId), undefined);
    const candidate = (await db.query(`SELECT ${candidateColumns} FROM hr_recruitment_candidates c WHERE c.id::text=$1 AND c.opening_id=$2 FOR UPDATE`, [text(input?.candidateId), opening.id])).rows[0];
    if (!candidate) throw fail('This candidate is not on the opening.', 404);
    if (input?.version !== undefined && Number(input.version) !== candidate.version) throw fail('Someone changed this candidate a moment ago. It is shown again; try once more.', 409);
    return {opening, candidate, scope, actor};
  }
  const saveCandidate = (db, candidate, fields, history) => db.query(`UPDATE hr_recruitment_candidates SET ${Object.keys(fields).map((k, i) => `${k}=$${i + 3}`).join(',')}${Object.keys(fields).length ? ',' : ''}
      history=history||$2::jsonb,version=version+1 WHERE id=$1`, [candidate.id, JSON.stringify([history]), ...Object.values(fields).map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : v)]);
  const counts = async (db, id) => (await db.query(`SELECT count(*) FILTER (WHERE stage='${FINAL}' AND rejected='')::int AS finals FROM hr_recruitment_candidates WHERE opening_id=$1`, [id])).rows[0].finals;

  const actions = {
    ...Object.fromEntries(Object.keys(library.actions).map(name => [name, async (db, profile, input) => library.actions[name](db, await libraryAs(db, profile), input)])),
    /** The question paper of a round of the opening. It is fixed on the opening the first time it is opened, so every
        candidate of the opening gets the same paper (owner, 15 Dec 2026, "as recommended"). */
    async paper(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.openingId), undefined); needMenu(scope);
      const round = text(input?.round), set = setOfRound(round);
      if (!stagesOf(opening).includes(round) || !set) throw fail('This round is not held with a question paper.');
      if (opening.papers?.[round]) return {paper: opening.papers[round], fixed: true};
      if (opening.status !== 'OPEN') throw fail('This opening is not open.', 409);
      const {entry, common} = await library.entryOf(db, opening.department, opening.designation);
      if (!entry) throw fail(`The Question Library has no questions for ${opening.designation} (${opening.department}). Add them there first.`, 404);
      const paper = {...paperOf(entry, common, set), round, fixedBy: actor, fixedAt: new Date().toISOString(), libraryVersion: entry.version};
      if (!paper.questions.length) throw fail(`The Question Library has no ${paper.title} questions for ${opening.designation}. Add them there first.`, 404);
      await save(db, opening, {papers: {...(opening.papers || {}), [round]: paper}}, event(actor, `Question paper fixed: ${round}`, `${paper.questions.length} questions, ${paper.max} marks, pass ${paper.passMark}%`));
      await audit(db, actor, 'PAPER', opening.id, {number: opening.number, round, questions: paper.questions.length, max: paper.max, status: paper.status});
      return {paper, fixed: false};
    },
    /** The marks of a candidate in the round the candidate is in. */
    async score(db, profile, input) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('This opening is not open.', 409);
      if (candidate.rejected || candidate.pool) throw fail('This candidate is no longer in the process.', 409);
      const round = text(input?.round);
      if (round !== candidate.stage) throw fail(`${candidate.name} is at ${candidate.stage}: marks are written for that round.`, 409);
      const paper = opening.papers?.[round];
      if (!paper) throw fail('Open the question paper of this round first.', 409);
      const result = scorePaper(paper, input?.marks), note = text(input?.note).slice(0, 300);
      const scores = {...(candidate.scores || {}), [round]: {...result, ...(note ? {note} : {}), by: actor, at: new Date().toISOString()}};
      await saveCandidate(db, candidate, {scores}, event(actor, `Marks: ${round}`, `${result.total}/${result.max} (${result.percent}%), ${result.pass ? 'passed' : `below the pass mark of ${result.passMark}%`}`));
      await audit(db, actor, 'SCORE', candidate.id, {number: opening.number, name: candidate.name, round, total: result.total, max: result.max, percent: result.percent, pass: result.pass});
      return {saved: true, ...result};
    },
    async create(db, profile, input) {
      const scope = await scopeOf(db, profile); needMenu(scope);
      const actor = actorOf(profile), form = checkOpening(input, today());
      const site = (await db.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::uuid[] IS NULL OR id=ANY($2))", [text(input?.siteId), scope.sites])).rows[0];
      if (!site) throw fail('Choose a site of your login.', 403);
      // The site's PM as Approval Master › Hierarchy saves it (as the new employee route reads it).
      const pm = isOfficeSite(site.code) ? [] : await sitePm(db, site.code);
      const steps = approvalRoute({code: site.code, pm, requester: actor});
      if (!steps) throw fail(`${site.name} has no recruitment approval route yet (only the NCL and WCL sites and the two offices have one).`, 409);
      const fy = financialYear(today());
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['recruitment-number:' + fy]);
      const last = (await db.query("SELECT coalesce(max(substring(number from '[0-9]+$')::int),0) AS n FROM hr_recruitment_openings WHERE number LIKE $1", [`REQ/${fy}/%`])).rows[0].n;
      const id = randomUUID(), number = openingNumber(fy, last + 1), group = isOfficeSite(site.code) ? 'Corporate / HO' : 'OB / COAL';
      await db.query(`INSERT INTO hr_recruitment_openings(id,number,site_id,site,site_code,employee_group,department,designation,track,posts,reason,replacing,need_by,
          scheme,salary,qualification,experience,work,rounds,steps,stage,status,history,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15,$16,$17,$18,$19,$20,0,'PENDING',$21,$22)`,
      [id, number, site.id, site.name, site.code, group, form.department, form.designation, form.track, form.posts, form.reason, form.replacing, form.needBy,
        form.scheme, form.salary, form.qualification, form.experience, form.work, JSON.stringify(form.rounds), JSON.stringify(steps),
        JSON.stringify([event(actor, 'Raised', `waiting for ${steps[0].label}`)]), actor]);
      await audit(db, actor, 'CREATE', id, {number, site: site.name, ...form, steps});
      const opening = {id, number, designation: form.designation, site: site.name, posts: form.posts};
      await tell(db, opening, 'ask:0:1', steps[0].approvers, [`📋 Manpower Requisition waiting for your approval (${steps[0].label})`, head(opening),
        `Reason: ${form.reason}${form.replacing ? ' – ' + form.replacing : ''}`, `Salary: ${form.salary} (${form.scheme})`, `Raised by ${actor}`], actor, askMarkup(id, 0));
      return {created: true, id, number, waitingFor: steps[0].label};
    },
    async approve(db, profile, input, closing) {
      const {opening, actor} = await lockOpening(db, profile, text(input?.id), input?.version);
      if (opening.status !== 'PENDING') throw fail('This requisition is not waiting for approval.', 409);
      const step = opening.steps[opening.stage];
      if (!step.approvers.includes(actor)) throw fail(`Only ${step.label} (${step.approvers.join(', ')}) approves this step.`, 403);
      const stage = opening.stage + 1, done = stage >= opening.steps.length;
      await save(db, opening, {stage, status: done ? 'APPROVED' : 'PENDING'}, event(actor, `Approved as ${step.label}`, text(input?.note).slice(0, 300)));
      await audit(db, actor, 'APPROVE', opening.id, {number: opening.number, step: step.label, ...(input?.telegram ? {telegram: true} : {})});
      closing.push({like: askKey(opening.id, opening.stage) + '%', note: `✅ Approved as ${step.label} by ${actor} on ${stamp()}${input?.telegram ? ' (Telegram)' : ''}.\nNothing more to do here.`});
      if (done) await tell(db, opening, `approved:${opening.version}`, [opening.createdBy], ['✅ Manpower Requisition approved', head(opening), `Final approval by ${actor}. Publish it to the job portal.`], actor);
      else await tell(db, opening, `ask:${stage}:${opening.version}`, opening.steps[stage].approvers, [`📋 Manpower Requisition waiting for your approval (${opening.steps[stage].label})`,
        head(opening), `Reason: ${opening.reason}`, `Salary: ${opening.salary} (${opening.scheme})`, `Approved by ${actor} (${step.label})`], actor, askMarkup(opening.id, stage));
      return {approved: true, final: done};
    },
    async reject(db, profile, input, closing) {
      const {opening, actor} = await lockOpening(db, profile, text(input?.id), input?.version);
      if (opening.status !== 'PENDING') throw fail('This requisition is not waiting for approval.', 409);
      const step = opening.steps[opening.stage], reason = words(input, 'reason', 'Reason', 300, 5);
      if (!step.approvers.includes(actor)) throw fail(`Only ${step.label} (${step.approvers.join(', ')}) decides this step.`, 403);
      await save(db, opening, {status: 'REJECTED'}, event(actor, `Rejected as ${step.label}`, reason));
      await audit(db, actor, 'REJECT', opening.id, {number: opening.number, step: step.label, reason});
      closing.push({like: askKey(opening.id, opening.stage) + '%', note: `❌ Rejected as ${step.label} by ${actor} on ${stamp()}: ${reason}\nNothing more to do here.`});
      await tell(db, opening, `rejected:${opening.version}`, [opening.createdBy], ['❌ Manpower Requisition rejected', head(opening), `By ${actor} (${step.label}): ${reason}`], actor);
      return {rejected: true};
    },
    async publish(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.id), input?.version); needMenu(scope);
      if (opening.status !== 'APPROVED') throw fail('Only an approved requisition is published.', 409);
      const channels = (Array.isArray(input?.channels) ? input.channels : []).map(text).filter(c => CHANNELS.includes(c));
      if (!channels.includes('Caliber careers page')) channels.unshift('Caliber careers page');
      await save(db, opening, {status: 'OPEN', channels: [...new Set(channels)]}, event(actor, 'Published', channels.join(', ')));
      await audit(db, actor, 'PUBLISH', opening.id, {number: opening.number, channels});
      return {published: true, applyLink: applyLink(opening.number)};
    },
    async close(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.id), input?.version); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('Only an open opening is closed.', 409);
      const pooled = (await db.query(`UPDATE hr_recruitment_candidates SET pool=true,version=version+1,history=history||$2::jsonb
        WHERE opening_id=$1 AND stage<>'${FINAL}' AND rejected='' AND NOT pool RETURNING id`, [opening.id, JSON.stringify([event(actor, 'Position filled: kept in talent pool')])])).rowCount;
      await save(db, opening, {status: 'CLOSED', kept_open: ''}, event(actor, 'Closed', `${opening.finals} of ${opening.posts} filled; ${pooled} to the talent pool`));
      await audit(db, actor, 'CLOSE', opening.id, {number: opening.number, finals: opening.finals, posts: opening.posts, pooled});
      const rhr = opening.steps.find(s => s.label === 'Regional HR')?.approvers || [];
      await tell(db, opening, `closed:${opening.version}`, [...rhr, opening.createdBy], ['✅ Opening closed', head(opening),
        `${opening.finals} of ${opening.posts} posts filled · closed by ${actor} · taken off the job portal`], actor);
      return {closed: true, pooled};
    },
    async keepOpen(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.id), input?.version); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('Only an open opening is kept open.', 409);
      const reason = words(input, 'reason', 'Reason', 300, 5);
      await save(db, opening, {kept_open: reason}, event(actor, 'Posts filled, kept open', reason));
      await audit(db, actor, 'KEEP_OPEN', opening.id, {number: opening.number, reason});
      return {keptOpen: true};
    },
    async reopen(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.id), input?.version); needMenu(scope);
      if (opening.status !== 'CLOSED') throw fail('Only a closed opening is reopened.', 409);
      const reason = words(input, 'reason', 'Reason', 300, 5);
      await save(db, opening, {status: 'OPEN', kept_open: ''}, event(actor, 'Reopened', reason));
      await audit(db, actor, 'REOPEN', opening.id, {number: opening.number, reason});
      return {reopened: true};
    },
    async addCandidate(db, profile, input) {
      const {opening, scope, actor} = await lockOpening(db, profile, text(input?.openingId), undefined); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('Candidates are added only to an open opening.', 409);
      return addCandidate(db, opening, checkCandidate(input), actor);
    },
    async move(db, profile, input) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('This opening is not open: nothing can be moved.', 409);
      if (candidate.rejected || candidate.pool) throw fail('This candidate is no longer in the process.', 409);
      if (candidate.stage === TECH_ROUND && opening.track === 'staff') throw fail(`The Technical round is passed only by ${hodText(candidate.interview)}.`, 409);
      const next = nextStage(opening, candidate.stage);
      if (!next || [OFFER_SENT].includes(next)) throw fail(next === OFFER_SENT ? 'A Director approves the offer before it is sent.' : 'This candidate is at the last stage.', 409);
      const fields = {stage: next};
      let note = text(input?.note).slice(0, 300);
      /* Below the pass mark: a warning, and the candidate moves on only with a written reason (owner, 15 Dec 2026,
         "as recommended"). A round held without marks is noted. */
      if (setOfRound(candidate.stage)) {
        const score = candidate.scores?.[candidate.stage];
        if (score && !score.pass) {
          const reason = words(input, 'belowReason', `${candidate.name} scored ${score.percent}%, below the pass mark of ${score.passMark}%. The reason to move on`, 300, 10);
          note = [`Below the pass mark (${score.percent}% of ${score.passMark}%): ${reason}`, note].filter(Boolean).join(' · ');
        } else note = [score ? `${candidate.stage}: ${score.percent}%` : `${candidate.stage}: no marks written`, note].filter(Boolean).join(' · ');
      }
      if (next === 'Vehicle trial' || candidate.stage === 'Vehicle trial') {
        const tf = text(input?.tfNumber || candidate.tfNumber).toUpperCase();
        if (candidate.stage === 'Vehicle trial' && !TF_NUMBER.test(tf)) throw fail('Write the Trial Form number (TF/2026-27/015) of the passed vehicle trial first.');
        if (tf && !TF_NUMBER.test(tf)) throw fail('Trial Form number: TF/2026-27/015.');
        if (tf) fields.tf_number = tf;
        if (candidate.stage === 'Vehicle trial') note = note || `Trial PASS (${tf})`;
      }
      if (next === TECH_ROUND && opening.track === 'staff') {
        fields.interview = await askInterview(db, opening, candidate, await hodsFor(db, opening, input, actor), actor);
        note = note || `With ${hodText(fields.interview)}`;
      }
      if (next === OFFER_WAITING) {
        const salary = words(input, 'salary', 'Offered salary', 120, 2), joiningDate = text(input?.joiningDate);
        if (!isDate(joiningDate) || joiningDate < today()) throw fail('Choose a joining date from today on.');
        fields.offer = {salary, joiningDate, proposedBy: actor, proposedAt: new Date().toISOString()};
        note = [`Offer ${salary}, joining ${joiningDate}`, note].filter(Boolean).join(' · '); // the marks or the reason below the pass mark stay in the history
        /* Owner, 15 Dec 2026: "offer letter Telegram pe mat bhejo": no offer on Telegram; the Directors approve it in HR Pulse. */
      }
      if (next === FINAL) {
        if (candidate.stage !== OFFER_SENT) throw fail('Only a candidate with an offer sent can accept it.', 409);
        note = 'Offer accepted';
      }
      await saveCandidate(db, candidate, fields, event(actor, next, note));
      await audit(db, actor, 'MOVE', candidate.id, {number: opening.number, name: candidate.name, from: candidate.stage, to: next});
      const finals = await counts(db, opening.id);
      return {moved: true, stage: next, finals, posts: opening.posts, filled: next === FINAL && postsFilled(opening, finals)};
    },
    async approveOffer(db, profile, input, closing) {
      const {opening, candidate, actor} = await lockCandidate(db, profile, input);
      if (!DIRECTORS.includes(actor)) throw fail('Only a Director approves an offer.', 403);
      if (candidate.stage !== OFFER_WAITING || candidate.rejected) throw fail('This offer is not waiting for a Director.', 409);
      if (candidate.offer?.proposedBy === actor) throw fail('You proposed this offer: another Director approves it.', 403);
      await saveCandidate(db, candidate, {stage: OFFER_SENT, offer: {...candidate.offer, approvedBy: actor, approvedAt: new Date().toISOString()}}, event(actor, 'Offer approved by Director'));
      await audit(db, actor, 'APPROVE_OFFER', candidate.id, {number: opening.number, name: candidate.name, offer: candidate.offer, ...(input?.telegram ? {telegram: true} : {})});
      closing.push({like: offerKey(opening.id, candidate.id) + '%', note: `✅ Offer approved by ${actor} on ${stamp()}${input?.telegram ? ' (Telegram)' : ''}.\nNothing more to do here.`});
      return {approved: true};
    },
    async rejectCandidate(db, profile, input, closing) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input);
      const reason = words(input, 'reason', 'Reason', 300, 3);
      if (candidate.rejected) throw fail('This candidate is already out of the process.', 409);
      const director = DIRECTORS.includes(actor) && candidate.stage === OFFER_WAITING;
      if (!scope.menu && !director) throw fail('Recruitment Management access is required.', 403);
      if (opening.status !== 'OPEN' && !(candidate.stage === FINAL && opening.status === 'CLOSED')) throw fail('This opening is not open.', 409);
      const label = candidate.stage === FINAL ? `Did not join: ${reason}` : `${candidate.stage}: ${reason}`;
      await saveCandidate(db, candidate, {rejected: label.slice(0, 300)}, event(actor, candidate.stage === FINAL ? 'Did not join' : 'Rejected', reason));
      await audit(db, actor, 'REJECT_CANDIDATE', candidate.id, {number: opening.number, name: candidate.name, stage: candidate.stage, reason});
      if (candidate.stage === TECH_ROUND && candidate.interview?.sent) closing.push({like: interviewKey(opening.id, candidate.id) + '%', note: `Taken out by ${actor} on ${stamp()}: ${reason}\nNothing more to do here.`});
      if (candidate.stage === OFFER_WAITING) closing.push({like: offerKey(opening.id, candidate.id) + '%', note: `❌ Offer rejected by ${actor} on ${stamp()}: ${reason}\nNothing more to do here.`});
      return {rejected: true};
    },
    /** The Technical round's result, by its HOD or a Director: Pass moves to the HR round, Fail takes the candidate out. */
    async interview(db, profile, input, closing) {
      const {opening, candidate, actor} = await lockCandidate(db, profile, input);
      if (opening.status !== 'OPEN') throw fail('This opening is not open.', 409);
      if (candidate.rejected || candidate.pool || candidate.stage !== TECH_ROUND || candidate.interview?.result) throw fail('This candidate is not waiting for the Technical round.', 409);
      const asked = candidate.interview || {hods: []};
      if (!(asked.hods || []).includes(actor) && !DIRECTORS.includes(actor)) throw fail(`The Technical round is passed only by ${hodText(asked)}.`, 403);
      const result = text(input?.result).toUpperCase();
      if (!['PASS', 'FAIL'].includes(result)) throw fail('Pass or fail the candidate.');
      const note = result === 'FAIL' ? words(input, 'reason', 'Reason', 300, 3) : words(input, 'remark', 'Remark', 300);
      const done = {...asked, result, by: actor, at: new Date().toISOString(), ...(note ? {note} : {}), ...(input?.telegram ? {telegram: true} : {})};
      const stage = result === 'PASS' ? nextStage(opening, TECH_ROUND) : TECH_ROUND;
      if (result === 'PASS') await saveCandidate(db, candidate, {stage, interview: done}, event(actor, 'Technical round passed', note));
      else await saveCandidate(db, candidate, {rejected: `${TECH_ROUND}: ${note}`.slice(0, 300), interview: done}, event(actor, 'Technical round failed', note));
      await audit(db, actor, result === 'PASS' ? 'INTERVIEW_PASS' : 'INTERVIEW_FAIL', candidate.id, {number: opening.number, name: candidate.name, hods: asked.hods || [], note, ...(input?.telegram ? {telegram: true} : {})});
      closing.push({like: interviewKey(opening.id, candidate.id) + '%', note: `${result === 'PASS' ? '✅ Passed' : '❌ Failed'} by ${actor} on ${stamp()}${input?.telegram ? ' (Telegram)' : ''}${note ? ': ' + note : ''}\nNothing more to do here.`});
      /* The result goes to HR ('interviewed:', so the closing above never takes it). A pass makes the HR round due (owner,
         15 Dec 2026: "add telegram notification to HR when HR round is due"): the site's HR Manager in Approval Master ›
         Hierarchy, the HR who raised the opening and the HR who sent the candidate to the round; never the HOD who passed. */
      const hr = result === 'PASS' ? [...(isOfficeSite(opening.siteCode) ? [] : await hierarchyStep(db, opening.siteCode, SITE_HR_LABEL)), opening.createdBy, asked.sentBy] : [asked.sentBy];
      await tell(db, opening, `interviewed:${candidate.id}:${asked.sent || 0}`, hr.filter(a => a && a !== 'HR Pulse'), result === 'PASS'
        ? [`🗓️ ${stage} due: ${candidate.name}`, head(opening), `Mobile: ${candidate.mobile}`, `Technical round passed by ${actor}${note ? ': ' + note : ''}.`, `Take the ${stage} and press Next in Recruitment Management.`]
        : [`❌ Technical round of ${candidate.name} failed by ${actor}`, head(opening), `Reason: ${note}`], actor);
      return {decided: true, result, stage};
    },
    /** HR picks another HOD (an office), or asks the site's PM again: the earlier messages stop working. */
    async changeHod(db, profile, input, closing) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input); needMenu(scope);
      if (opening.status !== 'OPEN') throw fail('This opening is not open.', 409);
      if (candidate.rejected || candidate.pool || candidate.stage !== TECH_ROUND || candidate.interview?.result) throw fail('This candidate is not waiting for the Technical round.', 409);
      const before = candidate.interview, interview = await askInterview(db, opening, candidate, await hodsFor(db, opening, input, actor), actor);
      await saveCandidate(db, candidate, {interview}, event(actor, 'Technical round sent again', `With ${hodText(interview)}`));
      await audit(db, actor, 'CHANGE_HOD', candidate.id, {number: opening.number, name: candidate.name, from: before?.hods || [], to: interview.hods});
      if (before?.sent) closing.push({like: interviewKey(opening.id, candidate.id, before.sent) + '%', note: `♻️ Sent again to ${hodText(interview)} by ${actor} on ${stamp()}.\nNothing more to do here.`});
      return {sent: true, hods: interview.hods};
    },
    async setTf(db, profile, input) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input); needMenu(scope);
      const tf = text(input?.tfNumber).toUpperCase();
      if (opening.track !== 'driver') throw fail('A Trial Form number is only for drivers and operators.');
      if (!TF_NUMBER.test(tf)) throw fail('Trial Form number: TF/2026-27/015.');
      await saveCandidate(db, candidate, {tf_number: tf}, event(actor, 'Trial Form number', tf));
      return {saved: true};
    },
    async sentToJoining(db, profile, input) {
      const {opening, candidate, scope, actor} = await lockCandidate(db, profile, input); needMenu(scope);
      if (candidate.stage !== FINAL || candidate.rejected) throw fail('Only a Final candidate goes to the joining form.', 409);
      await saveCandidate(db, candidate, {joining_sent_at: new Date().toISOString()}, event(actor, 'Sent to the joining form'));
      await audit(db, actor, 'TO_JOINING', candidate.id, {number: opening.number, name: candidate.name});
      return {sent: true};
    },
  };

  async function addCandidate(db, opening, form, actor) {
    const id = randomUUID();
    const added = await db.query(`INSERT INTO hr_recruitment_candidates(id,opening_id,name,mobile,email,place,experience,expected_salary,licence,source,stage,history,added_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Applied',$11,$12) ON CONFLICT (opening_id,mobile) DO NOTHING`,
    [id, opening.id, form.name, form.mobile, form.email, form.place, form.experience, form.expectedSalary, form.licence, form.source,
      JSON.stringify([event(actor, 'Applied', form.source)]), actor]);
    if (!added.rowCount) throw fail(`Mobile ${form.mobile} has already applied for ${opening.number}.`, 409);
    return {added: true, id};
  }

  // Applications from one address in the last hour (kept in memory, so it restarts with the server).
  const recent = new Map();
  const tooMany = address => {
    const now = Date.now(), list = (recent.get(address) || []).filter(at => now - at < 3_600_000);
    if (list.length >= 10) return true;
    list.push(now); recent.set(address, list);
    if (recent.size > 5000) recent.clear();
    return false;
  };
  const publicOpening = row => ({job: slug(row.number), number: row.number, designation: row.designation, department: row.department, site: row.site,
    posts: row.posts, work: row.work, qualification: row.qualification, experience: row.experience, salary: row.salary,
    driver: row.track === 'driver', needBy: row.needBy, status: row.status === 'OPEN' ? 'Open' : 'Position filled'});

  /** One action in one transaction. The Telegram messages of a step decided by it lose their buttons after the commit
      (never waited for, never inside the transaction: it calls Telegram). */
  async function recruitmentAction(profile, input) {
    const action = text(input?.action);
    if (!Object.hasOwn(actions, action)) throw fail('Unknown recruitment action.');
    const closing = [];
    const result = await transaction(db => actions[action](db, profile, input, closing));
    for (const item of closing) Promise.resolve().then(() => closeMessages(pool, item)).catch(() => {});
    return result;
  }
  /** A tap on CMLLHRBOT by a linked login: {text} to answer, and {markup} for the tapped message when it only changes
      (asking again before a reject). The rules are those of HR Pulse: only the person of the step, the offer for a
      Director who did not propose it. */
  async function recruitmentTap(actor, data) {
    const m = /^rc:([arRboxXBpfFk]):([0-9a-f-]{36})(?::(\d{1,3}))?$/.exec(text(data));
    if (!m || !actor) return {text: 'Unknown action.'};
    const [, kind, id, stageText] = m, profile = {actor: text(actor).toLowerCase(), name: actor, permissions: {hrDesktopAccess: []}};
    const decided = history => { const last = (history || []).at(-1); return {text: `Already decided: ${last?.action || 'done'} by ${last?.by || '-'}.`, markup: openOnly}; };
    try {
      if ('arRb'.includes(kind)) {
        const o = (await pool.query('SELECT id,number,status,stage,history,version FROM hr_recruitment_openings WHERE id::text=$1', [id])).rows[0];
        if (!o) return {text: 'This requisition is not in Caliber HR.', markup: openOnly};
        const stage = Number(stageText);
        if (o.status !== 'PENDING' || o.stage !== stage) return decided(o.history);
        if (kind === 'r') return {text: `Reject ${o.number}? Tap "Yes, reject".`, markup: confirmMarkup(`rc:R:${id}:${stage}`, `rc:b:${id}:${stage}`)};
        if (kind === 'b') return {text: 'Not rejected.', markup: askMarkup(id, stage)};
        if (kind === 'a') { const r = await recruitmentAction(profile, {action: 'approve', id, version: o.version, telegram: true}); return {text: r.final ? `${o.number} approved. HR can publish it now.` : `${o.number} approved. Sent to the next step.`}; }
        await recruitmentAction(profile, {action: 'reject', id, version: o.version, reason: 'Rejected on Telegram'});
        return {text: `${o.number} rejected.`};
      }
      if ('pfFk'.includes(kind)) {
        const c = (await pool.query('SELECT id,opening_id AS "openingId",name,stage,rejected,pool,interview,history,version FROM hr_recruitment_candidates WHERE id::text=$1', [id])).rows[0];
        if (!c) return {text: 'This candidate is not in Caliber HR.', markup: openOnly};
        const sent = Number(stageText);
        if (c.stage !== TECH_ROUND || c.rejected || c.pool || c.interview?.result || Number(c.interview?.sent) !== sent) return decided(c.history);
        if (kind === 'f') return {text: `Fail ${c.name}? Tap "Yes, fail".`, markup: failMarkup(id, sent)};
        if (kind === 'k') return {text: 'Not failed.', markup: interviewMarkup(id, sent)};
        const ref = {action: 'interview', openingId: c.openingId, candidateId: c.id, version: c.version, telegram: true};
        if (kind === 'p') { await recruitmentAction(profile, {...ref, result: 'PASS'}); return {text: `${c.name} passed the Technical round. The HR round is next.`}; }
        await recruitmentAction(profile, {...ref, result: 'FAIL', reason: 'Failed on Telegram'});
        return {text: `${c.name} failed the Technical round.`};
      }
      const c = (await pool.query('SELECT id,opening_id AS "openingId",name,stage,rejected,history,version FROM hr_recruitment_candidates WHERE id::text=$1', [id])).rows[0];
      if (!c) return {text: 'This offer is not in Caliber HR.', markup: openOnly};
      if (c.stage !== OFFER_WAITING || c.rejected) return decided(c.history);
      if (kind === 'x') return {text: `Reject the offer for ${c.name}? Tap "Yes, reject".`, markup: confirmMarkup(`rc:X:${id}`, `rc:B:${id}`)};
      if (kind === 'B') return {text: 'Not rejected.', markup: offerMarkup(id)};
      const ref = {openingId: c.openingId, candidateId: c.id, version: c.version};
      if (kind === 'o') { await recruitmentAction(profile, {action: 'approveOffer', ...ref, telegram: true}); return {text: `Offer for ${c.name} approved.`}; }
      await recruitmentAction(profile, {action: 'rejectCandidate', ...ref, reason: 'Offer rejected on Telegram'});
      return {text: `Offer for ${c.name} rejected.`};
    } catch (error) {
      return {text: String(error?.status && error.message ? error.message : 'Could not be saved. Try again in Caliber HR.').slice(0, 190)};
    }
  }

  return {
    /** Openings of the login (or the candidates of one opening with ?opening=id). */
    async recruitment(profile, params) {
      const scope = await scopeOf(pool, profile), actor = actorOf(profile);
      const openingId = text(params?.get?.('opening')), trialsOf = text(params?.get?.('trials'));
      if (text(params?.get?.('library'))) return library.read(pool, {menu: scope.menu, actor}, params);
      /* The Trial Form number to pick (owner, 15 Dec 2026: "add dropdowns in other recruitment panels too"): the vehicle
         trials passed at the opening's site in the last 180 days, newest first. Name and date only, never an identity number. */
      if (trialsOf) {
        if (!scope.menu) throw fail('Recruitment Management access is required.', 403);
        const row = (await pool.query(`SELECT ${openingColumns} FROM hr_recruitment_openings o WHERE o.id::text=$4 AND ${visible}`, [...scopeArgs(scope, actor), trialsOf])).rows[0];
        if (!row) throw fail('This opening is not open to your login.', 404);
        const site = {id: row.siteId, code: row.siteCode, name: row.site}, atSite = siteMatcher([site]);
        const forms = (await pool.query(`SELECT code,name,data,updated_at FROM hr_records WHERE kind='trialForms' AND code<>'SETTINGS' AND code ~ '^TF/'
          AND data->'fields'->>'Result'='PASS' AND updated_at>=now()-interval '180 days' ORDER BY updated_at DESC LIMIT 1000`)).rows;
        const trials = forms.filter(form => atSite(form.data?.siteId) || atSite(form.data?.site) || atSite(form.data?.siteCode)).slice(0, 300).map(form => {
          const fields = form.data?.fields || {};
          return {number: text(form.code), name: text(fields['Name of candidate']) || text(form.name), on: text(fields['Trial date & time']).slice(0, 10) || form.updated_at?.toISOString?.().slice(0, 10) || ''};
        });
        return {trials};
      }
      // Without the menu (a PM, a Director) only the requisitions waiting for the login and, for a Director, the openings
      // with an offer waiting are listed (`visible`): an empty list, never another site's openings.
      if (openingId) {
        const row = (await pool.query(`SELECT ${openingColumns},${mineColumn} FROM hr_recruitment_openings o WHERE o.id::text=$4 AND ${visible}`, [...scopeArgs(scope, actor), openingId])).rows[0];
        if (!row) throw fail('This opening is not open to your login.', 404);
        const hodChoices = scope.menu && row.track === 'staff' && isOfficeSite(row.siteCode) ? await loginChoices() : [];
        const candidates = (await pool.query(`SELECT ${candidateColumns} FROM hr_recruitment_candidates c WHERE c.opening_id=$1 ORDER BY c.added_at,c.id`, [row.id])).rows;
        return {opening: shape(row, actor), stages: stagesOf(row), candidates, director: DIRECTORS.includes(actor), canManage: scope.menu, hodChoices};
      }
      const rows = (await pool.query(`SELECT ${openingColumns},${mineColumn} FROM hr_recruitment_openings o WHERE ${visible} ORDER BY (o.status='CLOSED' OR o.status='REJECTED'),o.created_at DESC LIMIT 500`, scopeArgs(scope, actor))).rows;
      const sites = scope.menu ? (await pool.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name", [scope.sites])).rows : [];
      return {openings: rows.map(row => shape(row, actor)), sites, channels: CHANNELS, sources: SOURCES, reasons: REASONS, schemes: SCHEMES,
        director: DIRECTORS.includes(actor), canManage: scope.menu, today: today(), careersUrl: CAREERS_URL,
        // The Question Library tab: HR, and a department head HR named (who may have only Requisition Approvals).
        library: scope.menu || await library.isHead(pool, actor)};
    },
    recruitmentAction,
    recruitmentTap,
    /** At every start (owner, 15 Dec 2026, asked about running openings: "Apply to them too"): every staff opening not
        closed takes the Technical round (HOD) and the HR round after it, and a candidate past a Technical round nobody
        passed goes back to it, to wait for the HOD (an office: HR picks one) or a Director. A second run changes nothing. */
    async alignRecruitmentRounds() {
      return transaction(async db => {
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['recruitment-rounds']);
        const openings = (await db.query(`SELECT o.id,o.number,o.site,o.site_code AS "siteCode",o.designation,o.posts,o.track,o.rounds,o.status
          FROM hr_recruitment_openings o WHERE o.track='staff' AND o.status IN ('PENDING','APPROVED','OPEN') FOR UPDATE`)).rows;
        let changed = 0, moved = 0;
        for (const opening of openings) {
          const rounds = withFixedRounds(opening.rounds), renamed = (opening.rounds || []).filter(r => isTechRound(r) && r !== TECH_ROUND);
          if (JSON.stringify(rounds) !== JSON.stringify(opening.rounds)) {
            await save(db, opening, {rounds}, event('HR Pulse', 'Rounds changed', rounds.join(' → ')));
            changed++;
          }
          if (opening.status !== 'OPEN') continue;
          const stages = stagesOf({...opening, rounds}), tech = stages.indexOf(TECH_ROUND), offer = stages.indexOf(OFFER_WAITING);
          const candidates = (await db.query(`SELECT ${candidateColumns} FROM hr_recruitment_candidates c WHERE c.opening_id=$1 AND c.rejected='' AND NOT c.pool FOR UPDATE`, [opening.id])).rows;
          for (const c of candidates) {
            const stage = renamed.includes(c.stage) ? TECH_ROUND : c.stage, at = stages.indexOf(stage);
            const back = c.interview?.result !== 'PASS' && at > tech && at < offer;
            const target = back ? TECH_ROUND : stage;
            if (target === TECH_ROUND && (c.stage !== TECH_ROUND || !c.interview)) {
              const interview = c.interview && !c.interview.result ? c.interview : isOfficeSite(opening.siteCode)
                ? {hods: [], sent: 0, sentBy: 'HR Pulse', sentAt: new Date().toISOString(), chooseHod: true}
                : await askInterview(db, opening, c, await sitePm(db, opening.siteCode), 'HR Pulse');
              await saveCandidate(db, c, {stage: TECH_ROUND, interview}, event('HR Pulse', TECH_ROUND,
                back ? `Back from ${c.stage}: the Technical round is passed only by the HOD or a Director` : `With ${hodText(interview)}`));
              moved++;
            } else if (target !== c.stage) await saveCandidate(db, c, {stage: target}, event('HR Pulse', target, 'Round renamed'));
          }
        }
        if (changed || moved) await audit(db, 'HR Pulse', 'ALIGN_ROUNDS', null, {openings: changed, candidates: moved});
        return {changed, moved};
      });
    },
    /** The careers page (no login): open openings, and the closed ones of the last 30 days as "Position filled". */
    async careersJobs(params) {
      const asked = text(params?.get?.('job')), job = asked ? numberOfSlug(asked) : '';
      if (asked && !job) return {jobs: [], sources: CHANNELS};
      const rows = (await pool.query(`SELECT ${openingColumns} FROM hr_recruitment_openings o WHERE (o.status='OPEN' OR (o.status='CLOSED' AND o.updated_at>now()-interval '30 days'))
        AND ($1='' OR o.number=$1) ORDER BY (o.status<>'OPEN'),o.created_at DESC LIMIT 200`, [job])).rows;
      return {jobs: rows.map(publicOpening), sources: CHANNELS};
    },
    async careersApply(input, address) {
      // A form filled by a robot: answered, never kept. The box is `hp_note`, hidden with display:none so a phone's autofill
      // never fills it; the older `website` box, kept off screen, was filled by autofill and real applications were lost.
      if (text(input?.hp_note)) return {applied: true};
      if (tooMany(text(address) || 'unknown')) throw fail('Too many applications from this connection. Try again in an hour.', 429);
      const form = checkCandidate(input, {publicForm: true});
      const number = numberOfSlug(input?.job);
      if (!number) throw fail('This job is not on the careers page.', 404);
      return transaction(async db => {
        const opening = (await db.query('SELECT id,number,status FROM hr_recruitment_openings WHERE number=$1 FOR SHARE', [number])).rows[0];
        if (!opening) throw fail('This job is not on the careers page.', 404);
        if (opening.status !== 'OPEN') throw fail('This position has been filled.', 409);
        const total = (await db.query('SELECT count(*)::int AS n FROM hr_recruitment_candidates WHERE opening_id=$1', [opening.id])).rows[0].n;
        if (total >= 3000) throw fail('This job is not taking more applications.', 409);
        await addCandidate(db, opening, form, 'careers-page');
        return {applied: true, number: opening.number};
      });
    },
  };
}

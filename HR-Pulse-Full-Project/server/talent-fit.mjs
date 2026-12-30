// Talent Pool › Fit Analyzer (owner, 15 Dec 2026: "mujhe talent pool with talent fit analiser banaye mere hr le liye",
// then, after the clickable preview docs/Talent-Pool-Preview.html, "Build it as shown").
//
// How well one person of the pool fits one need (an opening, or what HR types in): six checks, each a part between 0
// and 1, weighted and given out of 100 whatever the weights add up to. Hard stops (HR Pulse's own rules) give no score.
// The server reads the people (talent-pool.mjs); the screen ranks them with this file, so a weight moved on Fit rules
// ranks again at once. Nothing here hires, approves or pays: the next step opens the form HR Pulse already has.

export const CRITERIA = Object.freeze([
  {key: 'licence', name: 'Licence / authorisation', short: 'Lic', weight: 25, about: 'The licence the job needs, and still valid.'},
  {key: 'exp', name: 'Experience on this job', short: 'Exp', weight: 25, about: 'Years on this job against the years asked. Another job of the same post (driver or operator) counts half.'},
  {key: 'trial', name: 'Trial result', short: 'Trial', weight: 15, about: 'A PASS on this job in the last 12 months is full marks.'},
  {key: 'service', name: 'Earlier service with Caliber', short: 'Service', weight: 15, about: 'Attendance of the last 6 months of service (locked Final Report) and how they left. No earlier service is neutral (half).'},
  {key: 'local', name: 'Local to the site', short: 'Local', weight: 10, about: 'Local to the site is full marks, same region 60%. Everyone full when "Prefer local" is off.'},
  {key: 'docs', name: 'Documents ready', short: 'Docs', weight: 10, about: 'Aadhaar, PAN, bank account, licence copy, medical.'},
]);
export const START_WEIGHTS = Object.freeze(Object.fromEntries(CRITERIA.map(c => [c.key, c.weight])));
export const WEIGHT_MAX = 50;

/* The jobs are the Vehicle Trial Form's own (TrialForm.tsx), so a trial result matches the job asked, plus LMV. */
export const JOBS = Object.freeze([
  {job: 'Dumper / Tipper', post: 'Driver', licence: 'HMV'},
  {job: 'LMV', post: 'Driver', licence: 'LMV'},
  {job: 'Excavator', post: 'Operator', licence: 'Any licence'},
  {job: 'Loader', post: 'Operator', licence: 'Any licence'},
  {job: 'Dozer', post: 'Operator', licence: 'Any licence'},
  {job: 'Grader', post: 'Operator', licence: 'Any licence'},
]);
export const LICENCES = Object.freeze(['HMV', 'LMV', 'HEMM', 'Any licence', 'Not needed']);
export const DOCUMENTS = Object.freeze([['aadhaar', 'Aadhaar'], ['pan', 'PAN'], ['bank', 'Bank account'], ['licence', 'Licence copy'], ['medical', 'Medical (IME)']]);
export const POOL_MONTHS = 12;

const postOf = job => JOBS.find(one => one.job === job)?.post || '';
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);
export const dmy = day => isDay(day) ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';
export function addMonths(day, months) {
  const [y, m, d] = day.split('-').map(Number), at = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** Whole years of age on a day ('' birth date: null). */
export function ageOn(birth, day) {
  if (!isDay(birth) || !isDay(day)) return null;
  const [by, bm, bd] = birth.split('-').map(Number), [y, m, d] = day.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** The jobs named in free text: a trial's vehicle, a designation ("Tipper Driver", "Excavator Operator"). */
export function jobsFromText(value) {
  const text = String(value || '').toLowerCase(), found = [];
  if (/dumper|tipper|hywa|haul ?pak|truck|hauler/.test(text)) found.push('Dumper / Tipper');
  if (/excavat|shovel|poclain|backhoe|\bpc ?\d/.test(text)) found.push('Excavator');
  if (/loader/.test(text)) found.push('Loader');
  if (/dozer/.test(text)) found.push('Dozer');
  if (/grader/.test(text)) found.push('Grader');
  if (/\blmv\b|light vehicle|light motor|bolero|jeep|\bcar\b|ambulance|camper/.test(text)) found.push('LMV');
  return found;
}
/** Licence classes written in the class text ("MP66 2019 1234 – HMV", "Transport", "HEMM"). HMV covers LMV. */
export function licenceClasses(value) {
  const text = String(value || '').toUpperCase(), found = new Set();
  if (/\b(HMV|HTV|HGMV|HPMV|TRANS(PORT)?|TR|HEAVY)\b/.test(text)) found.add('HMV');
  if (/\bLMV\b|\bLIGHT\b/.test(text)) found.add('LMV');
  if (/\bHEMM\b/.test(text)) found.add('HEMM');
  return [...found];
}
export const region = site => /^(NCL|WCL)\b/i.test(String(site?.code || '')) ? String(site.code).slice(0, 3).toUpperCase() : '';

/** Bands of a score. */
export const band = score => score >= 80 ? {name: 'Strong fit', tone: 'ok'} : score >= 60 ? {name: 'Good fit', tone: 'info'} : score >= 40 ? {name: 'Possible', tone: 'warn'} : {name: 'Weak', tone: 'bad'};

/**
 * Why a person cannot be taken for this need, today. HR Pulse's own rules: the Directors' decision on a trial is
 * final (21 Nov 2026), 18 years at least (21 Nov 2026), rejoining only 3 months after the exit (12 Dec 2026), a valid
 * licence for a job that needs one, and the trainer's re-trial date.
 */
export function stopsOf(person, need, today) {
  const stops = [];
  // Owner, 30 Dec 2026: a rejection (a trial at any step, a FAIL, a joining form) blocks for 3 months, then the Directors' OTP
  // opens the form (candidate-block-rules.mjs). `block` is set by the server; a line without it keeps the rule of before.
  if (person.block === undefined) { if (person.directorRejected) stops.push(`Directors rejected the trial${person.directorRejectedOn ? ' on ' + dmy(person.directorRejectedOn) : ''} (final)`); }
  else if (person.block?.state === 'blocked') stops.push(`Rejected on ${dmy(person.block.on)}: can be taken again from ${dmy(person.block.until)}, then only with the Directors' OTP`);
  const age = ageOn(person.dob, today);
  if (age !== null && age < 18) stops.push(`Under 18 years (${age})`);
  if (person.service?.left) {
    const from = addMonths(person.service.left, 3);
    if (from > today) stops.push(`Left on ${dmy(person.service.left)}: can rejoin from ${dmy(from)}`);
  }
  if (person.retrialFrom && person.retrialFrom > today) stops.push(`Re-trial allowed only from ${dmy(person.retrialFrom)}`);
  const needsLicence = need && need.licence !== 'Not needed';
  if (needsLicence && isDay(person.licence?.till) && person.licence.till < today) stops.push(`Licence expired on ${dmy(person.licence.till)}`);
  return stops;
}

function licencePart(person, need, today) {
  const l = person.licence || {}, gaps = [];
  if (need.licence === 'Not needed') return {part: 1, why: 'Not needed for this job', gaps};
  const has = Boolean(l.onRecord || (l.classes || []).length || isDay(l.till));
  if (!has) return {part: .2, why: 'No licence on record', gaps: [['bad', 'No licence on record']]};
  const classes = l.classes || [];
  let part = 1, why = '';
  if (need.licence === 'Any licence') why = classes.length ? classes.join(' + ') : 'Licence on record';
  else if (!classes.length) { part = .7; why = 'Class not written'; gaps.push(['warn', 'Check licence class']); }
  else if (classes.includes(need.licence) || (need.licence === 'LMV' && classes.includes('HMV'))) why = classes.join(' + ');
  else return {part: 0, why: `${classes.join(' + ')}, not ${need.licence}`, gaps: [['bad', 'No ' + need.licence]]};
  if (isDay(l.till)) {
    const left = daysBetween(today, l.till);
    if (left < 0) return {part: 0, why: 'Expired ' + dmy(l.till), gaps};
    if (left <= 60) { part *= .6; gaps.push(['warn', 'Renew licence']); why += ' · expires ' + dmy(l.till); }
    else why += ' · valid till ' + dmy(l.till);
  } else { part *= .85; why += ' · validity not written'; }
  return {part, why, gaps};
}

function expPart(person, need) {
  const jobs = person.jobs || [], same = jobs.includes(need.job), post = postOf(need.job);
  const samePost = !same && jobs.some(job => postOf(job) === post) || (!same && !jobs.length && person.post === post);
  const years = Number.isFinite(person.years) ? person.years : null;
  if (years === null) {
    const part = same ? .5 : samePost ? .3 : .1;
    return {part, why: (same ? need.job : samePost ? 'another ' + post.toLowerCase() + ' job' : 'no matching job') + ' · years not written', gaps: [['warn', 'Years not written']]};
  }
  const credit = same ? years : samePost ? years / 2 : 0;
  const part = need.minYears > 0 ? Math.min(1, credit / need.minYears) : same ? 1 : samePost ? .5 : 0;
  const gaps = credit < need.minYears ? [['warn', `${(Math.round((need.minYears - credit) * 10) / 10)} yrs short`]] : [];
  if (!same && !samePost) gaps.push(['bad', 'Never on ' + need.job]);
  const what = same ? `${years} yrs on ${need.job}` : samePost ? `${years} yrs on another ${post.toLowerCase()} job (half)` : `${years} yrs, not on ${need.job}`;
  return {part, why: `${what} · need ${need.minYears}`, gaps};
}

function trialPart(person, need, today) {
  const t = person.trial;
  if (t && t.result === 'PASS' && (t.jobs || []).includes(need.job)) {
    const fresh = isDay(t.on) && daysBetween(t.on, today) <= 365;
    return {part: fresh ? 1 : .7, why: `PASS on ${need.job}${t.on ? ' · ' + dmy(t.on) : ''}${t.site ? ' · ' + t.site : ''}`, gaps: []};
  }
  if (t && t.result === 'PASS') return {part: .5, why: `PASS on ${(t.jobs || []).join(', ') || 'another job'}, not ${need.job}`, gaps: [['warn', 'Trial on ' + need.job + ' needed']]};
  if (t && t.result === 'FAIL') {
    const onJob = !(t.jobs || []).length || t.jobs.includes(need.job);
    return {part: onJob ? 0 : .3, why: `FAIL${(t.jobs || []).length ? ' on ' + t.jobs.join(', ') : ''}${t.on ? ' · ' + dmy(t.on) : ''}`, gaps: [['bad', 'Failed trial' + (t.on ? ' ' + dmy(t.on) : '')]]};
  }
  if (person.service && (person.jobs || []).includes(need.job)) return {part: .6, why: `No trial, but worked ${need.job} with Caliber`, gaps: []};
  if (t) return {part: .3, why: 'Trial result not entered yet', gaps: [['info', 'Trial waiting']]};
  return {part: .3, why: 'No trial yet', gaps: [['warn', 'Trial needed']]};
}

function servicePart(person) {
  const s = person.service;
  if (!s) return {part: .5, why: 'No earlier service (counted half)', gaps: []};
  const where = [s.site, s.left ? 'left ' + dmy(s.left) : ''].filter(Boolean).join(' · ');
  if (/absconded|terminated/i.test(s.reason || '')) return {part: 0, why: `${where} · ${s.reason}`, gaps: [['warn', `Director needed (${s.reason})`]]};
  const pct = s.attendance?.pct;
  if (!Number.isFinite(pct)) return {part: .5, why: `${where} · too few locked days to rate (counted half)`, gaps: []};
  const part = pct >= 90 ? 1 : pct >= 80 ? .75 : pct >= 70 ? .5 : .25;
  return {part, why: `${where} · ${pct}% attendance in ${s.attendance.days} locked days`, gaps: pct < 70 ? [['warn', `Low attendance ${pct}%`]] : []};
}

function localPart(person, need, sites) {
  if (!need.preferLocal) return {part: 1, why: 'Not asked', gaps: []};
  const near = person.near || [];
  if (near.includes(need.site)) return {part: 1, why: 'Local to ' + need.site + (person.home ? ' · ' + person.home : ''), gaps: []};
  const regionOf = name => region((sites || []).find(site => site.name === name));
  const want = regionOf(need.site);
  if (want && near.some(name => regionOf(name) === want)) return {part: .6, why: `Same region (${want})${person.home ? ' · ' + person.home : ''}`, gaps: [['info', 'Camp needed']]};
  return {part: .2, why: (near.length ? 'Other region' : 'Home site not known') + (person.home ? ' · ' + person.home : ''), gaps: [['info', near.length ? 'Other region' : 'Home not known']]};
}

function docsPart(person) {
  const docs = person.docs || {}, missing = DOCUMENTS.filter(([key]) => !docs[key]).map(([, name]) => name);
  const got = DOCUMENTS.length - missing.length;
  return {part: got / DOCUMENTS.length, why: `${got} of ${DOCUMENTS.length}${missing.length ? ' · missing ' + missing.join(', ') : ''}`,
    gaps: missing.length ? [['info', `${missing.length} document${missing.length > 1 ? 's' : ''} missing`]] : []};
}

/**
 * The fit of one person for one need: {parts, why, gaps, score, stops}. score is 0..100 (null with a stop).
 * need: {site, job, licence, minYears, preferLocal}; weights: {licence, exp, ...}; sites: [{name, code}].
 */
export function fitOf(person, need, weights = START_WEIGHTS, today, sites = []) {
  const results = {
    licence: licencePart(person, need, today), exp: expPart(person, need), trial: trialPart(person, need, today),
    service: servicePart(person), local: localPart(person, need, sites), docs: docsPart(person),
  };
  const parts = {}, why = {}, gaps = [];
  for (const c of CRITERIA) { parts[c.key] = results[c.key].part; why[c.key] = results[c.key].why; gaps.push(...results[c.key].gaps); }
  const total = CRITERIA.reduce((sum, c) => sum + (Number(weights?.[c.key]) || 0), 0);
  const score = total > 0 ? Math.round(CRITERIA.reduce((sum, c) => sum + (Number(weights?.[c.key]) || 0) * parts[c.key], 0) / total * 100) : 0;
  const stops = stopsOf(person, need, today);
  return {parts, why, gaps, score: stops.length ? null : score, stops};
}

/** The pool ranked for a need: people who can be taken first, by score; not suitable ones after; stops last. */
export function rankFor(people, need, weights, today, sites, notSuitable = new Set()) {
  return people.map(person => ({person, fit: fitOf(person, need, weights, today, sites), off: notSuitable.has(person.key)}))
    .sort((a, b) => (a.fit.stops.length ? 2 : a.off ? 1 : 0) - (b.fit.stops.length ? 2 : b.off ? 1 : 0)
      || (b.fit.score ?? -1) - (a.fit.score ?? -1)
      || ((a.person.jobs || []).includes(need.job) ? 0 : 1) - ((b.person.jobs || []).includes(need.job) ? 0 : 1)
      || String(a.person.name).localeCompare(String(b.person.name)));
}

/** The next step a line offers for a need, by what the person is. */
export function nextStep(person, need) {
  const t = person.trial;
  if (t && t.result === 'PASS' && t.cleared && (t.jobs || []).includes(need.job)) return 'Fill joining form';
  if (person.source === 'ex') return 'Start rejoining';
  if (t && t.result === 'PASS' && !t.cleared && (t.jobs || []).includes(need.job)) return 'Shortlist';
  return 'Send to Trial Form';
}

/** Checked weights: whole numbers 0 to WEIGHT_MAX, at least one above 0; or an error naming what to correct. */
export function checkWeights(input) {
  const out = {};
  for (const c of CRITERIA) {
    const value = Number(input?.[c.key]);
    if (!Number.isInteger(value) || value < 0 || value > WEIGHT_MAX) throw Object.assign(new Error(`${c.name}: a whole number from 0 to ${WEIGHT_MAX}.`), {status: 400});
    out[c.key] = value;
  }
  if (!Object.values(out).some(Boolean)) throw Object.assign(new Error('At least one weight must be more than 0.'), {status: 400});
  return out;
}

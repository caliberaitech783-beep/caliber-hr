// Employee Management › Talent Pool and Fit Analyzer (owner, 15 Dec 2026: "mujhe talent pool with talent fit analiser
// banaye mere hr le liye"; after the clickable preview docs/Talent-Pool-Preview.html, "Build it as shown").
//
// The pool is everyone Caliber could hire next or again, for the login's own sites:
//  - trial candidates not joined (Vehicle Trial Forms: passed, waiting, cleared and joining pending, failed), read live;
//  - ex-employees (Employee Master lines that have left), read live through the Dashboard's people reader, with the
//    attendance of their last 6 months of service from the locked Final Report;
//  - walk-ins and referrals Site HR adds (hr_talent_people). One Aadhaar, one line;
//  - Recruitment Management's candidates kept "in the talent pool" when their opening was closed, read live.
// Recruitment link (owner, 15 Dec 2026: "Talent Pool ko Recruitment openings se jod do"): the Fit Analyzer ranks for an
// open driver / operator requisition (REQ/…), "Add to REQ/…" puts the person on it as an Applied candidate (source
// Talent Pool), and every line says which requisitions its mobile is on.
// Plus openings, shortlist / not-suitable marks and one set of fit weights (head office). The scores are worked out by
// talent-fit.mjs, on the screen. Nothing here hires, approves, changes attendance or pays. Full Aadhaar never leaves
// the server; the mobile is masked.
import {randomUUID} from 'node:crypto';
import {grantedMenus, selfOnly} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {isProjectManager} from './pm-access.mjs';
import {employeeNumber} from './employee-number.mjs';
import {loadPeople, keeper, isoDate} from './dashboard-data.mjs';
import {directorDecided} from './trial-review.mjs';
import {MENU as RECRUITMENT_MENU} from './recruitment.mjs';
import {JOBS, LICENCES, POOL_MONTHS, START_WEIGHTS, addMonths, checkWeights, jobsFromText, licenceClasses, region, stopsOf} from './talent-fit.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const plain = (value, max) => !value.includes('\0') && value.length <= max;
const digits = value => text(value).replace(/\D/g, '');
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const dayOf = value => value instanceof Date ? new Date(value.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10) : isoDate(value);
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && dayOf(value) === value;
export const maskMobile = value => { const d = digits(value).slice(-10); return d.length === 10 ? `${d.slice(0, 2)}•••••${d.slice(7)}` : ''; };
export const maskAadhaar = value => { const d = digits(value); return d.length === 12 ? 'XXXX XXXX ' + d.slice(8) : ''; };
const KEY = /^(trial|ex|pool|rec):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const SALARY_TYPES = ['HPC', 'Non-HPC', 'Site Staff', ''];
const ROLE_NAMES = {pm: 'PM', ohr: 'Office HR', rhr: 'Regional HR', director: 'the Directors', trainer: 'the Driver Trainer'};
const FULL = ['P', 'P*', 'OD'], COUNTED = ['P', 'P*', 'OD', 'HD', 'A', 'MP', 'L'];
export const SERVICE_DAYS = 183, MIN_LOCKED_DAYS = 20;

/** Who may open the pool: every HR login with Employee Management, never a PM (approvals only) or an employee login. */
function access(profile) {
  if (!grantedMenus(profile).has('Employee Master') || isProjectManager(profile) || selfOnly(profile)) throw fail('Employee Management access is required for the Talent Pool.', 403);
}

/** The site record a trial form or a name points at (id, name or code, case and "OB / OC" spelling aside). */
export function siteMatcher(sites) {
  const norm = value => text(value).toLowerCase().replace(/\b(ob|oc)\b/g, 'o').replace(/[^a-z0-9]/g, '');
  return value => {
    const v = text(value);
    if (!v) return null;
    return sites.find(site => site.id === v) || sites.find(site => site.name.toLowerCase() === v.toLowerCase() || site.code.toLowerCase() === v.toLowerCase())
      || sites.find(site => norm(site.name) === norm(v)) || sites.find(site => norm(v) && (norm(site.name).startsWith(norm(v)) || norm(v).startsWith(norm(site.name)))) || null;
  };
}

/** A trial form as a line of the pool (null for a form with no candidate). */
export function trialPerson(row, siteOf) {
  const data = row.data || {}, f = data.fields || {};
  const name = text(f['Name of candidate']) || text(row.name);
  if (!name || row.code === 'SETTINGS') return null;
  const result = ['PASS', 'FAIL'].includes(text(f.Result)) ? text(f.Result) : '';
  const stage = text(data.stage).toUpperCase(), director = directorDecided(data) && (stage === 'REJECTED' || row.status === 'REJECTED');
  const site = siteOf(data.siteId) || siteOf(data.site) || siteOf(data.siteCode);
  const vehicle = [result === 'PASS' && f.Machine ? f.Machine : f['Vehicle / equipment for trial'], f['Other equipment']].filter(Boolean).join(', ');
  const years = Number.parseFloat(text(f['Total experience (years)']));
  const label = stage === 'CLEARED' ? 'Cleared by the Directors · joining pending'
    : stage === 'REJECTED' || row.status === 'REJECTED' ? (director ? 'Rejected by the Directors' : 'Rejected')
      : result === 'FAIL' ? 'Failed at the Driver Trainer'
        : stage === 'APPROVAL' ? 'With ' + (ROLE_NAMES[text(data.pendingRole)] || text(data.pendingRole) || 'the approvers')
          : 'Waiting for the trial result';
  const on = isoDate(text(f['Trial date & time']).slice(0, 10)) || dayOf(row.updated_at);
  const classText = [f['DL class details'], f['Driving licence no. & class'], f['Remarks – Original licence (HEMM, LMV, Heavy)']].map(text).join(' ');
  const aadhaar = digits(f['Aadhaar no.'] || f['Aadhaar No.'] || f['Aadhaar No. *']);
  return {
    key: 'trial:' + row.id, source: result === 'FAIL' || stage === 'REJECTED' || row.status === 'REJECTED' ? 'trialFail' : 'trial', id: row.id,
    name, ref: text(row.code), site: site?.name || text(data.site), siteId: site?.id || null,
    post: text(f['If PASS – recommended for']) || text(f['Post applied for']), jobs: jobsFromText(vehicle), years: Number.isFinite(years) && years >= 0 && years < 60 ? years : null,
    licence: {classes: licenceClasses(classText), till: isoDate(f['DL valid up to'] || f['DL valid up to dates']),
      onRecord: Boolean(text(f['Driving licence no. & class']) || text(f['Driving licence no.']) || text(f['Seen – Original driving licence']) === 'Yes')},
    trial: {result, on, jobs: jobsFromText(vehicle), stage: label, site: site?.name || text(data.site), cleared: stage === 'CLEARED', formNo: text(row.code)},
    service: null, dob: isoDate(text(f['Date of birth / Age']).split(/[ (]/)[0]), mobile: maskMobile(f['Mobile no.']), mobileDigits: digits(f['Mobile no.']).slice(-10), aadhaar: maskAadhaar(aadhaar), aadhaarDigits: aadhaar,
    home: text(f.Address).split(',').slice(-2).join(',').trim().slice(0, 60), near: site ? [site.name] : [],
    docs: {aadhaar: text(f['Seen – Aadhaar card']) === 'Yes' || aadhaar.length === 12, licence: text(f['Seen – Original driving licence']) === 'Yes', pan: false, bank: false, medical: false},
    directorRejected: director, directorRejectedOn: director ? dayOf(row.updated_at) : '', retrialFrom: isoDate(f['Re-trial allowed after (date)']),
    referredBy: text(f['Referred by']), updated: dayOf(row.updated_at), employeeNumber: employeeNumber(data.employeeCode),
  };
}

/** An Employee Master person who has left, as a line of the pool. */
export function exPerson(person, siteOf) {
  const site = siteOf(person.siteId) || siteOf(person.site);
  const words = `${person.designation} ${person.department} ${person.category}`;
  const jobs = jobsFromText(words);
  const service = person.joined && person.left && person.left >= person.joined ? Math.round((Date.parse(person.left) - Date.parse(person.joined)) / (365.25 * 86_400_000) * 10) / 10 : null;
  return {
    key: 'ex:' + person.id, source: 'ex', id: person.id, name: person.name, ref: person.code || '', site: site?.name || person.site, siteId: site?.id || person.siteId || null,
    post: /driver/i.test(words) ? 'Driver' : /operator/i.test(words) ? 'Operator' : '', jobs, years: service,
    licence: {classes: licenceClasses(person.dlNo), till: person.dlTill || '', onRecord: Boolean(person.dlNo)}, trial: null,
    service: {site: site?.name || person.site, designation: person.designation, joined: person.joined || '', left: person.left || '', reason: text(person.exit), attendance: null},
    dob: person.dob || '', mobile: maskMobile(person.mobile), mobileDigits: digits(person.mobile).slice(-10), aadhaar: maskAadhaar(person.aadhaar), aadhaarDigits: digits(person.aadhaar), home: '', near: site ? [site.name] : [],
    docs: {aadhaar: digits(person.aadhaar).length === 12, pan: Boolean(text(person.pan)), bank: Boolean(person.bank), licence: Boolean(text(person.dlNo)), medical: Boolean(person.medTill)},
    directorRejected: false, updated: person.left || '', employeeNumber: person.number || '',
  };
}

/** A walk-in or referral Site HR added. */
export function poolPerson(row) {
  return {
    key: 'pool:' + row.id, source: row.source, id: row.id, name: row.name, ref: row.source === 'referral' ? 'Referral' + (row.referred_by ? ' · ' + row.referred_by : '') : 'Walk-in',
    site: row.site, siteId: row.site_id, post: row.post, jobs: row.jobs || [], years: row.years === null || row.years === undefined ? null : Number(row.years),
    licence: {classes: row.licence_classes || [], till: dayOf(row.licence_till), onRecord: Boolean(text(row.licence_no) || (row.licence_classes || []).length)}, trial: null, service: null,
    dob: dayOf(row.dob), mobile: maskMobile(row.mobile), mobileDigits: digits(row.mobile).slice(-10), aadhaar: maskAadhaar(row.aadhaar), aadhaarDigits: digits(row.aadhaar), home: row.home, near: row.near_sites || [],
    docs: Object.fromEntries(['aadhaar', 'pan', 'bank', 'licence', 'medical'].map(k => [k, row.docs?.[k] === true])),
    directorRejected: false, referredBy: row.referred_by, remarks: row.remarks, updated: dayOf(row.added_at), addedBy: row.added_by,
  };
}

/** The first number of a text such as "3+ years", "5 yrs", "2-4 years" (null when there is none). */
export const yearsOf = value => { const m = /(\d+(?:\.\d)?)/.exec(text(value)); const n = m ? Number(m[1]) : NaN; return Number.isFinite(n) && n < 60 ? n : null; };
/** The job / vehicle of a requisition's designation, and whether it was only guessed from Driver / Operator. */
export function requisitionJob(designation, department = '') {
  const found = jobsFromText(`${designation} ${department}`)[0];
  if (found) return {job: found, guessed: false};
  return {job: /operator/i.test(designation) ? 'Excavator' : 'Dumper / Tipper', guessed: true};
}
/** An open Recruitment requisition as a need of the Fit Analyzer. */
export function requisitionNeed(row) {
  const {job, guessed} = requisitionJob(row.designation, row.department);
  return {id: row.id, number: row.number, site: row.site, siteId: row.siteId, designation: row.designation, department: row.department, posts: row.posts,
    finals: row.finals || 0, experience: row.experience, needBy: row.needBy || '', scheme: row.scheme, job, jobGuessed: guessed,
    licence: JOBS.find(one => one.job === job).licence, minYears: Math.min(40, Math.floor(yearsOf(row.experience) ?? 0)),
    salaryType: SALARY_TYPES.includes(row.scheme) ? row.scheme : ''};
}
/** A Recruitment candidate kept in the talent pool when the opening was closed. No Aadhaar is asked there. */
export function recruitmentPerson(row) {
  const words = `${row.designation} ${row.department}`, last = (row.history || []).at(-1);
  return {
    key: 'rec:' + row.id, source: 'recruitment', id: row.id, name: row.name, ref: `${row.number} · ${row.designation}`, site: row.site, siteId: row.siteId || null,
    post: /driver/i.test(words) ? 'Driver' : /operator/i.test(words) ? 'Operator' : '', jobs: jobsFromText(`${words} ${row.licence}`), years: yearsOf(row.experience),
    licence: {classes: licenceClasses(row.licence), till: '', onRecord: Boolean(text(row.licence))}, trial: null, service: null,
    dob: '', mobile: maskMobile(row.mobile), mobileDigits: digits(row.mobile).slice(-10), aadhaar: '', aadhaarDigits: '', home: text(row.place).slice(0, 60), near: row.site ? [row.site] : [],
    docs: {aadhaar: false, pan: false, bank: false, licence: false, medical: false}, directorRejected: false,
    updated: dayOf(last?.at ? new Date(last.at) : row.addedAt) || '', employeeNumber: '', tfNumber: text(row.tfNumber),
  };
}

/**
 * The pool from its sources, for every site (the caller narrows to the login's sites). A trial candidate who is
 * also an ex-employee (same Aadhaar) is one line, the ex-employee's, carrying the trial. A trial whose candidate has
 * joined, or who works with Caliber now, is left out. A Director-rejected Aadhaar marks every line holding it.
 */
export function buildPool({sites, trials, joinedTrials, people, poolRows, recruitRows = []}) {
  const siteOf = siteMatcher(sites), joined = new Set(joinedTrials), active = new Set();
  const activeAadhaar = new Set();
  for (const person of people) if (!person.gone) { if (person.number) active.add(person.number); if (digits(person.aadhaar).length === 12) activeAadhaar.add(digits(person.aadhaar)); }
  const rejected = new Set(), byAadhaar = new Map(), trialLines = [];
  for (const row of trials) {
    if (joined.has(row.code)) continue;
    const line = trialPerson(row, siteOf);
    if (!line) continue;
    if (line.directorRejected && line.aadhaarDigits.length === 12) rejected.add(line.aadhaarDigits);
    if ((line.employeeNumber && active.has(line.employeeNumber)) || activeAadhaar.has(line.aadhaarDigits)) continue;
    if (line.aadhaarDigits.length === 12) {
      const seen = byAadhaar.get(line.aadhaarDigits);
      if (seen && seen.updated >= line.updated) continue;
      byAadhaar.set(line.aadhaarDigits, line);
    } else trialLines.push(line);
  }
  trialLines.push(...byAadhaar.values());
  const exLines = [];
  const exNumbers = new Set();
  for (const person of people) {
    if (!person.gone || (person.number && active.has(person.number)) || activeAadhaar.has(digits(person.aadhaar))) continue;
    if (person.number) { if (exNumbers.has(person.number)) continue; exNumbers.add(person.number); }
    const line = exPerson(person, siteOf), trial = byAadhaar.get(line.aadhaarDigits);
    if (trial) {
      line.trial = trial.trial; line.retrialFrom = trial.retrialFrom; line.updated = [line.updated, trial.updated].sort().pop();
      const at = trialLines.indexOf(trial);
      if (at >= 0) trialLines.splice(at, 1);
    }
    exLines.push(line);
  }
  const lines = [...trialLines, ...exLines, ...poolRows.map(poolPerson)];
  for (const line of lines) if (rejected.has(line.aadhaarDigits)) line.directorRejected = true;
  // A Recruitment candidate whose mobile is already a line (or a person working now) is that line, never a second one.
  const mobiles = new Set(lines.map(line => line.mobileDigits).filter(m => m.length === 10));
  for (const person of people) if (!person.gone && digits(person.mobile).length >= 10) mobiles.add(digits(person.mobile).slice(-10));
  for (const row of recruitRows) {
    const line = recruitmentPerson(row);
    if (line.mobileDigits.length === 10 && mobiles.has(line.mobileDigits)) continue;
    mobiles.add(line.mobileDigits);
    lines.push(line);
  }
  return lines;
}

/** Attendance of the last 6 months of service, per employee number, from the locked Final Report of one site. */
export const SERVICE_SQL = `SELECT p.n AS number,
  count(*) FILTER (WHERE d.status=ANY($7::text[]))::int AS full_days,
  count(*) FILTER (WHERE d.status='HD')::int AS half_days,
  count(*) FILTER (WHERE d.status=ANY($8::text[]))::int AS counted
 FROM hr_dat_final d JOIN unnest($2::text[],$3::date[],$4::date[]) AS p(n,f,t) ON hr_employee_number(d.employee_code)=p.n
 WHERE d.site_id=$1 AND d.day BETWEEN $5::date AND $6::date AND d.day BETWEEN p.f AND p.t AND d.employee_code<>''
 GROUP BY p.n`;
export const attendanceOf = row => {
  const counted = Number(row?.counted) || 0;
  if (counted < MIN_LOCKED_DAYS) return null;
  return {pct: Math.round(((Number(row.full_days) || 0) + (Number(row.half_days) || 0) / 2) / counted * 100), days: counted};
};

const OPENING_COLUMNS = `id,code,site_id AS "siteId",site,job,post,licence,min_years AS "minYears",posts,salary_type AS "salaryType",prefer_local AS "preferLocal",remarks,
  added_by AS "addedBy",added_at AS "addedAt",closed_by AS "closedBy",closed_at AS "closedAt",close_reason AS "closeReason"`;
/** Recruitment candidates kept in the talent pool (opening closed), with their opening. */
const RECRUIT_POOL_SQL = `SELECT c.id::text AS id,c.name,c.mobile,c.place,c.experience,c.licence,c.tf_number AS "tfNumber",c.history,c.added_at AS "addedAt",
  o.number,o.designation,o.department,o.site,o.site_id::text AS "siteId"
 FROM hr_recruitment_candidates c JOIN hr_recruitment_openings o ON o.id=c.opening_id
 WHERE c.pool AND c.rejected='' AND c.added_at>now()-interval '3 years'`;
/** Open driver / operator requisitions of the login's sites. */
const REQUISITIONS_SQL = `SELECT o.id::text AS id,o.number,o.site,o.site_id::text AS "siteId",o.designation,o.department,o.posts,o.experience,o.scheme,
  to_char(o.need_by,'YYYY-MM-DD') AS "needBy",(SELECT count(*)::int FROM hr_recruitment_candidates c WHERE c.opening_id=o.id AND c.stage='Final' AND c.rejected='') AS finals
 FROM hr_recruitment_openings o WHERE o.status='OPEN' AND o.track='driver' AND ($1::uuid[] IS NULL OR o.site_id=ANY($1)) ORDER BY o.created_at DESC LIMIT 200`;
/** The requisitions a mobile is on, at the login's sites. */
const ON_REQUISITIONS_SQL = `SELECT c.mobile,o.id::text AS "openingId",o.number,o.status,c.stage,c.rejected,c.pool
 FROM hr_recruitment_candidates c JOIN hr_recruitment_openings o ON o.id=c.opening_id
 WHERE c.mobile=ANY($1::text[]) AND ($2::uuid[] IS NULL OR o.site_id=ANY($2)) ORDER BY c.added_at DESC`;
const TF_NUMBER = /^TF\/\d{4}-\d{2}\/\d{3,}$/i;
const recruitState = row => row.rejected ? 'Not selected' : row.pool ? 'Kept in pool' : row.status === 'CLOSED' ? row.stage + ' (closed)' : row.stage;
const POOL_COLUMNS = `id,aadhaar,name,mobile,dob,home,near_sites,source,referred_by,post,jobs,years,licence_classes,licence_no,licence_till,docs,remarks,site_id,site,added_by,added_at`;

export function createTalentPool(pool, {today = indiaDay, now = Date.now, log = console.error, readPeople = loadPeople} = {}) {
  const keep = keeper(now);
  // The heavy reads are kept for everybody a few minutes (one statement at a time, like the Dashboard).
  const sitesRead = () => keep('sites', 10 * 60_000, async () => (await pool.query("SELECT id::text AS id,COALESCE(code,'') AS code,name FROM hr_records WHERE kind='sites' ORDER BY name")).rows);
  const peopleRead = () => keep('people', 5 * 60_000, () => readPeople(pool));
  const trialsRead = () => keep('trials', 3 * 60_000, async () => ({
    trials: (await pool.query(`SELECT id::text AS id,code,name,status,updated_at,data - ARRAY['attachments','docs','photo','photos','resultFiles'] AS data
      FROM hr_records WHERE kind='trialForms' AND code<>'SETTINGS' AND status IN ('ACTIVE','REJECTED') AND updated_at>now()-interval '3 years'`)).rows,
    joined: (await pool.query("SELECT name FROM hr_records WHERE kind='trialJoinings'")).rows.map(row => row.name),
  }));
  async function attendance(lines, day) {
    const bySite = new Map();
    for (const line of lines) {
      if (line.source !== 'ex' || !line.siteId || !line.employeeNumber || !line.service?.left) continue;
      const list = bySite.get(line.siteId) || [];
      list.push(line);
      bySite.set(line.siteId, list);
    }
    let read = true;
    for (const [siteId, list] of bySite) {
      const froms = list.map(line => new Date(Date.parse(line.service.left) - SERVICE_DAYS * 86_400_000).toISOString().slice(0, 10));
      const from = froms.reduce((a, b) => a < b ? a : b), to = list.map(line => line.service.left).reduce((a, b) => a > b ? a : b);
      try {
        const rows = await keep(`att:${siteId}:${from}:${to}:${list.length}`, 10 * 60_000, async () => (await pool.query(SERVICE_SQL,
          [siteId, list.map(line => line.employeeNumber), froms, list.map(line => line.service.left), from, to < day ? to : day, FULL, COUNTED])).rows);
        const got = new Map(rows.map(row => [row.number, row]));
        for (const line of list) line.service.attendance = attendanceOf(got.get(line.employeeNumber));
      } catch (error) { read = false; log('Talent Pool attendance read failed: ' + (error?.message || error)); }
    }
    return read;
  }
  async function poolFor(profile, older) {
    const scope = await siteIds(pool, profile), day = today();
    const sites = await sitesRead();
    const [{trials, joined}, people] = [await trialsRead(), await peopleRead()];
    const poolRows = (await pool.query(`SELECT ${POOL_COLUMNS} FROM hr_talent_people WHERE removed_at IS NULL`)).rows;
    let recruitRows = [];
    try { recruitRows = (await pool.query(RECRUIT_POOL_SQL)).rows; } catch (error) { log('Talent Pool: Recruitment candidates not read: ' + (error?.message || error)); }
    const since = addMonths(day, -POOL_MONTHS);
    const all = buildPool({sites, trials, joinedTrials: joined, people: people.people, poolRows, recruitRows});
    const mine = all.filter(line => scope === null || (line.siteId && scope.includes(line.siteId)));
    const recent = mine.filter(line => older || (line.updated && line.updated >= since));
    return {scope, sites, day, all: mine, lines: recent, olderCount: mine.length - mine.filter(line => line.updated && line.updated >= since).length};
  }
  const strip = line => { const {aadhaarDigits, employeeNumber: _number, mobileDigits, ...rest} = line; return rest; };
  const mayRecruit = profile => grantedMenus(profile).has(RECRUITMENT_MENU);
  /** Each line gets the requisitions its mobile is on (newest first, five at most). Never a reason to fail the page. */
  async function onRequisitions(lines, scope) {
    const mobiles = [...new Set(lines.map(line => line.mobileDigits).filter(m => m?.length === 10))];
    if (!mobiles.length) return;
    try {
      const rows = (await pool.query(ON_REQUISITIONS_SQL, [mobiles, scope])).rows, byMobile = new Map();
      for (const row of rows) { const list = byMobile.get(row.mobile) || []; if (list.length < 5) list.push({openingId: row.openingId, number: row.number, state: recruitState(row)}); byMobile.set(row.mobile, list); }
      for (const line of lines) { const list = byMobile.get(line.mobileDigits); if (list) line.requisitions = list; }
    } catch (error) { log('Talent Pool: Recruitment links not read: ' + (error?.message || error)); }
  }
  async function requisitionsFor(profile, scope) {
    if (!mayRecruit(profile)) return [];
    try { return (await pool.query(REQUISITIONS_SQL, [scope])).rows.map(requisitionNeed); }
    catch (error) { log('Talent Pool: requisitions not read: ' + (error?.message || error)); return []; }
  }

  /** Talent Pool → Recruitment: the person goes on an open requisition as an Applied candidate (source Talent Pool). */
  async function toRequisition(profile, input, scope) {
    if (!mayRecruit(profile)) throw fail('Recruitment Management access is required to add a person to a requisition.', 403);
    const key = text(input?.key), openingId = text(input?.openingId);
    if (!KEY.test(key)) throw fail('Choose the person.');
    if (!UUID.test(openingId)) throw fail('Choose the requisition.');
    const {all, day} = await poolFor(profile, true);
    const person = all.find(line => line.key === key);
    if (!person) throw fail('This person is not in the pool of your sites.', 404);
    const mobile = person.mobileDigits;
    if (!/^[6-9]\d{9}$/.test(mobile || '')) throw fail(`${person.name} has no 10-digit mobile number on record: Recruitment needs one. Add the candidate in Recruitment Management by hand.`, 409);
    return inTransaction(async db => {
      const opening = (await db.query(`SELECT id::text AS id,number,site,site_id::text AS "siteId",designation,department,posts,experience,scheme,track,status
        FROM hr_recruitment_openings WHERE id::text=$1 AND ($2::uuid[] IS NULL OR site_id=ANY($2)) FOR UPDATE`, [openingId, scope])).rows[0];
      if (!opening) throw fail('This requisition is not one of your sites.', 404);
      if (opening.status !== 'OPEN') throw fail(`${opening.number} is not open: candidates are added only to an open requisition.`, 409);
      const need = requisitionNeed(opening), stops = stopsOf(person, need, day);
      if (stops.length) throw fail(`${person.name} cannot be taken: ${stops[0]}.`, 409);
      const tf = person.trial?.result === 'PASS' && opening.track === 'driver' && TF_NUMBER.test(person.trial.formNo || '') ? person.trial.formNo.toUpperCase() : '';
      const id = randomUUID(), at = new Date().toISOString();
      const added = await db.query(`INSERT INTO hr_recruitment_candidates(id,opening_id,name,mobile,email,place,experience,expected_salary,licence,source,stage,tf_number,history,added_by)
        VALUES($1,$2,$3,$4,'',$5,$6,'',$7,'Talent Pool','Applied',$8,$9,$10) ON CONFLICT (opening_id,mobile) DO NOTHING`,
      [id, opening.id, person.name.slice(0, 80), mobile, (person.home || person.site || '').slice(0, 80), person.years === null ? '' : `${person.years} years`,
        (person.licence.classes.join(' + ') || '').slice(0, 60), tf, JSON.stringify([{at, by: profile.actor, action: 'Applied', note: `Talent Pool (${person.ref || person.source})`}]), profile.actor]);
      if (!added.rowCount) throw fail(`${person.name} (${maskMobile(mobile)}) is already on ${opening.number}.`, 409);
      await audit(db, profile, 'TO_REQUISITION', id, {key, name: person.name, mobile: maskMobile(mobile), number: opening.number, site: opening.site, ...(tf ? {tfNumber: tf} : {})});
      return {added: true, number: opening.number, id};
    });
  }
  const audit = (db, profile, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'talentPool',$3,$4)", [profile.actor, action, id, detail]);
  async function inTransaction(work) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await work(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }
  const mayEditRules = scope => scope === null;

  async function addPerson(profile, input, scope) {
    const name = text(input?.name), aadhaar = digits(input?.aadhaar), mobile = digits(input?.mobile), source = text(input?.source);
    const site = (await sitesRead()).find(one => one.id === text(input?.siteId));
    if (name.length < 2 || !plain(name, 100)) throw fail('Write the full name (2 to 100 letters).');
    if (aadhaar.length !== 12) throw fail('Enter the 12-digit Aadhaar number. One Aadhaar is one line of the pool.');
    if (mobile.length !== 10) throw fail('Enter the 10-digit mobile number.');
    if (!['walkin', 'referral'].includes(source)) throw fail('Choose Walk-in or Referral.');
    if (!site || (scope !== null && !scope.includes(site.id))) throw fail('Choose a site of yours.', 403);
    const referredBy = text(input?.referredBy);
    if (source === 'referral' && !employeeNumber(referredBy)) throw fail('Referral: enter the Employee ID of the employee who referred.');
    const dob = text(input?.dob);
    if (dob && (!isDay(dob) || dob > today())) throw fail('Date of birth must be a date before today.');
    const siteNames = new Set((await sitesRead()).map(one => one.name));
    const near = [...new Set((Array.isArray(input?.near) ? input.near : []).map(text))].filter(Boolean);
    if (near.some(one => !siteNames.has(one))) throw fail('Local to: choose sites from the list.');
    const post = text(input?.post);
    if (!['Driver', 'Operator', ''].includes(post)) throw fail('Post: Driver, Operator or blank.');
    const jobs = [...new Set((Array.isArray(input?.jobs) ? input.jobs : []).map(text))];
    if (jobs.some(job => !JOBS.some(one => one.job === job))) throw fail('Jobs: choose from the list.');
    const yearsText = text(input?.years), years = yearsText === '' ? null : Number(yearsText);
    if (years !== null && (!Number.isFinite(years) || years < 0 || years > 50 || Math.round(years * 10) !== years * 10)) throw fail('Experience: years from 0 to 50 (one decimal).');
    const classes = [...new Set((Array.isArray(input?.licenceClasses) ? input.licenceClasses : []).map(text))];
    if (classes.some(one => !['HMV', 'LMV', 'HEMM'].includes(one))) throw fail('Licence class: HMV, LMV or HEMM.');
    const licenceNo = text(input?.licenceNo), licenceTill = text(input?.licenceTill);
    if (!plain(licenceNo, 40)) throw fail('Licence number: at most 40 letters.');
    if (licenceTill && !isDay(licenceTill)) throw fail('Licence valid till must be a date.');
    const docs = Object.fromEntries(['aadhaar', 'pan', 'bank', 'licence', 'medical'].map(k => [k, input?.docs?.[k] === true]));
    const home = text(input?.home), remarks = text(input?.remarks);
    if (!plain(home, 100)) throw fail('Home: at most 100 letters.');
    if (!plain(remarks, 500)) throw fail('Remarks: at most 500 letters.');
    // The same Aadhaar already working, a trial candidate, or in the pool is named, never added twice.
    const employee = (await peopleRead()).people.find(one => digits(one.aadhaar) === aadhaar);
    if (employee) throw fail(`This Aadhaar is ${employee.name} (${employee.code || 'no Employee ID'}, ${employee.site}) in Employee Master${employee.gone ? ', who has left: they are in the pool already as an ex-employee' : ''}.`, 409);
    return inTransaction(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['talent-aadhaar:' + aadhaar]);
      const trial = (await db.query(`SELECT code FROM hr_records WHERE kind='trialForms' AND code<>'SETTINGS'
        AND regexp_replace(COALESCE(data->'fields'->>'Aadhaar no.',data->'fields'->>'Aadhaar No.',data->'fields'->>'Aadhaar No. *',''),'\\D','','g')=$1 LIMIT 1`, [aadhaar])).rows[0];
      if (trial) throw fail(`This Aadhaar is trial candidate ${trial.code}: they are in the pool already.`, 409);
      const same = (await db.query('SELECT name,site FROM hr_talent_people WHERE aadhaar=$1 AND removed_at IS NULL', [aadhaar])).rows[0];
      if (same) throw fail(`This Aadhaar is already in the pool: ${same.name} (${same.site}).`, 409);
      const id = randomUUID();
      await db.query(`INSERT INTO hr_talent_people(id,aadhaar,name,mobile,dob,home,near_sites,source,referred_by,post,jobs,years,licence_classes,licence_no,licence_till,docs,remarks,site_id,site,added_by)
        VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::date,$16,$17,$18,$19,$20)`,
      [id, aadhaar, name, mobile, dob || null, home, near.length ? near : [site.name], source, source === 'referral' ? referredBy : '', post, jobs, years, classes, licenceNo, licenceTill || null, docs, remarks, site.id, site.name, profile.actor]);
      await audit(db, profile, 'ADD', id, {name, aadhaar: maskAadhaar(aadhaar), source, site: site.name, jobs, post});
      return {added: true, key: 'pool:' + id, name};
    });
  }

  async function addOpening(profile, input, scope) {
    const site = (await sitesRead()).find(one => one.id === text(input?.siteId));
    if (!site || (scope !== null && !scope.includes(site.id))) throw fail('Choose a site of yours.', 403);
    const job = JOBS.find(one => one.job === text(input?.job));
    if (!job) throw fail('Choose the job / vehicle.');
    const licence = text(input?.licence) || job.licence;
    if (!LICENCES.includes(licence)) throw fail('Choose the licence the job needs.');
    const minYears = Number(input?.minYears), posts = Number(input?.posts), salaryType = text(input?.salaryType), remarks = text(input?.remarks);
    if (!Number.isInteger(minYears) || minYears < 0 || minYears > 40) throw fail('Minimum experience: whole years from 0 to 40.');
    if (!Number.isInteger(posts) || posts < 1 || posts > 500) throw fail('Posts: a whole number from 1 to 500.');
    if (!SALARY_TYPES.includes(salaryType)) throw fail('Salary type: HPC, Non-HPC or Site Staff.');
    if (!plain(remarks, 500)) throw fail('Remarks: at most 500 letters.');
    return inTransaction(async db => {
      const n = (await db.query("SELECT nextval('hr_talent_opening_no')::int AS n")).rows[0].n;
      const day = today(), year = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
      const code = `OP/${String(year).slice(2)}-${String(year + 1).slice(2)}/${String(n).padStart(4, '0')}`, id = randomUUID();
      await db.query(`INSERT INTO hr_talent_openings(id,code,site_id,site,job,post,licence,min_years,posts,salary_type,prefer_local,remarks,added_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, code, site.id, site.name, job.job, job.post, licence, minYears, posts, salaryType, input?.preferLocal !== false, remarks, profile.actor]);
      await audit(db, profile, 'ADD_OPENING', id, {code, site: site.name, job: job.job, licence, minYears, posts, salaryType});
      return {added: true, id, code};
    });
  }

  return {
    /** GET /api/talent-pool[?older=1]: the pool of the login's sites, openings, marks, the weights. */
    async talentPool(profile, params) {
      access(profile);
      const older = params?.get?.('older') === '1';
      const {scope, sites, day, lines, olderCount} = await poolFor(profile, older);
      const attendanceRead = await attendance(lines, day);
      await onRequisitions(lines, scope);
      const requisitions = await requisitionsFor(profile, scope);
      const openings = (await pool.query(`SELECT ${OPENING_COLUMNS} FROM hr_talent_openings WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
        ORDER BY (closed_at IS NOT NULL),added_at DESC LIMIT 500`, [scope])).rows;
      const marks = (await pool.query(`SELECT id,person_key AS key,opening_id AS "openingId",mark,reason,added_by AS "by",added_at AS "at" FROM hr_talent_marks
        WHERE removed_at IS NULL AND ($1::uuid[] IS NULL OR site_id IS NULL OR site_id=ANY($1))`, [scope])).rows;
      const rules = (await pool.query('SELECT weights,version,updated_by AS "by",updated_at AS "at" FROM hr_talent_rules WHERE id=1')).rows[0];
      return {today: day, people: lines.map(strip), olderCount, older, attendanceRead,
        sites: sites.filter(site => scope === null || scope.includes(site.id)).map(site => ({...site, region: region(site)})),
        allSites: sites.map(site => ({name: site.name, code: site.code, region: region(site)})),
        openings, marks, weights: {...START_WEIGHTS, ...(rules?.weights || {})}, rulesVersion: rules?.version || 0, rulesBy: rules?.by || '', rulesAt: rules?.at || null,
        canEditRules: mayEditRules(scope), requisitions, canRecruit: mayRecruit(profile)};
    },
    /** POST /api/talent-pool {action, ...}. */
    async talentPoolAction(profile, input) {
      access(profile);
      const scope = await siteIds(pool, profile), action = text(input?.action);
      if (action === 'add') return addPerson(profile, input, scope);
      if (action === 'opening') return addOpening(profile, input, scope);
      if (action === 'toRequisition') return toRequisition(profile, input, scope);
      if (action === 'remove' || action === 'closeOpening') {
        const id = text(input?.id), reason = text(input?.reason);
        if (!UUID.test(id)) throw fail('Choose the line.');
        if (reason.length < 5 || !plain(reason, 500)) throw fail('Write the reason (5 to 500 letters).');
        const table = action === 'remove' ? 'hr_talent_people' : 'hr_talent_openings';
        const [by, at, why] = action === 'remove' ? ['removed_by', 'removed_at', 'remove_reason'] : ['closed_by', 'closed_at', 'close_reason'];
        return inTransaction(async db => {
          const row = (await db.query(`SELECT id,${action === 'remove' ? 'name' : 'code AS name'},site FROM ${table} WHERE id=$1 AND ${at} IS NULL AND ($2::uuid[] IS NULL OR site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
          if (!row) throw fail(action === 'remove' ? 'This person is not in the pool any more.' : 'This opening is closed already.', 404);
          await db.query(`UPDATE ${table} SET ${by}=$2,${at}=now(),${why}=$3 WHERE id=$1`, [id, profile.actor, reason]);
          if (action === 'closeOpening') await db.query('UPDATE hr_talent_marks SET removed_by=$2,removed_at=now() WHERE opening_id=$1 AND removed_at IS NULL', [id, profile.actor]);
          await audit(db, profile, action === 'remove' ? 'REMOVE' : 'CLOSE_OPENING', id, {name: row.name, site: row.site, reason});
          return {done: true};
        });
      }
      if (action === 'shortlist' || action === 'notSuitable') {
        const key = text(input?.key), reason = text(input?.reason), openingId = text(input?.openingId);
        if (!KEY.test(key)) throw fail('Choose the person.');
        if (action === 'notSuitable' && (reason.length < 5 || !plain(reason, 500))) throw fail('Write why this person is not suitable (5 to 500 letters).');
        const {all} = await poolFor(profile, true);
        const person = all.find(line => line.key === key);
        if (!person) throw fail('This person is not in the pool of your sites.', 404);
        return inTransaction(async db => {
          let siteId = person.siteId;
          if (action === 'shortlist') {
            const opening = (await db.query('SELECT id,code,site_id FROM hr_talent_openings WHERE id=$1 AND closed_at IS NULL AND ($2::uuid[] IS NULL OR site_id=ANY($2))', [UUID.test(openingId) ? openingId : null, scope])).rows[0];
            if (!opening) throw fail('Choose an open opening of your sites to shortlist for.', 404);
            siteId = opening.site_id;
            const have = (await db.query("SELECT 1 FROM hr_talent_marks WHERE person_key=$1 AND opening_id=$2 AND mark='SHORTLIST' AND removed_at IS NULL", [key, opening.id])).rows[0];
            if (have) return {done: true, already: true};
          } else if ((await db.query("SELECT 1 FROM hr_talent_marks WHERE person_key=$1 AND mark='NOT_SUITABLE' AND removed_at IS NULL", [key])).rows[0]) return {done: true, already: true};
          const id = randomUUID();
          await db.query('INSERT INTO hr_talent_marks(id,person_key,person_name,opening_id,mark,reason,site_id,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [id, key, person.name, action === 'shortlist' ? openingId : null, action === 'shortlist' ? 'SHORTLIST' : 'NOT_SUITABLE', action === 'shortlist' ? '' : reason, siteId, profile.actor]);
          await audit(db, profile, action === 'shortlist' ? 'SHORTLIST' : 'NOT_SUITABLE', id, {key, name: person.name, openingId: action === 'shortlist' ? openingId : null, reason});
          return {done: true, id};
        });
      }
      if (action === 'unmark') {
        const id = text(input?.id);
        if (!UUID.test(id)) throw fail('Choose the mark.');
        return inTransaction(async db => {
          const row = (await db.query('SELECT id,person_name,mark FROM hr_talent_marks WHERE id=$1 AND removed_at IS NULL AND ($2::uuid[] IS NULL OR site_id IS NULL OR site_id=ANY($2)) FOR UPDATE', [id, scope])).rows[0];
          if (!row) throw fail('This mark is gone already.', 404);
          await db.query('UPDATE hr_talent_marks SET removed_by=$2,removed_at=now() WHERE id=$1', [id, profile.actor]);
          await audit(db, profile, 'UNMARK', id, {name: row.person_name, mark: row.mark});
          return {done: true};
        });
      }
      if (action === 'weights') {
        if (!mayEditRules(scope)) throw fail('Only a head office login (every site) changes the fit weights.', 403);
        const weights = checkWeights(input?.weights), version = Number(input?.version) || 0;
        return inTransaction(async db => {
          const old = (await db.query('SELECT weights,version FROM hr_talent_rules WHERE id=1 FOR UPDATE')).rows[0];
          if ((old?.version || 0) !== version) throw fail('Somebody changed the weights meanwhile. Open the page again.', 409);
          if (old) await db.query('UPDATE hr_talent_rules SET weights=$1,version=version+1,updated_by=$2,updated_at=now() WHERE id=1', [weights, profile.actor]);
          else await db.query('INSERT INTO hr_talent_rules(id,weights,version,updated_by) VALUES(1,$1,1,$2)', [weights, profile.actor]);
          await audit(db, profile, 'SET_WEIGHTS', null, {before: old?.weights || START_WEIGHTS, after: weights});
          return {done: true, version: version + 1, weights};
        });
      }
      throw fail('Unknown Talent Pool action.');
    },
  };
}

/* Driving licence checked with the transport department (owner, 21 Dec 2026, shown docs/DL-Verification-Preview.html
   with seven questions and a suggested answer each: "Yes, build it"). The Parivahan website cannot be read; a paid
   verification service is asked by this server with the DL number and the date of birth, and answers the holder's
   name, the validity, the vehicle classes and the status.

   The service is not chosen yet, so nothing of it is in the code. It is set on the server (never sent to a page):
     DL_VERIFY_URL      the address the check is POSTed to
     DL_VERIFY_KEY      the key of the service
     DL_VERIFY_HEADERS  JSON, {key} is the key. Default {"Authorization":"Bearer {key}"}
     DL_VERIFY_BODY     JSON, {dl} and {dob} are filled in. Default {"id_number":"{dl}","dob":"{dob}"}
     DL_VERIFY_DOB      how the date of birth is written: yyyy-mm-dd (default), dd-mm-yyyy or dd/mm/yyyy
     DL_VERIFY_RATE     rupees a check, only shown on the page before Verify ticked is pressed
   Without the URL and the key there is no Verify button and everything works as before.

   The rules (the seven suggestions): a check only reads and never changes the licence on record; a check that fails
   or does not agree only warns; the RHR's OTP rules are unchanged; name, validity and status are compared and a
   heavy-vehicle driver's licence with no transport class is flagged; 60 people at most at a time; the same number of
   the same person is not asked (or charged) again within 30 days; kept are only the result, the date, the classes,
   the status, who checked and when (and the name the transport department holds when it differs), never the full
   answer. A person with no date of birth on record cannot be checked. */
import {randomUUID} from 'node:crypto';

export const CHECK_REUSE_DAYS = 30, CHECK_MAX = 60, CHECK_TIMEOUT_MS = 15_000;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const showDay = day => ISO.test(day || '') ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : '';
export const licenceKey = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The service as set on the server; enabled only with an https address and a key. */
export function verifyConfig(env = process.env) {
  const url = String(env.DL_VERIFY_URL || '').trim(), key = String(env.DL_VERIFY_KEY || '').trim();
  const json = (text, fallback) => { try { const out = JSON.parse(text); return out && typeof out === 'object' && !Array.isArray(out) ? out : fallback; } catch { return fallback; } };
  const rate = Number(env.DL_VERIFY_RATE);
  return {enabled: /^https:\/\//i.test(url) && Boolean(key), url, key,
    headers: json(env.DL_VERIFY_HEADERS, {Authorization: 'Bearer {key}'}), body: json(env.DL_VERIFY_BODY, {id_number: '{dl}', dob: '{dob}'}),
    dob: ['dd-mm-yyyy', 'dd/mm/yyyy'].includes(String(env.DL_VERIFY_DOB || '').toLowerCase()) ? String(env.DL_VERIFY_DOB).toLowerCase() : 'yyyy-mm-dd',
    rate: Number.isFinite(rate) && rate > 0 ? rate : 0};
}
const fill = (shape, values) => JSON.parse(JSON.stringify(shape), (_, value) => typeof value === 'string' ? value.replace(/\{(\w+)\}/g, (all, name) => name in values ? values[name] : all) : value);
const dobAs = (iso, how) => how === 'dd-mm-yyyy' ? showDay(iso) : how === 'dd/mm/yyyy' ? showDay(iso).replace(/-/g, '/') : iso;

const MONTHS = {jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'};
/** A date of an answer as yyyy-mm-dd, or '' when it is not one (day first when written with the year last). */
export function answerDay(value) {
  const text = String(value ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!m) { const d = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3})[A-Za-z]*[-/. ](\d{4})/.exec(text); if (d) m = [0, d[3], /^\d+$/.test(d[2]) ? d[2].padStart(2, '0') : MONTHS[d[2].toLowerCase()] || '', d[1].padStart(2, '0')]; }
  const day = m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  return ISO.test(day) && new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day ? day : '';
}

/** What is taken from the service's answer, whatever its layout: the fields are found by their names.
    → {found,name,till,tillTransport,classes,status}. Nothing else of the answer is kept. */
export function readAnswer(json) {
  const leaves = [];
  (function walk(value, path, depth) {
    if (depth > 8 || value == null) return;
    if (Array.isArray(value)) value.slice(0, 40).forEach(one => walk(one, path, depth + 1));
    else if (typeof value === 'object') for (const [key, one] of Object.entries(value)) walk(one, [...path, key.toLowerCase().replace(/[^a-z0-9]/g, '')], depth + 1);
    else leaves.push({path, last: path[path.length - 1] || '', all: path.join('.'), text: String(value).trim()});
  })(json, [], 0);
  const out = {found: false, name: '', till: '', tillTransport: '', classes: '', status: ''}, classes = [];
  const END = /(to|upto|till|expiry|expirydate|doe|validity|end|enddate)$/, NT = /nontransport|nontrans|(^|\.)nt(\.|[a-z]*$)/;
  for (const leaf of leaves) {
    if (!leaf.text) continue;
    if (!out.name && /^(name|holdername|fullname|nameondl|nameofholder|holdersname|dlname)$/.test(leaf.last) && /[A-Za-z]{2}/.test(leaf.text)) out.name = leaf.text.replace(/\s+/g, ' ').slice(0, 80);
    const day = /from|issue|doi|dob|birth|start/.test(leaf.last) ? '' : answerDay(leaf.text);
    if (day && (END.test(leaf.last) || /valid|expir/.test(leaf.last))) {
      if (NT.test(leaf.all)) out.till = out.till > day ? out.till : day;
      else if (/transport|(^|\.)(tr|trans)(\.|[a-z]*$)/.test(leaf.all)) out.tillTransport = out.tillTransport > day ? out.tillTransport : day;
      else out.till = out.till || day;
    }
    if (/^(cov|covs|vehicleclass|vehicleclasses|classofvehicle|class|category|covcategory|vehiclecategory)$/.test(leaf.last) && /^[A-Za-z0-9 ./()-]{2,30}$/.test(leaf.text)) classes.push(leaf.text.toUpperCase());
    if (!out.status && /status$/.test(leaf.last) && /^(active|expired|suspended|revoked|cancelled|canceled|surrendered|disqualified|blocked|inactive)$/i.test(leaf.text)) out.status = leaf.text[0].toUpperCase() + leaf.text.slice(1).toLowerCase();
  }
  out.classes = [...new Set(classes.flatMap(one => one.split(/[,;]/)).map(one => one.trim()).filter(Boolean))].slice(0, 12).join(', ');
  out.found = Boolean(out.name || out.till || out.tillTransport);
  return out;
}

const ALIKE = {MOHD: 'MOHAMMAD', MD: 'MOHAMMAD', MOHAMMED: 'MOHAMMAD', MUHAMMAD: 'MOHAMMAD', KR: 'KUMAR', KU: 'KUMAR', PD: 'PRASAD', SK: 'SHEIKH', SHAIKH: 'SHEIKH'};
const words = name => String(name || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(word => word.length > 1).map(word => ALIKE[word] || word);
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}
/** One person's name written two ways: every word of the shorter name is in the longer, one letter of difference allowed. */
export function sameName(ours, theirs) {
  const a = words(ours), b = words(theirs);
  if (!a.length || !b.length) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every(word => long.some(other => near(word, other)));
}
/** A driver of a heavy vehicle: the licence must carry a transport class. */
export const needsTransport = person => person?.group === 'Drivers' && !/\b(LMV|LIGHT|JEEP|CAR|BOLERO|SCORPIO|CAMPER)\b/i.test(String(person.designation || ''));
const transportClass = classes => String(classes || '').split(',').some(one => /TRANS|HMV|HGV|HTV|HPMV|HGMV|MGV|HEAVY/i.test(one) && !/NON/i.test(one));

/** The date that counts for a person: the transport validity for a heavy-vehicle driver when the answer has one. */
export const validTill = (facts, person) => needsTransport(person) && facts.tillTransport ? facts.tillTransport : facts.till || facts.tillTransport || '';

/** What the check says for a person. facts: {found,nameMatch,holderName,till,tillTransport,classes,status}; against: the DL valid upto it is
    compared with (the one on record, or the one typed). → {tone,word,notes,till,tillLabel,classes,status} */
export function judge(person, facts, today, against = person?.dlTill || '') {
  if (!facts.found) return {tone: 'bad', word: 'Not found', notes: ['No licence of this number and date of birth with the transport department'], till: '', tillLabel: '', classes: '', status: ''};
  const till = validTill(facts, person), status = facts.status || (till && till < today ? 'Expired' : 'Active'), notes = [];
  let tone = 'good', word = 'Verified';
  const warn = text => { if (tone === 'good') { tone = 'warn'; word = text; } };
  if (status !== 'Active') { tone = 'bad'; word = status; }
  else if (till && till < today) { tone = 'bad'; word = 'Expired'; }
  if (!facts.nameMatch) { warn('Name differs'); notes.push('Name with the transport department: ' + (facts.holderName || 'not given')); }
  if (tone !== 'bad' && till && against && till !== against) { warn('Date differs'); notes.push('Transport department: valid upto ' + showDay(till)); }
  else if (till) notes.push('Valid upto ' + showDay(till));
  if (tone !== 'bad' && needsTransport(person) && !transportClass(facts.classes)) { warn('No transport class'); }
  if (facts.classes) notes.push(facts.classes);
  return {tone, word, notes, till, tillLabel: showDay(till), classes: facts.classes || '', status};
}
/** The line of the RHR's OTP message. */
export function checkLine(person, facts, today, newTill) {
  if (!facts) return 'Checked with transport dept.: ⚠️ not checked';
  const said = judge(person, facts, today, newTill);
  if (!facts.found) return 'Checked with transport dept.: ⚠️ not found for this number and date of birth';
  return `Checked with transport dept.: ${said.tone === 'good' ? '✅' : '⚠️'} ${[said.word === 'Verified' ? 'name matches' : said.word, ...said.notes, said.status].filter(Boolean).join(' · ')}`;
}

const factsOf = row => ({found: row.found, nameMatch: row.name_match, holderName: row.holder_name || '', till: row.till || '', tillTransport: row.till_transport || '', classes: row.classes || '', status: row.status || ''});

/** deps: now(), config (verifyConfig's answer), ask(url,init) → fetch. */
export function createLicenceCheck(pool, {now = () => Date.now(), config = verifyConfig(), ask = (url, init) => fetch(url, init)} = {}) {
  const indiaDay = () => new Date(now() + 19_800_000).toISOString().slice(0, 10);
  const view = (person, row, extra = {}) => ({...judge(person, factsOf(row), indiaDay()), at: new Date(row.checked_at).toISOString(), by: row.checked_name || row.checked_by, dlNo: row.dl_no, ...extra});
  const lastRow = async (key, dlKey, since = null) => (await pool.query(`SELECT * FROM hr_licence_checks WHERE person_key=$1 AND dl_key=$2 ${since ? 'AND checked_at>$3' : ''} ORDER BY checked_at DESC LIMIT 1`, since ? [key, dlKey, since] : [key, dlKey])).rows[0];

  /** The last check of this person for this DL number, as it reads against the person now; null when there is none. */
  async function last(person, key, dlNo = person.dlNo) {
    if (!config.enabled || !licenceKey(dlNo)) return null;
    const row = await lastRow(key, licenceKey(dlNo));
    return row ? {view: view(person, row), facts: factsOf(row)} : null;
  }
  /** The last check of every person of the sites given (null = every site), for the lists: {personId: view}. */
  async function marks(base, siteIds) {
    if (!config.enabled) return {};
    const {rows} = await pool.query('SELECT DISTINCT ON (person_key) * FROM hr_licence_checks ORDER BY person_key,checked_at DESC');
    const out = {};
    for (const row of rows) {
      if (siteIds !== null && !siteIds.map(String).includes(String(row.site_id))) continue;
      const person = base.byId.get(String(row.person_id));
      if (person && !person.gone && licenceKey(person.dlNo) === row.dl_key) out[person.id] = view(person, row);
    }
    return out;
  }
  async function service(dlNo, dob) {
    const headers = {'Content-Type': 'application/json', Accept: 'application/json', ...fill(config.headers, {key: config.key})};
    let response, json = null;
    try {
      response = await ask(config.url, {method: 'POST', headers, body: JSON.stringify(fill(config.body, {dl: licenceKey(dlNo), dob: dobAs(dob, config.dob)})), signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)});
      json = await response.json().catch(() => null);
    } catch { fail('The verification service did not answer. Nothing was checked or charged; try again in a while.', 502); }
    if (response.status === 401 || response.status === 403) fail('The verification service refused HR Pulse\'s key. Tell the HR Pulse administrator.', 502);
    if (response.status === 429 || response.status >= 500) fail('The verification service is busy or down. Nothing was checked; try again in a while.', 502);
    return readAnswer(json);
  }
  /** One check. who: {actor,name}. → the view, with reused (asked within 30 days, not charged again) or charged. */
  async function run(who, person, key, site, dlNo) {
    if (!config.enabled) fail('Checking with the transport department is not switched on.', 409);
    const dlKey = licenceKey(dlNo);
    if (dlKey.length < 5) fail('There is no DL number to check.');
    if (!ISO.test(person.dob || '')) return {tone: 'plain', word: 'No date of birth on record', notes: ['Enter the date of birth in Employee Master › Edit, then check'], noDob: true, charged: false};
    const kept = await lastRow(key, dlKey, new Date(now() - CHECK_REUSE_DAYS * 86_400_000));
    if (kept) return view(person, kept, {reused: true, charged: false});
    const answer = await service(dlNo, person.dob);
    const row = {id: randomUUID(), person_key: key, person_id: String(person.id), employee_code: person.code || '', employee_name: person.name || '', site_id: person.siteId || null, dl_key: dlKey, dl_no: String(dlNo).toUpperCase().trim(),
      found: answer.found, name_match: answer.found && sameName(person.name, answer.name), holder_name: '', till: answer.till, till_transport: answer.tillTransport, classes: answer.classes, status: answer.status,
      checked_by: who.actor, checked_name: who.name, checked_at: new Date(now())};
    if (answer.found && !row.name_match) row.holder_name = answer.name;
    const said = judge(person, factsOf(row), indiaDay());
    await pool.query(`INSERT INTO hr_licence_checks(id,person_key,person_id,employee_code,employee_name,site_id,dl_key,dl_no,found,name_match,holder_name,till,till_transport,classes,status,checked_by,checked_name,checked_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [row.id, row.person_key, row.person_id, row.employee_code, row.employee_name, row.site_id, row.dl_key, row.dl_no, row.found, row.name_match, row.holder_name, row.till, row.till_transport, row.classes, row.status, row.checked_by, row.checked_name, row.checked_at]);
    await pool.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [who.actor, 'LICENCE_CHECKED', 'licenceUpdates', row.id,
      {code: row.employee_code, name: row.employee_name, site, dlNo: row.dl_no, result: said.word, validUpto: said.till, classes: said.classes, status: said.status}]);
    return view(person, row, {charged: true});
  }
  return {enabled: config.enabled, rate: config.rate, max: CHECK_MAX, last, marks, run};
}

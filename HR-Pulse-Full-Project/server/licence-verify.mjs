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
   answer. A person with no date of birth on record cannot be checked.

   Checked on Parivahan, by hand and free (owner, 23 Dec 2026, shown docs/Parivahan-Check-Preview.html with seven
   questions and a suggested answer each: "Yes, build it"; NIC stopped private access to Sarathi from 1 Oct 2026, so the
   paid check stays off). HR looks the licence up on Parivahan's DL Status page and records what it showed, with a
   screenshot of the answer as proof (record). HR Pulse never opens Parivahan, never types its captcha and never reads
   its page. Kept as a check of source PARIVAHAN; judged as the paid answer is; counts 6 months (PARIVAHAN_DAYS), and a
   person checked so is not sent to the paid service in that time. The date of birth is never kept with it. */
import {randomUUID} from 'node:crypto';

export const CHECK_REUSE_DAYS = 30, CHECK_MAX = 60, CHECK_TIMEOUT_MS = 15_000, PARIVAHAN_DAYS = 180, SHOT_MAX_BYTES = 2 * 1024 * 1024;
/** The vehicle classes HR ticks for a check on Parivahan. */
export const PARIVAHAN_CLASSES = ['MCWG', 'LMV', 'LMV-TR', 'HMV / HGMV', 'HPMV / HTV', 'TRANS', 'OTHER'];
export const PARIVAHAN_STATUSES = ['Active', 'Expired', 'Suspended', 'Revoked', 'Cancelled', 'Surrendered', 'Disqualified'];
// Parivahan's old DL Status page (parivahan.gov.in/rcdlstatus) answers 404 since Dec 2026 (seen by the owner, 23 Dec 2026). The licence
// is looked up on Sarathi: choose the state, then DL Search (which opens only from Sarathi's own menu, and asks a mobile OTP first).
export const PARIVAHAN_URL = 'https://sarathi.parivahan.gov.in/sarathiservice/stateSelection.do';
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
/** The service's own words of a refusal, for the message: its error code and message, wherever it puts them. */
function vendorWords(json) {
  const out = [];
  (function walk(value, depth) {
    if (depth > 4 || value == null || out.length > 4) return;
    if (typeof value === 'string') { if (value.trim()) out.push(value.trim()); return; }
    if (typeof value === 'object') for (const [key, one] of Object.entries(value)) if (/^(error|errors|code|message|msg|detail|details|reason|status_?text)$/i.test(key) || typeof one === 'object') walk(one, depth + 1);
  })(json, 0);
  return [...new Set(out)].join(' · ');
}
/** A refusal that means the service holds no such licence. */
const NOT_HELD = /not[\s_-]*found|no[\s_-]*(record|data|licen[cs]e)|does[\s_-]*not[\s_-]*exist/i;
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
/** The line of the RHR's OTP message. meta: {source,by,at} of the check. */
export function checkLine(person, facts, today, newTill, meta = {}) {
  const head = meta.source === 'PARIVAHAN' ? 'Checked on Parivahan' : 'Checked with transport dept.';
  if (!facts) return head + ': ⚠️ not checked';
  const by = meta.by ? ` (by ${meta.by}${meta.at ? ', ' + showDay(new Date(new Date(meta.at).getTime() + 19_800_000).toISOString().slice(0, 10)) : ''})` : '';
  const said = judge(person, facts, today, newTill);
  if (!facts.found) return `${head}: ⚠️ not found for this number and date of birth${by}`;
  return `${head}: ${said.tone === 'good' ? '✅' : '⚠️'} ${[said.word === 'Verified' ? 'name matches' : said.word, ...said.notes, said.status].filter(Boolean).join(' · ')}${by}`;
}
/** A problem the site's PM and the RHR are told of on Telegram (question 6): not found, not active, expired, no transport class. */
export const isProblem = said => said.tone === 'bad' || said.word === 'No transport class';

/** The screenshot of Parivahan's answer: PNG, JPEG or PDF read from its first bytes, up to 2 MB. → {mime,name,data} */
export function shotOf(file, words = {}) {
  const {missing = "Add the screenshot of Parivahan's answer: it is the proof of the check.", big = 'The screenshot is larger than 2 MB. Crop it to Parivahan\'s answer and add it again.', kind = 'The screenshot', fallback = 'parivahan-answer'} = words;
  const text = String(file?.data || '').replace(/^data:[^,]*,/, '');
  if (!text) fail(missing);
  if (text.length > Math.ceil(SHOT_MAX_BYTES / 3) * 4 + 8) fail(big);
  const data = Buffer.from(text, 'base64');
  if (!data.length || data.length > SHOT_MAX_BYTES) fail(big);
  const mime = data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
    : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? 'image/jpeg' : data.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : '';
  if (!mime) fail(`${kind} must be a PNG, JPEG or PDF.`);
  return {mime, name: String(file?.name || fallback).replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 120) || fallback, data};
}
/** What HR typed from Parivahan's answer → the facts a check keeps. */
export function parivahanFacts(input, person, today) {
  const found = input?.found !== false;
  const day = (value, label) => {
    const text = String(value ?? '').trim();
    if (!text) return '';
    if (!ISO.test(text) || new Date(text + 'T00:00:00Z').toISOString().slice(0, 10) !== text) fail(`${label} is not a date.`);
    if (text > String(Number(today.slice(0, 4)) + 45) + today.slice(4) || text < '1970-01-01') fail(`${label} ${showDay(text)}: check the year.`);
    return text;
  };
  if (!found) return {found: false, nameMatch: false, holderName: '', till: '', tillTransport: '', classes: '', status: ''};
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!/[A-Za-z]{2}/.test(name)) fail('Type the name as Parivahan shows it.');
  const status = PARIVAHAN_STATUSES.find(one => one.toLowerCase() === String(input?.status ?? '').trim().toLowerCase());
  if (!status) fail('Choose the status Parivahan shows.');
  const till = day(input?.till, 'Non-transport valid upto'), tillTransport = day(input?.tillTransport, 'Transport valid upto');
  if (!till && !tillTransport) fail('Type the valid upto date Parivahan shows (non-transport, transport, or both).');
  const ticked = (Array.isArray(input?.classes) ? input.classes : []).map(one => String(one).toUpperCase().trim());
  const classes = PARIVAHAN_CLASSES.filter(one => ticked.includes(one));
  if (!classes.length) fail('Tick the vehicle classes Parivahan shows.');
  const nameMatch = sameName(person.name, name);
  return {found: true, nameMatch, holderName: nameMatch ? '' : name, till, tillTransport, classes: classes.join(', '), status};
}

const SOURCE_WORDS = {PARIVAHAN: 'Parivahan (by hand)', SERVICE: 'Transport dept. service'};
const factsOf = row => ({found: row.found, nameMatch: row.name_match, holderName: row.holder_name || '', till: row.till || '', tillTransport: row.till_transport || '', classes: row.classes || '', status: row.status || ''});

/** deps: now(), config (verifyConfig's answer), ask(url,init) → fetch. */
export function createLicenceCheck(pool, {now = () => Date.now(), config = verifyConfig(), ask = (url, init) => fetch(url, init)} = {}) {
  const indiaDay = () => new Date(now() + 19_800_000).toISOString().slice(0, 10);
  const view = (person, row, extra = {}) => ({...judge(person, factsOf(row), indiaDay()), at: new Date(row.checked_at).toISOString(), by: row.checked_name || row.checked_by, dlNo: row.dl_no,
    source: row.source || 'SERVICE', sourceLabel: SOURCE_WORDS[row.source] || SOURCE_WORDS.SERVICE, shot: row.shot_id ? String(row.id) : '',
    due: row.source === 'PARIVAHAN' ? new Date(new Date(row.checked_at).getTime() + PARIVAHAN_DAYS * 86_400_000 + 19_800_000).toISOString().slice(0, 10) : '', ...extra});
  const lastRow = async (key, dlKey, since = null) => (await pool.query(`SELECT * FROM hr_licence_checks WHERE person_key=$1 AND dl_key=$2 ${since ? 'AND checked_at>$3' : ''} ORDER BY checked_at DESC LIMIT 1`, since ? [key, dlKey, since] : [key, dlKey])).rows[0];

  /** The last check of this person for this DL number, as it reads against the person now; null when there is none. */
  async function last(person, key, dlNo = person.dlNo) {
    if (!licenceKey(dlNo)) return null;
    const row = await lastRow(key, licenceKey(dlNo));
    return row ? {view: view(person, row), facts: factsOf(row), source: row.source || 'SERVICE', by: row.checked_name || row.checked_by, at: row.checked_at} : null;
  }
  /** The last check of every person of the sites given (null = every site), for the lists: {personId: view}. */
  async function marks(base, siteIds) {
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
    if (response.status >= 400) {
      // Only a licence the service says it does not hold is "Not found" and kept. An empty wallet or a request it refuses
      // checks nothing (owner, 24 Dec 2026, on API Sathi's 402 / 400 / 422): never save those as "Not found".
      const said = vendorWords(json);
      if (response.status === 402 || /balance|wallet|recharge|credit|insufficient|quota/i.test(said)) fail('The verification service has no balance left: recharge its wallet. Nothing was checked or saved.', 502);
      if (response.status !== 404 && !NOT_HELD.test(said)) fail(`The verification service refused the request${said ? ': ' + said.slice(0, 160) : ''}. Nothing was checked or saved; tell the HR Pulse administrator.`, 502);
      return {...readAnswer(null), found: false};
    }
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
    // Checked on Parivahan in the last 6 months: not sent to the paid service (question 5 of the Parivahan check).
    const byHand = (await pool.query(`SELECT * FROM hr_licence_checks WHERE person_key=$1 AND dl_key=$2 AND source='PARIVAHAN' AND checked_at>$3 ORDER BY checked_at DESC LIMIT 1`, [key, dlKey, new Date(now() - PARIVAHAN_DAYS * 86_400_000)])).rows[0];
    if (byHand) return view(person, byHand, {reused: true, charged: false});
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
  /** A check made by hand on Parivahan: what HR typed, with the screenshot. Reads only; the licence on record is never changed.
      → the view, and problem (for the Telegram line). */
  async function record(who, person, key, site, dlNo, input) {
    const dlKey = licenceKey(dlNo);
    if (dlKey.length < 5) fail('There is no DL number to check.');
    if (!ISO.test(person.dob || '')) fail('No date of birth is on record: Parivahan asks for it. Enter it in Employee Master › Edit, then check.');
    const facts = parivahanFacts(input, person, indiaDay()), shot = shotOf(input?.file);
    const row = {id: randomUUID(), person_key: key, person_id: String(person.id), employee_code: person.code || '', employee_name: person.name || '', site_id: person.siteId || null, dl_key: dlKey, dl_no: String(dlNo).toUpperCase().trim(),
      found: facts.found, name_match: facts.nameMatch, holder_name: facts.holderName, till: facts.till, till_transport: facts.tillTransport, classes: facts.classes, status: facts.status,
      checked_by: who.actor, checked_name: who.name, checked_at: new Date(now()), source: 'PARIVAHAN', shot_id: randomUUID()};
    const said = judge(person, factsOf(row), indiaDay());
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(`INSERT INTO hr_licence_checks(id,person_key,person_id,employee_code,employee_name,site_id,dl_key,dl_no,found,name_match,holder_name,till,till_transport,classes,status,checked_by,checked_name,checked_at,source,shot_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [row.id, row.person_key, row.person_id, row.employee_code, row.employee_name, row.site_id, row.dl_key, row.dl_no, row.found, row.name_match, row.holder_name, row.till, row.till_transport, row.classes, row.status, row.checked_by, row.checked_name, row.checked_at, row.source, row.shot_id]);
      await db.query('INSERT INTO hr_licence_check_files(id,check_id,mime,name,size,data) VALUES($1,$2,$3,$4,$5,$6)', [row.shot_id, row.id, shot.mime, shot.name, shot.data.length, shot.data]);
      await db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [who.actor, 'LICENCE_CHECKED', 'licenceUpdates', row.id,
        {code: row.employee_code, name: row.employee_name, site, dlNo: row.dl_no, source: 'Parivahan (by hand)', result: said.word, validUpto: said.till, classes: said.classes, status: said.status, screenshot: {name: shot.name, size: shot.data.length}}]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; } finally { db.release(); }
    return {...view(person, row), problem: isProblem(said), checkId: row.id};
  }
  /** The screenshot of a check, only for a login that has its site. */
  async function shotFile(checkId, siteIds) {
    if (!/^[0-9a-f-]{36}$/i.test(String(checkId || ''))) fail('This screenshot is not known.', 404);
    const row = (await pool.query('SELECT c.site_id,f.mime,f.name,f.data FROM hr_licence_checks c JOIN hr_licence_check_files f ON f.id=c.shot_id WHERE c.id=$1', [checkId])).rows[0];
    if (!row) fail('This screenshot is not known.', 404);
    if (siteIds !== null && !siteIds.map(String).includes(String(row.site_id))) fail('This site is not assigned to your login.', 403);
    return {mime: row.mime, name: row.name, data: Buffer.from(row.data).toString('base64')};
  }
  return {enabled: config.enabled, rate: config.rate, max: CHECK_MAX, last, marks, run, record, shotFile};
}

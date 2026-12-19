/* Rectification and Final Report (owner, 29 Nov 2026): Attendance Management › Biometric Attendance, beside Other Staff.
   HR uploads the site's manual attendance Excel; it is compared day by day with Other Staff (the DAT attendance without
   drivers and operators). A day that is MP, HD, DO, HM or A (A: 14 Dec 2026) in biometric and P in the Excel can be changed to P, with a
   remark (shown P*) (owner, 29 Nov 2026; the Excel has only P and A). A manual A, or a person with no punch in the dates: no edit. "Lock attendance" keeps the
   final status of every person and day; a locked day is never calculated, edited or uploaded again.

   GET  attendance/dat/rectification?site=&from=&to=                     → the comparison, person by person, day by day
   POST attendance/dat/rectification/manual {site,from,to,fileName,people} → keeps the Excel marks of those dates (replaces them)
   POST attendance/dat/rectification/manual/delete {site,from,to} → removes only the uploaded manual marks of those dates
   POST attendance/dat/rectification/lock {site,from,to}
   GET  attendance/dat/final?site=&from=&to=                             → the final report: locked days as locked, others as they stand

   Edit is locked (owner, 29 Nov 2026): a change (MP/HD/DO/HM/A → P with a remark, or P* back) is made only with the OTP of a
   Director, also on a locked day. The site's Office HR (Approval Master › Rectification OTP) selects the changes and the Directors,
   and one OTP request goes on CMLLHRBOT with every employee ID, name, date and remark. The OTP covers exactly that list.
   POST attendance/dat/rectification/otp {site,from,to,changes:[{biometricId,date,to,remark}],directors:[username]}
   POST attendance/dat/rectification/otp/verify {site,id,otp}             → applies every change of the request together
   POST attendance/dat/rectification/edit                                 → refused: Edit is locked

   Unlock (owner, 29 Nov 2026): a locked day opens again only with a Director's OTP, asked by the same Office HR with a reason.
   Its lock and kept final status are removed; the corrections stay. One open unlock request per site, apart from the changes request.
   POST attendance/dat/rectification/unlock/otp {site,from,to,reason,directors:[username]}
   POST attendance/dat/rectification/unlock/verify {site,id,otp}          → removes the locks of the requested days

   Link to employee (owner, 6 Dec 2026): a machine user ID on more than one Employee Master line (Unknown IDs) is linked
   to one of them for the site with a Director's OTP (hr_dat_id_links; matchIds in dat-import.mjs uses it).
   GET  attendance/dat/rectification/link?site=&id=                       → the ID's Employee Master lines, its link, open request
   POST attendance/dat/rectification/link/otp {site,biometricId,registerId,directors:[username]}
   POST attendance/dat/rectification/link/verify {site,id,otp}            → saves the link

   Machine ID map (owner, 16 Dec 2026, Majri OB): a machine user ID that is not the person's Employee ID (A-Form No. at a WCL
   site, a rejoiner's old ID) counts as the new Employee ID's line at this site (hr_dat_id_maps; matchIds uses it first).
   GET  attendance/dat/rectification/maps?site=                           → the site's maps and the open request
   POST attendance/dat/rectification/map/check {site,lines:[{row,biometricId,employeeId}]} → every line checked, nothing saved
   POST attendance/dat/rectification/map/otp {site,lines,remove:[key],directors:[username]} → one OTP for the whole list
   POST attendance/dat/rectification/map/verify {site,id,otp}             → saves (and removes) every map of the request */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {isDriverOrOperator} from './attendance-policy.mjs';
import {employeeNumber} from './employee-number.mjs';
import {datSitePeople, joinedDatPeople} from './dat-people.mjs';
import {onePunchKey, ROSTER_CHANGE_REMARK} from './dat-rules.mjs';

export const MAX_MANUAL_PEOPLE = 3000;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
// One OTP request a minute for the same person, site and kind of request (7 Dec 2026, as every Pulse-II OTP): the button cannot
// flood the Directors' Telegram. Asking again after a minute replaces the earlier OTP, as before.
export const OTP_ASK_GAP_SECONDS = 60;
const askedJustNow = async (db, site, action, actor) => {
  const {rows} = await db.query(`SELECT 1 FROM hr_dat_edit_requests WHERE site_id=$1 AND action=$2 AND requested_by=$3 AND requested_at>now()-make_interval(secs=>$4) LIMIT 1`, [site.id, action, actor, OTP_ASK_GAP_SECONDS]);
  if (rows.length) fail('An OTP was sent less than a minute ago. Wait a minute, then ask again.', 429);
};
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const plain = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dmy = day => day.split('-').reverse().join('-');
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const datesOf = (from, to) => { const out = []; for (let d = from; d <= to; d = dayAfter(d, 1)) out.push(d); return out; };

/**
 * A site-month Rectification view reads punches, Employee Master lines and the HR calendar together. Large sites can
 * legitimately take longer than the API pool's five-second statement limit. Give only these read-only calculations a
 * bounded longer window; every write and every other API request keeps the normal short timeout.
 */
export async function rectificationRead(db, work, timeoutMs = 85_000) {
  if (typeof db?.connect !== 'function') return work(db); // small in-memory test databases
  const client = await db.connect();
  const read = {
    query(text, values) {
      const config = typeof text === 'string' ? {text, values} : {...text};
      config.query_timeout = Math.max(Number(config.query_timeout) || 0, timeoutMs);
      return client.query(config);
    }
  };
  try {
    await read.query('BEGIN READ ONLY');
    await read.query(`SET LOCAL statement_timeout = '${timeoutMs}ms'`);
    const result = await work(read);
    await read.query('COMMIT');
    return result;
  } catch (error) {
    try { await read.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

/** A workbook is called the wrong site only when Employee Master gives a clear answer. A few people can have moved
 * sites or remain on an old sheet, so do not guess from one line: another site must hold at least 70% of all matched
 * employee IDs and more IDs than the selected site. */
export function manualSiteMismatch(selectedSiteId, counts) {
  const lines = (Array.isArray(counts) ? counts : []).map(row => ({id: String(row.site_id || ''), name: clean(row.site_name, 200), count: Number(row.matches) || 0})).filter(row => row.id && row.count > 0);
  const selected = lines.find(row => row.id === String(selectedSiteId))?.count || 0;
  const other = lines.filter(row => row.id !== String(selectedSiteId)).sort((a, b) => b.count - a.count)[0];
  const matched = lines.reduce((sum, row) => sum + row.count, 0);
  return other && other.count >= 3 && other.count > selected && other.count / matched >= 0.7 ? other : null;
}

/** What a mark of the manual Excel says. */
const LEAVE = new Set(['PL', 'CL', 'SL', 'EL', 'ML', 'L', 'LWP', 'WO', 'W/O', 'WOF', 'OFF', 'H', 'PH', 'HO', 'CO', 'C/O', 'OD', 'VTC']);
export function manualKind(mark) {
  const m = String(mark ?? '').toUpperCase().replace(/\s+/g, '');
  if (!m || /^[-–—]+$/.test(m) || m === 'NA' || m === 'N/A') return 'blank';
  if (['HD', 'HP', 'P/2', '½P'].includes(m)) return 'half';
  if (m === 'P' || m === 'PP') return 'present';
  if (['A', 'AB', 'ABS'].includes(m)) return 'absent';
  return LEAVE.has(m) ? 'leave' : 'other';
}

/** Biometric statuses that a manual P can change to P*, with the remark of the day before it is changed. */
export const EDITABLE = {MP: 'Missing punch', HD: 'Half day in bio', DO: 'Device outage', HM: 'Working hours missing', A: 'Absent in bio'};

/** One day: biometric status against the Excel mark. MP, HD, DO, HM or A with a manual P is editable.
    kind: ok | editable (MP/HD/DO/HM/A + manual P) | corrected (P*) | none (no punch, red) | mismatch (other difference, no edit). */
/** A time from the database as ISO text; blank when there is none. */
const stamp = value => {const t = value ? new Date(value) : null; return t && Number.isFinite(t.getTime()) ? t.toISOString() : '';};
export function compareDay({status, punches = 0, mark = '', edit = null}) {
  const manual = manualKind(mark), came = manual === 'present' || manual === 'half';
  const says = String(mark || '').toUpperCase();
  if (EDITABLE[status] && manual === 'present') return edit ? {kind: 'corrected', remark: edit.remark, final: 'P*'} : {kind: 'editable', remark: EDITABLE[status], final: status};
  if (manual === 'blank') return ['P', 'HD', 'MP', 'HM'].includes(status) ? {kind: 'mismatch', remark: 'Not in manual attendance, no edit', final: status} : {kind: 'ok', remark: '', final: status};
  if (status === 'MP') return {kind: 'mismatch', remark: `Missing punch, manual ${says}, no edit`, final: 'MP'};
  if (status === 'P') return manual === 'present' ? {kind: 'ok', remark: '', final: 'P'} : {kind: 'mismatch', remark: `Present in bio, manual ${says}, no edit`, final: 'P'};
  if (status === 'HD') return manual === 'half' ? {kind: 'ok', remark: '', final: 'HD'} : {kind: 'mismatch', remark: `Half day in bio, manual ${says}, no edit`, final: 'HD'};
  if (status === 'HM') return {kind: 'mismatch', remark: 'Working hours missing in Employee Master, no edit', final: 'HM'};
  if (!came) return {kind: 'ok', remark: '', final: status};
  if (status === 'DO') return {kind: 'none', remark: 'Device outage, no edit', final: 'DO'};
  return punches ? {kind: 'mismatch', remark: 'Short hours in bio, no edit', final: 'A'} : {kind: 'none', remark: 'Marked red, no edit', final: 'A'};
}

/** HR records (leave, comp off, OD, public holiday, office weekly off) fill a day that biometric does not show as worked. */
// VTC: an approved OD request of duty type VTC training (vtc-duty.mjs), kept apart from OD and not paid.
// PL: approved leave, paid; L: leave waiting for approval or of an unpaid type, not paid (attendance-register leaveMark).
// C / HC: an approved C-off (comp-off.mjs), full or half day, paid as present (owner, 2 Dec 2026).
const CALENDAR = {PL: 'PL', L: 'L', CO: 'CO', C: 'C', HC: 'HC', OD: 'OD', VTC: 'VTC', H: 'PH', WO: 'WO'};
// The final statuses that come from HR records, not from punches (Final Report › Refresh locked days).
const HR_MARKS = new Set(Object.values(CALENDAR));
// Working hours missing (HM) counts as P on dates up to and including this day (owner, 4 Dec 2026).
export const HM_PRESENT_UNTIL = '2026-11-30';
// What a single-punch day of 1–30 Nov 2026 says in Rectification and the Final Report (owner's hard rule, 5 Dec 2026).
/** Rule 13 (owner, 17 Dec 2026; dat-rules.mjs reversedKeyDays): a day shift pressed Out on arrival and In on leaving. */
export const REVERSED_KEYS_REMARK = 'Keys reversed: morning Out → evening In counted present';
export const SINGLE_PUNCH_REMARK = 'Single punch counted present (hard rule for 1–30 Nov 2026)';
/** Owner, 5 Dec 2026: only In punches on a November 2026 date, however many, are Present too (dat-rules.mjs IN_ONLY_NOTE). */
export const IN_ONLY_REMARK = 'Only In punches counted present (hard rule for 1–30 Nov 2026)';
// A half day worked on a half day C-off is a full day present.
export const finalCode = (code, calendar) => calendar === 'HC' && code === 'HD' ? 'P' : ['P', 'P*', 'HD'].includes(code) ? code : CALENDAR[calendar] || code;

/** Final Report keeps the rectified P* audit marker and the source status in bio_status/manual_mark/remark.
 *  Approved calendar marks stay distinct for payroll. */
/** Keep P* visible after locking so the Final Report retains the rectification audit marker. */
export const finalReportCode = code => ['MP', 'DO', 'HM'].includes(code) ? 'A' : code;

export function finalTotals(codes) {
  const t = {present: 0, leave: 0, unpaidLeave: 0, od: 0, vtc: 0, ph: 0, wo: 0, absent: 0, check: 0};
  for (const source of codes) {
    const c = finalReportCode(source);
    if (c === 'P' || c === 'P*') t.present++;
    else if (c === 'HD') { t.present += 0.5; t.absent += 0.5; }
    // C-off taken (comp-off.mjs): counted as present, as the owner asked; HC is half a day C-off, half not worked.
    else if (c === 'C') t.present++;
    else if (c === 'HC') { t.present += 0.5; t.absent += 0.5; }
    else if (c === 'PL' || c === 'CO') t.leave++;
    else if (c === 'L') t.unpaidLeave++;
    else if (c === 'OD') t.od++; else if (c === 'VTC') t.vtc++; else if (c === 'PH') t.ph++; else if (c === 'WO') t.wo++;
    else if (c === 'A' || c === 'MP') t.absent++;
    else if (c === 'DO' || c === 'HM') t.check++;
  }
  return t;
}

/** Do not silently turn a raw DAT punch into A because its machine/site or Employee Master link failed.
 * The manual sheet supplies the employee identity; this check is deliberately limited to WCL employee-number
 * machines. NCL A-Form numbers are site-local and cannot safely be searched across other sites. */
export async function punchLinkConflicts(db, site, from, to, manual, people) {
  if (/^(?:jayant|dudhichua)\b/i.test(String(site?.name || '').trim())) return [];
  const wanted = new Map();
  for (const source of manual || []) {
    const row = {empId: source.emp_id ?? source.empId, name: source.name || '', day: source.day};
    const number = employeeNumber(row.empId);
    if (number) wanted.set(`${number}|${row.day}`, row);
  }
  if (!wanted.size) return [];
  const numbers = [...new Set([...wanted.keys()].map(key => key.split('|')[0]))];
  const raw = (await db.query(`SELECT hr_employee_number(p.biometric_id) AS number,
      to_char(p.punched_at,'YYYY-MM-DD') AS day,p.biometric_id,p.device_serial,
      coalesce(m.site_id::text,'') AS machine_site_id,coalesce(m.name,'') AS machine_name,
      coalesce((SELECT s.name FROM hr_records s WHERE s.kind='sites' AND s.id::text=m.site_id::text LIMIT 1),'') AS machine_site_name
    FROM hr_dat_punches p LEFT JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE hr_employee_number(p.biometric_id)=ANY($1::text[])
      AND p.punched_at>=$2::date AND p.punched_at<$3::date+1
    ORDER BY p.biometric_id,p.punched_at`, [numbers, from, to])).rows;
  const final = new Map();
  for (const person of people) {
    const number = employeeNumber(person.code);
    // A manual A that wins over an OUT-only day is A on purpose, not a broken punch link (owner, 4 Dec 2026).
    if (number) for (const day of person.days || []) if (!day.manualAWins) final.set(`${number}|${day.date}`, finalReportCode(day.final));
  }
  const grouped = new Map();
  for (const punch of raw) {
    const key = `${punch.number}|${punch.day}`, sheet = wanted.get(key);
    if (!sheet || final.get(key) !== 'A') continue;
    const held = grouped.get(key) || {employeeId: sheet.empId, name: sheet.name, date: punch.day, biometricIds: new Set(), machines: new Set(), wrongSite: false,
      noSite: false, otherSites: new Set(), thisSite: false};
    held.biometricIds.add(String(punch.biometric_id || ''));
    held.machines.add(String(punch.machine_name || punch.device_serial || 'Unknown machine'));
    if (!punch.machine_site_id) {held.wrongSite = true; held.noSite = true;}
    else if (punch.machine_site_id !== String(site.id)) {held.wrongSite = true; held.otherSites.add(String(punch.machine_site_name || 'another site'));}
    else held.thisSite = true;
    grouped.set(key, held);
  }
  // Why it is held, in words HR can act on (owner, 7 Dec 2026: the list of every held line, not five).
  const reasonOf = item => [
    item.thisSite && `Punched on this site's machine but calculated A: check Manual Biometric › Unknown IDs for machine ID ${[...item.biometricIds].join(', ')}`,
    item.otherSites.size && `Punched on a machine of ${[...item.otherSites].join(', ')}: check the machine's site in Biometric machines, or the employee's site`,
    item.noSite && 'Punched on a machine with no site: set its site in Biometric machines'].filter(Boolean).join('; ');
  return [...grouped.values()].map(({noSite, otherSites, thisSite, ...item}) => ({...item, biometricIds: [...item.biometricIds], machines: [...item.machines],
    reason: reasonOf({noSite, otherSites, thisSite, biometricIds: item.biometricIds})}));
}

/**
 * Other Staff (register, from datRegister) against the Excel marks.
 * manual: [{empId,aForm,name,designation,day,mark}]; edits: [{biometricId,day,remark,by,at}]; locked: Set of days;
 * master: Map employee number → {code,name,designation,department} for Excel lines with no punch;
 * calendar: Map employee number → Map day → H / L / CO / OD / WO. aForm: the site's machines use A-Form numbers (NCL).
 */
export function buildRectification({register, manual, edits, locked, master = new Map(), calendar = new Map(), aForm = false}) {
  const lines = new Map();
  for (const m of manual) {
    const line = lines.get(m.empId) || {empId: m.empId, aForm: m.aForm || '', name: m.name || '', designation: m.designation || '', marks: new Map()};
    line.marks.set(m.day, m.mark); lines.set(m.empId, line);
  }
  const byNumber = new Map(), byAForm = new Map();
  for (const line of lines.values()) {
    const n = employeeNumber(line.empId); if (n) byNumber.set(n, [...(byNumber.get(n) || []), line]);
    if (line.aForm) byAForm.set(plain(line.aForm), [...(byAForm.get(plain(line.aForm)) || []), line]);
  }
  const only = list => list?.length === 1 ? list[0] : undefined;
  const editOf = new Map(edits.map(e => [e.biometricId + '|' + e.day, e]));
  const siteDays = new Set(register.machines.flatMap(m => m.days));
  const used = new Set(), people = [];
  const dayRow = (date, bio, line, number, edit, punched = true) => {
    const mark = line?.marks.get(date) || '', isLocked = locked.has(date), held = calendar.get(number)?.get(date) || '';
    // Rectification must classify from the punch evidence, including registers calculated before the one-punch
    // colour rule existed. An A carrying one normalized press is a single-punch MP; only a zero-punch A is Absent.
    const normalizedOnePunch = bio.onePunch || (bio.status === 'A' && bio.punches?.length && bio.punches.every(p => p.at && p.key !== undefined) ? onePunchKey(bio.punches) : '');
    const bioStatus = bio.status === 'A' && normalizedOnePunch ? 'MP' : bio.status;
    // Owner, 3 Dec 2026: one or several unmatched OUT punches, with no IN punch, are P at every site. Keep this
    // evidence on the comparison row so Final Report's locked-day refresh can repair old A / MP rows without
    // unlocking them. A normal In→Out duty and an unmatched IN are deliberately not marked outOnly. Nor is a day whose
    // Outs make a duty of their own (Out → Out 1:00 or more apart, Rule 5d / 11): it is first In → last Out, P (owner, 5 Dec 2026).
    const outOnly = bio.status === 'P' && bio.punches.length > 0 && bio.punches.every(p => p.kind === 'Out') && !bio.duties?.length;
    // Biometric Exception Master: the day is Present with no punch asked, so it is never a mismatch and never edited.
    // The holiday, leave, comp off, OD or weekly off of the day still shows in the final status.
    if (bio.exception) return {date, bio: 'P', tone: bio.tone || '', minutes: bio.minutes || 0, calc: bio.calc || [], punches: bio.punches.map(p => `${p.time} ${p.kind}`.trim()), manual: mark,
      kind: 'ok', remark: 'Biometric exception: present, no punch needed', editable: false, locked: isLocked, correctedBy: '', exception: true, final: CALENDAR[held] || 'P'};
    let result = compareDay({status: bioStatus, punches: bio.punches.length, mark, edit});
    // Owner, 4 Dec 2026: "manual A should win". An OUT-only day is P by the all-site rule only when the manual sheet
    // does not say A; with a manual A the day is A. manualAWins also tells the lock check this A is deliberate.
    // Hard rule (owner, 5 Dec 2026): a single punch of 1–30 Nov 2026 is P, a full paid day (dat-rules.mjs singlePunchDay).
    // The manual sheet does not take it away, so manual A does not win on such a day. A day corrected to P* through
    // the OTP before this rule keeps its P* audit mark.
    const singlePunch = bioStatus === 'P' && Boolean(bio.singlePunch);
    // From 1 Dec 2026 an OUT-only day is MP (dat-rules.mjs OUT_ONLY_MP_FROM): with a manual A it is still A, as before.
    const outMiss = bioStatus === 'MP' && bio.punches.length > 0 && bio.punches.every(p => p.kind === 'Out') && !bio.duties?.length;
    const manualAWins = (outOnly || outMiss) && !singlePunch && manualKind(mark) === 'absent';
    if (manualAWins) result = {kind: 'mismatch', remark: 'Only unmatched OUT punch in bio, manual A wins', final: 'A'};
    if (singlePunch) result = edit ? {kind: 'corrected', remark: edit.remark, final: 'P*'} : {kind: 'ok', remark: bio.inOnly ? IN_ONLY_REMARK : SINGLE_PUNCH_REMARK, final: 'P'};
    // Owner, 4 Dec 2026: "till 30 Nov make HM to P". A punched day whose working hours are blank in Employee Master is P
    // up to HM_PRESENT_UNTIL, with no OTP; a manual A still wins (same as the OUT-only rule). Later dates stay HM.
    // A day already corrected to P* through the OTP keeps its P* audit mark.
    const hmPresent = bio.status === 'HM' && date <= HM_PRESENT_UNTIL && manualKind(mark) !== 'absent' && result.kind !== 'corrected';
    if (hmPresent) result = {kind: 'ok', remark: 'Working hours missing in Employee Master, counted present up to 30 Nov 2026', final: 'P'};
    // Which miss punch it is (14 Dec 2026): one punch only, or multiple punches without a pair.
    if (bioStatus === 'MP' && result.kind === 'editable') result = {...result, remark: normalizedOnePunch ? `Single punch: only ${normalizedOnePunch}` : 'Multiple punches without a pair'};
    // A change is kept by biometric ID: an Excel line with no punch in these dates has none, so it cannot be changed.
    if (!punched && result.kind === 'editable') result = {kind: 'none', remark: `${result.remark}, no punch in these dates, no edit`, final: result.final};
    // Roster change day (owner, 15 Dec 2026; dat-rules.mjs Rule 12): the remark names it, and is locked with the day, so
    // the Final Report can mark a locked day too. Only a day that stands as P with nothing else to say.
    const rosterChange = Boolean(bio.rosterChange) && bioStatus === 'P';
    if (rosterChange && result.kind === 'ok' && result.final === 'P' && !result.remark) result = {...result, remark: ROSTER_CHANGE_REMARK};
    const reversedKeys = Boolean(bio.reversedKeys) && bioStatus === 'P';
    if (reversedKeys && result.kind === 'ok' && result.final === 'P' && !result.remark) result = {...result, remark: REVERSED_KEYS_REMARK};
    // firstLast: P by the hard rule of 5 Dec 2026 (first In → last Out of the day, from 1 Nov 2026; dat-rules.mjs Rule 11).
    return {date, bio: bioStatus, tone: bio.tone || '', minutes: bio.minutes || 0, calc: bio.calc || [], punches: bio.punches.map(p => `${p.time} ${p.kind}`.trim()), manual: mark, outOnly, manualAWins, hmPresent, singlePunch, ...(normalizedOnePunch ? {onePunch: normalizedOnePunch} : {}),
      firstLast: Boolean(bio.firstLast), nightKept: Boolean(bio.nightKept), ...(bio.changeoverNight ? {changeoverNight: true} : {}), inOnly: singlePunch && Boolean(bio.inOnly), ...(rosterChange ? {rosterChange: true} : {}), ...(reversedKeys ? {reversedKeys: true} : {}),
      // Editable means "can be put in a Directors' OTP request" (owner, 29 Nov 2026): a locked day too, only with the OTP.
      kind: result.kind, remark: result.remark, editable: result.kind === 'editable' || result.kind === 'corrected', locked: isLocked,
      correctedBy: result.kind === 'corrected' ? edit.by || '' : '', final: finalCode(result.final, held),
      ...(result.kind === 'corrected' && edit ? {correctedAt: edit.at || '', correction: edit.request || null} : {})};
  };
  for (const p of register.people) {
    const number = employeeNumber(p.code);
    const line = (number && only(byNumber.get(number))) || (aForm ? only(byAForm.get(plain(p.biometricId))) || only([...lines.values()].filter(l => plain(l.empId) === plain(p.biometricId) && !employeeNumberCode(l.empId))) : undefined);
    // A driver's or operator's Excel line is used up here too, so that it is not listed as "no punch".
    if (line) used.add(line.empId);
    if (isDriverOrOperator(p.designation, p.department)) continue;
    people.push({key: p.biometricId, biometricId: p.biometricId, code: p.code, name: p.name, designation: p.designation, department: p.department, inExcel: Boolean(line),
      days: p.days.map(d => dayRow(d.date, d, line, number, editOf.get(p.biometricId + '|' + d.date))), ...(p.deputed ? {deputed: p.deputed} : {})});
  }
  // In the Excel with no punch in these dates: listed with biometric missing (device outage when no machine of the site has a punch).
  for (const line of lines.values()) {
    if (used.has(line.empId)) continue;
    const number = employeeNumber(line.empId), found = number ? master.get(number) : undefined;
    const designation = found?.designation || line.designation, department = found?.department || '';
    if (isDriverOrOperator(designation, department) || isDriverOrOperator(line.designation)) continue;
    people.push({key: 'X:' + line.empId, biometricId: '', code: found?.code || line.empId, name: found?.name || line.name, designation, department, inExcel: true,
      days: register.dates.map(date => dayRow(date, {status: siteDays.has(date) ? 'A' : 'DO', punches: [], calc: ['No punch of this person in these dates']}, line, number, null, false))});
  }
  people.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return people;
}
/** "CMPL123" names an Employee ID for certain; a bare "123" at an NCL site may be the A-Form No. */
const employeeNumberCode = id => /^(CMPL|CMLL)/i.test(String(id).trim());

/** The manual Excel as the browser sends it, checked again. One line per Employee ID: the first is kept, the rest named. */
export function cleanManual(people, from, to) {
  if (!Array.isArray(people) || !people.length) fail('The Excel file has no employee line.');
  if (people.length > MAX_MANUAL_PEOPLE) fail(`Upload up to ${MAX_MANUAL_PEOPLE} employees at a time.`);
  const rows = [], seen = new Set(), duplicates = [];
  for (const p of people) {
    const empId = clean(p?.id, 40).toUpperCase();
    if (!empId) continue;
    const same = employeeNumber(empId) || empId;
    if (seen.has(same)) { duplicates.push(empId); continue; }
    seen.add(same);
    for (const [day, value] of Object.entries(p.marks && typeof p.marks === 'object' ? p.marks : {})) {
      const mark = clean(value, 8).toUpperCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= from && day <= to && mark) rows.push({empId, aForm: clean(p.aForm, 40), name: clean(p.name, 120), designation: clean(p.designation, 120), day, mark});
    }
  }
  if (!rows.length) fail(`The Excel file has no attendance between ${dmy(from)} and ${dmy(to)}.`);
  return {rows, duplicates};
}

export const OTP_MINUTES = 15, OTP_TRIES = 5;
/** Machine ID map: lines a request may hold, and the Employee Master statuses that cannot take a map. */
export const MAX_MAP_LINES = 100;
const LEFT_STATUS = /^(?:LEFT|EXITED|TERMINATED|ABSCONDED|INACTIVE|RESIGNED)\b/i;
const otpHash = (id, otp) => createHash('sha256').update('dat-rect:' + id + ':' + otp).digest('hex');
const norm = value => String(value ?? '').trim().toLowerCase();

/** The changes as the browser sends them, checked: one per employee and day, P needs a remark. */
export function cleanChanges(changes, from, to) {
  if (!Array.isArray(changes) || !changes.length) fail('Select at least one change.');
  const out = new Map();
  for (const c of changes) {
    const biometricId = clean(c?.biometricId, 24), date = String(c?.date || ''), target = c?.to, remark = clean(c?.remark, 200);
    if (!biometricId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) fail('A selected change is outside the chosen dates.');
    if (!['P', 'MP'].includes(target)) fail('A day can be changed to P only.');
    if (target === 'P' && remark.length < 3) fail(`Write a remark for ${biometricId} on ${dmy(date)}.`);
    out.set(biometricId + '|' + date, {biometricId, date, to: target, remark: target === 'P' ? remark : ''});
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.biometricId.localeCompare(b.biometricId));
}

/** Each change against the day as it stands: P only for MP/HD/DO/HM/A with a manual P (or a P* again), MP (take back) only for a P*. */
export function checkChanges(people, changes) {
  const byId = new Map(people.filter(p => p.biometricId).map(p => [p.biometricId, p]));
  return changes.map(c => {
    const p = byId.get(c.biometricId), d = p?.days.find(x => x.date === c.date);
    const ok = c.to === 'P' ? d?.kind === 'editable' || d?.kind === 'corrected' : d?.kind === 'corrected';
    if (!ok) fail(`${p ? `${p.code} ${p.name}` : c.biometricId} on ${dmy(c.date)} can no longer be changed to ${c.to}. Select again and request a new OTP.`, 409);
    return {...c, key: p.key, code: p.code, name: p.name, designation: p.designation, locked: d.locked, bio: d.bio};
  });
}

/** The CMLLHRBOT message: one OTP for the whole list. Long lists are split by the caller (Telegram's 4096 characters). */
export function otpMessage({site, from, to, rows, otp, requestedBy, minutes = OTP_MINUTES}) {
  const employees = new Set(rows.map(r => r.code || r.biometricId)).size;
  return ['🔐 OTP FOR BIOMETRIC RECTIFICATION', '', `Site: ${site}`, `Dates: ${dmy(from)} to ${dmy(to)}`, `Requested by: ${requestedBy} (Office HR)`,
    `Changes: ${rows.length} day${rows.length === 1 ? '' : 's'}, ${employees} employee${employees === 1 ? '' : 's'}`, '',
    `OTP: ${otp} (valid ${minutes} min)`, `Tell this OTP to ${requestedBy} only if you approve every change below.`, '',
    ...rows.map((r, i) => `${i + 1}. ${r.code || r.biometricId} ${r.name}\n   ${dmy(r.date)}: ${r.to === 'P' ? `${r.bio || 'MP'} → P (${r.remark})` : `P* → ${r.bio || 'MP'} (correction taken back)`}${r.locked ? ' · locked day' : ''}`)].join('\n');
}

/** The CMLLHRBOT message for opening locked days again. */
export function unlockMessage({site, days, reason, lockedBy = [], otp, requestedBy, minutes = OTP_MINUTES}) {
  const shown = days.length > 31 ? `${dmy(days[0])} to ${dmy(days.at(-1))}` : days.map(dmy).join(', ');
  return ['🔓 OTP TO UNLOCK BIOMETRIC ATTENDANCE', '', `Site: ${site}`, `Locked days: ${days.length} (${shown})`,
    ...(lockedBy.length ? [`Locked by: ${lockedBy.join(', ')}`] : []), `Requested by: ${requestedBy} (Office HR)`, `Reason: ${reason}`, '',
    `OTP: ${otp} (valid ${minutes} min)`, `Tell this OTP to ${requestedBy} only if these days may be opened again. Once open, the manual attendance can be uploaded again and the days locked again.`].join('\n');
}

/** The CMLLHRBOT message for linking a machine user ID to one of its Employee Master lines (owner, 6 Dec 2026). */
export function linkMessage({site, biometricId, lines, chosen, otp, requestedBy, minutes = OTP_MINUTES}) {
  const line = l => `${l.code || '—'} ${l.name || '—'} · ${l.site || '—'}${l.designation ? ` · ${l.designation}` : ''}`;
  return ['🔗 OTP TO LINK A BIOMETRIC ID', '', `Site: ${site}`, `Machine user ID: ${biometricId}`, `Requested by: ${requestedBy}`, '',
    `This ID is on ${lines.length} Employee Master lines:`, ...lines.map((l, i) => `${i + 1}. ${line(l)}${l.registerId === chosen.registerId ? '  ← link to this' : ''}`), '',
    `After the OTP, every punch of ID ${biometricId} on ${site}'s machines counts as ${chosen.code} ${chosen.name}. Locked days do not change.`, '',
    `OTP: ${otp} (valid ${minutes} min)`, `Tell this OTP to ${requestedBy} only if ${chosen.code} ${chosen.name} is the person who punches with this ID.`].join('\n');
}

/** The CMLLHRBOT message for the machine ID map of a site (owner, 16 Dec 2026): every machine ID, the Employee ID it will
    count as, and whom it is read as now, under one OTP. */
export function mapMessage({site, add = [], remove = [], otp, requestedBy, minutes = OTP_MINUTES}) {
  const was = l => l.readAs?.length ? ` (read now as ${l.readAs.map(r => `${r.code} ${r.name}${r.site && r.site !== site ? ' · ' + r.site : ''}`).join(' / ')})` : ' (not in Employee Master now)';
  let n = 0;
  return ['🔁 OTP: OLD ID → NEW ID', '', `Site: ${site}`, `Requested by: ${requestedBy}`, '',
    ...(add.length ? [`Old IDs to merge into the new ID: ${add.length}`, ...add.map(l => `${++n}. ${l.biometricId} → ${l.code} ${l.name}${was(l)}`), ''] : []),
    ...(remove.length ? [`Merges to undo: ${remove.length}`, ...remove.map(l => `${++n}. ${l.biometricId} → ${l.code} ${l.name}: undo, the old ID counts as itself again`), ''] : []),
    `After the OTP, every punch of these old IDs on ${site}'s machines counts for the new ID shown. Other sites are not touched. Locked days do not change.`, '',
    `OTP: ${otp} (valid ${minutes} min)`, `Tell this OTP to ${requestedBy} only if each person above really punches with that old ID.`].join('\n');
}

/** Telegram takes 4096 characters a message: split at line breaks, never inside a change. */
export function splitMessage(text, max = 3900) {
  const parts = []; let cur = '';
  for (const block of String(text).split(/\n(?=\d+\. )/)) {
    if (cur && (cur + '\n' + block).length > max) { parts.push(cur); cur = block; } else cur = cur ? cur + '\n' + block : block;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** deps: findSite, validDay, datRegister, matchIds, usesAForm, tx, audit (dat-import.mjs); loadHrCalendar (attendance-register.mjs);
    otpRoute(db, site) → {officeHr, directors} of the site (Approval Master › Rectification OTP, dat-otp-routes.mjs);
    without it officeHr(db, siteName) and directors [{name,username}]; notify(db, key, usernames, message) → CMLLHRBOT. */
export function createRectification(pool, {findSite, validDay, datRegister, matchIds, usesAForm, tx, audit, loadHrCalendar, today, maxDays,
  idCandidates = async () => ({key: '', lines: []}),
  officeHr = async () => [], directors = [], otpRoute = null, notify = async () => {}, canManage = () => false}) {
  const routeOf = otpRoute || (async (db, site) => ({officeHr: await officeHr(db, site.name), directors}));
  const range = (from, to) => {
    if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid date range.');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > maxDays) fail(`Choose up to ${maxDays} days.`);
  };
  const holdSite = (db, site) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr_dat_rectification:' + site.id]);
  const readManual = async (db, site, from, to) => (await db.query(`SELECT emp_id,a_form,name,designation,to_char(day,'YYYY-MM-DD') AS day,mark,file_name,uploaded_by,uploaded_at
    FROM hr_dat_manual WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY emp_id,day`, [site.id, from, to])).rows;
  /* Each correction with the Directors' OTP request that made it (owner, 15 Dec 2026: who approved, the date and time and
     the time taken, in the download): who asked, when, the Directors the OTP went to, who entered it and when. HR Pulse does
     not record which Director gave the OTP. A correction made before the OTP has no request. */
  const readEdits = async (db, site, from, to) => {
    const rows = (await db.query(`SELECT biometric_id,to_char(day,'YYYY-MM-DD') AS day,remark,edited_by,edited_at
      FROM hr_dat_corrections WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date`, [site.id, from, to])).rows;
    if (!rows.length) return [];
    const asked = new Map();
    for (const r of (await db.query(`SELECT changes,directors,requested_by,requested_name,requested_at,approved_by,approved_at FROM hr_dat_edit_requests
      WHERE site_id=$1 AND status='APPROVED' AND coalesce(action,'CHANGES')='CHANGES' AND from_day<=$3::date AND to_day>=$2::date ORDER BY approved_at`, [site.id, from, to])).rows)
      for (const c of Array.isArray(r.changes) ? r.changes : []) if (c?.to === 'P' && c.biometricId && c.date)
        asked.set(c.biometricId + '|' + c.date, {requestedBy: r.requested_name || r.requested_by || '', requestedAt: stamp(r.requested_at),
          directors: Array.isArray(r.directors) ? r.directors.map(String) : [], approvedBy: r.approved_by || '', approvedAt: stamp(r.approved_at)});
    return rows.map(r => ({biometricId: r.biometric_id, day: r.day, remark: r.remark, by: r.edited_by, at: stamp(r.edited_at),
      request: asked.get(r.biometric_id + '|' + r.day) || null}));
  };
  const readLocks = async (db, site, from, to) => (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,locked_by,locked_at
    FROM hr_dat_locks WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.id, from, to])).rows.map(r => ({day: r.day, by: r.locked_by, at: r.locked_at}));
  const manualRows = rows => rows.map(r => ({empId: r.emp_id, aForm: r.a_form, name: r.name, designation: r.designation, day: r.day, mark: r.mark}));
  async function checkManualSite(db, selected, rows) {
    const ids = [...new Set(rows.map(row => employeeNumber(row.empId)).filter(Boolean))];
    if (!ids.length) return;
    const counts = (await db.query(`WITH uploaded(number) AS (SELECT DISTINCT unnest($1::text[])), matches AS (
      SELECT uploaded.number,e.site_id,e.site_name FROM uploaded JOIN hr_employee_master_register e
       ON hr_employee_number(e.data->>'employeeId')=uploaded.number
    ) SELECT site_id,max(site_name) AS site_name,count(DISTINCT number)::int AS matches
      FROM matches GROUP BY site_id`, [ids])).rows;
    const wrong = manualSiteMismatch(selected.id, counts);
    if (wrong) fail(`Wrong site selected. This file belongs to ${wrong.name}, but ${selected.name} is selected.`, 409);
  }

  /** What does not change with an upload or an edit: the punches, Employee Master and the HR calendar. */
  async function readSources(site, from, to, manual) {
    return rectificationRead(pool, async db => {
      const register = await datRegister(db, site, from, to);
      const punched = new Set(register.people.map(p => employeeNumber(p.code)).filter(Boolean));
      // manual is as read from hr_dat_manual (emp_id). Owner, 3 Dec 2026: reading m.empId here left every Excel line with no
      // punch out of the HR calendar, so CMLL19648's approved OD of Nov-26 showed A in Rectification and the Final Report.
      const others = [...new Set(manualRows(manual).map(m => employeeNumber(m.empId)).filter(n => n && !punched.has(n)))];
      // By Employee ID at every site ({name:''} is never an A-Form site).
      const found = await matchIds(db, {id: site.id, name: ''}, others, {maps: false});   // Employee IDs of the Excel, not machine IDs: no machine ID map
      const master = new Map([...found].filter(([, m]) => m.matches === 1).map(([n, m]) => [n, {code: m.employeeCode, name: m.name, designation: m.designation, department: m.department}]));
      const staff = register.people.filter(p => !isDriverOrOperator(p.designation, p.department)).map(p => p.code);
      // The site being read decides between two records of one number (attendance-register.mjs calendarRegister).
      const marks = await loadHrCalendar(db, [...staff, ...others], from, to, today(), {siteId: site.id});
      const calendar = new Map(marks.rows.map(r => [employeeNumber(r.code), new Map(r.days.filter(d => d.calendar).map(d => [d.date, d.calendar]))]));
      return {register, master, calendar, aForm: usesAForm(site.name)};
    });
  }
  const validationOf = async (db, site, from, to, manual, people) => {
    const conflicts = await rectificationRead(db, read => punchLinkConflicts(read, site, from, to, manual, people));
    return {conflicts, safeToLock: conflicts.length === 0};
  };
  const build = (sources, manual, edits, locks) => buildRectification({...sources, manual: manualRows(manual), edits, locked: new Set(locks.map(l => l.day))});

  /** Who may ask for the Directors' OTP of this site, and the open request of the site. */
  async function approvalOf(db, site, profile) {
    const route = await routeOf(db, site), office = [...new Set(route.officeHr.map(norm).filter(Boolean))];
    const openOf = async action => (await db.query(`SELECT id,from_day,to_day,changes,directors,requested_by,requested_name,expires_at FROM hr_dat_edit_requests
      WHERE site_id=$1 AND status='PENDING' AND action=$2 AND expires_at>now() ORDER BY requested_at DESC LIMIT 1`, [site.id, action])).rows[0];
    const open = await openOf('CHANGES'), unlock = await openOf('UNLOCK');
    return {canRequest: office.includes(norm(profile.actor)), officeHr: office, directors: route.directors.map(d => ({name: d.name, username: d.username})),
      pending: open ? {id: open.id, from: dayText(open.from_day), to: dayText(open.to_day), count: open.changes.length, employees: new Set(open.changes.map(c => c.code || c.biometricId)).size,
        changes: open.changes, directors: open.directors, requestedBy: open.requested_name || open.requested_by, expires: new Date(open.expires_at).toISOString()} : null,
      unlockPending: unlock ? {id: unlock.id, from: dayText(unlock.from_day), to: dayText(unlock.to_day), days: unlock.changes.days || [], reason: unlock.changes.reason || '',
        directors: unlock.directors, requestedBy: unlock.requested_name || unlock.requested_by, expires: new Date(unlock.expires_at).toISOString()} : null};
  }
  /** The checks every OTP entry shares: not used, not replaced, not expired, not too many tries; a wrong OTP counts a try. */
  async function checkOtp(db, req, id, otp, action) {
    if (!req || req.action !== action) fail('Request the OTP first.', 404);
    if (req.status === 'APPROVED') fail(action === 'UNLOCK' ? 'These days were already unlocked with this OTP.' : action === 'LINK' ? 'This ID was already linked with this OTP.' : action === 'MAP' ? 'These old IDs were already merged with this OTP.' : 'These changes were already made with this OTP.', 409);
    if (req.status === 'CANCELLED') fail('This request was cancelled. Request a new OTP.', 409);
    if (req.status === 'REPLACED') fail('A newer OTP was requested for this site. Use the newest OTP.', 409);
    if (new Date(req.expires_at) < new Date()) fail('OTP expired. Request a new OTP.', 410);
    if (req.attempts >= OTP_TRIES) fail('Too many wrong attempts. Request a new OTP.', 429);
    if (otp.length !== 6 || otpHash(id, otp) !== req.otp_hash) {
      const left = OTP_TRIES - req.attempts - 1;
      await db.query('UPDATE hr_dat_edit_requests SET attempts=attempts+1 WHERE id=$1', [id]);
      return left;
    }
    return null;
  }
  const dayText = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  async function officeHrOnly(db, site, profile) {
    const route = await routeOf(db, site), office = route.officeHr.map(norm);
    if (!office.length) fail(`Set the Office HR for ${site.name} in Approval Master › Rectification OTP first.`, 409);
    if (!office.includes(norm(profile.actor))) fail(`Only the Office HR of ${site.name} can request the Directors' OTP and enter it.`, 403);
    return route;
  }

  // Link to employee (owner, 6 Dec 2026): a machine user ID on more than one Employee Master line is linked to one of them
  // for this site with a Director's OTP. The site's Office HR or an HR administrator asks; the Directors of the site's
  // Rectification OTP route get it. The punches then count for that line by the same DAT rules: no status is typed.
  const machineId = value => { const id = clean(value, 24); if (!/^[A-Za-z0-9_.-]{1,24}$/.test(id)) fail('Choose a machine user ID.'); return id; };
  async function linkRoute(db, site, profile) {
    const route = await routeOf(db, site), office = route.officeHr.map(norm);
    if (!office.includes(norm(profile.actor)) && !canManage(profile)) fail(`Only the Office HR of ${site.name} or an HR administrator can link a biometric ID.`, 403);
    return route;
  }
  async function linkLines(db, site, biometricId) {
    const found = await idCandidates(db, site, biometricId);
    if (found.lines.length < 2) fail(found.lines.length ? `ID ${biometricId} is on one Employee Master line already: it needs no link.` : `ID ${biometricId} is not in Employee Master. Add the employee first.`, 409);
    return found;
  }
  const readLink = async (db, site, key) => (await db.query(`SELECT biometric_id,register_id,employee_code,name,linked_by,linked_at FROM hr_dat_id_links
    WHERE site_id=$1 AND match_key=$2`, [site.id, key])).rows[0];
  const openLink = async (db, site, key) => (await db.query(`SELECT id,changes,directors,requested_by,requested_name,expires_at FROM hr_dat_edit_requests
    WHERE site_id=$1 AND status='PENDING' AND action='LINK' AND changes->>'key'=$2 AND expires_at>now() ORDER BY requested_at DESC LIMIT 1`, [site.id, key])).rows[0];

  // Machine ID map (owner, 16 Dec 2026, Majri OB): a machine user ID that is not the person's Employee ID (an A-Form No.
  // enrolled at a WCL site, the old ID of a rejoiner) counts, on this site's machines only, as the Employee Master line of
  // the new Employee ID at this site. HR uploads the list (machine ID, new Employee ID); one Directors' OTP saves it all.
  // Asked by the site's Office HR or an HR administrator, as a link. Removing a map needs the OTP too.
  const readMaps = async (db, site) => (await db.query(`SELECT m.match_key,m.biometric_id,m.register_id,m.employee_code,m.name,m.mapped_by,m.mapped_at,
      (e.id IS NOT NULL OR j.employee_id IS NOT NULL) AS live FROM hr_dat_id_maps m LEFT JOIN hr_employee_master_register e ON e.id=m.register_id AND e.site_id=m.site_id
      LEFT JOIN (${joinedDatPeople('', '$1::uuid::text')}) j ON e.id IS NULL AND j.employee_id=m.register_id
    WHERE m.site_id=$1::uuid ORDER BY m.biometric_id`, [site.id])).rows.map(r => ({key: r.match_key, biometricId: r.biometric_id, registerId: String(r.register_id),
    code: r.employee_code, name: r.name, by: r.mapped_by, at: r.mapped_at, live: r.live !== false}));
  const openMap = async (db, site) => (await db.query(`SELECT id,changes,directors,requested_by,requested_name,expires_at FROM hr_dat_edit_requests
    WHERE site_id=$1 AND status='PENDING' AND action='MAP' AND expires_at>now() ORDER BY requested_at DESC LIMIT 1`, [site.id])).rows[0];
  /** Every line checked as the OTP will save it: the new Employee ID on one line at this site, not left, each machine ID once. */
  async function mapCheck(db, site, lines) {
    if (!Array.isArray(lines) || !lines.length) fail('Add at least one line: the old ID and the new ID.');
    if (lines.length > MAX_MAP_LINES) fail(`Send up to ${MAX_MAP_LINES} lines at a time.`);
    const numbers = [...new Set(lines.map(l => employeeNumber(l?.employeeId)).filter(Boolean))];
    // The new Employee ID: an Employee Master line of this site, or a joined employee of this site that no line holds.
    const targets = numbers.length ? (await db.query(`SELECT employee_id AS id,number,code,name,designation,status FROM (${datSitePeople('$1::uuid', '$2::text[]')}) p`,
      [site.id, numbers])).rows : [];
    // A new ID that is not at this site: say where it is, in words a site HR acts on (a joining form still waiting, another site).
    const missing = numbers.filter(n => !targets.some(t => t.number === n)), elsewhere = new Map();
    if (missing.length) for (const r of (await db.query(`SELECT number,what,status,site FROM (
        SELECT hr_employee_number(e.data->>'employeeId') AS number,'line' AS what,coalesce(e.data->>'status','') AS status,coalesce(s.name,'') AS site,1 AS rank
        FROM hr_employee_master_register e LEFT JOIN hr_records s ON s.kind='sites' AND s.id=e.site_id WHERE hr_employee_number(e.data->>'employeeId')=ANY($1::text[])
        UNION ALL SELECT hr_employee_number(j.code),'form',j.status,coalesce(s.name,''),CASE WHEN j.status IN ('ACTIVE','APPROVED','INACTIVE') THEN 2 ELSE 3 END
        FROM hr_records j LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=j.data->>'siteId' WHERE j.kind='employees' AND hr_employee_number(j.code)=ANY($1::text[])) x
      ORDER BY rank`, [missing])).rows) if (!elsewhere.has(r.number)) elsewhere.set(r.number, r);
    const notHere = (id, number) => {
      const r = elsewhere.get(number);
      if (!r) return `${id} is not in Employee Master at ${site.name}. Check the new ID.`;
      if (r.what === 'line' || ['ACTIVE', 'APPROVED', 'INACTIVE'].includes(r.status)) return `${id} is at ${r.site || 'another site'}, not at ${site.name}.`;
      if (r.status === 'DRAFT') return `${id} is only a draft joining form. Submit it and get it approved first.`;
      if (/REJECT|CANCEL/.test(r.status)) return `${id}'s joining form was ${r.status.toLowerCase()}.`;
      return `${id} has a joining form waiting for the Directors' approval. Merge it once it is approved.`;
    };
    const maps = new Map((await readMaps(db, site)).map(m => [m.key, m])), seen = new Map(), out = [];
    for (const [i, line] of lines.entries()) {
      const biometricId = clean(line?.biometricId, 24), employeeId = clean(line?.employeeId, 24), row = Number(line?.row) || i + 1;
      const item = {row, biometricId, employeeId, key: '', registerId: '', code: '', name: '', designation: '', status: '', readAs: [], current: null, state: 'error', problem: ''};
      out.push(item);
      if (!/^[A-Za-z0-9_.-]{1,24}$/.test(biometricId)) { item.problem = 'The old ID is blank or not an ID.'; continue; }
      const found = await idCandidates(db, site, biometricId);
      item.key = found.key; item.readAs = found.lines.map(l => ({code: l.code, name: l.name, site: l.site, status: l.status}));
      const number = employeeNumber(employeeId);
      if (!number) { item.problem = 'The new ID is blank or not a number.'; continue; }
      const mine = targets.filter(t => t.number === number);
      if (!mine.length) { item.problem = notHere(employeeId, number); continue; }
      if (mine.length > 1) { item.problem = `${employeeId} is on ${mine.length} Employee Master lines at ${site.name}. Remove the extra line first.`; continue; }
      const t = mine[0];
      Object.assign(item, {registerId: String(t.id), code: t.code || employeeId, name: t.name || '', designation: t.designation, status: t.status});
      if (LEFT_STATUS.test(t.status)) { item.problem = `${item.code} ${item.name} is ${t.status} in Employee Master.`; continue; }
      if ((!usesAForm(site.name) && found.key === number) || (found.lines.length === 1 && found.lines[0].registerId === item.registerId)) { item.problem = `${biometricId} already counts as ${item.code}: nothing to do.`; continue; }
      const twice = seen.get(found.key);
      if (twice && twice.registerId !== item.registerId) { item.problem = `Old ID ${biometricId} is in the list twice, for ${twice.code} and ${item.code}.`; twice.state = 'error'; twice.problem ||= item.problem; continue; }
      if (twice) { item.state = 'twice'; item.problem = `Same as line ${twice.row}.`; continue; }
      seen.set(found.key, item);
      const now = maps.get(found.key);
      item.current = now ? {code: now.code, name: now.name, registerId: now.registerId} : null;
      item.state = !now ? 'new' : now.registerId === item.registerId && now.live ? 'same' : 'change';
      item.problem = '';
    }
    return out;
  }
  const mapApproval = async (db, site, profile) => {
    const route = await routeOf(db, site), office = [...new Set(route.officeHr.map(norm).filter(Boolean))], open = await openMap(db, site);
    return {canRequest: office.includes(norm(profile.actor)) || canManage(profile), officeHr: office, directors: route.directors.map(d => ({name: d.name, username: d.username})),
      pending: open ? {id: open.id, add: open.changes.add || [], remove: open.changes.remove || [], directors: open.directors,
        requestedBy: open.requested_name || open.requested_by, expires: new Date(open.expires_at).toISOString()} : null};
  };
  /** What an OTP would save: the lines that add or change a map, and the maps ticked for removal. */
  async function mapPlan(db, site, input) {
    const asked = Array.isArray(input?.lines) ? input.lines : [], removeKeys = [...new Set((Array.isArray(input?.remove) ? input.remove : []).map(k => clean(k, 24)).filter(Boolean))];
    const checked = asked.length ? await mapCheck(db, site, asked) : [];
    const bad = checked.filter(l => l.state === 'error');
    if (bad.length) fail(`Fix these lines first: ${bad.slice(0, 5).map(l => `line ${l.row} (${l.biometricId || 'no ID'}): ${l.problem}`).join('; ')}${bad.length > 5 ? ' …' : ''}`, 409);
    const add = checked.filter(l => l.state === 'new' || l.state === 'change').map(l => ({biometricId: l.biometricId, key: l.key, registerId: l.registerId, code: l.code, name: l.name,
      readAs: l.readAs, before: l.current}));
    const maps = new Map((await readMaps(db, site)).map(m => [m.key, m]));
    const remove = removeKeys.map(k => maps.get(k)).filter(Boolean).filter(m => !add.some(a => a.key === m.key)).map(m => ({key: m.key, biometricId: m.biometricId, code: m.code, name: m.name}));
    if (!add.length && !remove.length) fail('Nothing to save: every line is mapped already as asked.', 409);
    return {add, remove};
  }

  return async function rectification(profile, route, method, input, params) {
    if (route === 'dat/rectification/maps' && method === 'GET') {
      const site = await findSite(pool, params.get('site'));
      return {site: site.name, maps: await readMaps(pool, site), approval: await mapApproval(pool, site, profile)};
    }
    if (route === 'dat/rectification/map/check' && method === 'POST') {
      const site = await findSite(pool, input?.site);
      return {site: site.name, lines: await mapCheck(pool, site, input?.lines), maps: await readMaps(pool, site), approval: await mapApproval(pool, site, profile)};
    }
    if (route === 'dat/rectification/map/otp' && method === 'POST') {
      const site = await findSite(pool, input?.site), route = await linkRoute(pool, site, profile);
      const chosen = [...new Set((Array.isArray(input?.directors) ? input.directors : []).map(norm))];
      const picked = route.directors.filter(d => chosen.includes(norm(d.username)));
      if (!picked.length) fail('Choose at least one Director.');
      const plan = await mapPlan(pool, site, input);
      await askedJustNow(pool, site, 'MAP', profile.actor);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), requestedBy = clean(profile.name, 80) || profile.actor;
      const expires = new Date(Date.now() + OTP_MINUTES * 60_000), day = today();
      await tx(async db => {
        await holdSite(db, site);
        await askedJustNow(db, site, 'MAP', profile.actor);
        // One open map request per site: a new one replaces it, whose OTP stops working.
        await db.query(`UPDATE hr_dat_edit_requests SET status='REPLACED' WHERE site_id=$1 AND status='PENDING' AND action='MAP'`, [site.id]);
        await db.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,directors,otp_hash,expires_at,requested_by,requested_name,action)
          VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11)`, [id, site.id, day, day, JSON.stringify(plan), JSON.stringify(picked.map(d => d.name)), otpHash(id, otp), expires.toISOString(), profile.actor, requestedBy, 'MAP']);
        const parts = splitMessage(mapMessage({site: site.name, ...plan, otp, requestedBy}));
        for (const [i, part] of parts.entries())
          await notify(db, `dat-map-otp:${id}:${i}`, picked.map(d => d.username), parts.length > 1 ? `${part}\n\n(part ${i + 1} of ${parts.length})` : part);
        await audit(db, profile.actor, 'DAT_ID_MAP_OTP_REQUEST', {site: site.name, id, directors: picked.map(d => d.name),
          add: plan.add.map(a => ({biometricId: a.biometricId, code: a.code, name: a.name, readAs: a.readAs.map(r => r.code + ' ' + r.site)})), remove: plan.remove});
      });
      return {id, expires: expires.toISOString(), sentTo: picked.map(d => d.name), add: plan.add, remove: plan.remove};
    }
    if (route === 'dat/rectification/map/verify' && method === 'POST') {
      const id = String(input?.id || ''), otp = String(input?.otp || '').replace(/\D/g, '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const site = await findSite(pool, input?.site);
      await linkRoute(pool, site, profile);
      const out = await tx(async db => {
        await holdSite(db, site);
        const req = (await db.query(`SELECT * FROM hr_dat_edit_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
        const wrong = await checkOtp(db, req && req.site_id === site.id ? req : null, id, otp, 'MAP');
        if (wrong !== null) return {wrong};
        const asked = req.changes || {}, add = Array.isArray(asked.add) ? asked.add : [], remove = Array.isArray(asked.remove) ? asked.remove : [];
        // Each line again, as it stands now: the OTP saves exactly what the Directors were told, or nothing.
        if (add.length) {
          const now = await mapCheck(db, site, add.map(a => ({biometricId: a.biometricId, employeeId: a.code})));
          const moved = now.find((l, i) => l.state === 'error' || l.registerId !== add[i].registerId || l.key !== add[i].key);
          if (moved) fail(`Old ID ${moved.biometricId} → ${moved.employeeId} changed after the OTP was requested${moved.problem ? ` (${moved.problem})` : ''}. Request a new OTP.`, 409);
        }
        const before = await readMaps(db, site);
        for (const a of add)
          await db.query(`INSERT INTO hr_dat_id_maps(site_id,match_key,biometric_id,register_id,employee_code,name,request_id,mapped_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
            ON CONFLICT(site_id,match_key) DO UPDATE SET biometric_id=EXCLUDED.biometric_id,register_id=EXCLUDED.register_id,employee_code=EXCLUDED.employee_code,
             name=EXCLUDED.name,request_id=EXCLUDED.request_id,mapped_by=EXCLUDED.mapped_by,mapped_at=now()`,
            [site.id, a.key, a.biometricId, a.registerId, a.code, a.name, id, `${profile.actor} (Directors' OTP)`]);
        if (remove.length) await db.query('DELETE FROM hr_dat_id_maps WHERE site_id=$1 AND match_key=ANY($2::text[])', [site.id, remove.map(r => r.key)]);
        await db.query(`UPDATE hr_dat_edit_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [id, profile.actor]);
        await audit(db, profile.actor, 'DAT_ID_MAPPED', {site: site.name, id, directors: req.directors,
          add: add.map(a => ({biometricId: a.biometricId, code: a.code, name: a.name, before: a.before})), remove,
          before: before.filter(b => add.some(a => a.key === b.key) || remove.some(r => r.key === b.key))});
        return {added: add.length, removed: remove.length, add: add.map(a => ({biometricId: a.biometricId, code: a.code, name: a.name})), remove};
      });
      if (out.wrong !== undefined) fail(`Wrong OTP (${out.wrong} attempt${out.wrong === 1 ? '' : 's'} left).`, 400);
      return out;
    }
    if (route === 'dat/rectification/link' && method === 'GET') {
      const site = await findSite(pool, params.get('site')), biometricId = machineId(params.get('id'));
      const found = await idCandidates(pool, site, biometricId), route = await routeOf(pool, site), office = [...new Set(route.officeHr.map(norm).filter(Boolean))];
      const link = found.key ? await readLink(pool, site, found.key) : null, open = found.key ? await openLink(pool, site, found.key) : null;
      return {site: site.name, biometricId, key: found.key, lines: found.lines,
        link: link ? {registerId: String(link.register_id), code: link.employee_code, name: link.name, by: link.linked_by, at: link.linked_at} : null,
        approval: {canRequest: office.includes(norm(profile.actor)) || canManage(profile), officeHr: office, directors: route.directors.map(d => ({name: d.name, username: d.username})),
          pending: open ? {id: open.id, registerId: open.changes.registerId, code: open.changes.code, name: open.changes.name, directors: open.directors,
            requestedBy: open.requested_name || open.requested_by, expires: new Date(open.expires_at).toISOString()} : null}};
    }
    if (route === 'dat/rectification/link/otp' && method === 'POST') {
      const site = await findSite(pool, input?.site), biometricId = machineId(input?.biometricId), registerId = String(input?.registerId || '');
      const route = await linkRoute(pool, site, profile);
      const chosen = [...new Set((Array.isArray(input?.directors) ? input.directors : []).map(norm))];
      const picked = route.directors.filter(d => chosen.includes(norm(d.username)));
      if (!picked.length) fail('Choose at least one Director.');
      const found = await linkLines(pool, site, biometricId), line = found.lines.find(l => l.registerId === registerId);
      if (!line) fail('Choose the Employee Master line this ID belongs to.');
      await askedJustNow(pool, site, 'LINK', profile.actor);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), requestedBy = clean(profile.name, 80) || profile.actor;
      const expires = new Date(Date.now() + OTP_MINUTES * 60_000), day = today();
      const changes = {biometricId, key: found.key, registerId, code: line.code, name: line.name, employeeSite: line.site, candidates: found.lines.length};
      await tx(async db => {
        await holdSite(db, site);
        await askedJustNow(db, site, 'LINK', profile.actor);   /* again under the site's lock: two presses at the same moment (audit finding 15) */
        // One open link request per ID and site: a new one replaces it, whose OTP stops working. Other IDs are not touched.
        await db.query(`UPDATE hr_dat_edit_requests SET status='REPLACED' WHERE site_id=$1 AND status='PENDING' AND action='LINK' AND changes->>'key'=$2`, [site.id, found.key]);
        await db.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,directors,otp_hash,expires_at,requested_by,requested_name,action)
          VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11)`, [id, site.id, day, day, JSON.stringify(changes), JSON.stringify(picked.map(d => d.name)), otpHash(id, otp), expires.toISOString(), profile.actor, requestedBy, 'LINK']);
        await notify(db, `dat-link-otp:${id}`, picked.map(d => d.username), linkMessage({site: site.name, biometricId, lines: found.lines, chosen: line, otp, requestedBy}));
        await audit(db, profile.actor, 'DAT_ID_LINK_OTP_REQUEST', {site: site.name, id, biometricId, code: line.code, name: line.name, employeeSite: line.site,
          lines: found.lines.map(l => l.code + ' ' + l.site), directors: picked.map(d => d.name)});
      });
      return {id, expires: expires.toISOString(), sentTo: picked.map(d => d.name), code: line.code, name: line.name};
    }
    if (route === 'dat/rectification/link/verify' && method === 'POST') {
      const id = String(input?.id || ''), otp = String(input?.otp || '').replace(/\D/g, '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const site = await findSite(pool, input?.site);
      await linkRoute(pool, site, profile);
      const out = await tx(async db => {
        await holdSite(db, site);
        const req = (await db.query(`SELECT * FROM hr_dat_edit_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
        const wrong = await checkOtp(db, req && req.site_id === site.id ? req : null, id, otp, 'LINK');
        if (wrong !== null) return {wrong};
        const asked = req.changes, found = await linkLines(db, site, asked.biometricId), line = found.lines.find(l => l.registerId === asked.registerId);
        if (!line || found.key !== asked.key) fail(`The Employee Master line of ${asked.code} ${asked.name} changed after the OTP was requested. Request a new OTP.`, 409);
        const before = await readLink(db, site, found.key);
        await db.query(`INSERT INTO hr_dat_id_links(site_id,match_key,biometric_id,register_id,employee_code,name,request_id,linked_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT(site_id,match_key) DO UPDATE SET biometric_id=EXCLUDED.biometric_id,register_id=EXCLUDED.register_id,employee_code=EXCLUDED.employee_code,
           name=EXCLUDED.name,request_id=EXCLUDED.request_id,linked_by=EXCLUDED.linked_by,linked_at=now()`,
          [site.id, found.key, asked.biometricId, line.registerId, line.code, line.name, id, `${profile.actor} (Directors' OTP)`]);
        await db.query(`UPDATE hr_dat_edit_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [id, profile.actor]);
        await audit(db, profile.actor, 'DAT_ID_LINKED', {site: site.name, id, biometricId: asked.biometricId, code: line.code, name: line.name, employeeSite: line.site,
          directors: req.directors, before: before ? {code: before.employee_code, name: before.name} : null});
        return {biometricId: asked.biometricId, code: line.code, name: line.name};
      });
      if (out.wrong !== undefined) fail(`Wrong OTP (${out.wrong} attempt${out.wrong === 1 ? '' : 's'} left).`, 400);
      return out;
    }
    if (route === 'dat/rectification' && method === 'GET') {
      const from = params.get('from'), to = params.get('to'); range(from, to);
      const site = await findSite(pool, params.get('site'));
      const [manual, edits, locks] = [await readManual(pool, site, from, to), await readEdits(pool, site, from, to), await readLocks(pool, site, from, to)];
      const last = manual.reduce((a, b) => !a || new Date(b.uploaded_at) > new Date(a.uploaded_at) ? b : a, null);
      const dates = datesOf(from, to), filled = new Set(manual.map(m => m.day));
      const sources = last ? await readSources(site, from, to, manual) : null;
      const people = sources ? build(sources, manual, edits, locks) : [];
      return {site: site.name, from, to, dates, locks, manualMissing: dates.filter(d => !filled.has(d)),
        manual: last ? {fileName: last.file_name, uploadedBy: last.uploaded_by, uploadedAt: last.uploaded_at} : null,
        people, validation: sources ? await validationOf(pool, site, from, to, manual, people) : {conflicts: [], safeToLock: true},
        approval: await approvalOf(pool, site, profile)};
    }
    if (route === 'dat/rectification/manual' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      const fileName = clean(input?.fileName, 200) || 'manual attendance.xlsx', {rows, duplicates} = cleanManual(input?.people, from, to);
      return tx(async db => {
        const site = await findSite(db, input?.site); await holdSite(db, site);
        const locks = await readLocks(db, site, from, to);
        if (locks.length) fail(`Attendance of ${dmy(locks[0].day)}${locks.length > 1 ? ` and ${locks.length - 1} more day${locks.length > 2 ? 's' : ''}` : ''} is locked. Choose dates that are not locked.`, 409);
        await checkManualSite(db, site, rows);
        await db.query('DELETE FROM hr_dat_manual WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date', [site.id, from, to]);
        await db.query(`INSERT INTO hr_dat_manual(site_id,emp_id,a_form,name,designation,day,mark,file_name,uploaded_by)
          SELECT $1,x.e,x.f,x.n,x.g,x.d::date,x.m,$8,$9 FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[]) AS x(e,f,n,g,d,m)`,
          [site.id, rows.map(r => r.empId), rows.map(r => r.aForm), rows.map(r => r.name), rows.map(r => r.designation), rows.map(r => r.day), rows.map(r => r.mark), fileName, profile.actor]);
        const employees = new Set(rows.map(r => r.empId)).size;
        await audit(db, profile.actor, 'UPLOAD_MANUAL_ATTENDANCE', {site: site.name, from, to, fileName, employees, days: rows.length});
        return {employees, days: rows.length, duplicates};
      });
    }
    if (route === 'dat/rectification/manual/delete' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      return tx(async db => {
        const site = await findSite(db, input?.site); await holdSite(db, site);
        const locks = await readLocks(db, site, from, to);
        if (locks.length) fail(`Attendance of ${dmy(locks[0].day)}${locks.length > 1 ? ` and ${locks.length - 1} more day${locks.length > 2 ? 's' : ''}` : ''} is locked. Unlock those dates before deleting the manual attendance file.`, 409);
        const removed = (await db.query(`DELETE FROM hr_dat_manual WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date
          RETURNING emp_id,to_char(day,'YYYY-MM-DD') AS day,file_name`, [site.id, from, to])).rows;
        if (!removed.length) fail('No uploaded manual attendance was found for these dates.', 404);
        const employees = new Set(removed.map(row => employeeNumber(row.emp_id) || row.emp_id)).size;
        const days = new Set(removed.map(row => row.day)).size;
        const files = [...new Set(removed.map(row => row.file_name).filter(Boolean))];
        await audit(db, profile.actor, 'DELETE_MANUAL_ATTENDANCE', {site: site.name, from, to, files, employees, days, rows: removed.length});
        return {deleted: removed.length, employees, days, files};
      });
    }
    if (route === 'dat/rectification/edit' && method === 'POST')
      fail("Edit is locked. The Office HR of the site selects the changes and requests the Directors' OTP.", 403);
    if (route === 'dat/rectification/otp' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      const changes = cleanChanges(input?.changes, from, to);
      const chosen = [...new Set((Array.isArray(input?.directors) ? input.directors : []).map(norm))];
      const site = await findSite(pool, input?.site);
      const route = await officeHrOnly(pool, site, profile);
      // Only the Directors set for this site in Approval Master › Rectification OTP.
      const picked = route.directors.filter(d => chosen.includes(norm(d.username)));
      if (!picked.length) fail('Choose at least one Director.');
      const manual = await readManual(pool, site, from, to);
      const sources = await readSources(site, from, to, manual);
      const rows = checkChanges(build(sources, manual, await readEdits(pool, site, from, to), await readLocks(pool, site, from, to)), changes);
      await askedJustNow(pool, site, 'CHANGES', profile.actor);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), requestedBy = clean(profile.name, 80) || profile.actor;
      const expires = new Date(Date.now() + OTP_MINUTES * 60_000);
      await tx(async db => {
        await holdSite(db, site);
        await askedJustNow(db, site, 'CHANGES', profile.actor);   /* again under the site's lock: two presses at the same moment (audit finding 15) */
        // One open request per site: a new request replaces the earlier one, whose OTP stops working.
        await db.query(`UPDATE hr_dat_edit_requests SET status='REPLACED' WHERE site_id=$1 AND status='PENDING' AND action=$2`, [site.id, 'CHANGES']);
        await db.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,directors,otp_hash,expires_at,requested_by,requested_name,action)
          VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11)`, [id, site.id, from, to, JSON.stringify(rows), JSON.stringify(picked.map(d => d.name)), otpHash(id, otp), expires.toISOString(), profile.actor, requestedBy, 'CHANGES']);
        const parts = splitMessage(otpMessage({site: site.name, from, to, rows, otp, requestedBy}));
        for (const [i, part] of parts.entries())
          await notify(db, `dat-rect-otp:${id}:${i}`, picked.map(d => d.username), parts.length > 1 ? `${part}\n\n(part ${i + 1} of ${parts.length})` : part);
        await audit(db, profile.actor, 'RECTIFICATION_OTP_REQUEST', {site: site.name, from, to, id, directors: picked.map(d => d.name), changes: rows.map(r => ({code: r.code, date: r.date, to: r.to, remark: r.remark}))});
      });
      return {id, expires: expires.toISOString(), count: rows.length, employees: new Set(rows.map(r => r.code || r.biometricId)).size, sentTo: picked.map(d => d.name)};
    }
    if (route === 'dat/rectification/otp/verify' && method === 'POST') {
      const id = String(input?.id || ''), otp = String(input?.otp || '').replace(/\D/g, '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const site = await findSite(pool, input?.site);
      await officeHrOnly(pool, site, profile);
      const asked = (await pool.query(`SELECT from_day,to_day,action FROM hr_dat_edit_requests WHERE id=$1 AND site_id=$2`, [id, site.id])).rows[0];
      if (!asked || (asked.action || 'CHANGES') !== 'CHANGES') fail('Request the OTP first.', 404);
      const from = dayText(asked.from_day), to = dayText(asked.to_day);
      const sources = await readSources(site, from, to, await readManual(pool, site, from, to));
      const out = await tx(async db => {
        await holdSite(db, site);
        const req = (await db.query(`SELECT * FROM hr_dat_edit_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
        const wrong = await checkOtp(db, {...req, action: req?.action || 'CHANGES'}, id, otp, 'CHANGES');
        if (wrong !== null) return {wrong};
        const manual = await readManual(db, site, from, to), locks = await readLocks(db, site, from, to);
        const rows = checkChanges(build(sources, manual, await readEdits(db, site, from, to), locks), req.changes);
        const by = `${profile.actor} (Directors' OTP)`;
        for (const r of rows) {
          if (r.to === 'P') await db.query(`INSERT INTO hr_dat_corrections(site_id,biometric_id,day,remark,edited_by) VALUES($1,$2,$3::date,$4,$5)
            ON CONFLICT(site_id,biometric_id,day) DO UPDATE SET remark=EXCLUDED.remark,edited_by=EXCLUDED.edited_by,edited_at=now()`, [site.id, r.biometricId, r.date, r.remark, by]);
          else await db.query('DELETE FROM hr_dat_corrections WHERE site_id=$1 AND biometric_id=$2 AND day=$3::date', [site.id, r.biometricId, r.date]);
        }
        // A locked day keeps its final status in hr_dat_final: the OTP change is written there too.
        const lockedRows = rows.filter(r => r.locked);
        if (lockedRows.length) {
          const after = build(sources, manual, await readEdits(db, site, from, to), locks);
          for (const r of lockedRows) {
            const d = after.find(p => p.key === r.key)?.days.find(x => x.date === r.date);
            if (d) await db.query('UPDATE hr_dat_final SET status=$4,remark=$5 WHERE site_id=$1 AND day=$2::date AND person_key=$3', [site.id, r.date, r.key, d.final, d.remark]);
          }
        }
        await db.query(`UPDATE hr_dat_edit_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [id, profile.actor]);
        await audit(db, profile.actor, 'RECTIFICATION_OTP_APPLIED', {site: site.name, id, directors: req.directors, changes: rows.map(r => ({code: r.code, date: r.date, to: r.to, remark: r.remark, locked: r.locked}))});
        return {applied: rows.length, locked: lockedRows.length, changes: rows.map(r => ({biometricId: r.biometricId, date: r.date, to: r.to, remark: r.remark}))};
      });
      if (out.wrong !== undefined) fail(`Wrong OTP (${out.wrong} attempt${out.wrong === 1 ? '' : 's'} left).`, 400);
      return out;
    }
    // Unlock (owner, 29 Nov 2026): a locked day opens again only with a Director's OTP, asked by the site's Office HR with a reason.
    if (route === 'dat/rectification/unlock/otp' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      const reason = clean(input?.reason, 200);
      if (reason.length < 3) fail('Write why these days must be unlocked.');
      const chosen = [...new Set((Array.isArray(input?.directors) ? input.directors : []).map(norm))];
      const site = await findSite(pool, input?.site);
      const route = await officeHrOnly(pool, site, profile);
      const picked = route.directors.filter(d => chosen.includes(norm(d.username)));
      if (!picked.length) fail('Choose at least one Director.');
      await askedJustNow(pool, site, 'UNLOCK', profile.actor);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), requestedBy = clean(profile.name, 80) || profile.actor;
      const expires = new Date(Date.now() + OTP_MINUTES * 60_000);
      const days = await tx(async db => {
        await holdSite(db, site);
        await askedJustNow(db, site, 'UNLOCK', profile.actor);   /* again under the site's lock: two presses at the same moment (audit finding 15) */
        const locks = await readLocks(db, site, from, to);
        if (!locks.length) fail('None of these dates is locked.', 409);
        const days = locks.map(l => l.day), lockedBy = [...new Set(locks.map(l => l.by))];
        await db.query(`UPDATE hr_dat_edit_requests SET status='REPLACED' WHERE site_id=$1 AND status='PENDING' AND action=$2`, [site.id, 'UNLOCK']);
        await db.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,directors,otp_hash,expires_at,requested_by,requested_name,action)
          VALUES($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11)`, [id, site.id, from, to, JSON.stringify({days, reason, lockedBy}), JSON.stringify(picked.map(d => d.name)), otpHash(id, otp), expires.toISOString(), profile.actor, requestedBy, 'UNLOCK']);
        await notify(db, `dat-unlock-otp:${id}`, picked.map(d => d.username), unlockMessage({site: site.name, days, reason, lockedBy, otp, requestedBy}));
        await audit(db, profile.actor, 'UNLOCK_OTP_REQUEST', {site: site.name, from, to, id, days, reason, directors: picked.map(d => d.name)});
        return days;
      });
      return {id, expires: expires.toISOString(), days, sentTo: picked.map(d => d.name)};
    }
    if (route === 'dat/rectification/unlock/verify' && method === 'POST') {
      const id = String(input?.id || ''), otp = String(input?.otp || '').replace(/\D/g, '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const site = await findSite(pool, input?.site);
      await officeHrOnly(pool, site, profile);
      const out = await tx(async db => {
        await holdSite(db, site);
        const req = (await db.query(`SELECT * FROM hr_dat_edit_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
        const wrong = await checkOtp(db, req && req.site_id === site.id ? req : null, id, otp, 'UNLOCK');
        if (wrong !== null) return {wrong};
        const asked = req.changes.days || [];
        const gone = (await db.query('DELETE FROM hr_dat_locks WHERE site_id=$1 AND day=ANY($2::date[]) RETURNING to_char(day,\'YYYY-MM-DD\') AS day,locked_by', [site.id, asked])).rows;
        // The kept final status of those days goes too: locking again keeps the days as they then stand.
        const finals = (await db.query('DELETE FROM hr_dat_final WHERE site_id=$1 AND day=ANY($2::date[])', [site.id, asked])).rowCount || 0;
        await db.query(`UPDATE hr_dat_edit_requests SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=now() WHERE id=$1`, [id, profile.actor]);
        const unlocked = gone.map(g => g.day).sort();
        await audit(db, profile.actor, 'UNLOCK_ATTENDANCE', {site: site.name, id, days: unlocked, reason: req.changes.reason, directors: req.directors,
          lockedBy: [...new Set(gone.map(g => g.locked_by))], finalRows: finals});
        return {unlocked};
      });
      if (out.wrong !== undefined) fail(`Wrong OTP (${out.wrong} attempt${out.wrong === 1 ? '' : 's'} left).`, 400);
      return out;
    }
    // Cancel a waiting OTP request (changes, unlock or link): the OTP stops working at once. Office HR of the site, as for asking.
    if (route === 'dat/rectification/cancel' && method === 'POST') {
      const id = String(input?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Request the OTP first.');
      const site = await findSite(pool, input?.site);
      await officeHrOnly(pool, site, profile);
      const gone = (await pool.query(`UPDATE hr_dat_edit_requests SET status='CANCELLED',otp_hash=NULL WHERE id=$1 AND site_id=$2 AND status='PENDING' RETURNING action`, [id, site.id])).rows[0];
      if (!gone) fail('This request is no longer waiting: it was used, replaced or cancelled already.', 409);
      await audit(pool, profile.actor, 'CANCEL_OTP_REQUEST', {site: site.name, id, action: gone.action || 'CHANGES'});
      return {cancelled: true};
    }
    if (route === 'dat/rectification/lock' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      if (to > today()) fail('A day that has not come yet cannot be locked.');
      const site = await findSite(pool, input?.site), before = await readManual(pool, site, from, to);
      const filled = new Set(before.map(m => m.day)), missing = datesOf(from, to).filter(d => !filled.has(d));
      if (missing.length) fail(`Upload the manual attendance of ${missing.map(dmy).slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''} first.`, 409);
      const sources = await readSources(site, from, to, before);
      const preview = build(sources, before, await readEdits(pool, site, from, to), await readLocks(pool, site, from, to));
      const validation = await validationOf(pool, site, from, to, before, preview);
      if (!validation.safeToLock) {
        const sample = validation.conflicts.slice(0, 5).map(c => `${c.employeeId} on ${dmy(c.date)}`).join(', ');
        fail(`Attendance cannot be locked: ${validation.conflicts.length} employee-date record${validation.conflicts.length === 1 ? '' : 's'} ${validation.conflicts.length === 1 ? 'has' : 'have'} raw DAT punches but is calculated Absent (${sample}${validation.conflicts.length > 5 ? ' …' : ''}). Correct the Employee Master or machine/site mapping, then show attendance again.`, 409);
      }
      return tx(async db => {
        await holdSite(db, site);
        const manual = await readManual(db, site, from, to);
        if (JSON.stringify(manual) !== JSON.stringify(before)) fail('The manual attendance was just changed by someone else. Show it again, then lock.', 409);
        const locks = await readLocks(db, site, from, to), had = new Set(locks.map(l => l.day)), days = datesOf(from, to).filter(d => !had.has(d));
        if (!days.length) fail('These dates are already locked.', 409);
        const people = build(sources, manual, await readEdits(db, site, from, to), locks);
        const rows = people.flatMap(p => p.days.filter(d => !had.has(d.date)).map(d => ({p, d})));
        await db.query('INSERT INTO hr_dat_locks(site_id,day,locked_by) SELECT $1,x::date,$3 FROM unnest($2::text[]) AS x', [site.id, days, profile.actor]);
        if (rows.length) await db.query(`INSERT INTO hr_dat_final(site_id,day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark)
          SELECT $1,x.d::date,x.k,x.c,x.n,x.g,x.t,x.s,x.b,x.m,x.i,x.r
          FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[],$10::text[],$11::int[],$12::text[]) AS x(d,k,c,n,g,t,s,b,m,i,r)`,
          [site.id, rows.map(r => r.d.date), rows.map(r => r.p.key), rows.map(r => r.p.code), rows.map(r => r.p.name), rows.map(r => r.p.designation), rows.map(r => r.p.department),
            rows.map(r => r.d.final), rows.map(r => r.d.bio), rows.map(r => r.d.manual), rows.map(r => r.d.minutes), rows.map(r => r.d.remark)]);
        await audit(db, profile.actor, 'LOCK_ATTENDANCE', {site: site.name, from, to, days: days.length, employees: people.length});
        return {locked: days, employees: people.length};
      });
    }
    // Refresh leave / OD / holidays and OUT-only punches on locked days (owner, 3 Dec 2026: CMLL19648's approved OD of Nov-26 was locked as A
    // because Excel-only people were never read from the HR calendar). Only a locked A changes, and only to what the HR
    // calendar now gives for the day (approved leave, OD, VTC, C-off, public holiday, weekly off), or to P when the raw
    // biometric day has only OUT punches and no IN. A locked A, MP or HD that is P by the first In → last Out hard rule
    // (owner, 5 Dec 2026, from 1 Nov 2026) becomes P. A locked PH inside an approved paid leave becomes PL (owner's hard rule,
    // 5 Dec 2026: a public holiday inside PL is PL). Other normal duties, unmatched IN punches, P* corrections and every other
    // locked status stay. The site's Office HR or an HR administrator runs it; no OTP, since it writes what "Lock
    // attendance" itself would have kept under the standing rules.
    if (route === 'dat/final/refresh' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      const site = await findSite(pool, input?.site);
      if (!canManage(profile)) {
        const office = (await routeOf(pool, site)).officeHr.map(norm);
        if (!office.includes(norm(profile.actor))) fail(`Only the Office HR of ${site.name} or an HR administrator can refresh locked days.`, 403);
      }
      const manual = await readManual(pool, site, from, to);
      const sources = await readSources(site, from, to, manual);
      return tx(async db => {
        await holdSite(db, site);
        const locks = await readLocks(db, site, from, to), locked = new Set(locks.map(l => l.day));
        if (!locked.size) fail('No locked day in these dates: the Final Report already shows them as they stand.', 409);
        const kept = new Map((await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,person_key,employee_code,status,remark FROM hr_dat_final
          WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date`, [site.id, from, to])).rows.map(r => [r.person_key + '|' + r.day, r]));
        const people = build(sources, await readManual(db, site, from, to), await readEdits(db, site, from, to), locks);
        const changes = [];
        for (const p of people) for (const d of p.days) {
          const row = kept.get(p.key + '|' + d.date);
          if (!locked.has(d.date) || !row) continue;
          // Manual A wins (owner, 4 Dec 2026): a locked P made by the OUT-only rule goes back to A when the manual sheet
          // says A (approved leave / OD of the day still shows). Rows are known by the remark that rule wrote: this refresh
          // or the one-time startup backfills in attendance-schema.sql. Those backfills read raw punches by calendar date,
          // so an OUT that closes the night duty of the day before also got P there (CMLL20241, 11 Nov 2026, bio A):
          // d.outOnly is not required here.
          if (!d.singlePunch && manualKind(d.manual) === 'absent' && row.status === 'P' && /Unmatched OUT punch counted present \(was [A-Z]+\)/.test(row.remark || '')) {
            const back = HR_MARKS.has(d.final) ? d.final : 'A';
            changes.push({key: p.key, code: p.code, name: p.name, date: d.date, from: 'P', to: back,
              remark: [row.remark, 'Manual A wins over unmatched OUT punch (was P)'].join(' · ').slice(-300)});
            continue;
          }
          // Hard rule (owner, 5 Dec 2026): from 1 Nov 2026 the first In → last Out of the day is P whatever the hours. A locked
          // A, MP or HD whose biometric day is now P by that rule becomes P, as "Lock attendance" would now keep it.
          // Night workers keep their nights (15 Dec 2026): a locked A, MP or HD that is now a P night duty becomes P too.
          const firstLast = (d.firstLast || d.nightKept) && d.final === 'P' && (finalReportCode(row.status) === 'A' || row.status === 'HD');
          // HM up to 30 Nov is P (owner, 4 Dec 2026): a locked HM (shown as A) of such a day becomes P.
          // A single punch of 1–30 Nov 2026 is P (owner's hard rule, 5 Dec 2026): a locked MP or A of such a day becomes P.
          // A public holiday inside an approved paid leave is PL (owner's hard rule, 5 Dec 2026): a locked PH of such a day
          // becomes PL. A PH worked (locked P) stays.
          const holidayInLeave = row.status === 'PH' && d.final === 'PL';
          if (holidayInLeave) {
            changes.push({key: p.key, code: p.code, name: p.name, date: d.date, from: 'PH', to: 'PL',
              remark: [row.remark, 'Public holiday inside paid leave counted as PL (was PH)'].filter(Boolean).join(' · ').slice(0, 300)});
            continue;
          }
          const target = firstLast || (d.outOnly && !d.manualAWins) || d.hmPresent || d.singlePunch ? 'P' : HR_MARKS.has(d.final) ? d.final : '';
          if (!firstLast && (finalReportCode(row.status) !== 'A' || !target)) continue;
          const reason = firstLast && !d.firstLast && d.changeoverNight ? 'Night duty counted present, roster change with a wrong key (15 Dec 2026)'
            : firstLast && !d.firstLast ? 'Night duty counted present, night worker with a wrong key (15 Dec 2026)'
            : firstLast && d.reversedKeys ? REVERSED_KEYS_REMARK + ' (17 Dec 2026)'
            : firstLast ? 'First In → last Out counted present, hard rule from 1 Nov 2026'
            : d.inOnly ? IN_ONLY_REMARK : d.singlePunch ? SINGLE_PUNCH_REMARK : d.hmPresent ? 'Working hours missing counted present up to 30 Nov'
            : d.outOnly && !d.manualAWins ? 'Unmatched OUT punch counted present' : `HR calendar refresh: ${target}`;
          changes.push({key: p.key, code: p.code, name: p.name, date: d.date, from: row.status, to: target,
            remark: [row.remark, `${reason} (was ${row.status})`].filter(Boolean).join(' · ').slice(0, 300)});
        }
        // Working at another site (owner, 8 Dec 2026, step D): on a locked day of an entry the person's punches at the work
        // site now count here. Home site: a locked A-like day (A, MP, DO, HM) or HD that his punches there make P / HD becomes
        // that; a person with no locked line of the day gets one. Work site: his own locked line of such a day is taken out
        // (his punches are counted at home). A P* (Directors' OTP), leave, OD or holiday line is never touched, and nobody
        // else's line changes. With no entry nothing here runs.
        const done = new Set(changes.map(c => c.key + '|' + c.date)), inserts = [], removals = [];
        const rowOfNumber = new Map();
        for (const r of kept.values()) { const n = employeeNumber(r.employee_code); if (n) rowOfNumber.set(n + '|' + r.day, r); }
        for (const p of people) if (p.deputed) for (const d of p.days) {
          const entry = p.deputed.find(e => e.from <= d.date && d.date <= e.to);
          if (!entry || !locked.has(d.date) || !['P', 'HD'].includes(d.final)) continue;
          const note = `Working at ${entry.site}: punches there counted`;
          const row = kept.get(p.key + '|' + d.date) || rowOfNumber.get(employeeNumber(p.code) + '|' + d.date);
          if (!row) {
            inserts.push({p, d, remark: [d.remark, note].filter(Boolean).join(' · ').slice(0, 300)});
            changes.push({key: p.key, code: p.code, name: p.name, date: d.date, from: '', to: d.final, insert: true});
            continue;
          }
          if (done.has(row.person_key + '|' + d.date)) continue;
          if (!(finalReportCode(row.status) === 'A' || (row.status === 'HD' && d.final === 'P'))) continue;
          done.add(row.person_key + '|' + d.date);
          changes.push({key: row.person_key, code: p.code, name: p.name, date: d.date, from: row.status, to: d.final,
            remark: [row.remark, `${note} (was ${row.status})`].filter(Boolean).join(' · ').slice(0, 300)});
        }
        for (const away of sources.register.deputedOut || []) {
          const number = employeeNumber(away.code);
          if (number) for (const r of kept.values()) {
            if (employeeNumber(r.employee_code) !== number || r.day < away.from || r.day > away.to || !locked.has(r.day)) continue;
            if (!['P', 'HD', 'MP', 'A', 'DO', 'HM'].includes(r.status)) continue;
            removals.push(r);
            changes.push({key: r.person_key, code: away.code, name: away.name, date: r.day, from: r.status, to: `moved to ${away.homeSite}`, remove: true});
          }
        }
        for (const c of changes) if (!c.insert && !c.remove) await db.query('UPDATE hr_dat_final SET status=$4,remark=$5 WHERE site_id=$1 AND day=$2::date AND person_key=$3', [site.id, c.date, c.key, c.to, c.remark]);
        for (const r of removals) await db.query('DELETE FROM hr_dat_final WHERE site_id=$1 AND day=$2::date AND person_key=$3', [site.id, r.day, r.person_key]);
        if (inserts.length) await db.query(`INSERT INTO hr_dat_final(site_id,day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark)
          SELECT $1,x.d::date,x.k,x.c,x.n,x.g,x.t,x.s,x.b,x.m,x.i,x.r
          FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[],$10::text[],$11::int[],$12::text[]) AS x(d,k,c,n,g,t,s,b,m,i,r)`,
          [site.id, inserts.map(r => r.d.date), inserts.map(r => r.p.key), inserts.map(r => r.p.code), inserts.map(r => r.p.name), inserts.map(r => r.p.designation), inserts.map(r => r.p.department),
            inserts.map(r => r.d.final), inserts.map(r => r.d.bio), inserts.map(r => r.d.manual), inserts.map(r => r.d.minutes), inserts.map(r => r.remark)]);
        const employees = [...new Map(changes.map(c => [c.key, c])).values()].map(c => ({code: c.code, name: c.name,
          days: changes.filter(x => x.key === c.key).map(x => ({date: x.date, from: x.from, to: x.to}))}));
        if (changes.length) await audit(db, profile.actor, 'REFRESH_LOCKED_ATTENDANCE', {site: site.name, from, to, days: changes.length,
          employees: employees.map(e => ({code: e.code, days: e.days.length, to: [...new Set(e.days.map(d => d.to))].join('/')}))});
        return {updated: changes.length, employees};
      });
    }
    if (route === 'dat/final' && method === 'GET') {
      const from = params.get('from'), to = params.get('to'); range(from, to);
      const site = await findSite(pool, params.get('site')), selectedDates = datesOf(from, to);
      const locks = await readLocks(pool, site, from, to), locked = new Set(locks.map(l => l.day));
      const manual = await readManual(pool, site, from, to), covered = new Set(manual.map(m => m.day));
      // An unlocked day without a manual mark is pending, not absent. Older locked days remain exactly as locked.
      const dates = selectedDates.filter(d => covered.has(d) || locked.has(d)), manualMissing = selectedDates.filter(d => !covered.has(d) && !locked.has(d));
      const byKey = new Map(), edits = await readEdits(pool, site, from, to);
      // A P* names its Directors' OTP request for the download (owner, 15 Dec 2026); people are keyed by biometric ID.
      const editOf = new Map(edits.map(e => [e.biometricId + '|' + e.day, e]));
      const person = p => { let row = byKey.get(p.key); if (!row) { row = {key: p.key, code: p.code, name: p.name, designation: p.designation, department: p.department, cells: new Map()}; byKey.set(p.key, row); } return row; };
      // The punches are read for locked days too, only to mark a roster change day locked before its remark existed
      // (owner, 15 Dec 2026: "locked dino ko bhi jamuni dikhao"). A locked day's code, remark and totals stay as locked,
      // and when every date is locked a failed read only leaves the mark out.
      let built = [];
      try { if (dates.length) built = build(await readSources(site, from, to, manual), manual, edits, locks); }
      catch (error) { if (locked.size < dates.length) throw error; }
      const rosterDays = new Set(built.flatMap(p => p.days.filter(d => d.rosterChange).map(d => p.key + '|' + d.date)));
      if (locked.size < dates.length) {
        for (const p of built)
          for (const d of p.days) if (!locked.has(d.date) && covered.has(d.date)) person(p).cells.set(d.date, {code: finalReportCode(d.final), bio: d.bio, manual: d.manual, minutes: d.minutes, remark: d.remark});
      }
      if (locked.size) for (const r of (await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark
        FROM hr_dat_final WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date`, [site.id, from, to])).rows)
        person({key: r.person_key, code: r.employee_code, name: r.name, designation: r.designation, department: r.department})
          .cells.set(r.day, {code: finalReportCode(r.status), bio: r.bio_status, manual: r.manual_mark, minutes: r.minutes, remark: r.remark});
      const people = [...byKey.values()].map(({cells, ...p}) => {
        const days = dates.map(date => {
          const cell = cells.get(date) || {code: '', bio: '', manual: '', minutes: 0, remark: ''}, e = cell.code === 'P*' ? editOf.get(p.key + '|' + date) : null;
          // Roster change day (dat-rules.mjs Rule 12), shown light purple dashed: named by its remark, or, for a day locked
          // before the rule, by its punches as they read now. Only a day that stands as P.
          const rosterChange = cell.code === 'P' && (String(cell.remark || '').startsWith(ROSTER_CHANGE_REMARK) || rosterDays.has(p.key + '|' + date));
          return {date, ...cell, ...(rosterChange ? {rosterChange: true} : {}), ...(e ? {correction: {by: e.by || '', at: e.at || '', ...(e.request || {})}} : {})};
        });
        return {...p, days, totals: finalTotals(days.map(d => d.code))};
      }).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
      return {site: site.name, from, to, dates, manualMissing, locks, people};
    }
    fail('Not found', 404);
  };
}

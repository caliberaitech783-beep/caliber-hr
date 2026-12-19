import {siteIds} from './scope.mjs';
import {trimMisReport} from './mis-trim.mjs';
import {createMisReadLimit} from './mis-read-limit.mjs';
import {readOtherSite} from './mis-other-site.mjs';

const ORIGIN = 'https://pulse-ll.cmll.in';
const FIRST_DATE = '2026-11-01';
const DAY = 86_400_000;
export const MIS_ATTENDANCE_CACHE_MS = 30_000;
export const DAYS_TIMEOUT_MS = 12_000;
const WHOLE_KEEP_MS = 10 * 60_000;
const sections = ['attendanceEquipment', 'attendanceShifts', 'otDuties', 'ot', 'performance', 'details', 'exceptions'];
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const dayString = stamp => new Date(stamp).toISOString().slice(0, 10);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && dayString(Date.parse(value)) === value;
const siteKey = site => site.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const compactId = value => value.trim().toUpperCase();
const dutyKey = ({site, siteKey: canonical, date, shift, employeeId}) =>
  JSON.stringify([JSON.stringify([siteKey(canonical || site), date, shift]), compactId(employeeId)]);

function reportRanges(from, to) {
  if (!validDay(from) || !validDay(to) || from < FIRST_DATE || from > to || Date.parse(to) - Date.parse(from) > 30 * DAY) {
    fail('Choose up to 31 days from 1 November 2026 onward.');
  }
  const first = Math.max(Date.parse(FIRST_DATE), Date.parse(from) - DAY);
  const last = Date.parse(to) + DAY;
  const split = Math.min(last, first + 30 * DAY);
  return split < last ? [[first, split], [split + DAY, last]] : [[first, last]];
}

// A correction kept only in HR Pulse is shown, never applied (retired): absent / pending since 27 Nov 2026, the
// corrected duty times of a present duty since 28 Nov 2026 (owner: "Yes, send to MIS"; they are set in Pulse-II with an OTP).
function publicCorrection(row) {
  return {id: row.duty_id, status: row.status, retired: row.status !== 'mis', start: row.start_time, end: row.end_time,
    reason: row.reason, version: row.version, updatedBy: row.updated_by, updatedAt: row.updated_at};
}

export function createMisAttendance(pool, {fetchMis = fetch, readLimit} = {}) {
  // The MIS busy limit (mis-read-limit.mjs, 28 Nov 2026): at most two reads open at Pulse-II, a short line, then
  // "MIS is busy" at once. Every read of the attendance report goes through it; a change with an OTP never does.
  const limiter = createMisReadLimit(readLimit);
  const timedOut = error => error?.name === 'TimeoutError' || error?.name === 'AbortError';
  // One read of Pulse-II in its place: the answer and its JSON (null when it cannot be read).
  const limited = (url, options, waitMs) => limiter.run(async slot => {
    let response;
    try { response = await fetchMis(url, options); }
    catch (error) { if (timedOut(error)) slot.timedOut = true; throw error; }
    const result = await response.json().catch(error => { if (timedOut(error)) slot.timedOut = true; return null; });
    return {response, result};
  }, waitMs);
  // The reads of Pulse-II now running on this server, by copy key: a second PC asking the same waits for the same answer.
  const inFlight = new Map();
  // cut: the roster's day read asks Pulse-II for the one site only (cut=site, Pulse-II PR 582, 28 Nov 2026). Pulse-II
  // keeps every line HR Pulse's trim keeps (its site rule is the same or looser), so trimMisReport still decides.
  // A Pulse-II without the cut ignores the word and sends every site, as before.
  async function read(grant, from, to, selectedSite = '', refresh = false, cut = false) {
    const ranges = reportRanges(from, to);
    const reports = await Promise.all(ranges.map(async ([start, end]) => {
      const url = new URL('/api/integrations/hr/attendance', ORIGIN);
      url.search = new URLSearchParams({from: dayString(start), to: dayString(end), ...(selectedSite ? {site: selectedSite} : {}), ...(selectedSite && cut ? {cut: 'site'} : {}), ...(refresh ? {refresh: '1'} : {})});
      let answer;
      try {
        answer = await limited(url, {
          headers: {Authorization: 'Bearer ' + grant, Accept: 'application/json'},
          redirect: 'error', signal: AbortSignal.timeout(22_000)
        });
      } catch (error) {
        // "MIS is busy" is passed on as it is: the roster waits and asks again by itself.
        if (error?.misBusy) throw error;
        fail('The MIS attendance feed is temporarily unavailable.', 503);
      }
      const {response, result} = answer;
      if (response.status === 403) fail('MIS attendance is outside your assigned access.', 403);
      if (!response.ok) fail('The MIS attendance feed is temporarily unavailable.', 503);
      if (!result || sections.some(key => !Array.isArray(result[key]))) fail('MIS returned an incomplete attendance report.', 502);
      return result;
    }));
    // Pulse-II is the master of trip card attendance (owner, 27 Nov 2026). It signs every site-day it sends (days) and
    // lists what HR Pulse changed there with an OTP (hrChanges). signed: false while Pulse-II does not send them yet.
    const listed = key => reports.flatMap(report => Array.isArray(report[key]) ? report[key] : []);
    // A cut answer names, per date, the sites that had lines before the cut (misSiteDays); kept only when every part was cut.
    const isCut = reports.every(report => report.cut === 'site' && report.misSiteDays && typeof report.misSiteDays === 'object');
    const misSiteDays = {};
    if (isCut) for (const report of reports) for (const [date, sites] of Object.entries(report.misSiteDays)) {
      if (Array.isArray(sites)) misSiteDays[date] = [...new Set([...(misSiteDays[date] || []), ...sites.filter(s => typeof s === 'string')])];
    }
    return {...Object.fromEntries(sections.map(key => [key, reports.flatMap(report => report[key])])),
      days: listed('days'), hrChanges: listed('hrChanges'), signed: reports.every(report => Array.isArray(report.days)),
      ...(isCut ? {cut: 'site', misSiteDays} : {})};
  }

  // One call to Pulse-II with the user's own grant. Pulse-II's own words come back when it refuses.
  // report: a read of the attendance report, which takes a place under the busy limit and never waits in the line.
  async function mis(grant, path, {method = 'GET', query, body, timeout = 22_000, report = false} = {}) {
    const url = new URL(path, ORIGIN);
    if (query) url.search = new URLSearchParams(query);
    const options = {method, headers: {Authorization: 'Bearer ' + grant, Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {}), redirect: 'error', signal: AbortSignal.timeout(timeout)};
    let response, result;
    try {
      if (report) ({response, result} = await limited(url, options, 0));
      else response = await fetchMis(url, options);
    } catch (error) {
      if (error?.misBusy) throw error;
      fail('Pulse-II did not answer. Try again.', 503);
    }
    if (!report) result = await response.json().catch(() => null);
    return {status: response.status, ok: response.ok, result};
  }
  // The signatures of the site-days Pulse-II holds now, without the cards (a small answer).
  // supported: false while Pulse-II still sends the whole report (before its release of 27 Nov 2026).
  async function days(grant, from, to) {
    if (!validDay(from) || !validDay(to) || from < FIRST_DATE || from > to || Date.parse(to) - Date.parse(from) > 30 * DAY) fail('Choose up to 31 days from 1 November 2026 onward.');
    // A short wait: the roster shows its saved days unchecked rather than keep the user waiting for this.
    // Pulse-II builds this answer in its report places too, so it counts under the busy limit. It does not wait in the
    // line: when both places are taken the roster is told at once and shows its saved days unchecked.
    const {status, ok, result} = await mis(grant, '/api/integrations/hr/attendance', {query: {from, to, only: 'days'}, timeout: DAYS_TIMEOUT_MS, report: true});
    if (status === 403) fail('MIS attendance is outside your assigned access.', 403);
    if (!ok || !result) fail('The MIS attendance feed is temporarily unavailable.', 503);
    const supported = Array.isArray(result.days) && !Array.isArray(result.otDuties);
    // knownSites (28 Nov 2026): the site keys Pulse-II lists, signed or still open, so the roster can tell
    // "Dudhichua OB East" from "Dudhichua OC" when it compares a saved day (site-match.mjs).
    const all = supported ? result.days : [];
    const knownSites = [...new Set([...all, ...(Array.isArray(result.pendingDays) ? result.pendingDays : [])].map(day => day?.siteKey).filter(name => typeof name === 'string' && name))].sort();
    return {supported, days: all, knownSites};
  }
  // A change of attendance is made in Pulse-II, never kept here: ask (the OTP goes to RHR), then the OTP.
  async function change(profile, grant, path, input, action) {
    const {status, ok, result} = await mis(grant, '/api/integrations/hr/attendance/' + path, {method: 'POST', body: input, timeout: 30_000});
    if (status === 404 && !result?.error) fail('Pulse-II does not take attendance changes from HR Pulse yet. It will after its next release.', 503);
    // A Pulse-II from before 28 Nov 2026 knows present / absent only.
    if (status === 400 && ['times', 'card-times'].includes(input?.mark) && /^Choose Present, Absent or/.test(String(result?.error || ''))) {
      fail('Pulse-II does not take duty times from HR Pulse yet. It will after its next release.', 503);
    }
    if (!ok || !result) fail(result?.error || 'Pulse-II could not make this change.', status >= 500 || ok ? 503 : status);
    await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'attendance',NULL,$3)", [profile.actor, action,
      {id: result.id, site: result.site, date: result.date, shift: result.shift, employeeId: result.employeeId, mark: result.mark, reason: result.reason, status: result.status, sentTo: result.sentTo,
        ...(result.mark === 'times' ? {start: result.start, end: result.end} : {})}]);
    return result;
  }

  async function sharedRead(profile, grant, from, to, selectedSite, refresh, trim = false) {
    const scope = await siteIds(pool, profile);
    // trim: the roster's day read keeps only the chosen site (mis-trim.mjs); its copy is kept apart from the whole answer's.
    const key = JSON.stringify([scope === null ? null : [...scope].map(String).sort(), siteKey(selectedSite), from, to, ...(trim ? ['site only'] : [])]);
    const requestedAt = Date.now();
    // 28 Nov 2026 (roster 162 seconds for 4 of 20 days): this used to hold one of the server's five database connections,
    // under an advisory lock, for the whole wait on Pulse-II (up to 22 seconds). Two trip card days at a time, on a few
    // PCs, left the Manual Biometric reads no connection (5 second limit), so they failed, waited and read again. Now the
    // database is used only for the two short queries on the copy; PCs asking the same key on this server share one read.
    const joinable = () => {const running = inFlight.get(key); return running && (!refresh || running.startedAt >= requestedAt) ? running : null;};
    const sharing = joinable();
    if (sharing) return (await sharing.promise).report;
    const cached = (await pool.query('SELECT report,fetched_at FROM hr_mis_attendance_cache WHERE cache_key=$1', [key])).rows[0];
    const fetchedAt = cached ? Date.parse(cached.fetched_at) : NaN;
    const fresh = Number.isFinite(fetchedAt) && requestedAt - fetchedAt <= MIS_ATTENDANCE_CACHE_MS;
    // A refresh that came after another PC's refresh uses the snapshot that PC just made.
    if (cached && (refresh ? fetchedAt >= requestedAt : fresh)) return cached.report;
    const again = joinable();
    if (again) return (await again.promise).report;
    const entry = {startedAt: Date.now(), promise: (async () => {
      // A stale HR snapshot may also be hiding behind Pulse-II's cache. Refresh both layers so newly saved old VLB,
      // ELB and LMV records appear without a special correction for that employee or date.
      const asked = performance.now();
      const whole = await read(grant, from, to, selectedSite, refresh || Boolean(cached), trim);
      const answered = performance.now();
      const report = trim ? trimMisReport(whole, selectedSite, from, to) : whole;
      await pool.query(`INSERT INTO hr_mis_attendance_cache(cache_key,report,fetched_by,fetched_at) VALUES($1,$2,$3,now())
        ON CONFLICT(cache_key) DO UPDATE SET report=EXCLUDED.report,fetched_by=EXCLUDED.fetched_by,fetched_at=now()`, [key, report, profile.actor]);
      return {report, misMs: Math.round(answered - asked), storeMs: Math.round(performance.now() - answered)};
    })()};
    inFlight.set(key, entry);
    try {
      const {report, misMs, storeMs} = await entry.promise;
      // Where the time of a day's read went (28 Nov 2026), so it can be read on live: waiting for Pulse-II's answer, and
      // storing the copy. Only on the cut answer of the PC that asked; it is not stored, so a copy served later carries none.
      return trim ? {...report, timing: {misMs, storeMs}} : report;
    } finally {
      if (inFlight.get(key) === entry) inFlight.delete(key);
    }
  }

  // All sites (Shift roster, Trip card and logbook, Overtime). 28 Nov 2026, "MIS is busy" on Shift roster: every open
  // page asked Pulse-II for the whole company's report every 30 seconds, with no copy and no sharing, so these reads
  // filled the two places of the busy limit. Now PCs with the same login scope and dates share one read, and its answer
  // is kept here in memory for 30 seconds (it is too large for the database copy). The last good answer is also kept
  // (up to 10 minutes) and given while Pulse-II is busy, marked stale, instead of an empty page.
  const wholeCopies = new Map();
  async function wholeRead(profile, grant, from, to) {
    const scope = await siteIds(pool, profile);
    const key = JSON.stringify(['all sites', scope === null ? null : [...scope].map(String).sort(), from, to]);
    const now = Date.now();
    for (const [name, copy] of wholeCopies) if (now - copy.at > WHOLE_KEEP_MS) wholeCopies.delete(name);
    const copy = wholeCopies.get(key);
    if (copy && now - copy.at <= MIS_ATTENDANCE_CACHE_MS) return copy.report;
    let running = inFlight.get(key);
    if (!running) {
      running = {startedAt: now, promise: read(grant, from, to).then(report => ({report}))};
      inFlight.set(key, running);
      running.promise.then(({report}) => wholeCopies.set(key, {at: Date.now(), report}), () => {})
        .finally(() => { if (inFlight.get(key) === running) inFlight.delete(key); });
    }
    try { return (await running.promise).report; }
    catch (error) {
      const last = wholeCopies.get(key);
      if (last && error?.status === 503) return {...last.report, stale: {at: new Date(last.at).toISOString(), reason: error.message}};
      throw error;
    }
  }

  // Biometric Attendance › Final Attendance Roster (owner, 29 Nov 2026, "Option A (sirf view)"): Roster 1, drivers and
  // operators, exactly as Pulse-II's Final Attendance Roster has it (trip cards of the days the Directors locked, live or as
  // locked for salary). Marking final and the salary lock stay in Pulse-II. It is a report read, so it takes a place
  // under the MIS busy limit and waits in its line.
  async function finalRoster(profile, grant, params) {
    const site = String(params.get('site') || '').trim(), month = String(params.get('month') || '');
    if (!site) fail('Select a site first.');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < FIRST_DATE.slice(0, 7)) fail('Choose a month from November 2026.');
    const scope = await siteIds(pool, profile);
    if (scope !== null && !(await pool.query("SELECT 1 FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND id=ANY($1::uuid[]) AND lower(name)=lower($2)", [scope, site])).rowCount) {
      fail('This site is not in your HR sites.', 403);
    }
    const url = new URL('/api/integrations/hr/final-roster', ORIGIN);
    url.search = new URLSearchParams({site, month});
    let answer;
    try {
      answer = await limited(url, {headers: {Authorization: 'Bearer ' + grant, Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(60_000)});
    } catch (error) {
      if (error?.misBusy) throw error;
      fail('Pulse-II did not answer. Try again.', 503);
    }
    const {response, result} = answer;
    if (response.status === 404 && !result?.error) fail('Pulse-II does not give its Final Attendance Roster to HR Pulse yet. It will after its next release.', 503);
    if (!response.ok) fail(result?.error || 'Pulse-II could not give its Final Attendance Roster.', response.status >= 500 ? 503 : response.status);
    if (!result || !Array.isArray(result.people) || !Array.isArray(result.days)) fail('Pulse-II returned an incomplete Final Attendance Roster.', 502);
    return result;
  }

  // The duties under a Working at another site entry, for the copy of the all-sites report every PC shares for 30 seconds:
  // asked once per copy, never every 30 seconds per PC. A failure leaves them out; the page then works as before.
  const entryCopies = new WeakMap();
  function entryLines(report, from, to) {
    if (!report || typeof report !== 'object') return undefined;
    if (!entryCopies.has(report)) entryCopies.set(report, readOtherSite(pool, report, from, to, {punches: false})
      .then(({siteCodes, lines}) => ({siteCodes, lines: lines.filter(line => line.entry)}))
      .catch(error => { console.error('Working at another site marks failed:', error?.message); return undefined; }));
    return entryCopies.get(report);
  }

  async function api(profile, grant, route, method, input, params) {
    if (route === 'mis' && method === 'GET') {
      const selectedSite = String(params.get('site') || '').trim();
      const report = selectedSite
        ? await sharedRead(profile, grant, params.get('from'), params.get('to'), selectedSite, params.get('refresh') === '1', params.get('trim') === '1')
        : await wholeRead(profile, grant, params.get('from'), params.get('to'));
      const ids = [...new Set([...report.otDuties, ...report.attendanceEquipment].map(dutyKey))];
      const scope = await siteIds(pool, profile);
      const [{rows}, siteRows] = await Promise.all([
        ids.length ? pool.query('SELECT * FROM hr_mis_attendance_corrections WHERE duty_id=ANY($1::text[])', [ids]) : {rows: []},
        pool.query("SELECT name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name", [scope])
      ]);
      // A shift at another site under a Working at another site entry, shown at both sites (18 Dec 2026, src/twoSiteShift.ts):
      // only on the all-sites read (a site's cut read holds no other site's card). Worked out once per copy of the report.
      const twoSite = selectedSite ? undefined : await entryLines(report, params.get('from'), params.get('to'));
      return {...report, corrections: rows.map(publicCorrection), sites: siteRows.rows.map(row => row.name), canEdit: true, ...(twoSite ? {twoSite} : {})};
    }
    if (route === 'mis/days' && method === 'GET') return days(grant, params.get('from'), params.get('to'));
    if (route === 'mis/final-roster' && method === 'GET') return finalRoster(profile, grant, params);
    // Duties on a card of a site other than the person's own (owner, 14 Dec 2026; mis-other-site.mjs). The feed is the
    // page's own shared read, so only people on cards the login may see are looked up. Pulse-II is not held with a connection.
    if (route === 'mis/other-site' && method === 'GET') {
      const from = params.get('from'), to = params.get('to');
      return readOtherSite(pool, await wholeRead(profile, grant, from, to), from, to);
    }
    // The batch each card is in (12 Dec 2026), for the Trip card and logbook page. Pulse-II cuts it to the login's sites.
    // supported: false while Pulse-II does not give it yet: the page then shows no batch, never a guessed one.
    if (route === 'mis/batches' && method === 'GET') {
      const from = params.get('from'), to = params.get('to');
      if (!validDay(from) || !validDay(to) || from < FIRST_DATE || from > to || Date.parse(to) - Date.parse(from) > 30 * DAY) fail('Choose up to 31 days from 1 November 2026 onward.');
      const {status, ok, result} = await mis(grant, '/api/integrations/hr/attendance/batches', {query: {from, to}});
      if (status === 404 && !result?.error) return {batches: {}, supported: false};
      if (status === 403) fail('MIS attendance is outside your assigned access.', 403);
      if (!ok || !result?.batches) fail(result?.error || 'Pulse-II could not list the batches.', 503);
      return {batches: result.batches, supported: true};
    }
    if (route === 'mis/change' && method === 'POST') {
      const {site, date, shift, employeeId, mark, reason, start, end} = input || {};
      // mark times {start,end} / card-times: a present duty's times, set in Pulse-II with the same OTP (28 Nov 2026).
      const times = mark === 'times' ? {start: String(start || ''), end: String(end || '')} : {};
      return change(profile, grant, 'change', {site, date, shift, employeeId, mark, reason, ...times}, 'ASK_MIS_ATTENDANCE_CHANGE');
    }
    // Cancel a waiting request: Pulse-II stops its OTP at once (owner, 7 Dec 2026). Nothing was changed before the OTP.
    if (route === 'mis/change/cancel' && method === 'POST') return change(profile, grant, 'change/cancel', {id: input?.id}, 'MIS_ATTENDANCE_CHANGE_CANCELLED');
    if (route === 'mis/change/verify' && method === 'POST') {
      const done = await change(profile, grant, 'change/verify', {id: input?.id, otp: input?.otp}, 'MIS_ATTENDANCE_CHANGED');
      // The next read of every site must come from Pulse-II, not from the 30 second copy.
      await pool.query('DELETE FROM hr_mis_attendance_cache').catch(() => {});
      return done;
    }
    if (route === 'mis/changes' && method === 'GET') {
      const {status, ok, result} = await mis(grant, '/api/integrations/hr/attendance/changes', {query: {from: params.get('from') || '', to: params.get('to') || ''}});
      if (status === 404 && !result?.error) return {changes: [], supported: false};
      if (!ok) fail(result?.error || 'Pulse-II could not list the changes.', status >= 500 ? 503 : status);
      return {changes: Array.isArray(result?.changes) ? result.changes : [], supported: true};
    }
    if (route === 'mis/correction' && method === 'POST') {
      // Owner, 27 Nov 2026: present / absent is decided in Pulse-II. 28 Nov 2026 ("Yes, send to MIS"): so are a present
      // duty's times. HR Pulse keeps no correction of its own any more; the old ones are shown, never applied.
      const status = String(input?.status || '');
      if (status === 'absent' || status === 'pending') fail('Absent is now marked in Pulse-II with an OTP (Mark absent). HR Pulse keeps no attendance of its own.');
      fail('Duty times are now set in Pulse-II with an OTP (Duty times). HR Pulse keeps no attendance of its own.');
    }
    fail('Not found', 404);
  }
  // The busy limit now: places taken, reads in the line, and how many were told "MIS is busy" (attendance/read-times).
  api.readLimit = () => limiter.state();
  return api;
}

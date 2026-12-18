/* Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "give me the details for trip card
   record for drivers and operator working for other site", then "Build the report").

   Pulse-II's trip card feed names the site of the card, never the person's own site. The person's own site is HR
   Pulse's: the Employee Master. So this list is made here: every duty of the dates whose card is at a site other than
   the person's own site on that date.

   - Own site: the joined employee (Active or Approved), else the Employee Master lines of the number. A number HR Pulse
     does not hold, or holds at two sites, is not guessed: it is counted (notFound, unclear) and left out.
   - Own site on the date: an approved Employee Transfer dated after the duty (HR's own, or a Pulse-II OTP site move)
     is walked back, so a duty at the old site before a permanent move is not listed.
   - Allowed by: the entry of Attendance Management › Biometric Attendance › Working at another site that covers the
     date at that site. With none, HR Pulse holds nothing: Pulse-II's one-date OTP is kept only in Pulse-II.
   Read only. Nothing here changes attendance, the roster or pay. */
import {employeeNumber} from './employee-number.mjs';
import {isEmployeeEntry} from './employee-master-register.mjs';
import {readDeputations} from './dat-deputation.mjs';
import {addPunches, dutyWindows} from './mis-other-site-punches.mjs';
import {hrSiteCode, SITE_NAMES, SITE_MOVE_SOURCE} from './mis-site-move.mjs';

const text = value => String(value ?? '').trim();
/** A site of HR Pulse as one code, also when its Site Master code is written another way ("WCL-GAURI-PAUNI"). */
export const siteOf = (code, name) => {
  const own = text(code).toUpperCase(), known = SITE_NAMES[own] ? own : hrSiteCode(name) || hrSiteCode(own) || own;
  return {code: known, name: SITE_NAMES[known] || text(name) || own};
};

/** One person per number. rows: {source:'joined'|'register', number, code, name, designation, site_code, site_name}. */
export function ownSites(rows) {
  const byNumber = new Map();
  for (const row of rows || []) if (row?.number) (byNumber.get(row.number) || byNumber.set(row.number, []).get(row.number)).push(row);
  const people = new Map();
  for (const [number, list] of byNumber) {
    const placed = list.filter(row => text(row.site_code) || text(row.site_name));
    const joined = placed.filter(row => row.source === 'joined'), use = joined.length ? joined : placed.filter(row => row.source === 'register');
    const sites = new Map(use.map(row => [siteOf(row.site_code, row.site_name).code, row]));
    if (sites.size !== 1) { people.set(number, {unclear: true}); continue; }
    const [[, row]] = sites, site = siteOf(row.site_code, row.site_name);
    const designation = text(row.designation) || text(list.find(other => text(other.designation))?.designation);
    people.set(number, {code: text(row.code), name: text(row.name), designation, siteCode: site.code, siteName: site.name});
  }
  return people;
}

/**
 * duties: [{id, site, date, employeeId, caliberCode}] as the feed names them; people: ownSites();
 * moves: [{number, date, fromCode, fromName, toCode, toName, source}]; deputations: [{number, workCode, from, to}].
 */
export function otherSiteLines({duties = [], people = new Map(), moves = [], deputations = []}) {
  const movesOf = new Map();
  for (const move of moves) if (move?.number && /^\d{4}-\d{2}-\d{2}$/.test(text(move.date))) (movesOf.get(move.number) || movesOf.set(move.number, []).get(move.number)).push(move);
  for (const list of movesOf.values()) list.sort((a, b) => b.date.localeCompare(a.date));
  const lines = new Map(), notFound = new Set(), unclear = new Set();
  for (const duty of duties) {
    const work = hrSiteCode(duty?.site), number = employeeNumber(duty?.caliberCode) || employeeNumber(duty?.employeeId);
    if (!work || !number || !duty.id || lines.has(duty.id)) continue;
    const person = people.get(number);
    if (!person) { notFound.add(number); continue; }
    if (person.unclear) { unclear.add(number); continue; }
    // The own site on the duty's date: every move dated after it is taken back, newest first.
    let home = {code: person.siteCode, name: person.siteName}, moved = null;
    for (const move of movesOf.get(number) || []) {
      if (move.date <= duty.date) break;
      const to = siteOf(move.toCode, move.toName), from = siteOf(move.fromCode, move.fromName);
      if (to.code !== home.code || !from.code) continue;
      moved = {to: home.name, date: move.date, source: text(move.source)};
      home = from;
    }
    if (home.code === work) continue;
    const entry = deputations.find(d => d.number === number && d.workCode === work && d.from <= duty.date && duty.date <= d.to);
    lines.set(duty.id, {id: duty.id, number, employeeCode: person.code, designation: person.designation, homeSite: home.name, homeCode: home.code, workCode: work, workSite: SITE_NAMES[work] || text(duty.site),
      ...(entry ? {entry: {from: entry.from, to: entry.to}} : {}), ...(moved ? {moved} : {})});
  }
  return {lines: [...lines.values()], notFound: notFound.size, unclear: unclear.size};
}

const PEOPLE_SQL = `SELECT 'joined' AS source,hr_employee_number(e.code) AS number,e.code,e.name,
  coalesce(nullif(des.name,''),e.data->>'designation',e.data#>>'{officeData,Designation}','') AS designation,coalesce(s.code,'') AS site_code,coalesce(s.name,'') AS site_name
 FROM hr_records e
 LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
 LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
 WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED') AND hr_employee_number(e.code)=ANY($1::text[])
 UNION ALL
 SELECT 'register',hr_employee_number(r.data->>'employeeId'),r.data->>'employeeId',r.name,coalesce(r.data->>'designation',''),coalesce(r.site_code,''),coalesce(r.site_name,'')
 FROM hr_employee_master_register r WHERE ${isEmployeeEntry} AND hr_employee_number(r.data->>'employeeId')=ANY($1::text[])`;
const MOVES_SQL = `SELECT hr_employee_number(coalesce(e.code,t.data->>'empCode')) AS number,left(t.data->>'transferDate',10) AS date,
  coalesce(fs.code,'') AS from_code,coalesce(fs.name,'') AS from_name,coalesce(ts.code,'') AS to_code,coalesce(ts.name,'') AS to_name,coalesce(t.data->>'source','') AS source
 FROM hr_records t
 LEFT JOIN hr_records e ON e.kind='employees' AND e.id::text=t.data->>'employeeId'
 LEFT JOIN hr_records fs ON fs.kind='sites' AND fs.id::text=t.data->>'fromSiteId'
 LEFT JOIN hr_records ts ON ts.kind='sites' AND ts.id::text=t.data->>'toSiteId'
 WHERE t.kind='employeeTransfers' AND t.status='APPROVED' AND left(t.data->>'transferDate',10)>$1`;

/** Site Master's own name of each code, for the Working at another site form. A code two active sites share is left out:
    HR chooses the site there. */
export function siteRecordNames(rows) {
  const names = new Map();
  for (const row of rows) { const {code} = siteOf(row.code, row.name); if (code) names.set(code, names.has(code) ? '' : text(row.name)); }
  return Object.fromEntries([...names].filter(([, name]) => name));
}

/** report: the trip card feed of the dates (every site the login may see). One statement at a time: the pool is small.
    punches: false reads no machine punch (the Trip card list's own marks, 18 Dec 2026: it needs the entry only). */
export async function readOtherSite(pool, report, from, to, {punches = true} = {}) {
  const key = site => text(site).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const id = d => JSON.stringify([JSON.stringify([key(d.siteKey || d.site), d.date, d.shift]), text(d.employeeId).toUpperCase()]);
  const windowOf = dutyWindows(report, key);
  const duties = [...(report.otDuties || []), ...(report.attendanceEquipment || []), ...(report.hrChanges || [])]
    .filter(d => d && typeof d.employeeId === 'string' && typeof d.date === 'string' && d.date >= from && d.date <= to)
    .map(d => ({id: id(d), site: d.site, date: d.date, employeeId: d.employeeId, caliberCode: d.caliberCode || d.employeeKey || '', window: windowOf(d)}));
  const numbers = [...new Set(duties.map(d => employeeNumber(d.caliberCode) || employeeNumber(d.employeeId)).filter(Boolean))];
  // The feed's site names with HR Pulse's code, so the page can tell a person's own site from the Site it shows.
  const siteCodes = Object.fromEntries([...new Set(duties.map(d => text(d.site)).filter(Boolean))].map(name => [name, hrSiteCode(name)]));
  if (!numbers.length) return {from, to, siteCodes, lines: [], notFound: 0, unclear: 0};
  const people = ownSites((await pool.query(PEOPLE_SQL, [numbers])).rows);
  const held = new Set(numbers);
  const moves = (await pool.query(MOVES_SQL, [from])).rows.filter(row => held.has(row.number))
    .map(row => ({number: row.number, date: row.date, fromCode: row.from_code, fromName: row.from_name, toCode: row.to_code, toName: row.to_name,
      source: row.source === SITE_MOVE_SOURCE ? 'Pulse-II OTP' : 'Employee Transfer'}));
  const deputations = (await readDeputations(pool, from, to)).map(d => ({number: employeeNumber(d.code), workCode: siteOf(d.workCode, d.workSite).code, from: d.from, to: d.to, matchKey: d.matchKey}));
  const result = otherSiteLines({duties, people, moves, deputations});
  if (!punches) return {from, to, siteCodes, ...result};
  const siteNames = result.lines.length ? siteRecordNames((await pool.query("SELECT code,name FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED') ORDER BY name")).rows) : {};
  // The punch beside each duty is shown only (mis-other-site-punches.mjs). When it cannot be read the list still opens and says so.
  const byId = new Map(); for (const d of duties) if (!byId.has(d.id)) byId.set(d.id, d);
  let punchProblem = '';
  let lines = result.lines.map(line => ({...line, date: byId.get(line.id).date, window: byId.get(line.id).window}));
  try { lines = await addPunches(pool, lines, {siteOf, deputations}); }
  catch (error) { console.error('Other site punches failed:', error?.message); punchProblem = 'The machine punches could not be read. Press Refresh.'; }
  return {from, to, siteCodes, siteNames, ...result, lines: lines.map(({date, window, ...line}) => line), ...(punchProblem ? {punchProblem} : {})};
}

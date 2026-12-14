/* The machine punch beside each duty at another site (owner, 14 Dec 2026: "use user ka directly attendence me punch dikh
   na chhiye", then "3, pehle dikhao": first only shown, to be compared; counting it in attendance waits for his word).

   SHOWN ONLY. No punch is moved, no attendance, roster, lock or pay changes, and "Working at another site" with its
   Director's OTP stays the only way a punch is counted at the own site.

   A punch is the person's when it is from 3 hours before the duty to 3 hours after it, on a machine of the site worked
   at (else of the own site), under a number that can only be the person's:
   - WCL machines hold the Employee ID: the employee number is compared, as matchIds does.
   - NCL machines (Jayant, Dudhichua) hold the A-Form No., which is unique inside one site only. The person's A-Form No.
     of an NCL line is looked for; when that number belongs to somebody else at the site it is never called the person's:
     the line says HR to check.
   - The machine ID of a Working at another site entry covering the date is taken as it is (a Director approved it). */
import {matchIds, usesAForm, canonicalDatBiometricId, datReadWindows, DAT_PUNCHES} from './dat-import.mjs';
import {employeeNumber} from './employee-number.mjs';

export const PUNCH_MARGIN_MINUTES = 180;
const ONE_PRESS_MINUTES = 5;
const text = value => String(value ?? '').trim();
const stamp = value => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text(value)) ? Date.parse(text(value).slice(0, 16).replace(' ', 'T') + ':00Z') : NaN;
const at = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from, to) => { const out = []; for (let d = from; d <= to; d = dayAfter(d, 1)) out.push(d); return out; };

/** First and last punch of a duty. punches: [{at:'YYYY-MM-DD HH:MM:SS', id}]. null when there is none. */
export function punchesOfDuty(window, punches) {
  const start = stamp(window.start) - PUNCH_MARGIN_MINUTES * 60_000, end = stamp(window.end) + PUNCH_MARGIN_MINUTES * 60_000;
  const own = punches.filter(p => stamp(p.at) >= start && stamp(p.at) <= end).sort((a, b) => a.at.localeCompare(b.at));
  if (!own.length) return null;
  const first = own[0], last = own.at(-1);
  // The same press recorded again within 5 minutes is one punch.
  const single = stamp(last.at) - stamp(first.at) <= ONE_PRESS_MINUTES * 60_000;
  return {in: first.at.slice(0, 16), out: single ? '' : last.at.slice(0, 16), machineId: first.id};
}

/**
 * What is shown for one duty. work / home: {site, aForm, data (the machines hold punches on the duty's dates),
 * keys:[{key, owner}], punches: key → list}. owner: the Employee ID that holds this number at the site, when it is not the person.
 */
export function punchOfLine(window, work, home) {
  const look = (place, where) => {
    if (!place) return null;
    let check = null;
    for (const {key, owner} of place.keys) {
      const found = punchesOfDuty(window, place.punches.get(key) || []);
      if (!found) continue;
      if (!owner) return {state: 'found', where, site: place.site, ...found};
      check ||= {state: 'check', where, site: place.site, ...found, note: `A-Form ${found.machineId} at ${place.site} is ${owner}`};
    }
    return check;
  };
  const atWork = look(work, 'work');
  if (atWork?.state === 'found') return atWork;
  const atHome = look(home, 'home');
  if (atHome?.state === 'found' && !atWork) return atHome;
  if (atWork) return atWork;
  if (atHome) return atHome;
  if (!work) return {state: 'none', note: 'The site has no machine in Machine Master'};
  if (!work.data) return {state: 'none', note: `No machine data of ${work.site} for this date`};
  if (!work.keys.length) return {state: 'check', where: 'work', site: work.site, in: '', out: '', note: `Number used on ${work.site}'s machine is not known`};
  return {state: 'none', note: 'No punch near the duty time'};
}

const MACHINES_SQL = `SELECT m.machine_key,m.site_id::text AS site_id,coalesce(s.code,'') AS code,coalesce(s.name,'') AS name
 FROM hr_dat_machines m JOIN hr_records s ON s.id=m.site_id AND s.kind='sites' ORDER BY m.machine_no`;
// The A-Form numbers of the people, from their line and its workbook columns, as matchIds reads them.
const AFORM_SQL = `SELECT hr_employee_number(r.data->>'employeeId') AS number,coalesce(r.site_name,'') AS site_name,coalesce(r.data->>'aFormNo','') AS own,
  ARRAY(SELECT field->>1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.data->'sources')='array' THEN r.data->'sources' ELSE '[]'::jsonb END) source
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field
   WHERE jsonb_typeof(field)='array' AND regexp_replace(upper(coalesce(field->>0,'')),'[^A-Z0-9]','','g') IN ('AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER')) AS sheet
 FROM hr_employee_master_register r WHERE hr_employee_number(r.data->>'employeeId')=ANY($1::text[])`;

/**
 * Adds `punch` to every line. lines: [{number, date, homeCode, workCode, window:{start,end}}]; siteOf: the one code of a
 * site; deputations: [{number, workCode, from, to, matchKey}]. Small reads, one statement at a time.
 */
export async function addPunches(db, lines, {siteOf, deputations = []}) {
  if (!lines.length) return lines;
  const places = new Map();
  for (const m of (await db.query(MACHINES_SQL)).rows) {
    const site = siteOf(m.code, m.name);
    const place = places.get(site.code) || places.set(site.code, {id: m.site_id, name: m.name, site: site.name, aForm: usesAForm(m.name) || usesAForm(site.name), machines: []}).get(site.code);
    place.machines.push(m.machine_key);
  }
  const needed = [...places].filter(([code]) => lines.some(l => l.workCode === code || l.homeCode === code));
  const aForms = new Map();
  if (needed.some(([, place]) => place.aForm)) {
    for (const r of (await db.query(AFORM_SQL, [[...new Set(lines.map(l => l.number))]])).rows) {
      // Only an NCL line's A-Form No. is a machine number; a WCL workbook may hold another "Form A No".
      if (!usesAForm(r.site_name)) continue;
      const held = aForms.get(r.number) || aForms.set(r.number, new Set()).get(r.number);
      for (const value of [r.own, ...(r.sheet || [])]) { const key = canonicalDatBiometricId(value, true); if (key) held.add(key); }
    }
  }
  const approved = (line, code) => deputations.filter(d => code === line.workCode && d.number === line.number && d.workCode === code && d.from <= line.date && line.date <= d.to && d.matchKey).map(d => d.matchKey);
  const read = new Map();
  for (const [code, place] of needed) {
    const mine = lines.filter(l => l.workCode === code || l.homeCode === code);
    const numbersOf = line => place.aForm ? [...(aForms.get(line.number) || [])] : [line.number];
    const wanted = new Set(mine.flatMap(l => [...numbersOf(l), ...approved(l, code)]));
    // Whose number is it at this site? Only an A-Form No. can be another person's.
    const owners = new Map();
    const asked = place.aForm ? [...new Set(mine.flatMap(numbersOf))] : [];
    if (asked.length) for (const [id, m] of await matchIds(db, {id: place.id, name: place.name}, asked)) if (m.matches) owners.set(id, {number: employeeNumber(m.employeeCode), code: m.matches > 1 ? 'on more than one line' : m.employeeCode || m.name, many: m.matches > 1});
    const dutyDays = new Set(mine.flatMap(l => daysBetween(dayAfter(l.window.start.slice(0, 10), -1), dayAfter(l.window.end.slice(0, 10), 1))));
    const sorted = [...dutyDays].sort(), dataDays = new Set(), punches = new Map();
    for (const span of datReadWindows(dayAfter(sorted[0], 1), dayAfter(sorted.at(-1), -1))) {
      if (![...dutyDays].some(d => d >= span.from && d < span.toExclusive)) continue;
      const ids = new Set();
      for (const r of (await db.query(`SELECT DISTINCT biometric_id,to_char(punched_at,'YYYY-MM-DD') AS day FROM ${DAT_PUNCHES}
        WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date`, [place.machines, span.from, span.toExclusive])).rows) {
        dataDays.add(r.day);
        if (wanted.has(canonicalDatBiometricId(r.biometric_id, place.aForm))) ids.add(r.biometric_id);
      }
      if (!ids.size) continue;
      for (const p of (await db.query(`SELECT biometric_id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at FROM ${DAT_PUNCHES}
        WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date AND biometric_id=ANY($4::text[])`, [place.machines, span.from, span.toExclusive, [...ids]])).rows) {
        const key = canonicalDatBiometricId(p.biometric_id, place.aForm);
        (punches.get(key) || punches.set(key, []).get(key)).push({at: p.at, id: p.biometric_id});
      }
    }
    read.set(code, {site: place.site, aForm: place.aForm, punches, dataDays, keysOf: line => {
      const given = approved(line, code);
      return [...given.map(key => ({key, owner: ''})), ...numbersOf(line).filter(key => !given.includes(key)).map(key => {
        const owner = owners.get(key);
        return {key, owner: owner && (owner.many || owner.number !== line.number) ? owner.code : ''};
      })];
    }});
  }
  const placeOf = (code, line) => {
    const place = read.get(code);
    return place ? {site: place.site, punches: place.punches, keys: place.keysOf(line), data: daysBetween(line.window.start.slice(0, 10), line.window.end.slice(0, 10)).some(d => place.dataDays.has(d))} : null;
  };
  return lines.map(line => ({...line, punch: punchOfLine(line.window, placeOf(line.workCode, line), placeOf(line.homeCode, line))}));
}

/** The duty's own times, in the order the Trip card page takes them; with none, the whole date. */
export function dutyWindows(report, key) {
  const own = new Map(), shift = new Map(), batch = new Map();
  const shiftKey = d => JSON.stringify([key(d.siteKey || d.site), d.date, d.shift]);
  const dutyId = d => JSON.stringify([shiftKey(d), text(d.employeeId).toUpperCase()]);
  const ok = w => stamp(w.start) < stamp(w.end);
  for (const p of report.performance || []) if (p && ok(p)) { own.set(dutyId(p), p); if (!shift.has(shiftKey(p))) shift.set(shiftKey(p), p); }
  for (const s of report.attendanceShifts || []) if (s && ok(s)) batch.set(shiftKey(s), s);
  return duty => {
    const t = duty.hrTimes;
    if (t && /^\d{2}:\d{2}$/.test(text(t.start)) && /^\d{2}:\d{2}$/.test(text(t.end))) return {start: `${duty.date} ${t.start}`, end: `${t.end < t.start ? dayAfter(duty.date, 1) : duty.date} ${t.end}`};
    const w = own.get(dutyId(duty)) || batch.get(shiftKey(duty)) || shift.get(shiftKey(duty));
    return w ? {start: at(stamp(w.start)), end: at(stamp(w.end))} : {start: `${duty.date} 00:00`, end: `${duty.date} 23:59`};
  };
}

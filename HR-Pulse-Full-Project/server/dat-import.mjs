/* Manual Biometric from .DAT files (owner, 28 Nov 2026): Attendance Management › Biometric Attendance › Manual Biometric.
   HR downloads a machine's attlog .DAT by USB (named like 3_attlog.dat) and imports it here, one machine at a time.
   The browser reads the file (src/datFile.ts) and sends its punches in batches; the server keeps every punch exactly as
   the file holds it (to the second, with its In/Out key) in hr_dat_punches, once, however often a file is imported.
   Attendance is calculated from those punches with the working-hours rules (attendance-register.mjs, manual: true).

   GET  attendance/dat/machines?site=                      → {site, machines:[{key,machineNo,name,punches,firstPunch,lastPunch}]}
   POST attendance/dat/machines {site,machineNo,name}       → the machine, added or renamed
   POST attendance/dat/check {site,machineNo,from,to,ids}   → what an import would do: the machine, punches already held
                                                             for it in those dates, and who each machine user ID is
   POST attendance/dat/import {site,machineNo,fileName,rows,importId?,fileLines,skipped,final}
                                                           → {importId,received,added}; up to MAX_DAT_ROWS rows per call
   GET  attendance/dat/imports?site=                        → {imports:[…]} newest first
   POST attendance/dat/imports/:id/delete {site,confirmation} → permanently remove that import and its owned punches
   GET  attendance/dat/locks?site=&from=&to=                → locked manual-attendance days in the range
   POST attendance/dat/lock {site,days}                     → lock server-calculated attendance for those days
   POST attendance/dat/unlock {site,days}                   → remove locks, retaining imported punches
   POST attendance/dat/delete-all {site,days,confirmation}  → remove locks and imported punches for those days
   GET  attendance/dat/register?site=&from=&to=             → every person's days by the DAT final rules (dat-rules.mjs),
                                                             plus the Unknown ID list (Rule 8) */
import {workingHoursNumber} from './working-hours.mjs';
import {isIn,isOut,rateDays,totals,exemptDay} from './dat-rules.mjs';
import {exceptionRanges,rangesFor,exemptOn} from './biometric-exceptions.mjs';
import {employeeNumber} from './employee-number.mjs';
import {createRectification} from './dat-rectification.mjs';
import {datRegisterWorkingHours,joinedDatPeople} from './dat-people.mjs';
import {createOtpRoutes} from './dat-otp-routes.mjs';
import {createDeputation,readDeputations,deputationOn} from './dat-deputation.mjs';
import {createMachineMaster} from './dat-machine-master.mjs';
import {loadHrCalendar} from './attendance-register.mjs';
import {hierarchyRecipients, queueTelegram, mainBotConnected} from './telegram.mjs';
import {trialSite} from './trial-access.mjs';
import {hrSiteCode} from './mis-site-move.mjs';
import {RECTIFICATION_OTP_DIRECTORS} from './site-staff-routing.mjs';
import {DUTIES_A_MONTH, MARKS, PUNCH_MARKS_OFF, RATING_START, overallScore, rateMonth, ratingMonths} from './attendance-rating.mjs';

export const MAX_DAT_ROWS = 2000, MAX_DAT_IDS = 5000, MAX_DAT_DAYS = 31, DAT_READ_DAYS = 7;
export const DAT_PUNCHES = 'hr_dat_punches';
/** NCL's .DAT files (Jayant, Dudhichua) identify a person by A-Form No.; WCL's by the Employee ID number. */
export const usesAForm = siteName => /^(?:jayant|dudhichua)\b/i.test(String(siteName || '').trim());
/** One reporting key for machine IDs that name the same person. WCL uses the employee number (CMPL/CMLL/case/zeros
    are presentation); NCL uses the case- and separator-insensitive A-Form number. Unknown non-numeric WCL IDs only
    merge by case, so unrelated machine IDs are never guessed to be one person. Raw punches stay unchanged for audit. */
export const canonicalDatBiometricId = (value, aForm = false) => {
  const raw = String(value ?? '').trim();
  if (aForm) return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return employeeNumber(raw) || raw.toUpperCase();
};
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/** Keep every punch query below the database's five-second statement limit on large sites such as Jayant. */
export function datReadWindows(from, to, days = DAT_READ_DAYS) {
  const end = dayAfter(to, 2), windows = [];
  for (let start = dayAfter(from, -1); start < end;) {
    const next = dayAfter(start, days), toExclusive = next < end ? next : end;
    windows.push({from: start, toExclusive}); start = toExclusive;
  }
  return windows;
}

/** A joined employee (the joining form: Active, Approved or Inactive) whose number no Employee Master line holds
    (owner, 16 Dec 2026, Majri OB: the map file's new joiners were only on their joining form, so no punch could reach
    them). Employee Master lists them so (employee-master-register.mjs joinedFrom); biometric attendance reads them the
    same way, never copied. `site` is a SQL text value: the joined employee's site must be that site (blank: any site). */
/** Who each machine user ID is in Employee Master, with the WORKING HOURS column as written (Rule 7: nothing inferred).
    matches: 0 not found, 1 found, 2+ on more than one line (shown as unknown: the system does not choose). */
export async function matchIds(db, site, ids, {maps = true} = {}) {
  if (!ids.length) return new Map();
  const aForm = usesAForm(site.name);
  const keys = [...new Set(ids.map(id => canonicalDatBiometricId(id, aForm)).filter(Boolean))];
  // Filter Employee Master to the requested keys before joining.  Jayant files can hold thousands of A-Form IDs;
  // rescanning the site's JSON-backed A-Form fields once per small batch made a 20-day attendance read time out.
  // This performs one site scan and reuses that result for the complete report.
  const {rows} = await db.query(aForm
    ? `WITH x AS (
         SELECT id,regexp_replace(upper(id),'[^A-Z0-9]','','g') AS match_key FROM unnest($1::text[]) AS x(id)
       ), f AS (
         SELECT e.id AS employee_id,regexp_replace(upper(coalesce(e.data->>'aFormNo','')),'[^A-Z0-9]','','g') AS match_key
         FROM hr_employee_master_register e
         WHERE e.site_id=$2 AND regexp_replace(upper(coalesce(e.data->>'aFormNo','')),'[^A-Z0-9]','','g')=ANY($3::text[])
         UNION
         SELECT e.id AS employee_id,regexp_replace(upper(coalesce(field->>1,'')),'[^A-Z0-9]','','g') AS match_key
         FROM hr_employee_master_register e
         CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.data->'sources')='array' THEN e.data->'sources' ELSE '[]'::jsonb END) source
         CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field
         WHERE e.site_id=$2 AND jsonb_typeof(field)='array'
          AND regexp_replace(upper(coalesce(field->>0,'')),'[^A-Z0-9]','','g') IN ('AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER')
          AND regexp_replace(upper(coalesce(field->>1,'')),'[^A-Z0-9]','','g')=ANY($3::text[])
       )
       , m AS (
         SELECT f.match_key,e.id AS employee_id,e.data->>'employeeId' AS code,e.name,coalesce(e.data->>'designation','') AS designation,
          coalesce(e.data->>'department','') AS department,${datRegisterWorkingHours('e')} AS working_hours
         FROM f JOIN hr_employee_master_register e ON e.id=f.employee_id
         UNION ALL
         -- A joined employee of this site by the A-Form No. of the joining form, when no Employee Master line of the site holds it.
         SELECT regexp_replace(upper(q.a_form),'[^A-Z0-9]','','g'),q.employee_id,q.code,q.name,q.designation,q.department,q.working_hours
         FROM (${joinedDatPeople('', '$2::uuid::text')}) q
         WHERE regexp_replace(upper(q.a_form),'[^A-Z0-9]','','g')=ANY($3::text[])
          AND NOT EXISTS (SELECT 1 FROM f WHERE f.match_key=regexp_replace(upper(q.a_form),'[^A-Z0-9]','','g'))
       )
       SELECT x.id AS biometric_id,m.employee_id,m.code,m.name,m.designation,m.department,m.working_hours,count(m.employee_id) OVER (PARTITION BY x.id) AS matches
       FROM x LEFT JOIN m ON m.match_key=x.match_key`
    : `WITH x AS (
         SELECT id,hr_employee_number(id) AS match_key FROM unnest($1::text[]) AS x(id)
       ), f AS (
         SELECT e.id AS employee_id,hr_employee_number(e.data->>'employeeId') AS match_key,e.data->>'employeeId' AS code,e.name,
          coalesce(e.data->>'designation','') AS designation,coalesce(e.data->>'department','') AS department,${datRegisterWorkingHours('e')} AS working_hours
         FROM hr_employee_master_register e
         WHERE hr_employee_number(e.data->>'employeeId')=ANY($2::text[])
         UNION ALL
         SELECT employee_id,number,code,name,designation,department,working_hours FROM (${joinedDatPeople('$2::text[]')}) j
       )
       SELECT x.id AS biometric_id,f.employee_id,f.code,f.name,f.designation,f.department,f.working_hours,count(f.employee_id) OVER (PARTITION BY x.id) AS matches
       FROM x LEFT JOIN f ON f.match_key=x.match_key`,
    aForm ? [ids, site.id, keys] : [ids, keys]);
  const lines = new Map();
  for (const r of rows) lines.set(r.biometric_id, [...(lines.get(r.biometric_id) || []), r]);
  // Owner, 6 Dec 2026: an ID on more than one Employee Master line can be linked to one of them for this site with a
  // Director's OTP (hr_dat_id_links, dat-rectification.mjs …/link). The link counts only while its line is still one of
  // the ID's lines; otherwise the ID is undecided again, as before.
  const linked = new Map(), keyOf = id => canonicalDatBiometricId(id, aForm);
  const twice = [...lines].filter(([, list]) => list.length > 1 && list[0].employee_id).map(([id]) => keyOf(id));
  if (site?.id && twice.length) for (const r of (await db.query('SELECT match_key,register_id FROM hr_dat_id_links WHERE site_id=$1 AND match_key=ANY($2::text[])',
    [site.id, [...new Set(twice)]])).rows) linked.set(r.match_key, String(r.register_id));
  const byId = new Map();
  for (const [id, list] of lines) {
    const chosen = list.length > 1 ? list.find(r => r.employee_id && String(r.employee_id) === linked.get(keyOf(id))) : undefined, r = chosen || list[0];
    byId.set(id, {biometricId: id, employeeId: r.employee_id ? String(r.employee_id) : '',
      employeeCode: r.code || '', name: r.name || '', designation: r.designation || '', department: r.department || '', workingHours: r.working_hours || '',
      matches: r.employee_id ? (chosen ? 1 : Number(r.matches) || 1) : 0, ...(chosen ? {linked: true} : {})});
  }
  return maps ? applyIdMaps(db, site, byId) : byId;
}

/** Machine ID map (owner, 16 Dec 2026, Majri OB): a machine user ID that is not the person's Employee ID (an A-Form No.
    enrolled at a WCL site, or a rejoiner's old ID) counts, on this site's machines only, as the Employee Master line the
    map names (hr_dat_id_maps, saved with the Directors' OTP in dat-rectification.mjs …/map). It wins over the number the
    ID would be read as, and over a link. A map whose line is gone or no longer at this site is not used. byId is keyed by
    the machine user ID as asked; a copy is returned when something is mapped, so a map shared by sites is never changed. */
export async function applyIdMaps(db, site, byId) {
  if (!site?.id || !byId.size) return byId;
  const aForm = usesAForm(site.name), keyOf = id => canonicalDatBiometricId(id, aForm);
  const keys = [...new Set([...byId.keys()].map(keyOf).filter(Boolean))];
  if (!keys.length) return byId;
  // The map's person is an Employee Master line of this site, or a joined employee of this site no line holds (joinedDatPeople).
  const rows = (await db.query(`SELECT m.match_key,coalesce(e.id,j.employee_id) AS employee_id,coalesce(e.data->>'employeeId',j.code) AS code,coalesce(e.name,j.name) AS name,
      coalesce(e.data->>'designation',j.designation,'') AS designation,coalesce(e.data->>'department',j.department,'') AS department,
      coalesce(nullif(${datRegisterWorkingHours('e')},''),j.working_hours,'') AS working_hours
    FROM hr_dat_id_maps m LEFT JOIN hr_employee_master_register e ON e.id=m.register_id AND e.site_id=m.site_id
    LEFT JOIN (${joinedDatPeople('', '$1::uuid::text')}) j ON e.id IS NULL AND j.employee_id=m.register_id
    WHERE m.site_id=$1::uuid AND m.match_key=ANY($2::text[]) AND (e.id IS NOT NULL OR j.employee_id IS NOT NULL)`, [site.id, keys]))?.rows || [];
  if (!rows.length) return byId;
  const mapped = new Map(rows.map(r => [r.match_key, r])), out = new Map(byId);
  for (const [id, was] of byId) {
    const r = mapped.get(keyOf(id));
    if (r) out.set(id, {biometricId: id, employeeId: String(r.employee_id), employeeCode: r.code || '', name: r.name || '', designation: r.designation || '',
      department: r.department || '', workingHours: r.working_hours || '', matches: 1, mapped: true,
      ...(was?.matches ? {readAs: was.matches > 1 ? 'on more than one line' : `${was.employeeCode} ${was.name}`.trim()} : {})});
  }
  return out;
}

/** Two machine IDs of one person at a site (the mapped old ID and, after re-enrolment, the new one) are one line: the
    groups' punches are joined under the person's own number, else the first mapped ID (owner, 16 Dec 2026). */
export function joinMappedGroups(groups, who) {
  const byPerson = new Map(), out = [];
  for (const group of groups) {
    const m = who.get(group.matchId);
    if (!m || m.matches !== 1 || !m.employeeId) { out.push(group); continue; }
    const held = byPerson.get(m.employeeId);
    if (!held) { byPerson.set(m.employeeId, group); out.push(group); continue; }
    const [keep, drop] = who.get(held.matchId)?.mapped && !m.mapped ? [group, held] : [held, group];
    for (const p of drop.list) {
      const same = `${p.device}|${p.at}|${p.key}`;
      if (!keep.seen.has(same)) { keep.seen.add(same); keep.list.push(p); }
    }
    keep.list.sort((a, b) => a.at.localeCompare(b.at));
    if (keep !== held) { out[out.indexOf(held)] = keep; byPerson.set(m.employeeId, keep); }
  }
  return out;
}

/** Every Employee Master line that a machine user ID matches, the way matchIds compares it (for the Link to employee choice). */
export async function idCandidates(db, site, id) {
  const aForm = usesAForm(site.name), key = canonicalDatBiometricId(id, aForm);
  if (!key) return {key: '', lines: []};
  const {rows} = await db.query(aForm
    ? `SELECT DISTINCT e.id,e.site_name,e.name,e.data->>'employeeId' AS code,coalesce(e.data->>'designation','') AS designation,
        coalesce(e.data->>'department','') AS department,${datRegisterWorkingHours('e')} AS working_hours,coalesce(e.data->>'status','') AS status
       FROM hr_employee_master_register e
       LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.data->'sources')='array' THEN e.data->'sources' ELSE '[]'::jsonb END) source ON true
       LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field ON true
       WHERE e.site_id=$1 AND (regexp_replace(upper(coalesce(e.data->>'aFormNo','')),'[^A-Z0-9]','','g')=$2
        OR (jsonb_typeof(field)='array' AND regexp_replace(upper(coalesce(field->>0,'')),'[^A-Z0-9]','','g') IN ('AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER')
         AND regexp_replace(upper(coalesce(field->>1,'')),'[^A-Z0-9]','','g')=$2))
       ORDER BY e.site_name,e.name`
    : `SELECT e.id,e.site_name,e.name,e.data->>'employeeId' AS code,coalesce(e.data->>'designation','') AS designation,
        coalesce(e.data->>'department','') AS department,${datRegisterWorkingHours('e')} AS working_hours,coalesce(e.data->>'status','') AS status
       FROM hr_employee_master_register e WHERE hr_employee_number(e.data->>'employeeId')=$1 ORDER BY e.site_name,e.name`,
    aForm ? [site.id, key] : [key]);
  return {key, lines: rows.map(r => ({registerId: String(r.id), code: r.code || '', name: r.name || '', site: r.site_name || '', designation: r.designation,
    department: r.department, workingHours: r.working_hours, status: r.status}))};
}
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const DAY = /^\d{4}-\d{2}-\d{2}$/, STAMP = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
const ID = /^[A-Za-z0-9_.-]{1,24}$/, CODE = /^\d{0,3}$/;
export const validDay = value => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Site Master may call the same mine OB or OC. Parentheses and spacing are presentation-only. */
export const datSiteKey = value => clean(value, 200).toLowerCase().replace(/[()]/g, ' ')
  .replace(/\bgouri\b/g, 'gauri').replace(/\bpouni\b/g, 'pauni')
  .replace(/\b(?:ob|oc)\b/g, 'oc').replace(/\s+/g, ' ').trim()
  .replace(/^dh?optala oc(?: 2nd)?$/, 'wcl-dhoptala')
  .replace(/^gauri pauni oc(?: 2nd)?$/, 'wcl-gauri');
const datSiteBaseKey = value => datSiteKey(value).replace(/\s+2nd$/, '');

/** Resolve an imported site label without guessing when more than one active Site Master row could match it. */
export function resolveDatSite(sites, value) {
  const typed = clean(value, 200), raw = typed.toLowerCase();
  const exact = sites.find(site => clean(site?.name, 200).toLowerCase() === raw);
  if (exact) return exact;
  const coded = sites.filter(site => datSiteKey(site?.code) === datSiteKey(typed));
  if (coded.length === 1) return coded[0];
  const keyed = sites.filter(site => datSiteKey(site?.name) === datSiteKey(typed));
  if (keyed.length === 1) return keyed[0];
  if (keyed.length > 1) return null;
  const based = sites.filter(site => datSiteBaseKey(site?.name) === datSiteBaseKey(typed));
  if (based.length === 1) return based[0];
  if (based.length > 1) return null;
  // The two offices: the screen sends the name it shows ("Chandrapur Head Office"), Site Master may hold another ("Chandrapur HO").
  const office = Object.keys(OFFICE_NAMES).find(code => OFFICE_NAMES[code].includes(officeKey(typed)));
  const offices = office ? sites.filter(site => String(site?.code || '').toUpperCase() === office) : [];
  return offices.length === 1 ? offices[0] : null;
}
const officeKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Keep these the same as the offices of src/siteNames.ts.
const OFFICE_NAMES = {
  'CMLL-HO': ['Chandrapur Head Office', 'Chandrapur HO', 'Head Office', 'Head Office, Chandrapur', 'CMLL-HO'].map(officeKey),
  'CMLL-CO': ['Nagpur Corporate Office', 'Nagpur CO', 'Nagpur Office', 'Corporate Office', 'CMLL-CO'].map(officeKey),
};

/** The machine no. (Device ID) set on the machine: 1 to 999. */
export function machineNumber(value) {
  const no = Number(String(value ?? '').trim());
  if (!Number.isInteger(no) || no < 1 || no > 999) fail('Machine no. is the Device ID on the machine: a number from 1 to 999.');
  return no;
}
export const machineKey = (siteId, no) => `${siteId}:${no}`;

/** One punch as the browser sends it, checked again here: machine user ID, time to the second, verify and In/Out codes. */
export function cleanPunch(row, index) {
  const biometricId = String(row?.biometricId ?? '').trim(), punchedAt = String(row?.punchedAt ?? ''), verify = String(row?.verify ?? ''), punchType = String(row?.punchType ?? '');
  const at = STAMP.exec(punchedAt);
  if (!ID.test(biometricId)) fail(`Punch ${index + 1}: invalid machine user ID.`);
  if (!at || !validDay(at[1])) fail(`Punch ${index + 1}: the time must be YYYY-MM-DD HH:MM:SS.`);
  if (!CODE.test(verify)) fail(`Punch ${index + 1}: invalid verify code.`);
  if (!isIn(punchType) && !isOut(punchType)) fail(`Punch ${index + 1}: the key must be 0 or 4 (In), 1 or 5 (Out).`);
  return {biometricId, punchedAt, verify, punchType};
}

export function createDatImport(pool, {today, canManage=()=>false}) {
  const tx = async fn => { const db = await pool.connect(); try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); } };
  const audit = (db, actor, action, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'attendance',NULL,$3)", [actor, action, detail]);

  /** The active site by its name. Every authenticated HR login may import and read DAT attendance for every active site. */
  async function findSite(db, name) {
    const siteName = clean(name, 200);
    if (!siteName) fail('Choose a site.');
    let site = (await db.query(`SELECT id,name,data->>'siteType' AS site_type FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED')
      AND lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim($1),'[[:space:]]+',' ','g'))
      ORDER BY name LIMIT 1`, [siteName])).rows[0];
    if (!site) {
      const activeSites = (await db.query(`SELECT id,code,name,data->>'siteType' AS site_type FROM hr_records
        WHERE kind='sites' AND status IN ('ACTIVE','APPROVED') ORDER BY name`)).rows;
      site = resolveDatSite(activeSites, siteName);
    }
    if (!site) fail('This site is missing or inactive in Site Master.', 404);
    return {id: site.id, name: site.name, siteType: site.site_type || ''};
  }
  const selectedDays = input => {
    const days = [...new Set(Array.isArray(input?.days) ? input.days : [])].sort();
    if (!days.length || days.length > MAX_DAT_DAYS || days.some(day => !validDay(day))) fail(`Choose 1–${MAX_DAT_DAYS} valid dates.`);
    return days;
  };
  const machineRow = m => ({key: m.machine_key, machineNo: Number(m.machine_no), name: m.name || '', location: m.location || '', serialNo: m.serial_no || '', active: m.active !== false, punches: Number(m.punches) || 0,
    firstPunch: m.first_punch || '', lastPunch: m.last_punch || ''});
  const MACHINES = `SELECT d.machine_key,d.machine_no,d.name,d.location,d.serial_no,d.active,count(p.id)::int AS punches,
      to_char(min(p.punched_at),'YYYY-MM-DD HH24:MI') AS first_punch,to_char(max(p.punched_at),'YYYY-MM-DD HH24:MI') AS last_punch
     FROM hr_dat_machines d LEFT JOIN ${DAT_PUNCHES} p ON p.device_serial=d.machine_key
     WHERE d.site_id=$1 AND d.deleted_at IS NULL GROUP BY d.machine_key,d.machine_no,d.name,d.location,d.serial_no,d.active ORDER BY d.machine_no`;
  /** Machine Master (owner, 12 Dec 2026): a file is imported only for an Active machine of the site's Machine Master. */
  async function masterMachine(db, site, no) {
    const row = (await db.query('SELECT machine_key,machine_no,name,active FROM hr_dat_machines WHERE machine_key=$1 AND deleted_at IS NULL', [machineKey(site.id, no)])).rows[0];
    if (!row) fail(`Machine no. ${no} is not in Machine Master for ${site.name}. Add it in Machine Master first.`, 409);
    if (row.active === false) fail(`Machine no. ${no} is Inactive in Machine Master, so it takes no new file. Make it Active first.`, 409);
    return row;
  }
  /** The older quick add by machine no. and name (POST dat/machines); a name typed later renames it. */
  async function ensureMachine(db, site, no, name, actor) {
    const key = machineKey(site.id, no), typed = clean(name);
    const row = (await db.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name,created_by) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(machine_key) DO UPDATE SET name=CASE WHEN $4<>'' THEN $4 ELSE hr_dat_machines.name END WHERE hr_dat_machines.deleted_at IS NULL
      RETURNING machine_key,machine_no,name,(xmax=0) AS added`, [key, site.id, no, typed, actor])).rows[0];
    if (!row) fail(`Machine no. ${no} was deleted from Machine Master for ${site.name}. Use another machine no.`, 409);
    if (row.added) await audit(db, actor, 'ADD_DAT_MACHINE', {site: site.name, machineNo: no, name: typed});
    return row;
  }

  // Rectification and Final Report (owner, 29 Nov 2026): dat-rectification.mjs.
  // Edit needs a Director's OTP: the site's Office HR (Approval Master › Hierarchy) asks; the OTP goes on CMLLHRBOT ('mt').
  const officeHr = async (db, siteName) => (await hierarchyRecipients(db, 'ohr', {site: trialSite(siteName)?.code || siteName})).map(r => r.actor);
  const notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt');
  // Approval Master › Rectification OTP: the Office HR and Directors saved per site; unsaved sites fall back to the Hierarchy.
  const otpRoutes = createOtpRoutes(pool, {tx, audit, hierarchyOfficeHr: officeHr, directors: RECTIFICATION_OTP_DIRECTORS, canManage});
  const rectification = createRectification(pool, {findSite, validDay, datRegister, matchIds, idCandidates, usesAForm, tx, audit, loadHrCalendar, today, maxDays: MAX_DAT_DAYS,
    otpRoute: otpRoutes.routeFor, notify, canManage});
  // Working at another site (owner, 8 Dec 2026): dat-deputation.mjs. Its OTP goes to the PM of the home site (14 Dec 2026).
  // By the site's code: "Jayant OB", "Dhoptala OC" and "Gauri Pauni OC" are not names the Hierarchy knows.
  const pmsOf = async (db, site) => {
    const pms = (await hierarchyRecipients(db, 'result', {site: trialSite(site.name)?.code || hrSiteCode(site.name) || site.name})).map(r => r.actor);
    const linked = pms.length ? await mainBotConnected(db, pms) : new Set();
    return pms.map(username => ({username, connected: linked.has(username)}));
  };
  const deputation = createDeputation(pool, {findSite, tx, audit, notify, routeOf: otpRoutes.routeFor, pmsOf, idCandidates, usesAForm, canonical: canonicalDatBiometricId, canManage, today});

  // Machine Master (owner, 12 Dec 2026): dat-machine-master.mjs.
  const machineMaster = createMachineMaster(pool, {findSite, machineNumber, machineKey, tx, audit});

  return async function datImport(profile, route, method, input, params) {
    if (route === 'dat/machine-master' || route.startsWith('dat/machine-master/')) return machineMaster(profile, route, method, input, params);
    if (route === 'dat/final' || route === 'dat/final/refresh' || route.startsWith('dat/rectification')) return rectification(profile, route, method, input, params);
    if (route === 'dat/otp-routes') return otpRoutes.api(profile, route, method, input);
    if (route === 'dat/deputation' || route.startsWith('dat/deputation/')) return deputation(profile, route, method, input, params);
    if (route === 'dat/locks' && method === 'GET') {
      const from = params.get('from'), to = params.get('to');
      if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid date range.');
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAT_DAYS) fail(`Choose up to ${MAX_DAT_DAYS} days.`);
      const site = await findSite(pool, params.get('site'));
      const {rows} = await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,punches,people,saved_by,saved_at
        FROM hr_manual_biometric_days WHERE site=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.name, from, to]);
      return {site: site.name, days: rows.map(row => ({day: row.day, punches: Number(row.punches) || 0, people: Number(row.people) || 0,
        savedBy: row.saved_by || '', savedAt: row.saved_at}))};
    }
    if (route === 'dat/lock' && method === 'POST') {
      const days = selectedDays(input);
      if (days.some(day => day >= today())) fail('Today is still running; manual attendance can be locked from yesterday back.');
      return tx(async db => {
        const site = await findSite(db, input?.site), register = await datRegister(db, site, days[0], days.at(-1));
        const counts = (await db.query(`SELECT to_char(p.punched_at,'YYYY-MM-DD') AS day,count(*)::int AS punches
          FROM ${DAT_PUNCHES} p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
          WHERE m.site_id=$1 AND p.punched_at::date=ANY($2::date[]) GROUP BY p.punched_at::date`, [site.id, days])).rows;
        const punches = new Map(counts.map(row => [row.day, Number(row.punches) || 0]));
        let locked = 0;
        for (const day of days) {
          const people = register.people.map(person => { const rated = person.days.filter(entry => entry.date === day); return {...person, days: rated, totals: totals(rated)}; });
          const snapshot = {...register, from: day, to: day, dates: [day], machines: register.machines.map(machine => ({...machine, days: machine.days.filter(value => value === day)})), people};
          locked += (await db.query(`INSERT INTO hr_manual_biometric_days(site,day,register,punches,people,saved_by)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(site,day) DO NOTHING`,
          [site.name, day, JSON.stringify(snapshot), punches.get(day) || 0, people.length, profile.actor])).rowCount || 0;
        }
        await audit(db, profile.actor, 'LOCK_DAT_ATTENDANCE', {site: site.name, days, locked});
        return {locked, days};
      });
    }
    if ((route === 'dat/unlock' || route === 'dat/delete-all') && method === 'POST') {
      if (!canManage(profile)) fail('Only an HR administrator can unlock or delete manual attendance.', 403);
      const days = selectedDays(input), deleting = route === 'dat/delete-all';
      if (deleting && input?.confirmation !== 'DELETE ALL') fail('Type DELETE ALL to confirm deletion.');
      return tx(async db => {
        const site = await findSite(db, input?.site);
        const result = deleting
          ? (await db.query(`WITH removed_locks AS (
              DELETE FROM hr_manual_biometric_days WHERE site=$1 AND day=ANY($2::date[]) RETURNING day
            ), removed_punches AS (
              DELETE FROM ${DAT_PUNCHES} p USING hr_dat_machines m
              WHERE p.device_serial=m.machine_key AND m.site_id=$3 AND p.punched_at::date=ANY($2::date[]) RETURNING p.id
            ) SELECT (SELECT count(*)::int FROM removed_locks) AS locks,(SELECT count(*)::int FROM removed_punches) AS punches`, [site.name, days, site.id])).rows[0]
          : (await db.query(`WITH removed AS (DELETE FROM hr_manual_biometric_days WHERE site=$1 AND day=ANY($2::date[]) RETURNING day)
              SELECT count(*)::int AS locks,0::int AS punches FROM removed`, [site.name, days])).rows[0];
        const locks = Number(result?.locks) || 0, punches = Number(result?.punches) || 0;
        await audit(db, profile.actor, deleting ? 'DELETE_DAT_ATTENDANCE' : 'UNLOCK_DAT_ATTENDANCE', {site: site.name, days, locks, punches});
        return {days, locks, punches};
      });
    }
    if (route === 'dat/machines' && method === 'GET') {
      const site = await findSite(pool, params.get('site'));
      return {site: site.name, machines: (await pool.query(MACHINES, [site.id])).rows.map(machineRow)};
    }
    if (route === 'dat/machines' && method === 'POST') {
      const no = machineNumber(input?.machineNo);
      return tx(async db => {
        const site = await findSite(db, input?.site);
        const row = await ensureMachine(db, site, no, input?.name, profile.actor);
        return {key: row.machine_key, machineNo: Number(row.machine_no), name: row.name || ''};
      });
    }
    if (route === 'dat/check' && method === 'POST') {
      const no = machineNumber(input?.machineNo), from = input?.from, to = input?.to, ids = input?.ids;
      if (!validDay(from) || !validDay(to) || to < from) fail('The file has no valid dates.');
      if (!Array.isArray(ids) || ids.length > MAX_DAT_IDS) fail(`A file can hold up to ${MAX_DAT_IDS} machine user IDs.`);
      const site = await findSite(pool, input?.site), key = machineKey(site.id, no);
      const wanted = [...new Set(ids.map(id => String(id ?? '').trim()))].filter(id => ID.test(id));
      const machine = (await pool.query('SELECT machine_key,machine_no,name,active FROM hr_dat_machines WHERE machine_key=$1 AND deleted_at IS NULL', [key])).rows[0];
      const held = (await pool.query(`SELECT count(*)::int AS n FROM ${DAT_PUNCHES} WHERE device_serial=$1 AND punched_at>=$2::date AND punched_at<$3::date+1`, [key, from, to])).rows[0]?.n || 0;
      const byId = await matchIds(pool, site, wanted), aForm = usesAForm(site.name);
      return {site: site.name, matchBy: aForm ? 'A-Form No.' : 'Employee ID',
        machine: machine ? {key, machineNo: no, name: machine.name || '', exists: true, active: machine.active !== false} : {key, machineNo: no, name: '', exists: false, active: false},
        alreadyHeld: held, people: wanted.map(id => { const m = byId.get(id); return m ? {biometricId: id, employeeCode: m.employeeCode, name: m.name, designation: m.designation, department: m.department, workingHours: m.workingHours, matches: m.matches}
          : {biometricId: id, employeeCode: '', name: '', designation: '', department: '', workingHours: '', matches: 0}; })};
    }
    if (route === 'dat/import' && method === 'POST') {
      const no = machineNumber(input?.machineNo), rows = input?.rows;
      const fileName = clean(input?.fileName, 200);
      if (!fileName) fail('The file name is missing.');
      if (!Array.isArray(rows) || rows.length > MAX_DAT_ROWS) fail(`Send 0–${MAX_DAT_ROWS} punches at a time.`);
      const punches = rows.map(cleanPunch);
      const importId = input?.importId == null ? null : Number(input.importId);
      if (importId !== null && !Number.isSafeInteger(importId)) fail('Invalid import.');
      return tx(async db => {
        const site = await findSite(db, input?.site), key = machineKey(site.id, no);
        const punchDays = [...new Set(punches.map(punch => punch.punchedAt.slice(0, 10)))];
        if (punchDays.length) {
          const locked = (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day FROM hr_manual_biometric_days
            WHERE site=$1 AND day=ANY($2::date[]) ORDER BY day`, [site.name, punchDays])).rows.map(row => row.day);
          if (locked.length) fail(`Manual attendance is locked for ${locked.join(', ')}. Unlock those dates before importing them again.`, 409);
        }
        let id = importId;
        if (id === null) {
          await masterMachine(db, site, no);
          id = (await db.query(`INSERT INTO hr_dat_imports(machine_key,site_id,site_name,file_name,file_lines,skipped_lines,imported_by)
            VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [key, site.id, site.name, fileName, Math.max(0, Number(input?.fileLines) || 0), Math.max(0, Number(input?.skipped) || 0), profile.actor])).rows[0].id;
        } else {
          const own = (await db.query('SELECT 1 FROM hr_dat_imports WHERE id=$1 AND machine_key=$2 AND imported_by=$3 AND NOT finished', [id, key, profile.actor])).rowCount;
          if (!own) fail('This import is finished or belongs to another machine. Start the import again.', 409);
        }
        const added = punches.length ? (await db.query(`INSERT INTO ${DAT_PUNCHES}(device_serial,biometric_id,punched_at,verify,punch_type,import_id)
          SELECT $1,x.b,x.t::timestamp,x.v,x.p,$6 FROM unnest($2::text[],$3::text[],$4::text[],$5::text[]) AS x(b,t,v,p)
          ON CONFLICT(device_serial,biometric_id,punched_at) DO NOTHING`,
          [key, punches.map(p => p.biometricId), punches.map(p => p.punchedAt), punches.map(p => p.verify), punches.map(p => p.punchType), id])).rowCount : 0;
        const days = punches.map(p => p.punchedAt.slice(0, 10)).sort();
        await db.query(`UPDATE hr_dat_imports SET received=received+$2,added=added+$3,
          from_day=least(from_day,$4::date),to_day=greatest(to_day,$5::date),finished=$6 WHERE id=$1`,
          [id, punches.length, added, days[0] || null, days.at(-1) || null, input?.final === true]);
        if (input?.final === true) {
          const done = (await db.query('SELECT received,added,from_day,to_day FROM hr_dat_imports WHERE id=$1', [id])).rows[0];
          await audit(db, profile.actor, 'IMPORT_DAT_FILE', {site: site.name, machineNo: no, fileName, received: done.received, added: done.added});
        }
        return {importId: String(id), received: punches.length, added};
      });
    }
    if (route === 'dat/imports' && method === 'GET') {
      const site = await findSite(pool, params.get('site'));
      const {rows} = await pool.query(`SELECT i.id,i.file_name,i.file_lines,i.skipped_lines,i.received,i.added,to_char(i.from_day,'YYYY-MM-DD') AS from_day,
          to_char(i.to_day,'YYYY-MM-DD') AS to_day,i.imported_by,i.imported_at,i.finished,m.machine_no,m.name
         FROM hr_dat_imports i JOIN hr_dat_machines m ON m.machine_key=i.machine_key
         WHERE i.site_id=$1 ORDER BY i.imported_at DESC LIMIT 200`, [site.id]);
      return {site: site.name, imports: rows.map(r => ({id: String(r.id), fileName: r.file_name, machineNo: Number(r.machine_no), machineName: r.name || '',
        fileLines: r.file_lines, skipped: r.skipped_lines, received: r.received, added: r.added, from: r.from_day || '', to: r.to_day || '',
        importedBy: r.imported_by, importedAt: r.imported_at, finished: r.finished}))};
    }
    const deleteImport = /^dat\/imports\/(\d+)\/delete$/.exec(route);
    if (deleteImport && method === 'POST') {
      if (input?.confirmation !== 'DELETE PERMANENTLY') fail('Type DELETE PERMANENTLY to remove this imported file.');
      const id = Number(deleteImport[1]);
      if (!Number.isSafeInteger(id)) fail('Invalid imported file.');
      return tx(async db => {
        const site = await findSite(db, input?.site);
        const imported = (await db.query(`SELECT i.id,i.file_name,i.from_day,i.to_day,i.received,i.added,m.machine_no,m.name AS machine_name
          FROM hr_dat_imports i JOIN hr_dat_machines m ON m.machine_key=i.machine_key
          WHERE i.id=$1 AND i.site_id=$2 FOR UPDATE`, [id, site.id])).rows[0];
        if (!imported) fail('This imported file no longer exists.', 404);
        if (imported.from_day && imported.to_day) {
          const locked = (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day FROM hr_manual_biometric_days
            WHERE site=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.name, imported.from_day, imported.to_day])).rows.map(row => row.day);
          if (locked.length) fail(`Attendance is locked for ${locked.join(', ')}. This imported file cannot be deleted.`, 409);
        }
        const punches = (await db.query(`WITH removed AS (DELETE FROM ${DAT_PUNCHES} WHERE import_id=$1 RETURNING 1)
          SELECT count(*)::int AS n FROM removed`, [id])).rows[0]?.n || 0;
        await db.query('DELETE FROM hr_dat_imports WHERE id=$1', [id]);
        await audit(db, profile.actor, 'DELETE_DAT_IMPORT', {site: site.name, importId: String(id), fileName: imported.file_name,
          machineNo: Number(imported.machine_no), machineName: imported.machine_name || '', received: Number(imported.received) || 0,
          added: Number(imported.added) || 0, punches});
        return {id: String(id), punches};
      });
    }
    if (route === 'dat/register' && method === 'GET') {
      const from = params.get('from'), to = params.get('to');
      if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid date range.');
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAT_DAYS) fail(`Choose up to ${MAX_DAT_DAYS} days.`);
      const site = await findSite(pool, params.get('site'));
      return datRegister(pool, site, from, to);
    }
    if (route === 'dat/person' && method === 'GET') {
      const site = await findSite(pool, params.get('site'));
      return datPerson(pool, site, params.get('id'), today());
    }
    fail('Not found', 404);
  };
}

/** The employee attendance card (owner, 1 Dec 2026): one person of the site, month by month from RATING_START to today, by
    the same final rules as the register; a locked Final Report day counts as locked. Rating rules: attendance-rating.mjs. */
export async function datPerson(db, site, id, today) {
  const raw = clean(id, 60), aForm = usesAForm(site.name), only = raw && !/^EX-/i.test(raw) ? canonicalDatBiometricId(raw, aForm) : '';
  if (!only) fail('Choose an employee with a machine user ID.');
  const months = [];
  let person = null;
  for (const m of ratingMonths(RATING_START, today)) {
    const reg = await datRegister(db, site, m.from, m.to, {only});
    const p = reg.people.find(x => canonicalDatBiometricId(x.biometricId, aForm) === only) || null;
    if (p) person = p;
    const siteDays = new Set(reg.machines.flatMap(x => x.days));
    // No punch of this person in the month: every date is A (the site's machines have punches) or DO (none).
    const days = p ? p.days : reg.dates.map(date => ({date, status: siteDays.has(date) ? 'A' : 'DO', tone: '', minutes: 0, calc: [], punches: [], duties: []}));
    months.push({...m, days, wh: p ? p.workingHours : null});
  }
  if (!person) fail('No punch of this machine user ID at this site since 1 Nov 2026.', 404);
  // Locked Final Report days (after HR's corrections), read once for all months by the person's Employee ID.
  let locked = [];
  try {
    locked = (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,status FROM hr_dat_final
      WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date AND employee_code=$4`, [site.id, months[0].from, months.at(-1).to, person.code])).rows;
  } catch (error) { if (error?.code !== '42P01') throw error; }
  const finalOf = new Map(locked.map(r => [r.day, r.status]));
  const out = months.map(({days, wh, ...m}) => {
    const shown = days.map(d => {
      const [inn, out] = d.duties?.length ? [d.duties[0].inTime, d.duties.at(-1).outTime] : d.punches?.length ? [d.punches[0].time + ' ' + d.punches[0].kind, ''] : ['', ''];
      return {date: d.date, status: d.status, tone: d.tone || '', minutes: d.minutes || 0, in: inn, out,
        ...(d.wrongKey ? {wrongKey: d.wrongKey} : {}), ...(d.onePunch ? {onePunch: d.onePunch} : {}), ...(d.exception ? {exception: true} : {}), final: finalOf.get(d.date) || ''};
    });
    return {...m, ...rateMonth({days: shown, wh: wh ?? person.workingHours, monthDays: m.monthDays}), days: shown};
  });
  return {site: site.name, person: {biometricId: person.biometricId, code: person.code, name: person.name, designation: person.designation,
    department: person.department, workingHours: person.workingHours}, start: RATING_START, today,
    rules: {dutiesAMonth: DUTIES_A_MONTH, marks: MARKS, punchMarksOff: PUNCH_MARKS_OFF}, months: out, score: overallScore(out)};
}

/** The employees of this site on the Biometric Exception Master in these dates, as Employee Master holds them now
    (one line each; a person on two lines, or no longer in Employee Master, is left out: the system does not choose). */
async function exceptionSitePeople(db, site, from, to) {
  let rows;
  try {
    rows = (await db.query(`SELECT x.employee_number AS number,min(e.id::text) AS id,min(e.data->>'employeeId') AS code,min(e.name) AS name,
        min(coalesce(e.data->>'designation','')) AS designation,min(coalesce(e.data->>'department','')) AS department,min(${datRegisterWorkingHours('e')}) AS working_hours
       FROM (SELECT DISTINCT employee_number FROM hr_biometric_exceptions WHERE site_id=$1 AND from_date<=$3::date AND (to_date IS NULL OR to_date>=$2::date)) x
       JOIN hr_employee_master_register e ON hr_employee_number(e.data->>'employeeId')=x.employee_number
       GROUP BY x.employee_number HAVING count(*)=1`, [site.id, from, to]))?.rows;
  } catch (error) {
    if (error?.code === '42P01') return [];
    throw error;
  }
  return (Array.isArray(rows) ? rows : []).map(r => ({number: r.number, id: String(r.id || ''), code: r.code || '', name: r.name || '', designation: r.designation || '',
    department: r.department || '', wh: workingHoursNumber(r.working_hours)}));
}

/** Rule 6 (owner, 6 Dec 2026): a day without a punch is A or DO by the person's main machine, the one with most of
    their punches in the dates. A stray punch on another machine (Deepak Kumar, A-Form 738, Dudhichua West OB: one
    punch on 374 on 13 Nov, then daily on 527, which has no log for 1–12 Nov) no longer turns 527's outage into A.
    Machines tied for most punches are all used, so a tie decides as before (A when any of them has punches). */
export function mainMachines(list, from, to) {
  const count = new Map();
  for (const p of list) if (p.at.slice(0, 10) >= from && p.at.slice(0, 10) <= to) count.set(p.device, (count.get(p.device) || 0) + 1);
  if (!count.size) for (const p of list) count.set(p.device, (count.get(p.device) || 0) + 1);
  const most = Math.max(0, ...count.values());
  return [...count].filter(([, n]) => n === most).map(([key]) => key);
}

/** The site's days from the imported punches, by the final rules. The punches are read from the day before the first date
    to the day after the last, so a night duty on the edge of the range pairs (Rule 2) and is counted on its In date only. */
export async function datRegister(db, site, from, to, {only = ''} = {}) {
  const dates = []; for (let d = from; d <= to; d = dayAfter(d, 1)) dates.push(d);
  const aForm = usesAForm(site.name);
  const machines = (await db.query('SELECT machine_key,machine_no,name FROM hr_dat_machines WHERE site_id=$1 ORDER BY machine_no', [site.id])).rows;
  const label = new Map(machines.map(m => [m.machine_key, m.name ? `${m.machine_no} · ${m.name}` : `Machine ${m.machine_no}`]));
  const keys = machines.map(m => m.machine_key);
  // Rule 6: the dates on which each machine has any punch at all.
  const machineDays = new Map();
  let punches = [];
  if (only && keys.length) {
    // One person (the employee attendance card, owner 1 Dec 2026): the machine days and the person's own machine IDs are read
    // as short lists, then only that person's punches, so a month of a large site stays a small read.
    const days = (await db.query(`SELECT DISTINCT device_serial,to_char(punched_at,'YYYY-MM-DD') AS day FROM ${DAT_PUNCHES}
      WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2`, [keys, from, to])).rows;
    for (const r of days) { const set = machineDays.get(r.device_serial) || new Set(); set.add(r.day); machineDays.set(r.device_serial, set); }
    const raw = (await db.query(`SELECT DISTINCT biometric_id FROM ${DAT_PUNCHES}
      WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2`, [keys, from, to])).rows;
    const own = raw.map(r => r.biometric_id).filter(id => canonicalDatBiometricId(id, aForm) === only);
    if (own.length) punches = (await db.query(`SELECT device_serial,biometric_id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,punch_type
       FROM ${DAT_PUNCHES} WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2 AND biometric_id=ANY($4::text[])
       ORDER BY biometric_id,punched_at`, [keys, from, to, own])).rows;
  } else if (!only) {
    // A whole month of Jayant can contain many thousands of rows. One large ordered statement exceeded PostgreSQL's
    // five-second statement limit and became the generic HTTP 500 shown to every user. Read bounded date windows and
    // restore the exact same global order in memory; attendance calculation and returned data remain unchanged.
    if (keys.length) for (const window of datReadWindows(from, to)) punches.push(...(await db.query(`SELECT device_serial,biometric_id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,punch_type
       FROM ${DAT_PUNCHES} WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date AND punched_at<$3::date
       ORDER BY biometric_id,punched_at`, [keys, window.from, window.toExclusive])).rows);
    punches.sort((a, b) => String(a.biometric_id).localeCompare(String(b.biometric_id), undefined, {numeric: true}) || String(a.at).localeCompare(String(b.at)));
    for (const p of punches) { const set = machineDays.get(p.device_serial) || new Set(); set.add(p.at.slice(0, 10)); machineDays.set(p.device_serial, set); }
  }
  // Working at another site (owner, 8 Dec 2026, dat-deputation.mjs). With no entry in force on these dates nothing below
  // changes. A punch of a deputed machine ID on this site's machines, on a date of the entry, belongs to the home site:
  // it is left out here (the machine still counts as working that day, Rule 6). And a person of this site working at
  // another site gets the punches of his machine ID there, on the dates of the entry, as his own.
  // An entry with no machine ID (a driver or operator on trip cards, 17 Dec 2026) moves no punch: it is not read here.
  const deputations = (await readDeputations(db, dayAfter(from, -1), dayAfter(to, 1))).filter(d => d.matchKey);
  const away = deputations.filter(d => d.workSiteId === String(site.id)), coming = deputations.filter(d => d.homeSiteId === String(site.id));
  const deputedOut = new Map(away.map(d => [d.id, {code: d.code, name: d.name, homeSite: d.homeSite, machineId: d.machineId, from: d.from, to: d.to, punches: 0}]));
  if (away.length) punches = punches.filter(p => {
    const day = p.at.slice(0, 10), d = deputationOn(away, canonicalDatBiometricId(p.biometric_id, aForm), day);
    if (d && day >= from && day <= to) deputedOut.get(d.id).punches++;
    return !d;
  });
  const incoming = new Map(), otherMachineDays = new Map();
  for (const workSiteId of [...new Set(coming.map(d => d.workSiteId))]) {
    const list = coming.filter(d => d.workSiteId === workSiteId), workSite = list[0].workSite, workAForm = usesAForm(workSite);
    const theirs = (await db.query('SELECT machine_key,machine_no,name FROM hr_dat_machines WHERE site_id=$1 ORDER BY machine_no', [workSiteId])).rows;
    if (!theirs.length) continue;
    const theirKeys = theirs.map(m => m.machine_key);
    const theirLabel = new Map(theirs.map(m => [m.machine_key, `${workSite} · ${m.name ? `${m.machine_no} · ${m.name}` : `Machine ${m.machine_no}`}`]));
    const raw = (await db.query(`SELECT DISTINCT biometric_id FROM ${DAT_PUNCHES}
      WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2`, [theirKeys, from, to])).rows;
    const ownIds = raw.map(r => r.biometric_id).filter(id => list.some(d => d.matchKey && d.matchKey === canonicalDatBiometricId(id, workAForm)));
    if (!ownIds.length) continue;
    const rows = (await db.query(`SELECT device_serial,biometric_id,to_char(punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,punch_type
       FROM ${DAT_PUNCHES} WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2 AND biometric_id=ANY($4::text[])
       ORDER BY biometric_id,punched_at`, [theirKeys, from, to, ownIds])).rows;
    for (const p of rows) {
      const d = deputationOn(list, canonicalDatBiometricId(p.biometric_id, workAForm), p.at.slice(0, 10));
      if (!d) continue;
      const held = incoming.get(d.id) || incoming.set(d.id, {d, list: []}).get(d.id);
      held.list.push({at: p.at, key: p.punch_type, machine: theirLabel.get(p.device_serial) || p.device_serial, device: p.device_serial, otherSite: workSite});
    }
    // Rule 6 on the work site's machines, for these people only (the site's own machine days stay as they are).
    const days = (await db.query(`SELECT DISTINCT device_serial,to_char(punched_at,'YYYY-MM-DD') AS day FROM ${DAT_PUNCHES}
      WHERE device_serial=ANY($1::text[]) AND punched_at>=$2::date-1 AND punched_at<$3::date+2`, [theirKeys, from, to])).rows;
    for (const r of days) { const set = otherMachineDays.get(r.device_serial) || new Set(); set.add(r.day); otherMachineDays.set(r.device_serial, set); }
  }
  const byId = new Map();
  for (const p of punches) {
    const matchId = canonicalDatBiometricId(p.biometric_id, aForm), held = byId.get(matchId) || {matchId, biometricId: p.biometric_id, list: [], seen: new Set()};
    // An alias can repeat the exact same machine punch. It is one physical punch in the report, while both raw rows
    // remain in hr_dat_punches for audit and imported-file reconciliation.
    const same = `${p.device_serial}|${p.at}|${p.punch_type}`;
    if (!held.seen.has(same)) { held.seen.add(same); held.list.push({at: p.at, key: p.punch_type, machine: label.get(p.device_serial) || p.device_serial, device: p.device_serial}); }
    byId.set(matchId, held);
  }
  // Only IDs that punched inside the dates are listed (a punch read only for pairing on the edge days does not list anyone).
  const who = new Map();
  const ids = await (async () => {
    const inDates = [...byId.values()].filter(group => group.list.some(p => p.at.slice(0, 10) >= from && p.at.slice(0, 10) <= to));
    for (const [key, m] of await matchIds(db, site, inDates.map(group => group.matchId))) who.set(key, m);
    return joinMappedGroups(inDates, who);
  })();
  // Working at another site: the punches brought from the work site join the person's own line here (found by the
  // Employee Master line, never by the machine ID, which belongs to the work site). A person with no punch here gets a
  // line of his own, keyed by his Employee ID. On the employee attendance card (only) they join only the person read.
  const deputedTo = new Map();
  const inDates = list => list.some(p => p.at.slice(0, 10) >= from && p.at.slice(0, 10) <= to);
  for (const {d, list} of incoming.values()) {
    const isHim = key => { const m = who.get(key); return m?.matches === 1 && m.employeeId === d.registerId; };
    let group = ids.find(g => isHim(g.matchId));
    if (!group) {
      if (only || !inDates(list)) continue;
      let key = canonicalDatBiometricId(d.code, aForm);
      // The key is someone else's here (or unknown): keep him apart rather than mix two people.
      if (!key || (who.has(key) && !isHim(key))) key = 'DEP:' + d.registerId;
      group = byId.get(key) || {matchId: key, biometricId: d.code, list: [], seen: new Set()};
      byId.set(key, group);
      if (!ids.includes(group)) ids.push(group);
      who.set(key, {biometricId: group.biometricId, employeeId: d.registerId, employeeCode: d.code, name: d.name, designation: d.designation, department: d.department,
        workingHours: d.workingHours, matches: 1});
    }
    for (const p of list) {
      const same = `${p.device}|${p.at}|${p.key}`;
      if (!group.seen.has(same)) { group.seen.add(same); group.list.push(p); }
    }
    group.list.sort((a, b) => a.at.localeCompare(b.at));
    (deputedTo.get(d.registerId) || deputedTo.set(d.registerId, []).get(d.registerId)).push({site: d.workSite, machineId: d.machineId, from: d.from, to: d.to});
  }
  // Biometric Exception Master: a listed day is P with no punch asked (exemptDay), for whoever is on the list in these dates.
  const exceptions = await exceptionRanges(db, from, to);
  const listed = (code, days) => { const ranges = rangesFor(exceptions, code); return ranges.length ? days.map(d => exemptOn(ranges, d.date) ? exemptDay(d) : d) : days; };
  const people = [], unknown = [];
  for (const group of ids) {
    const {list, biometricId: id, matchId} = group, m = who.get(matchId), inRange = list.filter(p => p.at.slice(0, 10) >= from && p.at.slice(0, 10) <= to).length;
    // Rule 8: not in Employee Master (or on two lines of it): listed apart with the punch count, no status.
    if (!m || m.matches !== 1) { unknown.push({biometricId: id, punches: inRange, lines: m?.matches || 0, reason: m?.matches > 1 ? 'On more than one Employee Master line' : 'Not in Employee Master',
      machines: [...new Set(list.map(p => p.machine))]}); continue; }
    const days = new Set(), deputed = deputedTo.get(m.employeeId);
    if (!deputed) for (const key of mainMachines(list, from, to)) for (const d of machineDays.get(key) || []) days.add(d);
    else {
      // Rule 6 for a person working at another site: on the dates of the entry by his main machine there, on the other
      // dates by his main machine here (any machine of this site when he has no punch here).
      const inEntry = day => deputed.some(e => e.from <= day && day <= e.to);
      const there = list.filter(p => p.otherSite), here = list.filter(p => !p.otherSite);
      for (const key of there.length ? mainMachines(there, from, to) : []) for (const d of otherMachineDays.get(key) || []) if (inEntry(d)) days.add(d);
      for (const key of here.length ? mainMachines(here, from, to) : keys) for (const d of machineDays.get(key) || []) if (!inEntry(d)) days.add(d);
    }
    const wh = workingHoursNumber(m.workingHours);
    const rated = listed(m.employeeCode, rateDays({punches: list, dates, wh, machineDays: days}));
    people.push({id: m.employeeId, biometricId: id, code: m.employeeCode, name: m.name, designation: m.designation, department: m.department,
      workingHours: wh, machines: [...new Set(list.map(p => p.machine))], days: rated, totals: totals(rated), ...(deputed ? {deputed} : {})});
  }
  // A listed employee of this site who did not punch in these dates is on the sheet too: P on the listed days, and on the
  // other days A (the site's machines have punches) or DO (none), as Rule 6 says. Their line has no machine user ID.
  if (exceptions.size && !only) {
    const have = new Set(people.map(p => employeeNumber(p.code)).filter(Boolean));
    const absent = (await exceptionSitePeople(db, site, from, to)).filter(e => !have.has(e.number));
    const siteDays = new Set(); for (const set of machineDays.values()) for (const d of set) siteDays.add(d);
    for (const e of absent) {
      const rated = listed(e.code, rateDays({punches: [], dates, wh: e.wh, machineDays: siteDays}));
      people.push({id: e.id, biometricId: 'EX-' + e.code, code: e.code, name: e.name, designation: e.designation, department: e.department,
        workingHours: e.wh, machines: [], noPunch: true, days: rated, totals: totals(rated)});
    }
  }
  people.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  unknown.sort((a, b) => a.biometricId.localeCompare(b.biometricId, undefined, {numeric: true}));
  return {site: site.name, from, to, dates, machines: machines.map(m => ({key: m.machine_key, machineNo: Number(m.machine_no), name: m.name || '',
    days: [...(machineDays.get(m.machine_key) || [])].filter(d => d >= from && d <= to).sort()})), people, unknown,
    ...(deputedOut.size ? {deputedOut: [...deputedOut.values()].sort((a, b) => a.code.localeCompare(b.code))} : {})};
}

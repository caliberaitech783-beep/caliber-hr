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
   GET  attendance/dat/register?site=&from=&to=             → the site register from the imported punches */
import {siteAccessMessage,siteIds} from './scope.mjs';
import {DAT_PUNCHES,loadSiteRegister,nclAFormRows,usesAForm} from './attendance-register.mjs';

export const MAX_DAT_ROWS = 2000, MAX_DAT_IDS = 5000, MAX_DAT_DAYS = 31;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const DAY = /^\d{4}-\d{2}-\d{2}$/, STAMP = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
const ID = /^[A-Za-z0-9_.-]{1,24}$/, CODE = /^\d{0,3}$/;
export const validDay = value => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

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
  if (!CODE.test(verify) || !CODE.test(punchType)) fail(`Punch ${index + 1}: invalid verify or In/Out code.`);
  return {biometricId, punchedAt, verify, punchType};
}

export function createDatImport(pool, {today}) {
  const tx = async fn => { const db = await pool.connect(); try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); } };
  const audit = (db, actor, action, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'attendance',NULL,$3)", [actor, action, detail]);

  /** The site by its name, inside the login's sites. */
  async function findSite(db, name, profile) {
    const siteName = clean(name, 200);
    if (!siteName) fail('Choose a site.');
    const sites = await siteIds(db, profile);
    const site = (await db.query(`SELECT id,name,data->>'siteType' AS site_type FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED')
      AND lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim($1),'[[:space:]]+',' ','g'))
      AND ($2::uuid[] IS NULL OR id=ANY($2::uuid[])) ORDER BY name LIMIT 1`, [siteName, sites])).rows[0];
    if (!site) fail(siteAccessMessage(profile), 403);
    return {id: site.id, name: site.name, siteType: site.site_type || ''};
  }
  const machineRow = m => ({key: m.machine_key, machineNo: Number(m.machine_no), name: m.name || '', punches: Number(m.punches) || 0,
    firstPunch: m.first_punch || '', lastPunch: m.last_punch || ''});
  const MACHINES = `SELECT d.machine_key,d.machine_no,d.name,count(p.id)::int AS punches,
      to_char(min(p.punched_at),'YYYY-MM-DD HH24:MI') AS first_punch,to_char(max(p.punched_at),'YYYY-MM-DD HH24:MI') AS last_punch
     FROM hr_dat_machines d LEFT JOIN ${DAT_PUNCHES} p ON p.device_serial=d.machine_key
     WHERE d.site_id=$1 GROUP BY d.machine_key,d.machine_no,d.name ORDER BY d.machine_no`;
  /** The machine, added the first time a file of it is imported; a name typed later renames it. */
  async function ensureMachine(db, site, no, name, actor) {
    const key = machineKey(site.id, no), typed = clean(name);
    const row = (await db.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name,created_by) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(machine_key) DO UPDATE SET name=CASE WHEN $4<>'' THEN $4 ELSE hr_dat_machines.name END
      RETURNING machine_key,machine_no,name,(xmax=0) AS added`, [key, site.id, no, typed, actor])).rows[0];
    if (row.added) await audit(db, actor, 'ADD_DAT_MACHINE', {site: site.name, machineNo: no, name: typed});
    return row;
  }

  return async function datImport(profile, route, method, input, params) {
    if (route === 'dat/machines' && method === 'GET') {
      const site = await findSite(pool, params.get('site'), profile);
      return {site: site.name, machines: (await pool.query(MACHINES, [site.id])).rows.map(machineRow)};
    }
    if (route === 'dat/machines' && method === 'POST') {
      const no = machineNumber(input?.machineNo);
      return tx(async db => {
        const site = await findSite(db, input?.site, profile);
        const row = await ensureMachine(db, site, no, input?.name, profile.actor);
        return {key: row.machine_key, machineNo: Number(row.machine_no), name: row.name || ''};
      });
    }
    if (route === 'dat/check' && method === 'POST') {
      const no = machineNumber(input?.machineNo), from = input?.from, to = input?.to, ids = input?.ids;
      if (!validDay(from) || !validDay(to) || to < from) fail('The file has no valid dates.');
      if (!Array.isArray(ids) || ids.length > MAX_DAT_IDS) fail(`A file can hold up to ${MAX_DAT_IDS} machine user IDs.`);
      const site = await findSite(pool, input?.site, profile), key = machineKey(site.id, no);
      const wanted = [...new Set(ids.map(id => String(id ?? '').trim()))].filter(id => ID.test(id));
      const machine = (await pool.query('SELECT machine_key,machine_no,name FROM hr_dat_machines WHERE machine_key=$1', [key])).rows[0];
      const held = (await pool.query(`SELECT count(*)::int AS n FROM ${DAT_PUNCHES} WHERE device_serial=$1 AND punched_at>=$2::date AND punched_at<$3::date+1`, [key, from, to])).rows[0]?.n || 0;
      // Who each ID is: WCL by the Employee ID number, NCL (Jayant, Dudhichua) by A-Form No. at this site.
      const aForm = usesAForm(site.name);
      const people = wanted.length ? (await pool.query(aForm
        ? `WITH f AS (${nclAFormRows('AND e.site_id=$2')}) SELECT x.id AS biometric_id,e.data->>'employeeId' AS code,e.name,
            coalesce(e.data->>'designation','') AS designation,coalesce(e.data->>'department','') AS department,count(*) OVER (PARTITION BY x.id) AS matches
           FROM unnest($1::text[]) AS x(id) LEFT JOIN f ON f.a_form=regexp_replace(upper(x.id),'[^A-Z0-9]','','g')
           LEFT JOIN hr_employee_master_register e ON e.id=f.employee_id`
        : `SELECT x.id AS biometric_id,e.data->>'employeeId' AS code,e.name,coalesce(e.data->>'designation','') AS designation,
            coalesce(e.data->>'department','') AS department,count(e.id) OVER (PARTITION BY x.id) AS matches
           FROM unnest($1::text[]) AS x(id)
           LEFT JOIN hr_employee_master_register e ON hr_employee_number(e.data->>'employeeId')=hr_employee_number(x.id) AND hr_employee_number(x.id)<>''`,
        aForm ? [wanted, site.id] : [wanted])).rows : [];
      const byId = new Map();
      for (const r of people) {
        const seen = byId.get(r.biometric_id);
        if (!seen) byId.set(r.biometric_id, {biometricId: r.biometric_id, employeeCode: r.code || '', name: r.name || '', designation: r.designation || '', department: r.department || '', matches: r.code ? Number(r.matches) || 1 : 0});
      }
      return {site: site.name, matchBy: aForm ? 'A-Form No.' : 'Employee ID',
        machine: machine ? {key, machineNo: no, name: machine.name || '', exists: true} : {key, machineNo: no, name: '', exists: false},
        alreadyHeld: held, people: wanted.map(id => byId.get(id) || {biometricId: id, employeeCode: '', name: '', designation: '', department: '', matches: 0})};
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
        const site = await findSite(db, input?.site, profile), key = machineKey(site.id, no);
        let id = importId;
        if (id === null) {
          await ensureMachine(db, site, no, input?.machineName, profile.actor);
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
      const site = await findSite(pool, params.get('site'), profile);
      const {rows} = await pool.query(`SELECT i.id,i.file_name,i.file_lines,i.skipped_lines,i.received,i.added,to_char(i.from_day,'YYYY-MM-DD') AS from_day,
          to_char(i.to_day,'YYYY-MM-DD') AS to_day,i.imported_by,i.imported_at,i.finished,m.machine_no,m.name
         FROM hr_dat_imports i JOIN hr_dat_machines m ON m.machine_key=i.machine_key
         WHERE i.site_id=$1 ORDER BY i.imported_at DESC LIMIT 200`, [site.id]);
      return {site: site.name, imports: rows.map(r => ({id: String(r.id), fileName: r.file_name, machineNo: Number(r.machine_no), machineName: r.name || '',
        fileLines: r.file_lines, skipped: r.skipped_lines, received: r.received, added: r.added, from: r.from_day || '', to: r.to_day || '',
        importedBy: r.imported_by, importedAt: r.imported_at, finished: r.finished}))};
    }
    if (route === 'dat/register' && method === 'GET') {
      const from = params.get('from'), to = params.get('to');
      if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid date range.');
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAT_DAYS) fail(`Choose up to ${MAX_DAT_DAYS} days.`);
      const site = await findSite(pool, params.get('site'), profile);
      return loadSiteRegister(pool, site, from, to, today(), {manual: true});
    }
    fail('Not found', 404);
  };
}

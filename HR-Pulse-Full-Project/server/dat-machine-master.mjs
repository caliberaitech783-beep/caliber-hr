// Machine Master (owner, 12 Dec 2026): Attendance Management › Biometric Attendance › Machine Master.
// Every biometric machine whose USB .DAT file HR imports is kept here once, under its site, by the machine no. (Device ID)
// set on the machine. Import .DAT takes a file only for an Active machine of this list. The site and the machine no. make
// the machine's key, which every punch carries, so they are fixed once saved; a machine that has punches or imported files
// can be removed from the visible master while its row, punches and imported-file audit stay for historical attendance.
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const clean = (value, max = 80) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export const MACHINE_MASTER_SQL = `SELECT d.machine_key,d.machine_no,d.name,d.location,d.serial_no,d.model,d.active,coalesce(s.name,'') AS site_name,
    coalesce(p.punches,0)::int AS punches,coalesce(p.first_punch,'') AS first_punch,coalesce(p.last_punch,'') AS last_punch,
    coalesce(i.file_name,'') AS last_file,coalesce(i.imported_by,'') AS last_by,i.imported_at AS last_at
   FROM hr_dat_machines d LEFT JOIN hr_records s ON s.id=d.site_id AND s.kind='sites'
   LEFT JOIN (SELECT device_serial,count(*) AS punches,to_char(min(punched_at),'YYYY-MM-DD HH24:MI') AS first_punch,
      to_char(max(punched_at),'YYYY-MM-DD HH24:MI') AS last_punch FROM hr_dat_punches GROUP BY device_serial) p ON p.device_serial=d.machine_key
   LEFT JOIN LATERAL (SELECT file_name,imported_by,imported_at FROM hr_dat_imports WHERE machine_key=d.machine_key ORDER BY imported_at DESC LIMIT 1) i ON true
   WHERE d.deleted_at IS NULL AND ($1::uuid IS NULL OR d.site_id=$1) ORDER BY site_name,d.machine_no`;

const row = m => ({key: m.machine_key, site: m.site_name || '', machineNo: Number(m.machine_no), name: m.name || '', location: m.location || '',
  serialNo: m.serial_no || '', model: m.model || '', active: m.active !== false, punches: Number(m.punches) || 0, firstPunch: m.first_punch || '',
  lastPunch: m.last_punch || '', lastFile: m.last_file || '', lastBy: m.last_by || '', lastAt: m.last_at || null});

export function createMachineMaster(pool, {findSite, machineNumber, machineKey, tx, audit}) {
  const details = input => {
    const name = clean(input?.name);
    if (!name) fail('Enter the machine name, for example Main gate.');
    return {name, location: clean(input?.location), serialNo: clean(input?.serialNo), model: clean(input?.model), active: input?.active !== false};
  };
  /** A serial no. is on one machine only: the same serial typed on two lines is a mistake HR should see now, not later. */
  async function serialFree(db, serialNo, key) {
    if (!serialNo) return;
    const other = (await db.query(`SELECT m.machine_no,coalesce(s.name,'') AS site_name FROM hr_dat_machines m LEFT JOIN hr_records s ON s.id=m.site_id AND s.kind='sites'
      WHERE m.deleted_at IS NULL AND lower(m.serial_no)=lower($1) AND m.machine_key<>$2 LIMIT 1`, [serialNo, key])).rows[0];
    if (other) fail(`Serial no. ${serialNo} is already on machine no. ${other.machine_no}${other.site_name ? ' of ' + other.site_name : ''}.`, 409);
  }
  const one = async (db, key) => (await db.query(`SELECT m.machine_key,m.machine_no,m.name,m.location,m.serial_no,m.model,m.active,coalesce(s.name,'') AS site_name
    FROM hr_dat_machines m LEFT JOIN hr_records s ON s.id=m.site_id AND s.kind='sites' WHERE m.machine_key=$1 AND m.deleted_at IS NULL FOR UPDATE OF m`, [key])).rows[0];

  return async function machineMaster(profile, route, method, input, params) {
    if (route === 'dat/machine-master' && method === 'GET') {
      const name = clean(params.get('site'), 200), site = name ? await findSite(pool, name) : null;
      return {site: site?.name || '', machines: (await pool.query(MACHINE_MASTER_SQL, [site?.id || null])).rows.map(row)};
    }
    if (route === 'dat/machine-master' && method === 'POST') {
      const no = machineNumber(input?.machineNo), d = details(input);
      return tx(async db => {
        const site = await findSite(db, input?.site), key = machineKey(site.id, no);
        await serialFree(db, d.serialNo, key);
        const added = (await db.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name,location,serial_no,model,active,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(machine_key) DO NOTHING RETURNING machine_key`,
          [key, site.id, no, d.name, d.location, d.serialNo, d.model, d.active, profile.actor])).rows[0];
        if (!added) fail(`Machine no. ${no} is already in Machine Master for ${site.name}. Edit that line instead.`, 409);
        await audit(db, profile.actor, 'ADD_DAT_MACHINE', {site: site.name, machineNo: no, ...d});
        return {key, site: site.name, machineNo: no, ...d};
      });
    }
    if (route === 'dat/machine-master/update' && method === 'POST') {
      const key = clean(input?.key, 120), d = details(input);
      return tx(async db => {
        const before = await one(db, key);
        if (!before) fail('This machine is no longer in Machine Master.', 404);
        await serialFree(db, d.serialNo, key);
        await db.query(`UPDATE hr_dat_machines SET name=$2,location=$3,serial_no=$4,model=$5,active=$6,updated_by=$7,updated_at=now() WHERE machine_key=$1`,
          [key, d.name, d.location, d.serialNo, d.model, d.active, profile.actor]);
        await audit(db, profile.actor, 'EDIT_DAT_MACHINE', {site: before.site_name, machineNo: Number(before.machine_no),
          before: {name: before.name || '', location: before.location || '', serialNo: before.serial_no || '', model: before.model || '', active: before.active !== false}, after: d});
        return {key, site: before.site_name, machineNo: Number(before.machine_no), ...d};
      });
    }
    if (route === 'dat/machine-master/delete' && method === 'POST') {
      const key = clean(input?.key, 120);
      return tx(async db => {
        const before = await one(db, key);
        if (!before) fail('This machine is no longer in Machine Master.', 404);
        const used = (await db.query(`SELECT (SELECT count(*)::int FROM hr_dat_punches WHERE device_serial=$1) AS punches,
          (SELECT count(*)::int FROM hr_dat_imports WHERE machine_key=$1) AS files`, [key])).rows[0];
        await db.query('UPDATE hr_dat_machines SET active=false,deleted_by=$2,deleted_at=now(),updated_by=$2,updated_at=now() WHERE machine_key=$1', [key, profile.actor]);
        await audit(db, profile.actor, 'DELETE_DAT_MACHINE', {site: before.site_name, machineNo: Number(before.machine_no), name: before.name || '',
          preservedPunches: Number(used?.punches) || 0, preservedFiles: Number(used?.files) || 0});
        return {key};
      });
    }
    fail('Not found.', 404);
  };
}

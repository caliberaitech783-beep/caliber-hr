import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDatBiometricId,cleanPunch,createDatImport,datReadWindows,datSiteKey,machineNumber,mainMachines,MAX_DAT_ROWS,resolveDatSite} from './dat-import.mjs';
import './dat-rectification.test.mjs'; // run here: the API deploy names its test files
import './dat-otp-routes.test.mjs'; // Approval Master › Rectification OTP
import './dat-id-links.test.mjs'; // Unknown IDs › Link to employee with a Director's OTP
import './dat-deputation.test.mjs'; // Working at another site with a Director's OTP
import './attendance-rating.test.mjs'; // the employee attendance card's rating

const SITE = {id: '11111111-1111-4111-8111-111111111111', name: 'Majri OC'}, NCL = {id: '22222222-2222-4222-8222-222222222222', name: 'Dudhichua OB East'};
const DHOPTALA = {id: '33333333-3333-4333-8333-333333333333', name: 'Dhoptala OC (2nd)'};
const GAURI = {id: '44444444-4444-4444-8444-444444444444', name: 'Gauri Pauni OC'};
const SITES = [SITE, NCL, DHOPTALA, GAURI];
const hr = {actor: 'stupal', permissions: {}};                       // every site
const siteHr = {actor: 'site', login: 'site', permissions: {site: 'Sasti OC', adminLevel: 'Site'}};

/** Machine Master (owner, 12 Dec 2026): a file is imported only for a machine of the site's Machine Master. As HR does, these tests
    add the machine before its first file; 'Import .DAT needs an Active machine of Machine Master' below tests the rule itself. */
function createDat(pool, options) {
  const dat = createDatImport(pool, options);
  return async (profile, route, method, input, query) => {
    if (route === 'dat/import' && input?.importId == null) await dat(hr, 'dat/machines', 'POST', {site: input.site, machineNo: input.machineNo, name: input.machineName}, query).catch(() => {});
    return dat(profile, route, method, input, query);
  };
}

/** A stand-in database for the DAT routes: machines, imports and punches held in memory. */
function fakePool() {
  const machines = new Map(), imports = [], punches = new Map(), locks = new Map(), audit = [], calls = [], exceptions = [], master = [], final = [], deputations = [], maps = [];
  const query = async (sql, params = []) => {
    calls.push(sql);
    if (/SELECT id FROM hr_records WHERE kind='sites' AND \(lower\(code\)/.test(sql)) return {rows: params[0].includes('sasti oc') ? [{id: 'sasti'}] : []};
    if (/FROM hr_records\s+WHERE kind='sites'/.test(sql)) {
      if (!params.length) return {rows: SITES.map(site => ({...site, site_type: 'Site'}))};
      const site = SITES.find(s => s.name.toLowerCase() === String(params[0]).toLowerCase() && (!params[1] || params[1].includes(s.id)));
      return {rows: site ? [{...site, site_type: 'Site'}] : []};
    }
    // Biometric Exception Master: exceptions [{number,site_id,from_date,to_date}], master [{number,id,code,name,...}] for the listed with no punch.
    if (/FROM hr_biometric_exceptions WHERE from_date<=\$2::date/.test(sql)) return {rows: exceptions.filter(x => x.from_date <= params[1] && (!x.to_date || x.to_date >= params[0])).map(x => ({number: x.number, from_date: x.from_date, to_date: x.to_date || ''}))};
    if (/FROM \(SELECT DISTINCT employee_number FROM hr_biometric_exceptions WHERE site_id=\$1/.test(sql)) return {rows: [...new Set(exceptions.filter(x => x.site_id === params[0] && x.from_date <= params[2] && (!x.to_date || x.to_date >= params[1])).map(x => x.number))]
      .flatMap(number => { const lines = master.filter(m => m.number === number); return lines.length === 1 ? lines : []; })};
    // Machine Master (dat-machine-master.mjs).
    const siteName = id => SITES.find(site => site.id === id)?.name || '';
    if (/INSERT INTO hr_dat_machines\(machine_key,site_id,machine_no,name,location/.test(sql)) {
      const [key, siteId, no, name, location, serial, model, active] = params;
      if (machines.has(key)) return {rows: []};
      machines.set(key, {machine_key: key, site_id: siteId, machine_no: no, name, location, serial_no: serial, model, active});
      return {rows: [{machine_key: key}]};
    }
    if (/m\.deleted_at IS NULL AND lower\(m\.serial_no\)=lower\(\$1\)/.test(sql)) return {rows: [...machines.values()].filter(m => !m.deleted_at && (m.serial_no || '').toLowerCase() === params[0].toLowerCase() && m.machine_key !== params[1]).map(m => ({machine_no: m.machine_no, site_name: siteName(m.site_id)}))};
    if (/WHERE m\.machine_key=\$1 AND m\.deleted_at IS NULL FOR UPDATE OF m/.test(sql)) { const m = machines.get(params[0]); return {rows: m && !m.deleted_at ? [{...m, site_name: siteName(m.site_id)}] : []}; }
    if (/UPDATE hr_dat_machines SET name=\$2/.test(sql)) { Object.assign(machines.get(params[0]), {name: params[1], location: params[2], serial_no: params[3], model: params[4], active: params[5], updated_by: params[6]}); return {rows: []}; }
    if (/AS punches,\s+\(SELECT count\(\*\)::int FROM hr_dat_imports WHERE machine_key=\$1\) AS files/.test(sql)) return {rows: [{punches: [...punches.values()].filter(x => x.key === params[0]).length, files: imports.filter(i => i.key === params[0]).length}]};
    if (/UPDATE hr_dat_machines SET active=false,deleted_by=\$2,deleted_at=now\(\)/.test(sql)) { Object.assign(machines.get(params[0]), {active: false, deleted_by: params[1], deleted_at: 'now'}); return {rows: []}; }
    if (/FROM hr_dat_machines d LEFT JOIN hr_records s/.test(sql)) return {rows: [...machines.values()].filter(m => !m.deleted_at && (!params[0] || m.site_id === params[0]))
      .sort((a, b) => siteName(a.site_id).localeCompare(siteName(b.site_id)) || a.machine_no - b.machine_no).map(m => { const own = [...punches.values()].filter(x => x.key === m.machine_key).map(x => x.at).sort(), last = imports.filter(i => i.key === m.machine_key).at(-1);
        return {...m, site_name: siteName(m.site_id), punches: own.length, first_punch: (own[0] || '').slice(0, 16), last_punch: (own.at(-1) || '').slice(0, 16), last_file: last?.file || '', last_by: last?.by || '', last_at: last ? 'now' : null}; })};
    if (/INSERT INTO hr_dat_machines/.test(sql)) {
      const [key, siteId, no, name] = params, had = machines.get(key);
      machines.set(key, {machine_key: key, site_id: siteId, machine_no: no, name: name || had?.name || ''});
      return {rows: [{...machines.get(key), added: !had}]};
    }
    if (/SELECT machine_key,machine_no,name(,active)? FROM hr_dat_machines WHERE machine_key/.test(sql)) return {rows: machines.has(params[0]) ? [machines.get(params[0])] : []};
    if (/FROM hr_dat_machines d LEFT JOIN hr_dat_punches/.test(sql)) return {rows: [...machines.values()].filter(m => m.site_id === params[0])
      .map(m => ({...m, punches: [...punches.values()].filter(p => p.key === m.machine_key).length}))};
    if (/INSERT INTO hr_dat_imports/.test(sql)) { imports.push({id: imports.length + 1, key: params[0], file: params[3], lines: params[4], skipped: params[5], by: params[6], received: 0, added: 0, finished: false}); return {rows: [{id: imports.length}]}; }
    if (/SELECT 1 FROM hr_dat_imports WHERE id=\$1/.test(sql)) { const i = imports[params[0] - 1]; return {rowCount: i && i.key === params[1] && i.by === params[2] && !i.finished ? 1 : 0, rows: []}; }
    if (/INSERT INTO hr_dat_punches/.test(sql)) {
      let added = 0;
      params[1].forEach((id, n) => { const k = `${params[0]}|${id}|${params[2][n]}`; if (!punches.has(k)) { punches.set(k, {key: params[0], id, at: params[2][n], verify: params[3][n], type: params[4][n], importId: params[5]}); added++; } });
      return {rowCount: added, rows: []};
    }
    if (/UPDATE hr_dat_imports SET received/.test(sql)) { const i = imports[params[0] - 1]; i.received += params[1]; i.added += params[2]; i.finished = params[5]; return {rows: []}; }
    if (/SELECT received,added,from_day,to_day FROM hr_dat_imports/.test(sql)) return {rows: [imports[params[0] - 1]]};
    if (/FROM hr_dat_imports i JOIN hr_dat_machines m ON m.machine_key=i.machine_key/.test(sql) && /FOR UPDATE/.test(sql)) {
      const item=imports.find(row=>row.id===params[0]),machine=item&&machines.get(item.key);
      return {rows:item&&machine&&machine.site_id===params[1]?[{...item,file_name:item.file,from_day:'2026-11-02',to_day:'2026-11-04',machine_no:machine.machine_no,machine_name:machine.name}]:[]};
    }
    if (/WITH removed AS \(DELETE FROM hr_dat_punches WHERE import_id=\$1/.test(sql)) {let n=0;for(const [key,row] of punches)if(row.importId===params[0]){punches.delete(key);n++;}return {rows:[{n}]};}
    if (/DELETE FROM hr_dat_imports WHERE id=\$1/.test(sql)) {const index=imports.findIndex(row=>row.id===params[0]);if(index>=0)imports.splice(index,1);return {rows:[]};}
    if (/SELECT count\(\*\)::int AS n FROM hr_dat_punches/.test(sql)) return {rows: [{n: [...punches.values()].filter(p => p.key === params[0] && p.at.slice(0, 10) >= params[1] && p.at.slice(0, 10) <= params[2]).length}]};
    if (/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql)) return {rows: params[0].map(id => id === '2050' ? {biometric_id: id, employee_id: 'emp-2050', code: 'CMLL2050', name: 'Sunita Devi', designation: 'HR Executive', department: 'HR', working_hours: '9', matches: 1}
      : id === '1431' ? {biometric_id: id, employee_id: 'emp-1431', code: 'CMLL1431', name: 'Madan Manoj', designation: 'Site Supervisor', department: 'Production', working_hours: '12', matches: 1}
      : id === 'AF019' ? {biometric_id: id, employee_id: 'emp-af019', code: 'CMLL9019', name: 'NCL Employee', designation: 'Supervisor', department: 'Production', working_hours: '12', matches: 1}
      : id === '3000' ? {biometric_id: id, employee_id: 'emp-3000', code: 'CMLL3000', name: 'Kiran', designation: 'Clerk', department: 'HR', working_hours: '', matches: 1}
      : id === '9' ? {biometric_id: id, employee_id: 'emp-9', code: 'CMLL0009', name: 'A', designation: '', department: '', matches: 2} : {biometric_id: id, employee_id: null, code: null, name: null, designation: '', department: '', matches: 1})};
    if (/SELECT machine_key,machine_no,name FROM hr_dat_machines WHERE site_id/.test(sql)) return {rows: [...machines.values()].filter(m => m.site_id === params[0])};
    // The employee attendance card reads the machine days and the machine IDs first, then one person's punches ($4).
    const near = p => p.at.slice(0, 10) >= new Date(Date.parse(params[1]) - 86_400_000).toISOString().slice(0, 10) && p.at.slice(0, 10) <= new Date(Date.parse(params[2]) + 86_400_000).toISOString().slice(0, 10);
    if (/SELECT DISTINCT device_serial,to_char\(punched_at,'YYYY-MM-DD'\) AS day FROM hr_dat_punches/.test(sql))
      return {rows: [...new Set([...punches.values()].filter(p => params[0].includes(p.key) && near(p)).map(p => p.key + '|' + p.at.slice(0, 10)))].map(k => ({device_serial: k.split('|')[0], day: k.split('|')[1]}))};
    if (/SELECT DISTINCT biometric_id FROM hr_dat_punches/.test(sql))
      return {rows: [...new Set([...punches.values()].filter(p => params[0].includes(p.key) && near(p)).map(p => p.id))].map(id => ({biometric_id: id}))};
    if (/FROM hr_dat_final\s+WHERE site_id=\$1 AND day BETWEEN \$2::date AND \$3::date AND employee_code=\$4/.test(sql))
      return {rows: final.filter(r => r.site_id === params[0] && r.day >= params[1] && r.day <= params[2] && r.employee_code === params[3])};
    if (/FROM hr_dat_punches WHERE device_serial=ANY/.test(sql)) {
      const personRead = Boolean(params[3]);
      const lo = personRead ? new Date(Date.parse(params[1]) - 86_400_000).toISOString().slice(0, 10) : params[1];
      const hi = personRead ? new Date(Date.parse(params[2]) + 86_400_000).toISOString().slice(0, 10) : params[2];
      return {rows: [...punches.values()].filter(p => params[0].includes(p.key) && p.at.slice(0, 10) >= lo && (personRead ? p.at.slice(0, 10) <= hi : p.at.slice(0, 10) < hi) && (!params[3] || params[3].includes(p.id)))
        .sort((a, b) => a.id.localeCompare(b.id) || a.at.localeCompare(b.at)).map(p => ({device_serial: p.key, biometric_id: p.id, at: p.at, punch_type: p.type}))};
    }
    if (/FROM hr_manual_biometric_days WHERE site=\$1 AND day BETWEEN/.test(sql)) return {rows: [...locks.values()].filter(row => row.site === params[0] && row.day >= params[1] && row.day <= params[2])};
    if (/SELECT to_char\(day,'YYYY-MM-DD'\) AS day FROM hr_manual_biometric_days/.test(sql)) return {rows: [...locks.values()].filter(row => row.site === params[0] && params[1].includes(row.day)).map(row => ({day: row.day}))};
    if (/SELECT to_char\(p\.punched_at,'YYYY-MM-DD'\) AS day,count/.test(sql)) {
      const siteKeys = new Set([...machines.values()].filter(machine => machine.site_id === params[0]).map(machine => machine.machine_key));
      const byDay = new Map();for (const punch of punches.values()) if (siteKeys.has(punch.key) && params[1].includes(punch.at.slice(0, 10))) byDay.set(punch.at.slice(0, 10), (byDay.get(punch.at.slice(0, 10)) || 0) + 1);
      return {rows: [...byDay].map(([day, count]) => ({day, punches: count}))};
    }
    if (/INSERT INTO hr_manual_biometric_days/.test(sql)) { const key=`${params[0]}|${params[1]}`;if(locks.has(key))return {rowCount:0,rows:[]};locks.set(key,{site:params[0],day:params[1],punches:params[3],people:params[4],saved_by:params[5],saved_at:'now'});return {rowCount:1,rows:[]}; }
    if (/WITH removed AS \(DELETE FROM hr_manual_biometric_days/.test(sql)) { let removed=0;for(const day of params[1])if(locks.delete(`${params[0]}|${day}`))removed++;return {rows:[{locks:removed,punches:0}]}; }
    if (/WITH removed_locks AS/.test(sql)) { let removed=0;for(const day of params[1])if(locks.delete(`${params[0]}|${day}`))removed++;const siteKeys=new Set([...machines.values()].filter(machine=>machine.site_id===params[2]).map(machine=>machine.machine_key));let deleted=0;for(const [key,punch] of punches)if(siteKeys.has(punch.key)&&params[1].includes(punch.at.slice(0,10))){punches.delete(key);deleted++;}return {rows:[{locks:removed,punches:deleted}]}; }
    // Working at another site (dat-deputation.mjs): deputations [{…DEPUTATIONS_SQL row}], none unless a test adds some.
    if (/FROM hr_dat_deputations d\s+LEFT JOIN hr_records h/.test(sql)) return {rows: deputations.filter(d => d.from_date <= params[1] && d.to_date >= params[0])};
    // Machine ID map (applyIdMaps): maps [{site_id,match_key,employee_id,code,name,...}], none unless a test adds some.
    if (/FROM hr_dat_id_maps m LEFT JOIN hr_employee_master_register[\s\S]*match_key=ANY/.test(sql)) return {rows: maps.filter(m => m.site_id === params[0] && params[1].includes(m.match_key))};
    if (/INSERT INTO hr_audit/.test(sql)) { audit.push(params); return {rows: []}; }
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return {rows: []};
    throw new Error('Unexpected SQL ' + sql);
  };
  return {machines, imports, punches, locks, audit, calls, exceptions, master, final, deputations, maps, query, async connect() { return {query, release() {}}; }};
}
const punch = (id, at, type = '0') => ({biometricId: id, punchedAt: at, verify: '1', punchType: type});
const params = values => new URLSearchParams(values);

test('machine no. and punches are checked again on the server', () => {
  assert.equal(machineNumber(' 3 '), 3);
  for (const bad of ['', '0', '1000', '2.5', 'A']) assert.throws(() => machineNumber(bad), /1 to 999/);
  assert.deepEqual(cleanPunch(punch('1021', '2026-11-02 07:58:12'), 0), punch('1021', '2026-11-02 07:58:12'));
  assert.throws(() => cleanPunch(punch('1021', '2026-02-30 07:58:12'), 4), /Punch 5: the time/);
  assert.throws(() => cleanPunch(punch("1'; DROP", '2026-11-02 07:58:12'), 0), /machine user ID/);
  for (const key of ['2', '3', '', '1234']) assert.throws(() => cleanPunch({...punch('1', '2026-11-02 07:58:12'), punchType: key}, 0), /key must be 0 or 4 \(In\), 1 or 5 \(Out\)|In\/Out/);
  assert.equal(cleanPunch(punch('1', '2026-11-02 07:58:12', '5'), 0).punchType, '5');
});

test('a month of DAT punches is read in bounded windows below the database statement limit', () => {
  const windows = datReadWindows('2026-11-01', '2026-11-30');
  assert.deepEqual(windows[0], {from: '2026-10-31', toExclusive: '2026-11-07'});
  assert.equal(windows.at(-1).toExclusive, '2026-12-02');
  assert.equal(windows.every(window => (Date.parse(window.toExclusive) - Date.parse(window.from)) / 86_400_000 <= 7), true);
});

test('the same biometric employee ID has one reporting key at every site', () => {
  assert.equal(canonicalDatBiometricId('CMPL1431'), '1431');
  assert.equal(canonicalDatBiometricId('Cmpl1431'), '1431');
  assert.equal(canonicalDatBiometricId('CMLL001431'), '1431');
  assert.equal(canonicalDatBiometricId('001431'), '1431');
  assert.equal(canonicalDatBiometricId('af-019', true), 'AF019');
  assert.equal(canonicalDatBiometricId('AF019', true), 'AF019');
});

test('DAT site aliases treat OB and OC as the same mine and optional 2nd wording as presentation', async () => {
  assert.equal(datSiteKey(' Dhoptala OB (2nd) '), 'wcl-dhoptala');
  assert.equal(resolveDatSite([DHOPTALA], 'Dhoptala OB 2nd'), DHOPTALA);
  assert.equal(resolveDatSite([GAURI], 'Gauri Pauni OB 2nd'), GAURI);
  const canonicalGauri = {id: 'canonical', code: 'WCL-GAURI', name: 'Gauri Pauni OC'};
  assert.equal(resolveDatSite([canonicalGauri, {id: 'duplicate', name: 'Gouri Pouni OC (2nd)'}], 'Gauri Pauni OB 2nd'), canonicalGauri);
  assert.equal(resolveDatSite([{id: 'x', name: 'Sasti OC East'}], 'Sasti OB East').id, 'x');
  assert.equal(resolveDatSite([{id: 'a', name: 'Mine OC'}, {id: 'b', name: 'Mine OC (2nd)'}], 'Mine OB').id, 'a');
  assert.equal(resolveDatSite([{id: 'a', name: 'Mine OC (2nd)'}, {id: 'b', name: 'Mine OB (2nd)'}], 'Mine OC 2nd'), null);
  // The offices: the screen's name finds the Site Master line by its code.
  const HO = {id: 'ho', code: 'CMLL-HO', name: 'Chandrapur HO'}, CO = {id: 'co', code: 'CMLL-CO', name: 'Nagpur CO'};
  assert.equal(resolveDatSite([DHOPTALA, HO, CO], 'Chandrapur Head Office'), HO);
  assert.equal(resolveDatSite([DHOPTALA, HO, CO], 'Nagpur Corporate Office'), CO);
  assert.equal(resolveDatSite([DHOPTALA, CO], 'Chandrapur Head Office'), null);
  assert.equal(resolveDatSite([HO, {id: 'ho2', code: 'cmll-ho', name: 'Head Office'}], 'Chandrapur Head Office'), null);

  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const dhoptala = await dat(hr, 'dat/machines', 'GET', {}, params({site: 'Dhoptala OB 2nd'}));
  const gauri = await dat(hr, 'dat/machines', 'GET', {}, params({site: 'Gauri Pauni OB 2nd'}));
  assert.equal(dhoptala.site, 'Dhoptala OC (2nd)');
  assert.equal(gauri.site, 'Gauri Pauni OC');
});

test('a file imported in batches: the machine is added, every punch is kept once, and the import is recorded', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const first = await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, machineName: 'Main gate', fileName: '3_attlog.dat', fileLines: 4, skipped: 1,
    rows: [punch('2050', '2026-11-02 07:58:12'), punch('2050', '2026-11-02 20:04:51', '1')], final: false}, params({}));
  assert.deepEqual(first, {importId: '1', received: 2, added: 2});
  const key = `${SITE.id}:3`;
  assert.equal(pool.machines.get(key).name, 'Main gate');
  // The next batch repeats one punch already sent: it is kept once.
  const second = await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', importId: first.importId,
    rows: [punch('2050', '2026-11-02 20:04:51', '1'), punch('77', '2026-11-03 06:01:00', '4')], final: true}, params({}));
  assert.deepEqual(second, {importId: '1', received: 2, added: 1});
  assert.equal(pool.punches.size, 3);
  assert.deepEqual(pool.punches.get(`${key}|2050|2026-11-02 07:58:12`), {key, id: '2050', at: '2026-11-02 07:58:12', verify: '1', type: '0', importId: 1});
  assert.deepEqual([pool.imports[0].received, pool.imports[0].added, pool.imports[0].finished], [4, 3, true]);
  assert.deepEqual(pool.audit.map(a => a[1]), ['ADD_DAT_MACHINE', 'IMPORT_DAT_FILE']);
  // A finished import takes no more batches; the same file imported again adds nothing new.
  await assert.rejects(dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', importId: '1', rows: [], final: true}, params({})), e => e.status === 409);
  const again = await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12')], final: true}, params({}));
  assert.equal(again.added, 0);
  const machines = await dat(hr, 'dat/machines', 'GET', {}, params({site: 'Majri OC'}));
  assert.deepEqual(machines.machines.map(m => [m.key, m.machineNo, m.name, m.punches]), [[key, 3, 'Main gate', 3]]);
});

test('manual DAT attendance locks block imports; unlock keeps punches and Delete All removes the selected dates', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28', canManage: profile => profile.actor === 'stupal'});
  const base = {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12')], final: true};
  await dat(hr, 'dat/import', 'POST', base, params({}));
  const locked = await dat(hr, 'dat/lock', 'POST', {site: 'Majri OC', days: ['2026-11-02']}, params({}));
  assert.deepEqual(locked, {locked: 1, days: ['2026-11-02']});
  const list = await dat(hr, 'dat/locks', 'GET', {}, params({site: 'Majri OC', from: '2026-11-01', to: '2026-11-03'}));
  assert.deepEqual(list.days.map(day => day.day), ['2026-11-02']);
  await assert.rejects(dat(hr, 'dat/import', 'POST', base, params({})), error => error.status === 409 && /locked/.test(error.message));
  await assert.rejects(dat(siteHr, 'dat/unlock', 'POST', {site: 'Majri OC', days: ['2026-11-02']}, params({})), error => error.status === 403);
  const unlocked = await dat(hr, 'dat/unlock', 'POST', {site: 'Majri OC', days: ['2026-11-02']}, params({}));
  assert.deepEqual(unlocked, {days: ['2026-11-02'], locks: 1, punches: 0});assert.equal(pool.punches.size, 1);
  await dat(hr, 'dat/lock', 'POST', {site: 'Majri OC', days: ['2026-11-02']}, params({}));
  const deleted = await dat(hr, 'dat/delete-all', 'POST', {site: 'Majri OC', days: ['2026-11-02'], confirmation: 'DELETE ALL'}, params({}));
  assert.deepEqual(deleted, {days: ['2026-11-02'], locks: 1, punches: 1});assert.equal(pool.punches.size, 0);
});

test('one imported DAT file can be deleted permanently with its owned punches and an audit entry', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, machineName: 'Main gate', fileName: '3_attlog.dat',
    rows: [punch('2050', '2026-11-02 07:58:12'), punch('2050', '2026-11-02 20:04:51', '1')], final: true}, params({}));
  await assert.rejects(dat(hr, 'dat/imports/1/delete', 'POST', {site: 'Majri OC', confirmation: 'DELETE'}, params({})), /DELETE PERMANENTLY/);
  const removed = await dat(siteHr, 'dat/imports/1/delete', 'POST', {site: 'Majri OC', confirmation: 'DELETE PERMANENTLY'}, params({}));
  assert.deepEqual(removed, {id: '1', punches: 2});
  assert.equal(pool.punches.size, 0);assert.equal(pool.imports.length, 0);
  assert.deepEqual(pool.audit.map(row => row[1]), ['ADD_DAT_MACHINE', 'IMPORT_DAT_FILE', 'DELETE_DAT_IMPORT']);
});

test('import refuses too many rows and a bad punch, and every authenticated HR login can use any active site', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const base = {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', final: true};
  await assert.rejects(dat(hr, 'dat/import', 'POST', {...base, rows: Array(MAX_DAT_ROWS + 1).fill(punch('1', '2026-11-02 07:58:12'))}, params({})), /at a time/);
  await assert.rejects(dat(hr, 'dat/import', 'POST', {...base, rows: [punch('1', '2026-13-02 07:58:12')]}, params({})), /time must be/);
  await assert.rejects(dat(hr, 'dat/import', 'POST', {...base, fileName: ' ', rows: []}, params({})), /file name/);
  assert.equal(pool.punches.size, 0);
  assert.equal(pool.imports.length, 0);
  const imported = await dat(siteHr, 'dat/import', 'POST', {...base, rows: [punch('1', '2026-11-02 07:58:12')]}, params({}));
  assert.deepEqual(imported, {importId: '1', received: 1, added: 1});
  await assert.rejects(dat(siteHr, 'dat/check', 'POST', {site: 'Missing Site', machineNo: 3, from: '2026-11-01', to: '2026-11-03', ids: ['1']}, params({})), e => e.status === 404 && /missing or inactive/.test(e.message));
});

test('check says what an import would do: the machine, punches already held, and who each ID is', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const before = await dat(hr, 'dat/check', 'POST', {site: 'Majri OC', machineNo: 3, from: '2026-11-01', to: '2026-11-03', ids: ['2050', '9', '555', 'bad id!']}, params({}));
  assert.deepEqual(before.machine, {key: `${SITE.id}:3`, machineNo: 3, name: '', exists: false, active: false});
  assert.equal(before.alreadyHeld, 0);
  assert.equal(before.matchBy, 'Employee ID');
  assert.deepEqual(before.people.map(p => [p.biometricId, p.employeeCode, p.matches]), [['2050', 'CMLL2050', 1], ['9', 'CMLL0009', 2], ['555', '', 0]]);
  assert.ok(pool.calls.some(sql => /hr_employee_number\(e.data->>'employeeId'\)=ANY\(\$2::text\[\]\)/.test(sql)));
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12')], final: true}, params({}));
  const after = await dat(hr, 'dat/check', 'POST', {site: 'Majri OC', machineNo: 3, from: '2026-11-01', to: '2026-11-03', ids: ['2050']}, params({}));
  assert.equal(after.alreadyHeld, 1);
  assert.equal(after.machine.exists, true);
  // NCL files carry the A-Form No.
  const ncl = await dat(hr, 'dat/check', 'POST', {site: 'Dudhichua OB East', machineNo: 1, from: '2026-11-01', to: '2026-11-01', ids: ['2050']}, params({}));
  assert.equal(ncl.matchBy, 'A-Form No.');
  assert.ok(pool.calls.some(sql => /f.match_key=x.match_key/.test(sql)));
});

test('check matches a large DAT user list with one filtered Employee Master scan', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const ids = Array.from({length: 419}, (_, index) => String(index + 1));
  const checked = await dat(hr, 'dat/check', 'POST', {site: 'Majri OC', machineNo: 1,
    from: '2026-11-01', to: '2026-11-25', ids}, params({}));
  assert.equal(checked.people.length, 419);
  assert.equal(pool.calls.filter(sql => /FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql)).length, 1);
  assert.ok(pool.calls.some(sql => /=ANY\(\$2::text\[\]\)/.test(sql)));
});

test('Jayant-style A-Form attendance matches thousands of IDs with one filtered site scan', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const ids = Array.from({length: 2023}, (_, index) => `AF${index + 1}`);
  const checked = await dat(hr, 'dat/check', 'POST', {site: 'Dudhichua OB East', machineNo: 1,
    from: '2026-11-01', to: '2026-11-20', ids}, params({}));
  assert.equal(checked.people.length, 2023);
  const scans = pool.calls.filter(sql => /FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql));
  assert.equal(scans.length, 1);
  assert.match(scans[0], /e.site_id=\$2/);
  assert.match(scans[0], /=ANY\(\$3::text\[\]\)/);
});

test('attendance is read for up to 31 days of any active site', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  await assert.rejects(dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-10-01', to: '2026-11-28'})), /up to 31 days/);
  await assert.rejects(dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-05', to: '2026-11-01'})), /valid date range/);
  const machines = await dat(siteHr, 'dat/machines', 'GET', {}, params({site: 'Majri OC'}));
  assert.deepEqual(machines.machines, []);
  await assert.rejects(dat(hr, 'dat/unknown', 'GET', {}, params({})), e => e.status === 404);
});

test('attendance by the final rules: duties on the In date, MP, A and DO by machine days, Hours missing, Unknown IDs', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const rows = [
    punch('2050', '2026-11-01 20:01:37', '0'), punch('2050', '2026-11-02 08:03:00', '1'),   // night duty: 1 Nov, 12:01
    punch('2050', '2026-11-03 09:00:00', '0'),                                              // In, no Out: a single punch of Nov 2026 is P (hard rule, 5 Dec 2026)
    punch('3000', '2026-11-01 09:00:00', '0'), punch('3000', '2026-11-01 17:00:00', '1'),   // WH blank: Hours missing
    punch('555', '2026-11-01 08:00:00', '0'), punch('555', '2026-11-03 18:00:00', '1'),     // not in Employee Master
    punch('2050', '2026-10-31 07:00:00', '0')];                                             // the day before: read, not listed
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, machineName: 'Main gate', fileName: '3_attlog.dat', rows, final: true}, params({}));
  const r = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-01', to: '2026-11-04'}));
  assert.deepEqual(r.machines, [{key: `${SITE.id}:3`, machineNo: 3, name: 'Main gate', days: ['2026-11-01', '2026-11-02', '2026-11-03']}]);
  const sunita = r.people.find(p => p.code === 'CMLL2050');
  assert.deepEqual(sunita.days.map(d => [d.date, d.status, d.tone]), [['2026-11-01', 'P', 'green'], ['2026-11-02', 'A', ''], ['2026-11-03', 'P', 'green'], ['2026-11-04', 'DO', '']]);
  assert.deepEqual([sunita.days[2].singlePunch, sunita.days[2].calc.at(-1)], [true, 'Single punch counts as present (hard rule for 1–30 Nov 2026) → P']);
  assert.deepEqual(sunita.days[0].calc, ['1 Nov 08:01 PM → 2 Nov 08:03 AM = 12:01', '= 12:01, WH 9 → P']);
  assert.deepEqual(sunita.days[0].punches.map(p => [p.time, p.kind, p.machine]), [['08:01 PM', 'In', '3 · Main gate']]);
  assert.deepEqual(sunita.totals, {P: 2, POrange: 0, HD: 0, A: 1, MP: 0, DO: 1, HM: 0, minutes: 721});
  const kiran = r.people.find(p => p.code === 'CMLL3000');
  assert.deepEqual([kiran.workingHours, kiran.days[0].status], [null, 'HM']);
  assert.deepEqual(r.unknown, [{biometricId: '555', punches: 2, lines: 0, reason: 'Not in Employee Master', machines: ['3 · Main gate']}]);
  assert.equal(r.people.length, 2);
});

test('Rule 6 by main machine: one stray punch on a working machine does not turn the main machine outage into A', async () => {
  // Dudhichua West OB, A-Form 738 (owner, 6 Dec 2026): one punch on machine 374 on 13 Nov, then daily on 527, whose log starts on 13 Nov.
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const other = ['11', '12', '13', '14', '15'].flatMap(d => [punch('1431', `2026-11-${d} 07:00:00`, '0'), punch('1431', `2026-11-${d} 19:00:00`, '1')]);
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 374, machineName: 'Gate', fileName: '374_attlog.dat', rows: [...other, punch('2050', '2026-11-13 07:47:00', '0'), punch('2050', '2026-11-13 18:14:00', '1')], final: true}, params({}));
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 527, machineName: 'Pit', fileName: '527_attlog.dat',
    rows: ['14', '15'].flatMap(d => [punch('2050', `2026-11-${d} 07:40:00`, '0'), punch('2050', `2026-11-${d} 18:30:00`, '1')]), final: true}, params({}));
  const r = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-11', to: '2026-11-15'}));
  const deepak = r.people.find(p => p.code === 'CMLL2050');
  assert.deepEqual(deepak.days.map(d => [d.date, d.status]), [['2026-11-11', 'DO'], ['2026-11-12', 'DO'], ['2026-11-13', 'P'], ['2026-11-14', 'P'], ['2026-11-15', 'P']]);
  // The other employee's machine 374 kept working: his days stay P, and a day he missed there would be A.
  assert.deepEqual(r.people.find(p => p.code === 'CMLL1431').days.map(d => d.status), ['P', 'P', 'P', 'P', 'P']);
});

test('mainMachines: most punches in the dates wins, a tie keeps every tied machine', () => {
  const at = (device, day) => ({device, at: `2026-11-${day} 08:00:00`});
  assert.deepEqual(mainMachines([at('A', '13'), at('B', '14'), at('B', '15')], '2026-11-01', '2026-11-30'), ['B']);
  assert.deepEqual(mainMachines([at('A', '13'), at('B', '14')], '2026-11-01', '2026-11-30'), ['A', 'B']);
  assert.deepEqual(mainMachines([at('A', '10'), at('A', '10'), at('B', '14')], '2026-11-12', '2026-11-30'), ['B']);
  assert.deepEqual(mainMachines([at('A', '10')], '2026-11-12', '2026-11-30'), ['A']);
});

test('case, prefix and leading-zero variants merge before attendance is rated, producing one employee row', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const rows = [
    punch('CMPL1431', '2026-11-01 19:45:11', '0'), punch('Cmpl1431', '2026-11-02 07:44:37', '1'),
    punch('CMLL001431', '2026-11-02 19:45:03', '0'), punch('1431', '2026-11-03 07:47:37', '1'),
    punch('cmpl1431', '2026-11-03 07:47:37', '1')]; // exact alias duplicate: one physical punch in the report
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, machineName: 'Office', fileName: '3_attlog.dat', rows, final: true}, params({}));
  const result = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-01', to: '2026-11-03'}));
  assert.equal(result.people.length, 1);
  const person = result.people[0];
  assert.deepEqual([person.code, person.name, person.workingHours], ['CMLL1431', 'Madan Manoj', 12]);
  assert.deepEqual(person.days.map(day => [day.date, day.status, day.minutes, Boolean(day.marked)]), [
    ['2026-11-01', 'P', 719, false], ['2026-11-02', 'P', 722, false], ['2026-11-03', 'A', 0, false]]);
  assert.deepEqual(person.totals, {P: 2, POrange: 0, HD: 0, A: 1, MP: 0, DO: 0, HM: 0, minutes: 1441});
});

test('NCL A-Form case and separator variants also produce one employee row', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  await dat(hr, 'dat/import', 'POST', {site: 'Dudhichua OB East', machineNo: 1, machineName: 'Gate', fileName: '1_attlog.dat',
    rows: [punch('af-019', '2026-11-01 20:00:00', '0'), punch('AF019', '2026-11-02 08:00:00', '1')], final: true}, params({}));
  const result = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Dudhichua OB East', from: '2026-11-01', to: '2026-11-02'}));
  assert.equal(result.people.length, 1);
  assert.deepEqual([result.people[0].code, result.people[0].days[0].status, result.people[0].days[0].minutes], ['CMLL9019', 'P', 720]);
});

test('Biometric Exception Master: a listed day is P without a punch, and a listed employee who never punched is on the sheet', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const rows = [punch('2050', '2026-11-01 09:00:00', '0'), punch('2050', '2026-11-01 18:30:00', '1'),   // 1 Nov worked: P by the rules
    punch('2050', '2026-11-03 09:00:00', '0'),                                                          // 3 Nov In only: P by the single-punch rule of Nov 2026
    punch('3000', '2026-11-02 09:00:00', '0'), punch('3000', '2026-11-02 17:00:00', '1')];              // not listed: unchanged
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows, final: true}, params({}));
  const query = params({site: 'Majri OC', from: '2026-11-01', to: '2026-11-04'});
  const before = await dat(hr, 'dat/register', 'GET', {}, query);
  assert.deepEqual(before.people.find(p => p.code === 'CMLL2050').days.map(d => d.status), ['P', 'A', 'P', 'DO']);
  // Sunita is on the list from 2 Nov, and was taken off with 3 Nov as the last day; Ravi (no punch) is on it from 3 Nov.
  pool.exceptions.push({number: '2050', site_id: SITE.id, from_date: '2026-11-02', to_date: '2026-11-03'}, {number: '4100', site_id: SITE.id, from_date: '2026-11-03', to_date: ''},
    {number: '4200', site_id: NCL.id, from_date: '2026-11-01', to_date: ''}, {number: '4300', site_id: SITE.id, from_date: '2026-11-01', to_date: ''});
  pool.master.push({number: '4100', id: 'emp-4100', code: 'CMLL4100', name: 'Ravi Kumar', designation: 'Manager', department: 'Admin', working_hours: '9 hours'},
    {number: '4200', id: 'emp-4200', code: 'CMLL4200', name: 'Other Site', designation: 'Manager', department: 'Admin', working_hours: ''},
    {number: '4300', id: 'a', code: 'CMLL4300', name: 'Two Lines', designation: '', department: '', working_hours: ''}, {number: '4300', id: 'b', code: 'CMPL4300', name: 'Two Lines', designation: '', department: '', working_hours: ''});
  const r = await dat(hr, 'dat/register', 'GET', {}, query);
  const sunita = r.people.find(p => p.code === 'CMLL2050');
  assert.deepEqual(sunita.days.map(d => [d.status, Boolean(d.exception)]), [['P', false], ['P', true], ['P', true], ['DO', false]]);
  assert.equal(sunita.days[2].calc.at(-1), 'On the Biometric Exception Master: no punch needed → P');
  assert.equal(sunita.days[2].punches.length, 1, 'the punch of the day is still shown');
  assert.deepEqual(sunita.totals, {P: 3, POrange: 0, HD: 0, A: 0, MP: 0, DO: 1, HM: 0, minutes: 570});
  const ravi = r.people.find(p => p.code === 'CMLL4100');
  assert.deepEqual([ravi.biometricId, ravi.noPunch, ravi.machines, ravi.workingHours], ['EX-CMLL4100', true, [], 9]);
  assert.deepEqual(ravi.days.map(d => [d.status, Boolean(d.exception)]), [['A', false], ['A', false], ['P', true], ['P', true]]);
  assert.deepEqual(r.people.find(p => p.code === 'CMLL3000').days.map(d => d.status), before.people.find(p => p.code === 'CMLL3000').days.map(d => d.status), 'not on the list: as before');
  assert.deepEqual(r.people.map(p => p.code).sort(), ['CMLL2050', 'CMLL3000', 'CMLL4100'], 'another site and a person on two lines are not added');
});

test('employee attendance card: one person month by month since 1 Nov, locked Final Report days, a rating out of 100', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-12-02'});
  const rows = [
    punch('CMPL1431', '2026-11-02 08:00:00', '0'), punch('CMPL1431', '2026-11-02 20:00:00', '1'),   // 12:00 of WH 12: P
    punch('1431', '2026-11-03 08:00:00', '0'), punch('1431', '2026-11-03 08:40:00', '1'),            // In and Out 40 min apart: MP (an alias ID); one In, or only Ins, would be P in Nov 2026
    punch('2050', '2026-11-04 09:00:00', '0'), punch('2050', '2026-11-04 18:00:00', '1'),            // someone else: machine has punches
    punch('CMPL1431', '2026-12-01 08:00:00', '0'), punch('CMPL1431', '2026-12-01 20:00:00', '1')];
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows, final: true}, params({}));
  pool.final.push({site_id: SITE.id, day: '2026-11-03', employee_code: 'CMLL1431', status: 'P*'});   // HR corrected the miss punch
  pool.calls.length = 0;
  const r = await dat(hr, 'dat/person', 'GET', {}, params({site: 'Majri OC', id: 'CMPL1431'}));
  assert.deepEqual([r.person.code, r.person.name, r.person.workingHours, r.start], ['CMLL1431', 'Madan Manoj', 12, '2026-11-01']);
  assert.deepEqual(r.months.map(m => [m.label, m.from, m.to, m.days.length]), [['Nov 2026', '2026-11-01', '2026-11-30', 30], ['Dec 2026', '2026-12-01', '2026-12-02', 2]]);
  const nov = r.months[0];
  assert.deepEqual(nov.days.slice(0, 4).map(d => [d.date, d.status, d.final]), [['2026-11-01', 'DO', ''], ['2026-11-02', 'P', ''], ['2026-11-03', 'MP', 'P*'], ['2026-11-04', 'A', '']]);
  assert.deepEqual([nov.full, nov.absent, nov.outage, nov.lapses, nov.duties], [2, 1, 27, 1, 2]);
  assert.deepEqual(nov.days[1].in ? [nov.days[1].in, nov.days[1].out] : null, ['08:00 AM', '08:00 PM']);
  assert.equal(typeof r.score, 'number');
  assert.ok(pool.calls.every(sql => !/ORDER BY biometric_id,punched_at`?$/.test(sql) || /biometric_id=ANY\(\$4/.test(sql)), 'only the person\'s punches are read');
  await assert.rejects(dat(hr, 'dat/person', 'GET', {}, params({site: 'Majri OC', id: 'EX-CMLL4100'})), /machine user ID/);
  await assert.rejects(dat(hr, 'dat/person', 'GET', {}, params({site: 'Majri OC', id: '7777'})), /No punch of this machine user ID/);
});

// Machine Master (owner, 12 Dec 2026).
test('Machine Master: a machine is added once per site and machine no., edited, listed with its punches, and one serial no. is on one machine', async () => {
  const pool = fakePool(), dat = createDatImport(pool, {today: () => '2026-12-12'}), q = params({});
  await assert.rejects(dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 3, name: ' '}, q), /machine name/);
  await assert.rejects(dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 0, name: 'Gate'}, q), /1 to 999/);
  await assert.rejects(dat(hr, 'dat/machine-master', 'POST', {site: 'Missing Site', machineNo: 3, name: 'Gate'}, q), e => e.status === 404);
  const added = await dat(hr, 'dat/machine-master', 'POST', {site: 'majri oc', machineNo: 3, name: ' Main   gate ', location: 'Security gate', serialNo: 'ABC123', model: 'K40'}, q);
  const key = SITE.id + ':3';
  assert.deepEqual(added, {key, site: 'Majri OC', machineNo: 3, name: 'Main gate', location: 'Security gate', serialNo: 'ABC123', model: 'K40', active: true});
  await assert.rejects(dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 3, name: 'Again'}, q), e => e.status === 409 && /already in Machine Master/.test(e.message));
  // The same machine no. at another site is another machine; the same serial no. is not.
  await assert.rejects(dat(hr, 'dat/machine-master', 'POST', {site: 'Gauri Pauni OC', machineNo: 3, name: 'Gate A', serialNo: 'abc123'}, q), e => e.status === 409 && /already on machine no. 3 of Majri OC/.test(e.message));
  await dat(hr, 'dat/machine-master', 'POST', {site: 'Gauri Pauni OC', machineNo: 3, name: 'Gate A'}, q);
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12'), punch('2050', '2026-11-04 20:01:00', '1')], final: true}, q);
  const edited = await dat(hr, 'dat/machine-master/update', 'POST', {key, name: 'Main gate', location: 'Workshop', serialNo: 'ABC123', model: 'K40', active: false}, q);
  assert.deepEqual([edited.location, edited.active, edited.machineNo, edited.site], ['Workshop', false, 3, 'Majri OC']);
  await assert.rejects(dat(hr, 'dat/machine-master/update', 'POST', {key: 'none', name: 'X'}, q), e => e.status === 404);
  const all = await dat(hr, 'dat/machine-master', 'GET', {}, q);
  assert.deepEqual(all.machines.map(m => [m.site, m.machineNo, m.name, m.serialNo, m.active, m.punches, m.lastPunch, m.lastFile]),
    [['Gauri Pauni OC', 3, 'Gate A', '', true, 0, '', ''], ['Majri OC', 3, 'Main gate', 'ABC123', false, 2, '2026-11-04 20:01', '3_attlog.dat']]);
  const importMachines = await dat(hr, 'dat/machines', 'GET', {}, params({site: 'Majri OC'}));
  assert.equal(importMachines.machines[0].serialNo, 'ABC123');
  const one = await dat(siteHr, 'dat/machine-master', 'GET', {}, params({site: 'Majri OC'}));
  assert.deepEqual([one.site, one.machines.length], ['Majri OC', 1]);
  assert.deepEqual(pool.audit.map(a => a[1]), ['ADD_DAT_MACHINE', 'ADD_DAT_MACHINE', 'IMPORT_DAT_FILE', 'EDIT_DAT_MACHINE']);
  assert.deepEqual(pool.audit[3][2].before.location, 'Security gate');
});

test('Machine Master: every machine can be deleted while imported punches and files stay', async () => {
  const pool = fakePool(), dat = createDatImport(pool, {today: () => '2026-12-12'}), q = params({});
  await dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 3, name: 'Main gate'}, q);
  await dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 4, name: 'Typed by mistake'}, q);
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12')], final: true}, q);
  assert.deepEqual(await dat(hr, 'dat/machine-master/delete', 'POST', {key: SITE.id + ':3'}, q), {key: SITE.id + ':3'});
  assert.equal(pool.punches.size, 1);
  assert.equal(pool.imports.length, 1);
  assert.deepEqual(await dat(hr, 'dat/machine-master/delete', 'POST', {key: SITE.id + ':4'}, q), {key: SITE.id + ':4'});
  assert.deepEqual((await dat(hr, 'dat/machine-master', 'GET', {}, q)).machines, []);
  await assert.rejects(dat(hr, 'dat/machine-master/delete', 'POST', {key: SITE.id + ':3'}, q), e => e.status === 404);
  assert.equal(pool.audit.at(-1)[1], 'DELETE_DAT_MACHINE');
  assert.deepEqual(pool.audit.at(-2)[2], {site: 'Majri OC', machineNo: 3, name: 'Main gate', preservedPunches: 1, preservedFiles: 1});
});

test('Import .DAT needs an Active machine of Machine Master; check says so before anything is sent', async () => {
  const pool = fakePool(), dat = createDatImport(pool, {today: () => '2026-12-12'}), q = params({});
  const file = {site: 'Majri OC', machineNo: 3, fileName: '3_attlog.dat', rows: [punch('2050', '2026-11-02 07:58:12')], final: true};
  await assert.rejects(dat(hr, 'dat/import', 'POST', file, q), e => e.status === 409 && /not in Machine Master for Majri OC/.test(e.message));
  assert.deepEqual([pool.machines.size, pool.imports.length, pool.punches.size], [0, 0, 0]);
  await dat(hr, 'dat/machine-master', 'POST', {site: 'Majri OC', machineNo: 3, name: 'Main gate', active: false}, q);
  const check = await dat(hr, 'dat/check', 'POST', {site: 'Majri OC', machineNo: 3, from: '2026-11-01', to: '2026-11-03', ids: ['2050']}, q);
  assert.deepEqual([check.machine.exists, check.machine.active], [true, false]);
  await assert.rejects(dat(hr, 'dat/import', 'POST', file, q), e => e.status === 409 && /Inactive in Machine Master/.test(e.message));
  await dat(hr, 'dat/machine-master/update', 'POST', {key: SITE.id + ':3', name: 'Main gate', active: true}, q);
  assert.deepEqual(await dat(hr, 'dat/import', 'POST', file, q), {importId: '1', received: 1, added: 1});
  const list = await dat(hr, 'dat/machines', 'GET', {}, params({site: 'Majri OC'}));
  assert.deepEqual(list.machines.map(m => [m.machineNo, m.name, m.active, m.punches]), [[3, 'Main gate', true, 1]]);
});

/* Machine ID map (owner, 16 Dec 2026, "MAJRI OB A FORM NO BIOMATRIC ID.xlsx"): at Majri the machine user ID 2329 is an
   A-Form No., read as the Employee ID 2329 (another person or nobody). Mapped to CMLL16979 with the Directors' OTP, its
   punches are his; after he is enrolled again under 16979 both IDs are one line. Another site's machines are not mapped. */
test('a mapped machine ID counts as the new Employee ID at its site only, and joins the punches of his own number', async () => {
  const pool = fakePool(), dat = createDat(pool, {today: () => '2026-11-28'});
  const rows = [punch('2329', '2026-11-02 08:00:00', '0'), punch('2329', '2026-11-02 20:00:00', '1'),
    punch('16979', '2026-11-03 08:05:00', '0'), punch('16979', '2026-11-03 20:05:00', '1')];
  await dat(hr, 'dat/import', 'POST', {site: 'Majri OC', machineNo: 4, machineName: 'Old camp', fileName: '4_attlog.dat', rows, final: true}, params({}));
  let r = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-02', to: '2026-11-03'}));
  assert.deepEqual(r.unknown.map(u => u.biometricId).sort(), ['16979', '2329'], 'without a map both IDs are unknown here');
  const arsh = {employee_id: 'emp-16979', code: 'CMLL16979', name: 'ARSH SIDDIQI', designation: 'AUTO ELECTRICIAN HELPER', department: 'Maintenance', working_hours: '12'};
  pool.maps.push({site_id: SITE.id, match_key: '2329', ...arsh}, {site_id: SITE.id, match_key: '16979', ...arsh});
  r = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-02', to: '2026-11-03'}));
  assert.deepEqual(r.unknown, []);
  assert.equal(r.people.length, 1, 'the old and the new machine ID are one person');
  assert.deepEqual([r.people[0].code, r.people[0].days.map(d => d.status)], ['CMLL16979', ['P', 'P']]);
  // Another site's map does not reach Majri's machines.
  pool.maps.splice(0, 2, {site_id: GAURI.id, match_key: '2329', ...arsh});
  r = await dat(hr, 'dat/register', 'GET', {}, params({site: 'Majri OC', from: '2026-11-02', to: '2026-11-03'}));
  assert.ok(r.unknown.some(u => u.biometricId === '2329'));
});

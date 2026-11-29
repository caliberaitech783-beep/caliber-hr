import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadSiteRegister} from './attendance-register.mjs';

// A stand-in database for the queries loadSiteRegister and loadRegister make.
function fakeDb({machines = [], punches = [], employeeCodes = {}, links = {'SST01|1021': 'emp-1', 'SST02|1021': 'emp-1'}} = {}) {
  const names = {'SST01|1021': 'RAMESH', 'SST02|77': 'RAMU'};
  const place = {SST01: 'Main gate', SST02: 'Workshop'};
  const calls = [],parameters=[];
  return {calls,parameters, async query(sql, params = []) {
    calls.push(sql);
    parameters.push(params);
    if (/FROM hr_attendance_policy/.test(sql)) return {rows: []};
    if (/FROM hr_attendance_devices d LEFT JOIN hr_attendance_bridges/.test(sql)) return {rows: machines};
    if (/GROUP BY 1,2,3,4/.test(sql)) {
      const seen = new Map();
      for (const p of punches) seen.set(p.serial + '|' + p.id, {device_serial: p.serial, biometric_id: p.id, employee_id: links[p.serial + '|' + p.id] || employeeCodes[p.id]?.id || null, machine_name: names[p.serial + '|' + p.id] || '',match_count:links[p.serial + '|' + p.id]||employeeCodes[p.id]?1:0});
      return {rows: [...seen.values()]};
    }
    if (/^\s*SELECT e\.id,[\s\S]*FROM hr_employee_master_register e[\s\S]*WHERE e\.id=ANY/.test(sql)) {
      assert.ok(!sql.includes('$2::uuid[]'));
      return {rows: params[0].map(id=>{const employee=Object.values(employeeCodes).find(e=>e.id===id);return {...employee,a_form_no:employee?.aFormNo||'',site_id:'site-sasti',site_code:'WCL-SASTI',site:'Sasti OC',site_type:'',shift:'',starts:null,ends:null,daily_wage:'0'};})};
    }
    if (/FROM hr_attendance_links l\s+JOIN hr_records e/.test(sql)) {
      return {rows: params[1].map(id=>id==='emp-1'?{id: 'emp-1', code: 'CMLL1021', name: 'Ramesh Kumar', site_id: 'other-site', site: 'Gevra', site_type: 'Site', shift: 'A', starts: '06:00', ends: '14:00', designation: 'Dumper operator', department: 'Operations', daily_wage: '800'}:
       {...Object.values(employeeCodes).find(e=>e.id===id),site_id:'site-sasti',site:'Sasti OC',site_type:'Site',shift:'A',starts:'06:00',ends:'14:00',daily_wage:'800'})};
    }
    if (/WITH identity_map AS/.test(sql)) {
      return {rows:punches.flatMap(p=>{
        const index=params[2].findIndex((serial,n)=>serial===p.serial&&params[3][n]===p.id);
        return index<0?[]:[{employee_id:params[4][index],at:p.at,place:p.serial}];
      })};
    }
    if (/SELECT (?:l.employee_id|e.id AS employee_id|a.employee_id),to_char/.test(sql)) {
      assert.deepEqual(params[3], machines.map(machine=>machine.serial));
      return {rows: punches.filter(p => links[p.serial + '|' + p.id]||employeeCodes[p.id]).map(p => ({employee_id: links[p.serial + '|' + p.id]||employeeCodes[p.id].id, at: p.at, place: place[p.serial]}))};
    }
    if (/l.employee_id IS NULL/.test(sql)) return {rows: punches.filter(p => !links[p.serial + '|' + p.id]).map(p => ({device_serial: p.serial, biometric_id: p.id, at: p.at}))};
    return {rows: []};
  }};
}
const site = {id: 'site-sasti', name: 'Sasti OC', siteType: 'Site'};
const machines = [{serial: 'SST01', name: 'ESSL K90', location: 'Main gate', last_contact: null, online: true, last_punch: '2026-11-02 14:08', punches: 3},
  {serial: 'SST02', name: 'ESSL face', location: 'Workshop', last_contact: null, online: false, last_punch: '2026-11-02 21:55', punches: 1}];

test('site rosters join the following morning OUT to an existing driver C duty', async()=>{
  {
    const logs=['2026-11-01 05:00','2026-11-01 21:00','2026-11-02 05:00','2026-11-02 21:00','2026-11-03 05:00'].map(at=>({serial:'SST01',id:'1021',at}));
    const db=fakeDb({machines,punches:logs,employeeCodes:{1021:{id:'emp-1',code:'CMLL1021',name:'Ramesh Kumar',designation:'Driver'}}});
    const result=await loadSiteRegister(db,site,'2026-11-02','2026-11-02','2026-11-20');
    const day=result.rows[0].days[0];
    assert.deepEqual([day.in,day.out,day.status,day.missPunch],['21:00','05:00 (+1)','P',false]);
    assert.equal(day.punches.length,2);
    assert.match(day.punches[1],/^05:00 \(\+1\)/);
  }
});

test('site roster: everyone who punched on the site machines, In / Out, each punch with its machine, unlinked IDs too', async () => {
  const db = fakeDb({machines, punches: [
    {serial: 'SST01', id: '1021', at: '2026-11-02 05:52'}, {serial: 'SST02', id: '1021', at: '2026-11-02 10:15'}, {serial: 'SST01', id: '1021', at: '2026-11-02 14:08'},
    {serial: 'SST02', id: '77', at: '2026-11-02 21:55'}
  ]});
  const result = await loadSiteRegister(db, site, '2026-11-02', '2026-11-02', '2026-11-22');
  assert.deepEqual(result.machines.map(m => [m.serial, m.location, m.online, m.punches]), [['SST01', 'Main gate', true, 3], ['SST02', 'Workshop', false, 1]]);
  const [ramesh, ramu] = result.rows;
  assert.deepEqual([ramesh.code, ramesh.linked, ramesh.site], ['CMLL1021', true, 'Gevra']);
  assert.deepEqual(ramesh.machinesUsed.sort(), ['Main gate · 1021', 'Workshop · 1021']);
  assert.deepEqual([ramesh.days[0].status, ramesh.days[0].in, ramesh.days[0].out], ['P', '05:52', '14:08']);
  assert.deepEqual(ramesh.days[0].punches, ['05:52 Main gate', '10:15 Workshop', '14:08 Main gate']);
  assert.deepEqual([ramu.code, ramu.name, ramu.linked, ramu.site], ['', 'RAMU', false, 'Sasti OC']);
  assert.deepEqual(ramu.machinesUsed, ['Workshop · 77']);
  assert.equal(ramu.days[0].in, '21:55');
});

test('site roster completes one duty when IN and OUT use different IDs on different machines', async () => {
  const db = fakeDb({
    machines,
    links: {'SST01|1021': 'emp-1', 'SST02|884': 'emp-1'},
    punches: [
      {serial: 'SST01', id: '1021', at: '2026-11-02 06:02'},
      {serial: 'SST02', id: '884', at: '2026-11-02 14:08'}
    ]
  });
  const result = await loadSiteRegister(db, site, '2026-11-02', '2026-11-02', '2026-11-22');
  assert.equal(result.rows.length, 1, 'both machine identities resolve to one employee row');
  const employee = result.rows[0], day = employee.days[0];
  assert.deepEqual([employee.code, day.in, day.out, day.status, day.missPunch], ['CMLL1021', '06:02', '14:08', 'P', false]);
  assert.deepEqual(employee.machinesUsed.sort(), ['Main gate · 1021', 'Workshop · 884']);
  assert.deepEqual(day.punches, ['06:02 Main gate', '14:08 Workshop']);
});

test('site roster with no machine returns the empty list without reading punches', async () => {
  const db = fakeDb();
  const result = await loadSiteRegister(db, site, '2026-11-01', '2026-11-22', '2026-11-22');
  assert.deepEqual([result.machines, result.rows, result.site], [[], [], 'Sasti OC']);
  assert.ok(!db.calls.some(sql => /GROUP BY 1,2,3,4/.test(sql)));
});

test('one day of a site roster never holds more than two database connections, and reads the policy and holidays once (28 Nov 2026)', async () => {
  const inner = fakeDb({machines, punches: [{serial: 'SST01', id: '1021', at: '2026-11-02 06:02'}, {serial: 'SST01', id: '1021', at: '2026-11-02 14:08'}, {serial: 'SST02', id: '77', at: '2026-11-02 09:00'}]});
  let running = 0, most = 0;
  const db = {async query(sql, params) { running++; most = Math.max(most, running); await new Promise(resolve => setTimeout(resolve, 5)); try { return await inner.query(sql, params); } finally { running--; } }};
  const register = await loadSiteRegister(db, site, '2026-11-02', '2026-11-02', '2026-11-23');
  assert.deepEqual(register.rows.map(r => [r.name, r.linked]), [['Ramesh Kumar', true], ['RAMU', false]], 'the same roster as before');
  assert.ok(most <= 2, `at most two lookups at a time, saw ${most}`);
  assert.equal(inner.calls.filter(sql => /FROM hr_attendance_policy/.test(sql)).length, 1, 'the policy is read once');
  assert.equal(inner.calls.filter(sql => /kind='holidays'/.test(sql)).length, 1, 'the holidays are read once');
});

test('lookups in turns keep their order and stop at the first failure', async () => {
  const {inTurns} = await import('./attendance-register.mjs');
  const order = [];
  const results = await inTurns([20, 5, 1, 10].map((ms, i) => async () => { await new Promise(resolve => setTimeout(resolve, ms)); order.push(i); return 'r' + i; }));
  assert.deepEqual(results, ['r0', 'r1', 'r2', 'r3']);
  assert.notDeepEqual(order, [0, 1, 2, 3], 'two run side by side');
  let started = 0;
  await assert.rejects(inTurns([async () => { started++; throw new Error('database busy'); }, async () => { started++; }, async () => { started++; }, async () => { started++; }], 1), /database busy/);
  assert.equal(started, 1);
});

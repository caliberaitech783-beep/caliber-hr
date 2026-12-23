// Biometric attendance matches a joined employee (the joining form) whose number no Employee Master line holds, and the
// machine ID map can map to one (owner, 16 Dec 2026, Majri OB), on a real database. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {idCandidates, matchIds, usesAForm} from './dat-import.mjs';
import {createRectification} from './dat-rectification.mjs';

const schema = name => readFile(new URL('./' + name, import.meta.url), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). */
export async function datPeopleScenario(pool) {
  const base = (await schema('schema.sql')).split('\n'), later = base.filter(row => /^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row => !later.includes(row)).join('\n'));
  for (const file of ['asset-schema.sql', 'telegram-schema.sql']) await pool.query(await schema(file));
  if (later.length) await pool.query(later.join('\n'));
  for (const file of ['attendance-schema.sql', 'employee-changes-schema.sql']) await pool.query(await schema(file));
  const record = (n, kind, code, name, data, status = 'ACTIVE') => pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,'test','test')`, [id(n), kind, code, name, JSON.stringify(data), status]);
  await record(1, 'sites', 'WCL-MAJRI-T', 'Majri OC', {}); await record(2, 'sites', 'WCL-SASTI-T', 'Sasti OC', {}); await record(3, 'sites', 'NCL-JAYANT-T', 'Jayant OB', {});
  const majri = {id: id(1), name: 'Majri OC', code: 'WCL-MAJRI-T'}, jayant = {id: id(3), name: 'Jayant OB', code: 'NCL-JAYANT-T'};
  const line = (n, site, data) => pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$5,$2,'','',$3,$4,'test')`,
    [id(n), site, data.name, JSON.stringify(data), 'test-' + n]);
  await line(11, id(1), {employeeId: 'CMLL21808', name: 'NIJAMUDDEEN', designation: 'ELECTRICIAN', status: 'ACTIVE'});
  await line(13, id(1), {employeeId: '21808', name: 'NIJAMUDDEEN', workingHours: '12 hours', status: 'ACTIVE'});
  await line(12, id(2), {employeeId: 'CMLL2329', name: 'OTHER PERSON', status: 'ACTIVE'});
  // Joined employees: one with no Employee Master line, one whose number a line holds, one still waiting, an NCL one by A-Form No.
  await record(21, 'employees', 'CMLL22813', 'GURNULE ASHOK', {siteId: id(1), officeData: {'Designation *': 'TYRE HELPER', 'Working Hours *': '12 hours'}});
  await record(22, 'employees', 'CMPL21808', 'NIJAMUDDEEN', {siteId: id(1), officeData: {'Working Hours *': '12 hours'}});
  await record(23, 'employees', 'CMLL22809', 'SONU KUMAR', {siteId: id(1)}, 'PENDING');
  await record(24, 'employees', 'CMLL22900', 'RAMESH UIKE', {siteId: id(3), officeData: {'A-Form No.': '7381', 'Designation *': 'HELPER'}});
  // The machine ID is deliberately linked to the blank duplicate. Attendance must still inherit 12 hours from the
  // other same-site Employee Master line of normalized number 21808.
  await pool.query(`INSERT INTO hr_dat_id_links(site_id,match_key,biometric_id,register_id,employee_code,name,linked_by)
    VALUES($1,'21808','CMPL21808',$2,'CMLL21808','NIJAMUDDEEN','test')`, [id(1), id(11)]);

  // Matching by number (WCL): the joined employee with no line is found; a joined copy of a line's number is not a second match.
  const by = await matchIds(pool, majri, ['22813', 'CMPL21808', '22809', '2329']);
  assert.deepEqual([by.get('22813').employeeId, by.get('22813').employeeCode, by.get('22813').matches, by.get('22813').designation, by.get('22813').workingHours],
    [id(21), 'CMLL22813', 1, 'TYRE HELPER', '12 hours']);
  assert.deepEqual([by.get('CMPL21808').employeeId, by.get('CMPL21808').matches, by.get('CMPL21808').workingHours], [id(11), 1, '12 hours'],
    'a saved link selects the blank duplicate, which inherits Working Hours from the other same-site line');
  await pool.query('DELETE FROM hr_dat_id_links WHERE site_id=$1 AND match_key=$2', [id(1), '21808']);
  await pool.query('DELETE FROM hr_employee_master_register WHERE id=$1', [id(13)]);
  assert.equal(by.get('22809').matches, 0, 'a joining form still waiting for approval is nobody yet');
  assert.equal(by.get('2329').employeeCode, 'CMLL2329');
  // NCL by A-Form No.: the joined employee of the site by the A-Form No. of his joining form; another site's machine does not find him.
  assert.deepEqual([(await matchIds(pool, jayant, ['7381'])).get('7381').employeeCode], ['CMLL22900']);
  assert.equal((await matchIds(pool, {...jayant, id: id(2)}, ['7381'])).get('7381').matches, 0);

  // The machine ID map to a joined employee: checked, saved with the Directors' OTP, then read by matchIds at this site only.
  const sent = [], audits = [];
  const tx = async fn => { const c = await pool.connect(); try { await c.query('BEGIN'); const out = await fn(c); await c.query('COMMIT'); return out; }
    catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } };
  const call = createRectification(pool, {findSite: async (_db, name) => name === jayant.name ? jayant : majri, validDay: () => true, datRegister: async () => ({}), matchIds, usesAForm, tx,
    audit: async (_db, actor, action, detail) => audits.push({actor, action, detail}), loadHrCalendar: async () => ({rows: []}), today: () => '2026-12-16', maxDays: 31,
    idCandidates, officeHr: async () => ['damini'], canManage: () => false, directors: [{name: 'Mohit Chadda', username: 'mohitchadda'}],
    notify: async (_db, key, to, message) => sent.push(message)});
  const hr = {actor: 'damini', name: 'Damini'};
  const lines = [{row: 2, biometricId: '2626', employeeId: 'CMLL22813'}, {row: 3, biometricId: 'CMPL9832', employeeId: 'CMLL21808'},
    {row: 4, biometricId: '2605', employeeId: 'CMLL22809'}];
  const checked = (await call(hr, 'dat/rectification/map/check', 'POST', {site: majri.name, lines})).lines;
  assert.deepEqual(checked.map(l => [l.row, l.state, l.code]), [[2, 'new', 'CMLL22813'], [3, 'new', 'CMLL21808'], [4, 'error', '']]);
  assert.match(checked[2].problem, /CMLL22809 has a joining form waiting for the Directors' approval/);
  await call(hr, 'dat/rectification/map/otp', 'POST', {site: majri.name, lines: lines.slice(0, 2), directors: ['mohitchadda']});
  const request = (await pool.query("SELECT id FROM hr_dat_edit_requests WHERE action='MAP' AND status='PENDING'")).rows[0].id;
  const otp = sent.join('\n').match(/\b(\d{6})\b/)[1];
  const saved = await call(hr, 'dat/rectification/map/verify', 'POST', {site: majri.name, id: request, otp});
  assert.equal(saved.added, 2);
  const maps = (await call(hr, 'dat/rectification/maps', 'GET', {}, new URLSearchParams({site: majri.name}))).maps;
  assert.deepEqual(maps.map(m => [m.biometricId, m.code, m.live]), [['2626', 'CMLL22813', true], ['CMPL9832', 'CMLL21808', true]]);
  const mapped = await matchIds(pool, majri, ['2626', '9832']);
  assert.deepEqual([mapped.get('2626').employeeCode, mapped.get('2626').mapped, mapped.get('9832').employeeCode], ['CMLL22813', true, 'CMLL21808']);
  assert.equal((await matchIds(pool, {id: id(2), name: 'Sasti OC'}, ['2626'])).get('2626').matches, 0, 'another site is not mapped');
  // A duplicate A-Form on joining forms alone must offer the same choices as attendance.
  for (const [n, siteId, number] of [[31, id(3), '12-93'], [32, id(3), '1293'], [33, id(2), '1293']])
    await record(n, 'employees', 'CMLL230' + n, 'Person ' + n, {siteId, officeData: {'A-Form No.': number}});
  assert.equal((await matchIds(pool, jayant, ['1293'])).get('1293').matches, 2);
  const choices = await call(hr, 'dat/rectification/link', 'GET', {}, new URLSearchParams({site: jayant.name, id: '1293'}));
  assert.deepEqual(choices.lines.map(l => [l.registerId, l.site]), [[id(31), jayant.name], [id(32), jayant.name]]);
  const link = await call(hr, 'dat/rectification/link/otp', 'POST', {site: jayant.name, biometricId: '1293', registerId: id(32), directors: ['mohitchadda']});
  await call(hr, 'dat/rectification/link/verify', 'POST', {site: jayant.name, id: link.id, otp: sent.at(-1).match(/\b(\d{6})\b/)[1]});
  assert.equal((await matchIds(pool, jayant, ['1293'])).get('1293').employeeId, id(32));
  await line(34, id(3), {employeeId: 'CMLL23034', name: 'Register person', aFormNo: '1293'});
  assert.deepEqual((await idCandidates(pool, jayant, '1293')).lines.map(l => l.registerId), [id(34)]);
  assert.equal((await matchIds(pool, jayant, ['1293'])).get('1293').employeeId, id(34));
  assert.deepEqual((await idCandidates(pool, majri, '22813')).lines.map(l => l.registerId), [id(21)]);

  // A joined employee who moves to another site is no longer the map's person here.
  await pool.query(`UPDATE hr_records SET data=jsonb_set(data,'{siteId}',to_jsonb($2::text)) WHERE id=$1`, [id(21), id(2)]);
  assert.equal((await matchIds(pool, majri, ['2626'])).get('2626').mapped, undefined);
  assert.equal((await call(hr, 'dat/rectification/maps', 'GET', {}, new URLSearchParams({site: majri.name}))).maps.find(m => m.biometricId === '2626').live, false);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('biometric attendance matches joined employees, and the machine ID map can map to one', {skip: process.env.HR_QUERY_TEST_DATABASE !== 'true', timeout: 120000}, async () => {
  assert.equal(process.env.PGDATABASE, 'hr_query_test');
  const {default: pg} = await import('pg');
  const setup = new pg.Pool({max: 1});
  await setup.query('DROP SCHEMA IF EXISTS dat_people_test CASCADE; CREATE SCHEMA dat_people_test'); await setup.end();
  const pool = new pg.Pool({max: 5, statement_timeout: 5000, query_timeout: 6000, options: '-c search_path=dat_people_test'});
  try { await datPeopleScenario(pool); } finally { await pool.end(); }
});

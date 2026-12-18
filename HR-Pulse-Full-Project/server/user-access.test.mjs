// User Access (owner, 18 Dec 2026): menu and sub menu rights of each HR login, enforced on every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG, FIXED, KEYS, STARTING_ROLES, cell, cleanAccess, effective, keyOf, pulseMenus, refusal, routeNeed} from './user-access-catalog.mjs';
import {createUserAccess, canManage, changes} from './user-access.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {modules} from './modules.mjs';

const KIND_MENUS = Object.fromEntries(Object.entries(modules).map(([kind, m]) => [kind, m.menu]));
const LOAN = keyOf('Payroll Management', 'Loan and Advances'), LEAVE = keyOf('Employee Master', 'Leave / OD / Gatepass / VTC');
const hr = actor => ({actor, name: actor, permissions: {application: 'HR', hrDesktopAccess: ['Employee Master', 'Payroll Management']}});
const admin = {actor: 'hrhead', role: 'super', permissions: {application: 'HR', adminLevel: 'Admin', hrDesktopAccess: ['Employee Master']}};
const director = {actor: SITE_STAFF_DIRECTORS[0].username, permissions: {application: 'HR', hrDesktopAccess: ['Employee Master']}};

function database({users = [], roles = STARTING_ROLES.map(r => ({...r, version: 1})), newFrom = null, logins = [], people = []} = {}) {
  const state = {users: new Map(users.map(u => [u.actor, {version: 1, access: {}, ...u}])), roles: new Map(roles.map(r => [r.name, r])), settings: {newFrom, telegram: true}, logins: new Map(logins), audit: [], told: [], committed: 0};
  const query = async (sql, p = []) => {
    if (/^(BEGIN|SAVEPOINT|RELEASE|ROLLBACK)/.test(sql)) return {rows: []};
    if (sql === 'COMMIT') { state.committed++; return {rows: []}; }
    if (sql.includes('INSERT INTO hr_audit')) { state.audit.push({actor: p[0], action: p[1], detail: JSON.parse(p[2])}); return {rows: []}; }
    if (sql.includes("FROM hr_audit")) return {rows: state.audit.map(a => ({...a, at: '2026-12-18T05:00:00Z'})).reverse()};
    if (sql.includes('DELETE FROM hr_user_access ')) { state.users.delete(p[0]); return {rows: []}; }
    if (sql.includes('INSERT INTO hr_user_access(')) { const old = state.users.get(p[0]); state.users.set(p[0], {actor: p[0], role: p[1], access: JSON.parse(p[2]), menus: p[3], sites: p[4], version: (old?.version || 0) + 1, updatedBy: p[5]}); return {rows: []}; }
    if (sql.includes('INSERT INTO hr_user_access_roles')) { const old = state.roles.get(p[0]); state.roles.set(p[0], {name: p[0], description: p[1], access: JSON.parse(p[2]), version: (old?.version || 0) + 1}); return {rows: []}; }
    if (sql.includes('INSERT INTO hr_user_access_logins')) { if (!state.logins.has(p[0])) state.logins.set(p[0], new Date().toISOString()); return {rows: []}; }
    if (sql.includes('UPDATE hr_user_access_settings')) { state.settings = {newFrom: p[0] ? state.settings.newFrom || new Date().toISOString() : null, telegram: p[1]}; return {rows: []}; }
    if (sql.includes('FROM hr_user_access_settings')) return {rows: [state.settings]};
    if (sql.includes('FROM hr_user_access_roles')) return {rows: [...state.roles.values()]};
    if (sql.includes('FROM hr_user_access_logins')) return {rows: [...state.logins].map(([actor, firstSeen]) => ({actor, firstSeen}))};
    if (sql.includes('count(*)') && sql.includes('hr_user_access')) return {rows: [{n: [...state.users.values()].filter(u => u.role === p[0]).length}]};
    if (sql.includes('FROM hr_user_access WHERE actor=$1')) return {rows: [state.users.get(p[0])].filter(Boolean)};
    if (sql.includes('FROM hr_user_access')) return {rows: [...state.users.values()]};
    if (sql.includes("FROM hr_records WHERE kind='sites'")) return {rows: [{code: 'WCL-MAJRI', name: 'Majri OC'}, {code: 'WCL-SASTI', name: 'Sasti OC'}, {code: 'NCL-JAYANT', name: 'Jayant OB'}]};
    if (sql.includes('FROM hr_task_people WHERE actor=$1')) return {rows: people.filter(x => x.actor === p[0])};
    if (sql.includes('FROM hr_task_people')) return {rows: people};
    throw new Error('Unexpected SQL: ' + sql);
  };
  const pool = {query, connect: async () => ({query, release() {}})};
  const service = createUserAccess(pool, {notify: async (db, key, actors, message, bot) => { state.told.push({actors, message, bot}); }});
  return {state, service};
}

test('the catalogue: every line once, the fixed lists never kept, the starting roles clean', () => {
  assert.equal(new Set(KEYS).size, KEYS.length);
  assert.ok(KEYS.includes(LOAN) && KEYS.includes('Task Management') && KEYS.includes(keyOf('Other Masters', 'Mess Master')));
  assert.ok(FIXED['Audit Logs'] && FIXED[keyOf('Payroll Management', 'Salary Hold')]);
  for (const role of STARTING_ROLES) {
    assert.deepEqual(cleanAccess(role.access), role.access, role.name);
    assert.ok(!Object.keys(role.access).some(key => FIXED[key]));
  }
  const site = STARTING_ROLES.find(r => r.name === 'Site HR').access;
  assert.equal(site[keyOf('Payroll Management', 'Payroll Processing')].lv, 0);
  assert.equal(site[keyOf('Employee Master', 'Trial Form')].lv, 2);
  assert.ok(CATALOG.every(m => m.label));
});
test('a cell: Delete and Import only with Edit, Print / Export only with access', () => {
  assert.deepEqual(cell({lv: 1, del: true, imp: true}), {lv: 1, del: false, exp: true, imp: false});
  assert.deepEqual(cell({lv: 0, exp: true}), {lv: 0, del: false, exp: false, imp: false});
  assert.deepEqual(cell({lv: 2, del: true, exp: false}), {lv: 2, del: true, exp: false, imp: false});
  assert.deepEqual(cell({lv: 7}), {lv: 0, del: false, exp: false, imp: false});
});
test("the user's own lines lie over the role's; the Pulse menus follow what is open", () => {
  const role = STARTING_ROLES.find(r => r.name === 'Site HR').access;
  const cells = effective(role, {[LOAN]: {lv: 2}, [LEAVE]: {lv: 0}});
  assert.equal(cells[LOAN].lv, 2);
  assert.equal(cells[LEAVE].lv, 0);
  assert.ok(pulseMenus(cells).includes('Payroll Management'));
  assert.ok(!pulseMenus(effective({}, {})).length);
  assert.ok(pulseMenus(effective({}, {[LEAVE]: {lv: 1}})).includes('Leave / OD / Gatepass'));
});
test('which line a request needs', () => {
  const need = (method, path) => routeNeed(method, path, KIND_MENUS);
  assert.deepEqual(need('GET', '/api/loans'), {keys: [LOAN], need: 'view'});
  assert.deepEqual(need('POST', '/api/loans/2f0c1f0e-aaaa-4bbb-8ccc-000000000001'), {keys: [LOAN], need: 'edit'});
  assert.deepEqual(need('POST', '/api/loans/import'), {keys: [LOAN], need: 'imp'});
  assert.equal(need('GET', '/api/records/sites'), null, 'the lists every page reads are never refused');
  assert.equal(need('POST', '/api/records/sites').need, 'edit');
  assert.deepEqual(need('GET', '/api/records/leaveRequests').keys, [LEAVE]);
  assert.equal(need('DELETE', '/api/records/leaveRequests/abc').need, 'del');
  assert.equal(need('POST', '/api/deletion/leaveAllocations/preview').need, 'del');
  assert.equal(need('POST', '/api/import/holidays').need, 'imp');
  assert.equal(need('POST', '/api/import/employees').need, 'edit', 'Submit Employee is an edit, not an import');
  assert.deepEqual(need('GET', '/api/records/trainingSessions').keys, ['Training and Development']);
  assert.equal(need('POST', '/api/attendance/trip-calendar').need, 'view', 'a POST that only reads needs View');
  assert.deepEqual(need('POST', '/api/attendance/dat/rectification/otp'), {keys: [keyOf('Attendance Management', 'Biometric Attendance')], need: 'edit'});
  assert.equal(need('DELETE', '/api/employee-master-register/abc').need, 'del');
  assert.equal(need('POST', '/api/employee-master-update').need, 'imp');
  assert.deepEqual(need('GET', '/api/dashboard/list').keys, ['Dashboard']);
  for (const path of ['/api/config', '/api/lookups', '/api/user-access', '/api/audit-trail', '/api/salary-hold/sheets', '/api/telegram/trial-forms', '/api/request-preview'])
    assert.equal(need('GET', path), null, path);
});
test('the words of a refusal', () => {
  const cells = effective({}, {[LOAN]: {lv: 1}, [LEAVE]: {lv: 2}});
  assert.equal(refusal(cells, routeNeed('GET', '/api/loans')), '');
  assert.match(refusal(cells, routeNeed('POST', '/api/loans')), /Loan and Advances is View only/);
  assert.match(refusal(cells, routeNeed('GET', '/api/payroll')), /no access to Payroll Management › Payroll Processing/);
  assert.match(refusal(cells, routeNeed('POST', '/api/leave-import')), /does not include Import/);
  assert.equal(refusal(cells, null), '');
});

test('a login nobody has set is as before; a Director, a PM and an employee login are never governed', async () => {
  const {service} = database({users: [{actor: 'neha', role: 'Site HR'}]});
  assert.equal((await service.apply(hr('rakesh'))).userAccess, null);
  assert.equal((await service.apply(director)).userAccess, null);
  assert.equal((await service.apply({actor: 'emp', permissions: {application: 'HR', leaveOnly: true, hrDesktopAccess: ['Leave / OD / Gatepass']}})).userAccess, null);
  const neha = await service.apply(hr('neha'));
  assert.equal(neha.userAccess.role, 'Site HR');
  assert.deepEqual(neha.permissions.hrDesktopAccess, ['Employee Master', 'Payroll Management'], 'the menus Pulse gave are not touched');
  service.gate(neha, 'GET', '/api/records/sites');
  service.gate(neha, 'POST', '/api/records/leaveRequests');
  assert.throws(() => service.gate(neha, 'GET', '/api/payroll'), {status: 403});
  assert.throws(() => service.gate(neha, 'POST', '/api/loans'), /View only/);
  service.gate(await service.apply(hr('rakesh')), 'GET', '/api/payroll');
});
test('"New logins need a role": a login first seen after the switch gets nothing; one seen before keeps every menu', async () => {
  const {service, state} = database({newFrom: '2026-12-18T00:00:00Z', logins: [['old', '2026-12-01T00:00:00Z']]});
  assert.equal((await service.apply(hr('old'))).userAccess, null);
  const fresh = await service.apply(hr('fresh'));
  assert.equal(fresh.userAccess.waiting, true);
  assert.throws(() => service.gate(fresh, 'GET', '/api/loans'), {status: 403});
  assert.ok(state.logins.has('fresh'));
});
test('only a Director or an all-site Admin changes access, never their own, never a Director or a PM / employee login', async () => {
  const {service} = database({people: [{actor: 'pm1', hr: false}]});
  assert.equal(canManage(admin), true); assert.equal(canManage(director), true); assert.equal(canManage(hr('neha')), false);
  // Owner, 18 Dec 2026 ("Add my login"): a named manager changes others' access, never its own.
  assert.equal(canManage(hr('stupal')), true); assert.equal(canManage(hr('STUPAL')), true); assert.equal(canManage(hr('stupal2')), false);
  await assert.rejects(service.act(hr('stupal'), {action: 'user', actor: 'stupal', role: 'Site HR', reason: 'because'}), /your own access/);
  assert.equal((await service.read(hr('stupal'))).canWrite, true);
  await assert.rejects(service.act(hr('neha'), {action: 'user', actor: 'x', reason: 'because'}), {status: 403});
  await assert.rejects(service.act(admin, {action: 'user', actor: 'hrhead', role: 'Site HR', reason: 'because'}), /your own access/);
  await assert.rejects(service.act(admin, {action: 'user', actor: director.actor, role: 'Site HR', reason: 'because'}), /Director always/);
  await assert.rejects(service.act(admin, {action: 'user', actor: 'pm1', role: 'Site HR', reason: 'because'}), /PM or employee/);
  await assert.rejects(service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', access: {}, reason: 'no'}), /reason/);
  await assert.rejects(service.act(admin, {action: 'user', actor: 'neha', role: 'Nobody', access: {}, reason: 'because'}), /role from the list/);
  assert.equal((await service.read(hr('neha'))).canWrite, false);
});
test('a save keeps only the lines that differ from the role, is audited, tells the user and applies at once', async () => {
  const {service, state} = database();
  const role = STARTING_ROLES.find(r => r.name === 'Site HR').access;
  assert.equal((await service.apply(hr('neha'))).userAccess, null);
  let page = await service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', access: {...role, [LOAN]: {lv: 2}}, version: 0, reason: 'Site enters loans'});
  assert.deepEqual(state.users.get('neha').access, {[LOAN]: {lv: 2, del: false, exp: true, imp: false}});
  assert.equal(state.audit[0].action, 'SET_USER_ACCESS');
  assert.equal(state.audit[0].detail.first, true);
  assert.deepEqual(state.told[0].actors, ['neha']); assert.equal(state.told[0].bot, 'mt');
  assert.equal(page.users.find(u => u.actor === 'neha').mode, 'set');
  service.gate(await service.apply(hr('neha')), 'POST', '/api/loans');
  // a later change lists what changed; an old version is refused
  await assert.rejects(service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', access: role, version: 0, reason: 'stale tab'}), {status: 409});
  await service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', access: role, version: 1, reason: 'Loans back to view'});
  assert.deepEqual(state.audit[1].detail.changes, ['Payroll Management › Loan and Advances: Edit → View']);
  assert.deepEqual(state.users.get('neha').access, {});
  // changing the role changes its users, except their own lines
  await service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', access: {...role, [LEAVE]: {lv: 1}}, version: 2, reason: 'Leave to view'});
  await service.act(director, {action: 'role', name: 'Site HR', access: {...role, [LEAVE]: {lv: 0}, [keyOf('Payroll Management', 'LPC Salary')]: {lv: 1}}, version: 1, reason: 'Role updated'});
  const cells = (await service.apply(hr('neha'))).userAccess.cells;
  assert.equal(cells[LEAVE].lv, 1); assert.equal(cells[keyOf('Payroll Management', 'LPC Salary')].lv, 1);
  // back to every menu
  await service.act(admin, {action: 'clear', actor: 'neha', version: 3, reason: 'Not needed'});
  assert.equal((await service.apply(hr('neha'))).userAccess, null);
  assert.equal(state.audit.at(-1).action, 'CLEAR_USER_ACCESS');
});
test('settings: the switch for new logins and the Telegram note', async () => {
  const {service, state} = database();
  const page = await service.act(admin, {action: 'settings', newNeedRole: true, telegram: false});
  assert.equal(page.settings.newNeedRole, true); assert.equal(page.settings.telegram, false);
  await service.act(admin, {action: 'user', actor: 'neha', role: 'Payroll', access: STARTING_ROLES.find(r => r.name === 'Payroll').access, version: 0, reason: 'Payroll desk'});
  assert.equal(state.told.length, 0, 'no Telegram note when it is switched off');
  await assert.rejects(service.act(admin, {action: 'settings', newNeedRole: true, telegram: false}), {status: 409});
});
test('changes() names each line that differs', () => {
  const a = effective({}, {[LOAN]: {lv: 2, del: true}}), b = effective({}, {[LOAN]: {lv: 2}});
  assert.deepEqual(changes(a, b), ['Payroll Management › Loan and Advances: Edit + Delete → Edit']);
});

// Owner, 18 Dec 2026: "in this also add site/location option and can get one or more location for the user", "Yes, replace Pulse".
test('locations: one or more per login, replacing the sites Pulse gives, with or without menu rights', async () => {
  const {state, service} = database();
  const jayant = {...hr('neha'), permissions: {...hr('neha').permissions, site: 'NCL-JAYANT'}};
  // Locations only: the menus stay as before, the sites are the ones ticked (wider than Pulse's one site here).
  let out = await service.act(admin, {action: 'user', actor: 'neha', menus: false, sites: ['wcl-majri', 'WCL-SASTI', 'WCL-MAJRI'], reason: 'works at two sites', version: 0});
  const neha = out.users?.find(u => u.actor === 'neha');
  assert.deepEqual(state.users.get('neha').sites, ['WCL-MAJRI', 'WCL-SASTI']);
  assert.equal(state.users.get('neha').menus, false);
  let applied = await service.apply(jayant);
  assert.equal(applied.userAccess, null);
  assert.deepEqual(applied.permissions.site, ['wcl-majri', 'wcl-sasti']);
  assert.equal(applied.pulseSite, 'NCL-JAYANT');
  assert.doesNotThrow(() => service.gate(applied, 'POST', '/api/payroll'));
  assert.match(state.told.at(-1).message, /Locations: Majri OC, Sasti OC/);
  assert.deepEqual(state.audit.at(-1).detail.sites, ['WCL-MAJRI', 'WCL-SASTI']);
  assert.deepEqual(out.sites.map(s => s.code), ['WCL-MAJRI', 'WCL-SASTI', 'NCL-JAYANT']);
  if (neha) { assert.deepEqual(neha.locations, ['WCL-MAJRI', 'WCL-SASTI']); assert.equal(neha.mode, 'asBefore'); }
  // A role with one location; then the locations taken away: Pulse's again, the role stays.
  await service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', sites: ['NCL-JAYANT'], reason: 'now a site HR', version: 1});
  applied = await service.apply({...hr('neha'), permissions: {...hr('neha').permissions, site: 'All'}});
  assert.equal(applied.userAccess.role, 'Site HR'); assert.deepEqual(applied.permissions.site, ['ncl-jayant']);
  await service.act(admin, {action: 'user', actor: 'neha', role: 'Site HR', sites: [], reason: 'sites back to Pulse', version: 2});
  applied = await service.apply(jayant);
  assert.equal(applied.permissions.site, 'NCL-JAYANT'); assert.equal(applied.userAccess.role, 'Site HR');
  assert.match(state.told.at(-1).message, /Locations: as set in Pulse/);
  // No menus and no locations left is the same as Back to as before.
  await service.act(admin, {action: 'user', actor: 'neha', menus: false, sites: ['WCL-MAJRI'], reason: 'only Majri now', version: 3});
  await service.act(admin, {action: 'user', actor: 'neha', menus: false, sites: [], reason: 'nothing set here', version: 4});
  assert.equal(state.users.has('neha'), false); assert.equal(state.audit.at(-1).action, 'CLEAR_USER_ACCESS');
  // Refused: a site Site Master does not have. Never applied: a Director, a login of every site at Admin level.
  await assert.rejects(service.act(admin, {action: 'user', actor: 'neha', menus: false, sites: ['NOWHERE'], reason: 'a wrong site', version: 0}), /not a site of Site Master/);
  state.users.set(admin.actor, {actor: admin.actor, role: '', access: {}, menus: false, sites: ['WCL-MAJRI'], version: 1});
  await service.act(director, {action: 'settings', newNeedRole: false, telegram: false, reason: 'refresh the reading'}).catch(() => {});
  assert.notDeepEqual((await service.apply(admin)).permissions?.site, ['wcl-majri']);
});

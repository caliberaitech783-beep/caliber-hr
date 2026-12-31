/* User Access (owner, 18 Dec 2026, "Yes, build it" after docs/User-Access-Preview.html; its seven suggested answers
   are the rules here, change them only on his word).
   1. Who changes it: the Directors, a login of every site at Admin level and the logins named in
      USER_ACCESS_NAMED_MANAGERS (canManage). Nobody changes their own.
   2. Levels: No access / View / Edit for each menu and sub menu, with Delete, Print / Export and Import ticks.
   3. Day one: a login with no line keeps what it had (every menu). "New logins need a role" is a switch, off until
      a manager turns it on: from then a login first seen later gets nothing until it is given a role.
   4. Locations (owner, 18 Dec 2026, replaces "sites stay Pulse's": "Yes, replace Pulse"): a manager ticks one or more
      locations for a login; in HR Pulse they replace the sites Pulse gives it, narrower or wider (apply puts them in
      profile.permissions.site, which every page's site rule reads). None ticked = as in Pulse. Locations can be set
      while the menus stay as before (menus false). An all-site Admin login and a Director keep every location.
      Pages read from Pulse-II with the person's own Pulse-II login keep Pulse's sites.
   5. Fixed lists (Salary Hold, Audit Trail, this page) and approval routes are not set here.
   6. PM and employee logins stay as they are; only HR logins (isHrStaff) are governed. A Director always has everything.
   7. The login is told on the CALIBER HR bot when its access changes, never the person who changed it.
   The server keeps every menu on a governed login (so the lists every page reads keep working) and refuses the
   requests of a line it has no right to (routeNeed in user-access-catalog.mjs, the gate in app.mjs).
   Login types (owner, 24 Dec 2026, login-types.mjs; replaces rule 6 for a login given a type): every login but a
   Director's and one's own can be opened and given a type (kind: employee, pm, trainer, hr). The type wins over
   Pulse's role inside HR Pulse; with none set the login stays as Pulse gives it. One type for a login, with its
   locations. A login made HR from another type needs a reason and the Directors are told. Many at once: 'bulk'.
   GET  /api/user-access → the page (managers) or the login's own access.
   POST /api/user-access {action:'user'|'bulk'|'clear'|'role'|'settings', …} → managers only, audited (kind userAccess). */
import {isAllSiteAdmin} from './scope.mjs';
import {isHrStaff} from './hr-staff-access.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {modules} from './modules.mjs';
import {queueTelegram} from './telegram.mjs';
import {KIND_NAMES, LOGIN_KINDS, asKind, pulseKindOf} from './login-types.mjs';
import {CATALOG, DRIVER_TRAINER_ACCESS, FIXED, KEYS, LEVELS, STARTING_ROLES, cleanAccess, effective, keyOf, labelOf, refusal, routeNeed, sameCell} from './user-access-catalog.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const lower = value => String(value ?? '').trim().toLowerCase();
const DIRECTORS = SITE_STAFF_DIRECTORS.map(d => lower(d.username));
export const isDirector = profile => DIRECTORS.includes(lower(profile?.actor));
/* Logins that change User Access besides the Directors and the all-site admins, each on the owner's word (18 Dec 2026,
   shown that his own login saw only "Your access": "Add my login"; arjunkeshri and apurvakopulwar on 31 Dec 2026). Never their own access, never a Director's. */
export const USER_ACCESS_NAMED_MANAGERS = Object.freeze(['stupal', 'arjunkeshri', 'apurvakopulwar']);
/* A login given the Employee, PM or Driver Trainer type here never changes User Access, whatever Pulse gives it. */
export const canManage = profile => isDirector(profile) || (!profile?.loginType || profile.loginType === 'hr') && (isAllSiteAdmin(profile) || USER_ACCESS_NAMED_MANAGERS.includes(lower(profile?.actor)));
export const BULK_MAX = 50;
const kindOf = value => LOGIN_KINDS.includes(value) ? value : '';
const typeWords = (kind, role, menus) => kind === 'hr' ? (menus ? `HR · ${role || 'no role'}` : 'HR · every menu') : KIND_NAMES[kind] || 'as Pulse gives';
const KIND_MENUS = Object.fromEntries(Object.entries(modules).map(([kind, m]) => [kind, m.menu]));
const KEEP_MS = 15_000;
const reasonOf = input => { const reason = String(input?.reason ?? '').trim().slice(0, 300); if (reason.length < 5) fail('Write the reason (5 letters at least).'); return reason; };
const cellWords = c => !c.lv ? LEVELS[0] : [LEVELS[c.lv], c.del && 'Delete', c.imp && 'Import', c.lv && !c.exp && 'no Print / Export'].filter(Boolean).join(' + ');
/** The lines that differ, as "Payroll Management › Loan and Advances: View → Edit". */
export function changes(before, after) {
  return KEYS.filter(key => !FIXED[key] && !sameCell(before?.[key], after?.[key])).map(key => `${labelOf(key)}: ${cellWords(effective(before)[key])} → ${cellWords(effective(after)[key])}`);
}

export async function seedUserAccess(db) {
  const {rows} = await db.query('SELECT seeded FROM hr_user_access_settings WHERE id');
  if (rows[0]?.seeded) return openSeparationToRoles(db);
  for (const role of STARTING_ROLES) await db.query('INSERT INTO hr_user_access_roles(name,description,access,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [role.name, role.description, JSON.stringify(role.access), 'system']);
  // Every HR login known so far is an existing login: "new logins need a role" never catches it.
  await db.query('INSERT INTO hr_user_access_logins(actor) SELECT actor FROM hr_task_people ON CONFLICT DO NOTHING').catch(() => {});
  await db.query('UPDATE hr_user_access_settings SET seeded=true WHERE id');
  await openSeparationToRoles(db);
}

/* Owner, 30 Dec 2026: "give Employee Separation access to all HR roles". Once for the roles kept in the database, which do not
   take a new page by themselves: Edit with Print / Export, nothing else of the role changed. The mark and the change are one
   statement, so a second server or a later start never does it again, and a manager's later choice stands. */
export const SEPARATION_ROLES_MARK = 'user-access-separation-roles';
const SEPARATION = keyOf('Employee Master', 'Employee Separation');
async function openSeparationToRoles(db) {
  const {rows} = await db.query(`WITH mark AS (INSERT INTO hr_schema_marks(name) VALUES($1) ON CONFLICT DO NOTHING RETURNING name)
    UPDATE hr_user_access_roles SET access=access||jsonb_build_object($2::text,$3::jsonb),version=version+1,updated_by='system',updated_at=now()
    WHERE EXISTS(SELECT 1 FROM mark) AND coalesce((access->$2::text->>'lv')::int,0)<2 RETURNING name`, [SEPARATION_ROLES_MARK, SEPARATION, JSON.stringify({lv: 2, del: false, exp: true, imp: false})]);
  for (const {name} of rows) await db.query("INSERT INTO hr_audit(actor,action,kind,detail) VALUES('system','SET_ACCESS_ROLE','userAccess',$1)",
    [JSON.stringify({role: name, reason: 'Employee Separation opened to every HR role (owner, 30 Dec 2026)', changes: ['Employee Master › Employee Separation: Edit']})]);
}

export function createUserAccess(pool, {now = Date.now, notify = queueTelegram} = {}) {
  let kept = null, reading = null;
  const seen = new Map();
  async function load() {
    // One after another: the pool is small.
    const users = await pool.query('SELECT actor,role,access,menus,sites,kind,version,updated_by AS "updatedBy",updated_at AS "updatedAt" FROM hr_user_access');
    const roles = await pool.query('SELECT name,description,access,version FROM hr_user_access_roles ORDER BY name');
    const settings = await pool.query('SELECT new_from AS "newFrom",telegram FROM hr_user_access_settings WHERE id');
    const logins = await pool.query('SELECT actor,first_seen AS "firstSeen",pulse_kind AS "pulseKind" FROM hr_user_access_logins');
    return {at: now(), users: new Map(users.rows.map(r => [r.actor, r])), roles: new Map(roles.rows.map(r => [r.name, r])),
      settings: settings.rows[0] || {newFrom: null, telegram: true}, logins: new Map(logins.rows.map(r => [r.actor, r]))};
  }
  /* The saved access, read at most every 15 seconds and at once after a save here. When it cannot be read the last
     reading stands; with none yet (the tables are missing) nobody is governed, as before this page existed. */
  async function state() {
    if (kept && now() - kept.at < KEEP_MS) return kept;
    reading ??= load().then(value => { kept = value; return value; }, error => {
      if (error?.code !== '42P01') console.error('User access could not be read:', error instanceof Error ? error.message : error);
      if (kept) kept = {...kept, at: now()};
      return kept;
    }).finally(() => { reading = null; });
    return reading;
  }
  const cellsOf = (s, row) => effective(s.roles.get(row.role)?.access, row.access);

  /** The profile as its login type (when one is set here), with userAccess: null (not governed: as before) or
      {role, cells}. Never fails a request. */
  async function apply(profile) {
    try {
      const actor = lower(profile?.actor);
      if (!actor || isDirector(profile)) return {...profile, userAccess: null};
      const s = await state();
      if (!s) return {...profile, userAccess: null};
      // What Pulse makes of the login is kept, so the page can say it and "as Pulse gives" can be shown.
      const natural = pulseKindOf(profile), known = s.logins.get(actor);
      if ((!known || known.pulseKind !== natural) && seen.get(actor) !== natural) {
        if (seen.size > 5000) seen.clear();
        seen.set(actor, natural);
        pool.query('INSERT INTO hr_user_access_logins(actor,pulse_kind) VALUES($1,$2) ON CONFLICT(actor) DO UPDATE SET pulse_kind=EXCLUDED.pulse_kind', [actor, natural]).catch(() => seen.delete(actor));
      }
      const saved = s.users.get(actor), kind = kindOf(saved?.kind), admin = isAllSiteAdmin(profile);
      if (kind) profile = asKind(profile, kind);
      // Locations set here replace the sites Pulse gives (never for a login of every site at Admin level).
      if (saved?.sites?.length && !admin) profile = {...profile, pulseSite: profile.permissions?.site ?? null, permissions: {...profile.permissions, site: saved.sites.map(lower)}};
      if (kind === 'trainer') return {...profile, userAccess: {role: KIND_NAMES.trainer, cells: effective(DRIVER_TRAINER_ACCESS, {})}};
      if (!isHrStaff(profile)) return {...profile, userAccess: null};
      const row = saved && saved.menus !== false ? saved : null;
      if (row) return {...profile, userAccess: {role: row.role, cells: cellsOf(s, row)}};
      if (kind === 'hr') return {...profile, userAccess: null};
      const from = s.settings.newFrom ? new Date(s.settings.newFrom).getTime() : null, first = known?.firstSeen;
      const isNew = from != null && (!first || new Date(first).getTime() > from);
      return {...profile, userAccess: isNew ? {role: '', cells: effective({}, {}), waiting: true} : null};
    } catch { return {...profile, userAccess: null}; }
  }
  /** Throws 403 when the login's access does not allow the request. This page's own route is never refused. */
  function gate(profile, method, path) {
    if (!profile?.userAccess) return;
    // The employee list is a lookup every governed login may read; a Driver Trainer never reads employee records.
    if (profile.loginType === 'trainer' && /^\/api\/records\/employees(\/|$)/.test(path)) fail('A Driver Trainer login does not open employee records.', 403);
    const message = refusal(profile.userAccess.cells, routeNeed(method, path, KIND_MENUS));
    if (message) fail(message, 403);
  }

  async function read(profile) {
    const own = profile?.userAccess ? {role: profile.userAccess.role, cells: profile.userAccess.cells, waiting: !!profile.userAccess.waiting} : null;
    if (!canManage(profile)) return {canWrite: false, own, catalog: CATALOG, fixed: FIXED, levels: LEVELS};
    kept = null;
    const s = await state();
    if (!s) fail('User Access is not set up yet on the server.', 503);
    const people = (await pool.query('SELECT actor,name,role,sites,scope,hr,seen_at AS "seenAt" FROM hr_task_people ORDER BY name').catch(() => ({rows: []}))).rows;
    const known = new Set(people.map(p => p.actor));
    for (const actor of s.users.keys()) if (!known.has(actor)) people.push({actor, name: actor, role: '', sites: [], scope: 'none', hr: true, seenAt: null});
    people.sort((a, b) => String(a.name || a.actor).localeCompare(String(b.name || b.actor)));
    const from = s.settings.newFrom ? new Date(s.settings.newFrom).getTime() : null;
    const users = people.map(p => {
      const saved = s.users.get(p.actor), row = saved && saved.menus !== false ? saved : null, director = DIRECTORS.includes(p.actor);
      // What Pulse makes of the login: as noted at its sign-in; before that, as the task list last saw it.
      const kindSet = director ? '' : kindOf(saved?.kind), noted = s.logins.get(p.actor)?.pulseKind;
      const pulseKind = director ? 'hr' : kindOf(noted) || (kindSet || p.seenAt === null && !noted ? '' : p.hr === false ? (/\bproject manager\b|\bpm\b/i.test(String(p.role || '').replace(/[^a-z]+/gi, ' ')) ? 'pm' : 'employee') : 'hr');
      const type = kindSet || pulseKind || 'hr';
      const kind = director ? 'director' : type === 'hr' ? 'hr' : 'fixed';
      const first = s.logins.get(p.actor)?.firstSeen, waiting = kind === 'hr' && !kindSet && !row && from != null && (!first || new Date(first).getTime() > from);
      return {actor: p.actor, name: p.name || p.actor, pulseRole: p.role || '', sites: p.scope === 'all' ? ['All sites'] : (p.sites || []), seenAt: p.seenAt, kind,
        type, kindSet, pulseKind,
        mode: kind !== 'hr' ? 'fixed' : row ? 'set' : waiting ? 'waiting' : 'asBefore', menus: !!row,
        role: kind === 'hr' && row ? row.role : '', own: kind === 'hr' && row ? cleanAccess(row.access, {sparse: true}) : {}, version: saved?.version || 0,
        locations: !director && saved?.sites?.length ? saved.sites : null, updatedBy: saved?.updatedBy || '', updatedAt: saved?.updatedAt || null};
    });
    const history = (await pool.query("SELECT actor,action,detail,created_at AS at FROM hr_audit WHERE kind='userAccess' ORDER BY id DESC LIMIT 300")).rows;
    const sites = (await pool.query("SELECT code,name FROM hr_records WHERE kind='sites' AND code<>'' ORDER BY name")).rows;
    return {canWrite: true, me: lower(profile.actor), own, catalog: CATALOG, fixed: FIXED, levels: LEVELS, sites, bulkMax: BULK_MAX, trainerAccess: DRIVER_TRAINER_ACCESS,
      roles: [...s.roles.values()].map(r => ({name: r.name, description: r.description, access: cleanAccess(r.access), version: r.version})),
      users, settings: {newNeedRole: from != null, newFrom: s.settings.newFrom, telegram: s.settings.telegram !== false}, history};
  }

  async function act(profile, input) {
    if (!canManage(profile)) fail('Only a Director, an all-site Admin login or a named manager changes User Access.', 403);
    const me = lower(profile.actor), action = String(input?.action || '');
    const db = await pool.connect();
    const told = [];
    try {
      await db.query('BEGIN');
      const audit = (name, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'userAccess',NULL,$3)", [me, name, JSON.stringify(detail)]);
      const roles = new Map((await db.query('SELECT name,description,access,version FROM hr_user_access_roles FOR UPDATE')).rows.map(r => [r.name, r]));
      const telegram = (await db.query('SELECT telegram FROM hr_user_access_settings WHERE id')).rows[0]?.telegram !== false;
      const back = 'Your HR Pulse access was put back as Pulse gives it: your login type, menus and locations are those of Caliber Pulse.';
      const check = actor => {
        if (!/^[-a-z0-9_.@]{1,100}$/.test(actor)) fail('Choose the user.');
        if (actor === me) fail('You cannot change your own access. Ask another Director or all-site Admin.', 403);
        if (DIRECTORS.includes(actor)) fail('A Director always has every menu: it is not set here.');
      };
      /* One login. In a bulk save its locations and version are kept as they are. Gives what happened, or null when
         nothing differs. */
      async function setUser(actor, input, bulk) {
        const row = (await db.query('SELECT role,access,menus,sites,kind,version FROM hr_user_access WHERE actor=$1 FOR UPDATE', [actor])).rows[0];
        if (!bulk && (row?.version || 0) !== Number(input.version || 0)) fail('This user was changed by someone else meanwhile. Open the user again.', 409);
        const person = (await db.query('SELECT name,hr FROM hr_task_people WHERE actor=$1', [actor]).catch(() => ({rows: []}))).rows[0];
        const noted = (await db.query('SELECT pulse_kind AS "pulseKind" FROM hr_user_access_logins WHERE actor=$1', [actor]).catch(() => ({rows: []}))).rows[0]?.pulseKind;
        const kindBefore = kindOf(row?.kind), natural = kindOf(noted) || (kindBefore || !person ? '' : person.hr === false ? 'employee' : 'hr');
        if (input.kind !== undefined && input.kind !== '' && !kindOf(input.kind)) fail('Choose a login type from the list.');
        const kind = input.kind === undefined ? kindBefore : kindOf(input.kind);
        const typeBefore = kindBefore || natural || 'hr', type = kind || natural || 'hr', isHr = type === 'hr';
        const menus = isHr && input.menus !== false, role = menus ? String(input.role || '').trim() : '';
        if (role && !roles.has(role)) fail('Choose a role from the list.');
        const before = row && row.menus !== false && typeBefore === 'hr' ? effective(roles.get(row.role)?.access, row.access) : null;
        const sitesBefore = row?.sites?.length ? [...row.sites].sort() : null;
        // Locations: Site Master codes, kept as Site Master writes them; none = as in Pulse.
        let sites = sitesBefore, siteNames = '';
        if (!bulk) {
          sites = null;
          if (Array.isArray(input.sites) && input.sites.length) {
            const known = new Map((await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND code<>''")).rows.map(r => [lower(r.code), r]));
            const wanted = [...new Set(input.sites.map(lower).filter(Boolean))];
            const unknown = wanted.find(code => !known.has(code));
            if (unknown || wanted.length > 60) fail(unknown ? `"${unknown}" is not a site of Site Master.` : 'Too many locations.');
            sites = wanted.map(code => known.get(code).code).sort();
            siteNames = [...new Set(wanted.map(code => known.get(code).name))].join(', ');
          }
        }
        const sitesChanged = JSON.stringify(sites) !== JSON.stringify(sitesBefore);
        const name = person?.name || actor;
        if (!menus && !sites && !kind) {
          // Nothing left to keep here: the same as Back to as Pulse gives.
          if (!row) return null;
          await db.query('DELETE FROM hr_user_access WHERE actor=$1', [actor]);
          await audit('CLEAR_USER_ACCESS', {user: actor, reason, role: row.role, before, sitesBefore, ...(kindBefore ? {kindBefore} : {})});
          if (telegram) told.push({actors: [actor], text: back});
          return {actor, name, type, typeBefore, role: ''};
        }
        const base = effective(roles.get(role)?.access, {}), wanted = menus ? cleanAccess(input.access) : {};
        const own = menus ? Object.fromEntries(Object.entries(wanted).filter(([key, value]) => !sameCell(value, base[key]))) : {};
        const after = effective(base, own), lines = menus && before ? changes(before, after) : [];
        const menusBefore = !!row && row.menus !== false && typeBefore === 'hr';
        if (row && kind === kindBefore && menusBefore === menus && (row.role || '') === role && !lines.length && !sitesChanged && (menus || !menusBefore)) return null;
        await db.query(`INSERT INTO hr_user_access(actor,role,access,menus,sites,updated_by,kind) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT(actor) DO UPDATE SET role=EXCLUDED.role,access=EXCLUDED.access,menus=EXCLUDED.menus,sites=EXCLUDED.sites,kind=EXCLUDED.kind,version=hr_user_access.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [actor, role, JSON.stringify(own), menus, sites, me, kind]);
        const typeChanged = type !== typeBefore || kind !== kindBefore;
        await audit('SET_USER_ACCESS', {user: actor, reason, role, roleBefore: before ? row.role : null, first: menus && !before, menus, changes: lines.slice(0, 200), own,
          ...(sitesChanged ? {sites, sitesBefore} : {}), ...(typeChanged ? {kind, kindBefore, type, typeBefore} : {}), ...(bulk ? {bulk: true} : {})});
        const open = KEYS.filter(key => after[key]?.lv > 0).length;
        const typeText = typeChanged ? `Login type: ${typeWords(type, role, menus)}${kind ? '' : ' (as Pulse gives)'}` : '';
        const menuText = !isHr ? '' : menus ? `Role: ${role || 'none'}\nMenus and sub menus open to you: ${open}${lines.length ? '\n' + lines.slice(0, 12).map(l => '• ' + l).join('\n') : ''}${lines.length > 12 ? `\n… and ${lines.length - 12} more` : ''}` : before ? 'Menus: every menu, as before.' : '';
        const siteText = sitesChanged ? `Locations: ${sites ? siteNames : 'as set in Pulse'}` : '';
        if (telegram) told.push({actors: [actor], text: ['Your HR Pulse access was changed.', typeText, menuText, siteText].filter(Boolean).join('\n')});
        return {actor, name, type, typeBefore, role, menus, siteNames: sites ? siteNames || sites.join(', ') : ''};
      }
      /* A login made HR from another type reads other employees' records: the Directors are told, whatever the
         Telegram switch says, never the Director who did it. */
      const tellDirectors = (made, why) => {
        const list = made.filter(m => m && m.type === 'hr' && m.typeBefore !== 'hr');
        if (!list.length) return;
        told.push({actors: DIRECTORS.filter(d => d !== me), text: [`${list.length === 1 ? 'A login was' : list.length + ' logins were'} made HR in HR Pulse by ${me}.`,
          ...list.slice(0, 50).map(m => `• ${m.name} (${m.actor}): ${KIND_NAMES[m.typeBefore] || m.typeBefore} → ${typeWords('hr', m.role, m.menus)}${m.siteNames ? ' · ' + m.siteNames : ''}`),
          'An HR login reads other employees\' records at its locations.', `Reason: ${why}`].join('\n')});
      };
      let reason = '';
      if (action === 'user' || action === 'clear') {
        const actor = lower(input.actor);
        check(actor);
        reason = reasonOf(input);
        if (action === 'clear') {
          const row = (await db.query('SELECT role,access,menus,sites,kind,version FROM hr_user_access WHERE actor=$1 FOR UPDATE', [actor])).rows[0];
          if ((row?.version || 0) !== Number(input.version || 0)) fail('This user was changed by someone else meanwhile. Open the user again.', 409);
          if (!row) fail('This user has no access set.', 409);
          await db.query('DELETE FROM hr_user_access WHERE actor=$1', [actor]);
          await audit('CLEAR_USER_ACCESS', {user: actor, reason, role: row.role, before: row.menus !== false ? effective(roles.get(row.role)?.access, row.access) : null,
            sitesBefore: row.sites?.length ? [...row.sites].sort() : null, ...(kindOf(row.kind) ? {kindBefore: row.kind} : {})});
          if (telegram) told.push({actors: [actor], text: back});
          const noted = (await db.query('SELECT pulse_kind AS "pulseKind" FROM hr_user_access_logins WHERE actor=$1', [actor]).catch(() => ({rows: []}))).rows[0]?.pulseKind;
          if (kindOf(row.kind) && row.kind !== 'hr' && noted === 'hr') tellDirectors([{actor, name: actor, type: 'hr', typeBefore: row.kind, role: '', menus: false}], reason);
        } else {
          const done = await setUser(actor, input, false);
          if (!done) fail('Nothing was changed.', 409);
          tellDirectors([done], reason);
        }
      } else if (action === 'bulk') {
        // Many logins, one type, one reason (owner, 24 Dec 2026). Each keeps its own locations.
        const actors = [...new Set((Array.isArray(input.actors) ? input.actors : []).map(lower).filter(Boolean))];
        if (!actors.length) fail('Tick the logins first.');
        if (actors.length > BULK_MAX) fail(`At most ${BULK_MAX} logins at once.`);
        if (input.kind !== '' && !kindOf(input.kind)) fail('Choose a login type from the list.');
        actors.forEach(check);
        reason = reasonOf(input);
        const made = [];
        for (const actor of actors) made.push(await setUser(actor, {kind: input.kind, role: input.role, menus: input.menus, access: effective(roles.get(String(input.role || '').trim())?.access, {})}, true));
        if (!made.some(Boolean)) fail('Nothing was changed: the ticked logins already are of this type.', 409);
        tellDirectors(made, reason);
      } else if (action === 'role') {
        const name = String(input.name || '').trim().replace(/\s+/g, ' ');
        if (!/^[A-Za-z0-9][A-Za-z0-9 ()&/.,-]{1,59}$/.test(name)) fail('Role name: 2 to 60 letters, figures or spaces.');
        const reason = reasonOf(input), row = roles.get(name);
        if ((row?.version || 0) !== Number(input.version || 0)) fail(row ? 'This role was changed by someone else meanwhile. Open it again.' : 'A role of this name is no longer there.', 409);
        const access = cleanAccess(input.access), description = String(input.description ?? row?.description ?? '').trim().slice(0, 200);
        const lines = row ? changes(cleanAccess(row.access), access) : [];
        if (row && !lines.length && description === row.description) fail('Nothing was changed.', 409);
        await db.query(`INSERT INTO hr_user_access_roles(name,description,access,updated_by) VALUES($1,$2,$3,$4)
          ON CONFLICT(name) DO UPDATE SET description=EXCLUDED.description,access=EXCLUDED.access,version=hr_user_access_roles.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [name, description, JSON.stringify(access), me]);
        const users = (await db.query('SELECT count(*)::int AS n FROM hr_user_access WHERE role=$1', [name])).rows[0]?.n || 0;
        await audit('SET_ACCESS_ROLE', {role: name, reason, first: !row, users, changes: lines.slice(0, 200)});
      } else if (action === 'settings') {
        const current = (await db.query('SELECT new_from AS "newFrom",telegram FROM hr_user_access_settings WHERE id FOR UPDATE')).rows[0] || {};
        const wantNew = input.newNeedRole === true, wantTelegram = input.telegram !== false;
        if (wantNew === (current.newFrom != null) && wantTelegram === (current.telegram !== false)) fail('Nothing was changed.', 409);
        await db.query('UPDATE hr_user_access_settings SET new_from=CASE WHEN $1 THEN COALESCE(new_from,now()) ELSE NULL END,telegram=$2,updated_by=$3,updated_at=now() WHERE id', [wantNew, wantTelegram, me]);
        await audit('SET_USER_ACCESS_SETTINGS', {newNeedRole: wantNew, telegram: wantTelegram, before: {newNeedRole: current.newFrom != null, telegram: current.telegram !== false}});
      } else fail('Unknown action.');
      for (const [i, note] of told.entries()) {
        if (!note.actors.length) continue;
        // On its own savepoint: a Telegram note that cannot be queued never undoes the save.
        await db.query('SAVEPOINT told');
        try { await notify(db, `user-access:${note.actors[0]}:${now()}:${i}`, note.actors, '🔐 ' + note.text, 'mt'); await db.query('RELEASE SAVEPOINT told'); }
        catch { await db.query('ROLLBACK TO SAVEPOINT told'); }
      }
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
    kept = null;
    return read(profile);
  }
  return {apply, gate, read, act};
}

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
   GET  /api/user-access → the page (managers) or the login's own access.
   POST /api/user-access {action:'user'|'clear'|'role'|'settings', …} → managers only, audited (kind userAccess). */
import {isAllSiteAdmin} from './scope.mjs';
import {isHrStaff} from './hr-staff-access.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {modules} from './modules.mjs';
import {queueTelegram} from './telegram.mjs';
import {CATALOG, FIXED, KEYS, LEVELS, STARTING_ROLES, cleanAccess, effective, labelOf, refusal, routeNeed, sameCell} from './user-access-catalog.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const lower = value => String(value ?? '').trim().toLowerCase();
const DIRECTORS = SITE_STAFF_DIRECTORS.map(d => lower(d.username));
export const isDirector = profile => DIRECTORS.includes(lower(profile?.actor));
/* Logins that change User Access besides the Directors and the all-site admins, each on the owner's word (18 Dec 2026,
   shown that his own login saw only "Your access": "Add my login"). Never their own access, never a Director's. */
export const USER_ACCESS_NAMED_MANAGERS = Object.freeze(['stupal']);
export const canManage = profile => isDirector(profile) || isAllSiteAdmin(profile) || USER_ACCESS_NAMED_MANAGERS.includes(lower(profile?.actor));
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
  if (rows[0]?.seeded) return;
  for (const role of STARTING_ROLES) await db.query('INSERT INTO hr_user_access_roles(name,description,access,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [role.name, role.description, JSON.stringify(role.access), 'system']);
  // Every HR login known so far is an existing login: "new logins need a role" never catches it.
  await db.query('INSERT INTO hr_user_access_logins(actor) SELECT actor FROM hr_task_people ON CONFLICT DO NOTHING').catch(() => {});
  await db.query('UPDATE hr_user_access_settings SET seeded=true WHERE id');
}

export function createUserAccess(pool, {now = Date.now, notify = queueTelegram} = {}) {
  let kept = null, reading = null;
  const seen = new Set();
  async function load() {
    // One after another: the pool is small.
    const users = await pool.query('SELECT actor,role,access,menus,sites,version,updated_by AS "updatedBy",updated_at AS "updatedAt" FROM hr_user_access');
    const roles = await pool.query('SELECT name,description,access,version FROM hr_user_access_roles ORDER BY name');
    const settings = await pool.query('SELECT new_from AS "newFrom",telegram FROM hr_user_access_settings WHERE id');
    const logins = await pool.query('SELECT actor,first_seen AS "firstSeen" FROM hr_user_access_logins');
    return {at: now(), users: new Map(users.rows.map(r => [r.actor, r])), roles: new Map(roles.rows.map(r => [r.name, r])),
      settings: settings.rows[0] || {newFrom: null, telegram: true}, logins: new Map(logins.rows.map(r => [r.actor, r.firstSeen]))};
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

  /** The profile with userAccess: null (not governed: as before) or {role, cells}. Never fails a request. */
  async function apply(profile) {
    try {
      const actor = lower(profile?.actor);
      if (!actor || !isHrStaff(profile) || isDirector(profile)) return {...profile, userAccess: null};
      const s = await state();
      if (!s) return {...profile, userAccess: null};
      if (!s.logins.has(actor) && !seen.has(actor)) {
        if (seen.size > 5000) seen.clear();
        seen.add(actor);
        pool.query('INSERT INTO hr_user_access_logins(actor) VALUES($1) ON CONFLICT DO NOTHING', [actor]).catch(() => seen.delete(actor));
      }
      const saved = s.users.get(actor), row = saved && saved.menus !== false ? saved : null;
      // Locations set here replace the sites Pulse gives (never for a login of every site at Admin level).
      if (saved?.sites?.length && !isAllSiteAdmin(profile)) profile = {...profile, pulseSite: profile.permissions?.site ?? null, permissions: {...profile.permissions, site: saved.sites.map(lower)}};
      if (row) return {...profile, userAccess: {role: row.role, cells: cellsOf(s, row)}};
      const from = s.settings.newFrom ? new Date(s.settings.newFrom).getTime() : null, first = s.logins.get(actor);
      const isNew = from != null && (!first || new Date(first).getTime() > from);
      return {...profile, userAccess: isNew ? {role: '', cells: effective({}, {}), waiting: true} : null};
    } catch { return {...profile, userAccess: null}; }
  }
  /** Throws 403 when the login's access does not allow the request. This page's own route is never refused. */
  function gate(profile, method, path) {
    if (!profile?.userAccess) return;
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
    const from = s.settings.newFrom ? new Date(s.settings.newFrom).getTime() : null;
    const users = people.map(p => {
      const saved = s.users.get(p.actor), row = saved && saved.menus !== false ? saved : null, director = DIRECTORS.includes(p.actor);
      const kind = director ? 'director' : p.hr === false ? 'fixed' : 'hr';
      const first = s.logins.get(p.actor), waiting = kind === 'hr' && !row && from != null && (!first || new Date(first).getTime() > from);
      return {actor: p.actor, name: p.name || p.actor, pulseRole: p.role || '', sites: p.scope === 'all' ? ['All sites'] : (p.sites || []), seenAt: p.seenAt, kind,
        mode: kind !== 'hr' ? 'fixed' : row ? 'set' : waiting ? 'waiting' : 'asBefore', menus: !!row,
        role: row?.role || '', own: row ? cleanAccess(row.access, {sparse: true}) : {}, version: saved?.version || 0,
        locations: kind === 'hr' && saved?.sites?.length ? saved.sites : null, updatedBy: saved?.updatedBy || '', updatedAt: saved?.updatedAt || null};
    });
    const history = (await pool.query("SELECT actor,action,detail,created_at AS at FROM hr_audit WHERE kind='userAccess' ORDER BY id DESC LIMIT 300")).rows;
    const sites = (await pool.query("SELECT code,name FROM hr_records WHERE kind='sites' AND code<>'' ORDER BY name")).rows;
    return {canWrite: true, me: lower(profile.actor), own, catalog: CATALOG, fixed: FIXED, levels: LEVELS, sites,
      roles: [...s.roles.values()].map(r => ({name: r.name, description: r.description, access: cleanAccess(r.access), version: r.version})),
      users, settings: {newNeedRole: from != null, newFrom: s.settings.newFrom, telegram: s.settings.telegram !== false}, history};
  }

  async function act(profile, input) {
    if (!canManage(profile)) fail('Only a Director, an all-site Admin login or a named manager changes User Access.', 403);
    const me = lower(profile.actor), action = String(input?.action || '');
    const db = await pool.connect();
    let told = null;
    try {
      await db.query('BEGIN');
      const audit = (name, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'userAccess',NULL,$3)", [me, name, JSON.stringify(detail)]);
      const roles = new Map((await db.query('SELECT name,description,access,version FROM hr_user_access_roles FOR UPDATE')).rows.map(r => [r.name, r]));
      const telegram = (await db.query('SELECT telegram FROM hr_user_access_settings WHERE id')).rows[0]?.telegram !== false;
      if (action === 'user' || action === 'clear') {
        const actor = lower(input.actor);
        if (!/^[-a-z0-9_.@]{1,100}$/.test(actor)) fail('Choose the user.');
        if (actor === me) fail('You cannot change your own access. Ask another Director or all-site Admin.', 403);
        if (DIRECTORS.includes(actor)) fail('A Director always has every menu: it is not set here.');
        const person = (await db.query('SELECT hr FROM hr_task_people WHERE actor=$1', [actor]).catch(() => ({rows: []}))).rows[0];
        if (person && person.hr === false) fail('This is a PM or employee login: its access stays as it is and is not set here.');
        const reason = reasonOf(input);
        const row = (await db.query('SELECT role,access,menus,sites,version FROM hr_user_access WHERE actor=$1 FOR UPDATE', [actor])).rows[0];
        if ((row?.version || 0) !== Number(input.version || 0)) fail('This user was changed by someone else meanwhile. Open the user again.', 409);
        const before = row && row.menus !== false ? effective(roles.get(row.role)?.access, row.access) : null;
        const sitesBefore = row?.sites?.length ? [...row.sites].sort() : null;
        const back = 'Your HR Pulse access was put back as before User Access: every menu, and the locations Pulse gives you.';
        if (action === 'clear') {
          if (!row) fail('This user has no access set.', 409);
          await db.query('DELETE FROM hr_user_access WHERE actor=$1', [actor]);
          await audit('CLEAR_USER_ACCESS', {user: actor, reason, role: row.role, before, sitesBefore});
          told = telegram && {actor, text: back};
        } else {
          const menus = input.menus !== false, role = menus ? String(input.role || '').trim() : '';
          if (role && !roles.has(role)) fail('Choose a role from the list.');
          // Locations: Site Master codes, kept as Site Master writes them; none = as in Pulse.
          let sites = null, siteNames = '';
          if (Array.isArray(input.sites) && input.sites.length) {
            const known = new Map((await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND code<>''")).rows.map(r => [lower(r.code), r]));
            const wanted = [...new Set(input.sites.map(lower).filter(Boolean))];
            const unknown = wanted.find(code => !known.has(code));
            if (unknown || wanted.length > 60) fail(unknown ? `"${unknown}" is not a site of Site Master.` : 'Too many locations.');
            sites = wanted.map(code => known.get(code).code).sort();
            siteNames = [...new Set(wanted.map(code => known.get(code).name))].join(', ');
          }
          const sitesChanged = JSON.stringify(sites) !== JSON.stringify(sitesBefore);
          if (!menus && !sites) {
            // Nothing left to keep here: the same as Back to as before.
            if (!row) fail('Nothing was changed.', 409);
            await db.query('DELETE FROM hr_user_access WHERE actor=$1', [actor]);
            await audit('CLEAR_USER_ACCESS', {user: actor, reason, role: row.role, before, sitesBefore});
            told = telegram && {actor, text: back};
          } else {
            const base = effective(roles.get(role)?.access, {}), wanted = menus ? cleanAccess(input.access) : {};
            const own = menus ? Object.fromEntries(Object.entries(wanted).filter(([key, value]) => !sameCell(value, base[key]))) : {};
            const after = effective(base, own), lines = menus && before ? changes(before, after) : [];
            if (row && (row.menus !== false) === menus && row.role === role && !lines.length && !sitesChanged) fail('Nothing was changed.', 409);
            await db.query(`INSERT INTO hr_user_access(actor,role,access,menus,sites,updated_by) VALUES($1,$2,$3,$4,$5,$6)
              ON CONFLICT(actor) DO UPDATE SET role=EXCLUDED.role,access=EXCLUDED.access,menus=EXCLUDED.menus,sites=EXCLUDED.sites,version=hr_user_access.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()`,
              [actor, role, JSON.stringify(own), menus, sites, me]);
            await audit('SET_USER_ACCESS', {user: actor, reason, role, roleBefore: before ? row.role : null, first: menus && !before, menus, changes: lines.slice(0, 200), own,
              ...(sitesChanged ? {sites, sitesBefore} : {})});
            const open = KEYS.filter(key => after[key]?.lv > 0).length;
            const menuText = menus ? `Role: ${role || 'none'}\nMenus and sub menus open to you: ${open}${lines.length ? '\n' + lines.slice(0, 12).map(l => '• ' + l).join('\n') : ''}${lines.length > 12 ? `\n… and ${lines.length - 12} more` : ''}` : before ? 'Menus: every menu, as before.' : '';
            const siteText = sitesChanged ? `Locations: ${sites ? siteNames : 'as set in Pulse'}` : '';
            told = telegram && {actor, text: ['Your HR Pulse access was changed.', menuText, siteText].filter(Boolean).join('\n')};
          }
        }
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
      if (told) {
        // On its own savepoint: a Telegram note that cannot be queued never undoes the save.
        await db.query('SAVEPOINT told');
        try { await notify(db, `user-access:${told.actor}:${now()}`, [told.actor], '🔐 ' + told.text, 'mt'); await db.query('RELEASE SAVEPOINT told'); }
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

/* Approval Master › Rectification OTP (owner, 29 Nov 2026: "edit option ke liye hierarchy sabhi site ke liye").
   One line per site of the Rectification site list (hr_records kind 'sites'): the Office HR who may request the
   Directors' OTP and enter it, and the Directors who get it on CMLLHRBOT. Keyed by the site itself, so a site name
   that differs from the Trial Hierarchy's ("Dhoptala OC" / "Dhoptala OB 2nd") never loses its Office HR.
   A site with no saved line falls back to the Office HR of Approval Master › Hierarchy and all the Directors.
   A saved line with no Office HR means nobody can request the OTP there.

   GET  attendance/dat/otp-routes                                  → every site with its route, and whether this login may change it
   POST attendance/dat/otp-routes {site,officeHr:[username],directors:[username]}  → head office logins only */
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const norm = value => String(value ?? '').trim().toLowerCase();
export const MAX_OFFICE_HR = 10;

/** Office HR usernames as typed: comma or space separated, lower case, Pulse username characters only. */
export function cleanUsernames(value) {
  const list = (Array.isArray(value) ? value : String(value ?? '').split(/[,\s]+/)).map(norm).filter(Boolean);
  const bad = list.find(u => !/^[-a-z0-9_.@]{1,100}$/.test(u));
  if (bad) fail(`"${bad}" is not a Pulse username.`);
  const out = [...new Set(list)];
  if (out.length > MAX_OFFICE_HR) fail(`Enter up to ${MAX_OFFICE_HR} Office HR usernames for one site.`);
  return out;
}

/** The route of a site: its saved line, else the Hierarchy's Office HR with every Director. */
export function siteRoute(saved, fallbackOfficeHr, directors) {
  if (saved) {
    const chosen = new Set((saved.directors || []).map(norm));
    const selected = director => [director.username, ...(director.legacyUsernames || [])].some(username => chosen.has(norm(username)));
    return {officeHr: (saved.office_hr || []).map(norm), directors: directors.filter(selected), source: 'saved',
      updatedBy: saved.updated_by || '', updatedAt: saved.updated_at ? new Date(saved.updated_at).toISOString() : ''};
  }
  return {officeHr: [...new Set((fallbackOfficeHr || []).map(norm).filter(Boolean))], directors: [...directors], source: 'hierarchy', updatedBy: '', updatedAt: ''};
}

/** deps: tx, audit, hierarchyOfficeHr(db, siteName) → usernames, directors [{name,username}], canManage(profile). */
export function createOtpRoutes(pool, {tx, audit, hierarchyOfficeHr = async () => [], directors = [], canManage = () => false}) {
  const savedOf = async (db, siteId) => (await db.query('SELECT site_id,office_hr,directors,updated_by,updated_at FROM hr_dat_otp_routes WHERE site_id=$1', [siteId])).rows[0];
  /** Used by Rectification for every OTP request and check. */
  async function routeFor(db, site) {
    const saved = await savedOf(db, site.id);
    return siteRoute(saved, saved ? [] : await hierarchyOfficeHr(db, site.name), directors);
  }
  async function api(profile, route, method, input) {
    if (route !== 'dat/otp-routes') fail('Not found', 404);
    if (method === 'GET') {
      const sites = (await pool.query(`SELECT id,name FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED') ORDER BY name`)).rows;
      const saved = new Map((await pool.query('SELECT site_id,office_hr,directors,updated_by,updated_at FROM hr_dat_otp_routes')).rows.map(r => [String(r.site_id), r]));
      const rows = [];
      for (const s of sites) {
        const line = saved.get(String(s.id));
        rows.push({site: s.name, ...siteRoute(line, line ? [] : await hierarchyOfficeHr(pool, s.name), directors)});
      }
      return {rows, directors: directors.map(d => ({name: d.name, username: d.username})), canWrite: canManage(profile)};
    }
    if (method === 'POST') {
      if (!canManage(profile)) fail('Only a head office login (every site) can change the Rectification OTP route.', 403);
      const name = String(input?.site ?? '').trim();
      const officeHr = cleanUsernames(input?.officeHr);
      const chosen = [...new Set((Array.isArray(input?.directors) ? input.directors : []).map(norm))];
      const picked = directors.filter(d => chosen.includes(norm(d.username)));
      if (!picked.length) fail('Choose at least one Director.');
      return tx(async db => {
        const site = (await db.query(`SELECT id,name FROM hr_records WHERE kind='sites' AND status IN ('ACTIVE','APPROVED') AND lower(btrim(name))=lower($1) ORDER BY name LIMIT 1`, [name])).rows[0];
        if (!site) fail('Choose a site.', 404);
        const before = await savedOf(db, site.id);
        await db.query(`INSERT INTO hr_dat_otp_routes(site_id,office_hr,directors,updated_by) VALUES($1,$2,$3,$4)
          ON CONFLICT(site_id) DO UPDATE SET office_hr=EXCLUDED.office_hr,directors=EXCLUDED.directors,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [site.id, JSON.stringify(officeHr), JSON.stringify(picked.map(d => d.username)), profile.actor]);
        await audit(db, profile.actor, 'SET_RECTIFICATION_OTP_ROUTE', {site: site.name, officeHr, directors: picked.map(d => d.name),
          before: before ? {officeHr: before.office_hr, directors: before.directors} : null});
        return {site: site.name, ...siteRoute({office_hr: officeHr, directors: picked.map(d => d.username), updated_by: profile.actor, updated_at: new Date()}, [], directors)};
      });
    }
    fail('Not found', 404);
  }
  return {api, routeFor};
}

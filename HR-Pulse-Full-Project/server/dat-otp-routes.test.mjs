import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanUsernames, createOtpRoutes, siteRoute} from './dat-otp-routes.mjs';

const DIRECTORS = [{name: 'Mohit Chadda', username: 'mohitchadda'}, {name: 'Manish Chadda', username: 'manishchadda'}, {name: 'Rahul Chadda', username: 'rahulchadda'}, {name: 'Rohit Karade', username: 'rohitkarade', phone: '7499796975', legacyUsernames: ['rectification:7499796975']}, {name: 'Anoop', username: 'anoop', phone: '9925565281', legacyUsernames: ['rectification:9925565281']}];

test('Office HR usernames: comma or space separated, lower case, no duplicates, Pulse characters only', () => {
  assert.deepEqual(cleanUsernames(' SanketDeshkar, damini  damini '), ['sanketdeshkar', 'damini']);
  assert.deepEqual(cleanUsernames(''), []);
  assert.throws(() => cleanUsernames('sanket deshkar;x'), /"deshkar;x" is not a Pulse username/);
  assert.throws(() => cleanUsernames(Array.from({length: 11}, (_, i) => 'u' + i)), /up to 10/);
});

test('a saved line wins; an unsaved site uses the Hierarchy Office HR and every Director', () => {
  assert.deepEqual(siteRoute(null, ['NikhilBisen', ''], DIRECTORS), {officeHr: ['nikhilbisen'], directors: DIRECTORS, source: 'hierarchy', updatedBy: '', updatedAt: ''});
  const saved = siteRoute({office_hr: ['sanketdeshkar', 'damini'], directors: ['mohitchadda'], updated_by: 'admin', updated_at: '2026-11-29T12:00:00Z'}, ['ignored'], DIRECTORS);
  assert.deepEqual([saved.officeHr, saved.directors.map(d => d.name), saved.source], [['sanketdeshkar', 'damini'], ['Mohit Chadda'], 'saved']);
  assert.deepEqual(siteRoute({office_hr: [], directors: ['mohitchadda']}, ['ignored'], DIRECTORS).officeHr, [], 'saved with nobody: nobody, no fallback');
  assert.deepEqual(siteRoute({office_hr: [], directors: ['rectification:7499796975', 'rectification:9925565281']}, [], DIRECTORS).directors.map(d => d.username), ['rohitkarade', 'anoop'], 'legacy phone identities resolve to the connected Pulse usernames');
});

function fake() {
  const sites = [{id: 's-dho', name: 'Dhoptala OC'}, {id: 's-maj', name: 'Majri OC'}, {id: 's-lal', name: 'Hindustan Lalpeth OC'}];
  const saved = new Map(), audit = [];
  const query = async (sql, p = []) => {
    if (/FROM hr_records WHERE kind='sites'.*lower\(btrim\(name\)\)/s.test(sql)) return {rows: sites.filter(s => s.name.toLowerCase() === String(p[0]).toLowerCase())};
    if (/FROM hr_records WHERE kind='sites'/.test(sql)) return {rows: sites};
    if (/FROM hr_dat_otp_routes WHERE site_id/.test(sql)) return {rows: saved.has(p[0]) ? [saved.get(p[0])] : []};
    if (/FROM hr_dat_otp_routes/.test(sql)) return {rows: [...saved.values()]};
    if (/INSERT INTO hr_dat_otp_routes/.test(sql)) { saved.set(p[0], {site_id: p[0], office_hr: JSON.parse(p[1]), directors: JSON.parse(p[2]), updated_by: p[3], updated_at: '2026-11-29T12:00:00Z'}); return {rows: []}; }
    throw new Error('Unexpected query: ' + sql);
  };
  const pool = {query};
  // The Hierarchy knows Majri only (Dhoptala OC is "Dhoptala OB 2nd" there, the gap this master closes).
  const routes = createOtpRoutes(pool, {tx: fn => fn(pool), audit: async (_db, actor, action, detail) => audit.push({actor, action, detail}),
    hierarchyOfficeHr: async (_db, name) => name === 'Majri OC' ? ['sanketdeshkar'] : [], directors: DIRECTORS, canManage: p => p.actor === 'admin'});
  return {routes, saved, audit, sites, pool};
}

test('every Rectification site is listed; a head office login sets Office HR and Directors; others only read', async () => {
  const {routes, audit, sites, pool} = fake();
  const admin = {actor: 'admin'}, site = {actor: 'sitehr'};
  const first = await routes.api(site, 'dat/otp-routes', 'GET');
  assert.equal(first.canWrite, false);
  assert.deepEqual(first.rows.map(r => [r.site, r.officeHr, r.directors.length, r.source]), [
    ['Dhoptala OC', [], 5, 'hierarchy'], ['Majri OC', ['sanketdeshkar'], 5, 'hierarchy'], ['Hindustan Lalpeth OC', [], 5, 'hierarchy']]);
  await assert.rejects(routes.api(site, 'dat/otp-routes', 'POST', {site: 'Dhoptala OC', officeHr: 'nikhilbisen', directors: ['mohitchadda']}), e => e.status === 403);
  await assert.rejects(routes.api(admin, 'dat/otp-routes', 'POST', {site: 'Dhoptala OC', officeHr: 'nikhilbisen', directors: []}), /Choose at least one Director/);
  await assert.rejects(routes.api(admin, 'dat/otp-routes', 'POST', {site: 'Nowhere', officeHr: 'x', directors: ['mohitchadda']}), e => e.status === 404);

  const set = await routes.api(admin, 'dat/otp-routes', 'POST', {site: 'dhoptala oc', officeHr: 'NikhilBisen, damini', directors: ['mohitchadda', 'RAHULCHADDA', 'someone']});
  assert.deepEqual([set.site, set.officeHr, set.directors.map(d => d.username), set.source], ['Dhoptala OC', ['nikhilbisen', 'damini'], ['mohitchadda', 'rahulchadda'], 'saved']);
  assert.deepEqual(audit.map(a => [a.action, a.detail.site, a.detail.before]), [['SET_RECTIFICATION_OTP_ROUTE', 'Dhoptala OC', null]]);
  assert.deepEqual(await routes.routeFor(pool, sites[0]).then(r => [r.officeHr, r.directors.length]), [['nikhilbisen', 'damini'], 2]);
  // Saved with no Office HR: nobody may request the OTP there, even if the Hierarchy has someone.
  await routes.api(admin, 'dat/otp-routes', 'POST', {site: 'Majri OC', officeHr: '', directors: ['manishchadda']});
  assert.deepEqual((await routes.routeFor(pool, sites[1])).officeHr, []);
});

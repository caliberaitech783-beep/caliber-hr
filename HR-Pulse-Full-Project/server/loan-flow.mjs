/* Approval Master › Loan (owner, 15 Dec 2026, on the Approval Hierarchy page: "i need the Loan Hierarchy to be setup here
   for all locations i.e approval flow...office HR to RHR to Director, make the new tab for LOAN").
   One line per site: Office HR → RHR → Director (final, any one). Stored as hr_records kind 'loanFlows', code = site code,
   data {officeHr, rhr, directors} (lower-case Pulse usernames). A site with nothing saved uses the suggested line:
   Office HR of Approval Master › Rectification OTP for the site, the Regional HR of its region (site-staff-routing.mjs)
   and the three Directors. A step left empty means a loan of that site cannot be sent for approval.
   GET  /api/loan-flows → {canWrite, sites:[{id,code,name,route,saved,source,ready}]}
   POST /api/loan-flows {code, officeHr, rhr, directors} → head office logins (every site) only. */
import {grantedMenus} from './modules.mjs';
import {assignedSites} from './scope.mjs';
import {siteStaffRegionalHr, SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const norm = value => String(value ?? '').trim().toLowerCase();
export const LOAN_STEP_LABELS = Object.freeze({OFFICE_HR: 'Office HR', RHR: 'RHR', DIRECTOR: 'Director'});
export const LOAN_STEPS = Object.freeze(['OFFICE_HR', 'RHR', 'DIRECTOR']);
const KEYS = {OFFICE_HR: 'officeHr', RHR: 'rhr', DIRECTOR: 'directors'};
export const stepKey = step => KEYS[step];

/** Usernames as typed (comma or space separated): lower case, Pulse username characters, at most 20. */
export function loanUsers(label, value) {
  const list = [...new Set((Array.isArray(value) ? value : String(value ?? '').split(/[,\s]+/)).map(norm).filter(Boolean))];
  const bad = list.find(u => !/^[-a-z0-9_.@]{1,100}$/.test(u));
  if (bad) fail(`${label}: "${bad}" is not a Pulse username.`);
  if (!list.length) fail(`Enter at least one Pulse username for ${label}.`);
  if (list.length > 20) fail(`Enter at most 20 Pulse usernames for ${label}.`);
  return list;
}
export function validateLoanFlow(input) {
  return {officeHr: loanUsers('Office HR', input?.officeHr), rhr: loanUsers('RHR', input?.rhr), directors: loanUsers('Director', input?.directors)};
}
/** What a site uses when nothing is saved for it. */
export function suggestedLoanFlow(code, rectificationOfficeHr = []) {
  const regional = siteStaffRegionalHr(code);
  return {officeHr: [...new Set((rectificationOfficeHr || []).map(norm).filter(Boolean))], rhr: regional ? [regional.username] : [],
    directors: SITE_STAFF_DIRECTORS.map(d => d.username)};
}
export const flowReady = route => !!(route?.officeHr?.length && route?.rhr?.length && route?.directors?.length);

const asList = value => (Array.isArray(value) ? value : String(value || '').split(',')).map(norm).filter(Boolean);
async function rectificationOfficeHr(db, siteIds) {
  try {
    const {rows} = await db.query('SELECT site_id::text AS site,office_hr FROM hr_dat_otp_routes WHERE site_id::text=ANY($1::text[])', [siteIds.map(String)]);
    return new Map(rows.map(r => [r.site, asList(r.office_hr)]));
  } catch (error) {
    if (error?.code === '42P01') return new Map();
    throw error;
  }
}
const savedOf = row => row ? {officeHr: asList(row.data?.officeHr), rhr: asList(row.data?.rhr), directors: asList(row.data?.directors)} : null;

/** The route a loan of this site goes through now: {site, code, route, source}; site null when the site is unknown. */
export async function loanRoute(db, siteId) {
  const site = (await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1", [String(siteId || '')])).rows[0];
  if (!site) return {site: null, code: '', route: {officeHr: [], rhr: [], directors: []}, source: 'none'};
  const saved = savedOf((await db.query("SELECT data FROM hr_records WHERE kind='loanFlows' AND code=$1", [site.code])).rows[0]);
  if (saved) return {site: site.name, code: site.code, route: saved, source: 'saved'};
  const office = (await rectificationOfficeHr(db, [site.id])).get(site.id) || [];
  return {site: site.name, code: site.code, route: suggestedLoanFlow(site.code, office), source: 'suggested'};
}

export function createLoanFlows(pool) {
  const access = (profile, write = false) => {
    const menus = grantedMenus(profile);
    if (!menus.has('Master Configuration') && !menus.has('Approval Management')) fail('Approval Master permission required', 403);
    if (write && assignedSites(profile) !== null) fail('Only a head office login (every site) changes the loan approvers.', 403);
  };
  return {
    async loanFlows(profile) {
      access(profile);
      const sites = (await pool.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' ORDER BY name")).rows;
      const saved = (await pool.query("SELECT code,data,updated_by AS \"updatedBy\",updated_at AS \"updatedAt\" FROM hr_records WHERE kind='loanFlows'")).rows;
      const office = await rectificationOfficeHr(pool, sites.map(s => s.id));
      return {canWrite: assignedSites(profile) === null, sites: sites.map(s => {
        const row = saved.find(r => r.code === s.code), mine = savedOf(row);
        const route = mine || suggestedLoanFlow(s.code, office.get(s.id) || []);
        return {id: s.id, code: s.code, name: s.name, route, source: mine ? 'saved' : 'suggested', ready: flowReady(route),
          updatedBy: row?.updatedBy || '', updatedAt: row?.updatedAt || null};
      })};
    },
    async saveLoanFlow(profile, input) {
      access(profile, true);
      const code = String(input?.code || '').trim();
      if (!code) fail('Choose a site.');
      const data = validateLoanFlow(input);
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const site = (await db.query("SELECT name FROM hr_records WHERE kind='sites' AND code=$1", [code])).rows[0];
        if (!site) fail('No such site.', 404);
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['loan-flow:' + code]);
        const old = (await db.query("SELECT id,data FROM hr_records WHERE kind='loanFlows' AND code=$1 FOR UPDATE", [code])).rows[0];
        if (old) await db.query("UPDATE hr_records SET data=$1,status='ACTIVE',version=version+1,updated_by=$2,updated_at=now() WHERE id=$3", [data, profile.actor, old.id]);
        else await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'loanFlows',$1,$2,$3,'ACTIVE',$4,$4)",
          [code, 'Loan approvers – ' + site.name, data, profile.actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'CONFIGURE_LOAN_FLOW','loanFlows',NULL,$2)",
          [profile.actor, {code, site: site.name, ...data, before: old?.data || null}]);
        await db.query('COMMIT');
        return {saved: true, code, site: site.name, route: data};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
  };
}

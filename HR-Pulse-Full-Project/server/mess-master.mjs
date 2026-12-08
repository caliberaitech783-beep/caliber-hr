// Mess Master (owner, 1 Dec 2026: "make mess master editable", and the rate applies as soon as it is saved).
//
// Master Configuration › Mess Master holds the site-wise food (mess) deduction that the joining form's Food (Mess)
// Deduction, Mess Plan and Special Approval (food) and the salary preview read. Before this the master was written into
// the website (src/salaryCalc.ts DEFAULT_MESS_SITES) and a change made through Salary Scheme › Update New Salary
// Scheme was kept in one browser only. Now one copy is kept here, in hr_mess_master (one line), and every login gets
// it with its configuration (/api/config, `messMaster`). While nothing has been saved, `messMaster` is null and the
// website's starting master is used.
//
// A head office login (every HR site) with Master Configuration saves; the rate applies at once, no approval. Every
// save writes audit SET_MESS_MASTER with the master before and after. The version stops two people saving over each
// other.
//
// Two things the joining forms store by reference, so a save cannot break them:
//  - Mess Plan stores the plan id (D113, D150, M500, NO): a plan that was saved is never removed, and NO always stays.
//  - Special Approval (food) stores the place of the rate among the site's Fixed-rate rules that have a rate (SP0,
//    SP1…): at a site already saved, that number of rates may not go down. Change the rate instead of removing it.
// A site is found by its name on the joining form ('Site / Project'), so the screen keeps a saved site's name fixed.
//
//   GET  /api/mess-master  → {master|null, version, updatedBy, updatedAt, canWrite}   (Master Configuration)
//   POST /api/mess-master {sites, plans, version}  → the saved master                (head office only)
import {grantedMenus} from './modules.mjs';
import {assignedSites} from './scope.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = (value, max) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
export const MAX_SITES = 60, MAX_RULES = 20, MAX_PLANS = 20, MAX_RATE = 10000;
const CATEGORIES = ['Camp', 'NonCamp'], DUTIES = ['HPC', 'Fixed'], FOOD = ['Allowed', 'Not Allowed'];
const designation = value => text(value, 200).split(',').map(part => text(part, 80)).filter(Boolean).filter((part, i, all) => all.findIndex(other => other.toLowerCase() === part.toLowerCase()) === i).join(', ');
const addOwnerDesignationRule = master => {
  if (!master?.sites) return master;
  return {...master, sites: master.sites.map(site => {
    const name = text(site.site, 100).toLowerCase().replace(/[^a-z0-9]+/g, '');
    const rules = (site.rules || []).map(rule => !rule.designation && /(dudhichua|dhudhichua)/.test(name) && name.includes('east') && rule.category === 'NonCamp' && rule.duty === 'Fixed' && Number(rule.rate) === 113 && rule.per === 'day'
      ? {...rule, designation: 'Drill Helper, Drill Operator'} : rule);
    return {...site, rules};
  })};
};

/** The label the forms show for a plan ('₹113 per day', '₹500 per month (fixed)', 'No mess – food not taken'). */
export const planLabel = plan => plan.t === 'none' ? 'No mess – food not taken' : `₹${plan.r} per ${plan.t}${plan.t === 'month' ? ' (fixed)' : ''}`;

function rate(value, where) {
  if (value === null || value === undefined || value === '' || Number(value) === 0) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_RATE || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) throw fail(`${where}: the deduction must be a rupee amount from 0 to ${MAX_RATE} (paise allowed), or blank for no deduction.`);
  return n;
}
const oneOf = (value, list, where, what) => { if (!list.includes(value)) throw fail(`${where}: choose the ${what}.`); return value; };

/** The master as typed, checked and put in its saved form. Throws a 400 with the line that is wrong. */
export function cleanMessMaster(input) {
  const sitesIn = Array.isArray(input?.sites) ? input.sites : null, plansIn = Array.isArray(input?.plans) ? input.plans : null;
  if (!sitesIn || !plansIn) throw fail('Send the sites and the mess plans.');
  if (!sitesIn.length) throw fail('Keep at least one site.');
  if (sitesIn.length > MAX_SITES) throw fail(`Up to ${MAX_SITES} sites.`);
  const seen = new Set();
  const sites = sitesIn.map((s, i) => {
    const site = text(s?.site, 100), company = text(s?.company, 60), where = site || `Site line ${i + 1}`;
    if (!site) throw fail(`Site line ${i + 1}: enter the site name.`);
    if (seen.has(site.toLowerCase())) throw fail(`${site} is on the master twice.`);
    seen.add(site.toLowerCase());
    if (!company) throw fail(`${where}: enter the company.`);
    const plans = s?.plans === true;
    const rulesIn = plans ? [] : Array.isArray(s?.rules) ? s.rules : [];
    if (rulesIn.length > MAX_RULES) throw fail(`${where}: up to ${MAX_RULES} rules.`);
    const rules = rulesIn.map((r, j) => {
      const at = `${where}, rule ${j + 1}`, value = rate(r?.rate, at);
      return {category: oneOf(r?.category, CATEGORIES, at, 'Camp / Non-Camp category'), duty: oneOf(r?.duty, DUTIES, at, 'duty / rate type'),
        rate: value, per: value === null ? 'day' : oneOf(r?.per, ['day', 'month'], at, 'per day / per month'),
        designation: designation(r?.designation), food: oneOf(r?.food, FOOD, at, 'food'), remark: text(r?.remark, 200)};
    });
    return {site, company, plans, rules};
  });
  if (plansIn.length > MAX_PLANS) throw fail(`Up to ${MAX_PLANS} mess plans.`);
  const ids = new Set();
  const plans = plansIn.map((p, i) => {
    const id = text(p?.id, 12).toUpperCase(), at = `Mess plan ${i + 1}`;
    if (!/^[A-Z0-9]{1,12}$/.test(id)) throw fail(`${at}: the plan code must be letters and numbers.`);
    if (ids.has(id)) throw fail(`Mess plan ${id} is on the list twice.`);
    ids.add(id);
    const t = id === 'NO' ? 'none' : oneOf(p?.t, ['day', 'month'], at, 'per day / per month');
    const r = t === 'none' ? 0 : rate(p?.r, at);
    if (t !== 'none' && r === null) throw fail(`${at}: enter the rate.`);
    const plan = {id, t, r};
    return {...plan, label: planLabel(plan)};
  });
  if (!ids.has('NO')) throw fail('Keep the plan "No mess – food not taken" (NO).');
  if (sites.some(s => s.plans) && plans.length < 2) throw fail('A mess-plan site needs at least one plan with a rate.');
  return addOwnerDesignationRule({sites, plans});
}

/** Special approval rates of a site: Fixed-rate rules with a rate, in order (salaryCalc specialRates). */
const specialCount = site => (site?.rules || []).filter(r => r.duty === 'Fixed' && r.rate).length;

/** What a save may not take away from the saved master (see the top of this file). */
export function keptReferences(before, after) {
  if (!before) return;
  const plans = new Set(after.plans.map(p => p.id));
  const gone = (before.plans || []).filter(p => !plans.has(p.id));
  if (gone.length) throw fail(`Mess plan ${gone.map(p => p.label || p.id).join(', ')} is saved on joining forms and cannot be removed. Change its rate instead.`);
  const now = new Map(after.sites.map(s => [s.site.toLowerCase(), s]));
  for (const old of before.sites || []) {
    const next = now.get(String(old.site).toLowerCase());
    if (next && specialCount(next) < specialCount(old))
      throw fail(`${old.site}: the special approval rates are saved on joining forms by their place in the list. Keep ${specialCount(old)} Fixed-rate rules with a rate (change a rate instead of removing it).`);
  }
}

/** Head office: Master Configuration and every HR site. */
export const canManageMessMaster = profile => {
  if (!grantedMenus(profile).has('Master Configuration')) return false;
  try { return assignedSites(profile) === null; } catch { return false; }
};

const shape = row => row ? {master: addOwnerDesignationRule({sites: row.sites, plans: row.plans}), version: Number(row.version), updatedBy: row.updated_by || '',
  updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : ''} : {master: null, version: 0, updatedBy: '', updatedAt: ''};

/** The saved master for /api/config, or null (nothing saved yet, or the table not made yet). */
export async function loadMessMaster(db) {
  try {
    const row = (await db.query('SELECT sites,plans FROM hr_mess_master WHERE id=1')).rows[0];
    return row ? addOwnerDesignationRule({sites: row.sites, plans: row.plans}) : null;
  } catch (error) {
    if (error?.code === '42P01') return null;
    throw error;
  }
}

export function createMessMaster(pool) {
  return {
    async messMaster(profile) {
      if (!grantedMenus(profile).has('Master Configuration')) throw fail('Master Configuration access is required.', 403);
      const row = (await pool.query('SELECT sites,plans,version,updated_by,updated_at FROM hr_mess_master WHERE id=1')).rows[0];
      return {...shape(row), canWrite: canManageMessMaster(profile)};
    },
    async saveMessMaster(profile, input) {
      if (!canManageMessMaster(profile)) throw fail('Only a head office login (every site) with Master Configuration can change the Mess Master.', 403);
      const master = cleanMessMaster(input), version = Number(input?.version ?? -1);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const before = (await client.query('SELECT sites,plans,version FROM hr_mess_master WHERE id=1 FOR UPDATE')).rows[0];
        if (Number(before?.version ?? 0) !== version) throw fail('Somebody else saved the Mess Master since you opened it. Open it again and make your change.', 409);
        keptReferences(before, master);
        const saved = (await client.query(`INSERT INTO hr_mess_master(id,sites,plans,version,updated_by,updated_at) VALUES(1,$1,$2,1,$3,now())
          ON CONFLICT(id) DO UPDATE SET sites=EXCLUDED.sites,plans=EXCLUDED.plans,version=hr_mess_master.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()
          RETURNING sites,plans,version,updated_by,updated_at`, [JSON.stringify(master.sites), JSON.stringify(master.plans), String(profile.actor || '')])).rows[0];
        await client.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'SET_MESS_MASTER','messMaster',NULL,$2)",
          [String(profile.actor || ''), JSON.stringify({before: before ? {sites: before.sites, plans: before.plans} : null, after: master})]);
        await client.query('COMMIT');
        return {...shape(saved), canWrite: true};
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

// The Mess Master in salary (owner, 2 Dec 2026: "have u applied this in salary?", then "Send no mess" for a person whose
// Camp / Non-Camp is not saved). Pulse-II's Salary Processing deducts MESS from each person's salary master line (mess unit
// day / month / none and the amount). HR Pulse works that line out here from the saved Mess Master and the person's
// joining record, and sends it with the salary details (mis-salary-details.mjs).
//
// The rule is the joining form's (src/salaryCalc.ts foodRule), so the salary preview and the salary agree:
//  - HPC and Non-HPC only (a standard office scheme has no mess); the site is the form's 'Site / Project'.
//  - A mess-plan site (Jayant, Dudhichua): the person's 'Mess Plan' (D113, D150, M500, NO…).
//  - Non-HPC with 'Special Approval (food)' (SP1…): that rate per day.
//  - Otherwise the site's rule of the duty (HPC = HPC, Non-HPC = Fixed) and the 'Accommodation Category' (Camp / NonCamp);
//    a Fixed duty with no rule of that category takes the site's first Fixed rule. A rule with no rate is no deduction.
// Nothing is sent (null), so Pulse-II keeps what it has, when the site is not on the master, the scheme is not HPC /
// Non-HPC, or the plan or the Camp / Non-Camp is not saved. A special approval no longer on the master falls back to the
// site's rule, as on the form.
// src/messRule.test.ts checks that STARTING_MESS_MASTER is the website's starting master and that this rule and foodRule agree.

const HPC_CAMP = {category: 'Camp', duty: 'HPC', rate: 205, per: 'day', food: 'Allowed', remark: 'Only for HPC Rate (8 hrs duty)'};
const FIX_CAMP = {category: 'Camp', duty: 'Fixed', rate: null, per: 'day', food: 'Allowed', remark: 'Fixed Rate (12 hrs duty)'};
const HPC_NONCAMP_NO = {category: 'NonCamp', duty: 'HPC', rate: null, per: 'day', food: 'Not Allowed', remark: 'Only for HPC Rate (8 hrs duty)'};
/** The website's starting master (src/salaryCalc.ts DEFAULT_MESS_SITES / MESS_PLANS), used while none is saved. */
export const STARTING_MESS_MASTER = Object.freeze({
  sites: [
    {site: 'Jayant OB East', company: 'CMLL', plans: true, rules: []},
    {site: 'Jayant OB West', company: 'CMLL', plans: true, rules: []},
    {site: 'Dhudhichua OB West', company: 'CMLL', plans: true, rules: []},
    {site: 'Dhudhichua OB East', company: 'CMLL', plans: true, rules: []},
    {site: 'Nagpur Corporate Office', company: 'CMLL', plans: false, rules: []},
    {site: 'Chandrapur Head Office', company: 'CMLL', plans: false, rules: []},
    {site: 'Majri OB', company: 'CMLL', plans: false, rules: [HPC_CAMP, {category: 'NonCamp', duty: 'HPC', rate: 102.5, per: 'day', food: 'Allowed', remark: 'Only for HPC Rate (8 hrs duty)'}, FIX_CAMP]},
    {site: 'Dhoptala OB', company: 'CMLL', plans: false, rules: [HPC_CAMP, HPC_NONCAMP_NO, FIX_CAMP]},
    {site: 'Gouri Pauni OB', company: 'CMLL', plans: false, rules: [HPC_CAMP, HPC_NONCAMP_NO, FIX_CAMP]},
    {site: 'Sasti OB', company: 'CMPL SCR JV', plans: false, rules: [HPC_CAMP, HPC_NONCAMP_NO, FIX_CAMP,
      {category: 'Camp', duty: 'Fixed', rate: 100, per: 'day', food: 'Allowed', remark: 'Fixed Rate (12 hrs duty) – special approval'},
      {category: 'Camp', duty: 'Fixed', rate: 70, per: 'day', food: 'Allowed', remark: 'Fixed Rate (12 hrs duty) – special approval'}]},
  ],
  plans: [{id: 'D113', t: 'day', r: 113, label: '₹113 per day'}, {id: 'D150', t: 'day', r: 150, label: '₹150 per day'},
    {id: 'M500', t: 'month', r: 500, label: '₹500 per month (fixed)'}, {id: 'NO', t: 'none', r: 0, label: 'No mess – food not taken'}],
});

const text = value => String(value ?? '').trim();

/**
 * Camp / Non-Camp of an Employee Master line (owner, 2 Dec 2026: "add camp/non-camp column in employee master"),
 * stored as the joining form stores 'Accommodation Category': 'Camp' or 'NonCamp'. Read from what HR types or a sheet
 * holds: Camp, Non-local → Camp; Non-Camp, Local → NonCamp. '' for blank, null for anything else.
 */
export function accommodationValue(value) {
  const key = text(value).toUpperCase().replace(/[^A-Z]/g, '');
  if (!key) return '';
  if (['CAMP', 'NONLOCAL', 'CAMPNONLOCAL'].includes(key)) return 'Camp';
  if (['NONCAMP', 'LOCAL', 'NONCAMPLOCAL'].includes(key)) return 'NonCamp';
  return null;
}
/** How a stored value is shown: Camp, Non-Camp, or blank. */
export const accommodationLabel = value => ({Camp: 'Camp', NonCamp: 'Non-Camp'})[accommodationValue(value) || ''] || '';
/**
 * The Mess Master's name of a site as HR Pulse names it (src/SalaryFields MESS_SITE_FOR, Employee Master's site names).
 * Jayant OB is one register site for two master sites (East / West), both mess-plan sites: it is read as East.
 */
const MESS_SITE_FOR = {
  'Sasti OB': 'Sasti OB', 'Dhoptala OB': 'Dhoptala OB', 'Dhoptala OB 2nd': 'Dhoptala OB', 'Majri OB': 'Majri OB',
  'Gauri Pauni OB': 'Gouri Pauni OB', 'Gauri Pauni OB 2nd': 'Gouri Pauni OB', 'Jayant OB East': 'Jayant OB East', 'Jayant OB West': 'Jayant OB West',
  'Dudhichua OB East': 'Dhudhichua OB East', 'Dudhichua OB West': 'Dhudhichua OB West',
  // Employee Master has one Jayant OB for the master's East and West, both mess-plan sites with the same plans.
  'Jayant OB': 'Jayant OB East',
};
/*
 * Site Master names its mines "… OC" (Majri OC, Gauri Pauni OC (2nd), Dhoptala OC), and an Employee Master line takes
 * its site name from there. On 2 Dec 2026 Pulse-II's salary master showed MESS "None" for Majri OC: "Majri OC" is not
 * a Mess Master site, so no rule was found. A name the table above does not hold is read by its mine, as Pulse-II's
 * site names are read (hrSiteCode in mis-site-move.mjs): Dudhichua East / West, Jayant (West, else East), Dhoptala,
 * Gauri / Gouri Pauni, Majri, Sasti. Any other name stays as it is (an office, a new site).
 */
function mineSite(name) {
  const s = name.toLowerCase();
  if (s.includes('dudhichua') || s.includes('dhudhichua')) return s.includes('east') ? 'Dhudhichua OB East' : 'Dhudhichua OB West';
  if (s.includes('jayant')) return s.includes('west') ? 'Jayant OB West' : 'Jayant OB East';
  if (s.includes('dhoptala') || s.includes('dhuptala')) return 'Dhoptala OB';
  if (s.includes('gauri') || s.includes('gouri')) return 'Gouri Pauni OB';
  if (s.includes('majri')) return 'Majri OB';
  if (s.includes('sasti')) return 'Sasti OB';
  return '';
}
export const messSiteName = site => MESS_SITE_FOR[text(site)] || mineSite(text(site)) || text(site);
const plansOf = master => (master && Array.isArray(master.sites) && Array.isArray(master.plans) ? master : STARTING_MESS_MASTER).plans;
const squeeze = value => text(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
/**
 * Mess Plan of an Employee Master line (owner, 2 Dec 2026: "add mess plan column in employee master"), stored as the
 * joining form stores 'Mess Plan': the plan's code on the Mess Master (D113, D150, M500, NO…). Read from the code or the
 * plan's words ("₹113 per day"). '' for blank, null for a plan the master does not hold.
 */
export function messPlanValue(value, master = null) {
  const key = squeeze(value);
  if (!key) return '';
  const plans = plansOf(master);
  // Also "D113 · ₹113 per day", as Employee Master shows and downloads it (messPlanLabel).
  const plan = plans.find(p => squeeze(p.id) === key) || plans.find(p => squeeze(p.label) === key)
    || plans.find(p => squeeze(`${p.id} · ${p.label}`) === key);
  return plan ? text(plan.id) : null;
}
/** How a stored plan is shown: "D113 · ₹113 per day", the code alone when the master no longer holds it, or blank. */
export function messPlanLabel(value, master = null) {
  const id = text(value);
  if (!id) return '';
  const plan = plansOf(master).find(p => text(p.id) === id);
  return plan ? `${plan.id} · ${plan.label}` : id;
}
const unit = (t, r) => t === 'none' || !(Number(r) > 0) ? {messUnit: 'none', messAmount: 0} : {messUnit: t === 'month' ? 'month' : 'day', messAmount: Number(r)};

/**
 * office: the joining record's officeData; master: the saved Mess Master or null (the starting one).
 * Returns {messUnit:'day'|'month'|'none', messAmount, messRule} or null (nothing to send).
 */
export function messFor(office = {}, master = null) {
  const m = master && Array.isArray(master.sites) && Array.isArray(master.plans) ? master : STARTING_MESS_MASTER;
  // SITE_STAFF is Non-HPC for the mess (it differs only in the public holiday).
  const type = text(office['Salary Type']).toUpperCase().replace(/^SITE_STAFF$/, 'NON');
  if (type !== 'HPC' && type !== 'NON') return null;
  const siteName = text(office['Site / Project']);
  const site = m.sites.find(s => s.site === siteName);
  if (!site) return null;
  if (site.plans) {
    const plan = m.plans.find(p => p.id === text(office['Mess Plan']));
    return plan ? {...unit(plan.t, plan.r), messRule: `${site.site} · mess plan ${plan.id}`} : null;
  }
  const special = text(office['Special Approval (food)']);
  if (special && type === 'NON') {
    const rates = site.rules.filter(r => r.duty === 'Fixed' && r.rate);
    const index = /^SP(\d+)$/.exec(special) ? Number(special.slice(2)) : -1;
    if (rates[index]) return {...unit('day', rates[index].rate), messRule: `${site.site} · special approval ${special}`};
  }
  const category = text(office['Accommodation Category']);
  if (category !== 'Camp' && category !== 'NonCamp') return null;
  const duty = type === 'HPC' ? 'HPC' : 'Fixed';
  const rule = site.rules.find(r => r.duty === duty && r.category === category) || (duty === 'Fixed' ? site.rules.find(r => r.duty === 'Fixed') : undefined);
  if (!rule) return {messUnit: 'none', messAmount: 0, messRule: `${site.site} · not on the master`};
  return {...unit(rule.per === 'month' ? 'month' : 'day', rule.rate), messRule: `${site.site} · ${category} · ${duty}`};
}

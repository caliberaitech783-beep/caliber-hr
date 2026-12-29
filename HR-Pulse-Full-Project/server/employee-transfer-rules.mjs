/* Employee Transfer approval: the rules, shared by the server and Approval Master › Employee Transfer's screen.
   Owner, 28 Dec 2026 ("Yes, build it", the ten suggested answers of docs/Employee-Transfer-Sitewise-Preview.html):
   every location has its own five steps, Site HR → PM → Office HR → Regional HR → Director (final, any one).
   No database and no Node module here: the browser loads this file. */
import {siteStaffRegionalHr, SITE_STAFF_REGIONAL_HR, SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const norm = value => String(value ?? '').trim().toLowerCase();

/** The five steps, in order: the key of a site's line, the name on the screen, the label kept on an approval. */
export const TRANSFER_STEPS = Object.freeze([
  {key: 'siteHr', name: 'Site HR', label: 'Site HR (from location) — any one'},
  {key: 'pm', name: 'PM', label: 'PM (from location) — any one'},
  {key: 'officeHr', name: 'Office HR', label: 'Office HR — any one'},
  {key: 'rhr', name: 'Regional HR', label: 'Regional HR Head — any one'},
  {key: 'directors', name: 'Director', label: 'Director — final approval, any one'},
]);

/** Usernames as typed or saved (a list, or text with commas or spaces): lower case, each once. */
export const transferUsers = value => [...new Set((Array.isArray(value) ? value : String(value ?? '').split(/[,\s]+/)).map(norm).filter(Boolean))];

/** A site's line as saved: every step with at least one Pulse username, 20 at most. */
export function validateTransferLine(input) {
  const line = {};
  for (const step of TRANSFER_STEPS) {
    const list = transferUsers(input?.[step.key]);
    const bad = list.find(u => !/^[-a-z0-9_.@]{1,100}$/.test(u));
    if (bad) fail(`${step.name}: "${bad}" is not a Pulse username.`);
    if (!list.length) fail(`Enter at least one Pulse username for ${step.name}.`);
    if (list.length > 20) fail(`Enter at most 20 Pulse usernames for ${step.name}.`);
    line[step.key] = list;
  }
  return line;
}

/** NCL, WCL or '' (an office): the Regional HR's own list first, else the site code's prefix (Lalpeth is WCL). */
export function transferRegion(code) {
  const c = String(code || '').toUpperCase();
  return siteStaffRegionalHr(c)?.region || (c.startsWith('NCL-') ? 'NCL' : c.startsWith('WCL-') ? 'WCL' : '');
}
const regionalHr = code => { const region = transferRegion(code); return SITE_STAFF_REGIONAL_HR.filter(r => r.region === region).map(r => r.username); };

/**
 * The line a site uses, and where each step came from.
 * saved: the site's own saved line ({siteHr, pm} alone when saved before 28 Dec 2026, all five after);
 * known: what HR Pulse already holds for a site nobody saved: {siteHr, pm} of Trial Hierarchy, {officeHr} of
 * Rectification OTP, {commonOfficeHr} the one Office HR list of before.
 * source 'saved' = all five steps saved for the site; else 'suggested' (used as shown until saved).
 */
export function transferLine(code, saved, known = {}) {
  const route = {}, from = {};
  const take = (key, lists) => {
    for (const [list, why] of lists) { const users = transferUsers(list); if (users.length) { route[key] = users; from[key] = why; return; } }
    route[key] = []; from[key] = '';
  };
  const mine = saved && typeof saved === 'object' ? saved : null;
  const whole = !!mine && TRANSFER_STEPS.every(step => transferUsers(mine[step.key]).length);
  const kept = whole ? 'saved' : 'Saved before for this site';
  take('siteHr', [[mine?.siteHr, kept], [known.siteHr, 'Trial Hierarchy: HR Manager']]);
  take('pm', [[mine?.pm, kept], [known.pm, 'Trial Hierarchy: Project Manager']]);
  take('officeHr', [[mine?.officeHr, kept], [mine ? known.commonOfficeHr : '', 'The Office HR of every site before'], [known.officeHr, 'Rectification OTP: Office HR']]);
  take('rhr', [[mine?.rhr, kept], [regionalHr(code), `Regional HR of ${transferRegion(code)}`]]);
  take('directors', [[mine?.directors, kept], [SITE_STAFF_DIRECTORS.map(d => d.username), 'The Directors']]);
  return {route, from, source: whole ? 'saved' : 'suggested', ready: TRANSFER_STEPS.every(step => route[step.key].length)};
}

/** The steps of an approval from a site's line; a step with nobody refuses the transfer (409), naming it. */
export function transferSteps(route, siteName = '') {
  const missing = TRANSFER_STEPS.filter(step => !transferUsers(route?.[step.key]).length).map(step => step.name);
  if (missing.length) fail(`Set ${missing.join(', ')} for ${siteName || "the employee's current location"} in Approval Master › Employee Transfer before submitting.`, 409);
  return TRANSFER_STEPS.map((step, i) => ({stage: i + 1, label: step.label, approvers: transferUsers(route[step.key])}));
}

/* Owner, 28 Dec 2026 ("Own submission counts as the Site HR step; a sole later approver is still refused"): a Site HR
   of the from location who raises the transfer has done the Site HR step, so it goes straight to the PM. On a later
   step the person who raised it is left out and the others approve; alone on a later step, the transfer is refused. */
export function requesterTransferSteps(steps, requester) {
  const actor = norm(requester);
  if (!steps?.length || !actor) return steps;
  const on = s => s.approvers.some(a => norm(a) === actor);
  const rest = on(steps[0]) && steps.length > 1 ? steps.slice(1) : steps;
  return rest.map(s => {
    if (!on(s)) return s;
    const others = s.approvers.filter(a => norm(a) !== actor), role = String(s.label).split(' — ')[0];
    if (!others.length) fail(`You are the only approver at the ${role} step of this transfer, and nobody approves a transfer they raised. Add another approver for that step in Approval Master › Employee Transfer, or ask another login to submit it.`, 409);
    return {...s, approvers: others};
  });
}

/* Owner, 29 Dec 2026 ("Yes, replace rule 9. Waiting steps follow the site's current line; approved steps stay as
   recorded"), after TR0019 waited for an Office HR of before although Sasti OB's line had since been saved with another:
   the step a transfer waits at, and every step after it, take their approvers from the from location's line as it
   stands now. The steps before `stage` (already approved) are returned as they were saved.
   - The person who raised the transfer is left out, as at submission.
   - A step the line has nobody for now (not set, or only the person who raised it) keeps the approvers it was saved with,
     so a waiting transfer never ends at a step nobody can pass.
   - A step is matched by its label; a label the five steps do not have is left alone. */
export function followCurrentLine(saved, stage, route, requester) {
  const actor = norm(requester), from = Math.max(0, Number(stage) || 0);
  let changed = false;
  const steps = (Array.isArray(saved) ? saved : []).map((step, i) => {
    if (i < from) return step;
    const key = TRANSFER_STEPS.find(s => s.label === step?.label)?.key;
    if (!key) return step;
    const now = transferUsers(route?.[key]).filter(user => user !== actor);
    const was = transferUsers(step.approvers);
    if (!now.length || (now.length === was.length && now.every(user => was.includes(user)))) return step;
    changed = true;
    return {...step, approvers: now};
  });
  return {steps, changed};
}

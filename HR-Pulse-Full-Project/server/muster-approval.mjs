/* Final muster approval (owner, 29 Nov 2026): "after final muster is approved then salary creation is done", approved by
   "Site HR, then RHR". A site's month (Other Staff, the Final Report of Rectification) is submitted once every day of the
   month is locked; Site HR approves, then the Regional HR of the site's region gives the final approval. Payroll
   generates salary only from an approved muster (payroll.mjs, action "muster").

   Site HR = the site's "HR Manager" in Approval Master › Hierarchy; RHR = fixed per region (site-staff-routing.mjs).
   The two offices: office HR ("HR Executive") as Site HR, the office's HR Manager as RHR (office-staff-routing.mjs).
   When Site HR submits, the submission is the Site HR step. Nobody gives both approvals. A rejected muster can be
   submitted again; an approved one is final (the locked days behind it never change either).

   GET  attendance/dat/muster?site=&month=YYYY-MM     → the month: locked days, status, approvers, people with totals
   GET  attendance/dat/muster/pending                 → the musters waiting for this login
   POST attendance/dat/muster/submit {site,month}
   POST attendance/dat/muster/decide {site,month,decision:'approve'|'reject',reason} */
import {finalTotals} from './dat-rectification.mjs';
import {siteStaffRegionalHr, SITE_HR_LABEL} from './site-staff-routing.mjs';
import {OFFICE_SITES} from './office-staff-routing.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const users = list => [...new Set((list || []).map(v => String(v).trim().toLowerCase()).filter(Boolean))];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthDays = month => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const monthRange = month => [month + '-01', month + '-' + String(monthDays(month)).padStart(2, '0')];
const label = month => new Date(month + '-01T00:00:00Z').toLocaleString('en-IN', {month: 'long', year: 'numeric', timeZone: 'UTC'});

/** Who approves a site's muster. code = site code; steps = the saved hierarchy steps of that site (or []). */
export function musterApprovers(code, steps = []) {
  const approvers = l => users(steps.find(s => s.label === l)?.approvers);
  const office = OFFICE_SITES[code];
  if (office) {
    const officeHr = approvers('HR Executive'), manager = approvers('HR Manager');
    return {siteHr: officeHr.length ? officeHr : users(office.defaultOfficeHr), rhr: manager.length ? manager : users(office.defaultHrManager), rhrName: office.office + ' HR Manager'};
  }
  const regional = siteStaffRegionalHr(code);
  if (!regional) return null;
  return {siteHr: approvers(SITE_HR_LABEL), rhr: [regional.username], rhrName: `${regional.name} (${regional.region})`};
}

/** Paid days of the muster: present (half day = ½) + leave / comp off + OD + public holiday + weekly off. */
export const musterPaidDays = t => t.present + t.leave + t.od + t.ph + t.wo;

/** The locked final rows of the month, one line per person with their day codes and totals. */
export function musterPeople(rows) {
  const byKey = new Map();
  for (const r of rows) {
    let p = byKey.get(r.person_key);
    if (!p) { p = {key: r.person_key, code: r.employee_code, name: r.name, designation: r.designation, department: r.department, codes: []}; byKey.set(r.person_key, p); }
    p.codes.push(r.status);
  }
  return [...byKey.values()].map(({codes, ...p}) => { const totals = finalTotals(codes); return {...p, totals, paidDays: musterPaidDays(totals)}; })
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

/** The step a muster is waiting for, and who may act on it. */
export function waitingFor(row, approvers) {
  if (row?.status === 'SITE_HR') return {step: 'Site HR', actors: approvers?.siteHr || []};
  if (row?.status === 'RHR') return {step: 'Regional HR', actors: (approvers?.rhr || []).filter(a => a !== row.site_hr_by)};
  return null;
}

const view = (row, approvers) => row && {status: row.status, submittedBy: row.submitted_by, submittedAt: row.submitted_at, siteHrBy: row.site_hr_by || '', siteHrAt: row.site_hr_at,
  rhrBy: row.rhr_by || '', rhrAt: row.rhr_at, rejectedBy: row.rejected_by || '', rejectedAt: row.rejected_at, reason: row.reason || '',
  generatedBy: row.generated_by || '', generatedAt: row.generated_at, generated: row.generated || null, waiting: waitingFor(row, approvers)?.step || ''};

/** deps: findSite, tx, audit (dat-import.mjs). */
export function createMusterApproval(pool, {findSite, tx, audit}) {
  const siteCode = async (db, site) => (await db.query("SELECT code FROM hr_records WHERE kind='sites' AND id=$1", [site.id])).rows[0]?.code || '';
  async function approversOf(db, code) {
    const row = (await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1 AND status='ACTIVE'", [code])).rows[0];
    return musterApprovers(code, row?.data?.steps || []);
  }
  const lockedDays = async (db, site, month) => { const [from, to] = monthRange(month);
    return Number((await db.query('SELECT count(*)::int AS n FROM hr_dat_locks WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date', [site.id, from, to])).rows[0]?.n) || 0; };
  const readRow = async (db, site, month, lock = false) => (await db.query(`SELECT * FROM hr_muster_approvals WHERE site_id=$1 AND month=$2${lock ? ' FOR UPDATE' : ''}`, [site.id, month])).rows[0];
  const monthOf = value => { const month = String(value ?? ''); if (!MONTH.test(month)) fail('Choose the month.'); return month; };

  return async function muster(profile, route, method, input, params) {
    const me = String(profile.actor || '').toLowerCase();
    if (route === 'dat/muster/pending' && method === 'GET') {
      const rows = (await pool.query(`SELECT a.*,s.name AS site_name,s.code AS site_code FROM hr_muster_approvals a JOIN hr_records s ON s.id=a.site_id
        WHERE a.status IN ('SITE_HR','RHR') ORDER BY a.submitted_at`)).rows;
      const out = [];
      for (const row of rows) {
        const waiting = waitingFor(row, await approversOf(pool, row.site_code));
        if (waiting?.actors.includes(me)) out.push({site: row.site_name, month: row.month, step: waiting.step, submittedBy: row.submitted_by, submittedAt: row.submitted_at, people: row.people.length});
      }
      return {pending: out};
    }
    if (route === 'dat/muster' && method === 'GET') {
      const month = monthOf(params.get('month')), site = await findSite(pool, params.get('site'));
      const code = await siteCode(pool, site), approvers = await approversOf(pool, code);
      const row = await readRow(pool, site, month), days = monthDays(month), locked = await lockedDays(pool, site, month);
      let people = row?.people;
      if (!people) { const [from, to] = monthRange(month);
        people = musterPeople((await pool.query(`SELECT person_key,employee_code,name,designation,department,status FROM hr_dat_final
          WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.id, from, to])).rows); }
      const waiting = waitingFor(row, approvers);
      return {site: site.name, month, days, lockedDays: locked, approval: view(row, approvers), people,
        approvers: approvers ? {siteHr: approvers.siteHr, rhr: approvers.rhr, rhrName: approvers.rhrName} : null,
        problem: !approvers ? `${site.name} has no Regional HR, so its muster cannot be approved.` : !approvers.siteHr.length ? `Set the Site HR ("HR Manager") of ${site.name} in Approval Master › Hierarchy.` : '',
        canSubmit: Boolean(approvers?.siteHr.length) && locked === days && (!row || row.status === 'REJECTED'),
        canDecide: Boolean(waiting?.actors.includes(me))};
    }
    if (route === 'dat/muster/submit' && method === 'POST') {
      const month = monthOf(input?.month);
      return tx(async db => {
        const site = await findSite(db, input?.site);
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr_dat_rectification:' + site.id]);
        const approvers = await approversOf(db, await siteCode(db, site));
        if (!approvers) fail(`${site.name} has no Regional HR, so its muster cannot be approved.`, 409);
        if (!approvers.siteHr.length) fail(`Set the Site HR ("HR Manager") of ${site.name} in Approval Master › Hierarchy before submitting the muster.`, 409);
        const days = monthDays(month), locked = await lockedDays(db, site, month);
        if (locked < days) fail(`Lock every day of ${label(month)} in Rectification first: ${locked} of ${days} days are locked.`, 409);
        const row = await readRow(db, site, month, true);
        if (row && row.status !== 'REJECTED') fail(`The muster of ${label(month)} is already ${row.status === 'APPROVED' ? 'approved' : 'waiting for approval'}.`, 409);
        const [from, to] = monthRange(month);
        const people = musterPeople((await db.query(`SELECT person_key,employee_code,name,designation,department,status FROM hr_dat_final
          WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.id, from, to])).rows);
        if (!people.length) fail(`The final report of ${label(month)} has no employee.`, 409);
        // Site HR submitting: the submission is the Site HR step.
        const bySiteHr = approvers.siteHr.includes(me);
        await db.query(`INSERT INTO hr_muster_approvals(site_id,month,status,people,submitted_by,site_hr_by,site_hr_at) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT(site_id,month) DO UPDATE SET status=EXCLUDED.status,people=EXCLUDED.people,submitted_by=EXCLUDED.submitted_by,submitted_at=now(),
            site_hr_by=EXCLUDED.site_hr_by,site_hr_at=EXCLUDED.site_hr_at,rhr_by=NULL,rhr_at=NULL,rejected_by=NULL,rejected_at=NULL,reason=''`,
          [site.id, month, bySiteHr ? 'RHR' : 'SITE_HR', JSON.stringify(people), me, bySiteHr ? me : null, bySiteHr ? new Date() : null]);
        await audit(db, me, 'SUBMIT_MUSTER', {site: site.name, month, employees: people.length});
        return {status: bySiteHr ? 'RHR' : 'SITE_HR', employees: people.length};
      });
    }
    if (route === 'dat/muster/decide' && method === 'POST') {
      const month = monthOf(input?.month), approve = input?.decision === 'approve', reason = String(input?.reason ?? '').trim().slice(0, 500);
      if (!approve && input?.decision !== 'reject') fail('Choose approve or reject.');
      if (!approve && reason.length < 3) fail('Write why the muster is rejected.');
      return tx(async db => {
        const site = await findSite(db, input?.site), row = await readRow(db, site, month, true);
        const waiting = waitingFor(row, await approversOf(db, await siteCode(db, site))), step = row?.status;
        if (!waiting) fail(`The muster of ${label(month)} is not waiting for approval.`, 409);
        if (!waiting.actors.includes(me)) fail(`The muster is waiting for ${waiting.step}${row.status === 'RHR' && row.site_hr_by === me ? ' (you gave the Site HR approval)' : ''}.`, 403);
        if (!approve) await db.query(`UPDATE hr_muster_approvals SET status='REJECTED',rejected_by=$3,rejected_at=now(),reason=$4 WHERE site_id=$1 AND month=$2`, [site.id, month, me, reason]);
        else if (step === 'SITE_HR') await db.query(`UPDATE hr_muster_approvals SET status='RHR',site_hr_by=$3,site_hr_at=now() WHERE site_id=$1 AND month=$2`, [site.id, month, me]);
        else await db.query(`UPDATE hr_muster_approvals SET status='APPROVED',rhr_by=$3,rhr_at=now() WHERE site_id=$1 AND month=$2`, [site.id, month, me]);
        await audit(db, me, approve ? 'APPROVE_MUSTER' : 'REJECT_MUSTER', {site: site.name, month, step: waiting.step, reason});
        return {status: !approve ? 'REJECTED' : step === 'SITE_HR' ? 'RHR' : 'APPROVED'};
      });
    }
    fail('Not found', 404);
  };
}

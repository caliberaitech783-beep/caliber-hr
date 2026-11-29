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
import {queueTelegram, notSender} from './telegram.mjs';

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

/** Telegram notice of a muster step (owner, 29 Nov 2026), on the HR bot: only to the next step's approvers, and the result to
    whoever submitted / gave the Site HR step; never to the person who acted (notification rule of 20 Nov 2026).
    event: submitted | site-hr-approved | approved | rejected. Returns {to, role, message}. */
export function musterNotice({event, site, month, people, actor, row = {}, approvers}) {
  const head = [`📋 FINAL MUSTER · ${site}`, `Month: ${label(month)}`, `Employees: ${people.length} · Paid days: ${people.reduce((t, p) => t + p.paidDays, 0)}`];
  const open = 'Tap Approve or Reject below, or open HR Pulse › Attendance Management › Final Report (a reason can be written there).';
  const others = list => users(list).filter(notSender(actor));
  if (event === 'submitted' || event === 'site-hr-approved') {
    const toRhr = event === 'site-hr-approved' || row.status === 'RHR';
    const to = toRhr ? others(approvers?.rhr).filter(a => a !== row.site_hr_by) : others(approvers?.siteHr);
    const steps = toRhr ? [`Submitted by: ${row.submitted_by || actor}`, `Site HR approved: ${row.site_hr_by || actor}`] : [`Submitted by: ${actor}`];
    return {to, role: toRhr ? 'Regional HR' : 'Site HR', message: [...head, ...steps, '', `Waiting for your approval (${toRhr ? 'Regional HR' : 'Site HR'}).`, open].join('\n')};
  }
  const to = others([row.submitted_by, row.site_hr_by]);
  if (event === 'approved') return {to, role: 'Site HR', message: [...head, `Approved by Regional HR: ${actor}`, '', 'The muster is final. Salary can be generated in Payroll Processing › Salary from approved muster.'].join('\n')};
  return {to, role: 'Site HR', message: [...head, `Rejected by: ${actor}`, `Reason: ${row.reason || ''}`, '', 'Check the month and submit the muster again from the Final Report.'].join('\n')};
}
const sentLine = notice => notice.to.length ? `Sent to ${notice.role} on Telegram.` : `No ${notice.role} to tell on Telegram.`;

/* Approve / Reject on Telegram (owner, 29 Nov 2026). The buttons go only with the "waiting for your approval" notice and
   carry the step they were sent for (s = Site HR, r = Regional HR), so a button of an older step, or of a muster that was
   rejected and submitted again, is refused. "mu:a:s:<site uuid>:2026-11" is 51 bytes (Telegram allows 64). */
const STEP_CODE = {SITE_HR: 's', RHR: 'r'};
export const musterMarkup = (siteId, month, status) => ({inline_keyboard: [[
  {text: '✅ Approve', callback_data: `mu:a:${STEP_CODE[status]}:${siteId}:${month}`},
  {text: '❌ Reject', callback_data: `mu:r:${STEP_CODE[status]}:${siteId}:${month}`}]]});
export function parseMusterCallback(data) {
  const m = /^mu:([ar]):([sr]):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4}-(?:0[1-9]|1[0-2]))$/i.exec(String(data || ''));
  return m && {approve: m[1] === 'a', status: m[2] === 's' ? 'SITE_HR' : 'RHR', siteId: m[3].toLowerCase(), month: m[4]};
}

const siteCode = async (db, site) => (await db.query("SELECT code FROM hr_records WHERE kind='sites' AND id=$1", [site.id])).rows[0]?.code || '';
async function approversOf(db, code) {
  const row = (await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1 AND status='ACTIVE'", [code])).rows[0];
  return musterApprovers(code, row?.data?.steps || []);
}
/** Site HR and Regional HR of a site (null outside every region): the payslip summary goes to them (payroll.mjs). */
export const siteMusterApprovers = async (db, siteId) => approversOf(db, await siteCode(db, {id: siteId}));
const readRow = async (db, site, month, lock = false) => (await db.query(`SELECT * FROM hr_muster_approvals WHERE site_id=$1 AND month=$2${lock ? ' FOR UPDATE' : ''}`, [site.id, month])).rows[0];
const auditMuster = (db, actor, action, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'attendance',NULL,$3)", [actor, action, detail]);

/** One Site HR / Regional HR decision, from the Final Report or a Telegram button (expect = the step the button was sent for).
    Runs inside the caller's transaction. Returns {status, notice}. */
export async function decideMuster(db, {site, month, actor, approve, reason = '', expect = null, audit = auditMuster, notify = queueTelegram}) {
  const me = String(actor || '').toLowerCase(), row = await readRow(db, site, month, true);
  const approvers = await approversOf(db, await siteCode(db, site)), waiting = waitingFor(row, approvers), step = row?.status;
  if (!waiting) fail(`The muster of ${label(month)} is not waiting for approval.`, 409);
  if (expect && expect !== step) fail(`This muster has already moved on: it is now waiting for ${waiting.step}.`, 409);
  if (!waiting.actors.includes(me)) fail(`The muster is waiting for ${waiting.step}${row.status === 'RHR' && row.site_hr_by === me ? ' (you gave the Site HR approval)' : ''}.`, 403);
  if (!approve) await db.query(`UPDATE hr_muster_approvals SET status='REJECTED',rejected_by=$3,rejected_at=now(),reason=$4 WHERE site_id=$1 AND month=$2`, [site.id, month, me, reason]);
  else if (step === 'SITE_HR') await db.query(`UPDATE hr_muster_approvals SET status='RHR',site_hr_by=$3,site_hr_at=now() WHERE site_id=$1 AND month=$2`, [site.id, month, me]);
  else await db.query(`UPDATE hr_muster_approvals SET status='APPROVED',rhr_by=$3,rhr_at=now() WHERE site_id=$1 AND month=$2`, [site.id, month, me]);
  await audit(db, me, approve ? 'APPROVE_MUSTER' : 'REJECT_MUSTER', {site: site.name, month, step: waiting.step, reason, via: expect ? 'telegram' : 'hr pulse'});
  const status = !approve ? 'REJECTED' : step === 'SITE_HR' ? 'RHR' : 'APPROVED';
  const event = !approve ? 'rejected' : status === 'RHR' ? 'site-hr-approved' : 'approved';
  const notice = musterNotice({event, site: site.name, month, people: row.people || [], actor: me, approvers,
    row: {submitted_by: row.submitted_by, site_hr_by: step === 'SITE_HR' ? me : row.site_hr_by, reason}});
  if (notice.to.length) await notify(db, `muster:${site.id}:${month}:${event}:${Date.now()}`, notice.to, notice.message, 'leave', status === 'RHR' ? musterMarkup(site.id, month, 'RHR') : null);
  return {status, notice: sentLine(notice)};
}

/** A muster button tapped on Telegram. actor = the HR Pulse login of the Telegram account (null when not linked).
    Returns the short answer shown on the tap. Runs inside the caller's transaction. */
export async function musterTap(db, {data, actor, notify = queueTelegram}) {
  const tap = parseMusterCallback(data);
  if (!tap) return 'Unknown action';
  if (!actor) return 'Connect your HR Pulse login to this bot first.';
  const site = (await db.query("SELECT id,name FROM hr_records WHERE kind='sites' AND id=$1", [tap.siteId])).rows[0];
  if (!site) return 'This site was not found.';
  try {
    const out = await decideMuster(db, {site, month: tap.month, actor, approve: tap.approve, expect: tap.status, notify,
      reason: tap.approve ? '' : `Rejected on Telegram by ${String(actor).toLowerCase()}`});
    return out.status === 'APPROVED' ? 'Approved ✅ – the muster is final; salary can be generated.' : out.status === 'RHR' ? 'Approved ✅ – sent to Regional HR.' : 'Rejected ❌ – sent back to the submitter.';
  } catch (error) { return error instanceof Error ? error.message.slice(0, 180) : 'Could not save the decision'; }
}

/** deps: findSite, tx, audit (dat-import.mjs); notify defaults to the Telegram outbox. */
export function createMusterApproval(pool, {findSite, tx, audit, notify = queueTelegram}) {
  const lockedDays = async (db, site, month) => { const [from, to] = monthRange(month);
    return Number((await db.query('SELECT count(*)::int AS n FROM hr_dat_locks WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date', [site.id, from, to])).rows[0]?.n) || 0; };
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
        const status = bySiteHr ? 'RHR' : 'SITE_HR';
        const notice = musterNotice({event: 'submitted', site: site.name, month, people, actor: me, row: {status, submitted_by: me, site_hr_by: bySiteHr ? me : null}, approvers});
        if (notice.to.length) await notify(db, `muster:${site.id}:${month}:submitted:${Date.now()}`, notice.to, notice.message, 'leave', musterMarkup(site.id, month, status));
        return {status, employees: people.length, notice: sentLine(notice)};
      });
    }
    if (route === 'dat/muster/decide' && method === 'POST') {
      const month = monthOf(input?.month), approve = input?.decision === 'approve', reason = String(input?.reason ?? '').trim().slice(0, 500);
      if (!approve && input?.decision !== 'reject') fail('Choose approve or reject.');
      if (!approve && reason.length < 3) fail('Write why the muster is rejected.');
      return tx(async db => decideMuster(db, {site: await findSite(db, input?.site), month, actor: me, approve, reason, audit, notify}));
    }
    fail('Not found', 404);
  };
}

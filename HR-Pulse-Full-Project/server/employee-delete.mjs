/* Delete permanently, in Employee Master (owner, 21 Dec 2026, with the Employee Master list on his screen: "in employee
   master add delete button which will be working as delete peramanatly in which give delete access to only RHR
   viratsingh and vinodpinjarkar and give the delete OTP to Owner Manishchadda, Mohitchadda, Rohitkarade plz discuss and
   implemnt"). Asked four questions, he chose: only the employee record is erased; Delete is refused while something is
   open; the three old ways without OTP are closed; many ticked employees under one OTP.

     GET  employee-delete                          → the OTP requests of this login that still wait
     POST employee-delete {action:'check',ids}     → each ticked line: can be deleted, or why not (nothing is written)
     POST employee-delete {action:'request',ids,reason} → one OTP for the lines that can be deleted (CMLLHRBOT)
     POST employee-delete {action:'verify',batch,otp}   → right OTP: each employee is checked again and deleted
     POST employee-delete {action:'cancel',batch}       → the OTP stops working; nothing is deleted

   Who asks: only EMPLOYEE_DELETE_RHR, for an employee at a site of the login. The OTP goes to EMPLOYEE_DELETE_OWNERS;
   any one of them tells it; whoever asked enters it. Six digits, 15 minutes, five wrong tries (a wrong try stays
   counted), one request a minute for a login, single use, kept only as a hash.

   What is erased: the Employee Master line and, when the person joined through HR Pulse, the joining form with its
   approval history. Locked attendance, loans, leave and salary already processed stay. The Audit Trail keeps the whole
   line and form (its safety net) and EMPLOYEE_DELETED says who asked, who got the OTP and why.
   Refused while open (blockersOf): a loan or advance not recovered or waiting for approval, a company asset not
   returned, a transfer in progress, a leave / OD / gate pass / comp off / salary increment waiting for approval, a
   joining approval in progress, and HR Pulse's own salary structure or payslips (they hang on the joining form and
   were chosen to stay). What goes by the employee number is asked only when no other line or form keeps that number,
   so a duplicate line of a person with a loan can still be deleted.
   The number is never given to a new joiner again (an employeeCodes line marked retired): Pulse-II keeps trip cards,
   attendance and salary by the number. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {EMPLOYEE_DELETE_RHR, EMPLOYEE_DELETE_OWNERS, DELETE_ONLY_HERE, mayDeleteEmployee} from './employee-delete-rules.mjs';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {queueTelegram, mainBotConnected} from './telegram.mjs';
import {employeeNumber, numberHolders} from './employee-number.mjs';
import {isEmployeeEntry, joinedMatches, displayEmployeeId} from './employee-master-register.mjs';

export {EMPLOYEE_DELETE_RHR, EMPLOYEE_DELETE_OWNERS, DELETE_ONLY_HERE, mayDeleteEmployee};
export const DELETE_OTP_MINUTES = 15, DELETE_OTP_TRIES = 5, DELETE_OTP_RESEND_SECONDS = 60, EMPLOYEE_DELETE_MAX = 30;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = value => String(value ?? '').trim().toLowerCase();
const text = value => String(value ?? '').trim();
const otpHash = (id, otp) => createHash('sha256').update('employee-delete:' + id + ':' + otp).digest('hex');
const money = value => '₹' + Math.round(Number(value) || 0).toLocaleString('en-IN');
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** Why the employee is deleted: 5 to 200 letters. */
export function cleanDeleteReason(value) {
  const reason = text(value).replace(/\s+/g, ' ');
  if (reason.replace(/[^A-Za-z]/g, '').length < 5) fail('Write why these employees are deleted (5 letters at least).');
  if (reason.length > 200) fail('The reason is too long (200 letters at most).');
  return reason;
}

/** The parts of the owners' message (Telegram takes 4,096 characters): every employee in full, the OTP in the last part. */
export function deleteOtpMessages({rows, otp, requestedBy, reason, minutes = DELETE_OTP_MINUTES, max = 3800}) {
  const blocks = ['🗑️ PERMANENT DELETE from Employee Master: your OTP is needed\n' + `${count(rows.length, 'employee')} · asked by ${requestedBy}\nReason: ${reason}\n`,
    ...rows.map((row, index) => `${index + 1}. ${row.employee_code || 'No Employee ID'} · ${row.employee_name}\n   ${[row.site_name, row.designation, row.status_text && 'Status ' + row.status_text].filter(Boolean).join(' · ')}\n   Erased: ${row.what}`),
    `\nOTP: ${otp}\nValid for ${minutes} minutes. This cannot be undone: the ${rows.length === 1 ? 'employee is' : 'employees are'} erased from Employee Master for good. Tell the OTP only if every name above should go. Nothing is deleted until it is entered in HR Pulse.`];
  const parts = []; let part = '';
  for (const block of blocks) { if (part && (part + '\n' + block).length > max) { parts.push(part); part = block; } else part = part ? part + '\n' + block : block; }
  parts.push(part);
  return parts.length > 1 ? parts.map((one, index) => `${one}\n\n(part ${index + 1} of ${parts.length})`) : parts;
}

/** deps: now(), saved() called after employees were deleted, notify(db,key,usernames,message), connected(db,usernames) → Set of those on the bot. */
export function createEmployeeDelete(pool, {now = () => Date.now(), saved = () => {},
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt'),
  connected = (db, usernames) => mainBotConnected(db, usernames)} = {}) {
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => text(profile.name || profile.actor).slice(0, 80);
  const access = profile => { if (!mayDeleteEmployee(profile)) fail('Only the RHR (Virat Singh, Vinod Pinjarkar) can delete an employee.', 403); };
  const audit = (db, actor, action, id, detail) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, 'employeeDelete', id, detail]);
  async function tx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }

  /** The line of the list as the records hold it now: the Employee Master line, the joining form listed with it, or the joining form alone. */
  async function targetOf(db, id, lock = false) {
    const forUpdate = lock ? ' FOR UPDATE' : '';
    const line = (await db.query(`SELECT id::text AS id,name,site_id::text AS site_id,site_code,site_name,data-'sources' AS data FROM hr_employee_master_register
      WHERE id=$1 AND ${isEmployeeEntry}${forUpdate}`, [id])).rows[0];
    const joinedId = line ? (await joinedMatches(db, [id])).get(String(id))?.id : id;
    const form = joinedId ? (await db.query(`SELECT e.id::text AS id,e.code,e.name,e.status,e.data,COALESCE(s.id::text,'') AS site_id,COALESCE(s.code,'') AS site_code,COALESCE(s.name,'') AS site_name
      FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
      WHERE e.id=$1 AND e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')${lock ? ' FOR UPDATE OF e' : ''}`, [joinedId])).rows[0] : null;
    if (!line && !form) return null;
    const code = displayEmployeeId(line ? line.data?.employeeId : form.code), office = form?.data?.officeData && typeof form.data.officeData === 'object' ? form.data.officeData : {};
    return {id: String(id), line, form, registerId: line?.id || null, joinedId: form?.id || null, code: text(code), number: employeeNumber(code),
      name: text(form?.name || line?.name), siteId: line ? line.site_id : form.site_id,
      siteName: siteDisplayName(line ? line.site_name : form.site_name, line ? line.site_code : form.site_code) || 'Unassigned',
      designation: text(line?.data?.designation || office['Designation *'] || office.Designation),
      statusText: form ? (form.status === 'INACTIVE' ? 'LEFT' : 'ACTIVE') : text(line.data?.status) || 'No status',
      what: line && form ? 'Employee Master line and joining form' : line ? 'Employee Master line' : 'joining form'};
  }

  /** What is still open for this employee: Delete is refused until it is settled. */
  async function blockersOf(db, target) {
    const open = [], ids = [target.registerId, target.joinedId].filter(Boolean), one = async (sql, params) => (await db.query(sql, params)).rows;
    const moving = await one(`SELECT code FROM hr_records WHERE kind='employeeTransfers' AND status IN ('DRAFT','PENDING')
      AND (data->>'registerId'=ANY($1::text[]) OR data->>'employeeId'=ANY($1::text[])) LIMIT 3`, [ids]);
    if (moving.length) open.push(`a transfer in progress (${moving.map(row => row.code).join(', ')}): finish or cancel it`);
    const asked = await one(`SELECT kind,code FROM hr_records WHERE kind IN ('leaveRequests','outDutyRequests','gatePasses','leaveEncashments') AND status='PENDING'
      AND data->>'employeeId'=ANY($1::text[]) LIMIT 5`, [ids]);
    if (asked.length) open.push(`${count(asked.length, 'request')} waiting for approval (${asked.map(row => row.code).join(', ')}): approve, reject or cancel ${asked.length === 1 ? 'it' : 'them'}`);
    if (target.joinedId) {
      const approval = await one(`SELECT 1 FROM hr_approvals WHERE record_id=$1 AND state='PENDING' LIMIT 1`, [target.joinedId]);
      if (approval.length) open.push('the joining form is waiting for approval: approve or reject it first');
      const pay = (await one(`SELECT (SELECT count(*)::int FROM hr_salary_structure WHERE employee_id=$1) AS structures,(SELECT count(*)::int FROM hr_payroll_period WHERE employee_id=$1) AS months`, [target.joinedId]))[0] || {};
      if (pay.structures || pay.months) open.push(`HR Pulse payroll holds ${[pay.structures && 'a salary structure', pay.months && count(pay.months, 'salary month')].filter(Boolean).join(' and ')} of this employee, which would go with the joining form: set Status to LEFT instead`);
      const held = await one(`SELECT tag FROM hr_asset_register WHERE status='Assigned' AND employee_id=$1 LIMIT 5`, [target.joinedId]);
      if (held.length) open.push(`${count(held.length, 'company asset')} not returned (${held.map(row => row.tag).join(', ')}): take ${held.length === 1 ? 'it' : 'them'} back first`);
    }
    // What is kept by the employee number stays with the person while another line or form keeps that number.
    if (target.number && !(await numberHolders(db, target.number, {registerFilter: isEmployeeEntry, exceptRegisterId: target.registerId || '', exceptRecordId: target.joinedId || ''})).length) {
      const loans = await one(`SELECT l.approval_status,l.amount::float8-COALESCE((SELECT sum(r.amount) FROM hr_loan_recoveries r WHERE r.loan_id=l.id AND r.removed_at IS NULL),0)::float8 AS pending
        FROM hr_loans l WHERE l.employee_number=$1 AND l.cancelled_at IS NULL AND l.approval_status<>'REJECTED'`, [target.number]);
      const due = loans.filter(row => row.approval_status === 'APPROVED' && row.pending >= 1), waiting = loans.filter(row => row.approval_status !== 'APPROVED');
      if (due.length) open.push(`${count(due.length, 'loan or advance', 'loans or advances')} with ${money(due.reduce((sum, row) => sum + row.pending, 0))} still to recover: recover or foreclose it first`);
      if (waiting.length) open.push(`${count(waiting.length, 'loan or advance', 'loans or advances')} waiting for approval: approve, reject or cancel it`);
      const assets = await one(`SELECT tag FROM hr_asset_register WHERE status='Assigned' AND holder_number=$1 AND ($2::uuid IS NULL OR employee_id IS DISTINCT FROM $2) LIMIT 5`, [target.number, target.joinedId]);
      if (assets.length) open.push(`${count(assets.length, 'company asset')} not returned (${assets.map(row => row.tag).join(', ')}): take ${assets.length === 1 ? 'it' : 'them'} back first`);
      const increments = await one(`SELECT 1 FROM hr_salary_increments WHERE employee_number=$1 AND status IN ('DRAFT','RHR','DIRECTOR') LIMIT 1`, [target.number]);
      if (increments.length) open.push('a salary increment waiting for approval: approve, reject or cancel it');
      const compOffs = await one(`SELECT 1 FROM hr_comp_offs WHERE employee_number=$1 AND status='PENDING' LIMIT 1`, [target.number]);
      if (compOffs.length) open.push('a C-off form waiting for approval: approve, reject or cancel it');
    }
    return open;
  }

  /** The ticked lines, each with what would be erased or why it cannot be. */
  async function lookAt(db, profile, input) {
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : []).map(String))];
    if (!ids.length || ids.some(id => !UUID.test(id))) fail('Tick the employees to delete.');
    if (ids.length > EMPLOYEE_DELETE_MAX) fail(`One OTP deletes ${EMPLOYEE_DELETE_MAX} employees at most. ${ids.length} are ticked: untick some and delete them next.`);
    const allowed = await siteIds(db, profile), rows = [], seen = new Set();
    for (const id of ids) {
      const target = await targetOf(db, id);
      if (!target) { rows.push({id, code: '', name: '', site: '', ok: false, reason: 'Not a line of Employee Master any more. Read the list again.'}); continue; }
      const base = {id, code: target.code, name: target.name, site: target.siteName, designation: target.designation, status: target.statusText, what: target.what};
      const key = target.joinedId || target.registerId;
      if (seen.has(key)) { rows.push({...base, ok: false, reason: 'Ticked twice.'}); continue; }
      seen.add(key);
      if (allowed !== null && !allowed.map(String).includes(String(target.siteId))) { rows.push({...base, ok: false, reason: 'This site is not assigned to your login.'}); continue; }
      const open = await blockersOf(db, target);
      rows.push(open.length ? {...base, ok: false, reason: 'Still open: ' + open.join('; ') + '.'} : {...base, ok: true, target});
    }
    return rows;
  }
  const shown = rows => rows.map(({target: _target, ...row}) => row);
  const owners = async db => { const on = await connected(db, EMPLOYEE_DELETE_OWNERS.map(owner => owner.username)); return EMPLOYEE_DELETE_OWNERS.map(owner => ({name: owner.name, onBot: on.has(owner.username)})); };

  async function check(profile, input) {
    return {rows: shown(await lookAt(pool, profile, input)), max: EMPLOYEE_DELETE_MAX, minutes: DELETE_OTP_MINUTES, sentTo: await owners(pool)};
  }

  const batchView = (batch, rows) => ({id: batch.id, reason: batch.reason, sentTo: batch.sent_to.map(owner => owner.name), requestedBy: batch.requested_name || batch.requested_by,
    expires: new Date(batch.expires_at).toISOString(), triesLeft: Math.max(0, DELETE_OTP_TRIES - batch.wrong),
    rows: rows.map(row => ({code: row.employee_code, name: row.employee_name, site: row.site_name, designation: row.designation, status: row.status_text, what: row.what}))});

  /** One OTP for the lines that can be deleted; the others are named and left out. */
  async function request(profile, input) {
    const reason = cleanDeleteReason(input?.reason), actor = actorOf(profile);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['employee-delete-otp:' + actor]);
      const last = (await db.query('SELECT requested_at FROM hr_employee_delete_batches WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < DELETE_OTP_RESEND_SECONDS * 1000) fail('You asked for a delete OTP less than a minute ago. Wait a minute and ask again.', 429);
      const looked = await lookAt(db, profile, input), good = looked.filter(row => row.ok), refused = shown(looked.filter(row => !row.ok));
      if (!good.length) return {batch: null, refused};
      const sentTo = await owners(db);
      if (!sentTo.some(owner => owner.onBot)) fail('None of Manish Chadda, Mohit Chadda and Rohit Karade is connected to CMLLHRBOT on Telegram, so the OTP cannot reach anybody. Nothing was sent.', 409);
      // An employee waits under one OTP only: asking again takes it out of the earlier request.
      await db.query(`UPDATE hr_employee_delete_lines l SET state='REPLACED' FROM hr_employee_delete_batches b
        WHERE b.id=l.batch_id AND b.status='PENDING' AND l.state='WAITING' AND l.record_id=ANY($1::text[])`, [good.map(row => row.id)]);
      const id = randomUUID(), otp = String(randomInt(100000, 1000000)), at = new Date(now()), expires = new Date(now() + DELETE_OTP_MINUTES * 60_000), lines = [];
      await db.query(`INSERT INTO hr_employee_delete_batches(id,otp_hash,people,reason,sent_to,expires_at,requested_by,requested_name,requested_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, otpHash(id, otp), good.length, reason, JSON.stringify(EMPLOYEE_DELETE_OWNERS), expires, actor, nameOf(profile), at]);
      for (const {target} of good) {
        const line = {id: randomUUID(), employee_code: target.code, employee_name: target.name, site_name: target.siteName, designation: target.designation, status_text: target.statusText, what: target.what};
        await db.query(`INSERT INTO hr_employee_delete_lines(id,batch_id,record_id,register_id,joined_id,employee_number,employee_code,employee_name,site_id,site_name,designation,status_text,what)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [line.id, id, target.id, target.registerId, target.joinedId, target.number, target.code, target.name, target.siteId || null, target.siteName, target.designation, target.statusText, target.what]);
        lines.push(line);
      }
      const parts = deleteOtpMessages({rows: lines, otp, requestedBy: nameOf(profile), reason});
      for (const [index, part] of parts.entries()) await notify(db, parts.length > 1 ? `employee-delete-otp:${id}:${index}` : `employee-delete-otp:${id}`, EMPLOYEE_DELETE_OWNERS.map(owner => owner.username), part);
      await audit(db, profile.actor, 'EMPLOYEE_DELETE_OTP_REQUEST', id, {reason, sentTo: EMPLOYEE_DELETE_OWNERS.map(owner => owner.username), notOnBot: sentTo.filter(owner => !owner.onBot).map(owner => owner.name),
        employees: lines.map(line => ({code: line.employee_code, name: line.employee_name, site: line.site_name, erased: line.what})), refused: refused.map(row => ({code: row.code, name: row.name, reason: row.reason}))});
      const batch = {id, reason, sent_to: EMPLOYEE_DELETE_OWNERS, requested_by: actor, requested_name: nameOf(profile), expires_at: expires, wrong: 0};
      return {batch: {...batchView(batch, lines), notOnBot: sentTo.filter(owner => !owner.onBot).map(owner => owner.name)}, refused};
    });
  }

  /** The OTP request, only for whoever asked. */
  async function batchOf(db, profile, id) {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known.', 404);
    const batch = (await db.query('SELECT * FROM hr_employee_delete_batches WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!batch) fail('This OTP request is not known.', 404);
    if (actorOf(profile) !== norm(batch.requested_by)) fail('Only the RHR who asked for this OTP can enter or cancel it.', 403);
    const rows = (await db.query(`SELECT * FROM hr_employee_delete_lines WHERE batch_id=$1 AND state='WAITING' ORDER BY employee_name,id FOR UPDATE`, [batch.id])).rows;
    return {batch, rows};
  }

  /** One employee, erased if the records still show who the owners were told and nothing is open. */
  async function deleteOne(db, profile, row, batch) {
    const target = await targetOf(db, row.record_id, true);
    if (!target) fail('This employee is not in Employee Master any more.', 409);
    if ((target.registerId || '') !== (row.register_id || '') || (target.joinedId || '') !== (row.joined_id || '') || target.number !== row.employee_number
      || norm(target.name) !== norm(row.employee_name) || String(target.siteId || '') !== String(row.site_id || '')) fail('The employee was changed after the OTP was asked. Tick and ask again.', 409);
    const allowed = await siteIds(db, profile);
    if (allowed !== null && !allowed.map(String).includes(String(target.siteId))) fail('This site is not assigned to your login.', 403);
    const open = await blockersOf(db, target);
    if (open.length) fail('Still open: ' + open.join('; ') + '.', 409);
    const ids = [target.registerId, target.joinedId].filter(Boolean), erased = [];
    // A change of this employee waiting for the RHR's OTP has nobody to be saved on.
    await db.query(`UPDATE hr_licence_updates SET status='REMOVED',batch_id=NULL,note='The employee was deleted from Employee Master.' WHERE status='WAITING'
      AND (person_id=ANY($1::text[]) OR register_id::text=ANY($1::text[]) OR joined_id::text=ANY($1::text[]))`, [ids]);
    await db.query(`UPDATE hr_person_form_requests SET status='REMOVED',batch_id=NULL,note='The employee was deleted from Employee Master.' WHERE status='WAITING' AND person_id=ANY($1::text[])`, [ids]);
    if (target.registerId) {
      await db.query('DELETE FROM hr_employee_master_register WHERE id=$1', [target.registerId]);
      erased.push('Employee Master line');
    }
    if (target.joinedId) {
      // What hangs on the joining form and is not the employee's money: its approval history and the asset notes of joining and exit.
      await db.query('DELETE FROM hr_approvals WHERE record_id=$1', [target.joinedId]);
      await db.query('DELETE FROM hr_asset_joining WHERE employee_id=$1', [target.joinedId]);
      await db.query('DELETE FROM hr_asset_fnf_checks WHERE employee_id=$1', [target.joinedId]);
      await db.query('DELETE FROM hr_attendance_links WHERE employee_id=$1', [target.joinedId]);
      await db.query("DELETE FROM hr_records WHERE id=$1 AND kind='employees'", [target.joinedId]);
      erased.push('joining form');
    }
    // The number is never given to a new joiner: Pulse-II keeps trip cards, attendance and salary by it.
    let retired = false;
    if (target.number && target.code && !(await numberHolders(db, target.number, {registerFilter: isEmployeeEntry})).length) {
      await db.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'employeeCodes',$1,'Number of a deleted employee',$2,'ACTIVE',$3,$3)
        ON CONFLICT(kind,code) DO UPDATE SET data=hr_records.data||EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [target.code, {retired: 'true', deletedName: target.name, deletedBy: actorOf(profile)}, profile.actor]);
      retired = true;
    }
    await db.query(`UPDATE hr_employee_delete_lines SET state='DELETED',note='',deleted_at=$2 WHERE id=$1`, [row.id, new Date(now())]);
    const {officeData: _office, ...formData} = target.form?.data || {};
    await audit(db, profile.actor, 'EMPLOYEE_DELETED', target.registerId || target.joinedId, {code: target.code, name: target.name, site: target.siteName, designation: target.designation, status: target.statusText,
      reason: batch.reason, requestedBy: batch.requested_by, otpSentTo: batch.sent_to.map(owner => owner.username), otpRequest: batch.id, erased, numberRetired: retired,
      ...(target.line ? {line: target.line.data} : {}), ...(target.form ? {form: {id: target.form.id, code: target.form.code, status: target.form.status, ...formData}} : {})});
    return erased;
  }

  async function verify(profile, input) {
    const otp = text(input?.otp);
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP that Manish Chadda, Mohit Chadda or Rohit Karade told you.');
    // A wrong try must stay counted, so it is saved on its own before the refusal is thrown.
    const out = await tx(async db => {
      const {batch, rows} = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {refuse: [batch.status === 'APPROVED' ? 'This OTP was already used.' : 'This OTP request is closed. Tick the employees and ask for a new OTP.', 409]};
      if (new Date(batch.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Tick the employees and ask for a new OTP.', 410]};
      if (otpHash(batch.id, otp) !== batch.otp_hash) {
        const wrong = batch.wrong + 1, closed = wrong >= DELETE_OTP_TRIES;
        await db.query(`UPDATE hr_employee_delete_batches SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [batch.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Tick the employees and ask for a new OTP.' : `Wrong OTP. ${count(DELETE_OTP_TRIES - wrong, 'attempt')} left.`, closed ? 423 : 400]};
      }
      const deleted = [], refused = [];
      // Each employee on a savepoint of their own: one that cannot be deleted is named and the rest go on.
      for (const row of rows) {
        await db.query('SAVEPOINT employee_delete_one');
        try {
          const erased = await deleteOne(db, profile, row, batch); await db.query('RELEASE SAVEPOINT employee_delete_one');
          deleted.push({code: row.employee_code, name: row.employee_name, site: row.site_name, erased});
        } catch (error) {
          await db.query('ROLLBACK TO SAVEPOINT employee_delete_one');
          const reason = error.status ? error.message : 'Could not be deleted just now.';
          await db.query(`UPDATE hr_employee_delete_lines SET state='REFUSED',note=$2 WHERE id=$1`, [row.id, reason.slice(0, 400)]);
          refused.push({code: row.employee_code, name: row.employee_name, reason});
        }
      }
      await db.query(`UPDATE hr_employee_delete_batches SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_at=$3 WHERE id=$1`, [batch.id, actorOf(profile), new Date(now())]);
      await audit(db, profile.actor, 'EMPLOYEE_DELETE_OTP_ACCEPTED', batch.id, {reason: batch.reason, requestedBy: batch.requested_by, otpSentTo: batch.sent_to.map(owner => owner.username),
        deleted: deleted.map(one => one.code || one.name), refused: refused.map(one => ({code: one.code, name: one.name, reason: one.reason}))});
      // The owners are told what their OTP did, so an OTP given by one of them is known to all three.
      if (deleted.length) {
        await db.query('SAVEPOINT employee_delete_told');
        try {
          await notify(db, `employee-delete-done:${batch.id}`, batch.sent_to.map(owner => owner.username),
            `🗑️ Deleted from Employee Master with your OTP (asked and entered by ${batch.requested_name || batch.requested_by}):\n${deleted.map((one, index) => `${index + 1}. ${one.code || 'No Employee ID'} · ${one.name} · ${one.site}`).join('\n')}`
            + (refused.length ? `\n\nNot deleted:\n${refused.map(one => `• ${one.code} ${one.name}: ${one.reason}`).join('\n')}` : ''));
          await db.query('RELEASE SAVEPOINT employee_delete_told');
        } catch { await db.query('ROLLBACK TO SAVEPOINT employee_delete_told'); }
      }
      return {deleted, refused};
    });
    if (out.refuse) fail(...out.refuse);
    if (out.deleted.length) try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }

  async function cancel(profile, input) {
    return tx(async db => {
      const {batch, rows} = await batchOf(db, profile, input?.batch);
      if (batch.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_employee_delete_batches SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [batch.id]);
      await db.query(`UPDATE hr_employee_delete_lines SET state='CANCELLED' WHERE batch_id=$1 AND state='WAITING'`, [batch.id]);
      await audit(db, profile.actor, 'EMPLOYEE_DELETE_CANCELLED', batch.id, {employees: rows.map(row => row.employee_code || row.employee_name)});
      return {cancelled: true};
    });
  }

  /** The OTP requests of this login that still wait, so the OTP box is there after the page is opened again. */
  async function employeeDeletes(profile) {
    access(profile);
    const batches = (await pool.query(`SELECT * FROM hr_employee_delete_batches WHERE requested_by=$1 AND status='PENDING' AND expires_at>$2 ORDER BY requested_at`, [actorOf(profile), new Date(now())])).rows, out = [];
    for (const batch of batches) {
      const rows = (await pool.query(`SELECT * FROM hr_employee_delete_lines WHERE batch_id=$1 AND state='WAITING' ORDER BY employee_name,id`, [batch.id])).rows;
      if (rows.length) out.push(batchView(batch, rows));
    }
    return {batches: out, max: EMPLOYEE_DELETE_MAX};
  }

  async function employeeDeleteAction(profile, input) {
    access(profile);
    const action = text(input?.action);
    if (action === 'check') return check(profile, input);
    if (action === 'request') return request(profile, input);
    if (action === 'verify') return verify(profile, input);
    if (action === 'cancel') return cancel(profile, input);
    return fail('This action is not known.');
  }
  return {employeeDeletes, employeeDeleteAction};
}

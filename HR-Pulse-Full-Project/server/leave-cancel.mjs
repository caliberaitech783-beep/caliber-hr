/* Leave requests › Cancel approved leave (owner, 2 Dec 2026: "REMOVE ALL LEAVE ENTRIES", "Majri leaves too", then "Yes,
 * build it"). Until now an approved leave could be neither deleted nor cancelled (service.cancel takes draft, pending or
 * rejected only), so the 37 Majri OB leaves imported on 1 Dec 2026 could not be taken back.
 *
 * An HR login that may write leave (not leave-only, not a PM) lists the APPROVED leave of its sites and cancels the ones it
 * ticks, with a reason. A cancelled leave is kept (status CANCELLED, with who, when and why) and never erased: the roster,
 * the Final Report, payroll and Pulse-II's leave feed read only APPROVED / PENDING leave, so its days fall back to what the
 * attendance shows. A day already locked in the Final Report, or a finalized payslip, keeps what was locked.
 *   - list: every APPROVED leave of the login's sites (a leave with no site only for a login with every site).
 *   - apply: the ticked leaves are read again under a row lock and cancelled together (all or nothing); one changed or
 *     no longer approved leave cancels none. Audit CANCEL_APPROVED per leave with the reason and what it was. */

export const LEAVE_CANCEL_LIMIT = 2000;
const text = value => value === null || value === undefined ? '' : String(value).trim();
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || '');

/** The leave of the login's sites; `scope` null = every site. */
const LIST_SQL = `SELECT r.id::text AS id,r.code,r.version,r.data,s.name AS site_name,
    coalesce(nullif(r.data->>'empCode',''),e.code,g.data->>'employeeId','') AS employee_code,
    coalesce(nullif(r.data->>'employeeName',''),e.name,g.name,'') AS employee_name
  FROM hr_records r
  LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=r.data->>'siteId'
  LEFT JOIN hr_records e ON e.kind='employees' AND e.id::text=r.data->>'employeeId'
  LEFT JOIN hr_employee_master_register g ON g.id::text=r.data->>'employeeId'
  WHERE r.kind='leaveRequests' AND r.status='APPROVED' AND ($1::text[] IS NULL OR r.data->>'siteId'=ANY($1))`;

const show = row => ({id: row.id, version: row.version, code: row.code, employeeCode: row.employee_code, employeeName: row.employee_name,
  site: row.site_name || '', fromDate: text(row.data?.fromDate), toDate: text(row.data?.toDate || row.data?.fromDate), days: row.data?.days ?? '',
  reason: text(row.data?.name), importedFrom: text(row.data?.importedFrom)});

/** POST /api/leave-cancel {list:true} or {apply:true, reason, leaves:[{id, version}]}. */
export async function cancelApprovedLeave({pool, transaction, profile, scope, body}) {
  const list = scope === null ? null : scope.map(String);
  if (body?.apply !== true) {
    const rows = (await pool.query(LIST_SQL + ` ORDER BY r.data->>'fromDate',r.code LIMIT ${LEAVE_CANCEL_LIMIT + 1}`, [list])).rows;
    return {leaves: rows.slice(0, LEAVE_CANCEL_LIMIT).map(show), more: rows.length > LEAVE_CANCEL_LIMIT};
  }
  const reason = text(body.reason).replace(/\s+/g, ' ');
  if (reason.length < 5) fail('Write why the leave is cancelled (5 letters at least)');
  if (reason.length > 300) fail('Keep the reason to 300 letters');
  const leaves = body.leaves;
  if (!Array.isArray(leaves) || !leaves.length || leaves.length > LEAVE_CANCEL_LIMIT) fail(`Cancel 1–${LEAVE_CANCEL_LIMIT} leaves`);
  const wanted = new Map();
  for (const leave of leaves) {
    if (!uuid(leave?.id) || !Number.isInteger(Number(leave?.version))) fail('Choose the leaves again');
    wanted.set(leave.id.toLowerCase(), Number(leave.version));
  }
  return transaction(async db => {
    const ids = [...wanted.keys()];
    await db.query(`SELECT id FROM hr_records WHERE id::text=ANY($1) AND kind='leaveRequests' FOR UPDATE`, [ids]);
    const rows = (await db.query(`SELECT r.id::text AS id,r.code,r.version,r.status,r.data FROM hr_records r
      WHERE r.kind='leaveRequests' AND r.id::text=ANY($1)`, [ids])).rows;
    const found = new Map(rows.map(row => [row.id.toLowerCase(), row]));
    for (const id of ids) {
      const row = found.get(id);
      if (!row) fail('A chosen leave no longer exists. Show the approved leave again.', 409);
      if (row.status !== 'APPROVED') fail(`Leave ${row.code} is ${row.status.toLowerCase()}, not approved. Show the approved leave again.`, 409);
      if (row.version !== wanted.get(id)) fail(`Leave ${row.code} changed. Show the approved leave again.`, 409);
      if (list !== null && !list.includes(text(row.data?.siteId))) fail(`Leave ${row.code} is not at a site of this login`, 403);
    }
    const at = new Date().toISOString(), codes = [];
    for (const id of ids) {
      const row = found.get(id);
      await db.query(`UPDATE hr_records SET status='CANCELLED',data=data||$1::jsonb,version=version+1,updated_by=$2,updated_at=now() WHERE id=$3`,
        [JSON.stringify({cancelledBy: profile.actor, cancelledAt: at, cancelReason: reason}), profile.actor, row.id]);
      // A leave approved on the route may still hold approval steps; none is left waiting on a cancelled leave.
      await db.query(`UPDATE hr_approvals SET state='CANCELLED',version=version+1,updated_at=now() WHERE record_id=$1 AND state='PENDING'`, [row.id]);
      await db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [profile.actor, 'CANCEL_APPROVED', 'leaveRequests', row.id,
        {code: row.code, reason, employee: text(row.data?.empCode) || text(row.data?.employeeId), from: text(row.data?.fromDate), to: text(row.data?.toDate),
          days: row.data?.days ?? null, importedFrom: text(row.data?.importedFrom) || undefined, before: 'APPROVED'}]);
      codes.push(row.code);
    }
    return {cancelled: codes.length, codes};
  });
}

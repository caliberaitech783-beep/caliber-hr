// The designation of a person named in a Telegram message (owner, 12 Dec 2026: messages that go to a Director carry
// the employee's name and designation). Found by the record id, else by the employee number: the joining record
// first, then Employee Master. A lookup that fails never stops a message or the request behind it.
import {employeeNumber} from './employee-number.mjs';

const JOINED = `SELECT coalesce(nullif(e.data->>'designationTitle',''),des.name,nullif(e.data->'officeData'->>'Designation *',''),nullif(e.data->>'designation',''),'') AS designation
  FROM hr_records e LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
  WHERE e.kind='employees'`;
const REGISTER = `SELECT coalesce(data->>'designation','') AS designation FROM hr_employee_master_register`;

const first = async (db, sql, params) => String((await db.query(sql, params)).rows?.[0]?.designation || '').trim();

export async function designationOf(db, {id = '', code = ''} = {}) {
  const number = employeeNumber(code);
  if (!id && !number) return '';
  // Inside a transaction a failed read would spoil it, so it is fenced; outside one the SAVEPOINT is simply refused.
  const fenced = await db.query('SAVEPOINT designation_read').then(() => true, () => false);
  try {
    let found = '';
    if (id) found = await first(db, `${JOINED} AND e.id::text=$1 LIMIT 1`, [String(id)])
      || await first(db, `${REGISTER} WHERE id::text=$1 LIMIT 1`, [String(id)]);
    if (!found && number) found = await first(db, `${JOINED} AND hr_employee_number(e.code)=$1 AND e.status IN ('ACTIVE','APPROVED') LIMIT 1`, [number])
      || await first(db, `${REGISTER} WHERE hr_employee_number(data->>'employeeId')=$1 AND coalesce(data->>'designation','')<>'' LIMIT 1`, [number]);
    if (fenced) await db.query('RELEASE SAVEPOINT designation_read');
    return found;
  } catch {
    if (fenced) await db.query('ROLLBACK TO SAVEPOINT designation_read').catch(() => {});
    return '';
  }
}

/** A leave request with its employee's designation on it, for the message builders. */
export async function withDesignation(db, record) {
  if (!record?.data || record.data.designation) return record;
  const designation = await designationOf(db, {id: record.data.employeeId});
  return designation ? {...record, data: {...record.data, designation}} : record;
}

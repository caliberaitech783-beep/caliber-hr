// Employee Separation (separation.mjs) as other pages read it: small and with no imports of theirs, so nothing is imported in a circle.
import {dmy, separationNo} from './separation-rules.mjs';
const iso = value => value instanceof Date ? value.toISOString() : String(value || '');
/** The source on the Audit Trail line that makes the person LEFT when the F&F is done. */
export const FNF_SOURCE = 'Employee Separation (F&F done)';

/** Employee Master rows: the mark of a person whose separation is on the way or done. Never the type or the reason. */
export async function separationMarks(db, numbers) {
  if (!numbers.length) return new Map();
  const {rows} = await db.query(`SELECT DISTINCT ON (employee_number) employee_number AS number,sep_no AS "sepNo",added_at AS "addedAt",status,coalesce(to_char(exit_date,'YYYY-MM-DD'),'') AS "exitDate"
    FROM hr_separations WHERE employee_number=ANY($1::text[]) AND status IN ('PENDING','APPROVED','CLOSED') ORDER BY employee_number,added_at DESC`, [numbers]);
  return new Map(rows.map(r => [r.number, {no: separationNo(r.sepNo, iso(r.addedAt)), status: r.status, exitDate: r.exitDate,
    words: r.status === 'PENDING' ? 'Separation in approval' : r.status === 'APPROVED' ? `Exit ${dmy(r.exitDate)} · F&F pending` : `Separated · exit ${dmy(r.exitDate)}`}]));
}
/** Gratuity: a claim may be sent once the separation is approved, before the Status is LEFT (the F&F waits for the claim). */
export async function separationApproved(db, number) {
  return (await db.query("SELECT to_char(exit_date,'YYYY-MM-DD') AS day FROM hr_separations WHERE employee_number=$1 AND status='APPROVED'", [number]))?.rows?.[0]?.day || '';
}

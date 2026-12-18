/* A shift worked at another site under a Working at another site entry, shown at both sites (18 Dec 2026).

   Asked: "If 1 Person completed his work in the 1st shift at one location and same Person going for the B Shift for
   2nd Location Means OT then his attendance should fetch to both side", then, the OTP / PM approval kept as it is:
   "own site pays with OT, show at both", "start building in the HR".

   Only a duty under an entry of Attendance Management › Biometric Attendance › Working at another site (saved with the
   OTP of the PM of the person's own site; server/mis-other-site.mjs gives it as line.entry) is marked:
   - at the site worked at it stays on that site's list, marked "Counted at <own site>";
   - at his own site it is listed too, marked "Worked at <site> · counted here", and "OT: second shift of the day" when
     he has another duty at his own site that date that is not Absent.
   Shown only. Present / absent and pay of drivers and operators are Pulse-II's (its Final Attendance Roster already
   counts such a duty at the own site, P + 1 OT beside a shift there). A duty with no entry is not marked. */
import {employeeNumber} from '../server/employee-number.mjs';
import type {AttendanceRow} from './misAttendanceModel';
import type {OtherSite} from './OtherSiteDuties';

export type TwoSiteMark = {homeSite: string; homeCode: string; workSite: string; ot: boolean};

const numberOf = (row: AttendanceRow) => employeeNumber(row.caliberCode) || employeeNumber(row.employeeId);

/** row id → its mark, for every duty of rows under an entry. */
export function twoSiteMarks(rows: AttendanceRow[], other?: OtherSite): Map<string, TwoSiteMark> {
  const marks = new Map<string, TwoSiteMark>();
  // An answer that is not the list (an older server) marks nothing.
  if (!other || !Array.isArray(other.lines) || !other.siteCodes) return marks;
  const codeOf = (row: AttendanceRow) => other.siteCodes[row.site] || '';
  const lines = new Map(other.lines.filter(line => line?.entry).map(line => [line.id, line]));
  for (const row of rows) {
    const line = lines.get(row.id);
    if (!line) continue;
    const number = numberOf(row) || line.number;
    const ot = rows.some(home => home !== row && home.date === row.date && home.status !== 'Absent' && codeOf(home) === line.homeCode && numberOf(home) === number);
    marks.set(row.id, {homeSite: line.homeSite, homeCode: line.homeCode, workSite: line.workSite || row.site, ot});
  }
  return marks;
}

/** Is the row on the list of the site chosen: its own site, or the person's own site for a duty under an entry. */
export const onSiteList = (row: AttendanceRow, site: string, mark?: TwoSiteMark, other?: OtherSite) =>
  !site || row.site === site || Boolean(mark && other?.siteCodes?.[site] === mark.homeCode);

/** The words under the status. here: the site chosen is the person's own site. */
export function twoSiteText(mark: TwoSiteMark, here: boolean) {
  if (here) return `Worked at ${mark.workSite} (Working at another site entry) · counted here${mark.ot ? ' · OT: second shift of the day' : ''}`;
  return `Counted at ${mark.homeSite} (Working at another site entry)${mark.ot ? ' · OT there' : ''}`;
}

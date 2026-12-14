import type {AttendanceRow} from './misAttendanceModel';
import {SortableHeader, useTableSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';

/* Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "Build the report").
   The duties are the Trip card page's own; the server says which of them are on a card of a site other than the
   person's own site on that date, and what allowed it (server/mis-other-site.mjs). Read only. */
export type OtherSiteLine = {
  id: string; number: string; employeeCode: string; designation: string; homeSite: string; homeCode: string; workCode: string;
  /** The site worked at as HR Pulse names it (the card names it Pulse-II's way: "Dudhichua OC" is Dudhichua OB West). */
  workSite?: string;
  /** Attendance Management › Biometric Attendance › Working at another site, covering the date. */
  entry?: {from: string; to: string};
  /** The machine punch near the duty time, shown only: it changes no attendance (server/mis-other-site-punches.mjs). */
  punch?: {state: 'found' | 'check' | 'none'; where?: 'work' | 'home'; site?: string; in?: string; out?: string; machineId?: string; note?: string};
  /** The person's own site changed after this duty. */
  moved?: {to: string; date: string; source: string};
};
export type OtherSite = {from: string; to: string; siteCodes: Record<string, string>; lines: OtherSiteLine[]; notFound: number; unclear: number; punchProblem?: string};
export type OtherSiteRow = {row: AttendanceRow; line: OtherSiteLine};

const dmy = (date: string) => date.split('-').reverse().join('-');
export const allowedBy = (line: OtherSiteLine) => line.entry ? `HR Pulse entry ${dmy(line.entry.from)} to ${dmy(line.entry.to)}` : 'No HR Pulse entry';
const movedText = (line: OtherSiteLine) => line.moved ? `Moved to ${line.moved.to} from ${dmy(line.moved.date)} (${line.moved.source})` : '';
/* Why a duty is not counted yet, as the Trip card page says it under the status. */
const reason = (row: AttendanceRow) => row.verification === 'MIS batch closed' ? '' : row.verification;
const duty = (row: AttendanceRow) => row.window ? `${row.window.start.slice(-5)} – ${row.window.end.slice(-5)}` : '';

/* "05:02 – 17:10"; a punch on another date than the duty carries its date. */
const clock = (at: string, date: string) => at.slice(0, 10) === date ? at.slice(-5) : `${at.slice(-5)} (${dmy(at.slice(0, 10)).slice(0, 5)})`;
export const punchTimes = (line: OtherSiteLine, date: string) => line.punch?.in ? line.punch.out ? `${clock(line.punch.in, date)} – ${clock(line.punch.out, date)}` : `${clock(line.punch.in, date)} (one punch)` : '';
export const punchCheck = ({punch}: OtherSiteLine) => !punch ? '' : punch.state === 'found' ? punch.where === 'home' ? `Punched at own site, ${punch.site}` : `Machine of ${punch.site}` :
  punch.state === 'check' ? `HR to check: ${punch.note}` : punch.note || 'No punch';

const columns = [
  {key: 'date', label: 'Date'}, {key: 'shift', label: 'Shift'}, {key: 'code', label: 'Employee ID'}, {key: 'employee', label: 'Employee'},
  {key: 'designation', label: 'Designation'}, {key: 'home', label: 'Own site'}, {key: 'work', label: 'Worked at'}, {key: 'card', label: 'Site on the card'},
  {key: 'equipment', label: 'Vehicle'}, {key: 'batch', label: 'Batch'}, {key: 'time', label: 'Duty'}, {key: 'punch', label: 'Punch'}, {key: 'punchCheck', label: 'Punch check'}, {key: 'output', label: 'Output'},
  {key: 'status', label: 'Status'}, {key: 'reason', label: 'Status reason'}, {key: 'allowed', label: 'Allowed by'}, {key: 'note', label: 'Note'}
];
const headings: [string, string][] = [['date', 'Date'], ['employee', 'Employee'], ['home', 'Own site'], ['work', 'Worked at'], ['equipment', 'Vehicle'],
  ['batch', 'Batch'], ['time', 'Duty'], ['punch', 'Punch'], ['output', 'Output'], ['status', 'Status'], ['allowed', 'Allowed by']];

export default function OtherSiteDuties({rows, batchOf, subtitle, counts, loading}: {
  rows: OtherSiteRow[]; batchOf: (row: AttendanceRow) => string; subtitle: string; counts?: {notFound: number; unclear: number; punchProblem?: string}; loading: boolean;
}) {
  const line = ({row, line}: OtherSiteRow): Record<string, string> => ({
    date: dmy(row.date), shift: row.shift, code: line.employeeCode || row.caliberCode || row.employeeId, employee: row.employeeName,
    designation: line.designation || row.designation, home: line.homeSite, work: line.workSite || row.site, card: row.site, equipment: row.equipment.join(', ') || '—',
    batch: batchOf(row) || '—', time: duty(row) || '—', punch: punchTimes(line, row.date) || '—', punchCheck: punchCheck(line), output: row.output || '—', status: row.status, reason: reason(row), allowed: allowedBy(line), note: movedText(line)
  });
  const {sorted, sort, onSort} = useTableSort(rows, (item, key) => key === 'date' ? item.row.date + item.row.shift : line(item)[key]);
  const left = counts ? [counts.notFound && `${counts.notFound} not in Employee Master`, counts.unclear && `${counts.unclear} on two sites in Employee Master`].filter(Boolean) : [];
  return <>
    <div className="trip-attendance-bar trip-other-bar">
      <span className="trip-other-count"><strong>{rows.length.toLocaleString('en-IN')}</strong> {rows.length === 1 ? 'duty' : 'duties'} at another site
        {left.length > 0 && <small> · not listed: {left.join(', ')}</small>}
        {rows.some(r => r.line.punch) && <small> · punches are shown only, not counted</small>}</span>
      <SmartPrintToolbar title="Trip cards at another site" subtitle={subtitle} list={listKey('Trip cards at another site', columns)} columns={columns}
        disabled={!rows.length} read={() => ({columns, rows: rows.map(line)})}/>
    </div>
    {counts?.punchProblem && <p role="alert" className="trip-attendance-feedback">{counts.punchProblem}</p>}
    <div className="trip-attendance-table" role="region" aria-label="Trip cards at another site" tabIndex={0}>
      <table data-smart-print="manual">
        <thead><tr>{headings.map(([key, label]) => <SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}</tr></thead>
        <tbody>
          {sorted.map(item => {
            const {row, line: info} = item, moved = movedText(info);
            return <tr key={row.id}>
              <td className="trip-attendance-nowrap">{dmy(row.date)}<small>{row.shift}</small></td>
              <td><strong>{row.employeeName}</strong><small>{[info.employeeCode || row.employeeId, info.designation || row.designation].filter(Boolean).join(' · ')}</small></td>
              <td>{info.homeSite}</td>
              <td>{info.workSite || row.site}{info.workSite && info.workSite !== row.site && <small>On the card: {row.site}</small>}</td>
              <td className="trip-attendance-nowrap">{row.equipment.join(', ') || '—'}<small>{row.sources.join(' · ')}</small></td>
              <td className="trip-attendance-batch">{batchOf(row) || '—'}</td>
              <td className="trip-attendance-nowrap">{duty(row) || '—'}</td>
              <td className="trip-other-punch">{punchTimes(info, row.date) || '—'}{info.punch && <small className={`trip-other-${info.punch.state === 'found' ? 'entry' : info.punch.state === 'check' ? 'none' : 'quiet'}`}>{punchCheck(info)}</small>}</td>
              <td>{row.output || '—'}</td>
              <td><span className={`trip-attendance-tag trip-${row.status === 'Absent' ? 'absent' : row.verified ? 'present' : 'pending'}`}>{row.status}</span>{reason(row) && <small>{reason(row)}</small>}</td>
              <td><span className={info.entry ? 'trip-other-entry' : 'trip-other-none'}>{allowedBy(info)}</span>{moved && <small className="trip-attendance-note">{moved}</small>}</td>
            </tr>;
          })}
          {!rows.length && <tr><td className="trip-attendance-empty" colSpan={headings.length}>{loading ? 'Loading…' : 'Nobody worked on a card of another site in this selection.'}</td></tr>}
        </tbody>
      </table>
    </div>
  </>;
}

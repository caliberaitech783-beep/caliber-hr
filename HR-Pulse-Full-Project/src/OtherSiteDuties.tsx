import type {AttendanceRow} from './misAttendanceModel';
import {SortableHeader, useTableSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';

/* Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "Build the report").
   The duties are the Trip card page's own; the server says which of them are on a card of a site other than the
   person's own site on that date, and what allowed it (server/mis-other-site.mjs). Read only. */
export type OtherSiteLine = {
  id: string; number: string; employeeCode: string; designation: string; homeSite: string; homeCode: string; workCode: string;
  /** Attendance Management › Biometric Attendance › Working at another site, covering the date. */
  entry?: {from: string; to: string};
  /** The person's own site changed after this duty. */
  moved?: {to: string; date: string; source: string};
};
export type OtherSite = {from: string; to: string; siteCodes: Record<string, string>; lines: OtherSiteLine[]; notFound: number; unclear: number};
export type OtherSiteRow = {row: AttendanceRow; line: OtherSiteLine};

const dmy = (date: string) => date.split('-').reverse().join('-');
export const allowedBy = (line: OtherSiteLine) => line.entry ? `HR Pulse entry ${dmy(line.entry.from)} to ${dmy(line.entry.to)}` : 'No HR Pulse entry';
const movedText = (line: OtherSiteLine) => line.moved ? `Moved to ${line.moved.to} from ${dmy(line.moved.date)} (${line.moved.source})` : '';
const duty = (row: AttendanceRow) => row.window ? `${row.window.start.slice(-5)} – ${row.window.end.slice(-5)}` : '';

const columns = [
  {key: 'date', label: 'Date'}, {key: 'shift', label: 'Shift'}, {key: 'code', label: 'Employee ID'}, {key: 'employee', label: 'Employee'},
  {key: 'designation', label: 'Designation'}, {key: 'home', label: 'Own site'}, {key: 'work', label: 'Worked at'},
  {key: 'equipment', label: 'Vehicle'}, {key: 'batch', label: 'Batch'}, {key: 'time', label: 'Duty'}, {key: 'output', label: 'Output'},
  {key: 'status', label: 'Status'}, {key: 'allowed', label: 'Allowed by'}, {key: 'note', label: 'Note'}
];
const headings: [string, string][] = [['date', 'Date'], ['employee', 'Employee'], ['home', 'Own site'], ['work', 'Worked at'], ['equipment', 'Vehicle'],
  ['batch', 'Batch'], ['time', 'Duty'], ['output', 'Output'], ['status', 'Status'], ['allowed', 'Allowed by']];

export default function OtherSiteDuties({rows, batchOf, subtitle, counts, loading}: {
  rows: OtherSiteRow[]; batchOf: (row: AttendanceRow) => string; subtitle: string; counts?: {notFound: number; unclear: number}; loading: boolean;
}) {
  const line = ({row, line}: OtherSiteRow): Record<string, string> => ({
    date: dmy(row.date), shift: row.shift, code: line.employeeCode || row.caliberCode || row.employeeId, employee: row.employeeName,
    designation: line.designation || row.designation, home: line.homeSite, work: row.site, equipment: row.equipment.join(', ') || '—',
    batch: batchOf(row) || '—', time: duty(row) || '—', output: row.output || '—', status: row.status, allowed: allowedBy(line), note: movedText(line)
  });
  const {sorted, sort, onSort} = useTableSort(rows, (item, key) => key === 'date' ? item.row.date + item.row.shift : line(item)[key]);
  const left = counts ? [counts.notFound && `${counts.notFound} not in Employee Master`, counts.unclear && `${counts.unclear} on two sites in Employee Master`].filter(Boolean) : [];
  return <>
    <div className="trip-attendance-bar trip-other-bar">
      <span className="trip-other-count"><strong>{rows.length.toLocaleString('en-IN')}</strong> {rows.length === 1 ? 'duty' : 'duties'} at another site
        {left.length > 0 && <small> · not listed: {left.join(', ')}</small>}</span>
      <SmartPrintToolbar title="Trip cards at another site" subtitle={subtitle} list={listKey('Trip cards at another site', columns)} columns={columns}
        disabled={!rows.length} read={() => ({columns, rows: rows.map(line)})}/>
    </div>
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
              <td>{row.site}</td>
              <td className="trip-attendance-nowrap">{row.equipment.join(', ') || '—'}<small>{row.sources.join(' · ')}</small></td>
              <td className="trip-attendance-batch">{batchOf(row) || '—'}</td>
              <td className="trip-attendance-nowrap">{duty(row) || '—'}</td>
              <td>{row.output || '—'}</td>
              <td><span className={`trip-attendance-tag trip-${row.status === 'Absent' ? 'absent' : row.verified ? 'present' : 'pending'}`}>{row.status}</span></td>
              <td><span className={info.entry ? 'trip-other-entry' : 'trip-other-none'}>{allowedBy(info)}</span>{moved && <small className="trip-attendance-note">{moved}</small>}</td>
            </tr>;
          })}
          {!rows.length && <tr><td className="trip-attendance-empty" colSpan={headings.length}>{loading ? 'Loading…' : 'Nobody worked on a card of another site in this selection.'}</td></tr>}
        </tbody>
      </table>
    </div>
  </>;
}

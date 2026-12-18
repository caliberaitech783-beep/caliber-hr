import {useState} from 'react';
import type {AttendanceRow} from './misAttendanceModel';
import {SortableHeader, useTableSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';
import DatDeputation, {type DeputationStart} from './DatDeputation';
import {SidePanel} from './MasterParts';
import DeputationBulk, {type BulkGroup, type BulkLine} from './DeputationBulk';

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
export type OtherSite = {from: string; to: string; siteCodes: Record<string, string>; siteNames?: Record<string, string>; lines: OtherSiteLine[]; notFound: number; unclear: number; punchProblem?: string};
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

const nextDay = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/* The Working at another site form for a line: the person, both sites and the days in a row he is listed at that site with
   no entry. The machine ID is the Employee ID at WCL; at NCL only a punch found as his own, never a guess. */
export function startOf({row, line}: OtherSiteRow, rows: OtherSiteRow[], names: Record<string, string> = {}): DeputationStart {
  const days = new Set(rows.filter(o => o.line.number === line.number && o.line.workCode === line.workCode && !o.line.entry && !o.line.moved).map(o => o.row.date));
  let from = row.date, to = row.date;
  while (days.has(nextDay(from, -1))) from = nextDay(from, -1);
  while (days.has(nextDay(to, 1))) to = nextDay(to, 1);
  const machineId = line.workCode.startsWith('NCL') ? line.punch?.state === 'found' && line.punch.where === 'work' ? line.punch.machineId || '' : '' : line.number;
  return {site: names[line.homeCode] || line.homeSite, code: line.employeeCode || row.caliberCode || row.employeeId, workSite: names[line.workCode] || '', machineId, from, to,
    reason: `Trip card duty at ${line.workSite || row.site}`};
}

/** A line that Count at own site can be pressed for: no entry covers it and the person did not move since. */
export const countable = ({line}: OtherSiteRow) => !line.entry && !line.moved;
/* The ticked lines as entries (owner, 17 Dec 2026: "i need the bulk option selection here"): one per person, site worked at
   and run of ticked days in a row, grouped by the person's own site, whose PM gives one OTP for the group. The machine ID as
   startOf takes it (WCL the Employee ID; NCL only a punch found as his own). */
export function bulkGroups(ticked: OtherSiteRow[], names: Record<string, string> = {}): BulkGroup[] {
  const people = new Map<string, OtherSiteRow[]>();
  for (const item of ticked.filter(countable)) {
    const key = [item.line.homeCode || item.line.homeSite, item.line.number, item.line.workCode].join('|');
    people.set(key, [...(people.get(key) || []), item]);
  }
  const groups = new Map<string, BulkLine[]>();
  for (const items of people.values()) {
    const days = [...new Set(items.map(i => i.row.date))].sort(), runs: string[][] = [];
    for (const day of days) { const last = runs.at(-1); if (last && nextDay(last.at(-1)!, 1) === day) last.push(day); else runs.push([day]); }
    for (const run of runs) {
      const inRun = items.filter(i => run.includes(i.row.date)), {row, line} = inRun[0], site = names[line.homeCode] || line.homeSite, workSite = names[line.workCode] || '';
      const found = inRun.find(i => i.line.punch?.state === 'found' && i.line.punch.where === 'work' && i.line.punch.machineId)?.line.punch?.machineId || '';
      groups.set(site, [...(groups.get(site) || []), {code: line.employeeCode || row.caliberCode || row.employeeId, name: row.employeeName || '', workSite,
        machineId: line.workCode.startsWith('NCL') ? found : line.number, from: run[0], to: run.at(-1)!, days: run.length,
        problem: workSite ? '' : `${line.workSite || row.site} is not a site HR Pulse knows`}]);
    }
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([site, lines]) => ({site, lines: lines.sort((a, b) => a.name.localeCompare(b.name) || a.from.localeCompare(b.from))}));
}

export default function OtherSiteDuties({grant, rows, batchOf, subtitle, counts, loading, onSaved}: {
  grant: string; onSaved: () => void;
  rows: OtherSiteRow[]; batchOf: (row: AttendanceRow) => string; subtitle: string; counts?: {notFound: number; unclear: number; punchProblem?: string; siteNames?: Record<string, string>}; loading: boolean;
}) {
  const line = ({row, line}: OtherSiteRow): Record<string, string> => ({
    date: dmy(row.date), shift: row.shift, code: line.employeeCode || row.caliberCode || row.employeeId, employee: row.employeeName,
    designation: line.designation || row.designation, home: line.homeSite, work: line.workSite || row.site, card: row.site, equipment: row.equipment.join(', ') || '—',
    batch: batchOf(row) || '—', time: duty(row) || '—', punch: punchTimes(line, row.date) || '—', punchCheck: punchCheck(line), output: row.output || '—', status: row.status, reason: reason(row), allowed: allowedBy(line), note: movedText(line)
  });
  const [opened, setOpened] = useState<{name: string; start: DeputationStart}>();
  const [ticks, setTicks] = useState<Set<string>>(() => new Set()), [bulk, setBulk] = useState<BulkGroup[]>();
  const ticked = rows.filter(r => countable(r) && ticks.has(r.row.id));
  const {sorted, sort, onSort} = useTableSort(rows, (item, key) => key === 'date' ? item.row.date + item.row.shift : line(item)[key]);
  const shown = sorted.filter(countable), allTicked = shown.length > 0 && shown.every(r => ticks.has(r.row.id));
  const tick = (ids: string[], on: boolean) => setTicks(t => { const n = new Set(t); ids.forEach(id => on ? n.add(id) : n.delete(id)); return n; });
  const left = counts ? [counts.notFound && `${counts.notFound} not in Employee Master`, counts.unclear && `${counts.unclear} on two sites in Employee Master`].filter(Boolean) : [];
  return <>
    <div className="trip-attendance-bar trip-other-bar">
      <span className="trip-other-count"><strong>{rows.length.toLocaleString('en-IN')}</strong> {rows.length === 1 ? 'duty' : 'duties'} at another site
        {left.length > 0 && <small> · not listed: {left.join(', ')}</small>}
        {rows.some(r => r.line.punch) && <small> · punches are shown only, not counted</small>}</span>
      {ticked.length > 0 && <span className="trip-other-bulk" role="group" aria-label="Ticked duties"><strong>{ticked.length}</strong> ticked
        <button type="button" className="trip-other-bulk-go" onClick={() => setBulk(bulkGroups(ticked, counts?.siteNames))}>Count ticked at own site</button>
        <button type="button" onClick={() => setTicks(new Set())}>Clear</button></span>}
      <SmartPrintToolbar title="Trip cards at another site" subtitle={subtitle} list={listKey('Trip cards at another site', columns)} columns={columns}
        disabled={!rows.length} read={() => ({columns, rows: rows.map(line)})}/>
    </div>
    {counts?.punchProblem && <p role="alert" className="trip-attendance-feedback">{counts.punchProblem}</p>}
    <div className="trip-attendance-table" role="region" aria-label="Trip cards at another site" tabIndex={0}>
      <table data-smart-print="manual">
        <thead><tr><th scope="col" className="trip-other-tick"><input type="checkbox" aria-label="Tick every duty shown that has no entry" disabled={!shown.length}
          checked={allTicked} onChange={e => tick(shown.map(r => r.row.id), e.target.checked)}/></th>{headings.map(([key, label]) => <SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}</tr></thead>
        <tbody>
          {sorted.map(item => {
            const {row, line: info} = item, moved = movedText(info);
            return <tr key={row.id}>
              <td className="trip-other-tick">{countable(item) && <input type="checkbox" aria-label={`Tick ${row.employeeName}, ${dmy(row.date)} ${row.shift}`}
                checked={ticks.has(row.id)} onChange={e => tick([row.id], e.target.checked)}/>}</td>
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
              <td><span className={info.entry ? 'trip-other-entry' : 'trip-other-none'}>{allowedBy(info)}</span>{moved && <small className="trip-attendance-note">{moved}</small>}
                {!info.entry && !info.moved && <button type="button" className="trip-other-count-home" aria-label={`Count at ${info.homeSite} with PM OTP: ${row.employeeName}, ${dmy(row.date)}`}
                  onClick={() => setOpened({name: row.employeeName, start: startOf(item, rows, counts?.siteNames)})}>Count at own site</button>}</td>
            </tr>;
          })}
          {!rows.length && <tr><td className="trip-attendance-empty" colSpan={headings.length + 1}>{loading ? 'Loading…' : 'Nobody worked on a card of another site in this selection.'}</td></tr>}
        </tbody>
      </table>
    </div>
    {opened && <SidePanel title="Count at own site" sub={`${opened.name} · needs the OTP of the PM of ${opened.start.site}`} onClose={() => setOpened(undefined)}>
      <DatDeputation grant={grant} start={opened.start} onSaved={onSaved}/></SidePanel>}
    {bulk && <SidePanel title="Count ticked at own site" sub={`${bulk.reduce((n, g) => n + g.lines.length, 0)} entries from the ticked duties · one OTP of the PM of each own site`} onClose={() => setBulk(undefined)}>
      <DeputationBulk grant={grant} groups={bulk} onSaved={() => { setTicks(new Set()); onSaved(); }}/></SidePanel>}
  </>;
}

import {Fragment, useEffect, useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Clock, RefreshCw, Undo2, UserCheck, UserX} from 'lucide-react';
import {api} from './api';
import {mapMisAttendance, retiredCorrection, type AttendanceRow} from './misAttendanceModel';
import MisAttendanceChange, {type ChangeTarget} from './MisAttendanceChange';
import {DEFAULT_POLICY, type AttendancePolicy} from '../server/attendance-policy.mjs';
import {SortableHeader, useTableSort} from './sorting/SortableHeader';
import {OT_PAID} from './otSwitch';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {activeFilters, applySettings, listKey} from './smartPrint/smartPrintModel';
import {SETTINGS_EVENT, readCurrent} from './smartPrint/smartPrintStore';
import OtherSiteDuties, {type OtherSite, type OtherSiteRow} from './OtherSiteDuties';
import {onSiteList, twoSiteMarks, twoSiteText} from './twoSiteShift';
import './mis-attendance.css';
import {siteNameChoices} from './offeredSites';


const startOfRecords = '2026-11-01';
const dateInIndia = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const displayDate = (date: string) => date.split('-').reverse().join('-');
// OT is not calculated for now (owner, 2 Dec 2026, src/otSwitch.ts): no OT column, total or export column.
const columns = ['Date', 'Employee', 'Vehicle', 'Batch', 'Duty', 'Output', 'Status', ...(OT_PAID ? ['OT'] : [])];
/* One-click heading sorting (owner, 30 Nov 2026, sorting audit). The page holds every duty of the dates chosen, so a
   sort covers all of them before they are split into pages of 100. Duty sorts by its start; Actions stays plain. */
const sortKeys: Record<string, string> = {'Date': 'date', 'Employee': 'employee', 'Vehicle': 'equipment', 'Batch': 'batch', 'Duty': 'time', 'Output': 'output', 'Status': 'status', 'OT': 'ot'};
/* The batch of the person's own cards, as MIS names it: a shift can have several batches, so the shift's is never used. */
type CardBatches = Record<string, string>;
const batchOf = (row: AttendanceRow, batches: CardBatches) => [...new Set((row.cards || []).flatMap(card => batches[card]?.split('; ') || []))].join(', ');
const dutySortValue = (row: AttendanceRow, key: string, batches: CardBatches) =>
  key === 'batch' ? batchOf(row, batches) : key === 'date' ? row.date : key === 'employee' ? row.employeeName : key === 'equipment' ? row.equipment.join(', ') :
  key === 'time' ? row.window?.start.slice(-5) : key === 'output' ? row.output : key === 'status' ? row.status : row.otHours;
/* 'other': duties on a card of a site other than the person's own (owner, 14 Dec 2026; OtherSiteDuties). */
type StatusFilter = '' | 'present' | 'pending' | 'absent' | 'other';
const statusOf = (row: AttendanceRow) => row.status === 'Absent' ? 'absent' : row.verified ? 'present' : 'pending';
const statusTiles: [StatusFilter, string][] = [['', 'Duties'], ['present', 'Present'], ['pending', 'Pending'], ['absent', 'Absent']];
const hoursOf = (row: AttendanceRow) => row.window ? `${(row.window.endMs - row.window.startMs) / 3_600_000} h` : '';
const exportColumns = [
  {key: 'date', label: 'Date'}, {key: 'employee', label: 'Employee'}, {key: 'code', label: 'Employee code'},
  {key: 'site', label: 'Site'}, {key: 'shift', label: 'Shift'}, {key: 'type', label: 'Type'},
  {key: 'equipment', label: 'Equipment / vehicle'}, {key: 'batch', label: 'Batch'}, {key: 'time', label: 'Time'}, {key: 'output', label: 'Output'},
  {key: 'hours', label: 'Hours'}, {key: 'status', label: 'Status'}, {key: 'verification', label: 'Verification'},
  ...(OT_PAID ? [{key: 'ot', label: 'OT'}] : []), {key: 'note', label: 'Note'}
];
const exportRow = (row: AttendanceRow, batches: CardBatches): Record<string, string> => ({
  date: displayDate(row.date), employee: row.employeeName, code: row.caliberCode || row.employeeId, site: row.site, shift: row.shift,
  type: row.sources.join(', '), equipment: row.equipment.join(', ') || '—', batch: batchOf(row, batches) || '—',
  time: row.window ? `${row.window.start.slice(-5)} – ${row.window.end.slice(-5)}` : '—', output: row.output || '—',
  hours: hoursOf(row) || '—', status: row.status,
  verification: row.verification, ot: row.otHours === null ? '—' : `${row.otHours} h`, note: row.note || ''
});
const refreshMs = 30_000;
export const busyRetryMs = 10_000;
export const isMisBusy = (message: string) => /^MIS is busy\b|attendance feed is temporarily unavailable/i.test(message);
/** A busy or slow Pulse-II is asked again by the page itself; the user is told so rather than to try later. */
export const busyText = (message: string) => isMisBusy(message) ? 'MIS is busy. Asking again every 10 seconds by itself…' : message;
const pageSize = 100;

export default function MisAttendance({grant, shiftManagement=false, overtimeOnly=false, policy=DEFAULT_POLICY}: {grant: string; shiftManagement?: boolean; overtimeOnly?: boolean; policy?: AttendancePolicy}) {
  const today = dateInIndia();
  const latest = today < startOfRecords ? startOfRecords : today;
  const [fromDate, setFromDate] = useState(latest);
  const [toDate, setToDate] = useState(latest);
  const [site, setSite] = useState('');
  const [shift, setShift] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  // twoSite: the duties worked at another site under a Working at another site entry (18 Dec 2026, src/twoSiteShift.ts).
  const [result, setResult] = useState<{range: string; rows: AttendanceRow[]; sites: string[]; updated: Date; canEdit: boolean; twoSite?: OtherSite}>();
  const [failure, setFailure] = useState<{range: string; message: string}>();
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState('');
  const [, setListSettingsVersion] = useState(0);
  const [batches, setBatches] = useState<CardBatches>({});
  const [other, setOther] = useState<{range: string; data: OtherSite}>();
  // A present / absent or duty times change is made in MIS with an OTP (MisAttendanceChange); HR Pulse keeps none of
  // its own (owner, 27 and 28 Nov 2026). rowId '': Mark present, for a person with no card. key: which form of the row is open.
  const [changing, setChanging] = useState<{rowId: string; key: string; target?: ChangeTarget}>();
  const range = `${fromDate}:${toDate}`;
  const valid = fromDate >= startOfRecords && toDate <= latest && fromDate <= toDate && Date.parse(toDate) - Date.parse(fromDate) <= 30 * 86_400_000;
  const error = failure?.range === range ? failure.message : '';

  function selectRange(from: string, to: string) {
    setFromDate(from);
    setToDate(to);
    setPage(0);
    setChanging(undefined);
    setSaved('');
  }
  // Opens (or closes, when it is open) one OTP form of a duty.
  function toggle(row: AttendanceRow, key: string, target: ChangeTarget) {
    setSaved('');
    setChanging(changing?.rowId === row.id && changing.key === key ? undefined : {rowId: row.id, key, target});
  }
  function changed(message: string) {
    setChanging(undefined);
    setSaved(message);
    setRefresh(n => n + 1);
  }

  useEffect(() => {
    if (!valid) return;
    const lifetime = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      setLoading(true);
      // "MIS is busy" is asked again after 10 seconds, not 30 (28 Nov 2026).
      let next = refreshMs;
      try {
        const query = new URLSearchParams({from: fromDate, to: toDate});
        const data = await api<{canEdit: boolean; sites?: string[]; stale?: {at: string; reason: string}; twoSite?: OtherSite}>(grant, 'attendance/mis?' + query);
        const rows = mapMisAttendance(data).filter(row => row.date >= fromDate && row.date <= toDate);
        if (lifetime.signal.aborted) return;
        setResult({range, rows, sites: data.sites || [], updated: data.stale ? new Date(data.stale.at) : new Date(), canEdit: data.canEdit, twoSite: data.twoSite});
        if (data.stale) { next = busyRetryMs; setFailure({range, message: busyText(data.stale.reason)}); }
        else setFailure(undefined);
      } catch (error) {
        if (!lifetime.signal.aborted) {
          const message = (error as Error).message;
          if (isMisBusy(message)) next = busyRetryMs;
          setFailure({range, message: busyText(message)});
        }
      } finally {
        if (!lifetime.signal.aborted) {
          setLoading(false);
          timer = setTimeout(load, next);
        }
      }
    }
    void load();
    return () => {
      lifetime.abort();
      clearTimeout(timer);
    };
  }, [fromDate, toDate, range, valid, refresh, grant]);

  // Actions › Filter of the list hides the same duties on the screen, on every page of them.
  useEffect(() => {
    const changedSettings = () => setListSettingsVersion(n => n + 1);
    window.addEventListener(SETTINGS_EVENT, changedSettings);
    return () => window.removeEventListener(SETTINGS_EVENT, changedSettings);
  }, []);

  const current = result?.range === range ? result : undefined;
  // Read again when the dates, or the number of cards shown, change, and on Refresh.
  const cardCount = current?.rows.reduce((sum, row) => sum + (row.cards?.length || 0), 0) || 0;
  useEffect(() => {
    if (!cardCount) return;
    let left = false;
    api<{batches?: CardBatches}>(grant, 'attendance/mis/batches?' + new URLSearchParams({from: fromDate, to: toDate}))
      // Without the batches the page still works: the column shows a dash.
      .then(data => {if (!left) setBatches(data.batches || {});}, () => {});
    return () => {left = true;};
  }, [fromDate, toDate, cardCount, refresh, grant]);
  // Who is on a card of another site: asked only while that tile is open, once for the dates and on Refresh, never every 30 seconds.
  const plain = !shiftManagement && !overtimeOnly, loaded = Boolean(current), showOther = plain && status === 'other';
  useEffect(() => {
    if (!showOther || !loaded) return;
    let left = false;
    api<OtherSite>(grant, 'attendance/mis/other-site?' + new URLSearchParams({from: fromDate, to: toDate}))
      // Without it the page still works: the tile shows a dash.
      .then(data => {if (!left) setOther({range: `${fromDate}:${toDate}`, data});}, () => {});
    return () => {left = true;};
  }, [showOther, loaded, fromDate, toDate, refresh, grant]);
  const awaitingResult = valid && !current && (!error || isMisBusy(error));
  const all = current?.rows || [];
  // A shift at another site under an entry is shown at both sites; the Overtime page marks nothing.
  const entriesNow = overtimeOnly ? undefined : current?.twoSite;
  const marks = twoSiteMarks(all, entriesNow);
  const sites = [...new Set([...(current?.sites || []), ...all.map(row => row.site)].filter(Boolean))].sort();
  const activeSite = sites.includes(site) ? site : '';
  const onList = (row: AttendanceRow) => onSiteList(row, activeSite, marks.get(row.id), entriesNow);
  const needle = search.trim().toLowerCase();
  const shifts = [...new Set(all.filter(onList).map(row => row.shift))].sort();
  const activeShift = shiftManagement && shifts.includes(shift) ? shift : '';
  const filtered = all.filter(row => (!overtimeOnly || row.otHours !== null) && onList(row) && (!activeShift || row.shift === activeShift) &&
    matchesSmartSearch(needle, row.employeeName, row.employeeId, row.caliberCode));
  const otherNow = other?.range === range ? other.data : undefined;
  const otherLines = new Map((otherNow?.lines || []).map(line => [line.id, line]));
  // The Site chosen is the site worked at, or the person's own site.
  const otherRows: OtherSiteRow[] = !plain ? [] : all.flatMap(row => {
    const line = otherLines.get(row.id);
    return line && (!activeSite || row.site === activeSite || otherNow?.siteCodes[activeSite] === line.homeCode) &&
      matchesSmartSearch(needle, row.employeeName, row.employeeId, row.caliberCode, line.employeeCode) ? [{row, line}] : [];
  });
  const chosen = status ? filtered.filter(row => statusOf(row) === status) : filtered;
  const reportTitle = shiftManagement ? 'Shift roster' : overtimeOnly ? 'Overtime attendance' : 'Trip cards & driver logbooks';
  const list = listKey(reportTitle, exportColumns);
  const listSettings = readCurrent(list, exportColumns);
  let rows = chosen;
  if (listSettings && (activeFilters(listSettings.filters).length || listSettings.search.trim())) {
    const byLine = new Map(chosen.map(row => [exportRow(row, batches), row]));
    rows = applySettings([...byLine.keys()], exportColumns, {...listSettings, sort: null}).map(line => byLine.get(line)!);
  }
  const {sorted, sort, onSort} = useTableSort(rows, (row, key) => dutySortValue(row, key, batches));
  const ot = rows.reduce((hours, row) => hours + (row.otHours ?? 0), 0);
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const activePage = Math.min(page, lastPage);
  const pageStart = activePage * pageSize;

  return <div className="trip-attendance">
    <section className="data-card trip-attendance-card" aria-labelledby="trip-card-heading">
      <div className="trip-attendance-header">
        <h2 id="trip-card-heading">{shiftManagement ? 'Shift roster' : overtimeOnly ? 'Overtime' : 'Trip cards & driver logbooks'}</h2>
        <div className="trip-attendance-header-actions">
          {current && <span className="trip-attendance-sync">Synced {current.updated.toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'})}</span>}
          <button type="button" aria-label="Refresh MIS" title="Refresh MIS" disabled={loading || !valid} onClick={() => setRefresh(n => n + 1)}>
            <RefreshCw size={16} aria-hidden="true" className={loading && valid ? 'trip-attendance-spin' : undefined}/>
          </button>
          {current?.canEdit && !shiftManagement && !overtimeOnly && <button type="button" className="trip-attendance-primary" aria-expanded={changing?.rowId === ''}
            onClick={() => {setSaved(''); setChanging(changing?.rowId === '' ? undefined : {rowId: '', key: 'present'});}}><UserCheck size={16} aria-hidden="true"/> Mark present</button>}
        </div>
      </div>
      <div className="trip-attendance-filters">
        <label>From date<input type="date" min={startOfRecords} max={toDate < latest ? toDate : latest} value={fromDate} onChange={e => selectRange(e.target.value, toDate)}/></label>
        <label>To date<input type="date" min={fromDate > startOfRecords ? fromDate : startOfRecords} max={latest} value={toDate} onChange={e => selectRange(fromDate, e.target.value)}/></label>
        <label>Site<select value={activeSite} onChange={e => {setSite(e.target.value); setPage(0);}}>
          <option value="">All sites</option>
          {siteNameChoices(sites, activeSite).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select></label>
        {shiftManagement && <label>Shift<select value={activeShift} onChange={e => {setShift(e.target.value); setPage(0); setChanging(undefined);}}><option value="">All shifts</option>{shifts.map(value => <option key={value}>{value}</option>)}</select></label>}
        <label>Employee<input type="search" data-smart-search value={search} placeholder="Name or code" onChange={e => {setSearch(e.target.value); setPage(0);}}/></label>
      </div>
      {!valid && <p role="alert" className="trip-attendance-feedback">Choose up to 31 days, from 1 November 2026 to today.</p>}
      {valid && error && <p role="alert" className="trip-attendance-feedback">{current && 'Showing the last successful sync. '}{error}</p>}
      {saved && <p className="trip-attendance-saved" role="status">{saved}</p>}
      {changing?.rowId === '' && <MisAttendanceChange grant={grant} sites={sites} latest={latest} onDone={changed} onCancel={() => setChanging(undefined)}/>}
      <div className="trip-attendance-bar">
        <div className="trip-attendance-tiles" role="group" aria-label="Show duties by status">
          {statusTiles.map(([key, label]) => <button key={label} type="button" className={key ? `tile-${key}` : undefined} aria-pressed={status === key}
            onClick={() => {setStatus(key); setPage(0); setChanging(undefined);}}>
            <strong>{(key ? filtered.filter(row => statusOf(row) === key).length : filtered.length).toLocaleString('en-IN')}</strong><span>{label}</span></button>)}
          {plain && <button type="button" className="tile-other" aria-pressed={showOther} onClick={() => {setStatus('other'); setPage(0); setChanging(undefined);}}>
            <strong>{otherNow ? otherRows.length.toLocaleString('en-IN') : showOther ? '…' : 'View'}</strong><span>At another site</span></button>}
          {OT_PAID && <span><strong>{ot} h</strong> OT</span>}
        </div>
        {!showOther && <SmartPrintToolbar title={reportTitle} subtitle={`${displayDate(fromDate)} to ${displayDate(toDate)}${activeSite ? ` · ${activeSite}` : ''}`}
          list={list} columns={exportColumns} disabled={!chosen.length} read={() => ({columns: exportColumns, rows: chosen.map(row => {const line = exportRow(row, batches), mark = marks.get(row.id);
            return mark ? {...line, note: [line.note, twoSiteText(mark, Boolean(activeSite) && row.site !== activeSite)].filter(Boolean).join(' · ')} : line;})})}/>}
      </div>
      {showOther && <OtherSiteDuties grant={grant} onSaved={() => setRefresh(n => n + 1)} rows={otherRows} batchOf={row => batchOf(row, batches)} loading={!otherNow} counts={otherNow}
        subtitle={`${displayDate(fromDate)} to ${displayDate(toDate)}${activeSite ? ` · ${activeSite}` : ''}`}/>}
      {!showOther && <div className="trip-attendance-table" role="region" aria-label="Trip Cards and Logbook attendance table" tabIndex={0}>
        <table data-smart-print="manual">
          <thead><tr>{columns.map(column => <SortableHeader key={column} scope="col" label={column} sortKey={sortKeys[column]} sort={sort} onSort={sortKey => {onSort(sortKey); setPage(0);}}/>)}{current?.canEdit && <th scope="col" className="trip-attendance-actions-heading">Actions</th>}</tr></thead>
          <tbody>
            {sorted.slice(pageStart, pageStart + pageSize).map(row => <Fragment key={row.id}><tr>
              <td className="trip-attendance-nowrap">{displayDate(row.date)}<small>{activeSite && row.site === activeSite ? row.shift : `${row.site} · ${row.shift}`}</small></td>
              <td><strong>{row.employeeName}</strong><small>{[row.employeeId, row.designation].filter(Boolean).join(' · ')}</small></td>
              <td className="trip-attendance-nowrap" title={row.references || undefined}>{row.equipment.join(', ') || '—'}<small>{row.sources.join(' · ')}</small></td>
              <td className="trip-attendance-batch">{batchOf(row, batches) || '—'}</td>
              <td className="trip-attendance-nowrap">{row.window ? `${row.window.start.slice(-5)} – ${row.window.end.slice(-5)}` : '—'}
                {row.window && <small><span>{hoursOf(row)}</span>{row.window.start.slice(0, 10) !== row.window.end.slice(0, 10) && ' · ends next day'}</small>}
                {row.hrTimes && <small className="trip-attendance-note">Changed by {row.hrTimes.by}: {row.hrTimes.reason}</small>}
              </td>
              <td>{row.output || '—'}{row.note && <small>{row.note}</small>}</td>
              <td><span className={`trip-attendance-tag trip-${statusOf(row)}`}>{row.status}</span>
                {row.verification !== 'MIS batch closed' && <small>{row.verification}</small>}
                {marks.has(row.id) && <small className="trip-attendance-note trip-attendance-two-site">{twoSiteText(marks.get(row.id)!, Boolean(activeSite) && row.site !== activeSite)}</small>}
                {retiredCorrection(row.correction) && row.correction && <small className="trip-attendance-note">{row.correction.status === 'present'
                  ? `Old HR-only times${row.correction.start ? ` ${row.correction.start}–${row.correction.end}` : ''} not applied (${row.correction.reason} · ${row.correction.updatedBy})`
                  : `Old HR-only “${row.correction.status}” not applied (${row.correction.reason} · ${row.correction.updatedBy})`}</small>}</td>
              {OT_PAID && <td className="trip-attendance-ot" title={row.otNote || undefined}>{row.otHours === null ? '—' : `${row.otHours} h`}{row.otNote && <small>{row.otNote}</small>}</td>}
              {current?.canEdit && <td>{(() => {
                // Present / absent and duty times are changed in MIS, with an OTP: never kept only in HR Pulse.
                const duty = {site: row.site, date: row.date, shift: row.shift, employeeId: row.employeeId, employeeName: row.employeeName};
                const open = (key: string) => changing?.rowId === row.id && changing.key === key;
                const present = row.sources[0] !== 'HR change' && row.status !== 'Absent';
                return <div className="trip-attendance-actions">
                  {present && <button type="button" aria-expanded={open('times')} title="Change duty times (needs OTP)"
                    aria-label={`Duty times of ${row.employeeName}, ${row.date}, ${row.shift}`}
                    onClick={() => toggle(row, 'times', {...duty, mark: 'times', start: row.window?.start.slice(-5), end: row.window?.end.slice(-5)})}>
                    <Clock size={14} aria-hidden="true"/> Times</button>}
                  {row.hrTimes && <button type="button" aria-expanded={open('card-times')} title="Take back the changed times (needs OTP)"
                    aria-label={`Take back the duty times of ${row.employeeName}, ${row.date}, ${row.shift}`}
                    onClick={() => toggle(row, 'card-times', {...duty, mark: 'card-times'})}><Undo2 size={14} aria-hidden="true"/> Times</button>}
                  <button type="button" className={row.hrChange ? undefined : 'trip-attendance-danger'} aria-expanded={open('presence')} title={row.hrChange ? 'Take back the HR change (needs OTP)' : 'Mark absent (needs OTP)'}
                    aria-label={`${row.hrChange ? 'Take back the HR change for' : 'Mark absent'} ${row.employeeName}, ${row.date}, ${row.shift}`}
                    onClick={() => toggle(row, 'presence', {...duty, mark: row.hrChange ? 'card' : 'absent'})}>{row.hrChange ? <><Undo2 size={14} aria-hidden="true"/> Take back</> : <><UserX size={14} aria-hidden="true"/> Absent</>}</button>
                </div>;
              })()}</td>}
            </tr>
            {changing?.rowId === row.id && <tr><td colSpan={columns.length + 1}>
              <MisAttendanceChange key={changing.key} grant={grant} target={changing.target} latest={latest} onDone={changed} onCancel={() => setChanging(undefined)}/>
            </td></tr>}
            </Fragment>)}
            {!rows.length && <tr><td className="trip-attendance-empty" colSpan={columns.length + Number(Boolean(current?.canEdit))}>
              {awaitingResult ? 'Loading attendance…' : current ? 'No attendance records for this selection.' : 'Attendance is unavailable for this selection.'}
            </td></tr>}
          </tbody>
        </table>
      </div>}
      {!showOther && lastPage > 0 && <div className="trip-attendance-pages" aria-label="Attendance table pages">
        <span>{pageStart + 1}–{Math.min(pageStart + pageSize, rows.length)} of {rows.length.toLocaleString('en-IN')}</span>
        <button type="button" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>Previous</button>
        <button type="button" disabled={activePage === lastPage} onClick={() => setPage(activePage + 1)}>Next</button>
      </div>}
    </section>
  </div>;
}

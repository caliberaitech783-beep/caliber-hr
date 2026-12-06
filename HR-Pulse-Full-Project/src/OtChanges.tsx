import {useEffect, useState, type FormEvent} from 'react';
import {api} from './api';
import type {AttendanceRow} from './misAttendanceModel';
import {SortableHeader, useTableSort} from './sorting/SortableHeader';

/* OT edit per day / per duty (owner, 6 Dec 2026). Site HR raises an OT change of a trip card duty (from its row in the
   trip card table) or of a biometric staff day (the form below), with a reason; the RHR approves or rejects it here.
   An approved change is the OT of that duty; a waiting one shows beside the OT until the RHR decides. */
export type OtChange = {id: string; kind: 'TRIP' | 'STAFF'; dutyId: string; site: string; day: string; shift: string; employeeId: string; name: string;
  designation: string; computedHours: number | null; hours: number; attendance: string; reason: string; status: string; requestedBy: string;
  requestedAt: string; decidedBy: string; decidedAt: string | null; decisionNote: string; mine: boolean};
export type OtList = {actor: string; canRequest: boolean; canApprove: boolean; changes: OtChange[]};

const dmy = (day: string) => day.split('-').reverse().join('-');
const when = (stamp: string | null) => stamp ? new Date(stamp).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** The rows with their approved OT change applied, and a waiting change named. */
export function withOtChanges(rows: AttendanceRow[], changes: OtChange[]): (AttendanceRow & {otPending?: OtChange; otApproved?: OtChange})[] {
  const approved = new Map<string, OtChange>(), waiting = new Map<string, OtChange>();
  for (const change of changes) {
    if (change.kind !== 'TRIP') continue;
    if (change.status === 'PENDING') waiting.set(change.dutyId, change);
    else if (change.status === 'APPROVED') approved.set(change.dutyId, change);
  }
  return rows.map(row => {
    const done = approved.get(row.id), open = waiting.get(row.id);
    if (!done && !open) return row;
    return {...row, ...(done ? {otHours: done.hours, otNote: `Changed by HR · RHR approved (${done.decidedBy})`, otApproved: done} : {}), ...(open ? {otPending: open} : {})};
  });
}

/** The OT change form of one trip card duty. */
export function OtDutyForm({grant, row, onDone, onCancel}: {grant: string; row: AttendanceRow; onDone: (message: string) => void; onCancel: () => void}) {
  const [hours, setHours] = useState(row.otHours === null ? '' : String(row.otHours));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setProblem('');
    try {
      const result = await api<{sentTo: string}>(grant, 'attendance/ot', 'POST', {action: 'request', kind: 'TRIP', dutyId: row.id, site: row.site, day: row.date,
        shift: row.shift, employeeId: row.employeeId, name: row.employeeName, designation: row.designation || '', computedHours: row.otHours, hours: Number(hours), reason});
      onDone(`OT change of ${row.employeeName} (${dmy(row.date)}, ${row.shift}) sent for RHR approval. ${result.sentTo}`);
    } catch (error) { setProblem((error as Error).message); } finally { setBusy(false); }
  }
  return <form className="ot-change-form" onSubmit={submit} aria-label={`Change OT of ${row.employeeName}, ${row.date}, ${row.shift}`}>
    <strong>Change OT · {row.employeeName} · {dmy(row.date)} · {row.shift}</strong>
    <span>Now: {row.otHours === null ? '—' : `${row.otHours} h`}{row.otNote ? ` (${row.otNote})` : ''}</span>
    <label>New OT hours<input type="number" min={0} max={16} step={0.5} required value={hours} onChange={e => setHours(e.target.value)}/></label>
    <label>Reason<input required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why the OT is changed"/></label>
    <div className="ot-change-actions"><button type="submit" className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send to RHR'}</button><button type="button" onClick={onCancel} disabled={busy}>Cancel</button></div>
    {problem && <p role="alert">{problem}</p>}
  </form>;
}

function StaffForm({grant, onDone}: {grant: string; onDone: (message: string) => void}) {
  const [find, setFind] = useState('');
  const [found, setFound] = useState<{employeeId: string; name: string; site: string; designation: string}[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [day, setDay] = useState('');
  const [hours, setHours] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const text = find.trim();
    if (text.length < 2) { setFound([]); return; }
    let live = true;
    const timer = setTimeout(() => { api<{employees: typeof found}>(grant, 'attendance/ot?' + new URLSearchParams({find: text})).then(r => { if (live) setFound(r.employees); }).catch(() => {}); }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [find, grant]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setProblem('');
    try {
      const result = await api<{sentTo: string}>(grant, 'attendance/ot', 'POST', {action: 'request', kind: 'STAFF', employeeId, day, hours: Number(hours), reason});
      onDone(`Staff OT of ${employeeId} on ${dmy(day)} sent for RHR approval. ${result.sentTo}`);
      setHours(''); setReason('');
    } catch (error) { setProblem((error as Error).message); } finally { setBusy(false); }
  }
  return <form className="ot-change-form" onSubmit={submit} aria-label="Staff OT change">
    <strong>Staff OT (biometric) · one day</strong>
    <label>Employee<input list="ot-staff-found" required value={find} placeholder="Name or Employee ID"
      onChange={e => { setFind(e.target.value); const hit = found.find(p => `${p.employeeId} · ${p.name}` === e.target.value); setEmployeeId(hit ? hit.employeeId : e.target.value.trim()); }}/></label>
    <datalist id="ot-staff-found">{found.map(p => <option key={p.employeeId + p.site} value={`${p.employeeId} · ${p.name}`}>{p.site} · {p.designation}</option>)}</datalist>
    <label>Day<input type="date" required max={today()} value={day} onChange={e => setDay(e.target.value)}/></label>
    <label>OT hours<input type="number" min={0} max={16} step={0.5} required value={hours} onChange={e => setHours(e.target.value)}/></label>
    <label>Reason<input required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Work done in the extra hours"/></label>
    <div className="ot-change-actions"><button type="submit" className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send to RHR'}</button></div>
    {problem && <p role="alert">{problem}</p>}
  </form>;
}

const sortValue = (c: OtChange, key: string) => key === 'day' ? c.day : key === 'employee' ? c.name : key === 'site' ? c.site : key === 'kind' ? c.kind :
  key === 'hours' ? c.hours : key === 'status' ? c.status : key === 'by' ? c.requestedBy : c.requestedAt;

/** Overtime tab: the OT changes of the login's sites (RHR approves or rejects), and the staff OT form. */
export default function OtChangesPanel({grant, onChanged}: {grant: string; onChanged?: () => void}) {
  const [list, setList] = useState<OtList>();
  const [all, setAll] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [rejecting, setRejecting] = useState<{id: string; reason: string}>();
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let live = true;
    api<OtList>(grant, 'attendance/ot').then(r => { if (live) { setList(r); setProblem(''); } }).catch(error => { if (live) setProblem((error as Error).message); });
    return () => { live = false; };
  }, [grant, refresh]);
  const shown = (list?.changes || []).filter(c => all || c.status === 'PENDING');
  const {sorted, sort, onSort} = useTableSort(shown, sortValue);
  function done(text: string) { setMessage(text); setRefresh(n => n + 1); onChanged?.(); }
  async function decide(id: string, action: 'approve' | 'reject' | 'cancel', reason = '') {
    setBusy(id); setProblem(''); setMessage('');
    try {
      await api(grant, 'attendance/ot', 'POST', {action, id, reason});
      setRejecting(undefined);
      done(action === 'approve' ? 'OT change approved.' : action === 'reject' ? 'OT change rejected.' : 'OT change withdrawn.');
    } catch (error) { setProblem((error as Error).message); } finally { setBusy(''); }
  }
  const waiting = (list?.changes || []).filter(c => c.status === 'PENDING').length;
  return <section className="data-card ot-changes" aria-labelledby="ot-changes-heading">
    <h2 id="ot-changes-heading">OT changes {waiting > 0 && <small>{waiting} waiting for RHR</small>}</h2>
    <p className="help-text">Site HR changes the OT of a trip card duty with <b>Change OT</b> in the table below, or of a staff day with this form. The RHR approves or rejects it here; an approved change is the OT of that duty or day.</p>
    {list?.canRequest && <StaffForm grant={grant} onDone={done}/>}
    {message && <p role="status" className="trip-attendance-saved">{message}</p>}
    {problem && <p role="alert" className="trip-attendance-feedback">{problem}</p>}
    <label className="trip-attendance-checkbox"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/> Show decided changes too</label>
    <div className="trip-attendance-table" role="region" aria-label="OT changes" tabIndex={0}>
      <table>
        <thead><tr>{([['Day', 'day'], ['Employee', 'employee'], ['Site', 'site'], ['Type', 'kind'], ['OT', 'hours'], ['Status', 'status'], ['Raised by', 'by']] as const)
          .map(([label, key]) => <SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}<th scope="col">Action</th></tr></thead>
        <tbody>
          {sorted.map(c => <tr key={c.id}>
            <td>{dmy(c.day)}{c.shift && <small>Shift {c.shift}</small>}</td>
            <td><strong>{c.name}</strong><small>{[c.employeeId, c.designation].filter(Boolean).join(' · ')}</small></td>
            <td>{c.site}</td>
            <td>{c.kind === 'TRIP' ? 'Trip card duty' : 'Staff (biometric)'}<small>{c.attendance}</small></td>
            <td>{c.computedHours === null ? '—' : `${c.computedHours} h`} → <strong>{c.hours} h</strong><small>{c.reason}</small></td>
            <td>{c.status}{c.decidedBy && <small>{c.decidedBy} · {when(c.decidedAt)}{c.decisionNote ? ` · ${c.decisionNote}` : ''}</small>}</td>
            <td>{c.requestedBy}<small>{when(c.requestedAt)}</small></td>
            <td>{c.status === 'PENDING' && <>
              {list?.canApprove && !c.mine && <>
                <button type="button" className="trip-attendance-edit" disabled={busy === c.id} onClick={() => void decide(c.id, 'approve')}>Approve</button>
                <button type="button" className="trip-attendance-edit" disabled={busy === c.id} onClick={() => setRejecting(rejecting?.id === c.id ? undefined : {id: c.id, reason: ''})}>Reject</button>
                {rejecting?.id === c.id && <span className="ot-reject">
                  <input aria-label="Reject reason" placeholder="Why rejected" minLength={5} maxLength={500} value={rejecting.reason} onChange={e => setRejecting({id: c.id, reason: e.target.value})}/>
                  <button type="button" disabled={busy === c.id || rejecting.reason.trim().length < 5} onClick={() => void decide(c.id, 'reject', rejecting.reason)}>Confirm reject</button>
                </span>}
              </>}
              {c.mine && <button type="button" className="trip-attendance-edit" disabled={busy === c.id} onClick={() => void decide(c.id, 'cancel')}>Withdraw</button>}
              {!list?.canApprove && !c.mine && <small>Waiting for RHR</small>}
            </>}</td>
          </tr>)}
          {!sorted.length && <tr><td colSpan={8} className="trip-attendance-empty">{list ? (all ? 'No OT changes yet.' : 'No OT change is waiting.') : 'Loading OT changes…'}</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

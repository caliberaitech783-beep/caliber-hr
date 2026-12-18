import {useCallback, useEffect, useState} from 'react';
import {KeyRound, RefreshCw, Send} from 'lucide-react';
import {api} from './api';
import './rectification.css';

/* Count ticked at own site (owner, 17 Dec 2026, on Trip card and logbook › At another site: "i need the bulk option
   selection here....and the same multiple option for approval"). The ticked duties become Working at another site entries,
   one per person and run of days, grouped by the person's own site: each own site gets ONE OTP of its PM for its whole list
   (POST attendance/dat/deputation/bulk/otp, server/dat-deputation.mjs). Each line is checked as one entry is; one that
   cannot be saved is named and left out, the rest are saved by the one OTP. */

export type BulkLine = {code: string; name: string; workSite: string; machineId: string; from: string; to: string; days: number; problem?: string};
export type BulkGroup = {site: string; lines: BulkLine[]};
type Refused = {code: string; name?: string; workSite?: string; from?: string; to?: string; reason: string};
type Asked = {id: string; expires?: string; sentTo: string[]; lines: Omit<BulkLine, 'days'>[]; refused: Refused[]};
type Pending = {id: string; kind: string; lines?: Omit<BulkLine, 'days'>[]; sentTo?: string[]; requestedBy: string; expires: string; reason?: string};
type View = {site: string; approval: {canRequest: boolean; officeHr: string[]; pms?: {username: string; connected: boolean}[]; pending: Pending[]}};
type Result = {saved: {code: string; name: string; workSite: string; from: string; to: string}[]; refused: Refused[]};

const dmy = (d: string) => d ? d.split('-').reverse().join('-') : '—';
const time = (at: string) => new Date(at).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true}).toUpperCase();
const sameNumber = (a: string, b: string) => a.replace(/^\D+/, '').replace(/^0+/, '') === b.replace(/^\D+/, '').replace(/^0+/, '');
const dates = (l: {from?: string; to?: string}) => l.from === l.to ? dmy(l.from || '') : `${dmy(l.from || '')} to ${dmy(l.to || '')}`;

function SiteList({grant, group, onSaved}: {grant: string; group: BulkGroup; onSaved: () => void}) {
  const {site} = group;
  const works = [...new Set(group.lines.map(l => l.workSite).filter(Boolean))];
  const [view, setView] = useState<View | null>(null), [busy, setBusy] = useState(''), [problem, setProblem] = useState('');
  const [machine, setMachine] = useState<Record<number, string>>(() => Object.fromEntries(group.lines.map((l, i) => [i, l.machineId])));
  const [reason, setReason] = useState(`Trip card duty at ${works.length === 1 ? works[0] : 'another site'}`);
  const [asked, setAsked] = useState<Asked | null>(null), [otp, setOtp] = useState(''), [result, setResult] = useState<Result | null>(null);

  const load = useCallback(async () => {
    setBusy('load'); setProblem('');
    try { setView(await api<View>(grant, 'attendance/dat/deputation?' + new URLSearchParams({site}))); }
    catch (e) { setProblem((e as Error).message); } finally { setBusy(''); }
  }, [grant, site]);
  useEffect(() => { void load(); }, [load]);
  // A list already waiting for its OTP (the panel was closed and opened again) shows its OTP box.
  const waiting = asked || (view?.approval.pending || []).filter(p => p.kind === 'bulk' && (p.lines || []).some(l => group.lines.some(g => sameNumber(g.code, l.code))))
    .map(p => ({id: p.id, expires: p.expires, sentTo: p.sentTo || [], lines: p.lines || [], refused: []}))[0] || null;

  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); setProblem(''); try { await fn(); } catch (e) { setProblem((e as Error).message); } finally { setBusy(''); } };
  const send = group.lines.map((l, i) => ({...l, machineId: (machine[i] || '').trim()})).filter(l => !l.problem);
  const request = () => run('request', async () => {
    setResult(null);
    const out = await api<Asked>(grant, 'attendance/dat/deputation/bulk/otp', 'POST',
      {site, reason, lines: send.map(l => ({employeeId: l.code, name: l.name, workSite: l.workSite, machineId: l.machineId, from: l.from, to: l.to}))}, 90_000);
    setAsked(out); setOtp('');
    if (!out.id) setProblem('No line of this list can be saved: see the reasons below. No OTP was sent.');
  });
  const verify = (id: string) => run('verify', async () => {
    if (!/^\d{6}$/.test(otp.trim())) throw new Error(`Enter the 6-digit OTP the PM of ${site} told you.`);
    try {
      const out = await api<Result>(grant, 'attendance/dat/deputation/verify', 'POST', {site, id, otp: otp.trim()}, 90_000);
      setResult(out); setAsked(null); setOtp(''); await load(); onSaved();
    } catch (e) { setOtp(''); throw e; }
  });
  const cancel = (id: string) => run('cancel', async () => {
    await api(grant, 'attendance/dat/deputation/cancel', 'POST', {site, id}); setAsked(null); setOtp(''); await load();
  });

  const pms = view?.approval.pms || [], refused = [...(asked?.refused || []), ...group.lines.filter(l => l.problem).map(l => ({...l, reason: l.problem || ''}))];
  return <div className="rect-otp" role="group" aria-label={`Count at ${site}`}>
    <h3>{site} · {group.lines.length} {group.lines.length === 1 ? 'entry' : 'entries'}</h3>
    {problem && <p className="error" role="alert">{problem}</p>}
    {!result && <div className="attendance-table dep-bulk"><table aria-label={`Entries for ${site}`}><thead><tr><th>Employee</th><th>Working at · dates</th><th>Machine ID there</th></tr></thead>
      <tbody>{group.lines.map((l, i) => <tr key={`${l.code}-${l.from}-${l.workSite}`}>
        <td><strong>{l.name}</strong> <small>{l.code}</small></td>
        <td>{l.workSite || '—'}<small>{dates(l)} · {l.days} {l.days === 1 ? 'day' : 'days'} ticked</small></td>
        <td>{waiting ? l.machineId || 'None (trip cards only)' : <input aria-label={`Machine ID of ${l.code} at ${l.workSite}`} value={machine[i] || ''} placeholder="Blank: trip cards only"
          disabled={Boolean(l.problem)} onChange={e => setMachine(m => ({...m, [i]: e.target.value}))}/>}</td></tr>)}</tbody></table></div>}
    {refused.length > 0 && <div className="roster-warn" role="status" aria-label={`Left out at ${site}`}><b>Left out ({refused.length}):</b>
      <ul>{refused.map((r, i) => <li key={i}>{r.code} {r.name} {r.from ? `(${dates(r)})` : ''}: {r.reason}</li>)}</ul></div>}
    {result && <div className="roster-saved" role="status" aria-label={`Saved at ${site}`}>
      Saved {result.saved.length} {result.saved.length === 1 ? 'entry' : 'entries'} by the PM's OTP: {result.saved.map(s => `${s.code} ${s.name} at ${s.workSite}, ${dates(s)}`).join('; ') || 'none'}.
      {result.saved.length > 0 && ` Their trip card duties there count at ${site} (Pulse-II takes it within a minute).`}
      {result.refused.length > 0 && <><br/>Not saved: {result.refused.map(r => `${r.code} ${r.name}: ${r.reason}`).join('; ')}</>}</div>}
    {view && !view.approval.canRequest && <p className="roster-warn rect-otp-note" role="status">Only the Office HR of {site}{view.approval.officeHr.length ? ` (${view.approval.officeHr.join(', ')})` : ''} or an HR administrator can ask for this OTP.</p>}
    {view?.approval.canRequest && !result && !waiting && <>
      <label className="rect-otp-remark">Reason (for every entry)<input value={reason} maxLength={200} onChange={e => setReason(e.target.value)}/></label>
      <div className="rect-otp-send">
        <span>One OTP goes to the PM of {site}: {pms.length ? pms.map(p => `${p.username}${p.connected ? '' : ' (not on CMLLHRBOT)'}`).join(', ') : <b>not set. Set the Project Manager in Approval Master › Hierarchy</b>}</span>
        <button type="button" className="rect-lock" disabled={Boolean(busy) || !send.length || !pms.some(p => p.connected)} onClick={() => void request()}>
          {busy === 'request' ? <RefreshCw className="spin"/> : <Send/>}{busy === 'request' ? 'Sending…' : `Request one OTP for ${send.length}`}</button>
      </div></>}
    {waiting?.id && view?.approval.canRequest && <div className="rect-otp-enter" role="group" aria-label={`Enter the PM's OTP for ${site}`}>
      <p><KeyRound/>{waiting.lines.length} {waiting.lines.length === 1 ? 'entry' : 'entries'} sent on CMLLHRBOT to {waiting.sentTo.join(', ')} (PM){waiting.expires ? `, valid till ${time(waiting.expires)}` : ''}. One OTP saves the whole list.</p>
      <input aria-label={`PM's OTP for ${site}`} name={`depute-bulk-otp-${waiting.id}`} autoComplete="off" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}/>
      <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={() => void verify(waiting.id)}>{busy === 'verify' ? 'Checking…' : 'Verify and save all'}</button>
      <button type="button" disabled={Boolean(busy)} onClick={() => void cancel(waiting.id)}>{busy === 'cancel' ? 'Cancelling…' : 'Cancel this request'}</button>
    </div>}
    {!view && busy === 'load' && <p className="roster-hint">Loading…</p>}
  </div>;
}

export default function DeputationBulk({grant, groups, onSaved}: {grant: string; groups: BulkGroup[]; onSaved: () => void}) {
  return <section className="data-card manual-biometric rectification" aria-label="Count ticked at own site">
    <p className="roster-hint">Each person's ticked days in a row become one Working at another site entry. Each own site's PM gets one OTP on CMLLHRBOT for that site's whole list.
      A line that cannot be saved is named and left out; the rest are saved by the one OTP.</p>
    {groups.map(g => <SiteList key={g.site} grant={grant} group={g} onSaved={onSaved}/>)}
  </section>;
}

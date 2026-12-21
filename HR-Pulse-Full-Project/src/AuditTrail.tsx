/* Reports › Audit Trail (owner, 15 Dec 2026, "Yes, build it" after docs/Audit-Trail-Preview.html): every delete, edit,
 * cancellation and approval, with the login, the date and time (India time) and the system it came from; the changes
 * field by field. Only the Directors and a login of every site at Admin level see it; the server checks again.
 * Nothing here changes or removes a line: audit lines are kept for ever (server/audit-trail.mjs). The side panel is a
 * <div>, never an <aside> (the app paints every aside purple). */
import {useEffect,useMemo,useRef,useState} from 'react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import type {SpColumn} from './smartPrint/smartPrintModel';
import './audit-trail.css';

type Client={rid?:string;actor?:string;name?:string;role?:string;sites?:string;adminLevel?:string;ip?:string;ua?:string;browser?:string;os?:string;device?:string;screen?:string;via?:string;path?:string};
type FieldChange={field:string;path:string;before:unknown;after:unknown};
type Change={id:string;table:string;module:string;rowKey:string;op:string;changes:FieldChange[];before:Record<string,unknown>|null;at:string};
export type AuditLine={id:string;at:string;when:string;actor:string;action:string;cls:Cls;kind:string;module:string;recordId:string|null;
  detail:Record<string,unknown>|null;client:Client|null;sealed:boolean;sealNo:number|null;flags:string[];changeCount:number;changes:Change[];
  sameRequest?:{id:string;action:string;module:string;recordId:string|null;when:string}[];full?:boolean;canShowFull?:boolean};
type Cls='Delete'|'Edit'|'Cancel'|'Approve'|'Other';
type ListAnswer={lines:AuditLine[];total:number;offset:number;pageSize:number;tabs:Record<Cls,number>;today:Record<string,number>;from:string;to:string;
  users:{actor:string;name:string;count:number}[];modules:{kind:string;name:string;count:number}[]};
type UserRow={actor:string;name:string;role:string;sites:string;actions:number;deleted:number;edited:number;cancelled:number;approved:number;last:string;devices:string[]};
type Rules={mass:boolean;approved:boolean;bank:boolean;hours:boolean;device:boolean;daily:boolean};
type Settings={rules:Rules;updatedBy:string;updatedAt:string;sealed:number;unsealed:number;lastCheck:{ok:boolean;checked:number;reason?:string;by?:string;at?:string;complete?:boolean}|null;directors:string[]};

const TABS=[['all','All activity'],['Delete','Deletions'],['Edit','Edits'],['Cancel','Cancellations'],['Approve','Approvals'],['users','By user'],['record','Record history'],['alerts','Telegram alerts']] as const;
type Tab=typeof TABS[number][0];
const CLS_WORD:Record<Cls,string>={Delete:'Deleted',Edit:'Edited',Cancel:'Cancelled',Approve:'Approved / decided',Other:'Other'};
const istToday=()=>new Date(Date.now()+5.5*3600_000).toISOString().slice(0,10);
const daysBefore=(day:string,n:number)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);};
export const valueText=(v:unknown):string=>v===null||v===undefined||v===''?'—':typeof v==='object'?JSON.stringify(v):String(v);
/* One line of words for what a line changed. */
export function changeSummary(line:AuditLine):string{
  const fields=line.changes.flatMap(c=>c.op==='DELETE'?[`whole ${c.module} line removed`]:c.changes.map(f=>`${f.field}: ${valueText(f.before)} → ${valueText(f.after)}`));
  const more=line.changeCount>line.changes.length?` (+${line.changeCount-line.changes.length} more records)`:'';
  if(fields.length)return fields.slice(0,3).join('; ')+(fields.length>3?'; …':'')+more;
  const d=line.detail||{};
  const reason=d.reason||d.cancelReason||d.note;
  return [reason?`Reason: ${valueText(reason)}`:'',d.count!==undefined?`${valueText(d.count)} records`:'',d.file?`File: ${valueText(d.file)}`:''].filter(Boolean).join(' · ')||'—';
}
const whereText=(c:Client|null)=>c?[c.browser,c.os,c.ip].filter(Boolean).join(' · ')||c.via||'—':'Not recorded (before 15 Dec 2026)';
const COLUMNS:SpColumn[]=[{key:'when',label:'Date and time (IST)'},{key:'user',label:'User'},{key:'name',label:'Name'},{key:'role',label:'Role'},{key:'action',label:'Action'},
  {key:'type',label:'Type'},{key:'module',label:'Module'},{key:'record',label:'Record'},{key:'changed',label:'What changed'},{key:'ip',label:'IP address'},
  {key:'browser',label:'Browser'},{key:'os',label:'System'},{key:'device',label:'Device'},{key:'via',label:'From'},{key:'flags',label:'Flags'}];
export const printRow=(l:AuditLine):Record<string,string>=>({when:l.when,user:l.actor,name:l.client?.name||'',role:l.client?.role||'',action:l.action,type:CLS_WORD[l.cls],
  module:l.module,record:l.recordId||'',changed:changeSummary(l),ip:l.client?.ip||'',browser:l.client?.browser||'',os:l.client?.os||'',device:l.client?.device||'',via:l.client?.via||'',flags:l.flags.join(', ')});

export default function AuditTrail({grant}:{grant:string}){
  const today=istToday();
  const[tab,setTab]=useState<Tab>('all'),[from,setFrom]=useState(daysBefore(today,6)),[to,setTo]=useState(today),[q,setQ]=useState(''),[typed,setTyped]=useState('');
  const[user,setUser]=useState(''),[module,setModule]=useState(''),[flagged,setFlagged]=useState(false);
  const[data,setData]=useState<ListAnswer|null>(null),[lines,setLines]=useState<AuditLine[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const[open,setOpen]=useState<AuditLine|null>(null),[panelBusy,setPanelBusy]=useState(false);
  const[users,setUsers]=useState<UserRow[]|null>(null),[record,setRecord]=useState(''),[history,setHistory]=useState<AuditLine[]|null>(null);
  const[settings,setSettings]=useState<Settings|null>(null),[saving,setSaving]=useState(false),[note,setNote]=useState('');
  const asked=useRef(0);
  const cls=['Delete','Edit','Cancel','Approve'].includes(tab)?tab:'';
  const query=(extra:Record<string,string>={})=>new URLSearchParams({from,to,...(q?{q}:{}),...(user?{user}:{}),...(module?{module}:{}),...(cls?{cls}:{}),...(flagged?{flag:'1'}:{}),...extra}).toString();
  useEffect(()=>{const t=setTimeout(()=>setQ(typed.trim()),400);return()=>clearTimeout(t);},[typed]);
  async function load(more=false){
    const n=++asked.current;setBusy(true);setError('');
    try{
      const answer=await api<ListAnswer>(grant,'audit-trail?'+query({view:'list',offset:String(more?lines.length:0)}));
      if(n!==asked.current)return;
      setData(answer);setLines(more?[...lines,...answer.lines]:answer.lines);
    }catch(e){if(n===asked.current)setError((e as Error).message);}finally{if(n===asked.current)setBusy(false);}
  }
  useEffect(()=>{if(tab==='all'||cls)void load();},[tab,from,to,q,user,module,flagged]);
  useEffect(()=>{if(tab==='users'){setUsers(null);api<{users:UserRow[]}>(grant,'audit-trail?'+query({view:'users'})).then(r=>setUsers(r.users),e=>setError((e as Error).message));}},[tab,from,to,q,user,module]);
  useEffect(()=>{if(tab==='alerts')api<Settings>(grant,'audit-trail?view=settings').then(setSettings,e=>setError((e as Error).message));},[tab]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(null);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
  async function openLine(line:AuditLine,full=false){
    setOpen(line);setPanelBusy(true);
    try{setOpen(await api<AuditLine>(grant,`audit-trail?view=line&id=${line.id}${full?'&full=1':''}`));}catch(e){setError((e as Error).message);}finally{setPanelBusy(false);}
  }
  async function findRecord(){
    if(record.trim().length<3){setHistory([]);return;}
    setBusy(true);setError('');
    try{setHistory((await api<{lines:AuditLine[]}>(grant,'audit-trail?view=record&q='+encodeURIComponent(record.trim()))).lines);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function saveRules(rules:Rules){
    setSaving(true);setNote('');
    try{setSettings(await api<Settings>(grant,'audit-trail','POST',{action:'settings',rules}));setNote('Saved. The change is in the Audit Trail too.');}catch(e){setError((e as Error).message);}finally{setSaving(false);}
  }
  async function checkSeals(){
    setSaving(true);setNote('');
    try{const r=await api<{ok:boolean;checked:number;reason?:string;complete?:boolean}>(grant,'audit-trail','POST',{action:'check-seals'},60000);
      setNote(r.ok?`All ${r.checked.toLocaleString('en-IN')} sealed lines are as they were written.${r.complete===false?' (The rest is checked next time.)':''}`:`Seal broken: ${r.reason}`);
      setSettings(await api<Settings>(grant,'audit-trail?view=settings'));
    }catch(e){setError((e as Error).message);}finally{setSaving(false);}
  }
  const readAll=async()=>{const all=await api<{lines:AuditLine[]}>(grant,'audit-trail?'+query({view:'list',export:'1'}),'GET',undefined,90000);return {columns:COLUMNS,rows:all.lines.map(printRow)};};
  const t=data?.today;
  const title=tab==='all'?'Audit Trail':`Audit Trail · ${TABS.find(x=>x[0]===tab)?.[1]}`;
  const shown=tab==='record'?history||[]:lines;
  const listTab=tab==='all'||!!cls;

  return <section className="at-page">
    <div className="at-hero">
      <div><h2>Audit Trail</h2><p>Every delete, edit, cancellation and approval, with who did it, when (India time) and from which system. Lines are never changed or removed.</p></div>
      <div className="at-figures">
        {([['all','Changes today'],['Delete','Deleted'],['Edit','Edited'],['Cancel','Cancelled'],['flagged','Flagged']] as const).map(([k,label])=>
          <button key={k} className={'at-figure'+(k==='flagged'?' at-figure-flag':'')} onClick={()=>{setFrom(today);setTo(today);setFlagged(k==='flagged');setTab(k==='all'||k==='flagged'?'all':k);}}>
            <strong>{t?(t[k]||0).toLocaleString('en-IN'):'…'}</strong><span>{label}</span></button>)}
      </div>
    </div>
    <div className="at-tabs" role="tablist">
      {TABS.map(([k,label])=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'at-tab at-on':'at-tab'} onClick={()=>{setTab(k);setOpen(null);}}>
        {label}{data&&k!=='all'&&k in (data.tabs||{})?<em>{data.tabs[k as Cls]}</em>:null}</button>)}
    </div>
    {(listTab||tab==='users')&&<div className="at-filters">
      <label>From<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value||from)}/></label>
      <label>To<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value||to)}/></label>
      <label className="at-grow">Search<input data-smart-search type="search" placeholder="Employee ID, name, action, IP, reason…" value={typed} onChange={e=>setTyped(e.target.value)}/></label>
      <label>User<select value={user} onChange={e=>setUser(e.target.value)}><option value="">Everyone</option>{data?.users.map(u=><option key={u.actor} value={u.actor}>{u.name?`${u.name} (${u.actor})`:u.actor} · {u.count}</option>)}</select></label>
      <label>Module<select value={module} onChange={e=>setModule(e.target.value)}><option value="">All modules</option>{data?.modules.map(m=><option key={m.kind} value={m.kind}>{m.name} · {m.count}</option>)}</select></label>
      {listTab&&<label className="at-check"><input type="checkbox" checked={flagged} onChange={e=>setFlagged(e.target.checked)}/>Flagged only</label>}
    </div>}
    {error&&<p className="at-error" role="alert">{error}</p>}

    {listTab&&<>
      <SmartPrintToolbar title={title} subtitle={`${from} to ${to}${q?` · Search “${q}”`:''}${user?` · ${user}`:''}${flagged?' · Flagged only':''}`} list={`audit-trail-${tab}`}
        columns={COLUMNS} read={readAll} count={{shown:lines.length,total:data?.total||0}} note="Up to 20,000 lines are printed or downloaded."/>
      <AuditTable lines={shown} onOpen={line=>void openLine(line)} busy={busy}/>
      {data&&lines.length<data.total&&<button className="at-more" disabled={busy} onClick={()=>void load(true)}>Show {Math.min(data.pageSize,data.total-lines.length)} more of {(data.total-lines.length).toLocaleString('en-IN')}</button>}
    </>}

    {tab==='users'&&<div className="at-scroll"><table className="at-table"><thead><tr><th>User</th><th>Role</th><th>Sites</th><th>Actions</th><th>Deleted</th><th>Edited</th><th>Cancelled</th><th>Approved</th><th>Last action (IST)</th><th>Systems used</th><th/></tr></thead>
      <tbody>{users===null?<tr><td colSpan={11}>Reading…</td></tr>:users.length===0?<tr><td colSpan={11}>Nobody did anything in these dates.</td></tr>:users.map(u=><tr key={u.actor}>
        <td><strong>{u.name||u.actor}</strong><small>{u.actor}</small></td><td>{u.role||'—'}</td><td>{u.sites||'—'}</td><td>{u.actions}</td>
        <td className={u.deleted?'at-num at-red':'at-num'}>{u.deleted}</td><td className="at-num">{u.edited}</td><td className={u.cancelled?'at-num at-amber':'at-num'}>{u.cancelled}</td><td className="at-num">{u.approved}</td>
        <td>{u.last}</td><td>{u.devices.length?u.devices.map(d=><small key={d}>{d}</small>):'—'}</td>
        <td><button className="at-link" onClick={()=>{setUser(u.actor);setTab('all');}}>See lines</button></td></tr>)}</tbody></table></div>}

    {tab==='record'&&<>
      <form className="at-filters" onSubmit={e=>{e.preventDefault();void findRecord();}}>
        <label className="at-grow">Employee ID, record number or code<input value={record} placeholder="CMLL6667, LR/26-27/0012, a record id…" onChange={e=>setRecord(e.target.value)}/></label>
        <button className="at-primary" disabled={busy||record.trim().length<3}>Show its history</button>
      </form>
      {history&&<p className="at-note">{history.length?`${history.length} lines, oldest first: everything done to it, then lines naming it in the last 180 days.`:'Nothing was found for it.'}</p>}
      {history&&history.length>0&&<AuditTable own lines={history} onOpen={line=>void openLine(line)} busy={busy}/>}
    </>}

    {tab==='alerts'&&<div className="at-alerts">
      {!settings?<p>Reading…</p>:<>
        <p className="at-note">Sent on CMLLHRBOT to the Directors ({settings.directors.join(', ')}), never to the person who did the action. Each alert once.{settings.updatedBy?` Last changed by ${settings.updatedBy} on ${settings.updatedAt}.`:''}</p>
        {([['mass','Mass delete or cancel','More than 10 records deleted or cancelled at once.'],['approved','Approved data cancelled, deleted or unlocked','An approved leave, OD, loan or locked attendance taken back.'],
          ['bank','Bank details changed','An account number, IFSC or bank name edited.'],['daily','Daily summary at 21:00','The day’s deletes, edits, cancellations and who made most.'],
          ['hours','Change after office hours','A delete, edit or cancellation before 8:00 or after 20:00 India time.'],['device','Change from a new device','A login working from an IP and browser not seen in 90 days.']] as const).map(([k,label,help])=>
          <label key={k} className="at-switch"><input type="checkbox" role="switch" checked={settings.rules[k]} disabled={saving} onChange={e=>void saveRules({...settings.rules,[k]:e.target.checked})}/><span><strong>{label}</strong><small>{help}</small></span></label>)}
        <div className="at-seal"><div><strong>Seals</strong><small>{settings.sealed.toLocaleString('en-IN')} lines sealed, {settings.unsealed.toLocaleString('en-IN')} waiting (sealed within a minute). A line changed in the database breaks its seal.</small>
          {settings.lastCheck&&<small>Last check: {settings.lastCheck.ok?'all as written':'broken'} · {settings.lastCheck.checked.toLocaleString('en-IN')} lines{settings.lastCheck.by?` · by ${settings.lastCheck.by}, ${settings.lastCheck.at}`:''}</small>}</div>
          <button className="at-primary" disabled={saving} onClick={()=>void checkSeals()}>Check seals</button></div>
        {note&&<p className="at-note" role="status">{note}</p>}
      </>}
    </div>}

    {open&&<div className="at-backdrop" onClick={()=>setOpen(null)}/>}
    {open&&<LinePanel line={open} busy={panelBusy} onClose={()=>setOpen(null)} onFull={()=>void openLine(open,true)} onOpen={id=>void openLine({...open,id})}/>}
  </section>;
}

function AuditTable({lines,onOpen,busy,own}:{own?:boolean;lines:AuditLine[];onOpen:(line:AuditLine)=>void;busy:boolean}){
  return <div className="at-scroll"><table className="at-table" data-smart-print={own?undefined:'manual'}><thead><tr><th>Date and time (IST)</th><th>User</th><th>Action</th><th>Module</th><th>What changed</th><th>From where</th><th>Flags</th></tr></thead>
    <tbody>{lines.length===0?<tr><td colSpan={7}>{busy?'Reading…':'No line in these dates and filters.'}</td></tr>:lines.map(l=><tr key={l.id} className="at-row" tabIndex={0} onClick={()=>onOpen(l)} onKeyDown={e=>{if(e.key==='Enter')onOpen(l);}}>
      <td className="at-when">{l.when}</td>
      <td><strong>{l.client?.name||l.actor}</strong><small>{l.actor}{l.client?.role?` · ${l.client.role}`:''}</small></td>
      <td><span className={'at-cls at-'+l.cls.toLowerCase()}>{CLS_WORD[l.cls]}</span><small>{l.action}</small></td>
      <td>{l.module}{l.recordId&&<small className="at-mono">{l.recordId.slice(0,8)}…</small>}</td>
      <td className="at-changed">{changeSummary(l)}</td>
      <td>{whereText(l.client)}<small>{l.client?.via||''}</small></td>
      <td>{l.flags.map(f=><span key={f} className="at-flag">{f}</span>)}{l.sealed?<span className="at-sealed" title="Sealed">🔒</span>:null}</td>
    </tr>)}</tbody></table></div>;
}

function LinePanel({line,busy,onClose,onFull,onOpen}:{line:AuditLine;busy:boolean;onClose:()=>void;onFull:()=>void;onOpen:(id:string)=>void}){
  const c=line.client;
  const detail=useMemo(()=>Object.entries(line.detail||{}).filter(([,v])=>v!==null&&v!==''),[line.detail]);
  return <div className="at-drawer" role="dialog" aria-label={`Audit line ${line.id}`}>
    <div className="at-drawer-head"><div><span className={'at-cls at-'+line.cls.toLowerCase()}>{CLS_WORD[line.cls]}</span><h3>{line.action} · {line.module}</h3><small>Line {line.id} · {line.when} IST</small></div>
      <button className="at-close" aria-label="Close" onClick={onClose}>×</button></div>
    {busy&&<p className="at-note">Reading the full line…</p>}
    {line.flags.length>0&&<div className="at-flags">{line.flags.map(f=><span key={f} className="at-flag">{f}</span>)}</div>}
    <dl className="at-facts">
      <dt>Who</dt><dd><strong>{c?.name||line.actor}</strong> ({line.actor}){c?.role?` · ${c.role}`:''}{c?.sites?<small>Sites: {c.sites}</small>:null}{c?.adminLevel?<small>Admin level: {c.adminLevel}</small>:null}</dd>
      <dt>When</dt><dd>{line.when} (India time)</dd>
      <dt>From where</dt><dd>{c?<>{[c.device,c.os,c.browser].filter(Boolean).join(' · ')||'—'}<small>IP address: {c.ip||'—'}{c.screen?` · Screen ${c.screen}`:''}</small><small>{c.via}{c.path?` · ${c.path}`:''}</small>{c.ua&&<small className="at-mono">{c.ua}</small>}</>:'Not recorded: the line is from before 15 Dec 2026.'}</dd>
      <dt>Record</dt><dd className="at-mono">{line.recordId||'—'}</dd>
    </dl>
    {line.changes.length>0&&<><h4>Changes</h4>{line.changes.map(ch=><div key={ch.id} className="at-change">
      <p><strong>{ch.module}</strong> · {ch.op==='DELETE'?'removed':'edited'} <span className="at-mono">{ch.rowKey}</span></p>
      {ch.op!=='DELETE'&&<table className="at-diff" data-smart-print="off"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>{ch.changes.map(f=><tr key={f.path}><td>{f.field}</td><td className="at-before">{valueText(f.before)}</td><td className="at-after">{valueText(f.after)}</td></tr>)}</tbody></table>}
      {ch.before&&<details open={line.changes.length===1}><summary>The record as it was before it was removed</summary><dl className="at-kv">{Object.entries(ch.before).flatMap(([k,v])=>v&&typeof v==='object'&&!Array.isArray(v)?Object.entries(v as Record<string,unknown>).map(([k2,v2])=>[`${k} › ${k2}`,v2] as const):[[k,v] as const]).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{valueText(v)}</dd></div>)}</dl></details>}
    </div>)}</>}
    {line.changeCount>line.changes.length&&<p className="at-note">{line.changeCount-line.changes.length} more records changed in the same request are not shown here.</p>}
    {detail.length>0&&<><h4>What HR Pulse wrote</h4><dl className="at-kv">{detail.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{valueText(v)}</dd></div>)}</dl></>}
    {line.sameRequest&&line.sameRequest.length>0&&<><h4>Done in the same request</h4><ul className="at-same">{line.sameRequest.map(s=><li key={s.id}><button className="at-link" onClick={()=>onOpen(s.id)}>{s.action} · {s.module}</button> <small>{s.when}</small></li>)}</ul></>}
    <p className="at-sealnote">{line.sealed?`🔒 Sealed (no. ${line.sealNo}). This line cannot be changed or removed; a change made in the database would break the seal.`:'Being sealed (within a minute). This line cannot be changed or removed.'}</p>
    {line.canShowFull&&!line.full&&<button className="at-link" onClick={onFull}>Show full Aadhaar, account and PAN numbers (Directors only)</button>}
  </div>;
}

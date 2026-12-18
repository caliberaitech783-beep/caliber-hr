import {useEffect,useState} from 'react';
import {Clock3,Copy,Pencil,Plus,RefreshCw,X} from 'lucide-react';
import {api,type Lookup,type Module,type RecordRow} from './api';
import './shift-master.css';
import './shift-master-page.css';
import './side-panels.css';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {siteIdChoices} from './offeredSites';

export function blueprintShifts(site?:Pick<Lookup,'code'|'name'>){
 if(!site)return [];
 const key=`${site.code} ${site.name}`.toLowerCase();
 const office=/cmll-co|cmll-ho|nagpur co|chandrapur ho|corporate office|head office/.test(key);
 const majri=/majri/.test(key);
 const mine=/jayant|dudh?ichua|dude|dudw|sasti|gauri|dhoptala|lalpeth/.test(key);
 if(!office&&!majri&&!mine)return [];
 const times=office?[['10:00','19:00']]:majri?[['04:00','12:00'],['12:00','20:00'],['20:00','04:00']]:[['05:00','13:00'],['13:00','21:00'],['21:00','05:00']];
 return times.map(([startTime,endTime],i)=>({shiftCode:office?'GENERAL':['A','B','C'][i],name:office?'General':'Shift '+['A','B','C'][i],startTime,endTime,graceMinutes:30,nightShift:endTime<startTime?'Yes':'No'}));
}

/* Owner, 12 Dec 2026 ("rebuild this tab", then "build it as shown in the preview", docs/Shift-Master-Preview.html):
   the table takes the full width, the form opens in a side panel (Add and Edit), the blueprint timings are a
   suggestion with "Use these timings" instead of rows in the table, a 24-hour line shows the hours no shift covers,
   and All sites lists every site with the sites without a shift first. The saved fields, the permissions and
   Remove (history kept) are as before. */
type Span={startTime:unknown;endTime:unknown};
const minute=(value:unknown)=>{const m=/^(\d{1,2}):(\d{2})/.exec(String(value??''));return m?Number(m[1])*60+Number(m[2]):NaN;};
/** Minutes from start to end; an end before the start is the next day. 0 when a time is missing or both are equal. */
export function shiftMinutes(s:Span){const a=minute(s.startTime),b=minute(s.endTime);return Number.isNaN(a)||Number.isNaN(b)?0:(b-a+1440)%1440;}
function cover(list:readonly Span[]){const day=new Uint8Array(1440);for(const s of list){const from=minute(s.startTime),length=shiftMinutes(s);for(let i=0;i<length;i++)day[(from+i)%1440]++;}return day;}
/** The stretches of the day (minutes from midnight, [from, to)) that no shift covers. */
export function uncovered(list:readonly Span[]){const day=cover(list),out:[number,number][]=[];let from=-1;for(let i=0;i<=1440;i++){if(i<1440&&!day[i]){if(from<0)from=i;}else if(from>=0){out.push([from,i]);from=-1;}}return out;}
const overlaps=(a:Span,b:Span)=>{const x=cover([a]),y=cover([b]);return x.some((v,i)=>v&&y[i]);};
export const hoursText=(minutes:number)=>minutes%60?`${Math.floor(minutes/60)} h ${minutes%60} min`:`${minutes/60} h`;
const isNight=(s:Span)=>minute(s.endTime)<minute(s.startTime);
const span=(r:RecordRow):Span=>({startTime:r.data.startTime,endTime:r.data.endTime});
const codeOf=(r:RecordRow)=>String(r.data.shiftCode||r.code);
const shown=(value:unknown,unit:string)=>value!==''&&value!=null?`${value} ${unit}`:'—';

type Listing={rows:RecordRow[];total:number};
type Form={id?:string;version?:number;code?:string;shiftCode:string;name:string;startTime:string;endTime:string;graceMinutes:string;overtimeAfterHours:string;halfDayHours:string;fullDayHours:string;weeklyOff:string};
const BLANK:Form={shiftCode:'',name:'',startTime:'06:00',endTime:'14:00',graceMinutes:'30',overtimeAfterHours:'8',halfDayHours:'4',fullDayHours:'8',weeklyOff:''};
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const SHIFT_COLUMNS=[['Code','shiftCode'],['Name','name'],['Start','startTime'],['End','endTime'],['Hours','hours'],['Grace','graceMinutes'],['Half day below','halfDayHours'],['Full day','fullDayHours'],['OT after','overtimeAfterHours'],['Weekly off','weeklyOff']] as const;
const shiftValue=(r:RecordRow,key:string)=>key==='shiftCode'?codeOf(r):key==='name'?r.name:key==='hours'?shiftMinutes(span(r)):r.data[key];

function DayLine({list,label}:{list:{code:string;span:Span}[];label:string}){
 const gaps=uncovered(list.map(x=>x.span));
 return <div className="sm-line" role="img" aria-label={label}>
  {!list.length&&<span className="sm-gap" style={{left:0,width:'100%'}}>No shift saved for this site yet</span>}
  {list.flatMap((x,i)=>{const from=minute(x.span.startTime),length=shiftMinutes(x.span);const parts=from+length>1440?[[from,1440],[0,from+length-1440]]:[[from,from+length]];
   return parts.map(([a,b],part)=><span key={x.code+part} className={`sm-block sm-c${i%4}`} style={{left:`${a/14.4}%`,width:`${(b-a)/14.4}%`}}>{x.code} · {String(x.span.startTime)}–{String(x.span.endTime)}</span>);})}
  {list.length>0&&gaps.map(([a,b])=><span key={a} className="sm-gap" style={{left:`${a/14.4}%`,width:`${(b-a)/14.4}%`}}>{b-a>=120?'no shift':''}</span>)}
 </div>;
}

export default function ShiftMaster({grant,module}:{grant:string;module?:Module}){
 const [sites,setSites]=useState<Lookup[]>([]),[siteId,setSiteId]=useState(''),[rows,setRows]=useState<RecordRow[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[reload,setReload]=useState(0),[remove,setRemove]=useState<RecordRow|null>(null);
 const [view,setView]=useState<'site'|'all'>('site'),[form,setForm]=useState<Form|null>(null),[formError,setFormError]=useState(''),[copyOpen,setCopyOpen]=useState(false),[copyFrom,setCopyFrom]=useState('');
 useEffect(()=>{let active=true;setLoading(true);setError('');(async()=>{const refs=await api<Lookup[]>(grant,'lookups');const all:RecordRow[]=[];for(let page=1;page<=200;page++){const result=await api<Listing>(grant,`records/shifts?status=ACTIVE&page=${page}`);all.push(...result.rows);if(all.length>=result.total||!result.rows.length)break;if(page===200)throw new Error('Too many shifts to display. Contact your administrator.');}if(active){const allowed=refs.filter(x=>x.kind==='sites'&&![x.code,x.name].some(value=>['WCLHQNGP','WCLSITENGP'].includes(value.toUpperCase().replace(/[^A-Z0-9]/g,''))));setSites(allowed);setSiteId(old=>allowed.some(x=>x.id===old)?old:allowed[0]?.id||'');setRows(all);}})().catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[grant,reload]);
 useEffect(()=>{if(!form&&!copyOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy){setForm(null);setCopyOpen(false);}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[form,copyOpen,busy]);

 const canWrite=Boolean(module?.canWrite);
 const selected=sites.find(s=>s.id===siteId), shifts=rows.filter(r=>r.data.siteId===siteId);
 const has=(code:string)=>shifts.some(saved=>codeOf(saved).toUpperCase()===code.toUpperCase());
 const reference=blueprintShifts(selected).filter(r=>!has(r.shiftCode));
 const {sorted,sort,onSort}=useTableSort(shifts,shiftValue);
 const free=uncovered(shifts.map(span)).reduce((n,[a,b])=>n+b-a,0);
 const colour=(r:RecordRow)=>`sm-c${shifts.indexOf(r)%4}`;

 const body=(site:Lookup,x:{shiftCode:string;name:string;startTime:string;endTime:string;graceMinutes:unknown;halfDayHours:unknown;fullDayHours:unknown;overtimeAfterHours:unknown;weeklyOff:unknown},code?:string)=>{
  const shiftCode=x.shiftCode.trim().toUpperCase();
  return {code:code||`${site.code}:${shiftCode}`,shiftCode,name:x.name.trim(),siteId:site.id,startTime:x.startTime,endTime:x.endTime,graceMinutes:x.graceMinutes,halfDayHours:x.halfDayHours,fullDayHours:x.fullDayHours,overtimeAfterHours:x.overtimeAfterHours,weeklyOff:x.weeklyOff??'',nightShift:isNight(x)?'Yes':'No'};
 };
 /* Several shifts one after another: the first refusal stops it, what was saved before stays and the list is read again. */
 async function addMany(list:Parameters<typeof body>[1][],done:(n:number)=>string){
  if(!selected||!list.length)return;setBusy(true);setError('');setMessage('');let saved=0;
  try{for(const x of list){await api(grant,'records/shifts','POST',body(selected,x));saved++;}setMessage(done(saved));}
  catch(e){setError(`${(e as Error).message}${saved?` (${saved} of ${list.length} saved)`:''}`);}
  finally{setBusy(false);setReload(n=>n+1);}
 }
 const addSuggested=()=>addMany(reference.map(r=>({...r,halfDayHours:4,fullDayHours:8,overtimeAfterHours:8,weeklyOff:''})),n=>`${n} suggested shift${n===1?'':'s'} saved for ${selected?.name}.`);

 const others=sites.filter(s=>s.id!==siteId&&rows.some(r=>r.data.siteId===s.id));
 const source=others.find(s=>s.id===copyFrom)||others[0], sourceShifts=source?rows.filter(r=>r.data.siteId===source.id):[];
 const toCopy=sourceShifts.filter(r=>!has(codeOf(r)));
 async function copy(){setCopyOpen(false);await addMany(toCopy.map(r=>({shiftCode:codeOf(r),name:r.name,startTime:String(r.data.startTime),endTime:String(r.data.endTime),graceMinutes:r.data.graceMinutes??'',halfDayHours:r.data.halfDayHours??'',fullDayHours:r.data.fullDayHours??'',overtimeAfterHours:r.data.overtimeAfterHours??'',weeklyOff:r.data.weeklyOff??''})),n=>`${n} shift${n===1?'':'s'} copied from ${source?.name} to ${selected?.name}.`);}

 const text=(value:unknown)=>value==null?'':String(value);
 const edit=(r:RecordRow)=>{setFormError('');setRemove(null);setForm({id:r.id,version:r.version,code:r.code,shiftCode:codeOf(r),name:r.name,startTime:text(r.data.startTime),endTime:text(r.data.endTime),graceMinutes:text(r.data.graceMinutes),overtimeAfterHours:text(r.data.overtimeAfterHours),halfDayHours:text(r.data.halfDayHours),fullDayHours:text(r.data.fullDayHours),weeklyOff:text(r.data.weeklyOff)});};
 const set=(key:keyof Form)=>(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>setForm(old=>old&&{...old,[key]:e.target.value});
 const length=form?shiftMinutes(form):0;
 const clash=form?shifts.filter(r=>r.id!==form.id&&length>0&&overlaps(form,span(r))):[];
 const duplicate=Boolean(form&&!form.id&&form.shiftCode.trim()&&has(form.shiftCode.trim()));
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(!selected||!form)return;
  if(!length){setFormError('Start and end times must differ.');return;}
  if(duplicate){setFormError(`Shift ${form.shiftCode.trim().toUpperCase()} is already saved for ${selected.name}. Edit it instead.`);return;}
  setBusy(true);setFormError('');setError('');setMessage('');
  try{
   if(form.id)await api(grant,`records/shifts/${form.id}`,'PUT',{...body(selected,form,form.code),version:form.version});
   else await api(grant,'records/shifts','POST',body(selected,form));
   setMessage(`Shift ${form.shiftCode.trim().toUpperCase()} ${form.id?'updated':'saved'} for ${selected.name}.`);setForm(null);setReload(n=>n+1);
  }catch(e){setFormError((e as Error).message);}finally{setBusy(false);}
 }
 async function deactivate(){if(!remove)return;setBusy(true);setError('');try{await api(grant,`records/shifts/${remove.id}/deactivate`,'POST',{version:remove.version});setRows(old=>old.filter(x=>x.id!==remove.id));setRemove(null);setMessage('Shift removed from the active list. Its history is retained.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

 const overview=sites.map(site=>{const list=rows.filter(r=>r.data.siteId===site.id);return {site,list,free:uncovered(list.map(span)).reduce((n,[a,b])=>n+b-a,0)};}).sort((a,b)=>Number(a.list.length>0)-Number(b.list.length>0)||a.site.name.localeCompare(b.site.name));
 const weeklyOffChoices=form&&form.weeklyOff&&!DAYS.includes(form.weeklyOff)?[form.weeklyOff,...DAYS]:DAYS;

 return <section className="shift-master sm-page">
  <div className="shift-title sm-title"><span className="shift-icon"><Clock3/></span><div><small>MASTER CONFIGURATION</small><h1>Shift Master</h1><p>Shift timings of every site, with grace, half day, full day and overtime limits.</p></div>
   <div className="sm-views" role="group" aria-label="View"><button type="button" aria-pressed={view==='site'} className={view==='site'?'on':''} onClick={()=>setView('site')}>One site</button><button type="button" aria-pressed={view==='all'} className={view==='all'?'on':''} onClick={()=>setView('all')}>All sites</button></div></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  {!loading&&!sites.length&&<p className="shift-help">No active sites are available for your account. An administrator must configure your sites before shifts can be saved.</p>}
  {module&&!canWrite&&<p className="shift-help">Your account has view-only access.</p>}

  {view==='site'?<>
   <div className="shift-site sm-bar"><label htmlFor="shift-site">Site / office</label><select id="shift-site" value={siteId} disabled={loading||busy||!sites.length} onChange={e=>{setSiteId(e.target.value);setRemove(null);setMessage('');}}>{!sites.length&&<option value="">{loading?'Loading sites…':'No sites configured'}</option>}{siteIdChoices(sites,siteId).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select>
    {!loading&&selected&&<><span className={`sm-chip ${shifts.length?'ok':'warn'}`}>{shifts.length} active shift{shifts.length===1?'':'s'}</span>{shifts.length>0&&<span className={`sm-chip ${free?'warn':'ok'}`}>{free?`${hoursText(free)} not covered`:'24 h covered'}</span>}</>}
    <span className="sm-grow"/>
    <button type="button" className="shift-refresh sm-refresh" aria-label="Refresh shifts" disabled={loading||busy} onClick={()=>setReload(n=>n+1)}><RefreshCw size={18}/></button>
    {canWrite&&<><button type="button" className="sm-ghost" disabled={loading||busy||!selected||!others.length} title={others.length?undefined:'No other site has saved shifts'} onClick={()=>{setCopyFrom(others[0]?.id||'');setCopyOpen(true);}}><Copy size={15}/>Copy from another site</button>
    <button type="button" className="primary sm-add" disabled={loading||busy||!selected} onClick={()=>{setFormError('');setRemove(null);setForm({...BLANK});}}><Plus size={17}/>Add shift</button></>}
   </div>

   <section className="shift-card sm-card"><h2>The day at a glance</h2><p className="sm-sub">Each shift on a 24-hour line. Hours that no shift covers are marked in red.</p>
    <DayLine label={`24-hour line of ${selected?.name||'the site'}`} list={shifts.map(r=>({code:codeOf(r),span:span(r)}))}/>
    <div className="sm-hours" aria-hidden="true">{['00','03','06','09','12','15','18','21','24'].map(h=><span key={h}>{h}</span>)}</div></section>

   <section className="shift-card sm-card"><h2>Shifts{selected?` · ${selected.name}`:''}</h2>
    <div className="table-scroll" role="region" aria-label="Site shifts" tabIndex={0}><table className="sm-table"><thead><tr>{SHIFT_COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}{canWrite&&<th scope="col" className="row-action-heading">Actions</th>}</tr></thead>
     <tbody>{loading?<tr><td colSpan={11}>Loading shifts…</td></tr>:!shifts.length?<tr><td colSpan={11} className="shift-empty">{!selected?'Select a configured site to manage its shifts.':reference.length?'No shifts yet for this site. Add the first shift, or use the suggested timings below.':'No shifts yet. Add the first shift for this site.'}</td></tr>
      :sorted.map(r=><tr key={r.id}><td><strong className={`sm-code ${colour(r)}`}>{codeOf(r)}</strong></td><td>{r.name}</td><td className="sm-time">{r.data.startTime}</td><td className="sm-time">{r.data.endTime}{isNight(span(r))&&<small className="next-day">Night · +1 day</small>}</td><td>{hoursText(shiftMinutes(span(r)))}</td><td>{shown(r.data.graceMinutes,'min')}</td><td>{shown(r.data.halfDayHours,'h')}</td><td>{shown(r.data.fullDayHours,'h')}</td><td>{shown(r.data.overtimeAfterHours,'h')}</td><td>{r.data.weeklyOff||'—'}</td>
       {canWrite&&<td><div className="sm-acts"><button type="button" className="sm-ghost sm-small" disabled={busy} aria-label={`Edit shift ${codeOf(r)}`} onClick={()=>edit(r)}><Pencil size={13}/>Edit</button><button type="button" className="shift-remove" disabled={busy} aria-label={`Remove shift ${codeOf(r)}`} onClick={()=>setRemove(r)}>Remove</button></div></td>}</tr>)}</tbody></table></div>
    {remove&&<div className="shift-confirm" role="alert"><p>Remove {remove.name} from active shifts? Existing history will be kept.</p><button disabled={busy} onClick={()=>void deactivate()}>Confirm removal</button><button disabled={busy} onClick={()=>setRemove(null)}>Cancel</button></div>}
    {!loading&&reference.length>0&&<div className="sm-suggest"><div><strong>Suggested for {selected?.name}</strong> <span>(sample timings, not saved)</span><p>{reference.map(r=>`${r.shiftCode} ${r.startTime}–${r.endTime}`).join('  ·  ')}</p></div>{canWrite&&<button type="button" className="sm-ghost" disabled={busy} onClick={()=>void addSuggested()}>Use these timings</button>}</div>}
    <p className="shift-footnote">An end time earlier than the start time finishes the next day. Thresholds are saved settings; attendance and payroll calculations are not applied here.</p></section>
  </>:<section className="shift-card sm-card"><h2>All sites</h2><p className="sm-sub">One line per site. Sites with no shift are on top. Open a site to manage its shifts.</p>
   <div className="sm-overview" role="region" aria-label="All sites" tabIndex={0}><table className="sm-table"><thead><tr><th scope="col">Site / office</th><th scope="col">Shifts</th><th scope="col">Timings</th><th scope="col">Hours covered</th><th scope="col"/></tr></thead>
    <tbody>{loading?<tr><td colSpan={5}>Loading shifts…</td></tr>:overview.map(({site,list,free})=><tr key={site.id}><td><strong>{site.name}</strong></td><td>{list.length||<span className="sm-chip warn">None</span>}</td><td>{list.length?list.map((r,i)=><span key={r.id} className={`sm-mini sm-c${i%4}`}>{codeOf(r)} {r.data.startTime}–{r.data.endTime}</span>):'—'}</td><td>{list.length?hoursText(1440-free):'—'}</td><td><button type="button" className="sm-ghost sm-small" aria-label={`Open ${site.name}`} onClick={()=>{setSiteId(site.id);setRemove(null);setMessage('');setView('site');}}>Open</button></td></tr>)}</tbody></table></div></section>}

  {form&&selected&&<div className="sm-shade" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setForm(null);}}><aside className="sm-drawer" role="dialog" aria-modal="true" aria-labelledby="sm-form-title">
   <div className="sm-drawer-head"><div><h2 id="sm-form-title">{form.id?`Edit shift ${form.shiftCode}`:'Add shift'}</h2><p className="sm-sub">{selected.name}</p></div><button type="button" className="sm-close" aria-label="Close" disabled={busy} onClick={()=>setForm(null)}><X size={18}/></button></div>
   <form onSubmit={save}><fieldset disabled={busy}><div className="shift-fields">
    <label>Code<input value={form.shiftCode} onChange={set('shiftCode')} placeholder="D" required maxLength={30} pattern="[A-Za-z0-9_-]+" title="Letters, numbers, hyphens and underscores" disabled={Boolean(form.id)} autoFocus={!form.id}/></label>
    <label>Name<input value={form.name} onChange={set('name')} placeholder="Shift D" required maxLength={100}/></label>
    <label>Start<input type="time" value={form.startTime} onChange={set('startTime')} required/></label>
    <label>End<input type="time" value={form.endTime} onChange={set('endTime')} required/></label>
    <p className={`sm-calc${clash.length||!length?' bad':''}`} role="status">{length?<>Duration <strong>{hoursText(length)}</strong>{isNight(form)&&<> · <strong>Night shift</strong>, ends the next day</>}</>:'Start and end times must differ.'}{clash.length>0&&<span>Overlaps {clash.map(r=>`${r.name} (${r.data.startTime}–${r.data.endTime})`).join(', ')}. You can still save.</span>}</p>
    <label>Grace (min)<input type="number" value={form.graceMinutes} onChange={set('graceMinutes')} min="0" max="240" step="1" required/></label>
    <label>OT after (h)<input type="number" value={form.overtimeAfterHours} onChange={set('overtimeAfterHours')} min="0" max="24" step="0.25" required/></label>
    <label>Half day below (h)<input type="number" value={form.halfDayHours} onChange={set('halfDayHours')} min="0" max="24" step="0.25" required/></label>
    <label>Full day (h)<input type="number" value={form.fullDayHours} onChange={set('fullDayHours')} min="0.25" max="24" step="0.25" required/></label>
    <label className="sm-full">Weekly off<select value={form.weeklyOff} onChange={set('weeklyOff')}><option value="">None</option>{weeklyOffChoices.map(d=><option key={d}>{d}</option>)}</select></label>
   </div>
   {formError&&<p className="error" role="alert">{formError}</p>}
   <div className="sm-drawer-foot"><button className="primary shift-add" type="submit">{busy?'Saving…':form.id?'Save changes':'Save shift'}</button><button type="button" className="sm-ghost" onClick={()=>setForm(null)}>Cancel</button></div></fieldset></form></aside></div>}

  {copyOpen&&selected&&<div className="sm-shade sm-center" onMouseDown={e=>{if(e.target===e.currentTarget)setCopyOpen(false);}}><section className="sm-dialog" role="dialog" aria-modal="true" aria-labelledby="sm-copy-title">
   <h2 id="sm-copy-title">Copy shifts to {selected.name}</h2>
   <label className="sm-copy-from">Copy from<select value={source?.id||''} onChange={e=>setCopyFrom(e.target.value)}>{others.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <ul className="sm-copy-list">{sourceShifts.map((r,i)=>{const skip=has(codeOf(r));return <li key={r.id} className={skip?'skip':''}><span className={`sm-mini sm-c${i%4}`}>{codeOf(r)}</span>{r.name} · {r.data.startTime}–{r.data.endTime}{skip&&<em>already saved here, left as it is</em>}</li>;})}</ul>
   <div className="sm-drawer-foot"><button type="button" className="primary shift-add" disabled={!toCopy.length} onClick={()=>void copy()}>{toCopy.length?`Copy ${toCopy.length} shift${toCopy.length===1?'':'s'}`:'Nothing to copy'}</button><button type="button" className="sm-ghost" onClick={()=>setCopyOpen(false)}>Cancel</button></div></section></div>}
 </section>;
}

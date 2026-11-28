import {useEffect,useMemo,useState} from 'react';
import {CheckCircle2,FileUp,RefreshCw,TriangleAlert,Upload} from 'lucide-react';
import {api,type Lookup} from './api';
import {batches,readDatFile,type DatFile} from './datFile';
import {RosterTable,type BioState,type TripState} from './AttendanceRoster';
import {buildRoster} from './rosterModel';
import {joinBiometricDays,type DayState,type SiteRegister} from './rosterData';
import {DEFAULT_POLICY} from '../server/attendance-policy.mjs';
import './manual-biometric.css';

/* Attendance Management › Biometric Attendance › Manual Biometric (owner, 28 Nov 2026).
   HR imports each machine's USB .DAT file (one machine at a time), checks what it holds before anything is saved,
   and sees the site's attendance calculated from the imported punches with the agreed rules:
   In key → next Out key (≤ 16 h) is one duty, on the In date; P = working hours − 1 h, HD = half, less = SH;
   no punch on any machine that day = DO; working hours missing = HM. Every punch stays exactly as the file had it. */

export type DatMachine={key:string;machineNo:number;name:string;punches:number;firstPunch:string;lastPunch:string};
export type DatCheck={site:string;matchBy:string;machine:{key:string;machineNo:number;name:string;exists:boolean};alreadyHeld:number;
 people:{biometricId:string;employeeCode:string;name:string;designation:string;department:string;matches:number}[]};
export type DatImportLine={id:string;fileName:string;machineNo:number;machineName:string;fileLines:number;skipped:number;received:number;added:number;from:string;to:string;importedBy:string;importedAt:string;finished:boolean};
export const BATCH=2000,MAX_DAYS=31;
const TABS=[['import','Import .DAT'],['attendance','Attendance'],['files','Imported files']] as const;
type Tab=typeof TABS[number][0];
const show=(day:string)=>day?day.split('-').reverse().join('-'):'—';
const india=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,10);
const addDays=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86_400_000).toISOString().slice(0,10);
const daysBetween=(from:string,to:string)=>{const out:string[]=[];for(let d=from;d<=to;d=addDays(d,1))out.push(d);return out;};
const n=(value:number)=>value.toLocaleString('en-IN');
const when=(at:string)=>{const t=Date.parse(at);return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):at;};

export default function ManualBiometric({grant}:{grant:string}){
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(''),[tab,setTab]=useState<Tab>('import'),[error,setError]=useState('');
 const [range,setRange]=useState<{from:string;to:string}|null>(null);
 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setError((e as Error).message);}});return()=>{live=false;};},[grant]);
 return <section className="data-card manual-biometric" aria-label="Manual Biometric">
  <div className="attendance-filters">
   <label>Site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select a site'}</option>{(sites||[]).map(s=><option key={s} value={s}>{s}</option>)}</select></label>
  </div>
  {error&&<p className="error" role="alert">Sites could not be loaded: {error}</p>}
  <div className="module-tabs" role="tablist" aria-label="Manual Biometric">{TABS.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} className={tab===id?'selected':''} onClick={()=>setTab(id)}>{label}</button>)}</div>
  {!site?<p className="roster-hint">Select a site first.</p>:<>
   {tab==='import'&&<ImportDat key={site} grant={grant} site={site} onView={(from,to)=>{setRange({from,to});setTab('attendance');}}/>}
   {tab==='attendance'&&<DatAttendance key={site} grant={grant} site={site} initial={range}/>}
   {tab==='files'&&<ImportedFiles key={site} grant={grant} site={site}/>}
  </>}
 </section>;
}

/** Import .DAT: choose the machine and the file, check it, then import. */
export function ImportDat({grant,site,onView}:{grant:string;site:string;onView:(from:string,to:string)=>void}){
 const [machines,setMachines]=useState<DatMachine[]|null>(null),[machineNo,setMachineNo]=useState(''),[machineName,setMachineName]=useState('');
 const [file,setFile]=useState<DatFile|null>(null),[fileError,setFileError]=useState('');
 const [check,setCheck]=useState<DatCheck|null>(null),[busy,setBusy]=useState(''),[problem,setProblem]=useState('');
 const [progress,setProgress]=useState<{sent:number;added:number;total:number}|null>(null),[done,setDone]=useState<{received:number;added:number}|null>(null);
 const [showIds,setShowIds]=useState(false),[showSkipped,setShowSkipped]=useState(false);
 const loadMachines=()=>api<{machines:DatMachine[]}>(grant,'attendance/dat/machines?'+new URLSearchParams({site})).then(r=>setMachines(r.machines||[])).catch(e=>{setMachines([]);setProblem((e as Error).message);});
 useEffect(()=>{void loadMachines();},[grant,site]); // eslint-disable-line react-hooks/exhaustive-deps
 const known=machines?.find(m=>String(m.machineNo)===machineNo);
 const fileSays=file?.machineNo||'',mismatch=Boolean(fileSays&&machineNo&&fileSays!==machineNo);
 const reset=()=>{setCheck(null);setDone(null);setProgress(null);setProblem('');};
 async function pick(list:FileList|null){
  reset();setFile(null);setFileError('');setShowIds(false);setShowSkipped(false);
  const chosen=list?.[0];if(!chosen)return;
  try{const read=readDatFile(chosen.name,await chosen.text());setFile(read);if(read.machineNo&&!machineNo)setMachineNo(read.machineNo);}
  catch(e){setFileError((e as Error).message);}
 }
 async function runCheck(){
  if(!file||!machineNo)return;
  setBusy('check');setProblem('');setCheck(null);setDone(null);
  try{setCheck(await api<DatCheck>(grant,'attendance/dat/check','POST',{site,machineNo:Number(machineNo),from:file.from,to:file.to,ids:file.ids}));}
  catch(e){setProblem((e as Error).message);}
  finally{setBusy('');}
 }
 async function runImport(){
  if(!file||!check)return;
  const parts=batches(file.punches,BATCH);
  setBusy('import');setProblem('');setProgress({sent:0,added:0,total:file.punches.length});
  let importId:string|null=null,sent=0,added=0;
  try{
   for(let i=0;i<parts.length;i++){
    const result:{importId:string;received:number;added:number}=await api(grant,'attendance/dat/import','POST',{site,machineNo:Number(machineNo),machineName:machineName||known?.name||'',fileName:file.fileName,
     fileLines:file.lines,skipped:file.skipped.length,importId,rows:parts[i],final:i===parts.length-1},90_000);
    importId=result.importId;sent+=result.received;added+=result.added;setProgress({sent,added,total:file.punches.length});
   }
   setDone({received:sent,added});void loadMachines();
  }catch(e){setProblem(`Import stopped after ${n(sent)} of ${n(file.punches.length)} punches: ${(e as Error).message} Import the same file again: punches already saved are kept once.`);}
  finally{setBusy('');}
 }
 const found=check?.people.filter(p=>p.matches===1).length||0,twice=check?.people.filter(p=>p.matches>1).length||0,missing=check?check.people.length-found-twice:0;
 const span=file?Math.round((Date.parse(file.to)-Date.parse(file.from))/86_400_000)+1:0;
 return <div className="dat-import">
  <div className="dat-card">
   <h3><FileUp/>Import a machine's .DAT file</h3>
   <p className="help-text">One file per machine: the attlog .DAT downloaded from the machine by USB (Menu › Pen drive › Download attendance). A file named like <code>3_attlog.dat</code> fills in machine no. 3.</p>
   <div className="attendance-filters dat-fields">
    <label>Machine no. (Device ID)<input list="dat-machines" inputMode="numeric" value={machineNo} placeholder="e.g. 3" onChange={e=>{setMachineNo(e.target.value.replace(/\D/g,'').slice(0,3));reset();}}/></label>
    <datalist id="dat-machines">{(machines||[]).map(m=><option key={m.key} value={m.machineNo}>{m.name||`Machine ${m.machineNo}`}</option>)}</datalist>
    <label>Machine name {known?'':'(new machine)'}<input value={machineName||known?.name||''} placeholder="e.g. Main gate" maxLength={80} onChange={e=>setMachineName(e.target.value)}/></label>
    <label>.DAT file<input type="file" accept=".dat,.txt" aria-label=".DAT file" onChange={e=>void pick(e.target.files)}/></label>
    <button type="button" className="roster-save" disabled={!file||!machineNo||Boolean(busy)} onClick={()=>void runCheck()}>{busy==='check'?<RefreshCw className="spin"/>:<CheckCircle2/>}Check file</button>
   </div>
   {machines&&machines.length>0&&<p className="dat-machines">Machines of {site}: {machines.map(m=><span key={m.key}><b>{m.machineNo}</b> {m.name||'—'} · {n(m.punches)} punches{m.lastPunch?` · last ${show(m.lastPunch.slice(0,10))}`:''}</span>)}</p>}
   {fileError&&<p className="error" role="alert">{fileError}</p>}
   {mismatch&&<p className="roster-warn" role="alert"><TriangleAlert/>The file name says machine no. {fileSays}, but machine no. {machineNo} is chosen. Check that this is the right machine's file.</p>}
  </div>

  {file&&<div className="dat-card" aria-label="File read">
   <h3>{file.fileName}</h3>
   <dl className="dat-summary">
    <div><dt>Punches in the file</dt><dd>{n(file.punches.length)}</dd></div>
    <div><dt>Dates</dt><dd>{show(file.from)} → {show(file.to)} <small>({span} day{span===1?'':'s'})</small></dd></div>
    <div><dt>Machine user IDs</dt><dd>{n(file.ids.length)}</dd></div>
    <div><dt>In key / Out key</dt><dd>{n(file.keys.in)} / {n(file.keys.out)}{file.keys.other?<small> · {n(file.keys.other)} other</small>:null}</dd></div>
    <div><dt>Lines not a punch</dt><dd>{file.skipped.length?<button type="button" className="link-button" onClick={()=>setShowSkipped(v=>!v)}>{n(file.skipped.length)} · {showSkipped?'hide':'show'}</button>:'0'}</dd></div>
    {file.repeats>0&&<div><dt>Same punch twice in the file</dt><dd>{n(file.repeats)} <small>kept once</small></dd></div>}
   </dl>
   {showSkipped&&<p className="help-text">Line{file.skipped.length===1?'':'s'} {file.skipped.slice(0,50).join(', ')}{file.skipped.length>50?' …':''}: not a machine user ID followed by YYYY-MM-DD HH:MM:SS. These lines are not imported.</p>}
  </div>}

  {problem&&<p className="error" role="alert">{problem}</p>}

  {check&&file&&<div className="dat-card" aria-label="Check result">
   <h3>Check · nothing is saved yet</h3>
   <dl className="dat-summary">
    <div><dt>Machine</dt><dd>No. {check.machine.machineNo} {check.machine.exists?<>· {check.machine.name||'—'}</>:<small>· new for {check.site}, added on import</small>}</dd></div>
    <div><dt>Already in HR Pulse for this machine and dates</dt><dd>{n(check.alreadyHeld)} punch{check.alreadyHeld===1?'':'es'} <small>kept once</small></dd></div>
    <div><dt>Found in Employee Master (by {check.matchBy})</dt><dd>{n(found)} of {n(check.people.length)}</dd></div>
    <div className={missing+twice?'dat-warn':''}><dt>Not found / on two lines</dt><dd>{n(missing)} / {n(twice)} <button type="button" className="link-button" onClick={()=>setShowIds(v=>!v)}>{showIds?'hide':'show'} IDs</button></dd></div>
   </dl>
   {showIds&&<div className="attendance-table dat-ids"><table aria-label="Machine user IDs"><thead><tr><th>Machine user ID</th><th>Employee ID</th><th>Name</th><th>Designation</th><th>Department</th></tr></thead>
    <tbody>{check.people.map(p=><tr key={p.biometricId} className={p.matches===1?'':'dat-unmatched'}><td><code>{p.biometricId}</code></td><td>{p.matches>1?'On two lines':p.employeeCode||'Not found'}</td><td>{p.name||'—'}</td><td>{p.designation||'—'}</td><td>{p.department||'—'}</td></tr>)}</tbody></table></div>}
   <p className="help-text">IDs not found are still imported and listed in Attendance as "Employee not found", so nothing in the file is lost. Add or correct them in Employee Master and they are matched next time attendance is read.</p>
   {!done&&<div className="dat-actions"><button type="button" className="roster-save" disabled={Boolean(busy)} onClick={()=>void runImport()}>{busy==='import'?<RefreshCw className="spin"/>:<Upload/>}{busy==='import'&&progress?`Importing ${n(progress.sent)} of ${n(progress.total)}…`:`Import ${n(file.punches.length)} punches`}</button>
    <button type="button" disabled={Boolean(busy)} onClick={()=>{setCheck(null);}}>Cancel</button></div>}
  </div>}

  {done&&file&&<div className="dat-card dat-done" role="status">
   <h3><CheckCircle2/>Imported {file.fileName}</h3>
   <p>{n(done.added)} new punch{done.added===1?'':'es'} saved; {n(done.received-done.added)} {done.received-done.added===1?'was':'were'} already in HR Pulse and kept once. {n(file.skipped.length)} line{file.skipped.length===1?'':'s'} not a punch.</p>
   <button type="button" className="roster-save" onClick={()=>onView(span>MAX_DAYS?addDays(file.to,-(MAX_DAYS-1)):file.from,file.to)}>View attendance {show(span>MAX_DAYS?addDays(file.to,-(MAX_DAYS-1)):file.from)} → {show(file.to)}</button>
  </div>}
 </div>;
}

/** Attendance: the site's attendance from the imported punches, read one day per request (two at a time). */
export function DatAttendance({grant,site,initial}:{grant:string;site:string;initial:{from:string;to:string}|null}){
 const today=india();
 const [from,setFrom]=useState(initial?.from||today.slice(0,8)+'01'),[to,setTo]=useState(initial?.to||today);
 const [run,setRun]=useState(0),[results,setResults]=useState<Record<string,SiteRegister>>({}),[days,setDays]=useState<Record<string,DayState>>({}),[errors,setErrors]=useState<Record<string,string>>({});
 const count=from&&to&&to>=from?Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1:0;
 const rangeError=!from||!to?'Choose both dates.':to<from?'The end date must be on or after the start date.':count>MAX_DAYS?`Choose up to ${MAX_DAYS} days.`:'';
 const dates=useMemo(()=>rangeError?[]:daysBetween(from,to),[from,to,rangeError]);
 useEffect(()=>{if(initial)setRun(r=>r+1);},[]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{
  if(!run||!dates.length)return;
  let live=true,next=0;const list=[...dates];
  setResults({});setErrors({});setDays(Object.fromEntries(list.map(d=>[d,'queued' as DayState])));
  async function worker(){while(live&&next<list.length){const day=list[next++];
   for(let attempt=1;attempt<=3&&live;attempt++){
    setDays(s=>({...s,[day]:attempt===1?'loading':'retrying'}));
    try{const r=await api<SiteRegister>(grant,'attendance/dat/register?'+new URLSearchParams({site,from:day,to:day}),'GET',undefined,60_000);
     if(!live)return;setResults(s=>({...s,[day]:{...r,rows:Array.isArray(r?.rows)?r.rows:[],machines:Array.isArray(r?.machines)?r.machines:[]}}));setDays(s=>({...s,[day]:'done'}));setErrors(s=>{const c={...s};delete c[day];return c;});break;}
    catch(e){if(!live)return;setErrors(s=>({...s,[day]:(e as Error).message}));if(attempt===3)setDays(s=>({...s,[day]:'failed'}));else await new Promise(r=>setTimeout(r,1500*attempt));}
   }}}
  void Promise.all([worker(),worker()]);
  return()=>{live=false;};
 },[run]); // eslint-disable-line react-hooks/exhaustive-deps
 const list=Object.values(results),read=useMemo(()=>new Set(Object.keys(results)),[results]);
 const joined=useMemo(()=>joinBiometricDays(list,list[0]?.policy?.lateEarlyPerHalfCut),[results]); // eslint-disable-line react-hooks/exhaustive-deps
 const policy=joined?.policy||DEFAULT_POLICY;
 const groups=useMemo(()=>buildRoster(joined?.rows||[],null,dates,today,policy,undefined,read).map(g=>({...g,site:g.site||site})),[joined,dates,today,policy,read,site]);
 const states=Object.values(days),finished=states.filter(s=>s==='done'||s==='failed').length,failed=Object.entries(days).filter(([,s])=>s==='failed').map(([d])=>d).sort();
 const running=run>0&&finished<states.length;
 const punches=list.reduce((sum,r)=>sum+r.machines.reduce((m,x)=>m+(Number(x.punches)||0),0),0);
 const bio:BioState={running,days,counts:Object.fromEntries(Object.entries(results).map(([d,r])=>[d,r.machines.reduce((m,x)=>m+(Number(x.punches)||0),0)])),errors,failed:running?[]:failed,
  onRetry:()=>setRun(r=>r+1),message:run?`${running?'Reading':'Read'} ${finished-failed.length} of ${states.length} days · ${n(punches)} imported punch${punches===1?'':'es'}${failed.length?` · ${failed.length} not read`:''}`:''};
 const trip:TripState={status:'idle',message:'',rows:null};
 return <div className="dat-attendance">
  <div className="attendance-filters">
   <label>From<input type="date" value={from} max={to||today} onChange={e=>setFrom(e.target.value)}/></label>
   <label>To<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label>
   <button type="button" className="roster-save" disabled={Boolean(rangeError)||running} onClick={()=>setRun(r=>r+1)}><RefreshCw className={running?'spin':''}/>{run?'Read again':'Show attendance'}</button>
  </div>
  {rangeError&&<p className="error" role="alert">{rangeError}</p>}
  {!run?<p className="roster-hint">Choose the dates and press <b>Show attendance</b> to see {site}'s attendance from the imported .DAT files.</p>:
   <RosterTable groups={groups} dates={dates} view="bio" trip={trip} bio={bio} monthly={from.slice(8)==='01'&&count>=28} from={from} to={to} loading={running&&!joined}
    error={!running&&failed.length===states.length&&states.length?errors[failed[0]]||'HR did not answer':''}
    emptyText={`No punch imported for ${site} in these dates. Import the machines' .DAT files first.`}
    help={`Manual Biometric: attendance from the .DAT files imported for ${site}. In key → next Out key (up to 16 h) is one duty, counted on the In date (+1 is the next morning). P = working hours − 1 h or more, HD = half or more, SH = less (HR to check), HM = working hours missing in Employee Master, DO = no machine of the site recorded anything that day, MP = In or Out missing. Drivers, operators and exempt roles are not rated by working hours: their punches are paired by time. Hover a day for every punch and its machine. `}/>}
 </div>;
}

/** Imported files: who imported which file for which machine, and what it added. */
export function ImportedFiles({grant,site}:{grant:string;site:string}){
 const [lines,setLines]=useState<DatImportLine[]|null>(null),[problem,setProblem]=useState('');
 useEffect(()=>{let live=true;api<{imports:DatImportLine[]}>(grant,'attendance/dat/imports?'+new URLSearchParams({site})).then(r=>{if(live)setLines(r.imports||[]);}).catch(e=>{if(live){setLines([]);setProblem((e as Error).message);}});return()=>{live=false;};},[grant,site]);
 if(problem)return <p className="error" role="alert">{problem}</p>;
 if(!lines)return <p className="roster-hint">Loading…</p>;
 if(!lines.length)return <p className="roster-hint">No .DAT file imported for {site} yet.</p>;
 return <div className="attendance-table"><table aria-label="Imported .DAT files"><thead><tr><th>Imported</th><th>By</th><th>File</th><th>Machine</th><th>Dates</th><th>Punches in file</th><th>New</th><th>Already held</th><th>Lines not a punch</th></tr></thead>
  <tbody>{lines.map(l=><tr key={l.id}><td>{when(l.importedAt)}</td><td>{l.importedBy||'—'}</td><td>{l.fileName}{!l.finished&&<small className="register-sub dat-warn">stopped part-way</small>}</td><td>{l.machineNo} · {l.machineName||'—'}</td>
   <td>{show(l.from)} → {show(l.to)}</td><td>{n(l.received)}</td><td>{n(l.added)}</td><td>{n(l.received-l.added)}</td><td>{n(l.skipped)}</td></tr>)}</tbody></table></div>;
}

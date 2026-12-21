import {useEffect,useMemo,useState} from 'react';
import {Download,Pencil,Plus,RefreshCw,Trash2,Upload} from 'lucide-react';
import {api,type Lookup} from './api';
import {downloadExcel} from './excelFiles';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './manual-biometric.css';
import {siteNameChoices} from './offeredSites';

/* Attendance Management › Biometric Attendance › Machine Master (owner, 12 Dec 2026).
   Every biometric machine whose USB .DAT file HR imports is kept here once, under its site, by the machine no. (Device ID)
   set on the machine. Import .DAT lists only these machines (server/dat-machine-master.mjs). The site and the machine no.
   are fixed once saved. Delete removes a machine from this master while its historical punches and imported-file audit stay. */

export type MasterMachine={key:string;site:string;machineNo:number;name:string;location:string;serialNo:string;model:string;active:boolean;
 punches:number;firstPunch:string;lastPunch:string;lastFile:string;lastBy:string;lastAt:string|null};
type Draft={key:string;site:string;machineNo:string;name:string;location:string;serialNo:string;model:string;active:boolean};

/** No punch in the machine's file for this many days = "Import due". */
export const IMPORT_DUE_DAYS=7;
const n=(value:number)=>value.toLocaleString('en-IN');
const india=()=>new Date(Date.now()+19_800_000).toISOString().slice(0,10);
const showDay=(day:string)=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const showStamp=(at:string|null)=>at?new Date(at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
/** Where the machine's import stands: Inactive, Never imported, Import due (last punch held is over 7 days old) or Up to date. */
export function importState(machine:{active:boolean;punches:number;lastPunch:string},today=india()):{tone:'off'|'never'|'due'|'ok';label:string}{
 if(!machine.active)return {tone:'off',label:'Inactive'};
 if(!machine.punches||!machine.lastPunch)return {tone:'never',label:'Never imported'};
 const days=Math.round((Date.parse(today)-Date.parse(machine.lastPunch.slice(0,10)))/86_400_000);
 return days>IMPORT_DUE_DAYS?{tone:'due',label:'Import due'}:{tone:'ok',label:'Up to date'};
}
const blank=(site:string):Draft=>({key:'',site,machineNo:'',name:'',location:'',serialNo:'',model:'',active:true});

export default function DatMachineMaster({grant,onImport}:{grant:string;onImport:(site:string,machineNo:number)=>void}){
 const [sites,setSites]=useState<string[]>([]),[site,setSite]=useState(''),[status,setStatus]=useState('');
 const [machines,setMachines]=useState<MasterMachine[]|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [draft,setDraft]=useState<Draft|null>(null),[saving,setSaving]=useState(false),[problem,setProblem]=useState('');
 const [removing,setRemoving]=useState<MasterMachine|null>(null);
 const today=india();
 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());}).catch(()=>{});return()=>{live=false;};},[grant]);
 const load=()=>api<{machines:MasterMachine[]}>(grant,'attendance/dat/machine-master'+(site?'?'+new URLSearchParams({site}):''))
  .then(r=>{setMachines(Array.isArray(r?.machines)?r.machines:[]);setError('');}).catch(e=>{setMachines([]);setError((e as Error).message);});
 useEffect(()=>{setMachines(null);void load();},[grant,site]); // eslint-disable-line react-hooks/exhaustive-deps
 const shown=useMemo(()=>(machines||[]).filter(m=>!status||(status==='Active')===m.active),[machines,status]);
 const {sorted,sort,onSort}=useTableSort(shown,(m,key)=>key==='machineNo'?m.machineNo:key==='punches'?m.punches:key==='status'?(m.active?'Active':'Inactive'):key==='lastAt'?(m.lastAt||''):String(m[key as keyof MasterMachine]??''));
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 const active=shown.filter(m=>m.active).length,due=shown.filter(m=>['due','never'].includes(importState(m,today).tone)).length;

 async function save(){
  if(!draft)return;
  setSaving(true);setProblem('');
  try{
   const body={name:draft.name,location:draft.location,serialNo:draft.serialNo,model:draft.model,active:draft.active};
   const saved=draft.key?await api<MasterMachine>(grant,'attendance/dat/machine-master/update','POST',{key:draft.key,...body})
    :await api<MasterMachine>(grant,'attendance/dat/machine-master','POST',{site:draft.site,machineNo:Number(draft.machineNo),...body});
   setMessage(`Machine no. ${saved.machineNo} · ${saved.name} of ${saved.site} ${draft.key?'saved':'added to Machine Master'}.`);setDraft(null);await load();
  }catch(e){setProblem((e as Error).message);}
  finally{setSaving(false);}
 }
 async function remove(){
  if(!removing)return;
  setSaving(true);setProblem('');
  try{await api(grant,'attendance/dat/machine-master/delete','POST',{key:removing.key});setMessage(`Machine no. ${removing.machineNo} · ${removing.name} of ${removing.site} deleted.`);setRemoving(null);await load();}
  catch(e){setProblem((e as Error).message);}
  finally{setSaving(false);}
 }
 function exportExcel(){
  const columns=['Sr. No.','Site','Machine no.','Machine name','Location','Serial no.','Make / model','Status','Punches held','Imported up to','Import','Last file','Last import by','Last import on'];
  void downloadExcel(`machine-master${site?'-'+site.replace(/[^A-Za-z0-9]+/g,'-'):''}.xlsx`,columns,sorted.map((m,i)=>({'Sr. No.':i+1,Site:m.site,'Machine no.':m.machineNo,'Machine name':m.name,Location:m.location,'Serial no.':m.serialNo,
   'Make / model':m.model,Status:m.active?'Active':'Inactive','Punches held':m.punches,'Imported up to':showDay(m.lastPunch.slice(0,10)),Import:importState(m,today).label,'Last file':m.lastFile,'Last import by':m.lastBy,'Last import on':showStamp(m.lastAt)})),{title:'Machine Master',lines:site?[site]:[]});
 }
 const valid=draft&&draft.name.trim()&&(draft.key||(draft.site&&Number(draft.machineNo)>=1&&Number(draft.machineNo)<=999));

 return <section className="data-card manual-biometric machine-master" aria-label="Machine Master">
  <div className="attendance-filters">
   <label>Site<select value={site} onChange={e=>setSite(e.target.value)}><option value="">All sites</option>{siteNameChoices(sites,site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option><option>Active</option><option>Inactive</option></select></label>
   <span className="mm-grow"/>
   <button type="button" disabled={!sorted.length} onClick={exportExcel}><Download/>Export Excel</button>
   <button type="button" className="roster-save" onClick={()=>{setProblem('');setDraft(blank(site));}}><Plus/>Add machine</button>
  </div>
  {error&&<p className="error" role="alert">{error}</p>}
  {message&&!error&&<p className="roster-saved" role="status">{message}</p>}
  <dl className="dat-summary mm-kpis" aria-label="Machine Master totals">
   <div><dt>Machines</dt><dd>{n(shown.length)}</dd></div><div><dt>Active</dt><dd>{n(active)}</dd></div><div><dt>Inactive</dt><dd>{n(shown.length-active)}</dd></div>
   <div className={due?'dat-warn':''}><dt>Import due / never imported</dt><dd>{n(due)}</dd></div><div><dt>Punches held</dt><dd>{n(shown.reduce((sum,m)=>sum+m.punches,0))}</dd></div>
  </dl>
  {machines===null?<p className="roster-hint"><RefreshCw className="spin"/> Loading machines…</p>:!sorted.length?<p className="roster-hint">{machines.length?'No machine with this status.':`No machine in Machine Master${site?' for '+site:''} yet. Press Add machine.`}</p>:
  <div className="attendance-table mm-table"><table aria-label="Machine Master"><thead><tr><th>Sr.</th>{head('Site','site')}{head('Machine no. (Device ID)','machineNo')}{head('Machine name','name')}{head('Location','location')}{head('Serial no.','serialNo')}{head('Make / model','model')}{head('Status','status')}{head('Punches held','punches')}{head('Imported up to','lastPunch')}{head('Last import','lastAt')}<th>Action</th></tr></thead>
   <tbody>{sorted.map((m,i)=>{const state=importState(m,today);return <tr key={m.key} className={m.active?'':'mm-off'}>
    <td>{i+1}</td><td>{m.site||'—'}</td><td><b className="mm-no">{m.machineNo}</b></td><td><strong>{m.name||'—'}</strong></td><td>{m.location||'—'}</td><td>{m.serialNo||'—'}</td><td>{m.model||'—'}</td>
    <td><span className={'mm-chip mm-'+(m.active?'ok':'off')}>{m.active?'Active':'Inactive'}</span></td><td>{n(m.punches)}</td>
    <td>{m.lastPunch?showDay(m.lastPunch.slice(0,10)):'—'}{m.active&&state.tone!=='ok'&&<> <span className={'mm-chip mm-'+state.tone}>{state.label}</span></>}</td>
    <td>{m.lastAt?<>{showStamp(m.lastAt)}<small className="register-sub">{m.lastBy}{m.lastFile?' · '+m.lastFile:''}</small></>:'—'}</td>
    <td className="mm-actions"><button type="button" aria-label={`Edit machine no. ${m.machineNo} of ${m.site}`} onClick={()=>{setProblem('');setDraft({key:m.key,site:m.site,machineNo:String(m.machineNo),name:m.name,location:m.location,serialNo:m.serialNo,model:m.model,active:m.active});}}><Pencil/>Edit</button>
     {m.active&&<button type="button" aria-label={`Import .DAT of machine no. ${m.machineNo} of ${m.site}`} onClick={()=>onImport(m.site,m.machineNo)}><Upload/>Import .DAT</button>}
     <button type="button" className="mm-delete" aria-label={`Delete machine no. ${m.machineNo} of ${m.site}`} onClick={()=>{setProblem('');setRemoving(m);}}><Trash2/>Delete</button></td></tr>;})}</tbody></table></div>}
  <p className="help-text mm-note">Add every biometric machine here once, under its site, with the machine no. (Device ID) set on the machine. Import .DAT lists only these machines. Delete removes the machine from this master; punches and imported-file history already held for attendance stay unchanged. "Import due" means the last punch held is more than {IMPORT_DUE_DAYS} days old.</p>

  {draft&&<div className="modal-backdrop"><section className="modal small-modal mm-modal" role="dialog" aria-modal="true" aria-labelledby="mm-dialog">
   <div className="modal-heading"><h2 id="mm-dialog">{draft.key?`Edit machine no. ${draft.machineNo} · ${draft.site}`:'Add machine'}</h2><button aria-label="Close" disabled={saving} onClick={()=>setDraft(null)}>×</button></div>
   <div className="mm-form">
    <label className="mm-wide">Site<select value={draft.site} disabled={Boolean(draft.key)} onChange={e=>setDraft({...draft,site:e.target.value})}><option value="">Select a site</option>{siteNameChoices(sites,draft.site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
    <label>Machine no. (Device ID)<input inputMode="numeric" value={draft.machineNo} disabled={Boolean(draft.key)} placeholder="e.g. 3" onChange={e=>setDraft({...draft,machineNo:e.target.value.replace(/\D/g,'').slice(0,3)})}/></label>
    <label>Machine name<input value={draft.name} maxLength={80} placeholder="e.g. Main gate" onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label>Location<input value={draft.location} maxLength={80} placeholder="e.g. Workshop" onChange={e=>setDraft({...draft,location:e.target.value})}/></label>
    <label>Serial no.<input value={draft.serialNo} maxLength={80} placeholder="on the back of the machine" onChange={e=>setDraft({...draft,serialNo:e.target.value})}/></label>
    <label>Make / model<input value={draft.model} maxLength={80} placeholder="e.g. ZKTeco K40" onChange={e=>setDraft({...draft,model:e.target.value})}/></label>
    <label>Status<select value={draft.active?'Active':'Inactive'} onChange={e=>setDraft({...draft,active:e.target.value==='Active'})}><option>Active</option><option>Inactive</option></select></label>
   </div>
   {draft.key?<p className="help-text">The site and the machine no. cannot be changed: every punch already imported carries them.{!draft.active&&' An Inactive machine takes no new .DAT file; its old attendance stays.'}</p>
    :<p className="help-text">The machine no. is the Device ID shown on the machine (Menu › Comm.). It cannot be changed after saving.</p>}
   {problem&&<p className="error" role="alert">{problem}</p>}
   <div className="mm-foot"><button type="button" disabled={saving} onClick={()=>setDraft(null)}>Cancel</button><button type="button" className="roster-save" disabled={!valid||saving} onClick={()=>void save()}>{saving&&<RefreshCw className="spin"/>}{draft.key?'Save machine':'Add machine'}</button></div>
  </section></div>}

  {removing&&<div className="modal-backdrop"><section className="modal small-modal mm-modal" role="dialog" aria-modal="true" aria-labelledby="mm-delete">
   <div className="modal-heading"><h2 id="mm-delete">Delete machine no. {removing.machineNo}?</h2><button aria-label="Close" disabled={saving} onClick={()=>setRemoving(null)}>×</button></div>
   <p>{removing.name} · {removing.site}. The machine is removed from Machine Master and cannot take another .DAT file. {removing.punches||removing.lastAt?'Its existing punches and imported-file history stay unchanged for attendance and audit.':'It has no punches or imported file.'} This cannot be undone.</p>
   {problem&&<p className="error" role="alert">{problem}</p>}
   <div className="mm-foot"><button type="button" disabled={saving} onClick={()=>setRemoving(null)}>Cancel</button><button type="button" className="roster-save mm-delete" disabled={saving} onClick={()=>void remove()}>{saving&&<RefreshCw className="spin"/>}Delete machine</button></div>
  </section></div>}
 </section>;
}

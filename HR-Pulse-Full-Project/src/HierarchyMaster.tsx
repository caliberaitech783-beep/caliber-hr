import {Fragment,useEffect,useState} from 'react';
import {api} from './api';
import SitePicker,{type SiteItem} from './SitePicker';
import {TRIAL_DIRECTORS,TRIAL_REGIONAL_HR} from './trial-workflow-preview/routing';
type Person={actor:string;name?:string};
type Step={fixed?:boolean;stage:number;label:string;suggested:string;approvers:string[]};
type Hierarchy={code:string;name:string;group:string;steps:Step[];officeSteps?:Step[];enabled:boolean;version:number};
type Kind='driver'|'office';
const officeOf=(steps:Step[])=>steps.filter(s=>s.label!=='Driver Trainer');
/* Vehicle trials at NCL / WCL trial sites use a fixed Regional HR and Directors (server/trial-routing.mjs). */
const trialNote=(code:string,label:string)=>{const regional=TRIAL_REGIONAL_HR.find(item=>(item.sites as readonly string[]).includes(code));if(!regional)return '';return label==='HR Manager — either one'?`Vehicle trials: ${regional.name} (${regional.employeeId}) approves this step.`:label==='Final approval — any one'?`Vehicle trials: ${TRIAL_DIRECTORS.map(d=>d.name).join(' / ')} approve this step.`:'';};
const manager=(step:Step)=>step.label==='HR Manager'||step.label==='HR Manager — either one';
function ManagerPicker({people,users,change}:{people:Person[];users:string[];change:(users:string[])=>void}){
 const [search,setSearch]=useState('');
 const selected=users.map(u=>u.trim().toLowerCase()).filter(Boolean);
 const matches=people.filter(p=>((p.name||'')+' '+p.actor).toLowerCase().includes(search.trim().toLowerCase()));
 return <details style={{marginTop:6}}>
  <summary style={{cursor:'pointer'}}>Choose managers ({selected.length})</summary>
  <input type="search" placeholder="Find a name or username" aria-label="Find a manager" value={search} onChange={e=>setSearch(e.target.value)}/>
  <div style={{maxHeight:180,overflowY:'auto'}}>
   {matches.map(({actor,name})=>{
    const id=actor.toLowerCase();
    return <label key={actor} style={{display:'flex',alignItems:'center',gap:6,padding:'5px 0'}}>
     <input type="checkbox" style={{width:16,height:16}} checked={selected.includes(id)} onChange={e=>change(e.target.checked?[...selected,id]:selected.filter(u=>u!==id))}/>
     {name?name+' · '+actor:actor}
    </label>;
   })}
   {!matches.length&&<span>Enter the Pulse username in the box above.</span>}
  </div>
 </details>;
}
export default function HierarchyMaster({grant,onMissing}:{grant:string;onMissing?:(sites:number)=>void}){
 const[people,setPeople]=useState<Person[]>([]);
 const[kind,setKind]=useState<Kind>('driver');
 const[trainer,setTrainer]=useState<{site:string;actor:string;name:string}|null>(null);
 const[rows,setRows]=useState<Hierarchy[]>([]),[site,setSite]=useState(''),[draft,setDraft]=useState<Hierarchy|null>(null),[writable,setWritable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function load(code=site){setBusy(true);try{const result=await api<{rows:Hierarchy[];canWrite:boolean;people?:Person[]}>(grant,'hierarchies');setPeople(result.people||[]);setRows(result.rows);setWritable(result.canWrite);const selected=result.rows.find(r=>r.code===code)||result.rows[0];setSite(selected?.code||'');setDraft(selected?structuredClone(selected):null);setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 useEffect(()=>{void load();},[grant]);
 useEffect(()=>{
  let active=true;
  const selected=rows.find(row=>row.code===site);
  if(!selected?.steps.some(step=>step.label==='Driver Trainer'&&step.approvers.some(user=>user.trim())))return;
  void api<{actor:string;name:string}>(grant,'telegram/trial-trainer','POST',{site:selected.code,region:selected.group})
   .then(result=>{if(active)setTrainer({site:selected.code,actor:result.actor,name:result.name});})
   .catch(()=>{if(active)setTrainer(null);});
  return()=>{active=false;};
 },[grant,site,rows]);
 const stepCaption=(step:Step)=>{
  const users=step.approvers.map(user=>user.trim().toLowerCase()).filter(Boolean);
  /* A template with no name says "To be confirmed": once a username is filled in, that is the person. */
  if(manager(step)&&!step.fixed&&users.length&&(step.stage===1||people.length>0))return users.map(u=>people.find(p=>p.actor.toLowerCase()===u)?.name||u).join(', ');
  if(step.label!=='Driver Trainer')return /to be confirmed/i.test(step.suggested)&&users.length?users.join(', '):step.suggested;
  return users.length?users.map(user=>trainer?.site===site&&trainer.actor===user&&trainer.name?trainer.name:user).join(', '):'No Driver Trainer assigned';
 };
  /* Office staff hierarchy has no Driver Trainer step; it is kept separately so office approvers can differ. */
 const hasTrainer=!!draft?.steps.some(s=>s.label==='Driver Trainer');
 const current=draft?(kind==='office'&&hasTrainer?(draft.officeSteps&&draft.officeSteps.length===officeOf(draft.steps).length?draft.officeSteps:officeOf(draft.steps)):draft.steps):[];
 const setCurrent=(steps:Step[])=>{if(!draft)return;setDraft(kind==='office'&&hasTrainer?{...draft,officeSteps:steps}:{...draft,steps});};
 const stepErrors=current.map(step=>{const users=step.approvers.map(x=>x.trim()).filter(Boolean);return !users.length?'Enter a Pulse username for this step.':step.stage===1&&!manager(step)&&users.length!==1?'Enter exactly one Pulse username for this site approval step.':'';})||[];
 async function save(){if(!draft)return;const payload={...draft,officeSteps:hasTrainer?(draft.officeSteps&&draft.officeSteps.length===officeOf(draft.steps).length?draft.officeSteps:officeOf(draft.steps)):undefined};if(draft.enabled&&stepErrors.some(Boolean)){setError('Complete the highlighted approval steps before enabling. You can uncheck Enable and save an incomplete hierarchy.');return;}setBusy(true);setError('');setNotice('');try{await api(grant,'hierarchies','POST',payload).catch((e:Error)=>{throw draft.code==='NCL-JAYANT-W'&&/supported joining site/i.test(e.message)?new Error('Jayant OB West can be saved once the HR API update is deployed.'):e;});await load(draft.code);setNotice(draft.enabled?'Hierarchy enabled for new joining submissions.':'Hierarchy saved. Approver assignment is still pending.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const items:SiteItem[]=rows.map(row=>{
  const steps=kind==='office'&&row.steps.some(s=>s.label==='Driver Trainer')?(row.officeSteps&&row.officeSteps.length===officeOf(row.steps).length?row.officeSteps:officeOf(row.steps)):row.steps;
  const missing=steps.filter(s=>!s.approvers.some(user=>user.trim())).length;
  return {key:row.code,name:row.name,group:row.group,...(missing?{state:'miss',label:`${missing} missing`,tone:'warn' as const}:row.enabled?{state:'on',label:'Enabled',tone:'ok' as const}:{state:'off',label:'Not enabled',tone:'off' as const})};
 });
 const missingSites=items.filter(i=>i.state==='miss').length;
 useEffect(()=>{onMissing?.(missingSites);},[missingSites]); // eslint-disable-line react-hooks/exhaustive-deps
 function pick(code:string){setSite(code);setDraft(structuredClone(rows.find(r=>r.code===code)!));setNotice('');setError('');}
 function pickKind(next:Kind){setKind(next);setNotice('');setError('');}
 const saved=rows.find(r=>r.code===site);
 return <div className="hierarchy-master"><SitePicker label="Hierarchy sites" items={items} selected={site} onPick={pick} disabled={busy} filters={[{key:'on',label:'Enabled'},{key:'miss',label:'Names missing'},{key:'off',label:'Complete, not enabled'}]}>
  <section className="data-card">
   <div className="am-bar"><div><h2>Trial Hierarchy</h2>{draft&&<><h3>· {saved?.name}</h3><span className={`am-pill ${saved?.enabled?'ok':'off'}`}>{saved?.enabled?'Saved hierarchy is enabled':'Saved hierarchy is not enabled'}</span></>}</div>
    <div>{hasTrainer&&<div className="am-seg" role="group" aria-label="Hierarchy for"><button type="button" disabled={busy} aria-pressed={kind==='driver'} onClick={()=>pickKind('driver')}>Driver &amp; Operator</button><button type="button" disabled={busy} aria-pressed={kind==='office'} onClick={()=>pickKind('office')}>Office staff</button></div>}<button type="button" disabled={busy} onClick={()=>void load()}>Refresh</button></div></div>
   {['CMLL-CO','CMLL-HO'].includes(draft?.code||'')&&<p className="help-text" role="note">Office staff joining route: office HR initiates (HR Executive) → this office's HR Manager → Directors (Mohit / Manish / Rahul Chadda, any one, final). Every step goes on the Nagpur Employee Addition bot with Approve / Reject.</p>}
   {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {draft&&<>
    <ol className="am-route" aria-label="Approval route">{current.map((step,index)=><li key={kind+index} className={step.approvers.some(u=>u.trim())?undefined:'miss'}>{step.label.split(' —')[0]}</li>)}</ol>
    {hasTrainer&&<p className="help-text">{kind==='office'?'Office staff joining: the Driver Trainer step applies only to drivers and operators.':'Driver & Operator joining and vehicle trials. Switch to "Office staff" to set the office-staff approvers.'}</p>}
    <div className="am-table-wrap"><table className="am-table" aria-label="Approval steps"><thead><tr><th>#</th><th>Step</th><th>Pulse username</th></tr></thead><tbody>
     {[1,2].map(stage=><Fragment key={stage}>
      {current.some(step=>step.stage===stage)&&<tr className="am-stage"><td colSpan={3}>Stage {stage} · {stage===1?'Any one assigned HR Manager can decide. Other steps take one username each.':'HR and final approval: any one listed person can complete a step. Separate names with commas.'}</td></tr>}
      {current.map((step,index)=>step.stage===stage&&<tr key={kind+index}><td><span className="am-num">{index+1}</span></td><td><b>{step.label}</b><small>{stepCaption(step)}</small>{kind==='driver'&&trialNote(draft.code,step.label)&&<small className="hierarchy-fixed">{trialNote(draft.code,step.label)}</small>}</td><td><input className={step.approvers.some(u=>u.trim())?undefined:'miss'} aria-invalid={draft.enabled&&!!stepErrors[index]} aria-describedby={draft.enabled&&stepErrors[index]?`hierarchy-error-${index}`:undefined} aria-label={`${step.label} usernames ${index+1}`} placeholder="Pulse username" disabled={!writable||busy||step.fixed} value={step.approvers.join(', ')} onChange={e=>{const steps=[...current];steps[index]={...step,approvers:e.target.value.split(',').map(x=>x.trimStart())};setCurrent(steps);}}/>
       {manager(step)&&!step.fixed&&writable&&!busy&&<ManagerPicker key={site+kind+index} people={people} users={step.approvers} change={approvers=>setCurrent(current.map((s,i)=>i===index?{...s,approvers}:s))}/>}
       {draft.enabled&&stepErrors[index]&&<p className="error" id={`hierarchy-error-${index}`}>{stepErrors[index]}</p>}</td></tr>)}
     </Fragment>)}
    </tbody></table></div>
    <p className="help-text">Assign Approval Management and location access separately in User Access. Selecting a manager here grants no access. Final approval activates the employee. Rejection returns the record for correction. Changes apply only to new submissions.</p>
    {writable&&<div className="am-foot"><label><input type="checkbox" checked={draft.enabled} disabled={busy} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Enable this hierarchy for joining approvals</label><button type="button" className="primary" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save hierarchy'}</button></div>}
   </>}
  </section>
 </SitePicker></div>;
}

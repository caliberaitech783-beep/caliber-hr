import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {api} from './api';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {DOC_TYPES,NO_NOTICE,POSH,SHORTFALL,STEPS,stepName,STATUS_TEXT,dmy,noticeEnd,exitDateOf,shortDays,cleanForm,formProblems,DUES,ITEMS,DUE_STATES,ITEM_STATES,PAY,CUT,REHIRE,cleanExit,totals,exitProblems,
 type Exit,type Facts,type Form,type Step} from '../server/separation-rules.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills} from './MasterParts';
import './employee-separation.css';

/* Employee Master › Employee Separation (owner, 30 Dec 2026, with his own page employee-separation.html). The form, the five
   approvals, the exit checklist and F&F. The server decides everything (server/separation.mjs); the rules shown while typing
   are the same file (server/separation-rules.mjs). */
type Trail={step:string;action:string;by:string;at:string;remark?:string};
export type Separation={id:string;no:string;employeeId:string;name:string;site:string;department:string;designation:string;joiningDate:string;status:string;statusText:string;form:Form;steps:Step[];step:number;trail:Trail[];
 exitDate:string;expected:string;addedBy:string;addedAt:string;raisedBy:string;closedBy:string;secret:boolean;waitingStep:string;waitingWith:string[];canDecide:boolean;canCancel:boolean;version:number;
 exit?:Exit;settlement?:{pay:number;cut:number;dues:number;net:number;gratuity:number}|null};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string;left:boolean;joiningDate:string};
type Found={employeeId:string;name:string;designation:string;site:string};
type Lookup={person:Person;steps:Step[];problem:string;open:{id:string;no:string;statusText:string}|null};
type View={separation:Separation;facts:Facts;today:string;canFill:boolean};
type Tab='entry'|'register'|'route';

const rupees=(n:number)=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const when=(value:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const istToday=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const blank=(today:string):Form=>({...cleanForm({}),separationDate:today});
const TONE:Record<string,string>={DRAFT:'grey',PENDING:'amber',RETURNED:'info',APPROVED:'due',CLOSED:'off',REJECTED:'bad',CANCELLED:'grey'};
const FILTERS=[['','All'],['PENDING','In approval'],['RETURNED','Returned'],['APPROVED','F&F pending'],['CLOSED','Separated, inactive'],['DRAFT','Draft'],['REJECTED','Rejected'],['CANCELLED','Cancelled']] as const;

export default function EmployeeSeparation({grant}:{grant:string}){
 const[today,setToday]=useState(istToday),[tab,setTab]=useState<Tab>('entry'),[list,setList]=useState<Separation[]>([]),[approverOnly,setApproverOnly]=useState(false),[loaded,setLoaded]=useState(false);
 const[form,setForm]=useState<Form>(()=>blank(istToday())),[typed,setTyped]=useState(''),[lookup,setLookup]=useState<Lookup|null>(null),[found,setFound]=useState<Found[]>([]);
 const[view,setView]=useState<View|null>(null),[exit,setExit]=useState<Exit|null>(null),[exitDirty,setExitDirty]=useState(false),[remark,setRemark]=useState(''),[cancelWhy,setCancelWhy]=useState('');
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[errors,setErrors]=useState<Partial<Record<keyof Form|'employee',string>>>({});
 const asked=useRef(0),sep=view?.separation,editable=!sep||(!sep.secret&&['DRAFT','RETURNED'].includes(sep.status)),free=NO_NOTICE.includes(form.docType);

 const load=useCallback(async()=>{
  try{const r=await api<{today:string;approverOnly:boolean;separations:Separation[]}>(grant,'separations');setList(r.separations);setApproverOnly(r.approverOnly);setToday(r.today);if(r.approverOnly)setTab(t=>t==='entry'?'register':t);}
  catch(e){setError((e as Error).message);}finally{setLoaded(true);}
 },[grant]);
 useEffect(()=>{void load();},[load]);
 // The people that match what is typed, half a second after the last letter.
 useEffect(()=>{
  if(!editable||sep||lookup||typed.trim().length<2){setFound([]);return;}
  const mine=++asked.current,timer=setTimeout(()=>{void api<{people:Found[]}>(grant,'separations?find='+encodeURIComponent(typed.trim())).then(r=>{if(mine===asked.current)setFound(r.people);}).catch(()=>{});},400);
  return()=>clearTimeout(timer);
 },[typed,lookup,sep,editable,grant]);

 const run=async(work:()=>Promise<void>)=>{setBusy(true);setError('');setMessage('');try{await work();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const pick=(employeeId:string)=>run(async()=>{const r=await api<Lookup>(grant,'separations?employee='+encodeURIComponent(employeeId));asked.current++;setFound([]);setLookup(r);setTyped(`${r.person.employeeId} · ${r.person.name}`);setErrors(e=>({...e,employee:''}));});
 const show=(v:View)=>{setView(v);setForm(v.separation.form);setExit(v.separation.exit||cleanExit({}));setExitDirty(false);setTyped(`${v.separation.employeeId} · ${v.separation.name}`);setLookup(null);setErrors({});setRemark('');setCancelWhy('');setTab('entry');};
 const open=(id:string)=>run(async()=>show(await api<View>(grant,'separations?id='+encodeURIComponent(id))));
 const fresh=()=>{setView(null);setExit(null);setExitDirty(false);setForm(blank(today));setTyped('');setLookup(null);setErrors({});setError('');setMessage('');setTab('entry');};
 const reload=async(id:string,note:string)=>{show(await api<View>(grant,'separations?id='+encodeURIComponent(id)));await load();setMessage(note);};
 const leave=(go:()=>void)=>{if(exitDirty&&!window.confirm('The exit checklist has changes that are not saved. Leave without saving?'))return;go();};

 /* The last working day follows the notice until HR types another one. */
 const set=(key:keyof Form,value:string)=>{setErrors(e=>({...e,[key]:''}));setForm(f=>{
  const next={...f,[key]:value};if(key==='docType')next.docDetail='';
  if((key==='acceptanceDate'||key==='notice')&&(!f.lastDay||f.lastDay===noticeEnd(f)))next.lastDay=noticeEnd(next)||f.lastDay;
  return next;});};
 const employeeId=sep?.employeeId||lookup?.person.employeeId||'';
 const store=(submit:boolean)=>{
  const problems:Partial<Record<keyof Form|'employee',string>>=submit?{...formProblems(cleanForm(form),{today,joiningDate:sep?.joiningDate||lookup?.person.joiningDate||''})}:{};
  if(!employeeId)problems.employee='Choose the employee from the list.';
  if(Object.keys(problems).length){setErrors(problems);setError(Object.values(problems)[0]||'');return;}
  void run(async()=>{const r=await api<{separation:Separation}>(grant,'separations','POST',{action:'save',submit,id:sep?.id,version:sep?.version,employeeId,form});
   await reload(r.separation.id,submit?`${r.separation.no} is sent to ${stepName(r.separation.waitingStep)}: ${r.separation.waitingWith.join(', ')}.`:`${r.separation.no} is saved as a draft.`);});
 };
 const decide=(decision:'approve'|'return'|'reject')=>void run(async()=>{const r=await api<{separation:Separation}>(grant,'separations','POST',{action:'decide',id:sep!.id,version:sep!.version,decision,remark});const s=r.separation;
  await reload(s.id,s.status==='PENDING'?`Approved. Now with ${stepName(s.waitingStep)}.`:s.status==='APPROVED'?`Approved. Exit date ${dmy(s.exitDate)} is generated and saved in Employee Master. F&F is pending.`:`${s.no}: ${s.statusText}.`);});
 const saveExit=(done:boolean)=>{
  if(done&&!window.confirm(`Complete the F&F of ${sep!.name}? The employee becomes inactive (LEFT) in Employee Master from ${dmy(sep!.exitDate)}, and this form is locked.`))return;
  void run(async()=>{const r=await api<{separation:Separation}>(grant,'separations','POST',{action:'exit',id:sep!.id,version:sep!.version,done,exit});await reload(r.separation.id,done?`F&F is done. ${sep!.name} is now inactive in Employee Master.`:'The exit checklist is saved.');});};
 const cancel=()=>{
  if(sep!.status==='DRAFT'&&!window.confirm(`Delete draft ${sep!.no}?`))return;
  void run(async()=>{const r=await api<{deleted?:boolean}>(grant,'separations','POST',{action:'cancel',id:sep!.id,version:sep!.version,reason:cancelWhy});if(r.deleted){const no=sep!.no;fresh();await load();setMessage(`${no} is deleted.`);}else await reload(sep!.id,`${sep!.no} is cancelled.`);});};

 const err=(key:keyof Form|'employee')=>errors[key]?<p className="sep-err" role="alert">{errors[key]}</p>:null;
 const person=sep||lookup?.person,exitDate=sep?.exitDate||exitDateOf(form),short=shortDays(form),steps=sep?.steps.length?sep.steps:lookup?.steps||[];
 const waiting=list.filter(s=>s.canDecide).length,due=list.filter(s=>s.status==='APPROVED').length;
 return <section className="sep-page">
  <div className="sep-head"><h1>Employee Separation</h1>{sep&&tab==='entry'&&<span className="sep-tag">{sep.no} · {sep.statusText}</span>}
   {!approverOnly&&<div className="sep-head-acts"><button type="button" disabled={busy} onClick={()=>leave(fresh)}>New</button>
    {tab==='entry'&&editable&&<><button type="button" disabled={busy} onClick={()=>store(false)}>Save draft</button><button type="button" className="go" disabled={busy} onClick={()=>store(true)}>Submit for approval</button></>}</div>}</div>
  <div className="sep-tabs" role="group" aria-label="Employee Separation tabs">{([['entry','Entry form'],['register',`Register${waiting?` (${waiting} for you)`:''}`],['route','Approval Master']] as const).filter(([key])=>!approverOnly||key==='register'||(key==='entry'&&!!sep))
   .map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} className={tab===key?'on':''} onClick={()=>setTab(key)}>{label}</button>)}</div>
  <div className="sep-body">
   {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="notice" role="status">{message}</p>}
   {tab==='entry'&&(!approverOnly||sep)&&<>
    {sep?.status==='APPROVED'&&<p className="sep-flag due" role="status"><b>{sep.name} leaves on {dmy(sep.exitDate)}.</b> F&amp;F is pending: the employee stays Active in Employee Master until it is done.</p>}
    {sep?.status==='CLOSED'&&<p className="sep-flag off" role="status"><b>{sep.name} is separated and inactive.</b> Exit date {dmy(sep.exitDate)}. F&amp;F completed by {sep.closedBy}.</p>}
    <fieldset className="sep-form" disabled={!editable||busy} aria-label="Separation details">
     <Row label="Employee *" full><div className="sep-pick"><input aria-label="Employee" value={typed} readOnly={!!sep} placeholder="Employee ID or name" autoComplete="off" onChange={e=>{setTyped(e.target.value);setLookup(null);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(found.length===1)void pick(found[0].employeeId);}}}/>
       {found.length>0&&<ul className="sep-found" aria-label="Employees found">{found.map(p=><li key={p.employeeId}><button type="button" onClick={()=>void pick(p.employeeId)}><b>{p.employeeId}</b> {p.name}<small>{[p.designation,p.site].filter(Boolean).join(' · ')}</small></button></li>)}</ul>}</div>{err('employee')}
      {lookup?.open&&<p className="sep-err">A separation of this employee is open: {lookup.open.no} ({lookup.open.statusText}). <button type="button" className="sep-link" onClick={()=>void open(lookup.open!.id)}>Open it</button></p>}</Row>
     <Row label="Location"><input readOnly aria-label="Location" placeholder="From Employee Master" value={person?.site||''}/></Row>
     <Row label="Designation"><input readOnly aria-label="Designation" placeholder="From Employee Master" value={person?[person.designation,person.department].filter(Boolean).join(' · '):''}/></Row>
     <Row label="Doc Type *"><select aria-label="Doc Type" value={form.docType} onChange={e=>set('docType',e.target.value)}><option value="">Select</option>{Object.keys(DOC_TYPES).map(t=><option key={t}>{t}</option>)}{sep?.secret&&<option>Confidential</option>}</select>
      {(DOC_TYPES[form.docType]||[]).length>0&&<select aria-label="Doc Type detail" value={form.docDetail} onChange={e=>set('docDetail',e.target.value)}><option value="">Select detail (optional)</option>{DOC_TYPES[form.docType].map(t=><option key={t}>{t}</option>)}</select>}{err('docType')}
      {form.docType===POSH&&<small>Confidential. Only you, the approvers and the Directors see the type and reason. Write the Internal Committee&rsquo;s report number, not the complainant&rsquo;s or a witness&rsquo;s name.</small>}</Row>
     <Row label="Separation No"><input readOnly aria-label="Separation No" value={sep?.no||''} placeholder="Given when saved"/></Row>
     <Row label="Separation Date *"><input type="date" aria-label="Separation Date" value={form.separationDate} onChange={e=>set('separationDate',e.target.value)}/>{err('separationDate')}</Row>
     <Row label={`Acceptance Date${free?'':' *'}`}><input type="date" aria-label="Acceptance Date" min={form.separationDate} value={form.acceptanceDate} onChange={e=>set('acceptanceDate',e.target.value)}/>{err('acceptanceDate')}</Row>
     <Row label={`Notice Period${free?'':' *'}`}><input type="number" min={0} max={365} step={1} aria-label="Notice Period" placeholder="Days" value={form.notice} onChange={e=>set('notice',e.target.value)}/>{err('notice')}</Row>
     <Row label="Last Working Day *"><input type="date" aria-label="Last Working Day" value={form.lastDay} onChange={e=>set('lastDay',e.target.value)}/>{noticeEnd(form)&&<small>As per notice: {dmy(noticeEnd(form))}</small>}{err('lastDay')}</Row>
     <Row label="Exit Date"><output className={`sep-exit${sep?.exitDate?' on':''}`} aria-label="Exit Date">{sep?.exitDate?dmy(sep.exitDate):exitDate?`${dmy(exitDate)}`:'—'}</output><small>{sep?.exitDate?'Generated at the Director’s approval and saved in Employee Master.':'Generated by HR Pulse when the Director approves.'}</small></Row>
     {short>0&&<Row label="Notice shortfall *"><select aria-label="Notice shortfall" value={form.shortfall} onChange={e=>set('shortfall',e.target.value)}><option value="">Select</option>{SHORTFALL.map(t=><option key={t}>{t}</option>)}</select><small>{short} day{short===1?'':'s'} of notice not served</small>{err('shortfall')}</Row>}
     <Row label="Reason *" full><textarea rows={4} aria-label="Reason" maxLength={2000} value={form.reason} onChange={e=>set('reason',e.target.value)}/>{err('reason')}</Row>
     <Row label="Remark" full><input aria-label="Remark" maxLength={500} value={form.remark} onChange={e=>set('remark',e.target.value)}/></Row>
    </fieldset>
    <div className="sep-card tint"><h2>Approval route</h2>{lookup?.problem&&<p className="sep-err">{lookup.problem}</p>}
     <Route steps={steps} sep={sep}/>
     {sep?.canDecide&&<div className="sep-act"><label>Your decision as {stepName(sep.waitingStep)}<input aria-label="Comment" maxLength={500} placeholder="Comment (needed to return or reject)" value={remark} onChange={e=>setRemark(e.target.value)}/></label>
      <div className="sep-row"><button type="button" className="sep-btn go" disabled={busy} onClick={()=>decide('approve')}>Approve</button><button type="button" className="sep-btn" disabled={busy||remark.trim().length<5} onClick={()=>decide('return')}>Return for correction</button><button type="button" className="sep-btn bad" disabled={busy||remark.trim().length<5} onClick={()=>decide('reject')}>Reject</button></div></div>}
    </div>
    <ExitCard view={view} exit={exit} busy={busy} dirty={exitDirty} onChange={next=>{setExit(next);setExitDirty(true);}} onSave={saveExit}/>
    {sep&&(sep.status==='DRAFT'||sep.canCancel)&&<div className="sep-card"><h2>{sep.status==='DRAFT'?'Delete this draft':'Cancel this separation'}</h2>
     {sep.status!=='DRAFT'&&<label className="sep-why">Why it is cancelled<input aria-label="Why it is cancelled" maxLength={500} placeholder="For example: resignation withdrawn" value={cancelWhy} onChange={e=>setCancelWhy(e.target.value)}/></label>}
     <button type="button" className="sep-btn bad" disabled={busy||(sep.status!=='DRAFT'&&cancelWhy.trim().length<5)} onClick={cancel}>{sep.status==='DRAFT'?'Delete draft':'Cancel separation'}</button></div>}
    {sep&&sep.trail.length>0&&<div className="sep-card"><h2>History</h2><ul className="sep-hist">{[...sep.trail].reverse().map((t,i)=><li key={i}><b>{t.action}</b>{t.step?` · ${stepName(t.step)}`:''} · {t.by}<small>{when(t.at)}{t.remark?` · ${t.remark}`:''}</small></li>)}</ul></div>}
   </>}
   {tab==='register'&&<Register list={list} loaded={loaded} due={due} onOpen={id=>leave(()=>void open(id))}/>}
   {tab==='route'&&<Approvers grant={grant}/>}
  </div>
 </section>;
}

function Row({label,full=false,children}:{label:string;full?:boolean;children:ReactNode}){return <div className={`sep-f${full?' full':''}`}><span className="sep-label" aria-hidden="true">{label}</span><div>{children}</div></div>;}

function Route({steps,sep}:{steps:Step[];sep?:Separation}){
 const run=!!sep&&!['DRAFT','RETURNED'].includes(sep.status),passed=!!sep&&['APPROVED','CLOSED'].includes(sep.status);
 return <ol className="sep-steps">{STEPS.map((step,i)=>{
  const mine=steps.find(s=>s.key===step.key),skip=mine?.skip,bad=run&&sep!.status==='REJECTED'&&i===sep!.step,now=run&&sep!.status==='PENDING'&&i===sep!.step,done=skip==='raised'||(run&&!skip&&!bad&&(passed||(i<sep!.step)));
  const who=now?sep!.waitingWith:mine?.approvers||[];
  return <li key={step.key} className={skip==='office'?'skip':bad?'no':done?'done':now?'now':''} aria-current={now?'step':undefined}><i aria-hidden="true">{skip==='office'?'–':done?'✓':bad?'✕':i+1}</i><b>{step.name}</b>
   <span>{skip==='office'?'Not needed at an office':who.join(', ')||(steps.length?'Not set in Approval Master':'Set by location')}</span>{(now||bad||done)&&<em>{now?'Waiting now':bad?'Rejected':skip==='raised'?'Raised it':'Approved'}</em>}</li>;})}</ol>;
}

function ExitCard({view,exit,busy,dirty,onChange,onSave}:{view:View|null;exit:Exit|null;busy:boolean;dirty:boolean;onChange:(next:Exit)=>void;onSave:(done:boolean)=>void}){
 const sep=view?.separation;
 if(!sep||!exit||!['PENDING','APPROVED','CLOSED'].includes(sep.status))return <div className="sep-card"><h2>Exit checklist and F&amp;F</h2><p className="sep-dim">No dues, company items, settlement and exit interview can be filled once the form is submitted for approval.</p></div>;
 const {facts,canFill,today}=view!,closed=sep.status==='CLOSED',gratuity=closed?sep.settlement?.gratuity||0:facts.gratuity?.status==='APPROVED'?facts.gratuity.amount:0,sum=closed&&sep.settlement?sep.settlement:totals(exit,gratuity),left=closed?[]:exitProblems(sep.form,exit,facts,today),short=shortDays(sep.form);
 const mark=(group:'dues'|'items',key:string,patch:object)=>onChange({...exit,[group]:{...exit[group],[key]:{...exit[group][key],...patch}}});
 const money=(group:'pay'|'cut',key:string,label:string,hint='')=><label key={key}>{label}<input type="number" min={0} step={0.01} inputMode="decimal" aria-label={label} placeholder="₹" value={exit[group][key]} onChange={e=>onChange({...exit,[group]:{...exit[group],[key]:e.target.value}})}/>{hint&&<small>{hint}</small>}</label>;
 const lines=(group:'dues'|'items',keys:readonly string[],states:readonly string[],asks:string,by:string)=>keys.map(key=><div className="sep-xr" key={key}><b>{key}</b><select aria-label={`${key} status`} value={exit[group][key].state} onChange={e=>mark(group,key,{state:e.target.value,...(e.target.value===asks?{}:{amount:''})})}>{states.map(s=><option key={s}>{s}</option>)}</select>
  <input type="number" min={0} step={0.01} aria-label={`${key} amount to recover`} placeholder="Amount ₹" disabled={exit[group][key].state!==asks} value={exit[group][key].amount} onChange={e=>mark(group,key,{amount:e.target.value})}/><input aria-label={`${key} ${by.toLowerCase()}`} placeholder={by} maxLength={80} value={exit[group][key].by} onChange={e=>mark(group,key,{by:e.target.value})}/></div>);
 return <div className="sep-card"><div className="sep-row"><h2>Exit checklist and F&amp;F</h2><span className={`sep-chip ${closed?'off':left.length?'amber':'ok'}`}>{closed?'F&F done':left.length?`${left.length} to finish`:'Ready to complete'}</span></div>
  <p className="sep-dim">{closed?'Completed and locked.':sep.status==='PENDING'?'It can be filled now. The F&F is completed after the Director approves.':'When the F&F is completed the employee becomes inactive in Employee Master.'}</p>
  <fieldset disabled={closed||!canFill||busy} aria-label="Exit checklist">
   <h3>No dues clearance</h3>{lines('dues',DUES,DUE_STATES,'Recover amount','Cleared by')}
   <h3>Company items</h3>{lines('items',ITEMS,ITEM_STATES,'Lost or damaged','Received by')}
   {!closed&&<p className={facts.assets.length?'sep-err':'sep-dim'}>{facts.assets.length?`Asset register: ${facts.assets.join(', ')} still with the employee. Take back under Employee Master › Assets.`:'Asset register: nothing with the employee.'}</p>}
   <h3>Full and final settlement (₹)</h3><div className="sep-xg">
    {PAY.map(([key,label])=>money('pay',key,label))}
    <label>Gratuity<input readOnly aria-label="Gratuity" value={gratuity?String(gratuity):'0'}/><small>{closed?'':facts.gratuity?`Claim ${facts.gratuity.no}: ${facts.gratuity.statusText}${facts.gratuity.status==='PAID'?', not paid again here':''}`:facts.gratuityDue||'No gratuity claim. It comes from the approved claim.'}</small></label>
    {CUT.map(([key,label])=>money('cut',key,label,key==='notice'&&short?`${short} days, ${sep.form.shortfall==='Waived'?'waived':'recover'}`:key==='loan'&&!closed?`Pending: ${rupees(facts.loanPending)}`:''))}
    <label>Settlement paid on<input type="date" aria-label="Settlement paid on" max={today} value={exit.paidOn} onChange={e=>onChange({...exit,paidOn:e.target.value})}/></label>
    <label>UTR / cheque no.<input aria-label="UTR / cheque no." maxLength={100} value={exit.paidRef} onChange={e=>onChange({...exit,paidRef:e.target.value})}/></label>
    <label className="wide">Settlement note<input aria-label="Settlement note" maxLength={500} value={exit.note} onChange={e=>onChange({...exit,note:e.target.value})}/></label></div>
   {facts.settlement&&<p className="sep-dim">Payroll Processing also holds a full &amp; final settlement of {facts.settlement.month}: {rupees(facts.settlement.net)}. Do not pay it twice.</p>}
   <div className="sep-net" aria-live="polite"><span>Payable {rupees(sum.pay)}</span><span>Deductions {rupees(sum.cut)}</span><span>Dues and items {rupees(sum.dues)}</span><b>{sum.net<0?`To recover ${rupees(-sum.net)}`:`Net payable ${rupees(sum.net)}`}</b></div>
   <h3>Exit interview</h3><div className="sep-xg">
    <label>Interview date<input type="date" aria-label="Interview date" max={today} value={exit.interviewOn} onChange={e=>onChange({...exit,interviewOn:e.target.value})}/></label>
    <label>Interview taken by<input aria-label="Interview taken by" maxLength={100} value={exit.interviewBy} onChange={e=>onChange({...exit,interviewBy:e.target.value})}/></label>
    <label>Can be rehired<select aria-label="Can be rehired" value={exit.rehire} onChange={e=>onChange({...exit,rehire:e.target.value})}>{REHIRE.map(r=><option key={r}>{r}</option>)}</select></label>
    <label className="wide">Employee feedback<textarea rows={3} aria-label="Employee feedback" maxLength={2000} value={exit.feedback} onChange={e=>onChange({...exit,feedback:e.target.value})}/></label></div>
  </fieldset>
  {!closed&&left.length>0&&<div className="sep-left"><b>Still to finish</b><ul>{left.map(l=><li key={l}>{l}</li>)}</ul></div>}
  {!closed&&canFill&&<div className="sep-row"><button type="button" className="sep-btn" disabled={busy||!dirty} onClick={()=>onSave(false)}>Save checklist</button>{sep.status==='APPROVED'&&<button type="button" className="sep-btn go" disabled={busy||left.length>0} onClick={()=>onSave(true)}>Complete F&amp;F and make inactive</button>}</div>}
 </div>;
}

const REGISTER=[['Separation No','no'],['Employee ID','employeeId'],['Employee','name'],['Location','site'],['Doc Type','docType'],['Exit date','exit'],['Status','statusText'],['Waiting with','with']] as const;
function Register({list,loaded,due,onOpen}:{list:Separation[];loaded:boolean;due:number;onOpen:(id:string)=>void}){
 const[status,setStatus]=useState<string>(''),[search,setSearch]=useState('');
 const rows=useMemo(()=>list.map(s=>({...s,docType:s.form.docType,exit:s.exitDate||s.expected,with:s.status==='PENDING'?`${stepName(s.waitingStep)}: ${s.waitingWith.join(', ')}`:''})),[list]);
 const shown=useMemo(()=>rows.filter(r=>(!status||r.status===status)&&matchesSmartSearch(search,r.no,r.employeeId,r.name,r.site,r.docType,r.statusText,r.with)),[rows,status,search]);
 const table=useTableSort(shown,(row,key)=>row[key as keyof typeof row]);
 return <><div className="sep-row"><Pills label="Status" value={status} onChange={setStatus} options={FILTERS.filter(([key])=>!key||list.some(s=>s.status===key)).map(([value,label])=>({value,label:<>{label} <b>{value?list.filter(s=>s.status===value).length:list.length}</b></>}))}/>
   <input type="search" data-smart-search aria-label="Search the register" placeholder="Search number, employee or location" value={search} onChange={e=>setSearch(e.target.value)}/></div>
  {due>0&&<p className="sep-flag due">{due} employee{due===1?' has':'s have'} an approved separation with F&amp;F pending. They are highlighted below and stay Active until the F&amp;F is done.</p>}
  <div className="table-scroll" role="region" aria-label="Separation register" tabIndex={0}><table className="sep-table" data-smart-print-list="employee-separations"><thead><tr>{REGISTER.map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={table.sort} onSort={table.onSort}/>)}<th scope="col" className="row-action-heading">Actions</th></tr></thead>
   <tbody>{table.sorted.map(r=><tr key={r.id} className={`s-${r.status}`}><td className="nw">{r.no}</td><td className="nw">{r.employeeId}</td><td><b>{r.name}</b></td><td>{r.site}</td><td>{r.docType||'—'}</td><td className="nw">{dmy(r.exit)||'—'}</td><td><span className={`sep-chip ${TONE[r.status]}`}>{r.statusText||STATUS_TEXT[r.status]}</span></td><td>{r.with||'—'}</td>
    <td><button type="button" className="sep-btn small" aria-label={`Open ${r.no}`} onClick={()=>onOpen(r.id)}>{r.canDecide?'Approve / Reject':'Open'}</button></td></tr>)}</tbody></table>
   {loaded&&!shown.length&&<p className="sep-dim">{list.length?'No separations match.':'No separation yet.'}</p>}</div></>;
}

function Approvers({grant}:{grant:string}){
 const[sites,setSites]=useState<{id:string;name:string;office:boolean;route:Record<string,string[]>}[]|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;void api<{sites:NonNullable<typeof sites>}>(grant,'separations?view=route').then(r=>{if(live)setSites(r.sites);}).catch(e=>{if(live)setError((e as Error).message);});return()=>{live=false;};},[grant]);
 return <><h2>Approvers by location</h2><p className="sep-dim">A separation goes the same five steps as an employee transfer. The approvers are changed in one place: Approval Master › Employee Transfer.</p>{error&&<p className="error" role="alert">{error}</p>}
  {!sites?!error&&<p role="status">Reading the approvers…</p>:<div className="table-scroll"><table className="sep-table" data-smart-print-list="separation-approvers"><thead><tr><th>Location</th>{STEPS.map(s=><th key={s.key}>{s.name}</th>)}</tr></thead>
   <tbody>{sites.map(s=><tr key={s.id}><td><b>{s.name}</b></td>{STEPS.map(({key})=>{const who=s.route[key]||[];return <td key={key}>{who.join(', ')||(s.office&&['siteHr','pm'].includes(key)?<span className="sep-dim">Not needed</span>:s.office&&key==='rhr'?'Either Regional HR':<span className="sep-err">Not set</span>)}</td>;})}</tr>)}</tbody></table></div>}</>;
}

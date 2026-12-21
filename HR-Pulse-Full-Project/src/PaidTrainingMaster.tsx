import {useEffect,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {GraduationCap,Plus,RefreshCw,Search} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel,dmy} from './MasterParts';
import './shift-master.css';
import {siteNameChoices} from './offeredSites';

/* Paid Training Master (owner, 1 Dec 2026): a Paid Training form for drivers and operators, the employee taken from
   Employee Master by Employee ID. The server counts the days and the amount (server/paid-training.mjs).
   Rebuilt 12 Dec 2026 (owner: "rebuild all this 4 tabs"): totals on top, month / site / search filters, the 16 columns
   grouped into a list that needs no sideways scrolling, a total line, and the form and Cancel in a side panel.
   What is sent to the server and the rules are unchanged. */
type Form={id:string;employeeId:string;name:string;site:string;department:string;designation:string;trainingType:string;vehicle:string;trainer:string;
 fromDate:string;toDate:string;days:number;rate:number;amount:number;remarks:string;addedBy:string;addedAt:string;cancelledBy:string;cancelledAt:string|null;cancelReason:string};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string;driverOrOperator:boolean};
const TYPES=['Induction','New vehicle / equipment','Refresher','Safety','Other'];
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const rupees=(value:number)=>'₹'+value.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const iso=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const daysOf=(from:string,to:string)=>iso(from)&&iso(to)&&to>=from?Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1:0;
const blank={trainingType:'',vehicle:'',trainer:'',fromDate:'',toDate:'',rate:'',remarks:''};
const monthName=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const monthEnd=(month:string)=>`${month}-${String(new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()).padStart(2,'0')}`;
/** The months (YYYY-MM) a training touches, first to last. */
export function trainingMonths(from:string,to:string){
 const out:string[]=[];if(!iso(from)||!iso(to)||to<from)return out;
 for(let y=Number(from.slice(0,4)),m=Number(from.slice(5,7));`${y}-${String(m).padStart(2,'0')}`<=to.slice(0,7)&&out.length<120;m===12?(y++,m=1):m++)out.push(`${y}-${String(m).padStart(2,'0')}`);
 return out;
}
/** The days of a training that fall inside a month (the whole training when no month is chosen). */
export function daysInMonth(form:Pick<Form,'fromDate'|'toDate'|'days'>,month:string){
 if(!month)return form.days;
 const from=form.fromDate>`${month}-01`?form.fromDate:`${month}-01`,to=form.toDate<monthEnd(month)?form.toDate:monthEnd(month);
 return daysOf(from,to);
}
const COLUMNS=[['Employee','name'],['Site / office','site'],['Training','trainingType'],['Trainer','trainer'],['From','fromDate'],['To','toDate'],['Days','days'],['Rate / day','rate'],['Amount','amount'],['Added by','addedBy']] as const;
const NUMBERS=['days','rate','amount'];

export default function PaidTrainingMaster({grant}:{grant:string}){
 const[forms,setForms]=useState<Form[]>([]),[today,setToday]=useState(''),[showCancelled,setShowCancelled]=useState(false);
 const[month,setMonth]=useState(''),[site,setSite]=useState(''),[query,setQuery]=useState('');
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[panelError,setPanelError]=useState('');
 const[adding,setAdding]=useState(false),[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null);
 const[draft,setDraft]=useState(blank);
 const[cancelling,setCancelling]=useState<Form|null>(null),[cancelReason,setCancelReason]=useState('');
 const set=(key:keyof typeof blank)=>(event:{target:{value:string}})=>setDraft(current=>({...current,[key]:event.target.value}));
 async function load(cancelled=showCancelled){
  setLoading(true);setError('');
  try{const result=await api<{forms:Form[];today:string}>(grant,'paid-trainings'+(cancelled?'?cancelled=1':''));setForms(result.forms);setToday(result.today);}
  catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load(showCancelled);},[grant,showCancelled]);
 async function search(event:FormEvent){
  event.preventDefault();
  const text=find.trim();
  if(text.length<2){setPanelError('Type an Employee ID or at least two letters of the name.');return;}
  setBusy(true);setPanelError('');setPicked(null);
  try{setPeople((await api<{employees:Person[]}>(grant,'paid-trainings?find='+encodeURIComponent(text))).employees);}
  catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 const closeAdd=()=>{setAdding(false);setPicked(null);setPeople(null);setFind('');setDraft(blank);setPanelError('');};
 const days=daysOf(draft.fromDate,draft.toDate),rate=Number(draft.rate),amount=days&&rate>0?Math.round(days*rate*100)/100:0;
 async function add(event:FormEvent){
  event.preventDefault();
  if(!picked||busy)return;
  setBusy(true);setPanelError('');setError('');setMessage('');
  try{
   const result=await api<{name:string;employeeId:string;fromDate:string;toDate:string;days:number;amount:number}>(grant,'paid-trainings','POST',{employeeId:picked.employeeId,...draft,rate});
   setMessage(`Paid training saved for ${result.name} (${result.employeeId}): ${dmy(result.fromDate)} to ${dmy(result.toDate)}, ${result.days} day${result.days===1?'':'s'}, ${rupees(result.amount)}.`);
   closeAdd();
   await load();
  }catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 async function cancel(){
  if(!cancelling||busy)return;
  setBusy(true);setPanelError('');setError('');setMessage('');
  try{
   await api(grant,`paid-trainings/${cancelling.id}/cancel`,'POST',{reason:cancelReason});
   setMessage(`The paid training of ${cancelling.name} (${cancelling.employeeId}) from ${dmy(cancelling.fromDate)} is cancelled. It stays under With cancelled.`);
   setCancelling(null);setCancelReason('');
   await load();
  }catch(e){setPanelError((e as Error).message);}finally{setBusy(false);}
 }
 const months=[...new Set(forms.flatMap(form=>trainingMonths(form.fromDate,form.toDate)))].sort().reverse();
 const sites=[...new Set(forms.map(form=>form.site).filter(Boolean))].sort();
 const needle=query.trim().toLowerCase();
 const shown=forms.filter(form=>(!month||daysInMonth(form,month)>0)&&(!site||form.site===site)
  &&matchesSmartSearch(needle,form.employeeId,form.name,form.trainer,form.vehicle,form.designation));
 /* With a month chosen the days and amount are the part inside that month, as Payroll Processing takes them. */
 const part=(form:Form)=>{const d=daysInMonth(form,month);return {days:d,amount:month?Math.round(d*form.rate*100)/100:form.amount};};
 const active=shown.filter(form=>!form.cancelledAt);
 const totalDays=active.reduce((sum,form)=>sum+part(form).days,0),total=Math.round(active.reduce((sum,form)=>sum+part(form).amount,0)*100)/100;
 const{sorted,sort,onSort}=useTableSort(shown,(form:Form,key:string)=>key==='days'?part(form).days:key==='amount'?part(form).amount:form[key as keyof Form]);
 return <section className="shift-master" aria-labelledby="paid-training-title">
  <div className="shift-title"><span className="shift-icon"><GraduationCap/></span><div><small>MASTER CONFIGURATION</small><h1 id="paid-training-title">Paid Training Master</h1>
   <p>The Paid Training form for drivers and operators: who was trained, on what, by whom, the dates and the rate per day. Days and amount are counted by the system and added to Payroll Processing of each month the training covers.</p></div></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="mp-kpis" aria-label="Totals of the lines shown">
   <div className="mp-kpi"><span>Training forms</span><strong>{loading?'…':active.length.toLocaleString('en-IN')}</strong></div>
   <div className="mp-kpi"><span>Training days{month?` in ${monthName(month)}`:''}</span><strong>{loading?'…':totalDays.toLocaleString('en-IN')}</strong></div>
   <div className="mp-kpi"><span>Amount{month?` in ${monthName(month)}`:''}</span><strong>{loading?'…':rupees(total)}</strong></div></div>
  <div className="mp-bar"><label>Month<select aria-label="Month" value={month} onChange={event=>setMonth(event.target.value)}><option value="">All months</option>{months.map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></label>
   <label>Site<select aria-label="Site" value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{siteNameChoices(sites,site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <input type="search" aria-label="Search the paid training list" data-smart-search placeholder="Search ID, name or trainer" value={query} onChange={event=>setQuery(event.target.value)}/>
   <Pills label="Show" options={[{value:'active',label:'Active'},{value:'all',label:'With cancelled'}]} value={showCancelled?'all':'active'} onChange={value=>setShowCancelled(value==='all')}/>
   <span className="mp-grow"/>
   <button type="button" className="shift-refresh" style={{marginLeft:0}} aria-label="Refresh the paid training list" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={18}/></button>
   <button type="button" className="primary mp-add" disabled={busy} onClick={()=>{setMessage('');setError('');setPanelError('');setAdding(true);}}><Plus size={17}/>New Paid Training form</button></div>
  <section className="mp-card"><h2>Paid training forms</h2>
   <div className="table-scroll" role="region" aria-label="Paid training list" tabIndex={0}><table className="mp-table">
    <thead><tr>{COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" className={NUMBERS.includes(key)?'mp-num':undefined} label={label} sortKey={key} sort={sort} onSort={onSort}/>)}<th scope="col" className="row-action-heading">Actions</th></tr></thead>
    <tbody>{sorted.map(form=>{const p=part(form);return <tr key={form.id} className={form.cancelledAt?'mp-off':''}>
     <td className="mp-who"><strong>{form.name}</strong><span><span>{form.employeeId}</span>{form.designation?` · ${form.designation}`:''}</span></td>
     <td>{form.site}</td>
     <td className="mp-who"><span style={{color:'inherit',fontSize:'inherit'}}>{form.trainingType}</span><span>{form.vehicle||'—'}{form.remarks?` · ${form.remarks}`:''}</span></td>
     <td>{form.trainer}</td><td>{dmy(form.fromDate)}</td><td>{dmy(form.toDate)}</td>
     <td className="mp-num">{p.days}{month&&p.days!==form.days&&<div className="mp-dim">of {form.days}</div>}</td><td className="mp-num">{rupees(form.rate)}</td>
     <td className="mp-num"><strong>{rupees(p.amount)}</strong>{month&&p.amount!==form.amount&&<div className="mp-dim">of {rupees(form.amount)}</div>}</td>
     <td>{form.addedBy}<div className="mp-dim">{when(form.addedAt)}</div></td>
     <td>{form.cancelledAt?<><span className="mp-chip warn">Cancelled</span><div className="mp-dim">{form.cancelReason}</div><div className="mp-dim">by {form.cancelledBy}, {when(form.cancelledAt)}</div></>
      :<div className="mp-acts"><button type="button" className="shift-remove" disabled={busy} aria-label={`Cancel the paid training of ${form.name}`} onClick={()=>{setCancelling(form);setCancelReason('');setPanelError('');setMessage('');setError('');}}>Cancel</button></div>}</td>
    </tr>;})}</tbody>
    {active.length>0&&<tfoot><tr><td colSpan={6}>Total of the lines shown{showCancelled?' (cancelled forms left out)':''}</td><td className="mp-num">{totalDays}</td><td/><td className="mp-num">{rupees(total)}</td><td colSpan={2}/></tr></tfoot>}
   </table>{!loading&&!forms.length&&<p className="shift-help">No paid training form yet.</p>}
   {!loading&&forms.length>0&&!shown.length&&<p className="mp-empty">No form matches the filters.</p>}</div>
   <p className="shift-footnote">Only drivers and operators are taken (staff titles such as Driver Trainer or Data Entry OP are not). Two trainings of one person cannot overlap; a form is never deleted, only cancelled with a reason.</p>
  </section>

  {adding&&<SidePanel title="New Paid Training form" busy={busy} onClose={closeAdd}>
   <ol className="mp-steps"><li className={picked?'':'on'}>1 Find employee</li><li aria-hidden="true">›</li><li className={picked?'on':''}>2 Training details</li></ol>
   {!picked&&<><form onSubmit={search} aria-label="Find driver or operator in Employee Master"><div className="shift-fields">
     <label className="mp-full">Employee ID or name<input value={find} maxLength={100} disabled={busy} autoFocus placeholder="CMLL1234 or name" onChange={event=>setFind(event.target.value)}/></label>
    </div><button className="primary shift-add" disabled={busy||find.trim().length<2}><Search size={16}/> Find in Employee Master</button></form>
    {people&&!people.length&&<p className="shift-help">No employee of Employee Master matches. Check the Employee ID.</p>}
    {people&&people.length>0&&<ul className="mp-found" aria-label="Employees found">{people.map(person=>{
     const blocked=!person.driverOrOperator?'Not a driver or operator':person.status==='LEFT'?'Has left':'';
     return <li key={person.employeeId+person.name} className={blocked?'mp-no':''}><span><strong>{person.employeeId}</strong> {person.name} · {person.site} · {person.designation||'—'}</span>{blocked
      ?<em>({blocked})</em>
      :<button type="button" className="shift-pick" disabled={busy} aria-label={`Select ${person.name} (${person.employeeId})`} onClick={()=>{setPicked(person);setPanelError('');setDraft(current=>({...current,fromDate:current.fromDate||today,toDate:current.toDate||today}));}}>Select</button>}</li>;
    })}</ul>}</>}
   {picked&&<form onSubmit={add} aria-label="Paid Training form"><fieldset disabled={busy}>
    <p className="mp-picked"><span><strong>{picked.employeeId}</strong> {picked.name}<br/><span className="mp-dim">{picked.site} · {picked.department||'—'} · {picked.designation||'—'}</span></span>
     <button type="button" className="mp-ghost mp-small" disabled={busy} onClick={()=>setPicked(null)}>Choose another</button></p>
    <div className="shift-fields">
     <label>Training type<select required value={draft.trainingType} onChange={set('trainingType')}><option value="">Choose…</option>{TYPES.map(type=><option key={type}>{type}</option>)}</select></label>
     <label>Vehicle / equipment<input maxLength={100} value={draft.vehicle} placeholder="Dumper, Excavator, Dozer…" onChange={set('vehicle')}/></label>
     <label className="mp-full">Trainer<input required minLength={2} maxLength={100} value={draft.trainer} placeholder="Trainer's name" onChange={set('trainer')}/></label>
     <label>From<input type="date" required value={draft.fromDate} onChange={set('fromDate')}/></label>
     <label>To<input type="date" required min={draft.fromDate||undefined} value={draft.toDate} onChange={set('toDate')}/></label>
     <label className="mp-full">Rate per day (₹)<input type="number" required min={0.01} max={10000} step={0.01} inputMode="decimal" value={draft.rate} onChange={set('rate')}/></label>
     <p className={`mp-calc${days?'':' bad'}`} aria-live="polite">{days?`${days} day${days===1?'':'s'}`:'Choose the dates'}{amount?` · Amount ${rupees(amount)}`:''}</p>
     <label className="mp-full">Remarks<input maxLength={500} value={draft.remarks} placeholder="Optional" onChange={set('remarks')}/></label>
    </div>
    <div className="mp-foot"><button className="primary shift-add" disabled={busy||!draft.trainingType||draft.trainer.trim().length<2||!days||!(rate>0)}><Plus size={16}/> Save Paid Training form</button>
     <button type="button" className="mp-ghost" disabled={busy} onClick={closeAdd}>Cancel</button></div>
   </fieldset></form>}
   {panelError&&<p className="error" role="alert">{panelError}</p>}
  </SidePanel>}

  {cancelling&&<SidePanel title="Cancel paid training" sub={`${cancelling.name} (${cancelling.employeeId})`} busy={busy} onClose={()=>setCancelling(null)}>
   <p className="mp-calc bad">Cancel the paid training of {cancelling.name} ({cancelling.employeeId}), {dmy(cancelling.fromDate)} to {dmy(cancelling.toDate)}, {rupees(cancelling.amount)}? The form is kept under With cancelled.</p>
   <div className="shift-fields" style={{marginTop:14}}><label className="mp-full">Why<input value={cancelReason} maxLength={500} disabled={busy} autoFocus onChange={event=>setCancelReason(event.target.value)} placeholder="Reason for cancelling"/></label></div>
   {panelError&&<p className="error" role="alert">{panelError}</p>}
   <div className="mp-foot"><button type="button" className="primary shift-add mp-danger-fill" disabled={busy||cancelReason.trim().length<5} onClick={()=>void cancel()}>{busy?'Cancelling…':'Confirm cancel'}</button>
    <button type="button" className="mp-ghost" disabled={busy} onClick={()=>setCancelling(null)}>Keep it</button></div>
  </SidePanel>}
 </section>;
}

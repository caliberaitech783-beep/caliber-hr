import {useEffect,useState,type FormEvent} from 'react';
import {GraduationCap,Plus,RefreshCw,Search} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';

/* Paid Training Master (owner, 1 Dec 2026): a Paid Training form for drivers and operators, the employee taken from
   Employee Master by Employee ID. The server counts the days and the amount (server/paid-training.mjs). */
type Form={id:string;employeeId:string;name:string;site:string;department:string;designation:string;trainingType:string;vehicle:string;trainer:string;
 fromDate:string;toDate:string;days:number;rate:number;amount:number;remarks:string;addedBy:string;addedAt:string;cancelledBy:string;cancelledAt:string|null;cancelReason:string};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string;driverOrOperator:boolean};
const TYPES=['Induction','New vehicle / equipment','Refresher','Safety','Other'];
const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'';
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const rupees=(value:number)=>'₹'+value.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const daysOf=(from:string,to:string)=>/^\d{4}-\d{2}-\d{2}$/.test(from)&&/^\d{4}-\d{2}-\d{2}$/.test(to)&&to>=from?Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1:0;
const SORT_COLUMNS:Record<string,keyof Form>={'Employee ID':'employeeId',Name:'name','Site / office':'site',Designation:'designation','Training type':'trainingType',
 'Vehicle / equipment':'vehicle',Trainer:'trainer',From:'fromDate',To:'toDate',Days:'days','Rate / day':'rate',Amount:'amount','Added by':'addedBy'};
const sortValue=(form:Form,key:string)=>form[key as keyof Form];
const blank={trainingType:'',vehicle:'',trainer:'',fromDate:'',toDate:'',rate:'',remarks:''};

export default function PaidTrainingMaster({grant}:{grant:string}){
 const[forms,setForms]=useState<Form[]>([]),[today,setToday]=useState(''),[showCancelled,setShowCancelled]=useState(false);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null);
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
  if(text.length<2){setError('Type an Employee ID or at least two letters of the name.');return;}
  setBusy(true);setError('');setMessage('');setPicked(null);
  try{setPeople((await api<{employees:Person[]}>(grant,'paid-trainings?find='+encodeURIComponent(text))).employees);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const days=daysOf(draft.fromDate,draft.toDate),rate=Number(draft.rate),amount=days&&rate>0?Math.round(days*rate*100)/100:0;
 async function add(event:FormEvent){
  event.preventDefault();
  if(!picked||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await api<{name:string;employeeId:string;fromDate:string;toDate:string;days:number;amount:number}>(grant,'paid-trainings','POST',{employeeId:picked.employeeId,...draft,rate});
   setMessage(`Paid training saved for ${result.name} (${result.employeeId}): ${dmy(result.fromDate)} to ${dmy(result.toDate)}, ${result.days} day${result.days===1?'':'s'}, ${rupees(result.amount)}.`);
   setPicked(null);setPeople(null);setFind('');setDraft(blank);
   await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function cancel(){
  if(!cancelling||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   await api(grant,`paid-trainings/${cancelling.id}/cancel`,'POST',{reason:cancelReason});
   setMessage(`The paid training of ${cancelling.name} (${cancelling.employeeId}) from ${dmy(cancelling.fromDate)} is cancelled. It stays under Show cancelled.`);
   setCancelling(null);setCancelReason('');
   await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const active=forms.filter(form=>!form.cancelledAt);
 const total=active.reduce((sum,form)=>sum+form.amount,0);
 const{sorted,sort,onSort}=useTableSort(forms,sortValue);
 return <section className="shift-master" aria-labelledby="paid-training-title">
  <div className="shift-title"><span className="shift-icon"><GraduationCap/></span><div><small>MASTER CONFIGURATION</small><h1 id="paid-training-title">Paid Training Master</h1>
   <p>The Paid Training form for drivers and operators: who was trained, on what, by whom, the dates and the rate per day. Days and amount are counted by the system and added to Payroll Processing of each month the training covers.</p></div></div>
  <div className="shift-site"><span>{loading?'Loading…':`${active.length.toLocaleString('en-IN')} training form${active.length===1?'':'s'} · ${rupees(total)}`}</span>
   <label className="shift-check"><input type="checkbox" checked={showCancelled} onChange={event=>setShowCancelled(event.target.checked)}/> Show cancelled</label>
   <button type="button" className="shift-refresh" aria-label="Refresh the paid training list" disabled={loading||busy} onClick={()=>void load()}><RefreshCw/></button></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="shift-grid">
   <section className="shift-card"><h2>Paid training forms</h2>
    <div className="table-scroll" role="region" aria-label="Paid training list" tabIndex={0}><table>
     <thead><tr>{['Sr. No.','Employee ID','Name','Site / office','Designation','Training type','Vehicle / equipment','Trainer','From','To','Days','Rate / day','Amount','Remarks','Added by','Actions'].map(heading=>SORT_COLUMNS[heading]
      ?<SortableHeader key={heading} scope="col" label={heading} sortKey={SORT_COLUMNS[heading]} sort={sort} onSort={onSort}/>
      :<th key={heading} scope="col">{heading}</th>)}</tr></thead>
     <tbody>{sorted.map((form,index)=><tr key={form.id}>
      <td>{index+1}</td><td>{form.employeeId}</td><td>{form.name}</td><td>{form.site}</td><td>{form.designation}</td><td>{form.trainingType}</td><td>{form.vehicle||'—'}</td><td>{form.trainer}</td>
      <td>{dmy(form.fromDate)}</td><td>{dmy(form.toDate)}</td><td>{form.days}</td><td>{rupees(form.rate)}</td><td>{rupees(form.amount)}</td>
      <td>{form.remarks||'—'}{form.cancelledAt&&<><br/><small>Cancelled: {form.cancelReason}</small></>}</td>
      <td>{form.addedBy}<br/><small>{when(form.addedAt)}</small>{form.cancelledAt&&<><br/><small>Cancelled by {form.cancelledBy}, {when(form.cancelledAt)}</small></>}</td>
      <td>{form.cancelledAt?'Cancelled':<button type="button" className="shift-remove" disabled={busy} aria-label={`Cancel the paid training of ${form.name}`} onClick={()=>{setCancelling(form);setCancelReason('');setMessage('');setError('');}}>Cancel</button>}</td>
     </tr>)}</tbody>
    </table>{!loading&&!forms.length&&<p className="shift-help">No paid training form yet.</p>}</div>
    {cancelling&&<div className="shift-confirm" role="alert">
     <p>Cancel the paid training of {cancelling.name} ({cancelling.employeeId}), {dmy(cancelling.fromDate)} to {dmy(cancelling.toDate)}, {rupees(cancelling.amount)}? The form is kept under Show cancelled.</p>
     <label>Why<input value={cancelReason} maxLength={500} disabled={busy} onChange={event=>setCancelReason(event.target.value)} placeholder="Reason for cancelling"/></label>
     <button type="button" disabled={busy||cancelReason.trim().length<5} onClick={()=>void cancel()}>{busy?'Cancelling…':'Confirm cancel'}</button>
     <button type="button" disabled={busy} onClick={()=>setCancelling(null)}>Keep it</button>
    </div>}
   </section>
   <section className="shift-card"><h2>New Paid Training form</h2>
    <form onSubmit={search} aria-label="Find driver or operator in Employee Master"><div className="shift-fields">
     <label>Employee ID or name<input value={find} maxLength={100} disabled={busy} placeholder="CMLL1234 or name" onChange={event=>setFind(event.target.value)}/></label>
    </div><button className="primary shift-add" disabled={busy||find.trim().length<2}><Search/> Find in Employee Master</button></form>
    {people&&!people.length&&<p className="shift-help">No employee of Employee Master matches. Check the Employee ID.</p>}
    {people&&people.length>0&&!picked&&<ul className="shift-help" aria-label="Employees found">{people.map(person=>{
     const blocked=!person.driverOrOperator?'Not a driver or operator':person.status==='LEFT'?'Has left':'';
     return <li key={person.employeeId+person.name}><strong>{person.employeeId}</strong> {person.name} · {person.site} · {person.designation||'—'} {blocked
      ?<em>({blocked})</em>
      :<button type="button" className="shift-pick" disabled={busy} aria-label={`Select ${person.name} (${person.employeeId})`} onClick={()=>{setPicked(person);setError('');setDraft(current=>({...current,fromDate:current.fromDate||today,toDate:current.toDate||today}));}}>Select</button>}</li>;
    })}</ul>}
    {picked&&<form onSubmit={add} aria-label="Paid Training form"><fieldset disabled={busy}>
     <p className="shift-help"><strong>{picked.employeeId}</strong> {picked.name}<br/>{picked.site} · {picked.department||'—'} · {picked.designation||'—'}</p>
     <div className="shift-fields">
      <label>Training type<select required value={draft.trainingType} onChange={set('trainingType')}><option value="">Choose…</option>{TYPES.map(type=><option key={type}>{type}</option>)}</select></label>
      <label>Vehicle / equipment<input maxLength={100} value={draft.vehicle} placeholder="Dumper, Excavator, Dozer…" onChange={set('vehicle')}/></label>
      <label>Trainer<input required minLength={2} maxLength={100} value={draft.trainer} placeholder="Trainer's name" onChange={set('trainer')}/></label>
      <label>From<input type="date" required value={draft.fromDate} onChange={set('fromDate')}/></label>
      <label>To<input type="date" required min={draft.fromDate||undefined} value={draft.toDate} onChange={set('toDate')}/></label>
      <label>Rate per day (₹)<input type="number" required min={0.01} max={10000} step={0.01} inputMode="decimal" value={draft.rate} onChange={set('rate')}/></label>
      <label>Remarks<input maxLength={500} value={draft.remarks} placeholder="Optional" onChange={set('remarks')}/></label>
     </div>
     <p className="shift-help" aria-live="polite">{days?`${days} day${days===1?'':'s'}`:'Choose the dates'}{amount?` · Amount ${rupees(amount)}`:''}</p>
     <button className="primary shift-add" disabled={busy||!draft.trainingType||draft.trainer.trim().length<2||!days||!(rate>0)}><Plus/> Save Paid Training form</button>
     <button type="button" className="shift-remove shift-other" disabled={busy} onClick={()=>setPicked(null)}>Choose another</button>
    </fieldset></form>}
    <p className="shift-help">Only drivers and operators are taken (staff titles such as Driver Trainer or Data Entry OP are not). Two trainings of one person cannot overlap; a form is never deleted, only cancelled with a reason.</p>
   </section>
  </div>
 </section>;
}

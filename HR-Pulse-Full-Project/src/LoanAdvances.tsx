import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Landmark,Plus,RefreshCw,Search,Upload} from 'lucide-react';
import {api} from './api';
import LoanImport from './LoanImport';
import {monthText} from './loanExcel';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';

/* Payroll Management › Loan and Advances (owner, 1 Dec 2026). Loans, advances and salary advances of Employee Master;
   the server keeps the schedule (server/loans.mjs) and Payroll Processing deducts each month's due. */
type Line={month:string;amount:number;status:'Recovered'|'Not recovered'|'Due'|'Foreclosure'|'Skipped';balance:number;sources?:string[]};
/** A month the Directors allowed by OTP to deduct nothing (loan skip, 6 Dec 2026). */
type Skip={month:string;reason:string;by:string;approvedBy:string;at:string;removedAt?:string;removedBy?:string;removeReason?:string};
type SkipRequest={id:string;months:string[];reason:string;requestedBy:string;requestedName:string;expiresAt:string};
type Schedule={lines:Line[];recovered:number;pending:number;next:Line|null;status:string;endMonth:string;recoveredCount:number;remainingCount:number;emiNow:number};
type Recovery={id:string;month:string;amount:number;source:string;ref:string;note:string;addedBy:string;addedAt:string;removedBy:string;removedAt:string|null;removeReason:string};
type Plan={startedAt?:string;from:string;emi:number;reason:string;by:string;at:string};
type Foreclosure={month:string;mode:string;ref:string;amount:number;by:string;at:string};
type Loan={id:string;employeeId:string;name:string;site:string;department:string;designation:string;type:string;purpose:string;sanctionDate:string;issueDate:string;
 amount:number;startMonth:string;instalments:number;emi:number;firstPart:number;plan:Plan[];foreclosure:Foreclosure|null;remarks:string;addedBy:string;addedAt:string;
 cancelledBy:string;cancelledAt:string|null;cancelReason:string;recoveries:Recovery[];schedule:Schedule;skips?:Skip[];skipRequest?:SkipRequest|null};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string};
type Row=Loan&{emiNow:number;recovered:number;pending:number;nextDue:string;endMonth:string;status:string;monthAmount:number};

const TYPES=['Loan','Advance','Salary Advance'];
export {monthText};
const addMonth=(ym:string,k:number)=>{let[y,m]=ym.split('-').map(Number);m+=k;y+=Math.floor((m-1)/12);m=((m-1)%12+12)%12+1;return `${y}-${String(m).padStart(2,'0')}`;};
const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'';
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const rupees=(value:number)=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:0,maximumFractionDigits:2});
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const SORT_COLUMNS:Record<string,keyof Row>={Type:'type','Employee ID':'employeeId',Name:'name','Site / office':'site',Purpose:'purpose','Issue date':'issueDate',
 Amount:'amount','EMI now':'emiNow',Recovered:'recovered',Pending:'pending','Next due':'nextDue','Ends':'endMonth',Status:'status','Month deduction':'monthAmount'};
/** The schedule line of a month with something to deduct or deducted (Due, Foreclosure or Recovered), if any. */
const lineOf=(loan:Loan,month:string)=>month?loan.schedule.lines.find(l=>l.month===month&&l.amount>0)??null:null;
const sortValue=(row:Row,key:string)=>row[key as keyof Row] as string|number;
const blank={type:'Loan',purpose:'',sanctionDate:'',issueDate:'',amount:'',instalments:'',emi:'',startMonth:'',months:'1',firstPart:'',remarks:''};

/** What the new entry will recover, as the server will count it (shown before saving). */
export function newEntryPlan(draft:typeof blank):{text:string;error:string}{
 const amount=Number(draft.amount);
 if(!(amount>0)||!draft.startMonth) return {text:'',error:''};
 if(draft.type==='Salary Advance'&&draft.months!=='N'){
  if(draft.months==='1') return {text:`${monthText(draft.startMonth)}: ${rupees(amount)} (whole advance in one month)`,error:''};
  const first=Number(draft.firstPart);
  if(!(first>0)||first>=amount) return {text:'',error:`First month's part must be more than ₹0 and less than ${rupees(amount)}.`};
  return {text:`${monthText(draft.startMonth)}: ${rupees(first)} · ${monthText(addMonth(draft.startMonth,1))}: ${rupees(round(amount-first))} (rest)`,error:''};
 }
 const n=Number(draft.instalments);
 if(!Number.isInteger(n)||n<1) return {text:'',error:''};
 const emi=Number(draft.emi)||Math.ceil(amount/n*100)/100;
 if(emi>amount) return {text:'',error:'The EMI cannot be more than the amount.'};
 const count=Math.ceil(round(amount/emi*100)/100-1e-9),last=round(amount-emi*(count-1));
 return {text:`${count} instalment${count===1?'':'s'} of ${rupees(emi)}${last!==emi?` (last ${rupees(last)})`:''}, ${monthText(draft.startMonth)} to ${monthText(addMonth(draft.startMonth,count-1))}`,error:''};
}

type Draft=typeof blank;
/** The entry's fields, for New entry and Edit. With lockMoney, type, amount, first month and instalments are shown but not changed. */
function EntryFields({draft,set,lockMoney=false}:{draft:Draft;set:(key:keyof Draft)=>(event:{target:{value:string}})=>void;lockMoney?:boolean}){
 return <div className="shift-fields">
   <label>Type<select value={draft.type} disabled={lockMoney} onChange={set('type')}>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
   <label>Purpose<input maxLength={200} value={draft.purpose} placeholder="Medical, marriage, house repair…" onChange={set('purpose')}/></label>
   <label>Sanction date<input type="date" required value={draft.sanctionDate} onChange={set('sanctionDate')}/></label>
   <label>Issue (disbursement) date<input type="date" required min={draft.sanctionDate||undefined} value={draft.issueDate} onChange={set('issueDate')}/></label>
   <label>Amount (₹)<input type="number" required min={0.01} step={0.01} inputMode="decimal" value={draft.amount} disabled={lockMoney} onChange={set('amount')}/></label>
   <label>First deduction month<input type="month" required value={draft.startMonth} disabled={lockMoney} onChange={set('startMonth')}/></label>
   {draft.type==='Salary Advance'&&draft.months!=='N'?<>
    <label>Recover in<select value={draft.months} disabled={lockMoney} onChange={set('months')}><option value="1">1 month</option><option value="2">2 months</option><option value="N">More months (EMI)</option></select></label>
    {draft.months==='2'&&<label>First month's part (₹)<input type="number" required min={0.01} step={0.01} value={draft.firstPart} disabled={lockMoney} onChange={set('firstPart')}/></label>}
   </>:<>
    {draft.type==='Salary Advance'&&<label>Recover in<select value={draft.months} disabled={lockMoney} onChange={set('months')}><option value="1">1 month</option><option value="2">2 months</option><option value="N">More months (EMI)</option></select></label>}
    <label>No. of instalments<input type="number" required min={1} max={120} step={1} value={draft.instalments} disabled={lockMoney} onChange={set('instalments')}/></label>
    <label>Instalment / EMI (₹)<input type="number" min={0.01} step={0.01} value={draft.emi} placeholder="auto = amount ÷ instalments" disabled={lockMoney} onChange={set('emi')}/></label>
   </>}
   <label>Remarks<input maxLength={500} value={draft.remarks} placeholder="Optional" onChange={set('remarks')}/></label>
  </div>;
}
/** What the server takes for an entry (New entry and Edit). */
const entryBody=(draft:Draft)=>({type:draft.type,purpose:draft.purpose,sanctionDate:draft.sanctionDate,issueDate:draft.issueDate,amount:Number(draft.amount),
 startMonth:draft.startMonth,remarks:draft.remarks,...(draft.type==='Salary Advance'&&draft.months!=='N'?{months:Number(draft.months),...(draft.months==='2'?{firstPart:Number(draft.firstPart)}:{})}
  :{...(draft.type==='Salary Advance'?{months:'N'}:{}),instalments:Number(draft.instalments),emi:draft.emi?Number(draft.emi):''})});
/** A saved entry as the form shows it. */
export const draftOf=(loan:{type:string;purpose:string;sanctionDate:string;issueDate:string;amount:number;startMonth:string;instalments:number;emi:number;firstPart:number;remarks:string}):Draft=>{
 const split=isSplit(loan);
 return {type:loan.type,purpose:loan.purpose,sanctionDate:loan.sanctionDate,issueDate:loan.issueDate,amount:String(loan.amount),instalments:String(loan.instalments),
  emi:split?'':String(loan.emi),startMonth:loan.startMonth,months:loan.type!=='Salary Advance'?'1':!split?'N':loan.firstPart<loan.amount?'2':'1',
  firstPart:split&&loan.firstPart<loan.amount?String(loan.firstPart):'',remarks:loan.remarks};
};
/** A salary advance of 1 or 2 months (a part and the rest); others run at an EMI (server: splitAdvance). */
export const isSplit=(loan:{type:string;instalments:number})=>loan.type==='Salary Advance'&&Number(loan.instalments||0)<=2;
type Panel=null|'start'|'edit'|'emi'|'foreclose'|'undo'|'recover'|'cancel'|'skip';
/** The months a skip can be asked for: the schedule's Due months from last month, at most six ahead (server: checkSkip). */
export const skipChoices=(lines:Line[],current:string)=>lines.filter(l=>l.status==='Due'&&l.amount>0&&l.month>=addMonth(current,-1)&&l.month<=addMonth(current,6)).map(l=>l.month);
export default function LoanAdvances({grant}:{grant:string}){
 const[loans,setLoans]=useState<Loan[]>([]),[today,setToday]=useState(''),[showCancelled,setShowCancelled]=useState(false);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[typeFilter,setTypeFilter]=useState(''),[statusFilter,setStatusFilter]=useState(''),[query,setQuery]=useState('');
 // Month (owner, 3 Dec 2026: "add month selector in loan and advances too"): blank lists every line; a month lists the
 // lines with a deduction in it and shows that month's amount.
 const[monthFilter,setMonthFilter]=useState('');
 const[openId,setOpenId]=useState<string|null>(null),[panel,setPanel]=useState<Panel>(null),[act,setAct]=useState<Record<string,string>>({});
 const[importing,setImporting]=useState(false),[adding,setAdding]=useState(false),[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null);
 const[draft,setDraft]=useState(blank),[editDraft,setEditDraft]=useState(blank);
 const actionDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  if(panel!=='edit'&&panel!=='start')return;
  const dialog=actionDialog.current;
  if(!dialog)return;
  if(typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();
  else dialog.open=true;
 },[panel,openId]);
 const set=(key:keyof typeof blank)=>(event:{target:{value:string}})=>setDraft(current=>({...current,[key]:event.target.value}));
 const setE=(key:keyof Draft)=>(event:{target:{value:string}})=>setEditDraft(current=>({...current,[key]:event.target.value}));
 const setA=(key:string)=>(event:{target:{value:string}})=>setAct(current=>({...current,[key]:event.target.value}));
 async function load(cancelled=showCancelled){
  setLoading(true);
  try{const result=await api<{loans:Loan[];today:string}>(grant,'loans'+(cancelled?'?cancelled=1':''));setLoans(result.loans);setToday(result.today);}
  catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load(showCancelled);},[grant,showCancelled]);
 const current=today.slice(0,7);
 const rows:Row[]=useMemo(()=>loans.map(loan=>({...loan,emiNow:isSplit(loan)?loan.firstPart:loan.schedule.emiNow,recovered:loan.schedule.recovered,
  pending:loan.schedule.pending,nextDue:loan.schedule.next?.month||'',endMonth:loan.schedule.endMonth,status:loan.schedule.status,
  monthAmount:lineOf(loan,monthFilter)?.amount??0})),[loans,monthFilter]);
 const shown=rows.filter(row=>(!typeFilter||row.type===typeFilter)&&(!statusFilter||row.status===statusFilter)&&(!monthFilter||!!lineOf(row,monthFilter))&&
  (!query.trim()||[row.employeeId,row.name,row.site,row.purpose,row.remarks].join(' ').toLowerCase().includes(query.trim().toLowerCase())));
 const{sorted,sort,onSort}=useTableSort(shown,sortValue);
 const live=shown.filter(row=>!row.cancelledAt);
 const sum=(f:(row:Row)=>number)=>round(live.reduce((s,row)=>s+f(row),0));
 const dueNow=sum(row=>row.schedule.lines.filter(l=>(l.status==='Due'||l.status==='Foreclosure')&&l.month<=current).reduce((s,l)=>s+l.amount,0));
 const open=loans.find(loan=>loan.id===openId)||null;

 async function search(event:FormEvent){
  event.preventDefault();
  const text=find.trim();
  if(text.length<2){setError('Type an Employee ID or at least two letters of the name.');return;}
  setBusy(true);setError('');setMessage('');setPicked(null);
  try{setPeople((await api<{employees:Person[]}>(grant,'loans?find='+encodeURIComponent(text))).employees);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const plan=newEntryPlan(draft);
 async function add(event:FormEvent){
  event.preventDefault();
  if(!picked||busy||plan.error)return;
  setBusy(true);setError('');setMessage('');
  try{
   const body={employeeId:picked.employeeId,...entryBody(draft)};
   const result=await api<{id:string;name:string;employeeId:string;type:string;amount:number}>(grant,'loans','POST',body);
   setMessage(`${result.type} of ${rupees(result.amount)} saved for ${result.name} (${result.employeeId}).`);
   setPicked(null);setPeople(null);setFind('');setDraft(blank);setAdding(false);setOpenId(result.id);
   await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 function openPanel(next:Panel,selected:Loan|null=open){
  if(!selected)return;
  setOpenId(selected.id);
  const from=selected.schedule.next?.month||current;
  setAct({from,emi:'',month:next==='start'?selected.startMonth:from,mode:next==='recover'?'Cash':'Salary deduction',ref:'',reason:'',amount:selected.schedule.next?String(selected.schedule.next.amount):'',note:''});
  if(next==='edit')setEditDraft(draftOf(selected));
  setPanel(next);setError('');setMessage('');
 }
 async function run(body:Record<string,unknown>,done:string){
  if(!open||busy)return;
  setBusy(true);setError('');setMessage('');
  try{await api(grant,`loans/${open.id}`,'POST',body);setMessage(done);setPanel(null);await load();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 // Loan skip (6 Dec 2026): 1 or 2 months deduct nothing after a Director's OTP.
 const[skipPick,setSkipPick]=useState<string[]>([]),[skipOtp,setSkipOtp]=useState('');
 async function askSkip(){
  if(!open||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const r=await api<{months:string[];endAfter:string;directors:string[]}>(grant,`loans/${open.id}`,'POST',{action:'skipOtp',months:skipPick,reason:act.reason});
   setMessage(`OTP sent to the Directors (${r.directors.join(', ')}) on CMLLHRBOT to skip ${r.months.map(monthText).join(', ')}. Enter it below within 15 minutes.`);
   setPanel(null);setSkipPick([]);setSkipOtp('');await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function enterSkipOtp(requestId:string){
  if(!open||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const r=await api<{months:string[];endMonth:string}>(grant,`loans/${open.id}`,'POST',{action:'skipVerify',requestId,otp:skipOtp});
   setMessage(`Directors' OTP accepted: nothing is deducted in ${r.months.map(monthText).join(', ')}. The loan now ends ${monthText(r.endMonth)}.`);
   await load();
  }catch(e){setError((e as Error).message);}finally{setSkipOtp('');setBusy(false);}
 }
 const emiPreview=()=>{
  if(!open)return '';
  const emi=Number(act.emi);
  if(!(emi>0))return 'Enter the new EMI.';
  const n=Math.ceil(round(open.schedule.pending/emi*100)/100-1e-9),last=round(open.schedule.pending-emi*(n-1));
  return `Pending ${rupees(open.schedule.pending)} → ${n} instalment${n===1?'':'s'} of ${rupees(emi)}${last!==emi?` (last ${rupees(last)})`:''}, ending ${monthText(addMonth(act.from||current,n-1))}. EMI now ${rupees(open.schedule.emiNow)}.`;
 };
 const instalmentBased=open&&!isSplit(open);
 const pendingOpen=open&&!open.cancelledAt&&open.schedule.pending>0;
 const moneyLocked=!!open&&(open.recoveries.some(r=>!r.removedAt)||!!open.foreclosure);
 const editPlan=newEntryPlan(editDraft);

 return <section className="shift-master" aria-labelledby="loan-title">
  <div className="shift-title"><span className="shift-icon"><Landmark/></span><div><small>PAYROLL MANAGEMENT</small><h1 id="loan-title">Loan and Advances</h1>
   <p>Loans, advances and salary advances of Employee Master. Payroll Processing deducts each month's instalment by itself; a loan can be foreclosed or its EMI changed for the remaining months, and a salary advance is recovered in one month or split over two.</p></div></div>
  <div className="shift-site"><span>{loading?'Loading…':`${live.length.toLocaleString('en-IN')} active line${live.length===1?'':'s'} · sanctioned ${rupees(sum(r=>r.amount))} · recovered ${rupees(sum(r=>r.recovered))} · pending ${rupees(sum(r=>r.pending))} · ${monthFilter?`deduction in ${monthText(monthFilter)} ${rupees(sum(r=>r.monthAmount))}`:`due up to ${monthText(current)} ${rupees(dueNow)}`}`}</span>
   <label className="shift-check"><input type="checkbox" checked={showCancelled} onChange={event=>setShowCancelled(event.target.checked)}/> Show cancelled</label>
   <button type="button" className="shift-refresh" aria-label="Refresh the loan list" disabled={loading||busy} onClick={()=>void load()}><RefreshCw/></button>
   <button type="button" className="primary" disabled={busy} onClick={()=>{setAdding(a=>!a);setError('');setMessage('');}}><Plus/> New entry</button>
   <button type="button" disabled={busy} onClick={()=>{setImporting(a=>!a);setError('');setMessage('');}}><Upload/> Import from Excel</button></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}

  {importing&&<section className="shift-card" aria-label="Import loans from Excel"><LoanImport grant={grant} notice={setMessage} done={()=>load()}/></section>}

  {adding&&<section className="shift-card" aria-label="New loan or advance"><h2>New loan / advance</h2>
   <form onSubmit={search} aria-label="Find employee in Employee Master"><div className="shift-fields">
    <label>Employee ID or name<input value={find} maxLength={100} disabled={busy} placeholder="CMLL1234 or name" onChange={event=>setFind(event.target.value)}/></label>
   </div><button className="primary shift-add" disabled={busy||find.trim().length<2}><Search/> Find in Employee Master</button></form>
   {people&&!people.length&&<p className="shift-help">No employee of Employee Master matches. Check the Employee ID.</p>}
   {people&&people.length>0&&!picked&&<ul className="shift-help" aria-label="Employees found">{people.map(person=><li key={person.employeeId+person.name}>
    <strong>{person.employeeId}</strong> {person.name} · {person.site} · {person.designation||'—'} {person.status==='LEFT'?<em>(Has left)</em>
     :<button type="button" className="shift-pick" disabled={busy} aria-label={`Select ${person.name} (${person.employeeId})`} onClick={()=>{setPicked(person);setError('');
      setDraft(d=>({...d,sanctionDate:d.sanctionDate||today,issueDate:d.issueDate||today,startMonth:d.startMonth||current}));}}>Select</button>}</li>)}</ul>}
   {picked&&<form onSubmit={add} aria-label="Loan or advance form"><fieldset disabled={busy}>
    <p className="shift-help"><strong>{picked.employeeId}</strong> {picked.name}<br/>{picked.site} · {picked.department||'—'} · {picked.designation||'—'}</p>
    <EntryFields draft={draft} set={set}/>
    <p className="shift-help" aria-live="polite">{plan.error?<span className="error">{plan.error}</span>:plan.text||'Fill the amount and the first deduction month.'}</p>
    <button className="primary shift-add" disabled={busy||!plan.text||!!plan.error}><Plus/> Save {draft.type.toLowerCase()}</button>
    <button type="button" className="shift-remove shift-other" disabled={busy} onClick={()=>setPicked(null)}>Choose another</button>
   </fieldset></form>}
  </section>}

  <section className="shift-card"><h2>Loans and advances</h2>
   <div className="shift-fields">
    <label>Type<select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="">All types</option>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
    <label>Month<input type="month" value={monthFilter} onChange={e=>setMonthFilter(e.target.value)}/></label>
    {monthFilter&&<button type="button" className="shift-pick" onClick={()=>setMonthFilter('')}>All months</button>}
    <label>Status<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All status</option>{['Not started','Active','Closed','Foreclosed','Cancelled'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Search<input value={query} placeholder="Employee ID, name, site, purpose" onChange={e=>setQuery(e.target.value)}/></label>
   </div>
   <div className="table-scroll" role="region" aria-label="Loan and advance list" tabIndex={0}><table className="loan-list">
    <thead><tr>{['Sr. No.','Type','Employee ID','Name','Site / office','Purpose','Issue date','Amount','EMI now',...(monthFilter?['Month deduction']:[]),'Recovered','Pending','Next due','Ends','Status','Actions','Start / Edit'].map(heading=>SORT_COLUMNS[heading]
     ?<SortableHeader key={heading} scope="col" label={heading} sortKey={SORT_COLUMNS[heading]} sort={sort} onSort={onSort}/>
     :<th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={row.id}>
     <td>{index+1}</td><td>{row.type}</td><td>{row.employeeId}</td><td>{row.name}</td><td>{row.site}</td><td>{row.purpose||'—'}</td><td>{dmy(row.issueDate)}</td>
     <td>{rupees(row.amount)}</td><td>{rupees(row.emiNow)}</td>
     {monthFilter&&<td>{(()=>{const line=lineOf(row,monthFilter);return line?`${rupees(line.amount)} · ${line.status}`:'—';})()}</td>}
     <td>{rupees(row.recovered)} ({row.schedule.recoveredCount})</td><td><strong>{rupees(row.pending)}</strong></td>
     <td>{row.schedule.next?`${monthText(row.nextDue)} · ${rupees(row.schedule.next.amount)}`:'—'}</td><td>{monthText(row.endMonth)}</td><td>{row.status}</td>
     <td className="loan-action-cell"><button type="button" className="shift-pick" aria-label={`Open the ${row.type.toLowerCase()} of ${row.name}`} onClick={()=>{setOpenId(row.id===openId?null:row.id);setPanel(null);}}>{row.id===openId?'Close':'Open'}</button></td>
     <td className="loan-action-cell"><div className="loan-row-actions">{row.cancelledAt||row.pending<=0?'—':row.recovered>0||row.plan.some(p=>p.startedAt)?<span>Started</span>:row.foreclosure?'—':<button type="button" className="primary" disabled={busy} aria-label={`Start EMI deductions for ${row.name} (${row.employeeId})`} onClick={()=>openPanel('start',row)}>Start</button>} {!row.cancelledAt&&<button type="button" className="shift-pick" disabled={busy} aria-label={`Edit the ${row.type.toLowerCase()} of ${row.name} (${row.employeeId})`} onClick={()=>openPanel('edit',row)}>Edit</button>}</div></td>
    </tr>)}</tbody>
   </table>{!loading&&!sorted.length&&<p className="shift-help">{loans.length?(monthFilter?`No loan or advance has a deduction in ${monthText(monthFilter)} with these filters.`:'No line matches the filters.'):'No loan or advance yet. Press New entry to add one.'}</p>}</div>
  </section>

  {open&&<section className="shift-card" aria-label={`${open.type} of ${open.name}`}>
   <h2>{open.type} · {open.name} ({open.employeeId})</h2>
   <p className="shift-help">{open.site} · {open.designation||'—'}{open.purpose?` · ${open.purpose}`:''}<br/>
    Sanctioned {dmy(open.sanctionDate)} · issued {dmy(open.issueDate)} · {rupees(open.amount)} · {isSplit(open)
     ?(open.firstPart<open.amount?`recovered over 2 months: ${monthText(open.startMonth)} ${rupees(open.firstPart)}, ${monthText(addMonth(open.startMonth,1))} ${rupees(round(open.amount-open.firstPart))}`:`recovered in ${monthText(open.startMonth)}`)
     :`EMI ${rupees(open.schedule.emiNow)} from ${monthText(open.startMonth)}`}<br/>
    Status <strong>{open.schedule.status}</strong> · recovered {rupees(open.schedule.recovered)} · pending <strong>{rupees(open.schedule.pending)}</strong> · ends {monthText(open.schedule.endMonth)}
    {open.foreclosure&&<><br/>Foreclosure: {rupees(open.foreclosure.amount)} in {monthText(open.foreclosure.month)} by {open.foreclosure.mode.toLowerCase()}{open.foreclosure.ref?` (${open.foreclosure.ref})`:''}, {open.foreclosure.by}</>}
    {open.cancelledAt&&<><br/>Cancelled by {open.cancelledBy}, {when(open.cancelledAt)}: {open.cancelReason}</>}
    {open.remarks&&<><br/>Remarks: {open.remarks}</>}</p>
   {!open.cancelledAt&&<div className="shift-fields">
    <button type="button" disabled={busy} onClick={()=>openPanel('edit')}>Edit</button>
    {instalmentBased&&pendingOpen&&!open.foreclosure&&<button type="button" disabled={busy} onClick={()=>openPanel('emi')}>Change EMI</button>}
    {instalmentBased&&pendingOpen&&!open.foreclosure&&<button type="button" disabled={busy} onClick={()=>openPanel('foreclose')}>Foreclose</button>}
    {open.foreclosure&&<button type="button" disabled={busy} onClick={()=>openPanel('undo')}>Cancel foreclosure</button>}
    {pendingOpen&&!open.foreclosure&&skipChoices(open.schedule.lines,current).length>0&&<button type="button" disabled={busy} onClick={()=>{openPanel('skip');setSkipPick([]);}}>Skip deduction (Directors' OTP)</button>}
    {pendingOpen&&<button type="button" disabled={busy} onClick={()=>openPanel('recover')}>Record recovery</button>}
    {!open.recoveries.some(r=>!r.removedAt)&&<button type="button" className="shift-remove" disabled={busy} onClick={()=>openPanel('cancel')}>Cancel entry</button>}
   </div>}
   {panel==='start'&&<dialog ref={actionDialog} className="loan-edit-dialog" aria-label={`Start EMI deductions for ${open.name} (${open.employeeId})`} onCancel={event=>{event.preventDefault();if(!busy)setPanel(null);}}>
    <h2>Start EMI deductions · {open.name} ({open.employeeId})</h2>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="shift-confirm" role="group" aria-label="Start EMI deductions">
    <label>First deduction month<input type="month" min={open.issueDate.slice(0,7)} value={act.month} onChange={setA('month')}/></label>
    <p className="shift-help">Use this entry's instalment plan from {monthText(act.month)}. Recovery is recorded when salary is finalized.</p>
    <button type="button" disabled={busy||!act.month||act.month<open.issueDate.slice(0,7)} onClick={()=>void run({action:'start',month:act.month},`EMI deductions started from ${monthText(act.month)}.`)}>Start EMI deductions</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div></dialog>}
   {panel==='edit'&&<dialog ref={actionDialog} className="loan-edit-dialog" aria-label={`Edit ${open.type.toLowerCase()} of ${open.name} (${open.employeeId})`} onCancel={event=>{event.preventDefault();if(!busy)setPanel(null);}}>
    <h2>Edit {open.type.toLowerCase()} · {open.name} ({open.employeeId})</h2>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="shift-confirm" role="group" aria-label="Edit entry">
    <EntryFields draft={editDraft} set={setE} lockMoney={moneyLocked}/>
    <p className="shift-help" aria-live="polite">{moneyLocked
     ?(open.foreclosure?'A foreclosure is set: cancel it to edit the type, amount, first month or instalments. Purpose, dates and remarks can be edited.'
      :'Something is already recovered: type, amount, first month and instalments stay; use Change EMI or Foreclose for the money. Purpose, dates and remarks can be edited.')
     :editPlan.error?<span className="error">{editPlan.error}</span>:editPlan.text?editPlan.text+'. Saving starts the EMI plan again from the first month.':''}</p>
    <label>Reason for the edit<input maxLength={500} value={act.reason} placeholder="Wrong amount typed, purpose corrected" onChange={setA('reason')}/></label>
    <button type="button" disabled={busy||act.reason.trim().length<5||(!moneyLocked&&(!editPlan.text||!!editPlan.error))}
     onClick={()=>void run({action:'edit',...entryBody(editDraft),reason:act.reason},'Entry edited.')}>Save changes</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div></dialog>}
   {panel==='emi'&&<div className="shift-confirm" role="group" aria-label="Change EMI">
    <div className="shift-fields">
     <label>From month<input type="month" value={act.from} onChange={setA('from')}/></label>
     <label>New EMI (₹)<input type="number" min={0.01} step={0.01} value={act.emi} onChange={setA('emi')}/></label>
     <label>Reason<input maxLength={500} value={act.reason} placeholder="Employee's request, family need" onChange={setA('reason')}/></label>
    </div>
    <p className="shift-help" aria-live="polite">{emiPreview()}</p>
    <button type="button" disabled={busy||!(Number(act.emi)>0)||act.reason.trim().length<5} onClick={()=>void run({action:'emi',from:act.from,emi:Number(act.emi),reason:act.reason},`EMI changed to ${rupees(Number(act.emi))} from ${monthText(act.from)}.`)}>Save EMI change</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div>}
   {panel==='foreclose'&&<div className="shift-confirm" role="group" aria-label="Foreclose">
    <div className="shift-fields">
     <label>Foreclosure month<input type="month" value={act.month} onChange={setA('month')}/></label>
     <label>Paid by<select value={act.mode} onChange={setA('mode')}>{['Salary deduction','Cash','Bank transfer'].map(m=><option key={m}>{m}</option>)}</select></label>
     <label>Receipt no. / UTR{act.mode==='Salary deduction'?' (optional)':''}<input maxLength={100} value={act.ref} onChange={setA('ref')}/></label>
    </div>
    <p className="shift-help">Closes the loan with the whole pending {rupees(open.schedule.pending)}{act.mode==='Salary deduction'?` in the payroll of ${monthText(act.month)}`:', recorded now as received'}. The later instalments are dropped.</p>
    <button type="button" disabled={busy||(act.mode!=='Salary deduction'&&act.ref.trim().length<2)} onClick={()=>void run({action:'foreclose',month:act.month,mode:act.mode,ref:act.ref},`Foreclosure of ${rupees(open.schedule.pending)} set for ${monthText(act.month)}.`)}>Foreclose loan</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div>}
   {panel==='undo'&&<div className="shift-confirm" role="group" aria-label="Cancel foreclosure">
    <label>Why<input maxLength={500} value={act.reason} placeholder="Reason for cancelling the foreclosure" onChange={setA('reason')}/></label>
    <button type="button" disabled={busy||act.reason.trim().length<5} onClick={()=>void run({action:'undoForeclose',reason:act.reason},'Foreclosure cancelled; the EMI schedule applies again.')}>Cancel foreclosure</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div>}
   {panel==='skip'&&<div className="shift-confirm" role="group" aria-label="Skip deduction">
    <p className="shift-help">Choose 1 or 2 months in which nothing is deducted. The pending stays and the loan ends later. The Directors get an OTP on CMLLHRBOT; the skip applies only when you enter it.</p>
    <div className="shift-fields">{skipChoices(open.schedule.lines,current).map(month=><label key={month} className="shift-check">
     <input type="checkbox" checked={skipPick.includes(month)} disabled={!skipPick.includes(month)&&skipPick.length>=2}
      onChange={e=>setSkipPick(p=>e.target.checked?[...p,month].sort():p.filter(m=>m!==month))}/> {monthText(month)} · {rupees(open.schedule.lines.find(l=>l.month===month)?.amount||0)}</label>)}</div>
    <label>Reason<input maxLength={500} value={act.reason} placeholder="Medical emergency, family need" onChange={setA('reason')}/></label>
    <button type="button" disabled={busy||!skipPick.length||act.reason.trim().length<5} onClick={()=>void askSkip()}>Request OTP from Directors</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div>}
   {open.skipRequest&&<div className="shift-confirm" role="group" aria-label="Enter the Directors' OTP for the skip">
    <p className="shift-help">Skip of {open.skipRequest.months.map(monthText).join(', ')} is waiting for the Directors' OTP, asked by {open.skipRequest.requestedName||open.skipRequest.requestedBy} (valid until {when(open.skipRequest.expiresAt)}). Only that login can enter it. Reason: {open.skipRequest.reason}</p>
    <label>Directors' OTP<input inputMode="numeric" autoComplete="off" name={`loan-skip-otp-${open.skipRequest.id}`} maxLength={6} value={skipOtp} onChange={e=>setSkipOtp(e.target.value.replace(/\D/g,''))}/></label>
    <button type="button" disabled={busy||skipOtp.length!==6} onClick={()=>void enterSkipOtp(open.skipRequest!.id)}>Apply skip</button>
   </div>}
   {panel==='recover'&&<div className="shift-confirm" role="group" aria-label="Record recovery">
    <div className="shift-fields">
     <label>Month<input type="month" value={act.month} onChange={setA('month')}/></label>
     <label>Amount (₹)<input type="number" min={0.01} step={0.01} value={act.amount} onChange={setA('amount')}/></label>
     <label>Recovered by<select value={act.mode} onChange={setA('mode')}>{['Cash','Bank transfer','Salary outside HR Pulse'].map(m=><option key={m}>{m}</option>)}</select></label>
     <label>Receipt no. / UTR<input maxLength={100} value={act.ref} onChange={setA('ref')}/></label>
     <label>Note<input maxLength={200} value={act.note} placeholder="Nov salary in Pulse-II" onChange={setA('note')}/></label>
    </div>
    <p className="shift-help">Use this only for money recovered outside HR Pulse's Payroll Processing; payroll records its own deductions when it is finalized.</p>
    <button type="button" disabled={busy||!(Number(act.amount)>0)} onClick={()=>void run({action:'recover',month:act.month,amount:Number(act.amount),mode:act.mode,ref:act.ref,note:act.note},`Recovery of ${rupees(Number(act.amount))} recorded for ${monthText(act.month)}.`)}>Save recovery</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Close</button>
   </div>}
   {panel==='cancel'&&<div className="shift-confirm" role="group" aria-label="Cancel entry">
    <label>Why<input maxLength={500} value={act.reason} placeholder="Reason for cancelling" onChange={setA('reason')}/></label>
    <button type="button" disabled={busy||act.reason.trim().length<5} onClick={()=>void run({action:'cancel',reason:act.reason},'Entry cancelled. It stays under Show cancelled.')}>Confirm cancel</button>
    <button type="button" disabled={busy} onClick={()=>setPanel(null)}>Keep it</button>
   </div>}
   <h3>Instalment schedule</h3>
   <div className="table-scroll" role="region" aria-label="Instalment schedule"><table data-smart-print="off">
    <thead><tr>{['#','Month','Amount','Balance after','Status'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{open.schedule.lines.map((line,i)=><tr key={line.month+line.status}><td>{i+1}</td><td>{monthText(line.month)}</td><td>{line.amount?rupees(line.amount):'—'}</td><td>{rupees(line.balance)}</td>
     <td>{line.status}{line.sources?.length?` (${line.sources.join(', ')})`:''}</td></tr>)}</tbody>
   </table></div>
   {!!open.skips?.length&&<><h3>Skipped months (Directors' OTP)</h3><ul className="shift-help">{open.skips.map(s=><li key={s.month+s.at}>{monthText(s.month)} · {s.reason} · asked by {s.by}, {when(s.at)}
    {s.removedAt?<> · deducted again ({s.removedBy}: {s.removeReason})</>:s.month>=addMonth(current,-1)&&!open.recoveries.some(r=>!r.removedAt&&r.month>=s.month)&&<UndoSkip busy={busy} month={s.month} onUndo={reason=>void run({action:'undoSkip',month:s.month,reason},`${monthText(s.month)} will be deducted again.`)}/>}</li>)}</ul></>}
   {open.plan.length>1&&<><h3>EMI changes</h3><ul className="shift-help">{open.plan.slice(1).map(p=><li key={p.at}>{rupees(p.emi)} from {monthText(p.from)} · {p.reason} · {p.by}, {when(p.at)}</li>)}</ul></>}
   <h3>Recoveries</h3>
   <div className="table-scroll" role="region" aria-label="Recoveries"><table data-smart-print="off">
    <thead><tr>{['Month','Amount','By','Receipt / ref','Note','Entered by','Actions'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{open.recoveries.map(r=><tr key={r.id}><td>{monthText(r.month)}</td><td>{rupees(r.amount)}</td><td>{r.source}</td><td>{r.ref||'—'}</td><td>{r.note||'—'}</td>
     <td>{r.addedBy}<br/><small>{when(r.addedAt)}</small>{r.removedAt&&<><br/><small>Removed by {r.removedBy}: {r.removeReason}</small></>}</td>
     <td>{r.removedAt?'Removed':r.source==='Payroll'||r.source==='Pulse-II salary'||open.foreclosure?.ref===r.ref&&r.note==='Foreclosure'?'—':<RemoveRecovery busy={busy} onRemove={reason=>void run({action:'removeRecovery',recoveryId:r.id,reason},'Recovery removed.')}/>}</td></tr>)}</tbody>
   </table>{!open.recoveries.length&&<p className="shift-help">Nothing recovered yet.</p>}</div>
  </section>}
 </section>;
}

function UndoSkip({busy,month,onUndo}:{busy:boolean;month:string;onUndo:(reason:string)=>void}){
 const[asking,setAsking]=useState(false),[reason,setReason]=useState('');
 if(!asking) return <> <button type="button" className="shift-remove" disabled={busy} onClick={()=>setAsking(true)}>Deduct again</button></>;
 return <span> <input aria-label={`Why ${monthText(month)} is deducted again`} maxLength={500} value={reason} placeholder="Why" onChange={e=>setReason(e.target.value)}/>
  <button type="button" disabled={busy||reason.trim().length<5} onClick={()=>onUndo(reason)}>Deduct again</button><button type="button" onClick={()=>setAsking(false)}>Keep skip</button></span>;
}

function RemoveRecovery({busy,onRemove}:{busy:boolean;onRemove:(reason:string)=>void}){
 const[asking,setAsking]=useState(false),[reason,setReason]=useState('');
 if(!asking) return <button type="button" className="shift-remove" disabled={busy} onClick={()=>setAsking(true)}>Remove</button>;
 return <span><input aria-label="Why the recovery is removed" maxLength={500} value={reason} placeholder="Why" onChange={e=>setReason(e.target.value)}/>
  <button type="button" disabled={busy||reason.trim().length<5} onClick={()=>onRemove(reason)}>Remove</button><button type="button" onClick={()=>setAsking(false)}>Keep</button></span>;
}

import {useEffect,useMemo,useState} from 'react';
import {IndianRupee,RefreshCw} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';
import './lpc-salary.css';
import './salary-increment.css';

/* Payroll Management › Salary Increment (owner, 9 Dec 2026). The server (server/salary-increments.mjs) works out every
   figure, keeps the Office HR → RHR → Director route and changes the salary only after the Director's approval. */
type Site={id:string;name:string};
export type Line={id?:string;employeeNumber:string;employeeId:string;name:string;site:string;designation:string;skill:string;scheme:string;unit:'day'|'month';
 oldAmount:number;newAmount?:number;increase?:number;increaseMonth?:number;arrearAmount?:number;arrearWorked?:number;arrearTyped?:boolean;pfArrear?:number;esiArrear?:number;
 esiNote?:string;ok:boolean;reason?:string;excluded?:boolean};
type Totals={employees:number;increaseMonth:number;arrear:number;pf:number;esi:number};
type Step={by:string;role:string;action:string;remark:string;at:string};
export type Increment={id:string;requestId:string;no:string;employeeNumber:string;employeeId:string;name:string;site:string;designation:string;skill:string;salaryType:string;
 incType:string;incValue:number;unit:'day'|'month';oldAmount:number;newAmount:number;effectiveDate:string;effectiveMonth:string;arrearFrom:string;arrearMonth:string;
 arrearAmount:number;arrearTyped:boolean;pfArrear:number;esiArrear:number;esiNote:string;remark:string;paidIn?:string;paidRef?:string;status:string;statusText:string;step:string;trail:Step[];
 createdBy:string;createdAt:string;appliedAt:string|null;applied:Record<string,unknown>|null};
type Person={employeeId:string;name:string;site:string;designation:string;department:string;status:string;salaryType:string;skill:string;current:number};
type Tab='inc'|'approval'|'register'|'employee'|'summary'|'history'|'rules';

export const SALARY_TYPES:[string,string][]=[['NON','Non-HPC (Fixed monthly salary)'],['SITE_STAFF','Site Staff (Non-HPC, PH not paid)'],['HPC','HPC (Daily rate)']];
const typeName=(t:string)=>SALARY_TYPES.find(x=>x[0]===t)?.[1]||t||'Not set';
const incTypes=(hpc:boolean):[string,string][]=>hpc?[['percent','% of BASIC'],['amount','₹ a day on BASIC'],['newValue','New BASIC (₹ a day)']]:[['percent','% of Gross'],['amount','Fixed amount (₹ a month)'],['newValue','New gross (₹ a month)']];
const rupees=(n:number|undefined)=>n===undefined||n===null?'—':'₹'+Number(n).toLocaleString('en-IN',{maximumFractionDigits:2});
const per=(n:number|undefined,unit:string)=>n===undefined?'—':`${rupees(n)}${unit==='day'?' /day':''}`;
const dmy=(v:string)=>/^\d{4}-\d{2}-\d{2}/.test(v||'')?`${v.slice(8,10)}-${v.slice(5,7)}-${v.slice(0,4)}`:'';
const monthText=(v:string)=>/^\d{4}-\d{2}$/.test(v||'')?new Date(v+'-01T00:00:00').toLocaleString('en-IN',{month:'long',year:'numeric'}):'';
const when=(v:string|null)=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
/** The increase as a % of the present salary, two decimals; '' when there is no present salary. */
export const increasePct=(oldAmount:number|undefined,newAmount:number|undefined)=>oldAmount&&newAmount!==undefined&&oldAmount>0?Math.round(((newAmount-oldAmount)/oldAmount*100+Number.EPSILON)*100)/100:undefined;
const pct=(n:number|undefined)=>n===undefined?'—':`${n}%`;
const r2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
/** The employee found from the Employee ID typed on the Increment tab. */
type Who={state:'idle'|'busy'|'none'|'many'|'error'}|{state:'found';person:Person};
const ROUTE=['Office HR','RHR','Director','Payroll'];

export default function SalaryIncrement({grant,actor}:{grant:string;actor:string}){
 const [tab,setTab]=useState<Tab>('inc');
 const [sites,setSites]=useState<Site[]>([]);
 const [role,setRole]=useState('');
 const [error,setError]=useState('');
 useEffect(()=>{let live=true;
  api<Site[]>(grant,'payroll?sites=1').then(list=>live&&setSites(list)).catch(e=>live&&setError((e as Error).message));
  api<{role:string}>(grant,'salary-increments?view=approval').then(r=>live&&setRole(r.role)).catch(()=>{});
  return()=>{live=false;};},[grant]);
 const tabs:[Tab,string][]=[['inc','Increment'],['approval','Approval'],['register','Register'],['employee','Employee Details'],['summary','Summary'],['history','Increment History'],['rules','Rule Book']];
 return <section className="shift-master lpc inc" aria-labelledby="inc-title">
  <div className="shift-title"><span className="shift-icon"><IndianRupee/></span><div><small>PAYROLL MANAGEMENT · SALARY INCREMENT</small><h1 id="inc-title">Salary Increment</h1>
   <p>Increments for every Salary Type and Site / Project, with arrears, PF / ESI and the Office HR → RHR → Director approval.</p></div></div>
  <p className="inc-lock">🔒 An increment changes the salary in payroll only after Director approval.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="inc-tabs" role="tablist" aria-label="Salary Increment">
   {tabs.map(([id,name])=><button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)}>{name}</button>)}
  </div>
  <div className="inc-who">
   <label>Login as<input readOnly value={role||'…'} aria-label="Login as"/></label>
   <label>Your name<input readOnly value={actor} aria-label="Your name"/></label>
   <span className="inc-route" aria-label="Approval route">{ROUTE.map((r,i)=><span key={r}>{i>0&&' → '}<b className={r===role?'on':undefined}>{r}</b></span>)}</span>
  </div>
  {tab==='inc'&&<IncrementForm grant={grant} sites={sites} onSaved={()=>setTab('approval')}/>}
  {tab==='approval'&&<Approval grant={grant} role={role}/>}
  {tab==='register'&&<Register grant={grant}/>}
  {tab==='employee'&&<EmployeeDetails grant={grant}/>}
  {tab==='summary'&&<Summary grant={grant}/>}
  {tab==='history'&&<History grant={grant}/>}
  {tab==='rules'&&<RuleBook/>}
 </section>;
}

function IncrementForm({grant,sites,onSaved}:{grant:string;sites:Site[];onSaved:()=>void}){
 const today=indiaToday();
 const [f,setF]=useState({employee:'',salaryType:'NON',site:'',skill:'ALL',incType:'percent',value:'',effectiveDate:today,arrearFrom:'',arrearMonth:today.slice(0,7),remark:''});
 const [lines,setLines]=useState<Line[]>([]);const [totals,setTotals]=useState<Totals|null>(null);
 const [arrears,setArrears]=useState<Record<string,string>>({});const [exclude,setExclude]=useState<Set<string>>(new Set());
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [done,setDone]=useState('');
 const set=(k:keyof typeof f,v:string)=>{setDone('');setF(o=>({...o,[k]:v,...(k==='effectiveDate'&&v?{arrearMonth:v.slice(0,7)>o.arrearMonth?v.slice(0,7):o.arrearMonth}:{})}));};
 const hpc=f.salaryType==='HPC';
 /* The Employee ID fetches the person (owner, 21 Dec 2026): the name stands beside the ID, the Salary Type follows the
    person, and the present salary lets the page work out the other increment box at once, without waiting for the lines. */
 const [who,setWho]=useState<Who>({state:'idle'});
 const typedId=f.employee.trim();
 useEffect(()=>{
  if(!typedId){setWho({state:'idle'});return;}
  let live=true;setWho({state:'busy'});
  const t=setTimeout(()=>{api<{people:Person[]}>(grant,`salary-increments?view=people&employee=${encodeURIComponent(typedId)}&date=${f.effectiveDate}`)
   .then(r=>{if(!live)return;const list=r.people||[];
    if(list.length!==1){setWho({state:list.length?'many':'none'});return;}
    const person=list[0];setWho({state:'found',person});
    if(SALARY_TYPES.some(x=>x[0]===person.salaryType))setF(o=>o.salaryType===person.salaryType?o:{...o,salaryType:person.salaryType});})
   .catch(()=>live&&setWho({state:'error'}));},400);
  return()=>{live=false;clearTimeout(t);};
 },[grant,typedId,f.effectiveDate]);
 const found=who.state==='found'?who.person:null;
 const whoNote=!typedId?'Fetched from the Employee ID':who.state==='busy'?'Looking in Employee Master…':who.state==='none'?'Not in Employee Master, has left, or is outside your sites'
  :who.state==='many'?'On more than one line of Employee Master: correct that first':who.state==='error'?'Could not be read: check the Employee ID':
  found?[found.designation,found.site,found.salaryType?(found.current>0?`present ${found.salaryType==='HPC'?'BASIC':'gross'} ${per(found.current,found.salaryType==='HPC'?'day':'month')}`:`no present ${found.salaryType==='HPC'?'BASIC':'gross'} on record`):'Salary type not set in Employee Master'].filter(Boolean).join(' · '):'';
 const ready=(f.employee.trim()||f.site)&&Number(f.value)>0&&f.effectiveDate;
 const body=useMemo(()=>({...f,employee:f.employee.trim(),arrears,exclude:[...exclude]}),[f,arrears,exclude]);
 useEffect(()=>{
  if(!ready){setLines([]);setTotals(null);setError('');return;}
  let live=true;const t=setTimeout(()=>{setBusy(true);
   api<{lines:Line[];totals:Totals}>(grant,'salary-increments','POST',{...body,action:'preview'})
    .then(r=>{if(!live)return;setLines(r.lines);setTotals(r.totals);setError('');})
    .catch(e=>{if(!live)return;setLines([]);setTotals(null);setError((e as Error).message);})
    .finally(()=>live&&setBusy(false));},400);
  return()=>{live=false;clearTimeout(t);};
 },[grant,body,ready]);
 const save=async(draft:boolean)=>{
  setBusy(true);setError('');
  try{const r=await api<{no:string;employees:number}>(grant,'salary-increments','POST',{...body,action:'save',draft});
   setDone(`${r.no}: ${r.employees} employee${r.employees===1?'':'s'} ${draft?'saved as a draft':'sent to RHR for approval'}.`);
   setF(o=>({...o,value:'',remark:'',employee:''}));setArrears({});setExclude(new Set());
   if(!draft)setTimeout(onSaved,1200);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const usable=lines.filter(l=>l.ok);const chosen=usable.filter(l=>!l.excluded);const notTaken=lines.filter(l=>!l.ok);
 /* Increment (%) and Increment amount stand side by side (owner, 21 Dec 2026): the box typed in is what is saved
    (incType percent / amount); the other is fetched from the server's line when one employee is taken, and differs
    by employee when there are several. */
 const type=(incType:string,v:string)=>{setDone('');setF(o=>({...o,incType,value:v}));};
 const one=!busy&&chosen.length===1?chosen[0]:null;const several=chosen.length>1;
 const fetched=(v:number|undefined)=>one&&v!==undefined?String(v):'';
 // With one Employee ID the present salary is already here, so the other box is worked out at once (the server's rule).
 const base=found&&found.salaryType===f.salaryType&&found.current>0?found.current:0;const typedValue=Number(f.value);
 const localNew=base&&typedValue>0?(f.incType==='percent'?r2(base*(1+typedValue/100)):f.incType==='amount'?r2(base+typedValue):r2(typedValue)):undefined;
 const autoPct=localNew!==undefined?String(increasePct(base,localNew)??''):fetched(one?increasePct(one.oldAmount,one.newAmount):undefined);
 const autoAmt=localNew!==undefined?String(r2(localNew-base)):fetched(one?.increase);
 const differs=several?'differs by employee':'';const unitText=hpc?'₹ a day':'₹ a month';
 const tag=(typed:boolean,has:string)=>typed?(f.value?<em className="inc-tag typed">you typed</em>:null):has?<em className="inc-tag auto">auto</em>:null;
 const tick=(n:string)=>setExclude(s=>{const x=new Set(s);if(x.has(n))x.delete(n);else x.add(n);return x;});
 const message=!ready?'Enter an Employee ID, or select the Site / Project to see employees.':busy?'Working out the increment…':error?'':
  `${chosen.length} employee${chosen.length===1?'':'s'} · increase ${rupees(totals?.increaseMonth)} a month${f.arrearFrom?` · arrears ${rupees(totals?.arrear)} (PF ${rupees(totals?.pf)}, ESI ${rupees(totals?.esi)})`:''}${notTaken.length?` · ${notTaken.length} cannot be taken (reason on the line)`:''}`;
 return <div className="inc-card">
  <div className="inc-grid">
   <label>Employee ID <small>(single employee)</small><input value={f.employee} placeholder="TYPE EMP ID, OR LEAVE BLANK" onChange={e=>set('employee',e.target.value.toUpperCase())}/></label>
   <label>Employee name<input readOnly aria-label="Employee name" className={found?'inc-auto':undefined} value={found?.name||''} placeholder={typedId?'':'—'} tabIndex={-1}/><span aria-live="polite">{whoNote}</span></label>
   <label>Salary Type <i>*</i><select value={f.salaryType} onChange={e=>{set('salaryType',e.target.value);}}>{SALARY_TYPES.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>Site / Project <i>*</i><select value={f.site} onChange={e=>set('site',e.target.value)} disabled={!!f.employee.trim()}><option value="">Select</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label>Skill category<select value={f.skill} onChange={e=>set('skill',e.target.value)} disabled={!!f.employee.trim()}><option value="ALL">All</option>{['A','B','C','D'].map(s=><option key={s} value={s}>{s}</option>)}</select></label>
   <label>Increment type<select value={f.incType} onChange={e=>type(e.target.value,'')}>{incTypes(hpc).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>Increment (%) {tag(f.incType==='percent',autoPct)}<input type="number" min="0" step="0.01" inputMode="decimal" className={f.incType==='percent'?undefined:'inc-auto'}
     value={f.incType==='percent'?f.value:autoPct} placeholder={f.incType==='percent'?'':differs} onChange={e=>type('percent',e.target.value)}/></label>
   {f.incType==='newValue'
    ?<label>New {hpc?'BASIC':'gross'} ({unitText}) {tag(true,'')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.value} onChange={e=>type('newValue',e.target.value)}/></label>
    :<label>Increment amount ({unitText}) {tag(f.incType==='amount',autoAmt)}<input type="number" min="0" step="0.01" inputMode="decimal" className={f.incType==='amount'?undefined:'inc-auto'}
     value={f.incType==='amount'?f.value:autoAmt} placeholder={f.incType==='amount'?'':differs} onChange={e=>type('amount',e.target.value)}/></label>}
   <label className="wide">Salary effective date<input type="date" value={f.effectiveDate} onChange={e=>set('effectiveDate',e.target.value)}/><span>Revised salary paid from this month's payroll</span></label>
   <label>Arrear from<input type="date" value={f.arrearFrom} max={f.effectiveDate?f.effectiveDate.slice(0,7)+'-01':undefined} onChange={e=>set('arrearFrom',e.target.value)}/><span>Leave blank if no arrears</span></label>
   <label>Arrear pay month<input type="month" value={f.arrearMonth} min={f.effectiveDate.slice(0,7)} disabled={!f.arrearFrom} onChange={e=>e.target.value&&set('arrearMonth',e.target.value)}/><span>Taxed as normal salary in this month</span></label>
   <label className="wide">Remark<input value={f.remark} maxLength={500} placeholder="e.g. Annual increment 2026" onChange={e=>set('remark',e.target.value)}/></label>
  </div>
  {message&&<p className="inc-msg" aria-live="polite">{message}</p>}
  {error&&<p className="error" role="alert">{error}</p>}
  {done&&<p className="inc-done" role="status">{done}</p>}
  {lines.length>0&&<div className="table-scroll inc-preview"><table className="lpc-table">
   <thead><tr><th scope="col">Take</th><th scope="col">Employee ID</th><th scope="col">Name</th><th scope="col">Designation</th><th scope="col">Skill</th>
    <th scope="col" className="n">Present {hpc?'BASIC':'gross'}</th><th scope="col" className="n">New {hpc?'BASIC':'gross'}</th><th scope="col" className="n">Increase %</th><th scope="col" className="n">Increase a month</th>
    {f.arrearFrom&&<><th scope="col" className="n">Arrear (₹)</th><th scope="col" className="n">PF on arrear</th><th scope="col" className="n">ESI on arrear</th></>}<th scope="col">Note</th></tr></thead>
   <tbody>{lines.map(l=><tr key={l.employeeNumber+l.employeeId} className={l.ok?undefined:'lpc-problem'}>
    <td>{l.ok&&<input type="checkbox" aria-label={`Take ${l.name}`} checked={!l.excluded} onChange={()=>tick(l.employeeNumber)}/>}</td>
    <td>{l.employeeId}</td><td>{l.name}</td><td>{l.designation||'—'}</td><td>{l.skill||'—'}</td>
    <td className="n">{per(l.oldAmount||undefined,l.unit)}</td><td className="n">{per(l.newAmount,l.unit)}</td><td className="n">{l.ok?pct(increasePct(l.oldAmount,l.newAmount)):'—'}</td><td className="n">{rupees(l.increaseMonth)}</td>
    {f.arrearFrom&&<><td className="n">{l.ok?<input className="inc-arrear" type="number" min="0" step="0.01" aria-label={`Arrear of ${l.name}`} value={arrears[l.employeeId]??String(l.arrearAmount??'')}
      onChange={e=>setArrears(a=>({...a,[l.employeeId]:e.target.value}))}/>:'—'}{l.arrearTyped&&<small title={`Worked out: ${rupees(l.arrearWorked)}`}> typed</small>}</td>
     <td className="n">{rupees(l.pfArrear)}</td><td className="n">{rupees(l.esiArrear)}</td></>}
    <td>{l.ok?(l.esiNote||''):l.reason}</td></tr>)}</tbody></table></div>}
  <div className="inc-actions">
   <button type="button" className="lpc-go" disabled={busy||!chosen.length} onClick={()=>void save(false)}>Save &amp; submit to RHR</button>
   <button type="button" className="inc-ghost" disabled={busy||!chosen.length} onClick={()=>void save(true)}>Save draft</button>
  </div>
 </div>;
}

/** Lines grouped by request, newest first. */
const groupByRequest=(rows:Increment[])=>{const map=new Map<string,Increment[]>();for(const r of rows){const k=r.requestId;if(!map.has(k))map.set(k,[]);map.get(k)!.push(r);}return [...map.values()];};

function Approval({grant,role}:{grant:string;role:string}){
 const [rows,setRows]=useState<Increment[]>([]);const [picked,setPicked]=useState<Set<string>>(new Set());const [remark,setRemark]=useState('');
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [done,setDone]=useState('');
 const load=async()=>{setBusy(true);try{const r=await api<{increments:Increment[]}>(grant,'salary-increments?view=approval');setRows(r.increments);setPicked(new Set());setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 useEffect(()=>{void load();// eslint-disable-next-line react-hooks/exhaustive-deps
 },[grant]);
 const act=async(action:string)=>{setBusy(true);setError('');setDone('');
  try{const r=await api<{count:number;status:string;applied:number}>(grant,'salary-increments','POST',{action,ids:[...picked],remark});
   setDone(`${r.count} line${r.count===1?'':'s'}: ${r.status==='APPROVED'?`approved${r.applied?`, salary changed for ${r.applied}`:''} (Non-HPC from the effective date)`:r.status==='DIRECTOR'?'passed to the Directors':r.status.toLowerCase()}.`);setRemark('');await load();}
  catch(e){setError((e as Error).message);setBusy(false);}};
 const approver=role==='RHR'||role==='Director';
 const groups=groupByRequest(rows);
 const toggleAll=(list:Increment[],on:boolean)=>setPicked(s=>{const x=new Set(s);for(const r of list){if(on)x.add(r.id);else x.delete(r.id);}return x;});
 return <div className="inc-card">
  <p className="inc-msg">{approver?`Waiting for you as ${role}: ${rows.length} line${rows.length===1?'':'s'}. Tick the lines, then approve or reject (a reason is needed to reject).`:
   `Your requests still open: ${rows.length} line${rows.length===1?'':'s'}. Drafts can be submitted; a request still waiting for RHR can be cancelled with a reason.`}
   <button type="button" className="shift-refresh" aria-label="Read again" disabled={busy} onClick={()=>void load()}><RefreshCw/></button></p>
  {error&&<p className="error" role="alert">{error}</p>}{done&&<p className="inc-done" role="status">{done}</p>}
  {groups.map(g=>{const all=g.every(r=>picked.has(r.id));return <div key={g[0].requestId} className="table-scroll inc-request">
   <p className="lpc-runline"><label><input type="checkbox" checked={all} onChange={e=>toggleAll(g,e.target.checked)}/> <b>{g[0].no}</b></label>
    {g[0].site} · {typeName(g[0].salaryType)} · effective {dmy(g[0].effectiveDate)}{g[0].arrearFrom?` · arrears from ${dmy(g[0].arrearFrom)}, paid in ${monthText(g[0].arrearMonth)}`:''} · by {g[0].createdBy} · {g[0].statusText}{g[0].remark?` · ${g[0].remark}`:''}</p>
   <LineTable rows={g} picked={picked} onPick={id=>setPicked(s=>{const x=new Set(s);if(x.has(id))x.delete(id);else x.add(id);return x;})}/>
  </div>;})}
  {rows.length>0&&<div className="inc-actions">
   <label className="inc-remark">Remark<input value={remark} maxLength={500} onChange={e=>setRemark(e.target.value)} placeholder={approver?'Needed to reject':'Needed to cancel'}/></label>
   {approver?<><button type="button" className="lpc-go" disabled={busy||!picked.size} onClick={()=>void act('approve')}>Approve {picked.size||''}</button>
    <button type="button" className="inc-ghost danger" disabled={busy||!picked.size} onClick={()=>void act('reject')}>Reject</button></>
   :<><button type="button" className="lpc-go" disabled={busy||!picked.size} onClick={()=>void act('submit')}>Submit drafts to RHR</button>
    <button type="button" className="inc-ghost danger" disabled={busy||!picked.size} onClick={()=>void act('cancel')}>Cancel</button></>}
  </div>}
 </div>;
}

function LineTable({rows,picked,onPick}:{rows:Increment[];picked?:Set<string>;onPick?:(id:string)=>void}){
 const {sorted,sort,onSort}=useTableSort(rows,(r:Increment,k:string)=>k==='increasePct'?increasePct(r.oldAmount,r.newAmount)??'':(r as unknown as Record<string,string|number>)[k]);
 const H=({k,children,n}:{k:string;children:string;n?:boolean})=><SortableHeader scope="col" label={children} sortKey={k} sort={sort} onSort={onSort} className={n?'n':undefined}/>;
 return <table className="lpc-table">
  <thead><tr>{onPick&&<th scope="col">Pick</th>}<H k="no">Request</H><H k="employeeId">Employee ID</H><H k="name">Name</H><H k="site">Site / Project</H><H k="salaryType">Salary type</H>
   <H k="oldAmount" n>Present</H><H k="newAmount" n>New</H><H k="increasePct" n>Increase %</H><H k="effectiveDate">Effective</H><H k="arrearAmount" n>Arrear</H><H k="pfArrear" n>PF on arrear</H><H k="esiArrear" n>ESI on arrear</H>
   <H k="statusText">Status</H><H k="appliedAt">In payroll</H></tr></thead>
  <tbody>{sorted.map(r=><tr key={r.id}>{onPick&&<td><input type="checkbox" aria-label={`Pick ${r.name}`} checked={picked?.has(r.id)??false} onChange={()=>onPick(r.id)}/></td>}
   <td>{r.no}</td><td>{r.employeeId}</td><td>{r.name}</td><td>{r.site}</td><td>{typeName(r.salaryType)}</td>
   <td className="n">{per(r.oldAmount,r.unit)}</td><td className="n">{per(r.newAmount,r.unit)}</td><td className="n">{pct(increasePct(r.oldAmount,r.newAmount))}</td><td>{dmy(r.effectiveDate)}</td>
   <td className="n">{r.arrearAmount?rupees(r.arrearAmount):'—'}{r.arrearAmount?<small> {monthText(r.arrearMonth)}</small>:null}{r.paidIn?<small className="inc-paid"> · paid in {r.paidIn==='HR'?'HR Pulse payslip':'Pulse-II salary sheet'} {r.paidRef}</small>:null}</td><td className="n">{rupees(r.pfArrear)}</td><td className="n">{rupees(r.esiArrear)}</td>
   <td title={r.trail.map(t=>`${when(t.at)} ${t.action} – ${t.by}${t.remark?': '+t.remark:''}`).join('\n')}>{r.statusText}</td>
   <td>{r.appliedAt?when(r.appliedAt):r.status==='APPROVED'?`From ${dmy(r.effectiveDate)}`:'—'}</td></tr>)}</tbody></table>;
}

function useRegister(grant:string,status=''){
 const [rows,setRows]=useState<Increment[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(true);
 const load=async()=>{setBusy(true);try{setRows((await api<{increments:Increment[]}>(grant,`salary-increments?view=register${status?`&status=${status}`:''}`)).increments);setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 useEffect(()=>{void load();// eslint-disable-next-line react-hooks/exhaustive-deps
 },[grant,status]);
 return {rows,error,busy,load};
}

function Register({grant}:{grant:string}){
 const [status,setStatus]=useState('');const {rows,error,busy,load}=useRegister(grant,status);
 return <div className="inc-card">
  <div className="inc-filter"><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option>
   {[['DRAFT','Draft'],['RHR','Waiting for RHR'],['DIRECTOR','Waiting for Director'],['APPROVED','Approved'],['REJECTED','Rejected'],['CANCELLED','Cancelled']].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <button type="button" className="shift-refresh" aria-label="Read again" disabled={busy} onClick={()=>void load()}><RefreshCw/></button><span>{busy?'Loading…':`${rows.length} lines`}</span></div>
  {error&&<p className="error" role="alert">{error}</p>}
  {rows.length>0?<div className="table-scroll"><LineTable rows={rows}/></div>:!busy&&<p className="lpc-empty">No increment yet.</p>}
 </div>;
}

function EmployeeDetails({grant}:{grant:string}){
 const [id,setId]=useState('');const [data,setData]=useState<{people:Person[];increments:Increment[]}|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const find=async()=>{if(!id.trim())return;setBusy(true);setError('');try{setData(await api(grant,`salary-increments?view=employee&employee=${encodeURIComponent(id.trim())}`));}catch(e){setError((e as Error).message);setData(null);}finally{setBusy(false);}};
 return <div className="inc-card">
  <form className="inc-filter" onSubmit={e=>{e.preventDefault();void find();}}><label>Employee ID<input value={id} onChange={e=>setId(e.target.value.toUpperCase())} placeholder="CMLL…"/></label>
   <button type="submit" className="lpc-go" disabled={busy||!id.trim()}>Show</button></form>
  {error&&<p className="error" role="alert">{error}</p>}
  {data&&(data.people.length?data.people.map(p=><div key={p.employeeId+p.site} className="lpc-kpis inc-person">
   <div><small>Employee</small><b>{p.name}</b><small>{p.employeeId} · {p.designation||'—'}</small></div>
   <div><small>Site / Project</small><b>{p.site}</b><small>{p.status||'—'}</small></div>
   <div><small>Salary type</small><b>{typeName(p.salaryType)}</b><small>{p.skill?`Skill ${p.skill}`:''}</small></div>
   <div><small>Present {p.salaryType==='HPC'?'BASIC a day':'gross a month'}</small><b>{p.current?rupees(p.current):'Not set'}</b></div>
  </div>):<p className="lpc-empty">Not in Employee Master, or outside your sites.</p>)}
  {data&&data.increments.length>0&&<div className="table-scroll"><LineTable rows={data.increments}/></div>}
  {data&&data.people.length>0&&!data.increments.length&&<p className="lpc-empty">No increment for this employee yet.</p>}
 </div>;
}

function Summary({grant}:{grant:string}){
 const {rows,error,busy}=useRegister(grant);
 const lines=useMemo(()=>{const map=new Map<string,{site:string;type:string;count:number;pending:number;approved:number;increase:number;arrear:number}>();
  for(const r of rows){if(['CANCELLED','REJECTED'].includes(r.status))continue;const k=r.site+'|'+r.salaryType;
   const x=map.get(k)||{site:r.site,type:typeName(r.salaryType),count:0,pending:0,approved:0,increase:0,arrear:0};
   x.count++;if(r.status==='APPROVED')x.approved++;else x.pending++;x.increase+=r.unit==='day'?(r.newAmount-r.oldAmount)*26:r.newAmount-r.oldAmount;x.arrear+=r.arrearAmount;map.set(k,x);}
  return [...map.values()].sort((a,b)=>a.site.localeCompare(b.site)||a.type.localeCompare(b.type));},[rows]);
 const sum=(k:'count'|'pending'|'approved'|'increase'|'arrear')=>lines.reduce((s,l)=>s+l[k],0);
 return <div className="inc-card">{error&&<p className="error" role="alert">{error}</p>}
  {busy?<p className="inc-msg">Loading…</p>:lines.length?<div className="table-scroll"><table className="lpc-table">
   <thead><tr><th scope="col">Site / Project</th><th scope="col">Salary type</th><th scope="col" className="n">Employees</th><th scope="col" className="n">Waiting</th><th scope="col" className="n">Approved</th><th scope="col" className="n">Increase a month</th><th scope="col" className="n">Arrears</th></tr></thead>
   <tbody>{lines.map(l=><tr key={l.site+l.type}><td>{l.site}</td><td>{l.type}</td><td className="n">{l.count}</td><td className="n">{l.pending}</td><td className="n">{l.approved}</td><td className="n">{rupees(Math.round(l.increase))}</td><td className="n">{rupees(Math.round(l.arrear))}</td></tr>)}</tbody>
   <tfoot><tr><td colSpan={2}>Total</td><td className="n">{sum('count')}</td><td className="n">{sum('pending')}</td><td className="n">{sum('approved')}</td><td className="n">{rupees(Math.round(sum('increase')))}</td><td className="n">{rupees(Math.round(sum('arrear')))}</td></tr></tfoot>
  </table><p className="lpc-note">Drafts and requests waiting for approval are counted as waiting; rejected and cancelled ones are left out. HPC: the increase a day × 26.</p></div>:<p className="lpc-empty">No increment yet.</p>}
 </div>;
}

const ACTIONS:Record<string,string>={DRAFT:'Saved draft',SUBMIT:'Submitted to RHR',APPROVE:'Approved',REJECT:'Rejected',CANCEL:'Cancelled',APPLY:'Salary changed in payroll'};
function History({grant}:{grant:string}){
 const [rows,setRows]=useState<{actor:string;action:string;detail:Record<string,unknown>;at:string}[]>([]);const [error,setError]=useState('');
 useEffect(()=>{let live=true;api<{history:typeof rows}>(grant,'salary-increments?view=history').then(r=>live&&setRows(r.history)).catch(e=>live&&setError((e as Error).message));return()=>{live=false;};},[grant]);
 return <div className="inc-card">{error&&<p className="error" role="alert">{error}</p>}
  {rows.length?<div className="table-scroll"><table className="lpc-table"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Employee</th><th scope="col">Details</th></tr></thead>
   <tbody>{rows.map((r,i)=><tr key={i}><td>{when(r.at)}</td><td>{r.actor}</td><td>{ACTIONS[r.action]||r.action}</td><td>{String(r.detail?.name??'')} {r.detail?.employeeId?`(${String(r.detail.employeeId)})`:''}</td>
    <td>{[r.detail?.request,r.detail?.remark,r.detail?.employees?`${(r.detail.employees as string[]).length} employees`:''].filter(Boolean).map(String).join(' · ')}</td></tr>)}</tbody></table></div>
  :<p className="lpc-empty">Nothing yet.</p>}
 </div>;
}

function RuleBook(){
 return <div className="inc-card inc-rules">
  <h2>How an increment is worked out</h2>
  <ol>
   <li><b>Non-HPC and Site Staff</b>: the monthly gross as Employee Master shows it. Increment by % of gross, a fixed amount a month, or the new gross. Increment (%) and Increment amount stand side by side: type either and the other is fetched; the one typed is saved.</li>
   <li><b>HPC</b>: BASIC a day from Other Masters › Salary Head Master (the site's value of the skill category, the person's own entry over it). Increment by % of BASIC, an amount a day, or the new BASIC a day.</li>
   <li><b>Salary effective date</b>: the revised salary is paid for the whole month of this date, from that month's payroll.</li>
   <li><b>Arrears</b>: from "Arrear from" to the end of the month before the effective month, the monthly difference counted by calendar days (HPC: the difference a day × 26 days a month). Paid once in the arrear pay month, as an earning taxed as normal salary. The arrear of a line can be typed instead.</li>
   <li><b>PF / ESI on arrears</b> (shown as estimates): PF 12% of the arrear; ESI 0.75% when the new gross is ₹21,000 or less. When the gross crosses ₹21,000, ESI continues to the end of the contribution period (April–September / October–March). Payroll works out the final figures.</li>
   <li><b>One increment per person and effective date</b>: a second one is refused until the first is cancelled or rejected. A person who has left is not taken.</li>
  </ol>
  <h2>Approval</h2>
  <ol>
   <li><b>Office HR</b> (a login with Payroll Management) saves and submits to RHR, or keeps a draft. A request still waiting for RHR can be cancelled with a reason.</li>
   <li><b>RHR</b> (Vinod Pinjarkar, Virat Singh, Rohit Karade) approves or rejects line by line; an RHR never passes a request they raised.</li>
   <li><b>Director</b> (Mohit, Manish, Rahul Chadda) gives the final approval. The CALIBER HR bot tells each next step.</li>
  </ol>
  <h2>What the Director's approval changes</h2>
  <ul>
   <li>HPC: a new Employee Salary entry in Salary Head Master with the new BASIC from the effective date, read by Payroll Processing and Pulse-II.</li>
   <li>Non-HPC / Site Staff: on the effective date the Employee Master monthly gross (and the joining record's) becomes the new gross, which Pulse-II's salary master reads; an HR Pulse salary structure is revised by the same ratio from the effective month.</li>
   <li>Arrears: paid once, in HR Pulse's Payroll Processing as "Increment arrear" or in Pulse-II's salary sheet of the arrear pay month, whichever takes it first: a finalized HR Pulse payslip, or a Pulse-II sheet saved by Office HR. The other then leaves it out. The Register says where it was paid.</li>
   <li>A payslip or salary sheet already finalized is never changed.</li>
  </ul>
 </div>;
}

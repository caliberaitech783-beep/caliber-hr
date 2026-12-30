import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Award,Plus,RefreshCw,Search} from 'lucide-react';
import {api} from './api';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {gratuityOf,checkNominees,REASONS,PAYEES,RELATIONS,FORFEIT,type Nominee} from '../server/gratuity-rules.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel,dmy} from './MasterParts';
import {timeTaken} from './timeTaken';
import {claimPaper,formFPaper,formLPaper,printPaper} from './gratuityPapers';
import './shift-master.css';

/* Payroll Management › Gratuity (owner, 23 Dec 2026: "have we created any form for GRATUITY"; shown
   docs/Gratuity-Form-Preview.html with ten points and a suggested answer each, "Yes, build it").
   Four tabs: who is eligible at a site, the claim form, the nomination (Form F) and the register. The server works out
   every figure (server/gratuity.mjs); the amount shown while typing uses the same rules (server/gratuity-rules.mjs). */
type Site={id:string;name:string};
type Trail={step:string;action:string;by:string;at:string;remark?:string;release?:number};
export type Claim={id:string;no:string;employeeId:string;name:string;site:string;department:string;designation:string;scheme:string;joiningDate:string;lastDay:string;reason:string;
 breakDays:number;basic:number;basicWorked:number;basicNote:string;basicReason:string;years:number;service:string;worked:number;amount:number;toCheck:boolean;forfeited:boolean;
 payee:string;remarks:string;status:string;statusText:string;canDecide:boolean;late:boolean;addedBy:string;addedAt:string;sentAt:string|null;paidOn:string;paidRef:string;paidBy:string;
 cancelledBy:string;cancelReason:string;approval:{route?:Record<string,string[]>;raisedBy?:string;trail?:Trail[]}|null};
type Line={employeeId:string;name:string;designation:string;department:string;status:string;left:boolean;leavingDate:string;joiningDate:string;joiningWritten:string;scheme:string;basic:number;
 service:string;years:number;position:'ELIGIBLE'|'CHECK'|'NOT_YET'|'NO_DATE';eligibleFrom:string;amount:number;nominated:boolean;claim:{no:string;status:string;statusText:string;amount:number}|null};
export type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string;left:boolean;leavingDate:string;joiningDate:string;joiningWritten:string;
 scheme:string;basic:number;basicNote:string;bank:string;previousId:string};
export type Nomination={nominees:Nominee[];witness1:string;witness2:string;nominatedOn:string;savedBy:string;savedAt:string;version:number};
type PersonView={today:string;person:Person;nomination:Nomination|null;offered:Nominee[];claim:Claim|null};
type Tab='who'|'claim'|'nom'|'register'|'settlement';

export const rupees=(value:number)=>'₹'+Number(value||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const POSITION:Record<Line['position'],[string,string]>={ELIGIBLE:['Eligible','ok'],CHECK:['To check: 4 y 240 d+','amber'],NOT_YET:['Not yet 5 years','grey'],NO_DATE:['No date of joining','warn']};
const STATUS_TONE:Record<string,string>={DRAFT:'grey',OFFICE_HR:'amber',RHR:'amber',DIRECTOR:'amber',APPROVED:'ok',PAID:'ok',FORFEITED:'warn',REJECTED:'warn',CANCELLED:'grey'};
const STEP:Record<string,string>={OFFICE_HR:'Office HR',RHR:'RHR',DIRECTOR:'Director'};
const waitingWith=(claim:Claim)=>STEP[claim.status]?`${STEP[claim.status]}: ${(claim.approval?.route?.[claim.status==='OFFICE_HR'?'officeHr':claim.status==='RHR'?'rhr':'directors']||[]).join(', ')}`
 :claim.status==='PAID'?`${dmy(claim.paidOn)} · ${claim.paidRef}`:claim.status==='CANCELLED'?`${claim.cancelledBy}: ${claim.cancelReason}`:claim.status==='APPROVED'?'Full & final settlement, or Record as paid':'';
const blankNominee=():Nominee=>({name:'',relation:'',dob:'',address:'',share:0});
const SHOWN=300;
const WHO_COLUMNS=[['Employee','name'],['Date of joining','joiningDate'],['Service','years'],['Status','status'],['Nomination','nominated'],['Gratuity as on today','amount'],['Position','position']] as const;
const REG_COLUMNS=[['Claim no.','no'],['Employee','name'],['Site','site'],['Left on','lastDay'],['Reason','reason'],['Years','years'],['Last Basic','basic'],['Gratuity','amount'],['Status','statusText']] as const;

export default function Gratuity({grant,actor}:{grant:string;actor:string}){
 const[tab,setTab]=useState<Tab>('who');
 const[claims,setClaims]=useState<Claim[]>([]),[sites,setSites]=useState<Site[]>([]),[approverOnly,setApproverOnly]=useState(false),[today,setToday]=useState('');
 const[site,setSite]=useState(''),[lines,setLines]=useState<Line[]|null>(null),[show,setShow]=useState('all'),[query,setQuery]=useState(''),[more,setMore]=useState(SHOWN);
 const[find,setFind]=useState(''),[view,setView]=useState<PersonView|null>(null);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[open,setOpen]=useState<Claim|null>(null);

 async function load(){
  setLoading(true);
  try{
   const r=await api<{today:string;approverOnly:boolean;sites:Site[];claims:Claim[]}>(grant,'gratuity');
   setClaims(r.claims);setSites(r.sites);setApproverOnly(r.approverOnly);setToday(r.today);
   if(r.approverOnly)setTab('register');else if(r.sites.length===1)setSite(current=>current||r.sites[0].id);
   setOpen(current=>current?r.claims.find(c=>c.id===current.id)||null:null);
  }catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[grant]);
 async function loadSite(id=site){
  if(!id){setLines(null);return;}
  setBusy(true);setError('');
  try{setLines((await api<{people:Line[]}>(grant,'gratuity?view=site&site='+encodeURIComponent(id),'GET',undefined,60000)).people);setMore(SHOWN);}
  catch(e){setError((e as Error).message);setLines(null);}finally{setBusy(false);}
 }
 useEffect(()=>{void loadSite(site);},[site]);
 async function openPerson(employeeId:string,to:Tab){
  const id=employeeId.trim();
  if(id.length<2){setError('Type the Employee ID.');return;}
  setBusy(true);setError('');setMessage('');
  try{setView(await api<PersonView>(grant,'gratuity?view=person&employee='+encodeURIComponent(id)));setFind(id);setTab(to);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const refresh=async(note:string)=>{setMessage(note);await load();if(site)await loadSite(site);if(view)setView(await api<PersonView>(grant,'gratuity?view=person&employee='+encodeURIComponent(view.person.employeeId)).catch(()=>view));};

 const shownLines=useMemo(()=>(lines||[]).filter(l=>(show==='all'||(show==='eligible'&&l.position==='ELIGIBLE')||(show==='check'&&l.position==='CHECK')||(show==='left'&&l.left)||(show==='nom'&&!l.nominated))
  &&matchesSmartSearch(query,l.employeeId,l.name,l.designation,l.department)),[lines,show,query]);
 const who=useTableSort(shownLines,(l:Line,key:string)=>key==='nominated'?(l.nominated?'On record':'Missing'):key==='position'?POSITION[l.position][0]:l[key as keyof Line] as string|number);
 const reg=useTableSort(claims,(c:Claim,key:string)=>c[key as keyof Claim] as string|number);
 const active=(lines||[]).filter(l=>!l.left);
 const tiles:[string,string|number,string][]=lines?[['Employees',lines.length,''],['Completed 5 years',lines.filter(l=>l.years>=5&&l.position==='ELIGIBLE').length,'ok'],
  ['To check (4 y 240 d+)',lines.filter(l=>l.position==='CHECK').length,'amber'],['Nomination missing',active.filter(l=>!l.nominated).length,'warn'],
  ['Payable if all working left today',rupees(active.reduce((sum,l)=>sum+l.amount,0)),'']]
  :[['Claims',claims.length,''],['Waiting for approval',claims.filter(c=>STEP[c.status]).length,'amber'],['Approved, to be paid',claims.filter(c=>c.status==='APPROVED').length,'ok'],
   ['Older than 20 days',claims.filter(c=>c.late).length,'warn'],['Paid',rupees(claims.filter(c=>c.status==='PAID').reduce((sum,c)=>sum+c.amount,0)),'']];

 return <section className="shift-master" aria-labelledby="gratuity-title">
  <div className="shift-title"><span className="shift-icon"><Award/></span><div><small>PAYROLL MANAGEMENT</small><h1 id="gratuity-title">Gratuity</h1>
   <p>Nomination (Form F), the claim with its calculation, approval by Office HR → RHR → Director, and the register. Gratuity = last drawn Basic × 15 ÷ 26 × completed years, at most ₹20,00,000.</p></div></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="mp-kpis" aria-label="Gratuity figures">{tiles.map(([label,value,tone])=><div key={label} className={`mp-kpi ${tone}`}><span>{label}</span><strong>{loading?'…':typeof value==='number'?value.toLocaleString('en-IN'):value}</strong></div>)}</div>
  <div className="mp-bar">
   <Pills label="Gratuity tabs" value={tab} onChange={value=>{setTab(value);setError('');}} options={approverOnly?[{value:'register',label:'Gratuity register'}]
    :[{value:'who',label:'1 · Who is eligible'},{value:'claim',label:'2 · Gratuity claim form'},{value:'nom',label:'3 · Nomination (Form F)'},{value:'register',label:`4 · Gratuity register${claims.some(c=>c.canDecide)?` (${claims.filter(c=>c.canDecide).length} for you)`:''}`},
     {value:'settlement',label:'5 · Settlement form (all employee types)'}]}/>
   <span className="mp-grow"/>
   <button type="button" className="shift-refresh" style={{marginLeft:0}} aria-label="Refresh gratuity" disabled={loading||busy} onClick={()=>void refresh('')}><RefreshCw size={18}/></button></div>

  {tab==='who'&&<section className="mp-card"><h2>Employees and their gratuity position</h2>
   <div className="mp-bar"><label>Site<select aria-label="Site" value={site} onChange={event=>setSite(event.target.value)}><option value="">Choose a site</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <input type="search" aria-label="Search the employees" data-smart-search placeholder="Search ID, name or designation" value={query} onChange={event=>setQuery(event.target.value)}/>
    <Pills label="Show" value={show} onChange={setShow} options={[{value:'all',label:'All'},{value:'eligible',label:'Eligible'},{value:'check',label:'To check'},{value:'left',label:'Left'},{value:'nom',label:'Nomination missing'}]}/></div>
   {!site&&<p className="shift-help">Choose a site to see its employees.</p>}
   {site&&lines&&<div className="table-scroll" role="region" aria-label="Gratuity position of the employees" tabIndex={0}><table className="mp-table" data-smart-print-list="gratuity-who">
    <thead><tr>{WHO_COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" className={key==='amount'?'mp-num':undefined} label={label} sortKey={key} sort={who.sort} onSort={who.onSort}/>)}<th scope="col" className="row-action-heading">Actions</th></tr></thead>
    <tbody>{who.sorted.slice(0,more).map(l=><tr key={l.employeeId}>
     <td className="mp-who"><strong>{l.name}</strong><span><span>{l.employeeId}</span>{l.designation?` · ${l.designation}`:''}</span></td>
     <td>{dmy(l.joiningDate)||<span className="mp-dim">{l.joiningWritten||'Not on record'}</span>}</td><td>{l.service||'—'}</td>
     <td>{l.left?<span className="mp-chip warn">{l.status||'LEFT'}{l.leavingDate?` ${dmy(l.leavingDate)}`:''}</span>:<span className="mp-chip ok">{l.status||'Working'}</span>}</td>
     <td><span className={`mp-chip ${l.nominated?'ok':'amber'}`}>{l.nominated?'On record':'Missing'}</span></td>
     <td className="mp-num">{l.amount?<strong>{rupees(l.amount)}</strong>:'—'}{!l.basic&&l.position!=='NO_DATE'&&<div className="mp-dim">Basic not on record</div>}</td>
     <td><span className={`mp-chip ${POSITION[l.position][1]}`}>{POSITION[l.position][0]}</span>{l.position==='NOT_YET'&&<div className="mp-dim">from {dmy(l.eligibleFrom)}</div>}
      {l.claim&&<div className="mp-dim">{l.claim.no}: {l.claim.statusText}</div>}</td>
     <td><div className="mp-acts"><button type="button" className="shift-pick" disabled={busy} aria-label={`Gratuity claim of ${l.name}`} onClick={()=>void openPerson(l.employeeId,'claim')}>{l.claim?'Open claim':'Work out'}</button>
      <button type="button" className="shift-pick" disabled={busy} aria-label={`Form F of ${l.name}`} onClick={()=>void openPerson(l.employeeId,'nom')}>Form F</button></div></td></tr>)}</tbody>
   </table>{!shownLines.length&&<p className="mp-empty">No employee matches.</p>}
    {shownLines.length>more&&<p className="shift-help"><button type="button" className="mp-ghost mp-small" onClick={()=>setMore(n=>n+SHOWN)}>Show {Math.min(SHOWN,shownLines.length-more)} more</button> {more} of {shownLines.length} shown.</p>}</div>}
   <p className="shift-footnote">“Gratuity as on today” is what would be payable if the person left today (for a person who has left: on the leaving date). Nothing is paid until a claim is approved.</p>
  </section>}

  {(tab==='claim'||tab==='nom')&&<section className="mp-card"><h2>{tab==='claim'?'Gratuity claim form':'Nomination for gratuity (Form F)'}</h2>
   <form className="mp-bar" aria-label="Find the employee" onSubmit={(event:FormEvent)=>{event.preventDefault();void openPerson(find,tab);}}>
    <label>Employee ID<input aria-label="Employee ID" value={find} maxLength={40} placeholder="CMLL1234" onChange={event=>setFind(event.target.value)}/></label>
    <button className="primary mp-add" disabled={busy||find.trim().length<2}><Search size={16}/>Fetch from Employee Master</button></form>
   {!view&&<p className="shift-help">Type the Employee ID, or press Work out / Form F on a line of “Who is eligible”.</p>}
   {view&&tab==='claim'&&<ClaimForm key={view.person.employeeId+(view.claim?.id||'')+(view.claim?.status||'')} grant={grant} view={view} busy={busy} setBusy={setBusy} onError={setError}
     onDone={refresh} onOpen={setOpen} onNominate={()=>setTab('nom')}/>}
   {view&&tab==='nom'&&<NominationForm key={view.person.employeeId+(view.nomination?.version||0)} grant={grant} view={view} busy={busy} setBusy={setBusy} onError={setError} onDone={refresh}/>}
  </section>}

  {tab==='register'&&<section className="mp-card"><h2>Gratuity register</h2>
   <div className="table-scroll" role="region" aria-label="Gratuity register" tabIndex={0}><table className="mp-table" data-smart-print-list="gratuity-register">
    <thead><tr>{REG_COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" className={['years','basic','amount'].includes(key)?'mp-num':undefined} label={label} sortKey={key} sort={reg.sort} onSort={reg.onSort}/>)}
     <th scope="col">Waiting with / Paid on</th><th scope="col" className="row-action-heading">Actions</th></tr></thead>
    <tbody>{reg.sorted.map(c=><tr key={c.id} className={c.status==='CANCELLED'?'mp-off':''}>
     <td>{c.no}{c.late&&<div><span className="mp-chip warn">Older than 20 days</span></div>}</td>
     <td className="mp-who"><strong>{c.name}</strong><span><span>{c.employeeId}</span>{c.designation?` · ${c.designation}`:''}</span></td><td>{c.site}</td><td>{dmy(c.lastDay)}</td><td>{c.reason}</td>
     <td className="mp-num">{c.years}</td><td className="mp-num">{rupees(c.basic)}</td>
     <td className="mp-num"><strong>{rupees(c.amount)}</strong>{c.forfeited&&<div className="mp-dim">worked out {rupees(c.worked)}</div>}</td>
     <td><span className={`mp-chip ${STATUS_TONE[c.status]||'grey'}`}>{c.statusText}</span>{c.toCheck&&<div className="mp-dim">To check: 4 y 240 d+</div>}{c.forfeited&&c.status!=='FORFEITED'&&<div className="mp-dim">Forfeited: Director to decide</div>}</td>
     <td>{waitingWith(c)}{STEP[c.status]&&c.sentAt&&<div className="mp-dim">since {timeTaken(c.approval?.trail?.at(-1)?.at||c.sentAt,new Date().toISOString())}</div>}</td>
     <td><div className="mp-acts"><button type="button" className="shift-pick" aria-label={`Open claim ${c.no}`} onClick={()=>{setOpen(c);setError('');setMessage('');}}>{c.canDecide?'Approve / Reject':'Open'}</button></div></td></tr>)}</tbody>
   </table>{!loading&&!claims.length&&<p className="shift-help">No gratuity claim yet.</p>}</div>
   <p className="shift-footnote">The law asks for payment within 30 days of the claim: a claim sent more than 20 days ago and not paid is marked and told once to the RHR. An approved claim is paid in Full &amp; final settlement (Payroll Processing), or recorded here as paid.</p>
  </section>}

  {tab==='settlement'&&<section className="mp-card"><h2>Gratuity settlement form (all employee types)</h2>
   <p className="mp-note">A working sheet for permanent, fixed-term, contract, daily-rated, piece-rated and seasonal employees, with its own rules and settings. <b>Forms saved here are kept in this browser only</b>: they are not a claim, are not sent for approval and pay nothing. To pay a gratuity, raise the claim on tab 2.</p>
   <SettlementFrame/>
  </section>}

  {open&&<ClaimPanel grant={grant} actor={actor} claim={open} today={today} approverOnly={approverOnly} onClose={()=>setOpen(null)} onDone={refresh}/>}
 </section>;
}

/* Tab 5 (owner, 23 Dec 2026, with his file gratuity-form.html: "make this also in it as tab"): his Gratuity Settlement Form,
   shown as it is in a frame (public/gratuity-settlement-form.html). It keeps its forms in this browser only. */
function SettlementFrame(){
 const frame=useRef<HTMLIFrameElement>(null);
 const[height,setHeight]=useState(900);
 useEffect(()=>{
  const iframe=frame.current;if(!iframe)return;
  let observer:ResizeObserver|undefined;
  const fit=()=>{
   const doc=iframe.contentDocument;if(!doc?.body)return;
   setHeight(Math.max(window.innerHeight-160,doc.documentElement.scrollHeight,doc.body.scrollHeight));
   if(typeof ResizeObserver!=='undefined'){observer?.disconnect();observer=new ResizeObserver(fit);observer.observe(doc.body);}
  };
  iframe.addEventListener('load',fit);if(iframe.contentDocument?.readyState==='complete')fit();
  window.addEventListener('resize',fit);
  return()=>{iframe.removeEventListener('load',fit);window.removeEventListener('resize',fit);observer?.disconnect();};
 },[]);
 return <iframe ref={frame} title="Gratuity settlement form" src="./gratuity-settlement-form.html" style={{height,width:'100%',border:0,display:'block'}}
  sandbox="allow-scripts allow-forms allow-modals allow-same-origin allow-downloads"/>;
}

function Calc({joiningDate,lastDay,reason,basic,breakDays}:{joiningDate:string;lastDay:string;reason:string;basic:number;breakDays:number}){
 const w=gratuityOf({joiningDate,lastDay,reason,basic,breakDays});
 return <div className={`mp-calc${w.position==='NOT_YET'?' bad':''}`} aria-live="polite" aria-label="Gratuity calculation">
  <div><b>Service:</b> {dmy(joiningDate)} to {dmy(lastDay)} = <b>{w.text}</b> → <b>{w.years} completed year{w.years===1?'':'s'}</b>{w.years>w.service.years?' (the part above 6 months counts as one more year)':''}</div>
  <div><b>Calculation:</b> {rupees(basic)} × 15 ÷ 26 × {w.years} = {rupees(w.uncapped)}{w.capped?' → limited to ₹20,00,000':''}</div>
  <div><strong>Gratuity payable: {rupees(w.amount)}</strong></div>
  {w.position==='NOT_YET'&&<div>Not eligible: less than 5 years of continuous service. Eligible from {dmy(w.eligibleFrom)}.</div>}
  {w.position==='CHECK'&&<div>To check: 4 years and {w.service.extraDays} days in the 5th year (240 or more). Paid only on the Director’s word.</div>}
  {w.noMinimum&&<div>{reason}: the 5 years are not needed.</div>}
  {w.forfeit&&w.position!=='NOT_YET'&&<div>{reason}: worked out {rupees(w.worked)}, payable ₹0 until a Director releases a part or all of it with a written reason.</div>}
 </div>;
}

type FormProps={grant:string;view:PersonView;busy:boolean;setBusy:(busy:boolean)=>void;onError:(message:string)=>void;onDone:(note:string)=>Promise<void>};
function ClaimForm({grant,view,busy,setBusy,onError,onDone,onOpen,onNominate}:FormProps&{onOpen:(claim:Claim)=>void;onNominate:()=>void}){
 const{person,claim,nomination,today}=view,draft=claim?.status==='DRAFT'?claim:null,locked=!!claim&&!draft&&!['REJECTED'].includes(claim.status);
 const[lastDay,setLastDay]=useState(draft?.lastDay||person.leavingDate||today),[reason,setReason]=useState(draft?.reason||'Resignation'),[breakDays,setBreakDays]=useState(String(draft?.breakDays??0));
 const[basic,setBasic]=useState(String(draft?.basic||person.basic||'')),[basicReason,setBasicReason]=useState(draft?.basicReason||''),[payee,setPayee]=useState(draft?.payee||PAYEES[0]),[remarks,setRemarks]=useState(draft?.remarks||'');
 const typed=Number(basic)||0,differs=typed!==person.basic;
 async function save(send:boolean){
  setBusy(true);onError('');
  try{
   const r=await api<{no:string;name:string;statusText:string;amount:number;waitingFor?:string;approvers?:string[]}>(grant,'gratuity','POST',
    {action:'claim',employeeId:person.employeeId,lastDay,reason,breakDays:Number(breakDays)||0,basic:typed,basicReason,payee,remarks,send});
   await onDone(send?`Gratuity claim ${r.no} of ${r.name} (${rupees(r.amount)}) is sent to ${r.waitingFor}: ${(r.approvers||[]).join(', ')}.`:`Gratuity claim ${r.no} of ${r.name} is kept as a draft.`);
  }catch(e){onError((e as Error).message);}finally{setBusy(false);}
 }
 return <div>
  <div className="shift-fields" aria-label="Employee">
   <label>Name<input readOnly value={person.name}/></label><label>Designation · Site<input readOnly value={`${person.designation||'—'} · ${person.site}`}/></label>
   <label>Salary scheme<input readOnly value={person.scheme}/></label><label>Status in Employee Master<input readOnly value={`${person.status||'—'}${person.leavingDate?' · left '+dmy(person.leavingDate):''}`}/></label>
   <label>Date of joining<input readOnly value={dmy(person.joiningDate)||person.joiningWritten||'Not on record'}/></label><label>Bank account<input readOnly value={person.bank||'No bank details on record'}/></label>
  </div>
  {person.previousId&&<p className="mp-note">Previous service under {person.previousId} is not counted: only the present service counts for gratuity.</p>}
  {!person.joiningDate&&<p className="error" role="alert">The date of joining is not on record as one clear date in Employee Master{person.joiningWritten?` (written: ${person.joiningWritten})`:''}. Enter it there first (Employee Master › Edit).</p>}
  {locked&&claim&&<p className="mp-note">Gratuity claim {claim.no} is on record: {claim.statusText}, {rupees(claim.amount)}. <button type="button" className="mp-ghost mp-small" onClick={()=>onOpen(claim)}>Open the claim</button></p>}
  {claim?.status==='REJECTED'&&<p className="mp-note">Claim {claim.no} was rejected ({claim.approval?.trail?.at(-1)?.remark||'no reason'}). A new claim can be sent below.</p>}
  {!locked&&person.joiningDate&&<form aria-label="Gratuity claim form" onSubmit={(event:FormEvent)=>{event.preventDefault();void save(true);}}><fieldset disabled={busy}>
   <div className="shift-fields">
    <label>Last working day<input type="date" required aria-label="Last working day" min={person.joiningDate} value={lastDay} onChange={event=>setLastDay(event.target.value)}/></label>
    <label>Reason for leaving<select aria-label="Reason for leaving" value={reason} onChange={event=>{setReason(event.target.value);if(event.target.value==='Death'&&payee===PAYEES[0])setPayee(nomination?PAYEES[1]:PAYEES[2]);}}>{REASONS.map(r=><option key={r}>{r}</option>)}</select></label>
    <label>Days not counted (break in service)<input type="number" min={0} step={1} aria-label="Days not counted" value={breakDays} onChange={event=>setBreakDays(event.target.value)}/></label>
    <label>Last drawn Basic (₹ a month)<input type="number" required min={1} step={0.01} inputMode="decimal" aria-label="Last drawn Basic" value={basic} onChange={event=>setBasic(event.target.value)}/><small className="mp-dim">{person.basicNote}</small></label>
    {differs&&<label className="mp-full">Why this Basic{person.basic?` (worked out: ${rupees(person.basic)})`:''}<input required minLength={5} maxLength={300} aria-label="Why this Basic" value={basicReason} onChange={event=>setBasicReason(event.target.value)}/></label>}
    <label>Paid to<select aria-label="Paid to" value={payee} onChange={event=>setPayee(event.target.value)}>{PAYEES.map(p=><option key={p}>{p}</option>)}</select></label>
    <label>Remarks<input maxLength={500} placeholder="Optional" value={remarks} onChange={event=>setRemarks(event.target.value)}/></label>
   </div>
   <Calc joiningDate={person.joiningDate} lastDay={lastDay} reason={reason} basic={typed} breakDays={Number(breakDays)||0}/>
   {!nomination&&<p className="mp-note">Nomination missing for this employee. <button type="button" className="mp-ghost mp-small" onClick={onNominate}>Fill Form F</button></p>}
   {!person.left&&<p className="mp-note">{person.name} is still {person.status||'working'} in Employee Master: the claim can be kept as a draft, and sent once the Employee Separation is approved, or Status is LEFT with the leaving date.</p>}
   {FORFEIT.includes(reason)&&<p className="mp-note">The claim still goes to the Director, who confirms the forfeiture or releases a part or all.</p>}
   <ol className="mp-steps"><li className="on">1 Site / Office HR fills</li><li aria-hidden="true">›</li><li>2 RHR checks</li><li aria-hidden="true">›</li><li>3 Director approves</li><li aria-hidden="true">›</li><li>4 Paid in Full &amp; final settlement</li></ol>
   <div className="mp-foot"><button className="primary shift-add" disabled={busy||!person.left}><Plus size={16}/> Save &amp; send for approval</button>
    <button type="button" className="mp-ghost" disabled={busy} onClick={()=>void save(false)}>Save draft</button></div>
  </fieldset></form>}
 </div>;
}

function NominationForm({grant,view,busy,setBusy,onError,onDone}:FormProps){
 const{person,nomination,offered,today}=view;
 const start=nomination?.nominees.length?nomination.nominees:offered.length?offered.map(n=>({...n,relation:RELATIONS.includes(n.relation)?n.relation:''})):[{...blankNominee(),share:100}];
 const[rows,setRows]=useState<Nominee[]>(start),[witness1,setWitness1]=useState(nomination?.witness1||''),[witness2,setWitness2]=useState(nomination?.witness2||''),[date,setDate]=useState(nomination?.nominatedOn||today);
 const set=(i:number,key:keyof Nominee,value:string)=>setRows(list=>list.map((row,k)=>k===i?{...row,[key]:key==='share'?Number(value)||0:value}:row));
 const total=Math.round(rows.reduce((sum,row)=>sum+(Number(row.share)||0),0)*100)/100,checked=checkNominees(rows);
 async function save(event:FormEvent){
  event.preventDefault();setBusy(true);onError('');
  try{
   const r=await api<{name:string;employeeId:string;nominees:number}>(grant,'gratuity','POST',{action:'nomination',employeeId:person.employeeId,nominees:rows,witness1,witness2,nominatedOn:date,version:nomination?.version});
   await onDone(`Form F of ${r.name} (${r.employeeId}) is saved with ${r.nominees} nominee${r.nominees===1?'':'s'}. Print it for the employee's signature.`);
  }catch(e){onError((e as Error).message);}finally{setBusy(false);}
 }
 return <form aria-label="Nomination form" onSubmit={save}><fieldset disabled={busy}>
  <p className="mp-picked"><span><strong>{person.employeeId}</strong> {person.name}<br/><span className="mp-dim">{person.site} · {person.designation||'—'} · joined {dmy(person.joiningDate)||'—'}</span></span>
   <span className={`mp-chip ${nomination?'ok':'amber'}`}>{nomination?`On record · ${nomination.savedBy}, ${when(nomination.savedAt)}`:'Not filled yet'}</span></p>
  {!nomination&&offered.length>0&&<p className="mp-note">Offered from the family members on record. Check each line, set the shares and save.</p>}
  <div className="table-scroll"><table className="mp-table" data-smart-print="off"><thead><tr><th>Sr.</th><th>Nominee’s name</th><th>Relationship</th><th>Date of birth</th><th>Address</th><th className="mp-num">Share %</th><th/></tr></thead>
   <tbody>{rows.map((row,i)=><tr key={i}><td>{i+1}</td>
    <td><input aria-label={`Nominee ${i+1} name`} required maxLength={100} value={row.name} onChange={event=>set(i,'name',event.target.value)}/></td>
    <td><select aria-label={`Nominee ${i+1} relationship`} required value={row.relation} onChange={event=>set(i,'relation',event.target.value)}><option value="">Choose…</option>{RELATIONS.map(r=><option key={r}>{r}</option>)}</select></td>
    <td><input type="date" aria-label={`Nominee ${i+1} date of birth`} max={today} value={row.dob} onChange={event=>set(i,'dob',event.target.value)}/></td>
    <td><input aria-label={`Nominee ${i+1} address`} maxLength={200} value={row.address} onChange={event=>set(i,'address',event.target.value)}/></td>
    <td className="mp-num"><input type="number" aria-label={`Nominee ${i+1} share`} min={0} max={100} step={0.01} style={{width:90}} value={row.share} onChange={event=>set(i,'share',event.target.value)}/></td>
    <td>{rows.length>1&&<button type="button" className="shift-remove" aria-label={`Remove nominee ${i+1}`} onClick={()=>setRows(list=>list.filter((_,k)=>k!==i))}>Remove</button>}</td></tr>)}</tbody>
   <tfoot><tr><td colSpan={5}>Total</td><td className="mp-num"><strong>{total}%</strong></td><td/></tr></tfoot></table></div>
  {checked.error&&<p className="mp-calc bad" role="status">{checked.error}</p>}
  <div className="shift-fields" style={{marginTop:12}}>
   <label>Witness 1<input maxLength={100} value={witness1} onChange={event=>setWitness1(event.target.value)}/></label><label>Witness 2<input maxLength={100} value={witness2} onChange={event=>setWitness2(event.target.value)}/></label>
   <label>Date of nomination<input type="date" required max={today} value={date} onChange={event=>setDate(event.target.value)}/></label></div>
  <div className="mp-foot"><button className="primary shift-add" disabled={busy||!!checked.error}>Save nomination</button>
   {rows.length<6&&<button type="button" className="mp-ghost" onClick={()=>setRows(list=>[...list,blankNominee()])}>Add nominee</button>}
   {nomination&&<button type="button" className="mp-ghost" onClick={()=>{const problem=printPaper(`Form F ${person.employeeId}`,formFPaper(person,nomination));if(problem)onError(problem);}}>Print Form F (A4)</button>}</div>
 </fieldset></form>;
}

function ClaimPanel({grant,actor,claim,today,approverOnly,onClose,onDone}:{grant:string;actor:string;claim:Claim;today:string;approverOnly:boolean;onClose:()=>void;onDone:(note:string)=>Promise<void>}){
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[remark,setRemark]=useState(''),[release,setRelease]=useState(''),[paidOn,setPaidOn]=useState(today),[ref,setRef]=useState(''),[reason,setReason]=useState('');
 const trail=claim.approval?.trail||[],directorStep=claim.canDecide&&claim.status==='DIRECTOR'&&claim.forfeited;
 const waiting=['OFFICE_HR','RHR','DIRECTOR'].includes(claim.status);
 async function act(body:Record<string,unknown>,note:(r:{statusText?:string;amount?:number})=>string){
  setBusy(true);setError('');
  try{const r=await api<{statusText?:string;amount?:number}>(grant,'gratuity','POST',{id:claim.id,...body});await onDone(note(r));if(body.action==='cancel')onClose();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const print=(title:string,html:string)=>{const problem=printPaper(title,html);if(problem)setError(problem);};
 return <SidePanel title={`Gratuity claim ${claim.no}`} sub={`${claim.name} (${claim.employeeId}) · ${claim.site}`} busy={busy} onClose={onClose}>
  <p><span className={`mp-chip ${STATUS_TONE[claim.status]||'grey'}`}>{claim.statusText}</span>{claim.late&&<> <span className="mp-chip warn">Older than 20 days</span></>}</p>
  <div className="mp-calc" aria-label="Claim details">
   <div>{claim.designation||'—'} · {claim.scheme}</div>
   <div><b>Service:</b> {dmy(claim.joiningDate)} to {dmy(claim.lastDay)} = {claim.service} → <b>{claim.years} completed year{claim.years===1?'':'s'}</b>{claim.breakDays?` (${claim.breakDays} days not counted)`:''}</div>
   <div><b>Reason:</b> {claim.reason} · <b>Paid to:</b> {claim.payee}</div>
   <div><b>Basic:</b> {rupees(claim.basic)}{claim.basicReason?` (${claim.basicReason}; worked out ${rupees(claim.basicWorked)})`:claim.basicNote?` · ${claim.basicNote}`:''}</div>
   <div><b>Calculation:</b> {rupees(claim.basic)} × 15 ÷ 26 × {claim.years} = {rupees(claim.worked)}</div>
   <div><strong>Gratuity payable: {rupees(claim.amount)}</strong></div>
   {claim.toCheck&&<div>To check: 4 years and 240 days or more, less than 5 years. Paid only on the Director’s word.</div>}
   {claim.forfeited&&<div>{claim.reason}: forfeited unless a Director releases a part or all with a reason.</div>}
   {claim.remarks&&<div><b>Remarks:</b> {claim.remarks}</div>}
   {claim.status==='PAID'&&<div><b>Paid:</b> {dmy(claim.paidOn)} · {claim.paidRef} · by {claim.paidBy}</div>}
  </div>
  <h3>Approvals</h3>
  <ol aria-label="Approval steps">{trail.map((t,i)=><li key={i}>{STEP[t.step]||t.step}: <b>{t.action}</b> by {t.by} · {when(t.at)}{i>0?` · took ${timeTaken(trail[i-1].at,t.at)}`:''}{t.release!==undefined?` · released ${rupees(t.release)}`:''}{t.remark?` · ${t.remark}`:''}</li>)}
   {waiting&&<li>Waiting with {waitingWith(claim)}</li>}{!trail.length&&<li>Draft by {claim.addedBy}, not sent yet.</li>}</ol>
  {error&&<p className="error" role="alert">{error}</p>}
  {claim.canDecide&&<div className="shift-fields">
   {directorStep&&<label className="mp-full">Release (₹), from 0 to {rupees(claim.worked)}<input type="number" min={0} max={claim.worked} step={0.01} aria-label="Release amount" value={release} placeholder="0 = forfeiture confirmed" onChange={event=>setRelease(event.target.value)}/></label>}
   <label className="mp-full">Remark{directorStep?' (needed to release an amount, or to reject)':' (needed to reject)'}<input maxLength={500} aria-label="Remark" value={remark} onChange={event=>setRemark(event.target.value)}/></label>
   <div className="mp-foot"><button type="button" className="primary shift-add" disabled={busy||(directorStep&&Number(release)>0&&remark.trim().length<5)} onClick={()=>void act({action:'approve',remark,...(directorStep?{release:Number(release)||0}:{})},r=>`Claim ${claim.no}: ${r.statusText}${r.amount!==undefined?` · ${rupees(r.amount)}`:''}.`)}>{directorStep&&!(Number(release)>0)?'Confirm forfeiture':'Approve'}</button>
    <button type="button" className="primary shift-add mp-danger-fill" disabled={busy||remark.trim().length<5} onClick={()=>void act({action:'reject',remark},()=>`Claim ${claim.no} is rejected.`)}>Reject</button></div></div>}
  {!claim.canDecide&&waiting&&claim.addedBy.toLowerCase()===actor.toLowerCase()&&<p className="mp-dim">You raised this claim: another person of the step approves it.</p>}
  {!approverOnly&&claim.status==='APPROVED'&&<div className="shift-fields"><p className="mp-full mp-dim">For a person whose Full &amp; final settlement is made in Payroll Processing, the settlement pays this amount by itself. Otherwise record the payment here.</p>
   <label>Paid on<input type="date" aria-label="Paid on" min={claim.lastDay} max={today} value={paidOn} onChange={event=>setPaidOn(event.target.value)}/></label>
   <label>UTR / cheque / voucher no.<input maxLength={100} aria-label="Payment reference" value={ref} onChange={event=>setRef(event.target.value)}/></label>
   <div className="mp-foot"><button type="button" className="primary shift-add" disabled={busy||ref.trim().length<2} onClick={()=>void act({action:'paid',paidOn,ref},()=>`Claim ${claim.no} is recorded as paid: ${rupees(claim.amount)}.`)}>Record as paid</button></div></div>}
  {!approverOnly&&claim.status==='DRAFT'&&<div className="mp-foot"><button type="button" className="primary shift-add" disabled={busy} onClick={()=>void act({action:'send'},r=>`Claim ${claim.no} is sent: ${r.statusText}.`)}>Send for approval</button></div>}
  {!approverOnly&&(waiting||['DRAFT','REJECTED'].includes(claim.status))&&<div className="shift-fields"><label className="mp-full">Cancel the claim: why<input maxLength={500} aria-label="Why the claim is cancelled" value={reason} onChange={event=>setReason(event.target.value)}/></label>
   <div className="mp-foot"><button type="button" className="mp-ghost" disabled={busy||reason.trim().length<5} onClick={()=>void act({action:'cancel',reason},()=>`Claim ${claim.no} is cancelled.`)}>Cancel claim</button></div></div>}
  <div className="mp-foot"><button type="button" className="mp-ghost" onClick={()=>print(`Gratuity claim ${claim.no}`,claimPaper(claim))}>Print claim form (A4)</button>
   {['APPROVED','PAID'].includes(claim.status)&&<button type="button" className="mp-ghost" onClick={()=>print(`Form L ${claim.no}`,formLPaper(claim))}>Print payment notice (Form L)</button>}</div>
 </SidePanel>;
}

import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {PauseCircle,RefreshCw,Send,ShieldCheck} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';
import './salary-hold.css';

/* Payroll Management › Salary Hold (owner, 1 Dec 2026, his payroll deck steps 9 and 10). Only the named RHR
   (vinodpinjarkar, viratsingh, rohitkarade) hold the exceptions of the saved salary sheet and pass the rest; only the named
   Directors (mohitchadda, manishchadda, rahulchadda) release a hold, by the OTP sent on the CALIBER HR bot or a tap on
   ✅ Release there, and approve. The sheet and its holds are Pulse-II's (Salary Processing › Review and approval), read
   and changed through HR Pulse's server (server/salary-hold.mjs). */
export const SALARY_HOLD_RHR=['vinodpinjarkar','viratsingh','rohitkarade'] as const;
export const SALARY_HOLD_DIRECTORS=['mohitchadda','manishchadda','rahulchadda'] as const;
export const salaryHoldRole=(actor:string):'RHR'|'Director'|''=>{const login=actor.trim().toLowerCase();
 return (SALARY_HOLD_RHR as readonly string[]).includes(login)?'RHR':(SALARY_HOLD_DIRECTORS as readonly string[]).includes(login)?'Director':'';};

type Hold={id:number;remark:string;role:string;by:string;at:string;fixed:boolean;mine:boolean;auto:boolean};
type Line={employeeId:string;number:string;name:string;designation:string;payableDays:number;gross:number;deductions:number;net:number;exGratia:number;toPay:number;bankProblem:string;hold:Hold|null};
type Summary={employees:number;onHold:number;holdAmount:number;passing:number;passAmount:number};
type Step={at:string;action:string;calcNo:string;role:string;by:string;employeeId:string;name:string;remark:string};
type Review={site:string;month:string;monthLabel:string;scheme:string;schemeLabel:string;run:null|{calcNo:string;status:string;stage:string;turn:string;savedBy:string;approvedBy:string};
 rows?:Line[];summary?:Summary;trail:Step[];stale?:string;sentBack?:{by:string;role:string;remark:string;to:string}|null;
 can?:{hold:boolean;pass:boolean;approve:boolean;release:boolean};requests?:{id:string;number:string;name:string;expiresAt:string;requestedBy:string}[]};
type Sheet={site:string;scheme:string;schemeLabel:string;calcNo:string;status:string;stage:string;employees:number;toPay:number;onHold:number};
type Otp={id:string;number:string;name:string;sentTo:string[];line:Line;expiresAt:string};

const rupees=(value:number)=>'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const when=(value:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
const lastMonth=()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);const ym=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;return ym<'2026-11'?'2026-11':ym;};
const sheetKey=(s:{site:string;scheme:string})=>s.site+'|'+s.scheme;
const REMARKS=['Attendance query','Docs pending','Bank details mismatch','Recovery pending'];
const STEP_TEXT:Record<string,string>={saved:'Saved by Office HR',held:'Put on hold','hold-removed':'Hold taken off',released:'Hold released','release-asked':'Release OTP asked','rhr-passed':'Passed by RHR',
 approved:'Approved by the Director','sent-back':'Sent back','auto-held':'Held by the system (no bank details)',reopened:'Opened again','ledger-released':'Released from the ledger'};
const COLUMNS:Record<string,keyof Line>={'Employee ID':'employeeId',Name:'name','Gross salary':'gross','Total deduction':'deductions','Net payment':'net','Ex-gratia':'exGratia','To pay':'toPay'};
const sortValue=(row:Line,key:string)=>key==='hold'?(row.hold?.remark||''):row[key as keyof Line] as string|number;

export function SalaryHold({grant,actor}:{grant:string;actor:string}){
 const role=salaryHoldRole(actor);
 const[month,setMonth]=useState(lastMonth);
 const[sheets,setSheets]=useState<Sheet[]>([]);
 const[chosen,setChosen]=useState('');
 const[review,setReview]=useState<Review|null>(null);
 const[query,setQuery]=useState('');
 const[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
 const[error,setError]=useState(''),[message,setMessage]=useState('');
 const[holding,setHolding]=useState<Line|null>(null),[remark,setRemark]=useState('');
 const[otp,setOtp]=useState<Otp|null>(null),[code,setCode]=useState('');
 // The OTP was taken: the box leaves at once and the result stands where it was, while the sheet is read again (7 Dec 2026).
 const[released,setReleased]=useState('');
 const sheet=sheets.find(s=>sheetKey(s)===chosen)||null;

 async function loadSheets(keep=chosen){
  setLoading(true);setError('');
  try{const result=await api<{sheets:Sheet[]}>(grant,`salary-hold/sheets?month=${month}`);setSheets(result.sheets);
   const next=result.sheets.find(s=>sheetKey(s)===keep)||result.sheets.find(s=>role==='RHR'?s.status==='saved':s.status==='rhr_passed')||result.sheets[0];
   setChosen(next?sheetKey(next):'');if(!next)setReview(null);}
  catch(err){setError((err as Error).message);setSheets([]);setReview(null);}
  finally{setLoading(false);}
 }
 async function loadReview(target=sheet){
  if(!target){setReview(null);return;}
  setLoading(true);
  try{setReview(await api<Review>(grant,`salary-hold/review?site=${encodeURIComponent(target.site)}&month=${month}&scheme=${target.scheme}`));setError('');}
  catch(err){setError((err as Error).message);setReview(null);}
  finally{setLoading(false);}
 }
 useEffect(()=>{if(role)void loadSheets('');},[month]);
 useEffect(()=>{setOtp(null);setReleased('');setHolding(null);if(role)void loadReview();},[chosen,month]);

 const rows=review?.rows||[];
 const shown=useMemo(()=>{return rows.filter(r=>matchesSmartSearch(query,r.employeeId,r.name,r.hold?.remark));},[rows,query]);
 const{sorted,sort,onSort}=useTableSort(shown,sortValue);
 const total=(key:'gross'|'deductions'|'net'|'exGratia'|'toPay')=>shown.reduce((sum,r)=>sum+(Number(r[key])||0),0);
 const body=()=>({site:review?.site,month,scheme:review?.scheme,calcNo:review?.run?.calcNo});

 async function act(path:string,extra:object,done:(result:Record<string,unknown>)=>string){
  setBusy(true);setError('');setMessage('');
  try{const result=await api<Record<string,unknown>>(grant,'salary-hold/'+path,'POST',{...body(),...extra});setMessage(done(result));await loadReview();void loadSheets(chosen);}
  catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 function hold(event:FormEvent){event.preventDefault();if(!holding)return;const line=holding;
  void act('hold',{number:line.number,remark},()=>`${line.name}'s salary is on hold: ${remark.trim()}.`).then(()=>{setHolding(null);setRemark('');});}
 // again: "Send the OTP again" (owner, 7 Dec 2026: "sometimes OTP doesn't come"). Pulse-II makes a new OTP for the same hold, once a minute.
 async function askRelease(line:Line,again=false){
  setBusy(true);setError('');setMessage('');setReleased('');
  try{const result=await api<{request:{id:string;number:string;name:string;expiresAt?:string};sentTo:string[]}>(grant,'salary-hold/otp','POST',{...body(),number:line.number});
   setOtp({id:result.request.id,number:line.number,name:line.name,sentTo:result.sentTo,line,expiresAt:result.request.expiresAt||new Date(Date.now()+10*60000).toISOString()});setCode('');
   setMessage(again?`A new OTP was sent on the CALIBER HR bot to ${result.sentTo.join(', ')}. The earlier OTP no longer works.`:`OTP sent on the CALIBER HR bot to ${result.sentTo.join(', ')}. Type it here, or a Director taps ✅ Release in Telegram.`);}
  catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 // Cancel this request: Pulse-II stops the OTP at once and the salary stays on hold. If Pulse-II cannot be reached the box stays and says why.
 async function cancelOtp(){if(!otp||busy)return;const who=otp;setBusy(true);setError('');
  try{await api<Record<string,unknown>>(grant,'salary-hold/otp-cancel','POST',{id:who.id});setOtp(null);setCode('');setMessage(`The OTP request for ${who.name} was cancelled. The OTP no longer works; the salary stays on hold.`);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function verify(event:FormEvent){event.preventDefault();if(!otp||busy)return;const who=otp;
  setBusy(true);setError('');setMessage('');
  try{await api<Record<string,unknown>>(grant,'salary-hold/otp-verify','POST',{...body(),id:who.id,otp:code});
   setOtp(null);setCode('');setReleased(`${who.name}'s salary is released: ${rupees(who.line.toPay)} goes for payment with the rest.`);
   setBusy(false);await loadReview();void loadSheets(chosen);}
  catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 function pass(){if(!review?.summary)return;const s=review.summary;
  if(!window.confirm(`Save and pass ${s.passing} salaries (${rupees(s.passAmount)}) to the Directors? ${s.onHold} stay on hold; only a Director can release them.`))return;
  void act('pass',{},()=>`Passed to the Directors: ${s.passing} salaries. They are told on the CALIBER HR bot.`);}
 function approve(){if(!review?.summary)return;const s=review.summary;
  if(!window.confirm(`Approve ${s.passing} salaries (${rupees(s.passAmount)}) for payment? ${s.onHold} stay on hold in the hold salary ledger.`))return;
  void act('approve',{},()=>`Approved for payment: ${s.passing} salaries.`);}

 if(!role)return <section className="shift-master"><p className="error" role="alert">Salary Hold is only for the RHR and Director logins named for it.</p></section>;
 const run=review?.run,can=review?.can,summary=review?.summary;
 const stageClass=!run?'':run.status==='approved'?'is-done':run.status==='rhr_passed'?'is-director':'is-rhr';
 return <section className="shift-master salary-hold" aria-labelledby="salary-hold-title">
  <div className="shift-title"><span className="shift-icon"><PauseCircle/></span><div><small>PAYROLL MANAGEMENT · {role==='RHR'?'RHR REVIEW':'DIRECTOR REVIEW'}</small><h1 id="salary-hold-title">Salary Hold</h1>
   <p>{role==='RHR'?'Review the saved salary sheet and hold only the exceptions, each with a remark. Save once to pass every other salary to the Directors. Only a Director can release a hold.'
    :'The sheet RHR passed, with RHR\'s holds and remarks. Hold more, release a hold (OTP on the CALIBER HR bot, or ✅ Release in Telegram), then approve: every salary not on hold goes for payment.'}</p></div></div>
  <div className="shift-card salary-hold-bar">
   <label>Month *<input type="month" min="2026-11" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>
   <label>Location *<select value={chosen} onChange={e=>setChosen(e.target.value)} disabled={!sheets.length}>
    {!sheets.length&&<option value="">No salary saved for this month</option>}
    {sheets.map(s=><option key={sheetKey(s)} value={sheetKey(s)}>{s.site}{s.schemeLabel?' · '+s.schemeLabel:''} · {s.stage}{s.onHold?` · ${s.onHold} on hold`:''}</option>)}</select></label>
   <label>Search<input value={query} placeholder="Employee ID, name or remark" data-smart-search onChange={e=>setQuery(e.target.value)}/></label>
   <button type="button" className="shift-refresh" aria-label="Refresh the salary sheet" disabled={loading||busy} onClick={()=>{void loadSheets(chosen);void loadReview();}}><RefreshCw/></button>
  </div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  {loading&&!review&&<p className="shift-help">Loading…</p>}
  {review&&!run&&<p className="shift-help">No salary is saved for {review.site}, {review.monthLabel}.</p>}
  {review&&run&&summary&&<section className="shift-card">
   <div className={'salary-hold-stage '+stageClass}><strong>{run.calcNo}</strong> · {run.stage}{run.status==='saved'?` · saved by ${run.savedBy}`:''}{run.approvedBy?` · approved by ${run.approvedBy}`:''}</div>
   {review.stale&&<p className="error" role="alert">{review.stale}</p>}
   {review.sentBack&&run.status==='saved'&&<p className="shift-help">Sent back by {review.sentBack.by} ({review.sentBack.role}): “{review.sentBack.remark}”</p>}
   <div className="salary-hold-kpis"><span>Employees <b>{summary.employees}</b></span><span className="pass">To pass <b>{summary.passing}</b></span><span className="held">On hold <b>{summary.onHold}</b></span><span>To pay (passing) <b>{rupees(summary.passAmount)}</b></span></div>
   <div className="table-scroll" role="region" aria-label="Employee-wise salary sheet" tabIndex={0}><table>
    <thead><tr><th scope="col">Sr. No.</th>{Object.entries(COLUMNS).map(([label,key])=><SortableHeader key={label} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}
     <SortableHeader scope="col" label={role==='RHR'?'Hold remark *':'Hold remark'} sortKey="hold" sort={sort} onSort={onSort}/><th scope="col">Action</th></tr></thead>
    <tbody>{sorted.map((line,index)=><tr key={line.number} className={line.hold?'held':''}>
     <td>{index+1}</td><td>{line.employeeId}</td><td><strong>{line.name}</strong>{line.bankProblem&&<small className="salary-hold-note">{line.bankProblem}</small>}</td>
     <td className="num">{rupees(line.gross)}</td><td className="num">{rupees(line.deductions)}</td><td className="num">{rupees(line.net)}</td><td className="num">{rupees(line.exGratia)}</td><td className="num"><strong>{rupees(line.toPay)}</strong></td>
     <td>{line.hold?<><span className="salary-hold-remark">{line.hold.remark}</span><small className="salary-hold-note">{line.hold.role} · {line.hold.by} · {when(line.hold.at)}</small></>:'—'}</td>
     <td className="salary-hold-actions">{line.hold
      ?<><span className="salary-hold-chip">Held</span>
        {line.hold.mine&&can?.hold&&<button type="button" className="shift-pick" disabled={busy} onClick={()=>void act('unhold',{number:line.number},()=>`Hold on ${line.name} taken off.`)}>Undo</button>}
        {role==='Director'&&can?.release&&<button type="button" className="shift-pick release" disabled={busy} aria-label={`Release the salary of ${line.name}`} onClick={()=>void askRelease(line)}>Release</button>}</>
      :<button type="button" className="shift-pick hold" disabled={busy||!can?.hold} aria-label={`Hold the salary of ${line.name}`} onClick={()=>{setHolding(line);setRemark('');setOtp(null);}}>Hold</button>}</td>
    </tr>)}
    <tr className="salary-hold-total"><td colSpan={3}>Sub total{query?' (shown)':''}</td><td className="num">{rupees(total('gross'))}</td><td className="num">{rupees(total('deductions'))}</td><td className="num">{rupees(total('net'))}</td><td className="num">{rupees(total('exGratia'))}</td><td className="num">{rupees(total('toPay'))}</td><td colSpan={2}/></tr>
    </tbody></table></div>
   {holding&&<form className="salary-hold-panel" onSubmit={hold} aria-label={`Hold the salary of ${holding.name}`}>
    <h2>Hold salary: {holding.name} ({holding.employeeId}) · to pay {rupees(holding.toPay)}</h2>
    <label>Hold remark *<input value={remark} maxLength={300} autoFocus placeholder="e.g. Attendance query, Docs pending" onChange={e=>setRemark(e.target.value)}/></label>
    <div className="salary-hold-chips">{REMARKS.map(text=><button key={text} type="button" onClick={()=>setRemark(text)}>{text}</button>)}</div>
    <button className="primary" disabled={busy||remark.trim().length<5}><PauseCircle/> Hold salary</button>
    <button type="button" className="shift-remove" onClick={()=>setHolding(null)}>Cancel</button>
   </form>}
   {otp&&<form className="salary-hold-panel" onSubmit={verify} aria-label={`Release the salary of ${otp.name}`}>
    <h2>Release held salary: {otp.name}</h2>
    <p className="shift-help">The OTP went to {otp.sentTo.join(', ')} on the CALIBER HR bot (valid 10 minutes, till {when(otp.expiresAt)}). A Director can also tap ✅ Release under the message.</p>
    <p className="shift-help" role="note"><b>If released: {rupees(otp.line.toPay)} goes for payment</b>{otp.line.hold?.remark?` · held for: ${otp.line.hold.remark}`:''}.</p>
    <label>OTP *<input value={code} inputMode="numeric" maxLength={6} autoFocus onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></label>
    <button className="primary" disabled={busy||code.length!==6}><ShieldCheck/> Release</button>
    <button type="button" disabled={busy} onClick={()=>void askRelease(otp.line,true)}>Send the OTP again</button>
    <button type="button" className="shift-remove" disabled={busy} onClick={()=>void cancelOtp()}>Cancel this request</button>
    {error&&<p role="alert" className="shift-help">{error}</p>}
   </form>}
   {released&&!otp&&<p className="salary-hold-panel" role="status"><b>{released}</b> The sheet is being read again; nothing more needs to be done.</p>}
   <div className="salary-hold-foot"><span><b>Summary</b> Reviewed {summary.employees} · On hold <b className="held">{summary.onHold} · {rupees(summary.holdAmount)}</b> · Passing <b className="pass">{summary.passing} · {rupees(summary.passAmount)}</b></span>
    {role==='RHR'?<button type="button" className="primary" disabled={busy||!can?.pass||!!review.stale} onClick={pass}><Send/> Save and pass {summary.passing}</button>
     :<button type="button" className="primary" disabled={busy||!can?.approve||!!review.stale} onClick={approve}><ShieldCheck/> Approve {summary.passing}</button>}</div>
   {role==='RHR'&&run.status!=='saved'&&<p className="shift-help">This sheet is not with RHR now ({run.stage}). Holds can be placed only while it is with RHR for review.</p>}
   {role==='Director'&&run.status==='saved'&&<p className="shift-help">RHR has not passed this sheet yet. You can release or approve once RHR saves and passes it.</p>}
   {review.trail.length>0&&<details className="salary-hold-trail"><summary>History ({review.trail.length})</summary><ol>{[...review.trail].reverse().map((step,i)=><li key={i}>
    <time>{when(step.at)}</time> {STEP_TEXT[step.action]||step.action}{step.name?` · ${step.name} (${step.employeeId})`:''} · {step.by}{step.role?` (${step.role})`:''}{step.remark?` · “${step.remark}”`:''}</li>)}</ol></details>}
  </section>}
 </section>;
}
export default SalaryHold;

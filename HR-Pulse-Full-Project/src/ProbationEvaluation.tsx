import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ClipboardCheck,Plus,RefreshCw} from 'lucide-react';
import {api} from './api';
import * as rules from '../server/probation-rules.mjs';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,dmy} from './MasterParts';
import './shift-master.css';

/* Employee Master › Probation Evaluation (owner, 23 Dec 2026, with his file probation_evaluation.html: "create it but make
   it professional as mnc"; shown docs/Probation-Evaluation-Preview.html, "Yes, build it").
   Two tabs: the form (public/probation-evaluation-form.html in a frame, as the Gratuity settlement form is) and the
   register of every evaluation of the login's sites. The form keeps nothing itself: it asks this page (window.hrProbation)
   for the rules (server/probation-rules.mjs, the ones the server checks with), the Employee Master lookup and the save.
   Approval route (owner, 23 Dec 2026: "add approval route with telegram for HOD and director"): the HOD's and the
   Director's sections are decided only by their own logins (the form's decision buttons, or the CALIBER HR bot). A login
   on a route without Employee Master (a PM, under Approval Management › Probation Approvals) sees only what it is on. */
export type Evaluation={id:string;no:string;employeeId:string;name:string;site:string;department:string;designation:string;status:'DRAFT'|'OPEN'|'CLOSED';statusText:string;
 total:number;recommendation:string;finalDecision:string;finalStatus:string;dueDate:string;effectiveDate:string;addedBy:string;savedBy:string;savedAt:string;submittedBy:string;version:number;
 waiting:''|'hod'|'director';waitingWith:string[];canDecide:boolean;office:boolean;approval:{route?:{hod?:string[];directors?:string[];hodPicked?:string};raisedBy?:string}|null;
 fields?:Record<string,string>};
export type Decision={id:string;version:number;step:string;decision:string;recommendation:string;extensionPeriod:string;remarks:string};
export type ProbationBridge={rules:typeof rules;today:string;approverOnly:boolean;decide(input:Decision):Promise<{decided:boolean;evaluation:Evaluation}>;find(id:string,kind:string):Promise<unknown>;open(id:string):Promise<Evaluation>;
 save(input:{id:string;version:number;submit:boolean;fields:Record<string,string>;hod?:string}):Promise<{saved:boolean;evaluation:Evaluation;sentTo?:string[]}>;start():Promise<Evaluation|null>};
declare global {interface Window {hrProbation?:ProbationBridge}}
type Tab='form'|'register';

const indiaDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const when=(value:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const TONE:Record<string,string>={DRAFT:'grey',OPEN:'amber',CLOSED:'ok'};
const COLUMNS=[['Form no.','no'],['Employee','name'],['Site','site'],['Score','total'],['Recommendation','recommendation'],['Stage / final decision','finalStatus'],['Status','statusText'],['Last saved','savedAt']] as const;

export default function ProbationEvaluation({grant}:{grant:string}){
 const[tab,setTab]=useState<Tab>('form'),[approverOnly,setApproverOnly]=useState(false),[ready,setReady]=useState(false);
 const[list,setList]=useState<Evaluation[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[query,setQuery]=useState('');
 const[frameKey,setFrameKey]=useState(0),[height,setHeight]=useState(()=>Math.max(620,window.innerHeight-250));
 const frame=useRef<HTMLIFrameElement>(null),pending=useRef<Evaluation|null>(null);

 async function load(){
  setLoading(true);
  try{
   const r=await api<{approverOnly?:boolean;evaluations:Evaluation[]}>(grant,'probation');
   setList(r.evaluations);setApproverOnly(!!r.approverOnly);
   // The form asks once, when it opens, whether this login only approves: it is shown after the first answer.
   if(window.hrProbation)window.hrProbation.approverOnly=!!r.approverOnly;
   if(!ready&&r.approverOnly)setTab('register');
  }catch(e){setError((e as Error).message);}finally{setLoading(false);setReady(true);}
 }
 useEffect(()=>{void load();},[grant]);
 useEffect(()=>{const fit=()=>setHeight(Math.max(620,window.innerHeight-250));window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit);},[]);

 // What the form in the frame may ask of this page. Set before the frame's own script runs.
 useLayoutEffect(()=>{
  const one=(id:string)=>api<{evaluation:Evaluation}>(grant,'probation?id='+encodeURIComponent(id)).then(r=>r.evaluation);
  window.hrProbation={rules,today:indiaDay(),approverOnly:false,
   decide:async input=>{const sent=JSON.parse(JSON.stringify(input)) as Decision;
    const result=await api<{decided:boolean;evaluation:Evaluation}>(grant,'probation','POST',{action:'decide',...sent});void load();return result;},
   find:(id,kind)=>api(grant,`probation?find=${encodeURIComponent(String(id))}&kind=${encodeURIComponent(String(kind))}`),
   open:id=>one(String(id)),
   // What the frame hands over is of another window: copied before it is sent.
   save:async input=>{const sent=JSON.parse(JSON.stringify(input)) as Parameters<ProbationBridge['save']>[0];
    const result=await api<{saved:boolean;evaluation:Evaluation;sentTo?:string[]}>(grant,'probation','POST',{action:'save',id:sent.id||undefined,version:sent.version,submit:sent.submit===true,fields:sent.fields,...(sent.hod?{hod:sent.hod}:{})});
    void load();return result;},
   start:async()=>{const evaluation=pending.current;pending.current=null;return evaluation;}};
  return()=>{delete window.hrProbation;};
 },[grant]);

 const unsaved=()=>{try{return !!(frame.current?.contentWindow as (Window&{hrDirty?:()=>boolean})|null|undefined)?.hrDirty?.();}catch{return false;}};
 const restart=(evaluation:Evaluation|null)=>{pending.current=evaluation;setFrameKey(key=>key+1);setTab('form');};
 async function open(row:Evaluation){
  if(unsaved()&&!window.confirm('The form holds changes that are not saved. Open another evaluation and lose them?'))return;
  setError('');setMessage('');
  try{restart((await api<{evaluation:Evaluation}>(grant,'probation?id='+encodeURIComponent(row.id))).evaluation);}
  catch(e){setError((e as Error).message);}
 }
 function fresh(){
  if(unsaved()&&!window.confirm('The form holds changes that are not saved. Start a new evaluation and lose them?'))return;
  setError('');setMessage('');restart(null);
 }
 async function remove(row:Evaluation){
  if(!window.confirm(`Delete the draft ${row.no} of ${row.name}? It cannot be brought back.`))return;
  setError('');setMessage('');
  try{await api(grant,'probation','POST',{action:'delete',id:row.id});setMessage(`Draft ${row.no} of ${row.name} deleted.`);await load();}
  catch(e){setError((e as Error).message);}
 }

 const shown=useMemo(()=>list.filter(e=>matchesSmartSearch(query,e.no,e.employeeId,e.name,e.site,e.designation,e.department,e.recommendation,e.finalStatus,e.statusText,e.savedBy)),[list,query]);
 const table=useTableSort(shown,(e:Evaluation,key:string)=>e[key as keyof Evaluation] as string|number);
 const count=(status:string)=>list.filter(e=>e.status===status).length;
 const tiles:[string,number,string][]=[['Evaluations',list.length,''],['Drafts',count('DRAFT'),'grey'],['In progress',count('OPEN'),'amber'],
  ['Waiting for your decision',list.filter(e=>e.canDecide).length,'warn'],['Ready for HR',list.filter(e=>e.status==='OPEN'&&e.finalStatus==='Ready for HR').length,'warn'],['Closed',count('CLOSED'),'ok']];

 return <section className="shift-master" aria-labelledby="probation-title">
  <div className="shift-title"><span className="shift-icon"><ClipboardCheck/></span><div><small>EMPLOYEE MASTER</small><h1 id="probation-title">Probation Evaluation</h1>
   <p>The appraiser rates six attributes (24 points: 18 or more confirm, 12 to 17 extend, below 12 terminate). On submit it goes to the HOD, then to a Director where one is needed (each told on Telegram), then HR verifies it. The employee is read from Employee Master.</p></div></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="mp-kpis" aria-label="Probation evaluation figures">{tiles.map(([label,value,tone])=><div key={label} className={`mp-kpi ${tone}`}><span>{label}</span><strong>{loading?'…':value.toLocaleString('en-IN')}</strong></div>)}</div>
  <div className="mp-bar">
   <Pills label="Probation evaluation tabs" value={tab} onChange={value=>{setTab(value);setError('');}} options={[{value:'form',label:'1 · Evaluation form'},{value:'register',label:`2 · Register (${list.length})${list.some(e=>e.canDecide)?` · ${list.filter(e=>e.canDecide).length} for you`:''}`}]}/>
   <span className="mp-grow"/>
   {!approverOnly&&<button type="button" className="mp-add" onClick={fresh}><Plus size={16}/> New evaluation</button>}
   <button type="button" className="shift-refresh" style={{marginLeft:0}} aria-label="Refresh probation evaluations" disabled={loading} onClick={()=>void load()}><RefreshCw size={18}/></button></div>

  {/* The frame stays mounted while the register is open, so a form being filled is not lost. */}
  {ready&&<iframe key={frameKey} ref={frame} title="Probation evaluation form" src="./probation-evaluation-form.html" hidden={tab!=='form'}
   style={{height,width:'100%',border:0,display:tab==='form'?'block':'none',borderRadius:10}} sandbox="allow-scripts allow-forms allow-modals allow-same-origin"/>}

  {tab==='register'&&<section className="mp-card"><h2>Register of probation evaluations</h2>
   <div className="mp-bar"><label>Search<input type="search" data-smart-search aria-label="Search probation evaluations" placeholder="Form no., employee, site, stage…" value={query} onChange={event=>setQuery(event.target.value)}/></label></div>
   <div className="table-scroll" role="region" aria-label="Register of probation evaluations" tabIndex={0}><table className="mp-table" data-smart-print-list="probation-register">
    <thead><tr>{COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" className={key==='total'?'mp-num':undefined} label={label} sortKey={key} sort={table.sort} onSort={table.onSort}/>)}
     <th scope="col" className="row-action-heading">Actions</th></tr></thead>
    <tbody>{table.sorted.map(e=><tr key={e.id}>
     <td>{e.no}</td>
     <td className="mp-who"><strong>{e.name}</strong><span><span>{e.employeeId}</span>{e.designation?` · ${e.designation}`:''}</span></td><td>{e.site}</td>
     <td className="mp-num">{e.status==='DRAFT'&&!e.total?'':`${e.total} / ${rules.MAX}`}</td>
     <td>{rules.REC_LABEL[e.recommendation]||''}</td>
     <td>{e.finalDecision?<><strong>{rules.REC_LABEL[e.finalDecision]||e.finalDecision}</strong>{e.effectiveDate&&<div className="mp-dim">from {dmy(e.effectiveDate)}</div>}</>:e.finalStatus}{e.waitingWith.length>0&&<div className="mp-dim">with {e.waitingWith.join(', ')}</div>}</td>
     <td><span className={`mp-chip ${TONE[e.status]||'grey'}`}>{e.statusText}</span>{e.status!=='CLOSED'&&e.dueDate&&<div className="mp-dim">due {dmy(e.dueDate)}</div>}</td>
     <td>{when(e.savedAt)}<div className="mp-dim">{e.savedBy}</div></td>
     <td><div className="mp-acts"><button type="button" className="shift-pick" aria-label={`Open ${e.no}`} onClick={()=>void open(e)}>{e.canDecide?'Decide':e.status==='CLOSED'||approverOnly?'View':'Open'}</button>
      {e.status==='DRAFT'&&!approverOnly&&<button type="button" className="shift-pick" aria-label={`Delete draft ${e.no}`} onClick={()=>void remove(e)}>Delete</button>}</div></td></tr>)}</tbody>
   </table>{!loading&&!list.length&&<p className="shift-help">{approverOnly?'No probation evaluation is waiting for you.':'No probation evaluation yet. Press New evaluation.'}</p>}</div>
   <p className="shift-footnote">A draft is not checked and can be deleted. A submitted evaluation goes to the HOD (the site’s Project Manager; at an office the HOD chosen on the form), then to a Director where one is needed, each told on Telegram with Approve and Send back; it closes when HR sets the status to Verified; a closed evaluation is never changed. One evaluation at a time for an employee.</p>
  </section>}
 </section>;
}

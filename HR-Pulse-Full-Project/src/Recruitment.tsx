import {useCallback,useEffect,useMemo,useState,type FormEvent,type ReactNode} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {BriefcaseBusiness,Check,Copy,Plus,RefreshCw,Search,Send,UserPlus,X} from 'lucide-react';
import {api} from './api';
import {Pills,SidePanel,dmy} from './MasterParts';
import {saveJoiningDraft,type JoiningDraft} from './joiningDrafts';
import {departmentStructureFor} from './joiningDepartments';
import {qualifications} from './qualifications';
import {Choice,OTHER} from './Choice';
import QuestionLibrary from './QuestionLibrary';
import {PaperPanel,ScoreChips} from './QuestionPaper';
import {ROUND_SET,experienceOf,libraryKey,roundsOfProfile,years,type LibraryList,type LibraryRow,type Score} from './questionBank';
import './recruitment.css';
import {siteIdChoices} from './offeredSites';

/* Recruitment Management (owner, 15 Dec 2026: "build it and deploy it", after docs/Recruitment-Module-Preview.html):
   openings (manpower requisitions) with their approval, publishing to the job portal, the candidates of an opening
   stage by stage, the Director's offer approval, and the popup when every post has a Final candidate, which asks HR to
   close the opening. The server (server/recruitment.mjs) decides every rule; this page only shows and asks. */
export type Step={label:string;approvers:string[]};
export type Opening={id:string;number:string;siteId:string;site:string;siteCode:string;group:string;department:string;designation:string;
 track:'staff'|'driver';posts:number;reason:string;replacing:string;needBy:string;scheme:string;salary:string;qualification:string;experience:string;
 work:string;rounds:string[];steps:Step[];stage:number;status:'PENDING'|'REJECTED'|'APPROVED'|'OPEN'|'CLOSED';channels:string[];keptOpen:string;
 history:{at:string;by:string;action:string;note?:string}[];createdBy:string;createdAt:string;version:number;finals:number;active:number;
 offersWaiting:number;filled:boolean;applyLink:string;waitingFor:string[];canApprove:boolean;interviewsMine?:number;papers?:Record<string,unknown>};
export type Candidate={id:string;openingId:string;name:string;mobile:string;email:string;place:string;experience:string;expectedSalary:string;
 licence:string;source:string;stage:string;tfNumber:string;offer:{salary:string;joiningDate:string;proposedBy:string;approvedBy?:string}|null;
 interview?:{hods:string[];sent:number;sentBy:string;sentAt:string;chooseHod?:boolean;result?:'PASS'|'FAIL';by?:string;at?:string;note?:string}|null;
 rejected:string;pool:boolean;joiningSentAt:string|null;history:{at:string;by:string;action:string;note?:string}[];version:number;scores?:Record<string,Score>};
type ListAnswer={openings:Opening[];sites:{id:string;code:string;name:string}[];channels:string[];sources:string[];reasons:string[];schemes:string[];
 director:boolean;canManage:boolean;today:string;careersUrl:string;library?:boolean};
type OneAnswer={opening:Opening;stages:string[];candidates:Candidate[];director:boolean;canManage:boolean;hodChoices?:{actor:string;name:string}[]};
type MoveAnswer={moved:boolean;stage:string;finals:number;posts:number;filled:boolean};
/* Owner, 15 Dec 2026: "i need drop down where ever it is needed and possible". Each list ends with "Other (type it)",
   so a value the list does not hold can still be written; the server takes the words as before. */
const EXPERIENCE=['Fresher','Less than 1 year','1 year','2 years','3 years','4 years','5 years','6 – 8 years','8 – 10 years','10 – 15 years','15 years and more'];
const QUALIFICATIONS=['Any','10th Pass','12th Pass','ITI','Diploma',...qualifications.filter(q=>!['Other','10th Pass','12th Pass','ITI (trade)','Diploma (branch)'].includes(q))];
/* Owner, 15 Dec 2026: the Technical round is passed only by the HOD or a Director, then the HR round; both are in every
   staff opening, the other rounds follow them. */
const TECH_ROUND='Technical round (HOD)',HR_ROUND='HR round';
const ROUND_CHOICES=['Written test','Trade test','Project Manager round','Director round','Medical check'];
/* Drivers and operators (Question Library, 15 Dec 2026): an oral / written test before the vehicle trial. */
const DRIVER_ROUNDS=['Document check','Oral / written test','Vehicle trial','Medical / VT'];
const OFFICE_CODES=['CMLL-CO','CMLL-HO'];
const REASONS={
 rejectRequisition:['Budget not approved','Post not needed now','Can be filled by an internal transfer','Details are wrong – raise it again','Salary is not as per the scheme'],
 reopen:['Selected candidate did not join','Selected candidate left','More posts are needed','Closed by mistake'],
 rejectCandidate:['Not qualified for the post','Not enough experience','Did not clear the interview','Failed the vehicle trial','Failed the medical / VT','Documents not in order','Salary expectation too high','Not reachable','Not interested any more'],
 didNotJoin:['Did not report on the joining date','Took another job','Asked for more salary','Family reasons','Not reachable'],
 failTechnical:['Not enough technical knowledge','Not enough experience for the post','Not suitable for the work','Did not come for the round'],
 keepOpen:['More posts are expected','Replacement still serving notice','Keeping a candidate in reserve','A selected candidate may not join'],
 belowPass:['Strong in the practical / trial, weak only in writing','Very close to the pass mark and good in the other rounds','Hard-to-fill post; trained on the job after joining','Language difficulty, answered well when asked orally']};
type Trial={number:string;name:string;on:string};
const OFFER_WAITING='Offer for approval',OFFER_SENT='Offer sent',FINAL='Final';
const STATUS:Record<Opening['status'],string>={PENDING:'Waiting for approval',REJECTED:'Rejected',APPROVED:'Approved – publish it',OPEN:'Open',CLOSED:'Closed'};
type Filter='all'|'mine'|'PENDING'|'APPROVED'|'OPEN'|'CLOSED'|'REJECTED';
const isDriverPost=(designation:string,department:string)=>{
 const text=`${designation} ${department}`.toLowerCase();
 if(/data entry|trainer|lathe|computer|\bdeo\b/.test(designation.toLowerCase()))return false;
 return /driver|operator/.test(text);
};
/** The rounds after the Technical and HR rounds that a designation starts with; a manager or head also meets a Director. */
const moreRounds=(designation:string)=>/manager|head|\bgm\b|\bagm\b|\bdgm\b|in-?charge|superintendent/i.test(designation)?['Director round']:[];
const when=(value:string)=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const seenKey='hrPulse.recruitment.filledSeen';
const seen=():string[]=>{try{return JSON.parse(sessionStorage.getItem(seenKey)||'[]');}catch{return [];}};
const markSeen=(key:string)=>{try{sessionStorage.setItem(seenKey,JSON.stringify([...seen(),key]));}catch{/* private window */}};
const filledKey=(o:Opening)=>`${o.id}:${o.version}`;

type Props={grant:string;actor:string;notice:(message:string)=>void;earlier?:ReactNode;onOpenJoining?:(draft:JoiningDraft)=>void};
export default function Recruitment({grant,actor,notice,earlier,onOpenJoining}:Props){
 const[tab,setTab]=useState<'openings'|'library'|'earlier'>('openings');
 const[data,setData]=useState<ListAnswer|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const[filter,setFilter]=useState<Filter>('all'),[query,setQuery]=useState('');
 const[current,setCurrent]=useState<string>(''),[panel,setPanel]=useState<null|{kind:'new'}|{kind:'publish'|'reject'|'reopen'|'history';opening:Opening}>(null);
 const[popup,setPopup]=useState<Opening|null>(null);
 const load=useCallback(async()=>{
  setLoading(true);
  try{const answer=await api<ListAnswer>(grant,'recruitment');setData(answer);setError('');
   const filled=answer.openings.find(o=>o.filled&&!o.keptOpen&&!seen().includes(filledKey(o)));if(filled)setPopup(p=>p||filled);}
  catch(e){setError(e instanceof Error?e.message:'Openings could not be read.');}
  finally{setLoading(false);}
 },[grant]);
 useEffect(()=>{void load();},[load]);
 useEvery(load);
 const act=useCallback(async<T,>(input:Record<string,unknown>)=>api<T>(grant,'recruitment','POST',input),[grant]);
 const openings=data?.openings||[];
 const shown=useMemo(()=>openings.filter(o=>filter==='all'||(filter==='mine'?o.canApprove||(data?.director&&o.offersWaiting>0)||(o.interviewsMine||0)>0:o.status===filter))
  .filter(o=>matchesSmartSearch(query,o.number,o.designation,o.department,o.site)),[openings,filter,query,data?.director]);
 const count=(status:Opening['status'])=>openings.filter(o=>o.status===status).length;
 const mine=openings.filter(o=>o.canApprove||(data?.director&&o.offersWaiting>0)||(o.interviewsMine||0)>0).length;
 const open=openings.find(o=>o.id===current);

 if(!data&&error)return <section className="data-card"><p role="alert">{error}</p><button type="button" onClick={()=>void load()}>Try again</button></section>;
 if(!data)return <section className="data-card"><p role="status">Reading the openings…</p></section>;
 return <div className="rc-page">
  {(earlier||data.library)&&<div className="module-tabs" aria-label="Recruitment pages"><button className={tab==='openings'?'selected':''} onClick={()=>setTab('openings')}>Openings and candidates</button>
   {data.library&&<button className={tab==='library'?'selected':''} onClick={()=>setTab('library')}>Question Library</button>}
   {earlier&&<button className={tab==='earlier'?'selected':''} onClick={()=>setTab('earlier')}>Earlier records</button>}</div>}
  {tab==='library'?<QuestionLibrary grant={grant} notice={notice}/>:tab==='earlier'?earlier:open?<Pipeline key={open.id} opening={open} grant={grant} actor={actor} director={data.director} canManage={data.canManage} sources={data.sources}
    onBack={()=>{setCurrent('');void load();}} onChanged={()=>void load()} onFilled={o=>setPopup(o)} onOpenJoining={onOpenJoining} notice={notice} act={act}/>:<>
  <section className="rc-tiles" aria-label="Openings at a glance">
   {([['mine','Waiting for you',mine],['PENDING','Waiting for approval',count('PENDING')],['APPROVED','Approved, not published',count('APPROVED')],['OPEN','Open',count('OPEN')],['CLOSED','Closed',count('CLOSED')]] as const).map(([key,label,n])=>
    <button type="button" key={key} className={`rc-tile${filter===key?' on':''}`} onClick={()=>setFilter(filter===key?'all':key)}><b>{n}</b><span>{label}</span></button>)}
  </section>
  <section className="data-card">
   <div className="rc-bar">
    <Pills<Filter> label="Show" value={filter} onChange={setFilter} options={[{value:'all',label:'All'},{value:'mine',label:`For me (${mine})`},{value:'PENDING',label:'Waiting'},{value:'OPEN',label:'Open'},{value:'CLOSED',label:'Closed'},{value:'REJECTED',label:'Rejected'}]}/>
    <label className="rc-search"><Search size={15}/><input aria-label="Search openings" data-smart-search placeholder="Number, designation, site" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <button type="button" className="rc-ghost" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button>
    {data.canManage&&<button type="button" className="rc-primary" onClick={()=>setPanel({kind:'new'})}><Plus size={16}/> New opening</button>}
   </div>
   {error&&<p role="alert">{error}</p>}
   {!shown.length?<p className="rc-empty">{openings.length?'No opening matches.':'No opening yet. Press New opening to raise a manpower requisition.'}</p>:
   <div className="table-wrap"><table className="rc-table">
    <thead><tr><th>Opening</th><th>Designation</th><th>Site</th><th>Posts filled</th><th>Status</th><th>Need by</th><th>Actions</th></tr></thead>
    <tbody>{shown.map(o=><tr key={o.id}>
     <td><button type="button" className="rc-link" onClick={()=>setPanel({kind:'history',opening:o})}>{o.number}</button><small>{o.reason}{o.replacing?` – ${o.replacing}`:''}</small></td>
     <td><b>{o.designation}</b><small>{o.department} · {o.track==='driver'?'Driver / operator track':'Staff'}</small></td>
     <td>{o.site}</td>
     <td className="rc-nowrap"><Progress value={o.finals} total={o.posts}/>{o.active>0&&<small>{o.active} in process</small>}</td>
     <td><span className={`rc-status s-${o.status.toLowerCase()}`}>{STATUS[o.status]}</span>{o.status==='PENDING'&&<small>with {o.steps[o.stage]?.label}: {o.waitingFor.join(', ')}</small>}
      {o.filled&&!o.keptOpen&&<small className="rc-warn">All posts filled – close it</small>}{o.keptOpen&&o.status==='OPEN'&&<small>Kept open: {o.keptOpen}</small>}
      {data.director&&o.offersWaiting>0&&<small className="rc-warn">{o.offersWaiting} offer{o.offersWaiting>1?'s':''} for a Director</small>}
      {(o.interviewsMine||0)>0&&<small className="rc-warn">{o.interviewsMine} Technical round{o.interviewsMine===1?'':'s'} waiting for you</small>}</td>
     <td className="rc-nowrap">{dmy(o.needBy)}</td>
     <td className="rc-actions">
      {o.canApprove&&<OpeningDecision opening={o} act={act} done={message=>{notice(message);void load();}} onReject={()=>setPanel({kind:'reject',opening:o})}/>}
      {o.status==='APPROVED'&&data.canManage&&<button type="button" onClick={()=>setPanel({kind:'publish',opening:o})}><Send size={14}/> Publish</button>}
      {['OPEN','CLOSED'].includes(o.status)&&<button type="button" onClick={()=>setCurrent(o.id)}>Candidates</button>}
      {o.status==='CLOSED'&&data.canManage&&<button type="button" onClick={()=>setPanel({kind:'reopen',opening:o})}>Reopen</button>}
      {o.applyLink&&<CopyLink link={o.applyLink}/>}
     </td></tr>)}</tbody></table></div>}
  </section></>}
  {panel?.kind==='new'&&<NewOpening data={data} grant={grant} act={act} onClose={()=>setPanel(null)} onSaved={message=>{setPanel(null);notice(message);void load();}}/>}
  {panel?.kind==='publish'&&<Publish opening={panel.opening} channels={data.channels} act={act} onClose={()=>setPanel(null)} onSaved={()=>{void load();}}/>}
  {panel&&(panel.kind==='reject'||panel.kind==='reopen')&&<Reason title={panel.kind==='reject'?`Reject ${panel.opening.number}`:`Reopen ${panel.opening.number}`}
   sub={panel.kind==='reject'?'The person who raised it is told on Telegram.':'It goes back on the careers page.'} action={panel.kind==='reject'?'Reject':'Reopen'} choices={panel.kind==='reject'?REASONS.rejectRequisition:REASONS.reopen}
   onClose={()=>setPanel(null)} send={reason=>act({action:panel.kind,id:panel.opening.id,version:panel.opening.version,reason})}
   onSaved={()=>{const kind=panel.kind;setPanel(null);notice(kind==='reject'?'Requisition rejected.':'Opening reopened.');void load();}}/>}
  {panel?.kind==='history'&&<History opening={panel.opening} onClose={()=>setPanel(null)}/>}
  {popup&&<FilledPopup opening={popup} grant={grant} act={act} onDone={message=>{markSeen(filledKey(popup));setPopup(null);if(message)notice(message);setCurrent('');void load();}}/>}
 </div>;
}

function Progress({value,total}:{value:number;total:number}){
 const share=Math.min(100,Math.round(value/Math.max(1,total)*100));
 return <span className="rc-progress" aria-label={`${value} of ${total} posts filled`}><span className="rc-progress-bar"><span style={{width:share+'%'}}/></span><b>{value}/{total}</b></span>;
}
function CopyLink({link}:{link:string}){
 const[copied,setCopied]=useState(false);
 return <button type="button" className="rc-ghost" title={link} onClick={()=>{void navigator.clipboard?.writeText(link).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),1500);});}}>{copied?<Check size={14}/>:<Copy size={14}/>} {copied?'Copied':'Apply link'}</button>;
}
function OpeningDecision({opening,act,done,onReject}:{opening:Opening;act:<T,>(input:Record<string,unknown>)=>Promise<T>;done:(message:string)=>void;onReject:()=>void}){
 const[busy,setBusy]=useState(false),[error,setError]=useState('');
 const step=opening.steps[opening.stage]?.label||'';
 return <span className="rc-decide">
  <button type="button" className="rc-ok" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const r=await act<{final:boolean}>({action:'approve',id:opening.id,version:opening.version});done(r.final?`${opening.number} approved. HR can publish it now.`:`${opening.number} approved as ${step}; sent to the next step.`);}catch(e){setError(e instanceof Error?e.message:'Not saved.');}finally{setBusy(false);}}}><Check size={14}/> Approve</button>
  <button type="button" className="rc-no" disabled={busy} onClick={onReject}><X size={14}/> Reject</button>
  {error&&<small role="alert">{error}</small>}
 </span>;
}
function Reason({title,sub,action,send,onClose,onSaved,min=5,choices}:{title:string;sub?:string;action:string;min?:number;choices:string[];send:(reason:string)=>Promise<unknown>;onClose:()=>void;onSaved:()=>void}){
 const[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <SidePanel title={title} sub={sub} busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await send(reason.trim());onSaved();}catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}}}>
   <label>Reason<Choice label="Reason" value={reason} options={choices} onChange={setReason} maxLength={300} required/></label>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy||reason.trim().length<min}>{action}</button></div>
  </form></SidePanel>;
}
function History({opening,onClose}:{opening:Opening;onClose:()=>void}){
 return <SidePanel title={opening.number} sub={`${opening.designation} · ${opening.site}`} onClose={onClose}>
  <dl className="rc-facts">
   {([['Department',opening.department],['Posts',String(opening.posts)],['Reason',opening.reason+(opening.replacing?` – ${opening.replacing}`:'')],['Needed by',dmy(opening.needBy)],
    ['Salary',`${opening.salary} (${opening.scheme})`],['Qualification',opening.qualification],['Experience',opening.experience],['Work',opening.work||'—'],
    ['Selection',(opening.rounds.length?opening.rounds:DRIVER_ROUNDS).join(' → ')],
    ['Approval route',opening.steps.map(s=>`${s.label} (${s.approvers.join(', ')})`).join(' → ')],['Published on',opening.channels.join(', ')||'—']] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
  </dl>
  <h3>History</h3>
  <ol className="rc-history">{[...opening.history].reverse().map((h,i)=><li key={i}><b>{h.action}</b> · {h.by}<small>{when(h.at)}{h.note?` · ${h.note}`:''}</small></li>)}</ol>
 </SidePanel>;
}

function NewOpening({data,grant,act,onClose,onSaved}:{data:ListAnswer;grant:string;act:<T,>(input:Record<string,unknown>)=>Promise<T>;onClose:()=>void;onSaved:(message:string)=>void}){
 const[form,setForm]=useState({siteId:data.sites.length===1?data.sites[0].id:'',department:'',designation:'',posts:'1',reason:'New post',replacing:'',needBy:'',scheme:'',salary:'',qualification:'',experience:'',work:''});
 const[rounds,setRounds]=useState<string[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const[profiles,setProfiles]=useState<Map<string,LibraryRow>>(new Map()),[filled,setFilled]=useState<{experience:string;qualification:string;work:string}>({experience:'',qualification:'',work:''});
 useEffect(()=>{let live=true;api<LibraryList>(grant,'recruitment?library=list').then(r=>{if(live)setProfiles(new Map(r.library.map(x=>[x.key,x])));}).catch(()=>{});return()=>{live=false;};},[grant]);
 const profile=profiles.get(libraryKey(form.department,form.designation));
 /* The profile of the designation (Question Library) fills Experience, Qualification and Work; HR can change them.
    A value HR typed is never replaced: only an empty field, or one the profile filled before. */
 useEffect(()=>{
  if(!profile)return;
  const next={experience:experienceOf(profile.profile.minYears),qualification:profile.profile.qualification.slice(0,300),work:profile.profile.work.join(' ').slice(0,600)};
  setForm(f=>({...f,experience:!f.experience||f.experience===filled.experience?next.experience:f.experience,qualification:!f.qualification||f.qualification===filled.qualification?next.qualification:f.qualification,
   work:!f.work||f.work===filled.work?next.work:f.work}));
  setFilled(next);setRounds(null);
 },[profile?.key]);// eslint-disable-line react-hooks/exhaustive-deps
 const set=(key:keyof typeof form)=>(e:{target:{value:string}})=>setForm(f=>({...f,[key]:e.target.value}));
 const put=(key:keyof typeof form)=>(value:string)=>setForm(f=>({...f,[key]:value}));
 const site=data.sites.find(s=>s.id===form.siteId),structure=departmentStructureFor(site&&OFFICE_CODES.includes(site.code)?'Corporate / HO':'OB / COAL');
 const departments=Object.keys(structure).sort((a,b)=>a.localeCompare(b)),designations=[...(structure[form.department]?.designations||[])].sort((a,b)=>a.localeCompare(b));
 const driver=isDriverPost(form.designation,form.department),shownRounds=rounds??(profile?roundsOfProfile(profile.profile.minYears).filter(r=>r!==TECH_ROUND&&r!==HR_ROUND):moreRounds(form.designation));
 async function submit(e:FormEvent){
  e.preventDefault();setBusy(true);setError('');
  try{const r=await act<{number:string;waitingFor:string}>({action:'create',...form,posts:Number(form.posts),rounds:driver?undefined:[TECH_ROUND,HR_ROUND,...shownRounds.map(x=>x.trim()).filter(Boolean)]});onSaved(`${r.number} raised; waiting for ${r.waitingFor}.`);}
  catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}
 }
 return <SidePanel title="New opening" sub="Manpower requisition: it is approved before it is published." busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={submit}>
   <label>Site<select value={form.siteId} onChange={set('siteId')} required><option value="">Choose…</option>{siteIdChoices(data.sites,form.siteId).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <div className="rc-two"><label>Department<Choice label="Department" value={form.department} options={departments} onChange={v=>setForm(f=>({...f,department:v,designation:''}))} required/></label>
    <label>Designation<Choice key={form.department} label="Designation" value={form.designation} options={designations} onChange={put('designation')} required/></label></div>
   {profile&&<p className="rc-hint ql-from">Profile of the post (Question Library): at least <b>{years(profile.profile.minYears)}</b> · {profile.profile.qualification}{profile.profile.licence&&profile.profile.licence!=='Not needed'?` · ${profile.profile.licence}`:''}. It fills Experience, Qualification and Work below; change them if needed.</p>}
   <div className="rc-two"><label>Number of posts<input type="number" min={1} max={500} value={form.posts} onChange={set('posts')} required/></label><label>Needed by<input type="date" min={data.today} value={form.needBy} onChange={set('needBy')} required/></label></div>
   <div className="rc-two"><label>Reason<select value={form.reason} onChange={set('reason')}>{data.reasons.map(r=><option key={r}>{r}</option>)}</select></label>
    {form.reason==='Replacement'?<label>Replacing (Employee ID or name)<input value={form.replacing} onChange={set('replacing')} maxLength={200} required/></label>:<span/>}</div>
   <div className="rc-two"><label>Salary scheme<select value={form.scheme} onChange={set('scheme')} required><option value="">Choose…</option>{data.schemes.map(s=><option key={s}>{s}</option>)}</select></label><label>Salary / range<input value={form.salary} onChange={set('salary')} placeholder="₹25,000 – ₹30,000 a month" maxLength={120} required/></label></div>
   <div className="rc-two"><label>Qualification (at least)<Choice label="Qualification" value={form.qualification} options={QUALIFICATIONS} onChange={put('qualification')} maxLength={300} required/></label>
    <label>Experience<Choice label="Experience" value={form.experience} options={EXPERIENCE} onChange={put('experience')} placeholder="3 years in opencast mines" required/></label></div>
   <label>Work (shown on the careers page)<textarea value={form.work} onChange={set('work')} rows={3} maxLength={600}/></label>
   <fieldset className="rc-rounds"><legend>Selection</legend>
    {driver?<p>Driver / operator track: <b>Document check → Oral / written test → Vehicle trial (Trial Form) → Medical / VT</b> → offer → Final.</p>:<>
     <div className="rc-round fixed"><b>Round 1</b><span>{TECH_ROUND}<small>Passed only by the HOD{site&&OFFICE_CODES.includes(site.code)?' (HR picks the HOD)':' (the site PM)'} or a Director</small></span></div>
     <div className="rc-round fixed"><b>Round 2</b><span>{HR_ROUND}<small>By HR, after the Technical round</small></span></div>
     {shownRounds.map((r,i)=><div key={i} className="rc-round"><Choice label={`Round ${i+3}`} value={r} options={ROUND_CHOICES} maxLength={40} onChange={v=>setRounds(shownRounds.map((x,j)=>j===i?v:x))}/>
      <button type="button" className="rc-ghost" aria-label={`Remove round ${i+3}`} onClick={()=>setRounds(shownRounds.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}
     {shownRounds.length<3&&<button type="button" className="rc-ghost" onClick={()=>setRounds([...shownRounds,''])}><Plus size={14}/> Add round</button>}
     <p className="rc-hint">Then the offer (a Director approves it) and Final when the candidate accepts. The Technical round, the HR round, the Written test and the Trade test take their question paper from the Question Library.</p></>}
   </fieldset>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Send for approval</button></div>
  </form></SidePanel>;
}

function Publish({opening,channels,act,onClose,onSaved}:{opening:Opening;channels:string[];act:<T,>(input:Record<string,unknown>)=>Promise<T>;onClose:()=>void;onSaved:()=>void}){
 const[picked,setPicked]=useState<string[]>(channels),[busy,setBusy]=useState(false),[error,setError]=useState(''),[link,setLink]=useState('');
 const message=`${opening.designation} – ${opening.posts} post${opening.posts>1?'s':''} at ${opening.site}. Salary ${opening.salary}. Apply: ${link}`;
 return <SidePanel title={`Publish ${opening.number}`} sub={`${opening.designation} · ${opening.site}`} busy={busy} onClose={onClose}>
  {link?<div className="rc-form"><p role="status">✔ Published. The opening is on the careers page; share the link on the job boards you chose.</p>
   <label>Apply link<input readOnly value={link} onFocus={e=>e.target.select()}/></label>
   <div className="rc-form-actions"><CopyLink link={link}/><a className="rc-ghost" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a><button type="button" className="rc-primary" onClick={onClose}>Done</button></div></div>:
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{const r=await act<{applyLink:string}>({action:'publish',id:opening.id,version:opening.version,channels:picked});setLink(r.applyLink);onSaved();}catch(err){setError(err instanceof Error?err.message:'Not published.');}finally{setBusy(false);}}}>
   <fieldset className="rc-channels"><legend>Where it is shared</legend>{channels.map(c=><label key={c}><input type="checkbox" checked={picked.includes(c)} disabled={c==='Caliber careers page'}
    onChange={e=>setPicked(e.target.checked?[...picked,c]:picked.filter(x=>x!==c))}/> {c}</label>)}</fieldset>
   <p className="rc-hint">The opening always goes on the Caliber careers page. Job boards get the apply link to share; nothing is posted into them by HR Pulse.</p>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}><Send size={14}/> Publish</button></div>
  </form>}
 </SidePanel>;
}

function FilledPopup({opening,grant,act,onDone}:{opening:Opening;grant:string;act:<T,>(input:Record<string,unknown>)=>Promise<T>;onDone:(message?:string)=>void}){
 const[finals,setFinals]=useState<Candidate[]>([]),[mode,setMode]=useState<'ask'|'keep'>('ask'),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{void api<OneAnswer>(grant,'recruitment?opening='+encodeURIComponent(opening.id)).then(r=>setFinals(r.candidates.filter(c=>c.stage===FINAL&&!c.rejected))).catch(()=>{});},[grant,opening.id]);
 const run=async(input:Record<string,unknown>,message:string)=>{setBusy(true);setError('');try{const fresh=await api<OneAnswer>(grant,'recruitment?opening='+encodeURIComponent(opening.id));await act({...input,id:opening.id,version:fresh.opening.version});onDone(message);}catch(e){setError(e instanceof Error?e.message:'Not saved.');}finally{setBusy(false);}};
 return <div className="rc-shade" role="dialog" aria-modal="true" aria-labelledby="rc-filled-title">
  <div className="rc-popup">
   <div className="rc-popup-icon"><BriefcaseBusiness size={26}/></div>
   <h2 id="rc-filled-title">All {opening.posts} post{opening.posts>1?'s are':' is'} filled</h2>
   <p><b>{opening.number}</b> · {opening.designation} · {opening.site}</p>
   {finals.length>0&&<ul className="rc-finals">{finals.map(c=><li key={c.id}><Check size={14}/> {c.name}{c.offer?.joiningDate?` · joining ${dmy(c.offer.joiningDate)}`:''}</li>)}</ul>}
   {mode==='ask'?<><p>Close the opening now? It is taken off the careers page and the other candidates are kept in the talent pool.</p>
    {error&&<p role="alert">{error}</p>}
    <div className="rc-form-actions"><button type="button" className="rc-ghost" disabled={busy} onClick={()=>setMode('keep')}>Keep open</button><button type="button" className="rc-ghost" disabled={busy} onClick={()=>onDone()}>Later</button>
     <button type="button" className="rc-primary" disabled={busy} onClick={()=>void run({action:'close'},`${opening.number} closed: off the careers page.`)}>Close opening</button></div></>:
   <><label className="rc-form">Why keep it open?<Choice label="Why keep it open?" value={reason} options={REASONS.keepOpen} onChange={setReason} maxLength={300} placeholder="e.g. one selected candidate may not join"/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="rc-form-actions"><button type="button" className="rc-ghost" disabled={busy} onClick={()=>setMode('ask')}>Back</button>
     <button type="button" className="rc-primary" disabled={busy||reason.trim().length<5} onClick={()=>void run({action:'keepOpen',reason:reason.trim()},`${opening.number} kept open.`)}>Keep open</button></div></>}
  </div></div>;
}

type Act=<T,>(input:Record<string,unknown>)=>Promise<T>;
/* Applications come in from the careers page at any time: the list and the board read again every minute while the tab
   is in front, so a new application shows without pressing Refresh. */
function useEvery(read:()=>Promise<void>,ms=60_000){
 useEffect(()=>{
  const tick=()=>{if(document.visibilityState==='visible')void read();};
  const timer=window.setInterval(tick,ms);document.addEventListener('visibilitychange',tick);
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
 },[read,ms]);
}
function Pipeline({opening,grant,actor,director,canManage,sources,onBack,onChanged,onFilled,onOpenJoining,notice,act}:{opening:Opening;grant:string;actor:string;director:boolean;canManage:boolean;sources:string[];
 onBack:()=>void;onChanged:()=>void;onFilled:(o:Opening)=>void;onOpenJoining?:(draft:JoiningDraft)=>void;notice:(message:string)=>void;act:Act}){
 const[view,setView]=useState<OneAnswer|null>(null),[error,setError]=useState('');
 const[panel,setPanel]=useState<null|{kind:'add'}|{kind:'offer'|'trial'|'reject'|'card'|'fail'|'paper'|'below';candidate:Candidate}|{kind:'hod';candidate:Candidate;change:boolean}>(null);
 const read=useCallback(async()=>{try{setView(await api<OneAnswer>(grant,'recruitment?opening='+encodeURIComponent(opening.id)));setError('');}catch(e){setError(e instanceof Error?e.message:'Candidates could not be read.');}},[grant,opening.id]);
 useEffect(()=>{void read();},[read]);
 useEvery(read);
 if(!view)return <section className="data-card">{error?<p role="alert">{error}</p>:<p role="status">Reading the candidates…</p>}<button type="button" className="rc-ghost" onClick={onBack}>← Openings</button></section>;
 const o=view.opening,live=view.candidates.filter(c=>!c.rejected&&!c.pool),out=view.candidates.filter(c=>c.rejected||c.pool);
 const editable=o.status==='OPEN'&&canManage,office=o.group==='Corporate / HO',tech=(stage:string)=>stage===TECH_ROUND&&o.track==='staff';
 async function move(c:Candidate,extra:Record<string,unknown>={}){
  const r=await act<MoveAnswer>({action:'move',openingId:o.id,candidateId:c.id,version:c.version,...extra});
  notice(`${c.name}: ${r.stage}.`);await read();onChanged();
  if(r.filled)onFilled({...o,finals:r.finals,filled:true});
 }
 async function forward(c:Candidate){
  const next=view!.stages[view!.stages.indexOf(c.stage)+1];
  if(next===OFFER_WAITING)return setPanel({kind:'offer',candidate:c});
  if(tech(next)&&office)return setPanel({kind:'hod',candidate:c,change:false});
  if(c.stage==='Vehicle trial'&&!c.tfNumber)return setPanel({kind:'trial',candidate:c});
  /* Below the pass mark: moved on only with a written reason (Question Library, "as recommended"). */
  const score=c.scores?.[c.stage];
  if(ROUND_SET[c.stage]&&score&&!score.pass)return setPanel({kind:'below',candidate:c});
  try{await move(c);}catch(e){notice(e instanceof Error?e.message:'Not moved.');}
 }
 async function decide(c:Candidate,result:'PASS'|'FAIL',reason=''){
  await act({action:'interview',openingId:o.id,candidateId:c.id,version:c.version,result,...(reason?{reason}:{})});
  notice(result==='PASS'?`${c.name} passed the Technical round. The HR round is next.`:`${c.name} failed the Technical round.`);await read();onChanged();
 }
 async function sendAgain(c:Candidate,hod=''){
  const r=await act<{hods:string[]}>({action:'changeHod',openingId:o.id,candidateId:c.id,version:c.version,...(hod?{hod}:{})});
  notice(`${c.name}: Technical round sent to ${r.hods.length?r.hods.join(', '):'the Directors'}.`);await read();
 }
 async function toJoining(c:Candidate){
  try{
   await act({action:'sentToJoining',openingId:o.id,candidateId:c.id,version:c.version});
   const draft:JoiningDraft={id:crypto.randomUUID(),owner:actor,group:o.group==='Corporate / HO'?'Corporate / HO':'OB / COAL',updatedAt:new Date().toISOString(),step:0,category:o.track==='driver'?(/operator/i.test(o.designation)?'Operator':'Driver'):'',
    defaults:{joiningCategory:'',site:o.site,department:o.department,subdepartment:'',designation:o.designation},
    fields:Object.fromEntries(Object.entries({'Full Name':c.name,Mobile:c.mobile,'Candidate E-mail':c.email,'Driving Licence No.':c.licence,'Trial Form No.':c.tfNumber}).filter(([,v])=>v).map(([k,v])=>[k,[{value:v}]]))};
   await saveJoiningDraft(draft);
   notice(`${c.name}: joining form draft made from ${o.number}.`);await read();
   onOpenJoining?.(draft);
  }catch(e){notice(e instanceof Error?e.message:'The joining form could not be opened.');}
 }
 return <>
  <section className="data-card rc-head">
   <button type="button" className="rc-ghost" onClick={onBack}>← Openings</button>
   <button type="button" className="rc-ghost" onClick={()=>void read()}><RefreshCw size={15}/> Refresh</button>
   <div><h2>{o.designation} <small>{o.number}</small></h2><p>{o.site} · {o.department} · {o.salary} · {o.track==='driver'?'Driver / operator track':o.rounds.join(' → ')}</p></div>
   <Progress value={o.finals} total={o.posts}/>
   <span className={`rc-status s-${o.status.toLowerCase()}`}>{STATUS[o.status]}</span>
   {o.applyLink&&<CopyLink link={o.applyLink}/>}
   {editable&&<button type="button" className="rc-primary" onClick={()=>setPanel({kind:'add'})}><UserPlus size={15}/> Add candidate</button>}
  </section>
  {o.status==='OPEN'&&o.filled&&!o.keptOpen&&<div className="rc-banner" role="status"><span>All {o.posts} posts are filled. Close the opening to take it off the careers page.</span><button type="button" className="rc-primary" onClick={()=>onFilled(o)}>Close opening…</button></div>}
  <div className="rc-board" aria-label="Candidates by stage">
   {view.stages.map(stage=>{const here=live.filter(c=>c.stage===stage);return <section key={stage} className={`rc-col${stage===FINAL?' final':''}`} aria-label={stage}>
    <h3>{stage} <span>{here.length}</span></h3>
    {here.map(c=><article key={c.id} className="rc-card">
     <button type="button" className="rc-link" onClick={()=>setPanel({kind:'card',candidate:c})}>{c.name}</button>
     <small>{c.mobile} · {c.source}{c.tfNumber?` · ${c.tfNumber}`:''}</small>
     {c.offer&&<small>Offer {c.offer.salary} · joining {dmy(c.offer.joiningDate)}{c.offer.approvedBy?` · approved by ${c.offer.approvedBy}`:''}</small>}
     <ScoreChips scores={c.scores}/>
     {c.joiningSentAt&&<small className="rc-good">Joining form made</small>}
     <div className="rc-card-actions">
      {tech(stage)?<>{(()=>{const iv=c.interview,mayDecide=o.status==='OPEN'&&!iv?.result&&((iv?.hods||[]).includes(actor)||director);return <>
       <small className="rc-warn">{iv?.hods?.length?`With ${iv.hods.join(', ')} (HOD) or a Director`:iv?.chooseHod?'HOD not chosen: HR picks the HOD, or a Director passes it':'With a Director'}</small>
       {mayDecide&&<><button type="button" className="rc-ok" onClick={async()=>{try{await decide(c,'PASS');}catch(e){notice(e instanceof Error?e.message:'Not saved.');}}}><Check size={13}/> Pass</button>
        <button type="button" className="rc-no" onClick={()=>setPanel({kind:'fail',candidate:c})}>Fail</button></>}
       {editable&&<><button type="button" className="rc-ghost" onClick={()=>setPanel({kind:'paper',candidate:c})}>{c.scores?.[stage]?'Marks':'Question paper'}</button>
        <button type="button" className="rc-ghost" onClick={async()=>{if(office)return setPanel({kind:'hod',candidate:c,change:true});try{await sendAgain(c);}catch(e){notice(e instanceof Error?e.message:'Not sent.');}}}>
         {office?(iv?.hods?.length?'Change HOD':'Choose HOD'):'Send again'}</button>
        <button type="button" className="rc-no" onClick={()=>setPanel({kind:'reject',candidate:c})}>Reject</button></>}</>;})()}</>:
       stage===OFFER_WAITING?(director&&c.offer?.proposedBy!==actor?<>
       <button type="button" className="rc-ok" onClick={async()=>{try{await act({action:'approveOffer',openingId:o.id,candidateId:c.id,version:c.version});notice(`Offer for ${c.name} approved.`);await read();onChanged();}catch(e){notice(e instanceof Error?e.message:'Not saved.');}}}><Check size={13}/> Approve offer</button>
       <button type="button" className="rc-no" onClick={()=>setPanel({kind:'reject',candidate:c})}>Reject</button></>:<small>Waiting for a Director</small>):
       stage===FINAL?(canManage&&<>{!c.joiningSentAt&&<button type="button" className="rc-ok" onClick={()=>void toJoining(c)}>Joining form</button>}
        <button type="button" className="rc-no" onClick={()=>setPanel({kind:'reject',candidate:c})}>Did not join</button></>):
       editable&&<>{ROUND_SET[stage]&&<button type="button" className="rc-ghost" onClick={()=>setPanel({kind:'paper',candidate:c})}>{c.scores?.[stage]?'Marks':'Question paper'}</button>}<button type="button" className="rc-ok" onClick={()=>void forward(c)}>{stage===OFFER_SENT?'Offer accepted':stage==='Vehicle trial'?'Trial passed':'Next'} →</button>
        <button type="button" className="rc-no" onClick={()=>setPanel({kind:'reject',candidate:c})}>Reject</button></>}
     </div>
    </article>)}
   </section>;})}
  </div>
  {out.length>0&&<details className="data-card rc-out"><summary>Talent pool and not selected ({out.length})</summary>
   <table className="rc-table"><thead><tr><th>Name</th><th>Mobile</th><th>Reached</th><th>Why</th></tr></thead>
    <tbody>{out.map(c=><tr key={c.id}><td>{c.name}</td><td>{c.mobile}</td><td>{c.stage}</td><td>{c.rejected||'Talent pool (opening closed)'}</td></tr>)}</tbody></table></details>}
  {panel?.kind==='add'&&<AddCandidate opening={o} sources={sources} act={act} onClose={()=>setPanel(null)} onSaved={name=>{setPanel(null);notice(`${name} added.`);void read();onChanged();}}/>}
  {panel?.kind==='paper'&&<PaperPanel openingId={o.id} openingNumber={o.number} candidate={panel.candidate} act={act} onClose={()=>setPanel(null)} onSaved={message=>{setPanel(null);notice(message);void read();}}/>}
  {panel?.kind==='below'&&<Reason title={`${panel.candidate.name}: below the pass mark`} min={10}
   sub={(()=>{const s=panel.candidate.scores?.[panel.candidate.stage];return s?`${panel.candidate.stage}: ${s.total}/${s.max} (${s.percent}%), pass mark ${s.passMark}%. Write why the candidate moves on; it is kept in the history.`:'';})()}
   action="Move on" choices={REASONS.belowPass} onClose={()=>setPanel(null)} send={reason=>move(panel.candidate,{belowReason:reason})} onSaved={()=>setPanel(null)}/>}
  {panel?.kind==='offer'&&<OfferPanel candidate={panel.candidate} openingSalary={o.salary} onClose={()=>setPanel(null)} send={async extra=>{await move(panel.candidate,extra);setPanel(null);}}/>}
  {panel?.kind==='trial'&&<TrialPanel candidate={panel.candidate} loadTrials={()=>api<{trials:Trial[]}>(grant,'recruitment?trials='+encodeURIComponent(o.id)).then(r=>r.trials)} onClose={()=>setPanel(null)} send={async tfNumber=>{await move(panel.candidate,{tfNumber});setPanel(null);}}/>}
  {panel?.kind==='reject'&&<Reason title={panel.candidate.stage===FINAL?`${panel.candidate.name} did not join`:`Reject ${panel.candidate.name}`} min={3}
   sub={panel.candidate.stage===FINAL?'The post is free again.':`At ${panel.candidate.stage}.`} action={panel.candidate.stage===FINAL?'Save':'Reject'} choices={panel.candidate.stage===FINAL?REASONS.didNotJoin:REASONS.rejectCandidate} onClose={()=>setPanel(null)}
   send={reason=>act({action:'rejectCandidate',openingId:o.id,candidateId:panel.candidate.id,version:panel.candidate.version,reason})}
   onSaved={()=>{setPanel(null);void read();onChanged();}}/>}
  {panel?.kind==='hod'&&<HodPanel candidate={panel.candidate} choices={view.hodChoices||[]} change={panel.change} onClose={()=>setPanel(null)}
   send={async hod=>{if(panel.change)await sendAgain(panel.candidate,hod);else await move(panel.candidate,{hod});setPanel(null);}}/>}
  {panel?.kind==='fail'&&<Reason title={`Fail ${panel.candidate.name}`} min={3} sub="Technical round: the candidate leaves the process." action="Fail" choices={REASONS.failTechnical} onClose={()=>setPanel(null)}
   send={reason=>decide(panel.candidate,'FAIL',reason)} onSaved={()=>setPanel(null)}/>}
  {panel?.kind==='card'&&<SidePanel title={panel.candidate.name} sub={`${panel.candidate.stage} · ${o.number}`} onClose={()=>setPanel(null)}>
   <dl className="rc-facts">{([['Mobile',panel.candidate.mobile],['E-mail',panel.candidate.email||'—'],['Place',panel.candidate.place||'—'],['Experience',panel.candidate.experience||'—'],
    ['Expected salary',panel.candidate.expectedSalary||'—'],['Licence',panel.candidate.licence||'—'],['Source',panel.candidate.source],['Trial Form',panel.candidate.tfNumber||'—']] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
   {panel.candidate.scores&&Object.keys(panel.candidate.scores).length>0&&<><h3>Marks</h3><p><ScoreChips scores={panel.candidate.scores}/></p></>}
   <h3>History</h3><ol className="rc-history">{[...panel.candidate.history].reverse().map((h,i)=><li key={i}><b>{h.action}</b> · {h.by}<small>{when(h.at)}{h.note?` · ${h.note}`:''}</small></li>)}</ol>
  </SidePanel>}
 </>;
}

function HodPanel({candidate,choices,change,onClose,send}:{candidate:Candidate;choices:{actor:string;name:string}[];change:boolean;onClose:()=>void;send:(hod:string)=>Promise<void>}){
 const[hod,setHod]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const names=Object.fromEntries(choices.map(c=>[c.actor,c.name?`${c.name} (${c.actor})`:c.actor]));
 return <SidePanel title={`${change?'HOD for':'Technical round:'} ${candidate.name}`} sub="Only this HOD or a Director passes the Technical round. The HOD gets it on CMLLHRBOT with Pass / Fail." busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await send(hod.trim().toLowerCase());}catch(err){setError(err instanceof Error?err.message:'Not sent.');setBusy(false);}}}>
   <label>HOD (Pulse login)<Choice label="HOD" value={hod} options={choices.map(c=>c.actor)} names={names} onChange={setHod} maxLength={60} required/></label>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Send to the HOD</button></div>
  </form></SidePanel>;
}
function AddCandidate({opening,sources,act,onClose,onSaved}:{opening:Opening;sources:string[];act:Act;onClose:()=>void;onSaved:(name:string)=>void}){
 const[form,setForm]=useState({name:'',mobile:'',email:'',place:'',experience:'',expectedSalary:'',licence:'',source:'Walk-in'}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const set=(key:keyof typeof form)=>(e:{target:{value:string}})=>setForm(f=>({...f,[key]:e.target.value}));
 return <SidePanel title="Add candidate" sub={`${opening.designation} · ${opening.number}`} busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await act({action:'addCandidate',openingId:opening.id,...form});onSaved(form.name);}catch(err){setError(err instanceof Error?err.message:'Not added.');}finally{setBusy(false);}}}>
   <label>Name<input value={form.name} onChange={set('name')} maxLength={80} required/></label>
   <div className="rc-two"><label>Mobile<input value={form.mobile} onChange={set('mobile')} inputMode="numeric" maxLength={14} required/></label><label>E-mail<input type="email" value={form.email} onChange={set('email')} maxLength={120}/></label></div>
   <div className="rc-two"><label>Current place<input value={form.place} onChange={set('place')} maxLength={80}/></label><label>Experience<Choice label="Experience" value={form.experience} options={EXPERIENCE} maxLength={80} onChange={value=>setForm(f=>({...f,experience:value}))}/></label></div>
   <div className="rc-two"><label>Expected salary<input value={form.expectedSalary} onChange={set('expectedSalary')} maxLength={40}/></label>
    {opening.track==='driver'?<label>Driving licence no.<input value={form.licence} onChange={set('licence')} maxLength={60}/></label>:<span/>}</div>
   <label>Source<select value={form.source} onChange={set('source')}>{sources.map(s=><option key={s}>{s}</option>)}</select></label>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Add</button></div>
  </form></SidePanel>;
}
function OfferPanel({candidate,openingSalary,onClose,send}:{candidate:Candidate;openingSalary:string;onClose:()=>void;send:(extra:{salary:string;joiningDate:string})=>Promise<void>}){
 const salaries=[...new Set([openingSalary,candidate.expectedSalary].map(x=>x.trim()).filter(Boolean))];
 const[salary,setSalary]=useState(openingSalary.trim()),[joiningDate,setJoiningDate]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <SidePanel title={`Offer for ${candidate.name}`} sub="A Director approves the offer before it is sent." busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await send({salary:salary.trim(),joiningDate});}catch(err){setError(err instanceof Error?err.message:'Not saved.');setBusy(false);}}}>
   <label>Offered salary<Choice label="Offered salary" value={salary} options={salaries} onChange={setSalary} maxLength={120} required/></label>
   <p className="rc-hint">As in the opening: {openingSalary||'—'}{candidate.expectedSalary?` · the candidate expects ${candidate.expectedSalary}`:''}</p>
   {candidate.scores&&Object.keys(candidate.scores).length>0&&<p className="rc-hint">Marks: <ScoreChips scores={candidate.scores}/></p>}
   <label>Joining date<input type="date" value={joiningDate} onChange={e=>setJoiningDate(e.target.value)} required/></label>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Send to the Directors</button></div>
  </form></SidePanel>;
}
function TrialChoice({trials,value,onChange,label}:{trials:Trial[];value:string;onChange:(v:string)=>void;label:(t:Trial)=>string}){
 const[typing,setTyping]=useState(false),known=trials.some(t=>t.number===value),other=typing||(value!==''&&!known);
 return <><select aria-label="Trial Form" value={other?OTHER:value} required={!other} onChange={e=>{const v=e.target.value;if(v===OTHER){setTyping(true);onChange('');}else{setTyping(false);onChange(v);}}}>
   <option value="">Choose…</option>{trials.map(t=><option key={t.number} value={t.number}>{label(t)}</option>)}<option value={OTHER}>{OTHER}</option></select>
  {other&&<input aria-label="Trial Form (typed)" value={value} onChange={e=>onChange(e.target.value)} placeholder="TF/2026-27/015" maxLength={30} required autoFocus/>}</>;
}
function TrialPanel({candidate,loadTrials,onClose,send}:{candidate:Candidate;loadTrials:()=>Promise<Trial[]>;onClose:()=>void;send:(tfNumber:string)=>Promise<void>}){
 const[trials,setTrials]=useState<Trial[]|null>(null);
 useEffect(()=>{let live=true;loadTrials().then(list=>{if(live)setTrials(list);}).catch(()=>{if(live)setTrials([]);});return()=>{live=false;};},[]);// eslint-disable-line react-hooks/exhaustive-deps
 /* the candidate's own trial (same name) first, then the newest */
 const same=(t:Trial)=>t.name.trim().toLowerCase()===candidate.name.trim().toLowerCase();
 const sorted=[...(trials||[])].sort((a,b)=>Number(same(b))-Number(same(a)));
 const label=(t:Trial)=>`${t.number} · ${t.name}${t.on?' · '+dmy(t.on):''}`;
 const[tf,setTf]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <SidePanel title={`Trial passed: ${candidate.name}`} sub="The vehicle trial is the Vehicle Trial Form under Employee Master › Trial Form." busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await send(tf.trim());}catch(err){setError(err instanceof Error?err.message:'Not saved.');setBusy(false);}}}>
   <label>Trial Form of the PASS{trials===null?<select disabled><option>Reading the trials passed at the site…</option></select>:
    <TrialChoice trials={sorted} value={tf} onChange={setTf} label={label}/>}</label>
   {trials?.length===0&&<p className="rc-hint">No vehicle trial passed at this site in the last 180 days. Type the number under "Other (type it)".</p>}
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Trial passed</button></div>
  </form></SidePanel>;
}

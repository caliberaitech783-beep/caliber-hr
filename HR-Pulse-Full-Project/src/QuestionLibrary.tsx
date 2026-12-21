import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Check,Pencil,Plus,RefreshCw,Search,Trash2,Users} from 'lucide-react';
import {api} from './api';
import {SidePanel} from './MasterParts';
import {COMMON_DEPARTMENT,LEVEL_NAMES,SET_NAMES,years,type Entry,type LibraryList,type LibraryRow,type Profile,type Question,type SetKey} from './questionBank';

/* Recruitment Management › Question Library (owner, 15 Dec 2026: "make the liberary for all designations for technical and
   hr also and merge it as tab in recuriment management", then "yes as recommended, build it in HR Pulse"). Step 1 lists
   every designation of the department master with its minimum experience and the questions of its three sets; Step 2
   shows the profile and the questions of the one pressed. HR changes every department; a department head that HR names
   changes and checks the questions of that department. The server (question-library.mjs) decides every rule. */
type Act=<T,>(input:Record<string,unknown>)=>Promise<T>;
type StatusFilter='all'|'DRAFT'|'CHECKED'|'confirm';
const SETS:SetKey[]=['W','T','H'];
const TYPE_NAMES:Record<string,string>={MCQ:'Multiple choice',Short:'Short answer',Practical:'Practical',Oral:'Oral',Rating:'Rated 1 to 5'};

export default function QuestionLibrary({grant,notice}:{grant:string;notice:(message:string)=>void}){
 const[list,setList]=useState<LibraryList|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const[department,setDepartment]=useState(''),[status,setStatus]=useState<StatusFilter>('all'),[query,setQuery]=useState('');
 const[picked,setPicked]=useState<LibraryRow|null>(null),[heads,setHeads]=useState(false);
 const load=useCallback(async()=>{
  setLoading(true);
  try{setList(await api<LibraryList>(grant,'recruitment?library=list'));setError('');}
  catch(e){setError(e instanceof Error?e.message:'The Question Library could not be read.');}
  finally{setLoading(false);}
 },[grant]);
 useEffect(()=>{void load();},[load]);
 const act=useCallback<Act>(async input=>api(grant,'recruitment','POST',input),[grant]);
 const rows=useMemo(()=>list?.library||[],[list]);
 const departments=useMemo(()=>[...new Set(rows.filter(r=>r.department!==COMMON_DEPARTMENT).map(r=>r.department))].sort((a,b)=>a.localeCompare(b)),[rows]);
 const shown=useMemo(()=>rows.filter(r=>!department||r.department===department||r.department===COMMON_DEPARTMENT)
  .filter(r=>status==='all'||(status==='confirm'?r.toConfirm>0:r.status===status))
  .filter(r=>matchesSmartSearch(query,r.department,r.designation)),[rows,department,status,query]);
 if(!list&&error)return <section className="data-card"><p role="alert">{error}</p><button type="button" className="rc-ghost" onClick={()=>void load()}>Try again</button></section>;
 if(!list)return <section className="data-card"><p role="status">Reading the Question Library…</p></section>;
 const posts=rows.filter(r=>r.department!==COMMON_DEPARTMENT),total=(r:LibraryRow)=>r.counts.W+r.counts.T+r.counts.H;
 const tiles:[StatusFilter,string,number][]=[['all','Designations',posts.length],['CHECKED','Checked by the department head',posts.filter(r=>r.status==='CHECKED').length],
  ['DRAFT','Draft, not checked',posts.filter(r=>r.status==='DRAFT').length],['confirm','Questions to confirm',posts.reduce((s,r)=>s+r.toConfirm,0)]];
 return <div className="ql-page">
  <section className="rc-tiles" aria-label="Question Library at a glance">
   {tiles.map(([key,label,n])=><button type="button" key={key} className={`rc-tile${status===key&&key!=='all'?' on':''}`} onClick={()=>setStatus(status===key?'all':key)}><b>{n}</b><span>{label}</span></button>)}
   <div className="rc-tile ql-static"><b>{posts.reduce((s,r)=>s+total(r),0).toLocaleString('en-IN')}</b><span>Questions in all</span></div>
  </section>
  <section className="data-card">
   <h2 className="ql-step">Step 1 · Designations</h2>
   <p className="rc-hint">Every designation of the department master, with its minimum experience and the questions of its Written test, Technical round and HR round. The HR round also takes the common HR questions of the post's level. Press a line to see and change its questions.</p>
   <div className="rc-bar">
    <label className="ql-filter">Department<select value={department} onChange={e=>setDepartment(e.target.value)}><option value="">All departments</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>
    <label className="ql-filter">Status<select value={status} onChange={e=>setStatus(e.target.value as StatusFilter)}><option value="all">All</option><option value="DRAFT">Draft, not checked</option><option value="CHECKED">Checked</option><option value="confirm">With questions to confirm</option></select></label>
    <label className="rc-search"><Search size={15}/><input aria-label="Search designations" data-smart-search placeholder="Designation or department" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <button type="button" className="rc-ghost" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button>
    {list.canEditAll&&<button type="button" className="rc-ghost" onClick={()=>setHeads(true)}><Users size={15}/> Department heads</button>}
   </div>
   {!list.canEditAll&&list.myDepartments.length>0&&<p className="rc-hint">You are named head of {list.myDepartments.join(', ')}: you change and check the questions of {list.myDepartments.length>1?'these departments':'that department'}.</p>}
   <p className="rc-hint">{shown.length} designation{shown.length===1?'':'s'}</p>
   <div className="table-wrap"><table className="rc-table ql-table">
    <thead><tr><th>Sr</th><th>Department</th><th>Designation</th><th>Level</th><th>Min. experience</th><th>Written</th><th>Technical</th><th>HR (own)</th><th>Status</th></tr></thead>
    <tbody>{shown.map((r,i)=>{const common=r.department===COMMON_DEPARTMENT;return <tr key={r.key} className={`ql-row${picked?.key===r.key?' on':''}`} onClick={()=>setPicked(r)}>
     <td>{common?'★':i+(shown[0]?.department===COMMON_DEPARTMENT?0:1)}</td>
     <td>{common?<b>All designations</b>:r.department}</td>
     <td><button type="button" className="rc-link" onClick={e=>{e.stopPropagation();setPicked(r);}}>{common?'Common HR round':r.designation}</button>{r.hindi&&<small>Hindi too</small>}</td>
     <td>{LEVEL_NAMES[r.level]||r.level}</td>
     <td>{common?'—':years(r.profile.minYears)}</td>
     <td className="ql-num">{common?'—':r.counts.W}</td><td className="ql-num">{common?'—':r.counts.T}</td><td className="ql-num">{r.counts.H}</td>
     <td><span className={`rc-status ${r.status==='CHECKED'?'s-open':'s-pending'}`}>{r.status==='CHECKED'?'Checked':'Draft, not checked'}</span>
      {r.status==='CHECKED'&&<small>by {r.checkedBy}</small>}{r.toConfirm>0&&<small className="rc-warn">{r.toConfirm} to confirm</small>}</td>
    </tr>;})}</tbody></table></div>
  </section>
  {picked&&<Designation key={picked.key} row={picked} list={list} grant={grant} act={act} notice={notice} onChanged={()=>void load()} onClose={()=>setPicked(null)}/>}
  {heads&&<HeadsPanel list={list} departments={departments} act={act} onClose={()=>setHeads(false)} onSaved={message=>{notice(message);void load();}}/>}
 </div>;
}

function Designation({row,list,grant,act,notice,onChanged,onClose}:{row:LibraryRow;list:LibraryList;grant:string;act:Act;notice:(m:string)=>void;onChanged:()=>void;onClose:()=>void}){
 const common=row.department===COMMON_DEPARTMENT;
 const[entry,setEntry]=useState<Entry|null>(null),[canEdit,setCanEdit]=useState(false),[error,setError]=useState('');
 const[set,setSet]=useState<SetKey>(common?'H':'W'),[hindi,setHindi]=useState(false),[busy,setBusy]=useState(false);
 const[panel,setPanel]=useState<null|{kind:'question';index:number}|{kind:'profile'}|{kind:'pass'}|{kind:'history'}>(null);
 const read=useCallback(async()=>{
  try{const r=await api<{entry:Entry;canEdit:boolean}>(grant,`recruitment?library=entry&department=${encodeURIComponent(row.department)}&designation=${encodeURIComponent(row.designation)}`);setEntry(r.entry);setCanEdit(r.canEdit);setError('');}
  catch(e){setError(e instanceof Error?e.message:'The questions could not be read.');}
 },[grant,row.department,row.designation]);
 useEffect(()=>{void read();},[read]);
 useEffect(()=>{const at=document.getElementById('ql-step2');if(typeof at?.scrollIntoView==='function')at.scrollIntoView({behavior:'smooth',block:'start'});},[]);
 const changed=async(message:string)=>{notice(message);setPanel(null);await read();onChanged();};
 const ref={department:row.department,designation:row.designation};
 const name=common?'Common HR round':`${row.designation} · ${row.department}`;
 if(!entry)return <section className="data-card" id="ql-step2">{error?<p role="alert">{error}</p>:<p role="status">Reading the questions…</p>}</section>;
 const own=entry.questions.map((q,index)=>({q,index})).filter(x=>x.q.set===set);
 const commonHere=set==='H'&&!common?entry.commonHr:[];
 const marks=[...commonHere,...own.map(x=>x.q)].reduce((s,q)=>s+q.marks,0);
 async function remove(index:number){
  if(!window.confirm('Remove this question from the set?'))return;
  setBusy(true);try{await act({action:'libQuestion',...ref,index,remove:true,version:entry!.version});await changed('Question removed. The designation is a draft again.');}
  catch(e){notice(e instanceof Error?e.message:'Not removed.');}finally{setBusy(false);}
 }
 async function checked(){
  setBusy(true);try{await act({action:'libCheck',...ref,version:entry!.version});await changed(`${name}: marked checked.`);}
  catch(e){notice(e instanceof Error?e.message:'Not saved.');}finally{setBusy(false);}
 }
 return <section className="data-card ql-step2" id="ql-step2">
  <div className="ql-head">
   <div><h2 className="ql-step">Step 2 · {name}</h2>
    <p className="rc-hint">{LEVEL_NAMES[entry.level]||entry.level}{common?'':` · ${entry.track==='driver'?'Driver / operator track':'Staff'}`} · <span className={`rc-status ${entry.status==='CHECKED'?'s-open':'s-pending'}`}>{entry.status==='CHECKED'?`Checked by ${entry.checkedBy}`:'Draft, not checked'}</span></p></div>
   <div className="ql-head-actions">
    <div className="mp-pills" role="group" aria-label="Language"><button type="button" className={!hindi?'on':''} onClick={()=>setHindi(false)}>English</button><button type="button" className={hindi?'on':''} onClick={()=>setHindi(true)}>हिन्दी</button></div>
    <button type="button" className="rc-ghost" onClick={()=>setPanel({kind:'history'})}>History</button>
    {canEdit&&entry.status!=='CHECKED'&&<button type="button" className="rc-ok" disabled={busy} onClick={()=>void checked()}><Check size={14}/> Mark checked</button>}
    <button type="button" className="rc-ghost" onClick={onClose}>Close</button>
   </div>
  </div>
  {!common&&<Profile entry={entry} canEdit={canEdit} onEdit={()=>setPanel({kind:'profile'})}/>}
  <div className="ql-sets">
   {!common&&<div className="mp-pills" role="group" aria-label="Question set">{SETS.map(s=><button type="button" key={s} className={set===s?'on':''} onClick={()=>setSet(s)}>
    {SET_NAMES[s]} · {entry.questions.filter(q=>q.set===s).length+(s==='H'?entry.commonHr.length:0)}</button>)}</div>}
   <span className="rc-hint">{own.length+commonHere.length} questions · {marks} marks · pass mark {entry.pass?.[set]??list.passMarks[set]}%</span>
   {canEdit&&!common&&<button type="button" className="rc-ghost" onClick={()=>setPanel({kind:'pass'})}>Pass mark</button>}
   {canEdit&&<button type="button" className="rc-primary" onClick={()=>setPanel({kind:'question',index:-1})}><Plus size={14}/> Add question</button>}
  </div>
  {commonHere.length>0&&<><h3 className="ql-sub">Common HR questions ({LEVEL_NAMES[entry.level]}): changed under Common HR round</h3>
   <ol className="ql-questions">{commonHere.map((q,i)=><QuestionView key={'c'+i} n={i+1} q={q} hindi={hindi}/>)}</ol>
   <h3 className="ql-sub">HR questions of this designation</h3></>}
  {own.length===0?<p className="rc-empty">No question in this set yet.{canEdit?' Press Add question.':''}</p>:
  <ol className="ql-questions" start={commonHere.length+1}>{own.map(({q,index},i)=><QuestionView key={index} n={commonHere.length+i+1} q={q} hindi={hindi}
   actions={canEdit?<><button type="button" className="rc-ghost" aria-label={`Change question ${commonHere.length+i+1}`} onClick={()=>setPanel({kind:'question',index})}><Pencil size={13}/> Change</button>
    <button type="button" className="rc-no" aria-label={`Remove question ${commonHere.length+i+1}`} disabled={busy} onClick={()=>void remove(index)}><Trash2 size={13}/></button></>:undefined}/>)}</ol>}
  {panel?.kind==='question'&&<QuestionPanel entry={entry} common={common} set={panel.index>=0?entry.questions[panel.index].set:set} index={panel.index} list={list} act={act}
   onClose={()=>setPanel(null)} onSaved={()=>void changed(panel.index>=0?'Question changed. The designation is a draft again.':'Question added. The designation is a draft again.')}/>}
  {panel?.kind==='profile'&&<ProfilePanel entry={entry} act={act} onClose={()=>setPanel(null)} onSaved={()=>void changed('Profile saved. The designation is a draft again.')}/>}
  {panel?.kind==='pass'&&<PassPanel entry={entry} set={set} act={act} onClose={()=>setPanel(null)} onSaved={()=>void changed(`Pass mark of the ${SET_NAMES[set]} saved.`)}/>}
  {panel?.kind==='history'&&<SidePanel title={`History · ${name}`} onClose={()=>setPanel(null)}><ol className="rc-history">{[...entry.history].reverse().map((h,i)=><li key={i}><b>{h.action}</b> · {h.by}<small>{new Date(h.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}{h.note?` · ${h.note}`:''}</small></li>)}</ol></SidePanel>}
 </section>;
}

function Profile({entry,canEdit,onEdit}:{entry:Entry;canEdit:boolean;onEdit:()=>void}){
 const p=entry.profile;
 return <div className="ql-profile">
  <div className="ql-profile-head"><h3>Profile of the post</h3>{canEdit&&<button type="button" className="rc-ghost" onClick={onEdit}><Pencil size={13}/> Change profile</button>}</div>
  <dl className="rc-facts">
   <div><dt>Minimum experience</dt><dd><b>{years(p.minYears)}</b> <small>fills the opening's Experience</small></dd></div>
   <div><dt>Qualification</dt><dd>{p.qualification} <small>fills the opening's Qualification</small></dd></div>
   <div><dt>Licence / certificate</dt><dd>{p.licence||'Not needed'}</dd></div>
   <div><dt>Main work</dt><dd><ul>{p.work.map((w,i)=><li key={i}>{w}</li>)}</ul></dd></div>
   {p.judged?.length>0&&<div><dt>The questions check</dt><dd><ul>{p.judged.map((w,i)=><li key={i}>{w}</li>)}</ul></dd></div>}
  </dl>
 </div>;
}

function QuestionView({n,q,hindi,actions}:{n:number;q:Question;hindi:boolean;actions?:React.ReactNode}){
 const say=(en:string,hi?:string)=>hindi&&hi?hi:en;
 return <li className="ql-q" value={n}>
  <div className="ql-q-top"><span className="ql-tags"><span className="ql-tag">{TYPE_NAMES[q.type]||q.type}</span><span className={`ql-tag lv-${q.lv}`}>{({E:'Easy',M:'Medium',H:'Hard'} as Record<string,string>)[q.lv]}</span><span className="ql-tag">{q.marks} mark{q.marks>1?'s':''}</span>{q.for&&<span className="ql-tag">{LEVEL_NAMES[q.for]}</span>}</span>{actions&&<span className="ql-q-actions">{actions}</span>}</div>
  <p className="ql-q-text">{say(q.en,q.hi)}{hindi&&!q.hi&&<small> (English only)</small>}</p>
  {q.opts&&<ol className="ql-opts" type="a">{q.opts.map((o,j)=><li key={j} className={q.ans===j?'right':''}>{say(o[0],o[1])}{q.ans===j&&<b> ✔</b>}</li>)}</ol>}
  {q.look&&<p className="ql-look"><b>What to look for:</b> {say(q.look[0],q.look[1])}</p>}
  {q.check&&<p className="ql-check"><b>To confirm before use:</b> {q.check}</p>}
 </li>;
}

type Draft={set:SetKey;type:string;lv:string;marks:string;en:string;hi:string;opts:[string,string][];ans:string;look:string;lookHi:string;check:string;for:string};
function QuestionPanel({entry,common,set,index,list,act,onClose,onSaved}:{entry:Entry;common:boolean;set:SetKey;index:number;list:LibraryList;act:Act;onClose:()=>void;onSaved:()=>void}){
 const was=index>=0?entry.questions[index]:null;
 const[form,setForm]=useState<Draft>(()=>({set,type:was?.type||Object.keys(list.types[set])[0],lv:was?.lv||'M',marks:String(was?.marks??Object.values(list.types[set])[0]),en:was?.en||'',hi:was?.hi||'',
  opts:[0,1,2,3].map(i=>[was?.opts?.[i]?.[0]||'',was?.opts?.[i]?.[1]||'']) as [string,string][],ans:String(was?.ans??''),look:was?.look?.[0]||'',lookHi:was?.look?.[1]||'',check:was?.check||'',for:was?.for||'all'}));
 const[busy,setBusy]=useState(false),[error,setError]=useState('');
 const put=(key:keyof Draft)=>(e:{target:{value:string}})=>setForm(f=>({...f,[key]:e.target.value}));
 const types=list.types[form.set];
 async function submit(e:FormEvent){
  e.preventDefault();setBusy(true);setError('');
  const question={type:form.type,lv:form.lv,marks:Number(form.marks),en:form.en,hi:form.hi,look:[form.look,form.lookHi],check:form.check,...(form.type==='MCQ'?{opts:form.opts,ans:Number(form.ans)}:{}),...(common?{for:form.for}:{})};
  try{await act({action:'libQuestion',department:entry.department,designation:entry.designation,version:entry.version,index,set:form.set,question});onSaved();}
  catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}
 }
 return <SidePanel title={was?'Change question':'Add question'} sub={common?'Common HR round':`${entry.designation} · ${entry.department}`} busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={submit}>
   <div className="rc-two">
    <label>Set<select value={form.set} disabled={!!was||common} onChange={e=>{const s=e.target.value as SetKey;setForm(f=>({...f,set:s,type:Object.keys(list.types[s])[0],marks:String(Object.values(list.types[s])[0])}));}}>{SETS.map(s=><option key={s} value={s}>{SET_NAMES[s]}</option>)}</select></label>
    <label>Type<select value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value,marks:String(types[e.target.value]??f.marks)}))}>{Object.keys(types).map(t=><option key={t} value={t}>{TYPE_NAMES[t]||t}</option>)}</select></label>
   </div>
   <div className="rc-two">
    <label>Level<select value={form.lv} onChange={put('lv')}><option value="E">Easy</option><option value="M">Medium</option><option value="H">Hard</option></select></label>
    <label>Marks<input type="number" min={1} max={20} value={form.marks} onChange={put('marks')} required/></label>
   </div>
   {common&&<label>For<select value={form.for} onChange={put('for')}>{['all','worker','supervisor','executive','manager'].map(l=><option key={l} value={l}>{LEVEL_NAMES[l]}</option>)}</select></label>}
   <label>Question<textarea value={form.en} onChange={put('en')} rows={3} maxLength={1200} required/></label>
   <label>Question in Hindi (for workers, drivers, operators and supervisors)<textarea value={form.hi} onChange={put('hi')} rows={2} maxLength={1200}/></label>
   {form.type==='MCQ'&&<fieldset className="ql-optset"><legend>Options: tick the right one</legend>{form.opts.map((o,i)=><div key={i} className="ql-opt">
    <input type="radio" name="ql-right" aria-label={`Option ${'abcd'[i]} is right`} checked={form.ans===String(i)} onChange={()=>setForm(f=>({...f,ans:String(i)}))} required/>
    <input aria-label={`Option ${'abcd'[i]}`} placeholder={`Option ${'abcd'[i]}`} value={o[0]} maxLength={300} required onChange={e=>setForm(f=>({...f,opts:f.opts.map((x,j)=>j===i?[e.target.value,x[1]]:x) as [string,string][]}))}/>
    <input aria-label={`Option ${'abcd'[i]} in Hindi`} placeholder="Hindi" value={o[1]} maxLength={300} onChange={e=>setForm(f=>({...f,opts:f.opts.map((x,j)=>j===i?[x[0],e.target.value]:x) as [string,string][]}))}/></div>)}</fieldset>}
   <label>What to look for (how the examiner marks it){form.type!=='MCQ'&&' *'}<textarea value={form.look} onChange={put('look')} rows={2} maxLength={600} required={form.type!=='MCQ'}/></label>
   <label>What to look for in Hindi<textarea value={form.lookHi} onChange={put('lookHi')} rows={2} maxLength={600}/></label>
   <label>To confirm before use (a law or a number a qualified person must check)<input value={form.check} onChange={put('check')} maxLength={400}/></label>
   <p className="rc-hint">Saving puts the designation back to "Draft, not checked" until its head checks it again. An opening that has already fixed its paper keeps it.</p>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Save</button></div>
  </form></SidePanel>;
}

function ProfilePanel({entry,act,onClose,onSaved}:{entry:Entry;act:Act;onClose:()=>void;onSaved:()=>void}){
 const p:Profile=entry.profile;
 const[form,setForm]=useState({minYears:String(p.minYears),qualification:p.qualification,licence:p.licence,work:p.work.join('\n'),judged:(p.judged||[]).join('\n')});
 const[busy,setBusy]=useState(false),[error,setError]=useState('');
 const put=(key:keyof typeof form)=>(e:{target:{value:string}})=>setForm(f=>({...f,[key]:e.target.value}));
 const lines=(v:string)=>v.split('\n').map(x=>x.trim()).filter(Boolean);
 return <SidePanel title="Change profile" sub={`${entry.designation} · ${entry.department}`} busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');
   try{await act({action:'libProfile',department:entry.department,designation:entry.designation,version:entry.version,profile:{minYears:Number(form.minYears),qualification:form.qualification,licence:form.licence,work:lines(form.work),judged:lines(form.judged)}});onSaved();}
   catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}}}>
   <div className="rc-two"><label>Minimum experience (years)<input type="number" min={0} max={40} value={form.minYears} onChange={put('minYears')} required/></label>
    <label>Licence / certificate<input value={form.licence} onChange={put('licence')} maxLength={200}/></label></div>
   <label>Qualification<input value={form.qualification} onChange={put('qualification')} maxLength={300} required/></label>
   <label>Main work (one line each)<textarea value={form.work} onChange={put('work')} rows={5} required/></label>
   <label>What the questions check (one line each)<textarea value={form.judged} onChange={put('judged')} rows={4}/></label>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Save</button></div>
  </form></SidePanel>;
}

function PassPanel({entry,set,act,onClose,onSaved}:{entry:Entry;set:SetKey;act:Act;onClose:()=>void;onSaved:()=>void}){
 const[mark,setMark]=useState(String(entry.pass?.[set]??60)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <SidePanel title={`Pass mark · ${SET_NAMES[set]}`} sub={`${entry.designation} · ${entry.department}`} busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await act({action:'libPass',department:entry.department,designation:entry.designation,version:entry.version,set,passMark:Number(mark)});onSaved();}catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}}}>
   <label>Pass mark (percent)<input type="number" min={30} max={90} value={mark} onChange={e=>setMark(e.target.value)} required/></label>
   <p className="rc-hint">Below it, the candidate moves on only with a written reason. An opening that has already fixed its paper keeps its pass mark.</p>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy}>Save</button></div>
  </form></SidePanel>;
}

function HeadsPanel({list,departments,act,onClose,onSaved}:{list:LibraryList;departments:string[];act:Act;onClose:()=>void;onSaved:(message:string)=>void}){
 const[department,setDepartment]=useState(''),[logins,setLogins]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const named=(d:string)=>list.heads.filter(h=>h.department.toLowerCase()===d.toLowerCase()).map(h=>h.login);
 return <SidePanel title="Department heads" sub="A named head changes and checks the questions of that department. HR changes every department." busy={busy} onClose={onClose}>
  <form className="rc-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');
   try{const r=await act<{logins:string[]}>({action:'libHeads',department,logins:logins.split(/[,\s]+/).filter(Boolean)});onSaved(`${department}: ${r.logins.length?r.logins.join(', '):'no head named'}.`);onClose();}
   catch(err){setError(err instanceof Error?err.message:'Not saved.');}finally{setBusy(false);}}}>
   <label>Department<select value={department} onChange={e=>{setDepartment(e.target.value);setLogins(named(e.target.value).join(', '));}} required><option value="">Choose…</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>
   <label>HR Pulse logins of the head (comma between two)<input value={logins} onChange={e=>setLogins(e.target.value)} placeholder="e.g. rameshkumar" maxLength={600}/></label>
   <p className="rc-hint">The head sees this Question Library as a tab of Recruitment Management, or of Approval Management › Requisition Approvals. Leave it empty to name nobody.</p>
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Cancel</button><button className="rc-primary" disabled={busy||!department}>Save</button></div>
  </form>
  {list.heads.length>0&&<><h3>Named now</h3><ul>{departments.filter(d=>named(d).length).map(d=><li key={d}><b>{d}</b>: {named(d).join(', ')}</li>)}</ul></>}
 </SidePanel>;
}
